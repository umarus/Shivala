import type { EngineEvent, GameConfig } from '@shivala/protocol';
import { TEST_GAME_CONFIG, deriveTxId, parseServerMessage, refusedCreditSchema, refusedCreditsReportSchema } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import * as v from 'valibot';

import { forcedCashoutCents } from './money.js';
import { RefusedCreditPayoutError } from './service.js';
import type { BetsHarness, BetsHarnessOptions } from './testing/harness.js';
import { TEST_PLAYER, acceptBet, eventually, pause, readBet, readWalletTx, startBetsHarness, walletTxSettles } from './testing/harness.js';

// Integration (CONVENTIONS §8), PLAN J2-M4: cashouts, gains and the delivery of the credits.
// The real service on a real PostgreSQL, the real signed client against the simulated wallet
// over HTTP, the engine double. Every money path has its replay test here.

const START_BALANCE = 100_000;
const REFUSED = (code: string): string => JSON.stringify({ outcome: 'REFUSED', code });
const REJECTED = (code: string): string => JSON.stringify({ outcome: 'ERROR', code });

describe('bets service: cashouts, gains and delivery of the credits (J2-M4)', () => {
  let h: BetsHarness;
  const start = async (options: BetsHarnessOptions = {}): Promise<BetsHarness> => {
    h = await startBetsHarness(options);
    return h;
  };
  afterEach(async () => {
    await h.close();
  });

  /** A round in `RUNNING` with one accepted bet of `TEST_PLAYER`. */
  const runningBet = async (overrides: { amount?: number; autoCashoutCents?: number | null; config?: Partial<GameConfig> } = {}) => {
    const roundId = await h.engine.openRound(overrides.config === undefined ? {} : { config: overrides.config });
    const betId = await acceptBet(h, roundId, { amount: overrides.amount ?? 1_000, autoCashoutCents: overrides.autoCashoutCents ?? null });
    await h.engine.startRound();
    return { roundId, betId, creditTxId: deriveTxId(betId, 'CREDIT') };
  };
  const lastEvent = (): EngineEvent => {
    const event = h.engine.emitted.at(-1);
    if (event === undefined) throw new Error('the engine double emitted nothing');
    return event;
  };
  const creditMovements = (betId: string) => h.wallet.ledger.movements().filter((movement) => movement.txId === deriveTxId(betId, 'CREDIT'));
  const alertCodes = () => h.alerts.map((alert) => alert.code);

  describe('a decision of the engine becomes a gain, once', () => {
    it('cashes the bet, records the credit in the same transaction, credits the wallet once and tells the player (D-021, D-053, D-070)', async () => {
      await start({ service: { maskPlayerName: () => 'P***1' } });
      const { roundId, betId, creditTxId } = await runningBet({ amount: 1_500 });
      await h.engine.decideCashout(betId, { multiplierCents: 237, requestId: 'cashout-req-1' });

      // floor(1 500 x 2.37) = 3 555.
      expect(await readBet(h.pool, betId)).toEqual({ status: 'CASHED', trigger: 'CASHOUT_DECIDED', multiplier: 237, payout: 3_555 });
      expect(await walletTxSettles(h, creditTxId)).toEqual({ status: 'SUCCEEDED', attempts: 1, amount: 3_555, walletCode: null });
      expect(creditMovements(betId)).toHaveLength(1);
      expect(h.balanceOf()).toBe(START_BALANCE - 1_500 + 3_555);

      // `bet.cashed` leaves at the decision with the last balance the wallet gave (after the
      // debit: the game adds nothing to it, D-062); `balance.updated` follows the credit.
      await eventually(() => h.broadcasts.length, (count) => count === 4);
      expect(h.broadcasts).toEqual([
        // The bet became ACTIVE: the public feed says so, under the masked name (J3-M1).
        { audience: { kind: 'ALL' }, message: { type: 'feed.bet', roundId, player: 'P***1', amount: 1_500 } },
        { audience: { kind: 'PLAYER', playerId: TEST_PLAYER }, message: { type: 'bet.cashed', betId, roundId, requestId: 'cashout-req-1', kind: 'MANUAL', multiplier: 237, payout: 3_555, balance: START_BALANCE - 1_500 } },
        { audience: { kind: 'ALL' }, message: { type: 'feed.cashout', roundId, player: 'P***1', amount: 1_500, multiplier: 237, payout: 3_555 } },
        {
          audience: { kind: 'PLAYER', playerId: TEST_PLAYER },
          message: { type: 'balance.updated', balance: START_BALANCE - 1_500 + 3_555, cause: 'CREDIT', bet: { betId, roundId, slot: 1, amount: 1_500, autoCashout: null, status: 'CASHED', multiplier: 237, payout: 3_555 } },
        },
      ]);
      // Protocol version 5: what was published is what the client accepts.
      for (const { message } of h.broadcasts) expect(parseServerMessage(JSON.parse(JSON.stringify(message))).ok).toBe(true);
      // No public feed without a masked nickname (R-8): never a playerId in a message to all.
      expect(JSON.stringify(h.broadcasts.filter((entry) => entry.audience.kind === 'ALL'))).not.toContain(TEST_PLAYER);
      expect(await h.service.playerState({ playerId: TEST_PLAYER })).toMatchObject({ bets: [{ betId, status: 'CASHED', cashoutMultiplierCents: 237, payout: 3_555 }], balance: START_BALANCE - 1_500 + 3_555 });
      expect(h.alerts).toEqual([]);
    });

    it('REPLAY — the same decision delivered twice, then ten more times on two instances: one bet cashed, one credit row, one movement', async () => {
      await start();
      const { betId, creditTxId } = await runningBet();
      await h.engine.decideCashout(betId, { multiplierCents: 180 });
      const decision = lastEvent();
      const replica = h.newService();

      expect(await h.service.applyEngineEvent(decision)).toEqual({ disposition: 'DUPLICATE', acknowledge: true, anomaly: false });
      const replays = await Promise.all(Array.from({ length: 10 }, (_, index) => (index % 2 === 0 ? h.service : replica).applyEngineEvent(decision)));
      expect(new Set(replays.map((application) => application.disposition))).toEqual(new Set(['DUPLICATE']));

      await walletTxSettles(h, creditTxId);
      await pause(120);
      expect(await readWalletTx(h.pool, creditTxId)).toEqual({ status: 'SUCCEEDED', attempts: 1, amount: 1_800, walletCode: null });
      expect((await h.pool.query(`SELECT count(*)::int AS n FROM wallet_tx WHERE bet_id = $1 AND type = 'CREDIT'`, [betId])).rows).toEqual([{ n: 1 }]);
      expect((await h.pool.query(`SELECT count(*)::int AS n FROM bet_status_history WHERE bet_id = $1 AND to_status = 'CASHED'`, [betId])).rows).toEqual([{ n: 1 }]);
      expect(creditMovements(betId)).toHaveLength(1);
      expect(h.walletRequests('credit', creditTxId)).toBe(1);
      expect(h.balanceOf()).toBe(START_BALANCE - 1_000 + 1_800);
      expect(h.broadcasts.filter((entry) => entry.message.type === 'bet.cashed')).toHaveLength(1);
    });

    it('a second decision for a bet already cashed is an anomaly kept in full: no second credit (O-8)', async () => {
      await start();
      const { betId, creditTxId } = await runningBet();
      await h.engine.decideCashout(betId, { multiplierCents: 150 });
      await h.engine.decideCashout(betId, { multiplierCents: 900 });
      const second = lastEvent();

      expect(await readBet(h.pool, betId)).toMatchObject({ status: 'CASHED', multiplier: 150, payout: 1_500 });
      expect((await h.pool.query(`SELECT anomaly, event FROM engine_events_applied WHERE seq = $1`, [second.seq])).rows).toEqual([{ anomaly: 'ENGINE_EVENT_ANOMALY', event: second }]);
      expect(alertCodes()).toEqual(['ENGINE_EVENT_ANOMALY']);
      await walletTxSettles(h, creditTxId);
      expect(creditMovements(betId).map((movement) => movement.amount)).toEqual([1_500]);
    });
  });

  describe('forced cashouts and bounds of a gain (D-019, D-032)', () => {
    it('MAX_PAYOUT: the forced cashout at the threshold of the bet pays exactly the maximum payout, not a franc more', async () => {
      await start({ balance: 1_000_000 });
      // 7 777 x 12.86 = 100 012.22: the first hundredth that reaches the cap of 100 000.
      const config = { maxPayoutPerBet: 100_000, maxBet: 100_000 };
      const { betId, creditTxId } = await runningBet({ amount: 7_777, config });
      const threshold = forcedCashoutCents(7_777, 100_000);
      expect(threshold).toBe(1_286);
      await h.engine.decideCashout(betId, { kind: 'MAX_PAYOUT', multiplierCents: threshold });

      expect(await readBet(h.pool, betId)).toEqual({ status: 'CASHED', trigger: 'CASHOUT_DECIDED', multiplier: 1_286, payout: 100_000 });
      expect(await walletTxSettles(h, creditTxId)).toMatchObject({ status: 'SUCCEEDED', amount: 100_000 });
      expect(h.balanceOf()).toBe(1_000_000 - 7_777 + 100_000);
      expect(h.alerts).toEqual([]);
    });

    it('MAX_MULTIPLIER: every bet still active is cashed at the maximum of the round before the crash, and none is lost', async () => {
      await start();
      const roundId = await h.engine.openRound({ config: { maxMultiplierCents: 5_000 } });
      const first = await acceptBet(h, roundId, { amount: 1_000 });
      const second = await acceptBet(h, roundId, { amount: 333, slot: 2 });
      await h.engine.startRound();
      // The decisions precede `engine.round_crashed` in the stream (D-062).
      await h.engine.decideCashout(first, { kind: 'MAX_MULTIPLIER', multiplierCents: 5_000 });
      await h.engine.decideCashout(second, { kind: 'MAX_MULTIPLIER', multiplierCents: 5_000 });
      await h.engine.crashRound(5_000);

      expect(await readBet(h.pool, first)).toMatchObject({ status: 'CASHED', multiplier: 5_000, payout: 50_000 });
      expect(await readBet(h.pool, second)).toMatchObject({ status: 'CASHED', multiplier: 5_000, payout: 16_650 });
      await walletTxSettles(h, deriveTxId(first, 'CREDIT'));
      await walletTxSettles(h, deriveTxId(second, 'CREDIT'));
      expect(h.balanceOf()).toBe(START_BALANCE - 1_000 - 333 + 50_000 + 16_650);
      expect((await h.pool.query(`SELECT count(*)::int AS n FROM bets WHERE round_id = $1 AND status = 'LOST'`, [roundId])).rows).toEqual([{ n: 0 }]);
      expect(h.alerts).toEqual([]);
    });

    it('no gain ever exceeds amount x crash point: a round of mixed bets, checked against the wallet to the franc', async () => {
      await start({ balance: 10_000_000 });
      const crashPointCents = 412;
      const roundId = await h.engine.openRound();
      const stakes = [100, 333, 777, 1_000, 2_501, 9_999, 15_000, 99_999];
      const players = stakes.map((_, index) => `crowd-${String(index)}`);
      for (const player of players) h.wallet.ledger.setBalance(player, 1_000_000);
      const bets = await Promise.all(stakes.map((amount, index) => acceptBet(h, roundId, { amount, playerId: players[index] ?? '', autoCashoutCents: index === 0 || index === 3 ? 150 + index * 20 : null })));
      await h.engine.startRound();
      // Decisions at multipliers up to the crash point, the last one exactly at it (D-020); two bets never cash out.
      const decided = [101, 150, 199, 210, 333, 412];
      for (const [index, multiplierCents] of decided.entries()) {
        const auto = index % 3 === 0;
        await h.engine.decideCashout(bets[index] ?? '', auto ? { kind: 'AUTO', multiplierCents: 150 + index * 20 } : { multiplierCents });
      }
      await h.engine.crashRound(crashPointCents);
      await eventually(async () => (await h.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM wallet_tx WHERE type = 'CREDIT' AND status = 'PENDING'`)).rows[0]?.n, (n) => n === 0);

      const rows = (await h.pool.query<{ id: string; amount: string; status: string; cashout_multiplier: string | null; payout: string | null }>(`SELECT id, amount, status, cashout_multiplier, payout FROM bets WHERE round_id = $1`, [roundId])).rows;
      expect(rows.filter((row) => row.status === 'CASHED')).toHaveLength(6);
      expect(rows.filter((row) => row.status === 'LOST')).toHaveLength(2);
      for (const row of rows) {
        if (row.payout === null) continue;
        // payout x 100 <= amount x crash point, in integers.
        expect(BigInt(row.payout) * 100n <= BigInt(row.amount) * BigInt(crashPointCents), row.id).toBe(true);
        expect(Number(row.cashout_multiplier)).toBeLessThanOrEqual(crashPointCents);
      }
      // The wallet moved exactly what the database says, and nothing else.
      for (const [index, player] of players.entries()) {
        const row = rows.find((candidate) => candidate.id === bets[index]);
        expect(h.balanceOf(player), player).toBe(1_000_000 - (stakes[index] ?? 0) + Number(row?.payout ?? 0));
      }
      const credited = h.wallet.ledger.movements().filter((movement) => movement.type === 'CREDIT').reduce((sum, movement) => sum + movement.amount, 0);
      expect(credited).toBe(rows.reduce((sum, row) => sum + Number(row.payout ?? 0), 0));
    });
  });

  describe('a decision is cross-checked before any money moves (D-060)', () => {
    it.each([
      ['AUTO at a multiplier that is not the target of the bet', { kind: 'AUTO', multiplierCents: 199 }, 'AUTO_NOT_AT_TARGET'],
      ['a multiplier above the maximum of the round', { kind: 'MANUAL', multiplierCents: TEST_GAME_CONFIG.maxMultiplierCents + 1 }, 'ABOVE_MAX_MULTIPLIER'],
      ['a decision that names another player', { kind: 'MANUAL', multiplierCents: 150, playerId: 'player-2002' }, 'PLAYER_MISMATCH'],
      ['a manual decision above the target of the bet', { kind: 'MANUAL', multiplierCents: 201 }, 'MANUAL_ABOVE_TARGET'],
      ['a forced cashout away from the threshold of the bet', { kind: 'MAX_PAYOUT', multiplierCents: 300 }, 'MAX_PAYOUT_NOT_AT_THRESHOLD'],
    ] as const)('%s: no credit, the event kept as a disputed gain, alert ENGINE_DECISION_REJECTED, the bet follows its round', async (_label, decision, reason) => {
      await start();
      const { roundId, betId, creditTxId } = await runningBet({ autoCashoutCents: 200 });
      await h.engine.decideCashout(betId, decision);
      const rejected = lastEvent();

      expect(await readBet(h.pool, betId)).toMatchObject({ status: 'ACTIVE', payout: null });
      expect(await readWalletTx(h.pool, creditTxId)).toBeNull();
      expect((await h.pool.query(`SELECT anomaly, event FROM engine_events_applied WHERE seq = $1`, [rejected.seq])).rows).toEqual([{ anomaly: 'ENGINE_DECISION_REJECTED', event: rejected }]);
      expect(h.alerts).toMatchObject([{ code: 'ENGINE_DECISION_REJECTED', context: { betId, roundId, reason, seq: rejected.seq } }]);
      expect(h.broadcasts).toEqual([]);

      // The cursor advanced (O-8): the round goes on, and the bet is lost with it.
      await h.engine.crashRound(250);
      expect(await readBet(h.pool, betId)).toMatchObject({ status: 'LOST' });
      await pause(100);
      expect(h.walletRequests('credit', creditTxId)).toBe(0);
      expect(h.balanceOf()).toBe(START_BALANCE - 1_000);
    });

    it('a decision before the start of the round, or for a bet that never played, moves nothing', async () => {
      await start();
      const roundId = await h.engine.openRound();
      const betId = await acceptBet(h, roundId);
      // The round has not started: `engine.round_started` is not applied.
      await h.engine.decideCashout(betId, { multiplierCents: 120 });
      expect(await readBet(h.pool, betId)).toMatchObject({ status: 'ACTIVE' });
      await h.engine.decideCashout('no-such-bet', { multiplierCents: 120 });
      expect(alertCodes()).toEqual(['ENGINE_DECISION_REJECTED', 'ENGINE_EVENT_ANOMALY']);
      expect((await h.pool.query(`SELECT count(*)::int AS n FROM wallet_tx WHERE type = 'CREDIT'`)).rows).toEqual([{ n: 0 }]);
    });
  });

  describe('the credit is replayed until the wallet gives a final answer (SPEC §6)', () => {
    it('REPLAY — a credit that times out, then succeeds: paid once', async () => {
      await start({ creditTimeoutMs: 150 });
      const { betId, creditTxId } = await runningBet();
      h.wallet.injectFault({ call: 'credit', txId: creditTxId, times: 1, fault: { kind: 'NO_RESPONSE', effect: 'NOT_APPLIED', connection: 'KEPT_OPEN' } });
      await h.engine.decideCashout(betId, { multiplierCents: 300 });

      // The bet is cashed at once: the gain does not wait for the wallet (D-025, D-026).
      expect(await readBet(h.pool, betId)).toMatchObject({ status: 'CASHED', payout: 3_000 });
      expect(await walletTxSettles(h, creditTxId)).toMatchObject({ status: 'SUCCEEDED', attempts: 2, amount: 3_000 });
      expect(h.walletCalls.filter((call) => call.call === 'credit').map((call) => call.outcome)).toEqual(['UNKNOWN', 'OK']);
      expect(creditMovements(betId)).toHaveLength(1);
      expect(h.balanceOf()).toBe(START_BALANCE - 1_000 + 3_000);
      expect(h.alerts).toEqual([]);
    });

    it('REPLAY — the answer of the credit is lost AFTER its effect: the replay of the same txId moves nothing more', async () => {
      await start();
      const { betId, creditTxId } = await runningBet();
      h.wallet.injectFault({ call: 'credit', txId: creditTxId, times: 1, fault: { kind: 'NO_RESPONSE', effect: 'APPLIED', connection: 'CUT' } });
      await h.engine.decideCashout(betId, { multiplierCents: 250 });

      expect(await walletTxSettles(h, creditTxId)).toMatchObject({ status: 'SUCCEEDED', attempts: 2 });
      expect(h.walletRequests('credit', creditTxId)).toBe(2);
      // Two requests, ONE movement: the wallet replayed its first answer (D-034).
      expect(creditMovements(betId)).toHaveLength(1);
      expect(h.balanceOf()).toBe(START_BALANCE - 1_000 + 2_500);
      await eventually(() => h.broadcasts.filter((entry) => entry.message.type === 'balance.updated'), (messages) => messages.length === 1);
    });

    it('a credit that fails ten times then succeeds is paid once, with attempts = 11, each counted BEFORE its request (D-070)', async () => {
      await start();
      const { betId, creditTxId } = await runningBet();
      h.wallet.injectFault({ call: 'credit', txId: creditTxId, times: 10, fault: { kind: 'HTTP_ERROR', status: 503, effect: 'NOT_APPLIED' } });
      await h.engine.decideCashout(betId, { multiplierCents: 137 });

      expect(await walletTxSettles(h, creditTxId)).toEqual({ status: 'SUCCEEDED', attempts: 11, amount: 1_370, walletCode: null });
      expect(h.walletRequests('credit', creditTxId)).toBe(11);
      expect(creditMovements(betId)).toHaveLength(1);
      expect(h.balanceOf()).toBe(START_BALANCE - 1_000 + 1_370);
      // The trace of the row: attempts 1..11 while PENDING, then the final answer.
      const history = (await h.pool.query<{ to_status: string; attempts: number }>(`SELECT to_status, attempts FROM wallet_tx_history WHERE tx_id = $1 ORDER BY id`, [creditTxId])).rows;
      expect(history.map((row) => `${row.to_status}:${String(row.attempts)}`)).toEqual(['PENDING:0', ...Array.from({ length: 11 }, (_, index) => `PENDING:${String(index + 1)}`), 'SUCCEEDED:11']);
    });

    it('counts the attempt before the request leaves: the wallet never sees a request the database has not counted', async () => {
      await start();
      const { betId, creditTxId } = await runningBet();
      h.wallet.injectFault({ call: 'credit', txId: creditTxId, times: 1, fault: { kind: 'HOLD' } });
      await h.engine.decideCashout(betId, { multiplierCents: 200 });
      await eventually(() => h.wallet.heldRequests().length, (held) => held === 1);
      // The request is at the wallet, unanswered: it is already counted.
      expect(await readWalletTx(h.pool, creditTxId)).toMatchObject({ status: 'PENDING', attempts: 1 });
      h.wallet.releaseHeld(h.wallet.heldRequests()[0]?.index ?? -1);
      await walletTxSettles(h, creditTxId);
    });

    it('the wallet is down for the whole round: every bet is cashed and the round closes; no gain is lost once the wallet is back', async () => {
      await start({ creditTimeoutMs: 150 });
      const roundId = await h.engine.openRound();
      const first = await acceptBet(h, roundId, { amount: 2_000 });
      const second = await acceptBet(h, roundId, { amount: 500, slot: 2 });
      await h.engine.startRound();
      h.wallet.setUnavailable(true);
      await h.engine.decideCashout(first, { multiplierCents: 150 });
      await h.engine.decideCashout(second, { multiplierCents: 310 });
      await h.engine.crashRound(400);

      // D-025: the round is settled as soon as the gains are RECORDED; a slow wallet does not stop the game.
      // The engine double is `SETTLED` the instant it EMITS `engine.round_settled`; the service
      // applies that event a moment later. The fact to wait for is therefore the round of the
      // DATABASE (EC-55, TEST-REPORT §13: reading it right after the engine's own state fell
      // on `CRASHED` under load). What is then affirmed is a state, not a duration: the round
      // is settled WHILE both gains are still undelivered — the wallet is still down.
      await eventually(() => h.engine.roundState(), (state) => state === 'SETTLED');
      await eventually(async () => (await h.pool.query<{ state: string }>(`SELECT state FROM rounds WHERE id = $1`, [roundId])).rows[0]?.state, (state) => state === 'SETTLED');
      expect([(await readWalletTx(h.pool, deriveTxId(first, 'CREDIT')))?.status, (await readWalletTx(h.pool, deriveTxId(second, 'CREDIT')))?.status]).toEqual(['PENDING', 'PENDING']);
      await eventually(async () => (await readWalletTx(h.pool, deriveTxId(first, 'CREDIT')))?.attempts ?? 0, (attempts) => attempts >= 3);
      expect(h.balanceOf()).toBe(START_BALANCE - 2_500);
      expect(await readBet(h.pool, first)).toMatchObject({ status: 'CASHED', payout: 3_000 });

      h.wallet.setUnavailable(false);
      await walletTxSettles(h, deriveTxId(first, 'CREDIT'));
      await walletTxSettles(h, deriveTxId(second, 'CREDIT'));
      expect(h.balanceOf()).toBe(START_BALANCE - 2_500 + 3_000 + 1_550);
      expect(creditMovements(first)).toHaveLength(1);
      expect(creditMovements(second)).toHaveLength(1);
    });

    it('raises CREDIT_PENDING_TOO_LONG once when a credit stays undelivered beyond creditAlertAfterMs, and keeps replaying', async () => {
      await start({ creditTimeoutMs: 100, settings: { creditAlertAfterMs: 250 } });
      const { betId, creditTxId } = await runningBet();
      h.wallet.setUnavailable(true);
      await h.engine.decideCashout(betId, { multiplierCents: 200 });
      await eventually(alertCodes, (codes) => codes.includes('CREDIT_PENDING_TOO_LONG'));
      await pause(300);
      expect(alertCodes().filter((code) => code === 'CREDIT_PENDING_TOO_LONG')).toHaveLength(1);
      expect(h.alerts.find((alert) => alert.code === 'CREDIT_PENDING_TOO_LONG')).toMatchObject({ context: { txId: creditTxId, betId, amount: 2_000 } });
      h.wallet.setUnavailable(false);
      expect(await walletTxSettles(h, creditTxId)).toMatchObject({ status: 'SUCCEEDED' });
      expect(creditMovements(betId)).toHaveLength(1);
    });

    it('a credit whose answer carries an unknown field is delivered: no replay, no alert (D-049)', async () => {
      await start();
      const { betId, creditTxId } = await runningBet();
      h.wallet.injectFault({ call: 'credit', txId: creditTxId, times: 5, fault: { kind: 'EXTRA_FIELDS', fields: { loyaltyPoints: 12, traceId: 'abc' } } });
      await h.engine.decideCashout(betId, { multiplierCents: 200 });
      expect(await walletTxSettles(h, creditTxId)).toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
      await pause(120);
      expect(h.walletRequests('credit', creditTxId)).toBe(1);
      expect(h.alerts).toEqual([]);
    });

    it('an unreadable answer and a rejected request (ERROR) leave the credit PENDING: alert at once, replayed, paid once (D-049, D-070)', async () => {
      await start();
      const { betId, creditTxId } = await runningBet();
      h.wallet.injectFault({ call: 'credit', txId: creditTxId, times: 2, fault: { kind: 'HTTP_ERROR', status: 401, effect: 'NOT_APPLIED', body: REJECTED('INVALID_SIGNATURE') } });
      h.wallet.injectFault({ call: 'credit', txId: creditTxId, times: 2, fault: { kind: 'RAW_BODY', body: '<html>bad gateway</html>' } });
      await h.engine.decideCashout(betId, { multiplierCents: 200 });

      expect(await walletTxSettles(h, creditTxId)).toMatchObject({ status: 'SUCCEEDED', amount: 2_000 });
      // One alert for the rejected request, one for the unreadable answer: at the first occurrence of each, not at every replay.
      expect(h.alerts.filter((alert) => alert.code === 'WALLET_MOVEMENT_REFUSED').map((alert) => alert.context['walletCode'])).toEqual(['INVALID_SIGNATURE', null]);
      // `REFUSED` is the answer REFUSED of the wallet and nothing else: the row was never REFUSED.
      const statuses = (await h.pool.query<{ to_status: string }>(`SELECT DISTINCT to_status FROM wallet_tx_history WHERE tx_id = $1`, [creditTxId])).rows.map((row) => row.to_status).sort();
      expect(statuses).toEqual(['PENDING', 'SUCCEEDED']);
      expect((await h.pool.query(`SELECT count(*)::int AS n FROM refused_credits`)).rows).toEqual([{ n: 0 }]);
      // The unreadable answers were applied by the wallet: still one movement.
      expect(creditMovements(betId)).toHaveLength(1);
      expect(h.balanceOf()).toBe(START_BALANCE - 1_000 + 2_000);
    });
  });

  describe('a credit the wallet refuses for good (D-062, D-066)', () => {
    it.each(['DEBIT_NOT_FOUND', 'DEBIT_ROLLED_BACK'] as const)('REFUSED / %s: two alerts at the first refusal, the bet stays CASHED, the row is REFUSED, never replayed', async (code) => {
      await start();
      const { roundId, betId, creditTxId } = await runningBet();
      h.wallet.injectFault({ call: 'credit', txId: creditTxId, times: 50, fault: { kind: 'HTTP_ERROR', status: 200, effect: 'NOT_APPLIED', body: REFUSED(code) } });
      await h.engine.decideCashout(betId, { multiplierCents: 274 });

      expect(await walletTxSettles(h, creditTxId, 'REFUSED')).toEqual({ status: 'REFUSED', attempts: 1, amount: 2_740, walletCode: code });
      expect(await readBet(h.pool, betId)).toMatchObject({ status: 'CASHED', payout: 2_740 });
      await eventually(alertCodes, (codes) => codes.length === 2);
      expect(alertCodes()).toEqual(['WALLET_MOVEMENT_REFUSED', 'CREDIT_REFUSED_PAYOUT_DUE']);
      // The alert for customer service carries what is needed to act, as the contract describes it.
      const due = h.alerts[1]?.context;
      expect(v.is(refusedCreditSchema, due)).toBe(true);
      expect(due).toMatchObject({ betId, roundId, playerId: TEST_PLAYER, txId: creditTxId, amount: 2_740, walletRefusalCode: code, status: 'DUE', paidAtMs: null, paymentReference: null });

      // No replay: neither by the background loop, nor by a rebuild of the queue, nor by another instance.
      await h.service.rebuildCreditQueue();
      await h.newService().recover();
      await pause(200);
      expect(h.walletRequests('credit', creditTxId)).toBe(1);
      expect(creditMovements(betId)).toEqual([]);
      expect(h.balanceOf()).toBe(START_BALANCE - 1_000);
      expect(alertCodes()).toHaveLength(2);
    });

    it('the state customer service consults: the gain due, the overdue alert after 24 h, the payment recorded by an addition — and no second credit', async () => {
      await start();
      const { betId, creditTxId } = await runningBet({ amount: 5_000 });
      h.wallet.injectFault({ call: 'credit', txId: creditTxId, times: 50, fault: { kind: 'HTTP_ERROR', status: 200, effect: 'NOT_APPLIED', body: REFUSED('DEBIT_NOT_FOUND') } });
      await h.engine.decideCashout(betId, { multiplierCents: 137 });
      await walletTxSettles(h, creditTxId, 'REFUSED');

      const report = await h.service.refusedCreditsReport();
      expect(v.is(refusedCreditsReportSchema, report)).toBe(true);
      expect(report).toMatchObject({ due: [{ betId, txId: creditTxId, amount: 6_850, walletRefusalCode: 'DEBIT_NOT_FOUND', status: 'DUE' }], totals: { due: 1, overdue: 0, paid: 0 } });
      const entry = report.due[0];
      expect((entry?.payoutDueAtMs ?? 0) - (entry?.refusedAtMs ?? 0)).toBe(24 * 60 * 60 * 1_000);

      // Not overdue now, nor one second before the deadline; overdue once the database clock passed it.
      expect(await h.service.reportOverdueRefusedCredits()).toEqual([]);
      expect(await h.service.reportOverdueRefusedCredits(24 * 60 * 60 * 1_000 - 5_000)).toEqual([]);
      expect(await h.service.reportOverdueRefusedCredits(24 * 60 * 60 * 1_000 + 1)).toEqual([creditTxId]);
      expect(h.alerts.at(-1)).toMatchObject({ code: 'REFUSED_CREDIT_PAYOUT_OVERDUE', context: { betId, txId: creditTxId, amount: 6_850 } });
      // Once per credit, not at every turn of the loop.
      expect(await h.service.reportOverdueRefusedCredits(48 * 60 * 60 * 1_000)).toEqual([]);

      const paid = await h.service.recordRefusedCreditPayout({ txId: creditTxId, paidBy: 'customer-service:agent-7', paymentReference: 'BET360-PAY-000123' });
      expect(paid.txId).toBe(creditTxId);
      const after = await h.service.refusedCreditsReport();
      expect(v.is(refusedCreditsReportSchema, after)).toBe(true);
      expect(after).toMatchObject({ due: [], totals: { due: 0, overdue: 0, paid: 1 } });
      // A second record, or the record of a gain that is not owed, is refused.
      await expect(h.service.recordRefusedCreditPayout({ txId: creditTxId, paidBy: 'customer-service:agent-7', paymentReference: 'BET360-PAY-000124' })).rejects.toBeInstanceOf(RefusedCreditPayoutError);
      await expect(h.service.recordRefusedCreditPayout({ txId: 'unknown-bet:credit', paidBy: 'x', paymentReference: 'y' })).rejects.toBeInstanceOf(RefusedCreditPayoutError);
      // Traced; neither the bet nor its movement changed; the game issued no second credit (D-027, D-066).
      expect((await h.pool.query(`SELECT actor, payload FROM audit_log WHERE action = 'refused_credit.payout_recorded'`)).rows).toEqual([{ actor: 'customer-service:agent-7', payload: { txId: creditTxId, paymentReference: 'BET360-PAY-000123' } }]);
      expect(await readWalletTx(h.pool, creditTxId)).toMatchObject({ status: 'REFUSED', attempts: 1 });
      expect(await readBet(h.pool, betId)).toMatchObject({ status: 'CASHED', payout: 6_850 });
      await pause(120);
      expect(h.walletRequests('credit', creditTxId)).toBe(1);
      expect(await h.service.reportOverdueRefusedCredits(72 * 60 * 60 * 1_000)).toEqual([]);
    });
  });

  describe('a stop of the service never separates a gain from its credit', () => {
    it('stop BETWEEN the bet made CASHED and its credit row: neither exists, the cursor has not moved; the event applied again gives both (D-070)', async () => {
      let failing = true;
      await start({
        background: false,
        service: {
          beforeEngineEventStep: (step) => {
            if (failing && step === 'BET_CASHED_BEFORE_CREDIT_RECORD') throw new Error('simulated stop between the two writes');
          },
        },
      });
      const { betId, creditTxId } = await runningBet();
      const cursorBefore = (await h.pool.query(`SELECT last_seq::int FROM engine_event_cursor`)).rows;
      await expect(h.engine.decideCashout(betId, { multiplierCents: 220 })).rejects.toThrow('simulated stop');
      const decision = lastEvent();

      // Neither a CASHED bet without credit, nor a credit without a CASHED bet, nor a cursor past the decision.
      expect(await readBet(h.pool, betId)).toMatchObject({ status: 'ACTIVE', payout: null });
      expect(await readWalletTx(h.pool, creditTxId)).toBeNull();
      expect((await h.pool.query(`SELECT last_seq::int FROM engine_event_cursor`)).rows).toEqual(cursorBefore);
      expect((await h.pool.query(`SELECT count(*)::int AS n FROM engine_events_applied WHERE seq = $1`, [decision.seq])).rows).toEqual([{ n: 0 }]);
      expect(h.broadcasts).toEqual([]);

      // The event was not acknowledged: it is read again, by a restarted service.
      failing = false;
      const restarted = h.newService();
      expect(await restarted.applyEngineEvent(decision)).toEqual({ disposition: 'APPLY', acknowledge: true, anomaly: false });
      expect(await readBet(h.pool, betId)).toMatchObject({ status: 'CASHED', payout: 2_200 });
      expect(await walletTxSettles(h, creditTxId)).toMatchObject({ status: 'SUCCEEDED', attempts: 1, amount: 2_200 });
      expect(creditMovements(betId)).toHaveLength(1);
    });

    it('REPLAY — stop AFTER the gain is recorded and BEFORE the wallet is called: the restarted service delivers it, once', async () => {
      // The first life of the service records the gain and never reaches the wallet.
      await start({ background: false, service: { creditDispatcher: () => ({ schedule: () => undefined, rebuild: () => Promise.resolve(0), close: () => Promise.resolve() }) } });
      const { betId, creditTxId } = await runningBet();
      await h.engine.decideCashout(betId, { multiplierCents: 190 });
      expect(await readBet(h.pool, betId)).toMatchObject({ status: 'CASHED', payout: 1_900 });
      expect(await readWalletTx(h.pool, creditTxId)).toEqual({ status: 'PENDING', attempts: 0, amount: 1_900, walletCode: null });
      await h.service.stop();
      expect(h.walletRequests('credit', creditTxId)).toBe(0);
      expect(h.balanceOf()).toBe(START_BALANCE - 1_000);

      // Restart: the queue of the credits is rebuilt from `wallet_tx`.
      const restarted = h.newService();
      await restarted.recover();
      expect(await walletTxSettles(h, creditTxId)).toEqual({ status: 'SUCCEEDED', attempts: 1, amount: 1_900, walletCode: null });
      // Two replicas recover at the same time: still one movement.
      await Promise.all([h.newService().recover(), h.newService().recover()]);
      await pause(100);
      expect(creditMovements(betId)).toHaveLength(1);
      expect(h.balanceOf()).toBe(START_BALANCE - 1_000 + 1_900);
    });

    it('REPLAY — two instances send the same pending credit at the same time: one movement, the first recorded answer wins', async () => {
      await start({ background: false, service: { creditDispatcher: () => ({ schedule: () => undefined, rebuild: () => Promise.resolve(0), close: () => Promise.resolve() }) } });
      const { betId, creditTxId } = await runningBet();
      await h.engine.decideCashout(betId, { multiplierCents: 400 });
      h.wallet.injectFault({ call: 'credit', txId: creditTxId, times: 2, fault: { kind: 'DELAY', delayMs: 80 } });
      await Promise.all([h.newService().rebuildCreditQueue(), h.newService().rebuildCreditQueue()]);
      const tx = await walletTxSettles(h, creditTxId);
      expect(tx).toMatchObject({ status: 'SUCCEEDED', amount: 4_000 });
      expect(tx?.attempts).toBeLessThanOrEqual(2);
      expect(creditMovements(betId)).toHaveLength(1);
      expect(h.balanceOf()).toBe(START_BALANCE - 1_000 + 4_000);
    });
  });
});
