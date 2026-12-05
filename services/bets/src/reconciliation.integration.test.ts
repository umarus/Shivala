import { deriveTxId } from '@shivala/protocol';
import { statementOfSimulatedMovements } from '@shivala/wallet-connector';
import type { WalletManualPayout } from '@shivala/wallet-connector';
import { afterEach, describe, expect, it } from 'vitest';

import { RECONCILIATION_EXIT_CODES, runReconciliation } from './reconcile-command.js';
import type { ReconcileArguments } from './reconcile-command.js';
import { reconcile } from './reconciliation.js';
import type { ReconciliationReport } from './reconciliation.js';
import { loadReconciliationInput, readOperatorDay, recordReconciliation } from './reconciliation-store.js';
import type { BetsHarness, BetsHarnessOptions } from './testing/harness.js';
import { OTHER_PLAYER, TEST_PLAYER, acceptBet, eventually, startBetsHarness, walletTxSettles } from './testing/harness.js';

// J3-M2 — the daily reconciliation on the simulator: the real service, the real signed client,
// the simulated wallet (its books are the statement), a real PostgreSQL. Operator `demo-xof`
// (the operator of the mono-operator code, D-118).

const OPERATOR = 'demo-xof';
const SHORT_TIMEOUT_MS = 250;

describe('J3-M2 — daily reconciliation, one operator, on the simulator', () => {
  let h: BetsHarness;
  const start = async (options: BetsHarnessOptions = {}): Promise<BetsHarness> => {
    h = await startBetsHarness(options);
    return h;
  };
  afterEach(async () => {
    await h.close();
  });

  /** Today, in the time zone of the operator (database clock). */
  const today = async (): Promise<string> =>
    (await h.pool.query<{ day: string }>(`SELECT to_char(clock_timestamp() AT TIME ZONE time_zone, 'YYYY-MM-DD') AS day FROM operators WHERE id = $1`, [OPERATOR])).rows[0]?.day ?? '';

  /** The reconciliation of today (or of the watch list alone), against the books of the simulated wallet as they are now. */
  const reconcileNow = async (options: { watchListOnly?: boolean; manualPayouts?: readonly WalletManualPayout[] } = {}): Promise<ReconciliationReport> => {
    const operator = await readOperatorDay(h.pool, OPERATOR, options.watchListOnly === true ? null : await today());
    const statement = statementOfSimulatedMovements(h.wallet.ledger.movements(), {
      operatorId: OPERATOR,
      currency: operator.currency,
      fromMs: operator.day === null ? 0 : operator.day.fromMs - 3_600_000,
      toMs: operator.day === null ? Date.now() + 60_000 : operator.day.toMs + 7_200_000,
      manualPayouts: options.manualPayouts ?? null,
    });
    const report = reconcile(await loadReconciliationInput(h.pool, operator, statement));
    await recordReconciliation(h.pool, report);
    return report;
  };
  const kinds = (report: ReconciliationReport) => report.discrepancies.map((discrepancy) => discrepancy.kind);
  const walletTxStatus = async (txId: string) => (await h.pool.query<{ status: string }>(`SELECT status FROM wallet_tx WHERE tx_id = $1`, [txId])).rows[0]?.status;

  /** A day of play: a bet cashed at 2.37x, a bet lost, a bet cancelled. */
  const playADay = async (): Promise<{ cashed: string; lost: string; cancelled: string }> => {
    const roundId = await h.engine.openRound();
    const cashed = await acceptBet(h, roundId, { amount: 1_500 });
    const lost = await acceptBet(h, roundId, { playerId: OTHER_PLAYER, amount: 2_000 });
    const cancelled = await acceptBet(h, roundId, { amount: 700, slot: 2 });
    expect(await h.service.cancelBet({ playerId: TEST_PLAYER, betId: cancelled })).toMatchObject({ outcome: 'ACCEPTED' });
    await walletTxSettles(h, deriveTxId(cancelled, 'ROLLBACK'));
    await h.engine.startRound();
    await h.engine.decideCashout(cashed, { multiplierCents: 237, requestId: 'cashout-1' });
    await walletTxSettles(h, deriveTxId(cashed, 'CREDIT'));
    await h.engine.crashRound(300);
    return { cashed, lost, cancelled };
  };

  it('a sound day: no discrepancy, every movement matched, exit code 0 (validation of J3-M2)', async () => {
    await start();
    await playADay();
    const report = await reconcileNow();
    expect(report.discrepancies).toEqual([]);
    expect(report.clean).toBe(true);
    // 3 debits, 1 credit, 1 rollback: five movements on each side, all matched.
    expect(report.counts).toEqual({ gameMovements: 5, walletMovements: 5, matched: 5 });
    expect(report.alerts).toEqual([]);
  });

  it('a movement deleted by hand from the simulator: the discrepancy is found and named (bet, player, amount)', async () => {
    await start();
    const { cashed } = await playADay();
    expect(h.wallet.ledger.deleteMovementByHand(deriveTxId(cashed, 'CREDIT'))).toBe(true);
    const report = await reconcileNow();
    expect(report.clean).toBe(false);
    expect(report.discrepancies).toEqual([
      expect.objectContaining({ kind: 'MISSING_AT_WALLET', txId: deriveTxId(cashed, 'CREDIT'), betId: cashed, playerId: TEST_PLAYER, amount: 3_555 }),
    ]);
    const audited = await h.pool.query<{ payload: { kind: string; txId: string }; operator_id: string }>(
      `SELECT payload, operator_id FROM audit_log WHERE action = 'reconciliation.discrepancy'`,
    );
    expect(audited.rows).toMatchObject([{ operator_id: OPERATOR, payload: { kind: 'MISSING_AT_WALLET', txId: deriveTxId(cashed, 'CREDIT') } }]);
    // D-128: the discrepancy is alerted, with the bet, the player, the amount and the txId.
    expect(report.alerts).toEqual([
      { code: 'RECONCILIATION_DISCREPANCY', context: { operatorId: OPERATOR, kind: 'MISSING_AT_WALLET', betId: cashed, playerId: TEST_PLAYER, txId: deriveTxId(cashed, 'CREDIT'), amount: 3_555, currency: 'XOF' } },
    ]);
  });

  it('EC-21 — the simulator in mode "late debit applied": the watch list alone names the bet, the player and the amount, and raises LATE_DEBIT_REPORTED', async () => {
    await start({ debitTimeoutMs: SHORT_TIMEOUT_MS, walletSettings: { lateDebit: 'APPLIED' } });
    const roundId = await h.engine.openRound();
    h.wallet.injectFault({ call: 'debit', times: 1_000, fault: { kind: 'HOLD' } });
    const pending = h.service.placeBet(h.placeRequest(roundId, { amount: 5_000 }));
    await eventually(() => h.wallet.heldRequests(), (held) => held.length >= 1);
    await h.engine.startRound();
    const refused = await pending;
    expect(refused).toMatchObject({ outcome: 'REJECTED', code: 'WALLET_UNAVAILABLE' });
    const betId = refused.outcome === 'REJECTED' ? (refused.betId ?? '') : '';
    await walletTxSettles(h, deriveTxId(betId, 'ROLLBACK'));
    // The network delivers the retained debit after its rollback, and this wallet applies it.
    for (const request of h.wallet.heldRequests()) h.wallet.releaseHeld(request.index);
    expect(h.balanceOf()).toBe(95_000);
    expect(await walletTxStatus(deriveTxId(betId, 'DEBIT'))).toBe('UNRESOLVED');

    const report = await reconcileNow({ watchListOnly: true });
    expect(report.discrepancies).toEqual([
      expect.objectContaining({ kind: 'LATE_DEBIT_APPLIED', txId: deriveTxId(betId, 'DEBIT'), betId, playerId: TEST_PLAYER, amount: 5_000 }),
    ]);
    expect(report.alerts).toEqual([
      { code: 'LATE_DEBIT_REPORTED', context: expect.objectContaining({ operatorId: OPERATOR, betId, playerId: TEST_PLAYER, amount: 5_000, currency: 'XOF' }) },
    ]);
    expect(report.watchList).toMatchObject({ watched: 1, settled: [], kept: [{ txId: deriveTxId(betId, 'DEBIT'), reason: 'LATE_DEBIT_APPLIED' }] });
    // The game repairs nothing (W-6): the debit stays on the watch list.
    expect(await walletTxStatus(deriveTxId(betId, 'DEBIT'))).toBe('UNRESOLVED');
    // The day finds it too.
    expect(kinds(await reconcileNow())).toEqual(['LATE_DEBIT_APPLIED']);
  });

  it('P-3 answered as asked (the late debit refused): the watch list is settled — the debit was never applied — and stays settled', async () => {
    await start({ debitTimeoutMs: SHORT_TIMEOUT_MS });
    const roundId = await h.engine.openRound();
    h.wallet.injectFault({ call: 'debit', times: 1_000, fault: { kind: 'HOLD' } });
    const pending = h.service.placeBet(h.placeRequest(roundId));
    await eventually(() => h.wallet.heldRequests(), (held) => held.length >= 1);
    await h.engine.startRound();
    const refused = await pending;
    const betId = refused.outcome === 'REJECTED' ? (refused.betId ?? '') : '';
    await walletTxSettles(h, deriveTxId(betId, 'ROLLBACK'));
    for (const request of h.wallet.heldRequests()) h.wallet.releaseHeld(request.index);

    const report = await reconcileNow({ watchListOnly: true });
    expect(report.clean).toBe(true);
    expect(report.watchList.settled).toEqual([{ txId: deriveTxId(betId, 'DEBIT'), betId, playerId: TEST_PLAYER, amount: 1_000, to: 'NOT_APPLICABLE' }]);
    expect(await walletTxStatus(deriveTxId(betId, 'DEBIT'))).toBe('NOT_APPLICABLE');
    const again = await reconcileNow({ watchListOnly: true });
    expect(again.watchList).toEqual({ watched: 0, settled: [], kept: [] });
  });

  it('D-081 — a safety rollback that really gave money back (debit REFUSED here, debit then rollback at the wallet) is listed apart', async () => {
    await start();
    h.wallet.ledger.setBalance(OTHER_PLAYER, 50);
    const roundId = await h.engine.openRound();
    h.wallet.injectFault({ call: 'debit', fault: { kind: 'CROSS_RESPONSES' }, times: 2 });
    const [rich] = await Promise.all([
      h.service.placeBet(h.placeRequest(roundId, { playerId: TEST_PLAYER, amount: 6_000 })),
      h.service.placeBet(h.placeRequest(roundId, { playerId: OTHER_PLAYER, amount: 6_000 })),
    ]);
    await eventually(async () => (await h.pool.query(`SELECT 1 FROM wallet_tx WHERE status = 'PENDING'`)).rowCount, (count) => count === 0);
    const richBetId = rich.outcome === 'REJECTED' ? (rich.betId ?? '') : '';
    const report = await reconcileNow();
    expect(report.discrepancies).toEqual([
      expect.objectContaining({ kind: 'SAFETY_ROLLBACK_REFUNDED', betId: richBetId, playerId: TEST_PLAYER, amount: 6_000 }),
    ]);
    expect(report.alerts).toEqual([]);
  });

  it('the command: exit code 1 on a discrepancy, the statement read from the simulated operator, the report names the movement', async () => {
    await start();
    const { lost } = await playADay();
    h.wallet.ledger.deleteMovementByHand(deriveTxId(lost, 'DEBIT'));
    const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const period = JSON.parse(String(init?.body)) as { fromMs: number; toMs: number };
      return new Response(JSON.stringify(statementOfSimulatedMovements(h.wallet.ledger.movements(), { operatorId: OPERATOR, currency: 'XOF', ...period })), { status: 200 });
    }) as typeof fetch;
    const args: ReconcileArguments = { operatorId: OPERATOR, day: await today(), source: { kind: 'SIMULATOR', origin: 'http://127.0.0.1:1' }, json: false };
    const run = await runReconciliation(h.pool, args, fakeFetch);
    expect(run.exitCode).toBe(RECONCILIATION_EXIT_CODES.DISCREPANCY);
    expect(run.output).toContain(`MISSING_AT_WALLET mise ${lost} joueur ${OTHER_PLAYER} 2000 F (2000)`);
  });
});
