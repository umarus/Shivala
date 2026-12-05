import type { WalletStatement, WalletStatementMovement } from '@shivala/wallet-connector';
import { describe, expect, it } from 'vitest';

import { ReconcileUsageError, parseReconcileArguments, statementPeriod } from './reconcile-command.js';
import type { GameMovement, ReconciliationInput, RefusedCreditEntry } from './reconciliation.js';
import { ReconciliationInputError, reconcile, renderReconciliationReport } from './reconciliation.js';

// J3-M2 — the comparison itself, case by case, without a database.

const DAY = { label: '2026-12-05', fromMs: 1_000_000, toMs: 2_000_000 };

const game = (betId: string, type: GameMovement['type'], status: GameMovement['status'], amount = 1_234, extra: Partial<GameMovement> = {}): GameMovement => ({
  txId: `${betId}:${type.toLowerCase()}`,
  betId,
  roundId: 'r-1',
  playerId: 'p-1',
  type,
  amount,
  currency: 'EUR',
  status,
  walletCode: null,
  createdAtMs: 1_500_000,
  ...extra,
});

const atWallet = (betId: string, type: GameMovement['type'], amount = 1_234, extra: Partial<WalletStatementMovement> = {}): WalletStatementMovement => ({
  txId: `${betId}:${type.toLowerCase()}`,
  type,
  playerId: 'p-1',
  amount,
  currency: 'EUR',
  appliedAtMs: 1_500_100,
  ...extra,
});

const run = (movements: readonly GameMovement[], walletMovements: readonly WalletStatementMovement[], extra: Partial<ReconciliationInput> = {}, statement: Partial<WalletStatement> = {}) =>
  reconcile({
    operatorId: 'demo-eur',
    currency: 'EUR',
    day: DAY,
    movements,
    refusedCredits: [],
    asOfMs: 2_100_000,
    statement: { operatorId: 'demo-eur', currency: 'EUR', fromMs: 0, toMs: 3_000_000, movements: [...walletMovements], manualPayouts: null, ...statement },
    ...extra,
  });

const kinds = (report: ReturnType<typeof reconcile>) => report.discrepancies.map((discrepancy) => discrepancy.kind);

describe('J3-M2 — reconcile, case by case', () => {
  it('matched movements in cents: clean; a rollback answered OK without movement for a debit never applied is not missing (D-051)', () => {
    const report = run(
      [game('a', 'DEBIT', 'SUCCEEDED'), game('a', 'CREDIT', 'SUCCEEDED', 1_690), game('b', 'DEBIT', 'REFUSED', 1, { walletCode: 'INSUFFICIENT_FUNDS' }), game('b', 'ROLLBACK', 'SUCCEEDED', 1)],
      [atWallet('a', 'DEBIT'), atWallet('a', 'CREDIT', 1_690)],
    );
    expect(report.discrepancies).toEqual([]);
    expect(report.clean).toBe(true);
    expect(report.counts).toEqual({ gameMovements: 4, walletMovements: 2, matched: 2 });
  });

  it('names what is missing on either side, a duplicate and a different amount, to the cent', () => {
    const report = run(
      [game('a', 'DEBIT', 'SUCCEEDED'), game('c', 'DEBIT', 'SUCCEEDED'), game('d', 'DEBIT', 'SUCCEEDED')],
      [atWallet('c', 'DEBIT'), atWallet('c', 'DEBIT'), atWallet('d', 'DEBIT', 1_235), atWallet('x', 'DEBIT', 500, { playerId: 'p-9' })],
    );
    expect(report.discrepancies).toEqual([
      expect.objectContaining({ kind: 'MISSING_AT_WALLET', txId: 'a:debit', amount: 1_234 }),
      expect.objectContaining({ kind: 'MISSING_AT_GAME', txId: 'x:debit', playerId: 'p-9', amount: 500 }),
      expect.objectContaining({ kind: 'MOVEMENT_MISMATCH', txId: 'd:debit', detail: 'amount 1235 at the wallet, 1234 in the game' }),
      expect.objectContaining({ kind: 'DUPLICATE_AT_WALLET', txId: 'c:debit' }),
    ]);
    expect(report.clean).toBe(false);
  });

  it('a wallet movement unknown to the game, outside the day, belongs to another reconciliation', () => {
    expect(run([], [atWallet('x', 'DEBIT', 500, { appliedAtMs: 2_500_000 })]).discrepancies).toEqual([]);
  });

  it('a debit refused here and applied there: owed to the player and alerted (D-076); given back by the safety rollback: listed apart (D-081)', () => {
    const owed = run([game('a', 'DEBIT', 'REFUSED', 600, { walletCode: 'INSUFFICIENT_FUNDS' })], [atWallet('a', 'DEBIT', 600)]);
    expect(kinds(owed)).toEqual(['REFUSED_DEBIT_APPLIED']);
    expect(owed.alerts.map((alert) => alert.code)).toEqual(['LATE_DEBIT_REPORTED']);
    const given = run([game('a', 'DEBIT', 'REFUSED', 600), game('a', 'ROLLBACK', 'SUCCEEDED', 600)], [atWallet('a', 'DEBIT', 600), atWallet('a', 'ROLLBACK', 600)]);
    expect(kinds(given)).toEqual(['SAFETY_ROLLBACK_REFUNDED']);
    expect(given.alerts).toEqual([]);
  });

  it('the watch list: a late debit applied is kept and alerted; never applied or given back, it is settled; outside the statement, kept', () => {
    const late = run([game('a', 'DEBIT', 'UNRESOLVED'), game('a', 'ROLLBACK', 'SUCCEEDED')], [atWallet('a', 'DEBIT')]);
    expect(kinds(late)).toEqual(['LATE_DEBIT_APPLIED']);
    expect(late.alerts).toEqual([{ code: 'LATE_DEBIT_REPORTED', context: expect.objectContaining({ betId: 'a', playerId: 'p-1', amount: 1_234, currency: 'EUR' }) }]);
    expect(late.watchList.kept).toEqual([{ txId: 'a:debit', reason: 'LATE_DEBIT_APPLIED' }]);

    const settled = run(
      [game('a', 'DEBIT', 'UNRESOLVED'), game('a', 'ROLLBACK', 'SUCCEEDED'), game('b', 'DEBIT', 'UNRESOLVED'), game('b', 'ROLLBACK', 'SUCCEEDED')],
      [atWallet('b', 'DEBIT'), atWallet('b', 'ROLLBACK')],
    );
    expect(settled.clean).toBe(true);
    expect(settled.watchList.settled.map((each) => [each.txId, each.to])).toEqual([
      ['a:debit', 'NOT_APPLICABLE'],
      ['b:debit', 'SUCCEEDED'],
    ]);

    const old = run([game('a', 'DEBIT', 'UNRESOLVED', 1_234, { createdAtMs: 10 })], [], {}, { fromMs: 500_000 });
    expect(old.watchList).toEqual({ watched: 1, settled: [], kept: [{ txId: 'a:debit', reason: 'NOT_COVERED' }] });
  });

  it('a credit not delivered, a rollback missing at the wallet for a debit it applied', () => {
    const report = run(
      [game('a', 'DEBIT', 'SUCCEEDED'), game('a', 'CREDIT', 'PENDING', 1_690), game('b', 'DEBIT', 'SUCCEEDED'), game('b', 'ROLLBACK', 'SUCCEEDED')],
      [atWallet('a', 'DEBIT'), atWallet('a', 'CREDIT', 1_690), atWallet('b', 'DEBIT')],
    );
    expect(report.discrepancies).toEqual([
      expect.objectContaining({ kind: 'MISSING_AT_WALLET', txId: 'b:rollback' }),
      expect.objectContaining({ kind: 'CREDIT_NOT_COMPLETED', txId: 'a:credit', detail: 'gain applied by the wallet, its answer never received' }),
    ]);
  });

  it('refused credits (D-066): due, overdue (alert), paid and found, paid and absent from the statement', () => {
    const entry = (betId: string, extra: Partial<RefusedCreditEntry>): RefusedCreditEntry => ({
      txId: `${betId}:credit`,
      betId,
      playerId: 'p-1',
      amount: 1_690,
      currency: 'EUR',
      refusedAtMs: 1_000_000,
      payoutDueAtMs: 2_000_000,
      paidAtMs: null,
      paymentReference: null,
      ...extra,
    });
    const refusedCredits = [entry('due', { payoutDueAtMs: 3_000_000 }), entry('late', {}), entry('paid', { paidAtMs: 1_100_000, paymentReference: 'PAY-1' }), entry('lost', { paidAtMs: 1_100_000, paymentReference: 'PAY-2' })];
    const report = run([], [], { refusedCredits }, { manualPayouts: [{ reference: 'PAY-1', playerId: 'p-1', amount: 1_690, currency: 'EUR' }] });
    expect(report.refusedCredits.map((line) => [line.betId, line.state, line.foundAtWallet])).toEqual([
      ['due', 'DUE', null],
      ['late', 'OVERDUE', null],
      ['paid', 'PAID', true],
      ['lost', 'PAID', false],
    ]);
    expect(kinds(report)).toEqual(['MANUAL_PAYOUT_NOT_FOUND']);
    expect(report.alerts.map((alert) => alert.code)).toEqual(['REFUSED_CREDIT_PAYOUT_OVERDUE', 'RECONCILIATION_DISCREPANCY']);
    expect(renderReconciliationReport(report)).toContain('EN RETARD mise late joueur p-1 16,90 € (1690)');
  });

  it('D-128 — every discrepancy but a late debit or a safety rollback raises RECONCILIATION_DISCREPANCY, one per line, naming operator, kind, bet, player, txId, amount, currency', () => {
    const report = run(
      [
        game('a', 'DEBIT', 'SUCCEEDED'),
        game('c', 'DEBIT', 'SUCCEEDED'),
        game('d', 'DEBIT', 'SUCCEEDED'),
        game('e', 'DEBIT', 'SUCCEEDED'),
        game('e', 'CREDIT', 'PENDING', 1_690),
        game('f', 'DEBIT', 'SUCCEEDED'),
        game('f', 'CREDIT', 'REFUSED', 1_690),
        game('g', 'DEBIT', 'REFUSED', 600),
        game('h', 'DEBIT', 'REFUSED', 700),
        game('h', 'ROLLBACK', 'SUCCEEDED', 700),
        game('i', 'DEBIT', 'UNRESOLVED', 800),
      ],
      [
        atWallet('c', 'DEBIT'),
        atWallet('c', 'DEBIT'),
        atWallet('d', 'DEBIT', 1_235),
        atWallet('e', 'DEBIT'),
        atWallet('f', 'DEBIT'),
        atWallet('f', 'CREDIT', 1_690),
        atWallet('g', 'DEBIT', 600),
        atWallet('h', 'DEBIT', 700),
        atWallet('h', 'ROLLBACK', 700),
        atWallet('i', 'DEBIT', 800),
        atWallet('x', 'DEBIT', 500, { playerId: 'p-9' }),
      ],
    );
    expect(kinds(report)).toEqual([
      'LATE_DEBIT_APPLIED',
      'REFUSED_DEBIT_APPLIED',
      'SAFETY_ROLLBACK_REFUNDED',
      'MISSING_AT_WALLET',
      'MISSING_AT_GAME',
      'MOVEMENT_MISMATCH',
      'DUPLICATE_AT_WALLET',
      'APPLIED_THOUGH_NOT_SUCCEEDED',
      'CREDIT_NOT_COMPLETED',
    ]);
    const discrepancyAlerts = report.alerts.filter((alert) => alert.code === 'RECONCILIATION_DISCREPANCY');
    expect(discrepancyAlerts.map((alert) => alert.context)).toEqual([
      { operatorId: 'demo-eur', kind: 'MISSING_AT_WALLET', betId: 'a', playerId: 'p-1', txId: 'a:debit', amount: 1_234, currency: 'EUR' },
      { operatorId: 'demo-eur', kind: 'MISSING_AT_GAME', betId: 'x', playerId: 'p-9', txId: 'x:debit', amount: 500, currency: 'EUR' },
      { operatorId: 'demo-eur', kind: 'MOVEMENT_MISMATCH', betId: 'd', playerId: 'p-1', txId: 'd:debit', amount: 1_234, currency: 'EUR' },
      { operatorId: 'demo-eur', kind: 'DUPLICATE_AT_WALLET', betId: 'c', playerId: 'p-1', txId: 'c:debit', amount: 1_234, currency: 'EUR' },
      { operatorId: 'demo-eur', kind: 'APPLIED_THOUGH_NOT_SUCCEEDED', betId: 'f', playerId: 'p-1', txId: 'f:credit', amount: 1_690, currency: 'EUR' },
      { operatorId: 'demo-eur', kind: 'CREDIT_NOT_COMPLETED', betId: 'e', playerId: 'p-1', txId: 'e:credit', amount: 1_690, currency: 'EUR' },
    ]);
    // The late debits keep their own alert, the safety rollback none (D-081).
    expect(report.alerts.filter((alert) => alert.code !== 'RECONCILIATION_DISCREPANCY').map((alert) => [alert.code, alert.context['betId']])).toEqual([
      ['LATE_DEBIT_REPORTED', 'i'],
      ['LATE_DEBIT_REPORTED', 'g'],
    ]);
    expect(renderReconciliationReport(report)).toContain('ALERTE RECONCILIATION_DISCREPANCY {"operatorId":"demo-eur","kind":"MISSING_AT_WALLET"');
    // A clean report raises nothing.
    expect(run([game('a', 'DEBIT', 'SUCCEEDED')], [atWallet('a', 'DEBIT')]).alerts).toEqual([]);
  });

  it('refuses the statement of another operator or of another currency', () => {
    expect(() => run([], [], {}, { operatorId: 'demo-xof' })).toThrow(ReconciliationInputError);
    expect(() => run([], [], {}, { currency: 'USD' })).toThrow(ReconciliationInputError);
  });
});

describe('J3-M2 — the command line', () => {
  it('reads one operator, a day or the watch list, a file or a simulated operator', () => {
    expect(parseReconcileArguments(['--operator', 'demo-eur', '--day', '2026-12-05', '--statement', 'r.json'])).toEqual({
      operatorId: 'demo-eur',
      day: '2026-12-05',
      source: { kind: 'FILE', path: 'r.json' },
      json: false,
    });
    expect(parseReconcileArguments(['--operator', 'demo-xof', '--watch-list', '--simulator', 'http://127.0.0.1:8090', '--json'])).toMatchObject({ day: null, json: true });
    for (const argv of [[], ['--operator', 'a', '--statement', 'f'], ['--operator', 'a', '--day', 'd', '--watch-list', '--statement', 'f'], ['--operator', 'a', '--day', 'd'], ['--bogus']]) {
      expect(() => parseReconcileArguments(argv), argv.join(' ')).toThrow(ReconcileUsageError);
    }
  });

  it('asks the statement of the day with its margins, or everything up to now for the watch list', () => {
    const operator = { operatorId: 'demo-eur', currency: 'EUR', timeZone: 'Europe/Paris', day: DAY } as const;
    expect(statementPeriod(operator, 5)).toEqual({ fromMs: 0, toMs: DAY.toMs + 7_200_000 });
    expect(statementPeriod({ ...operator, day: null }, 5_000)).toEqual({ fromMs: 0, toMs: 5_001 });
  });
});
