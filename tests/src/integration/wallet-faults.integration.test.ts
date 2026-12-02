import type { SimulatedFault, WalletCallName } from '@shivala/wallet-connector';
import { afterEach, describe, expect, it } from 'vitest';

import { createTestPrng } from '../fairness/prng.js';
import { QUIET_SERVER_WAIT_MS, FAST_CONFIG, movementRuleViolations, movementsByBet, pause, startBench } from './bench.js';
import type { Bench } from './bench.js';
import { Player } from './play.js';
import { checkBooks, countBy } from './verify.js';

/**
 * J2-S1 (d) — failures of the wallet WHILE the game is played, with the commands of the
 * simulated wallet: slow, mute, answer lost after the effect, HTTP errors, unreadable or
 * altered answers, a request delivered twice, answers crossed, a debit delivered after its
 * rollback (EC-21), a credit refused. Real engine, real bets service, Redis, PostgreSQL.
 *
 * What must hold whatever the wallet does (SPEC §6, §9): no bet accepted without its debit, no
 * debit left without a bet or its rollback, no gain lost, no movement applied twice.
 */

const ROUNDS = Number(process.env['SHIVALA_S1_FAULT_ROUNDS'] ?? '30');
const SEED = Number(process.env['SHIVALA_S1_SEED'] ?? '20261130');
const PLAYERS = ['s1-awa', 's1-binta', 's1-cheikh', 's1-dior'] as const;
const START_BALANCE = 1_000_000_000;
const CONFIG = Object.freeze({ ...FAST_CONFIG, maxBet: 20_000, maxPayoutPerBet: 50_000, maxMultiplierCents: 2_000, maxRoundExposure: 400_000 });
/** Short timeouts so that a mute wallet costs little real time; the rule under test is unchanged. */
const TIMEOUTS = { debit: 250, rollback: 250, credit: 250 } as const;
const SETTINGS = { debitAttemptBoundMs: 400 } as const;

const MONEY_CALLS: readonly WalletCallName[] = ['debit', 'credit', 'rollback'];

function randomFault(draw: number, call: WalletCallName): SimulatedFault {
  const faults: readonly SimulatedFault[] = [
    { kind: 'DELAY', delayMs: 40 },
    { kind: 'NO_RESPONSE', effect: 'APPLIED', connection: 'CUT' },
    { kind: 'NO_RESPONSE', effect: 'NOT_APPLIED', connection: 'CUT' },
    { kind: 'NO_RESPONSE', effect: 'APPLIED', connection: 'KEPT_OPEN' },
    { kind: 'NO_RESPONSE', effect: 'NOT_APPLIED', connection: 'KEPT_OPEN' },
    { kind: 'HTTP_ERROR', status: 500, effect: 'APPLIED' },
    { kind: 'HTTP_ERROR', status: 503, effect: 'NOT_APPLIED' },
    { kind: 'HTTP_ERROR', status: 429, effect: 'NOT_APPLIED' },
    { kind: 'EXTRA_FIELDS', fields: { bonus: 1, note: 'ignored' } },
    { kind: 'MISSING_FIELD', field: 'balance' },
    { kind: 'WRONG_TX_ID', txId: 'someone-else:debit' },
    { kind: 'RAW_BODY', body: '<html>bad gateway</html>' },
    { kind: 'RAW_BODY', body: '{"outcome":"OK"' },
    { kind: 'DUPLICATE_DELIVERY' },
  ];
  // A request delivered twice makes a DEBIT answer 401 REPLAYED_REQUEST: the bet is refused and
  // rolled back (D-067). Kept rarer for debits so that most bets are still played.
  const index = Math.floor(draw * faults.length);
  const fault = faults[index] ?? faults[0];
  if (fault === undefined) {
    throw new Error('no fault');
  }
  return call === 'debit' && fault.kind === 'DUPLICATE_DELIVERY' && draw > 0.97 ? { kind: 'DELAY', delayMs: 10 } : fault;
}

describe('J2-S1 (d) — the wallet fails while the game is played', () => {
  let bench: Bench | null = null;

  afterEach(async () => {
    await bench?.close();
    bench = null;
  });

  it(`${String(ROUNDS)} random rounds with random wallet faults on debits, credits and rollbacks: the tester's books still match to the franc`, async () => {
    const start = Object.fromEntries(PLAYERS.map((player) => [player, START_BALANCE]));
    bench = await startBench({ config: CONFIG, players: start, chainLabel: `faults-${String(SEED)}`, chainLength: ROUNDS + 8, walletTimeoutsMs: TIMEOUTS, betsSettings: SETTINGS });
    const b = bench;
    const prng = createTestPrng(SEED ^ 0x5eed);
    const draw = (): number => prng.nextUint32() / 0x1_0000_0000;
    const player = new Player(b, { players: PLAYERS, prng: createTestPrng(SEED), voidProbability: 0.1 });
    const injected: string[] = [];

    for (let round = 0; round < ROUNDS; round += 1) {
      const count = Math.floor(draw() * 5);
      for (let n = 0; n < count; n += 1) {
        const call = MONEY_CALLS[Math.floor(draw() * MONEY_CALLS.length)] ?? 'debit';
        const fault = randomFault(draw(), call);
        b.wallet.injectFault({ call, fault, times: 1 });
        injected.push(`${call}:${fault.kind}`);
      }
      await player.playRound();
    }
    b.wallet.clearFaults();
    await b.noPendingMovement(60_000);
    await b.pump();

    const check = await checkBooks(b, player, start, CONFIG);
    expect(check.problems).toEqual([]);
    process.stderr.write(`[J2-S1 faults] ${JSON.stringify({ seed: SEED, ...player.stats, house: check.houseExpected, walletTotals: check.totals, alerts: check.alerts, injected: countBy(injected), walletRequests: b.wallet.receivedRequests().length })}\n`);
    expect(injected.length).toBeGreaterThan(ROUNDS);
    expect(player.stats.accepted).toBeGreaterThan(ROUNDS * 2);
  }, QUIET_SERVER_WAIT_MS + 120_000 + ROUNDS * 8_000);

  // ---------------------------------------------------------------------------------------
  // Targeted cases
  // ---------------------------------------------------------------------------------------

  const ALICE = 's1-alice';
  const BRUNO = 's1-bruno';

  /** A bench with two players, and the first round open. Returns the round identifier. */
  async function open(options: Parameters<typeof startBench>[0]): Promise<{ b: Bench; roundId: string }> {
    bench = await startBench(options);
    const b = bench;
    await b.until('the first round opens', () => b.tap.events('engine.round_opened').length > 0);
    return { b, roundId: b.tap.events('engine.round_opened')[0]?.roundId ?? '' };
  }

  const betRow = async (b: Bench, betId: string) =>
    (await b.pool.query<{ status: string; payout: string | null }>(`SELECT status, payout FROM bets WHERE id = $1`, [betId])).rows[0];
  const txRows = async (b: Bench, betId: string) =>
    (await b.pool.query<{ type: string; status: string; attempts: number; wallet_code: string | null }>(`SELECT type, status, attempts, wallet_code FROM wallet_tx WHERE bet_id = $1 ORDER BY type`, [betId])).rows;

  for (const mode of ['REFUSED', 'APPLIED'] as const) {
    const title = `EC-21 — a debit held on the network and delivered AFTER its rollback, wallet in mode lateDebit=${mode}`;
    const body = async (): Promise<void> => {
      const { b, roundId } = await open({ config: CONFIG, players: { [ALICE]: 100_000 }, chainLabel: `ec21-${mode}`, walletSettings: { lateDebit: mode }, walletTimeoutsMs: TIMEOUTS, betsSettings: SETTINGS });
      b.wallet.injectFault({ call: 'debit', fault: { kind: 'HOLD' }, times: 50 });
      const placing = b.bets.placeBet({ requestId: 'ec21-request', playerId: ALICE, roundId, slot: 1, amount: 5_000, autoCashoutCents: null });
      await b.until('the debit is held by the wallet', () => b.wallet.heldRequests().length > 0);
      // Betting closes while the debit has no answer.
      b.clock?.advanceTo(CONFIG.bettingDurationMs);
      const answer = await b.drive(placing);
      expect(answer).toMatchObject({ outcome: 'REJECTED', code: 'WALLET_UNAVAILABLE' });
      await b.until('the rollback has a final answer', async () => (await txRows(b, answer.outcome === 'REJECTED' ? (answer.betId ?? '') : '')).some((row) => row.type === 'ROLLBACK' && row.status !== 'PENDING'));
      const betId = answer.outcome === 'REJECTED' ? (answer.betId ?? '') : '';
      const heldCount = b.wallet.heldRequests().length;
      // W-1: no debit attempt after the close; the held ones are all older than the rollback.
      const requests = b.wallet.receivedRequests();
      const firstRollback = requests.find((request) => request.call === 'rollback');
      expect(requests.filter((request) => request.call === 'debit' && firstRollback !== undefined && request.index > firstRollback.index)).toEqual([]);
      expect(b.alerts.map((alert) => alert.code)).toContain('DEBIT_CANCELLED_UNRESOLVED');
      expect(b.wallet.ledger.balanceOf(ALICE)).toBe(100_000);

      // The network now delivers every held copy of the debit.
      const lateAnswers = b.wallet.heldRequests().map((held) => b.wallet.releaseHeld(held.index));
      expect(lateAnswers.length).toBe(heldCount);
      await pause(150);
      await b.pump();
      expect((await betRow(b, betId))?.status).toBe('CANCELLED');
      expect((await txRows(b, betId)).find((row) => row.type === 'DEBIT')?.status).toBe('UNRESOLVED');
      process.stderr.write(`[J2-S1 EC-21 ${mode}] ${JSON.stringify({ heldCopies: heldCount, lateAnswers: lateAnswers.map((late) => late.body), balance: b.wallet.ledger.balanceOf(ALICE), walletTx: await txRows(b, betId), alerts: countBy(b.alerts.map((alert) => alert.code)) })}\n`);
      // The player must not be out of pocket for a bet that does not exist.
      expect(b.wallet.ledger.balanceOf(ALICE)).toBe(100_000);
      expect(movementRuleViolations(b.wallet)).toEqual([]);
    };
    if (mode === 'REFUSED') {
      it(title + ': the late debit is refused, the player keeps the stake', body, 30_000);
    } else {
      // The game cannot be right alone in this mode (D-051, D-057 W-6): the gap stays OPEN until
      // the wallet team answers P-3. The test shows the loss: 5 000 XOF debited for no bet.
      it.fails(title + ' — EC-21 OPEN: the player is debited for a bet that does not exist, and nothing in the game sees it before the reconciliation', body, 30_000);
    }
  }

  it('debit that times out at betting close (mute wallet, effect applied or not): bet refused, rollback replayed until answered, no debit left standing', async () => {
    for (const effect of ['APPLIED', 'NOT_APPLIED'] as const) {
      const { b, roundId } = await open({ config: CONFIG, players: { [ALICE]: 100_000 }, chainLabel: `timeout-${effect}`, walletTimeoutsMs: TIMEOUTS, betsSettings: SETTINGS });
      b.wallet.injectFault({ call: 'debit', fault: { kind: 'NO_RESPONSE', effect, connection: 'KEPT_OPEN' }, times: 100 });
      // The rollback itself is lost twice before it gets through.
      b.wallet.injectFault({ call: 'rollback', fault: { kind: 'NO_RESPONSE', effect: 'NOT_APPLIED', connection: 'CUT' }, times: 2 });
      const placing = b.bets.placeBet({ requestId: `timeout-${effect}`, playerId: ALICE, roundId, slot: 1, amount: 7_000, autoCashoutCents: 150 });
      await b.until('a debit was attempted', () => b.wallet.receivedRequests().some((request) => request.call === 'debit'));
      b.clock?.advanceTo(CONFIG.bettingDurationMs);
      const answer = await b.drive(placing);
      expect(answer).toMatchObject({ outcome: 'REJECTED', code: 'WALLET_UNAVAILABLE' });
      await b.noPendingMovement();
      expect(b.wallet.ledger.balanceOf(ALICE)).toBe(100_000);
      const applied = [...movementsByBet(b.wallet).values()][0] ?? { debit: [], credit: [], rollback: [] };
      expect(applied).toEqual(effect === 'APPLIED' ? { debit: [7_000], credit: [], rollback: [7_000] } : { debit: [], credit: [], rollback: [] });
      // The engine never played the bet.
      expect(b.tap.events('engine.bet_registered')).toEqual([]);
      await b.close();
      bench = null;
    }
  }, QUIET_SERVER_WAIT_MS + 60_000);

  it('EC-50 (b) — a debit delivered twice by the network (first copy applied, answer 401 REPLAYED_REQUEST): refused and rolled back like an unknown outcome (D-067)', async () => {
    const { b, roundId } = await open({ config: CONFIG, players: { [ALICE]: 100_000 }, chainLabel: 'ec50-b', walletTimeoutsMs: TIMEOUTS, betsSettings: SETTINGS });
    b.wallet.injectFault({ call: 'debit', fault: { kind: 'DUPLICATE_DELIVERY' }, times: 1 });
    const answer = await b.drive(b.bets.placeBet({ requestId: 'ec50-b', playerId: ALICE, roundId, slot: 1, amount: 9_000, autoCashoutCents: null }));
    expect(answer).toMatchObject({ outcome: 'REJECTED', code: 'INTERNAL_ERROR' });
    await b.noPendingMovement();
    expect([...movementsByBet(b.wallet).values()]).toEqual([{ debit: [9_000], credit: [], rollback: [9_000] }]);
    expect(b.wallet.ledger.balanceOf(ALICE)).toBe(100_000);
    expect(b.tap.events('engine.bet_registered')).toEqual([]);
    expect(b.alerts.map((alert) => alert.code)).toContain('DEBIT_CANCELLED_UNRESOLVED');
  }, QUIET_SERVER_WAIT_MS + 30_000);

  it('EC-31 — two debits whose OK answers are crossed by the wallet: neither is taken for the other, both bets end with exactly one debit', async () => {
    const { b, roundId } = await open({ config: CONFIG, players: { [ALICE]: 100_000, [BRUNO]: 100_000 }, chainLabel: 'ec31', walletTimeoutsMs: TIMEOUTS, betsSettings: SETTINGS });
    b.wallet.injectFault({ call: 'debit', fault: { kind: 'CROSS_RESPONSES' }, times: 2 });
    const answers = await b.drive(
      Promise.all([
        b.bets.placeBet({ requestId: 'ec31-a', playerId: ALICE, roundId, slot: 1, amount: 3_000, autoCashoutCents: null }),
        b.bets.placeBet({ requestId: 'ec31-b', playerId: BRUNO, roundId, slot: 1, amount: 4_000, autoCashoutCents: null }),
      ]),
    );
    expect(answers.map((answer) => answer.outcome)).toEqual(['ACCEPTED', 'ACCEPTED']);
    expect([...movementsByBet(b.wallet).values()].map((entry) => entry.debit).sort()).toEqual([[3_000], [4_000]]);
    expect(b.wallet.ledger.balanceOf(ALICE)).toBe(97_000);
    expect(b.wallet.ledger.balanceOf(BRUNO)).toBe(96_000);
  }, QUIET_SERVER_WAIT_MS + 30_000);

  it('EC-50 (a) CLOSED (J2-M5, safety rollback) — a REFUSAL crossed with an OK: the player whose debit WAS applied reads the refusal of the other, the bet is refused, and the stake comes back', async () => {
    // ALICE has 100 000, BRUNO has 50: the debit of BRUNO is refused (INSUFFICIENT_FUNDS), the
    // debit of ALICE is applied, and the wallet (or a device in front of it) crosses the answers.
    const { b, roundId } = await open({ config: CONFIG, players: { [ALICE]: 100_000, [BRUNO]: 50 }, chainLabel: 'ec50-a', walletTimeoutsMs: TIMEOUTS, betsSettings: SETTINGS });
    b.wallet.injectFault({ call: 'debit', fault: { kind: 'CROSS_RESPONSES' }, times: 2 });
    const [alice, bruno] = await b.drive(
      Promise.all([
        b.bets.placeBet({ requestId: 'ec50-a-alice', playerId: ALICE, roundId, slot: 1, amount: 6_000, autoCashoutCents: null }),
        b.bets.placeBet({ requestId: 'ec50-a-bruno', playerId: BRUNO, roundId, slot: 1, amount: 6_000, autoCashoutCents: null }),
      ]),
    );
    await b.noPendingMovement();
    await pause(300);
    process.stderr.write(`[J2-S1 EC-50a] ${JSON.stringify({ alice, bruno, aliceBalance: b.wallet.ledger.balanceOf(ALICE), brunoBalance: b.wallet.ledger.balanceOf(BRUNO), movements: [...movementsByBet(b.wallet).values()] })}\n`);
    // What must hold: a player whose bet was refused holds all its money.
    if (alice?.outcome === 'REJECTED') {
      expect(b.wallet.ledger.balanceOf(ALICE)).toBe(100_000);
    } else {
      expect(b.wallet.ledger.balanceOf(ALICE)).toBe(94_000);
    }
    expect(b.wallet.ledger.balanceOf(BRUNO)).toBe(50);
    // J3-S0 — confirmation of the closure (the test was flipped from `it.fails` by the
    // coordinator, body unchanged; what follows is added so that the proof is not one balance).
    // The stake came back by ONE rollback of the exact amount, nothing was credited, the bet
    // the wallet never debited moved nothing, and the engine never played a refused bet.
    const applied = [...movementsByBet(b.wallet).values()];
    expect(applied.every((entry) => entry.credit.length === 0)).toBe(true);
    if (alice?.outcome === 'REJECTED') {
      expect(applied).toEqual([{ debit: [6_000], credit: [], rollback: [6_000] }]);
    }
    await b.tap.refresh();
    const registered = new Set(b.tap.events('engine.bet_registered').map((event) => event.betId));
    for (const answer of [alice, bruno]) {
      if (answer?.outcome === 'REJECTED' && answer.betId !== null) {
        expect(registered.has(answer.betId)).toBe(false);
      }
    }
    // A player who could not pay never plays: BRUNO read the OK of ALICE and is NOT accepted.
    expect(bruno?.outcome).toBe('REJECTED');
    const stillOpen = await b.pool.query<{ status: string }>(`SELECT status FROM bets WHERE status IN ('PENDING', 'ACTIVE')`);
    expect(stillOpen.rows).toEqual([]);
  }, QUIET_SERVER_WAIT_MS + 30_000);

  it('a credit the wallet refuses for good: not replayed, the bet stays CASHED, two alerts, the gain is listed as owed (D-062, D-066) — and a credit lost, garbled or rejected is replayed until it is paid once', async () => {
    const { b, roundId } = await open({ config: { ...CONFIG, maxMultiplierCents: 100_000 }, players: { [ALICE]: 100_000, [BRUNO]: 100_000 }, chainLabel: 'credit-refused', walletTimeoutsMs: TIMEOUTS, betsSettings: SETTINGS });
    const [refused, replayed] = await b.drive(
      Promise.all([
        b.bets.placeBet({ requestId: 'credit-refused', playerId: ALICE, roundId, slot: 1, amount: 10_000, autoCashoutCents: null }),
        b.bets.placeBet({ requestId: 'credit-replayed', playerId: BRUNO, roundId, slot: 1, amount: 10_000, autoCashoutCents: null }),
      ]),
    );
    if (refused?.outcome !== 'ACCEPTED' || replayed?.outcome !== 'ACCEPTED') {
      throw new Error('both bets must be accepted');
    }
    const refusedTx = `${refused.bet.betId}:credit`;
    const replayedTx = `${replayed.bet.betId}:credit`;
    b.wallet.injectFault({ call: 'credit', txId: refusedTx, fault: { kind: 'HTTP_ERROR', status: 200, effect: 'NOT_APPLIED', body: JSON.stringify({ outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' }) }, times: 1 });
    for (const fault of [
      { kind: 'NO_RESPONSE', effect: 'APPLIED', connection: 'CUT' },
      { kind: 'RAW_BODY', body: 'not json' },
      { kind: 'HTTP_ERROR', status: 500, effect: 'NOT_APPLIED' },
      { kind: 'DUPLICATE_DELIVERY' },
      { kind: 'EXTRA_FIELDS', fields: { unexpected: true } },
    ] as const) {
      b.wallet.injectFault({ call: 'credit', txId: replayedTx, fault, times: 1 });
    }
    // The run starts; both players cash out at once (1.00x: the gain is the stake).
    b.clock?.advanceTo(CONFIG.bettingDurationMs);
    await b.until('the round starts', () => b.tap.events('engine.round_started').length > 0);
    const crashedAtStart = b.tap.events('engine.round_crashed').length > 0;
    await b.requestCashout({ betId: refused.bet.betId, playerId: ALICE, requestId: 'cash-refused' });
    await b.requestCashout({ betId: replayed.bet.betId, playerId: BRUNO, requestId: 'cash-replayed' });
    await b.engineIdle();
    if (crashedAtStart) {
      throw new Error('the fictitious chain of this test starts with a round at 1.00x: change its label');
    }
    await b.until('the refused credit is final', async () => (await txRows(b, refused.bet.betId)).some((row) => row.type === 'CREDIT' && row.status === 'REFUSED'));
    await b.until('the replayed credit is paid', async () => (await txRows(b, replayed.bet.betId)).some((row) => row.type === 'CREDIT' && row.status === 'SUCCEEDED'));

    // --- the credit refused for good ---
    const requestsBefore = b.wallet.receivedRequests().filter((request) => request.txId === refusedTx).length;
    await pause(400);
    await b.pump();
    expect(b.wallet.receivedRequests().filter((request) => request.txId === refusedTx).length).toBe(requestsBefore);
    expect(requestsBefore).toBe(1);
    expect((await betRow(b, refused.bet.betId))?.status).toBe('CASHED');
    expect(b.wallet.ledger.balanceOf(ALICE)).toBe(90_000);
    const codes = b.alerts.map((alert) => alert.code);
    expect(codes).toContain('WALLET_MOVEMENT_REFUSED');
    expect(codes).toContain('CREDIT_REFUSED_PAYOUT_DUE');
    const report = await b.bets.refusedCreditsReport();
    expect(JSON.stringify(report)).toContain(refusedTx);
    expect(JSON.stringify(report)).toContain('10000');

    // --- the credit replayed through five failures: paid exactly once ---
    expect(movementsByBet(b.wallet).get(replayed.bet.betId)).toEqual({ debit: [10_000], credit: [10_000], rollback: [] });
    expect(b.wallet.ledger.balanceOf(BRUNO)).toBe(100_000);
    expect(b.wallet.receivedRequests().filter((request) => request.txId === replayedTx).length).toBeGreaterThanOrEqual(5);
  }, QUIET_SERVER_WAIT_MS + 60_000);

  it('the wallet is down for a whole run: the round plays, closes and settles, the gains are owed and are paid once when the wallet is back', async () => {
    const { b, roundId } = await open({ config: { ...CONFIG, maxMultiplierCents: 100_000 }, players: { [ALICE]: 100_000, [BRUNO]: 100_000 }, chainLabel: 'wallet-down', walletTimeoutsMs: TIMEOUTS, betsSettings: SETTINGS });
    const [auto, lost] = await b.drive(
      Promise.all([
        b.bets.placeBet({ requestId: 'down-auto', playerId: ALICE, roundId, slot: 1, amount: 2_000, autoCashoutCents: 101 }),
        b.bets.placeBet({ requestId: 'down-lost', playerId: BRUNO, roundId, slot: 1, amount: 3_000, autoCashoutCents: 100_000 }),
      ]),
    );
    if (auto?.outcome !== 'ACCEPTED' || lost?.outcome !== 'ACCEPTED') {
      throw new Error('both bets must be accepted');
    }
    b.wallet.setUnavailable(true);
    b.clock?.advanceTo(CONFIG.bettingDurationMs + Math.log(1000) / CONFIG.growthRatePerMs + CONFIG.crashedDurationMs + 1);
    await b.until('the round is settled with the wallet down', () => b.tap.events('engine.round_settled').length > 0);
    const crash = b.tap.events('engine.round_crashed')[0];
    const autoWon = (crash?.crashPointCents ?? 0) >= 101;
    expect((await betRow(b, auto.bet.betId))?.status).toBe(autoWon ? 'CASHED' : 'LOST');
    expect(b.wallet.ledger.balanceOf(ALICE)).toBe(98_000);
    await pause(300);
    b.wallet.setUnavailable(false);
    await b.noPendingMovement();
    expect(b.wallet.ledger.balanceOf(ALICE)).toBe(autoWon ? 98_000 + 2_020 : 98_000);
    expect(b.wallet.ledger.balanceOf(BRUNO)).toBe(crash?.crashPointCents === 100_000 ? 97_000 + 3_000_000 : 97_000);
    expect(movementRuleViolations(b.wallet)).toEqual([]);
    expect(autoWon).toBe(true);
  }, QUIET_SERVER_WAIT_MS + 60_000);
});
