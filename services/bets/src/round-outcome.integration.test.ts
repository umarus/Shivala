import { BETS_INTERNAL_API, deriveTxId, parseServerMessage, recentRoundsResponseSchema, voidedRoundsResponseSchema } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import * as v from 'valibot';

import { createBetsHttpServer } from './http.js';
import type { BetsHarness, BetsHarnessOptions } from './testing/harness.js';
import { OTHER_PLAYER, TEST_PLAYER, acceptBet, eventually, pause, readBet, readWalletTx, startBetsHarness, walletTxSettles } from './testing/harness.js';

// Integration (CONVENTIONS §8), PLAN J2-M4: end of a round. Crash (bets still active are
// lost), voiding (refunds, confirmed cashouts stand), closure towards the engine (D-025),
// `recentRounds` and `voidedRounds`. Real service, real PostgreSQL, simulated wallet over HTTP.

const START_BALANCE = 100_000;

describe('bets service: outcome and closure of a round (J2-M4)', () => {
  let h: BetsHarness;
  const start = async (options: BetsHarnessOptions = {}): Promise<BetsHarness> => {
    h = await startBetsHarness(options);
    return h;
  };
  afterEach(async () => {
    await h.close();
  });

  const round = async (roundId: string) =>
    (
      await h.pool.query<{ state: string; voided: boolean; crash_point: string | null; seed: string | null; void_reason: string | null; voided_in_state: string | null; settled: boolean }>(
        `SELECT state, voided, crash_point, seed, void_reason, voided_in_state, settled_at IS NOT NULL AS settled FROM rounds WHERE id = $1`,
        [roundId],
      )
    ).rows[0];
  const closures = () => h.engine.roundClosures.map((event) => ({ roundId: event.roundId, voided: event.voided }));
  /** The engine read the closure of this round, and of no other; a repeated write (slow machine) says the same thing. */
  const expectClosedOnly = (roundId: string, voided: boolean): void => {
    expect(closures().length).toBeGreaterThanOrEqual(1);
    expect(closures().length).toBeLessThanOrEqual(2);
    for (const closure of closures()) expect(closure).toEqual({ roundId, voided });
  };
  const rollbackMovements = (betId: string) => h.wallet.ledger.movements().filter((movement) => movement.txId === deriveTxId(betId, 'ROLLBACK'));

  describe('crash', () => {
    it('a full round: one bet cashed, one lost; the outcome is archived, the round closed, then settled by the engine', async () => {
      await start();
      const roundId = await h.engine.openRound();
      const cashed = await acceptBet(h, roundId, { amount: 2_000 });
      const lost = await acceptBet(h, roundId, { amount: 700, playerId: OTHER_PLAYER });
      await h.engine.startRound();
      await h.engine.decideCashout(cashed, { multiplierCents: 185 });
      await h.engine.crashRound(237);

      expect(await readBet(h.pool, cashed)).toEqual({ status: 'CASHED', trigger: 'CASHOUT_DECIDED', multiplier: 185, payout: 3_700 });
      expect(await readBet(h.pool, lost)).toEqual({ status: 'LOST', trigger: 'ROUND_CRASHED', multiplier: null, payout: null });
      await walletTxSettles(h, deriveTxId(cashed, 'CREDIT'));
      // The loser's stake stays with the house: no movement beyond its debit, ever.
      expect((await h.pool.query(`SELECT type, status FROM wallet_tx WHERE bet_id = $1`, [lost])).rows).toEqual([{ type: 'DEBIT', status: 'SUCCEEDED' }]);
      expect(h.balanceOf(TEST_PLAYER)).toBe(START_BALANCE - 2_000 + 3_700);
      expect(h.balanceOf(OTHER_PLAYER)).toBe(START_BALANCE - 700);

      // D-025: one `bets.round_closed`, then `engine.round_settled` applied.
      await eventually(async () => (await round(roundId))?.state, (state) => state === 'SETTLED');
      expect(await round(roundId)).toMatchObject({ state: 'SETTLED', voided: false, crash_point: '237', settled: true });
      expectClosedOnly(roundId, false);
      const written = closures().length;
      await pause(250);
      // Settled: the closure is not written again.
      expect(closures()).toHaveLength(written);
      expect(h.alerts).toEqual([]);
    });

    it('SQL control during a round: neither the crash point nor the seed is in the database before engine.round_crashed is applied (SPEC §3)', async () => {
      await start();
      const roundId = await h.engine.openRound();
      const betId = await acceptBet(h, roundId);
      const secret = async () => (await h.pool.query(`SELECT crash_point, seed FROM rounds WHERE id = $1`, [roundId])).rows;
      expect(await secret()).toEqual([{ crash_point: null, seed: null }]);
      await h.engine.startRound();
      expect(await secret()).toEqual([{ crash_point: null, seed: null }]);
      await h.engine.decideCashout(betId, { multiplierCents: 150 });
      expect(await secret()).toEqual([{ crash_point: null, seed: null }]);
      // Nothing the service kept can reveal it either: no applied event carries an outcome yet.
      expect((await h.pool.query(`SELECT count(*)::int AS n FROM engine_events_applied WHERE event ? 'seed' OR event ? 'crashPointCents'`)).rows).toEqual([{ n: 0 }]);
      expect(await h.service.recentRounds({ limit: 50 })).toEqual({ rounds: [] });
      expect((await h.service.voidedRounds({ limit: 50, beforeChainIndex: null })).rounds).toEqual([]);

      await h.engine.crashRound(380);
      const revealed = (await secret())[0] as { crash_point: string; seed: string };
      expect(revealed.crash_point).toBe('380');
      expect(revealed.seed).toMatch(/^[0-9a-f]{64}$/);
    });

    it('a round at 1.00x: every bet is lost, nothing is credited (D-022)', async () => {
      await start();
      const roundId = await h.engine.openRound();
      const first = await acceptBet(h, roundId, { amount: 1_000, autoCashoutCents: 101 });
      const second = await acceptBet(h, roundId, { amount: 400, slot: 2 });
      await h.engine.startRound();
      await h.engine.crashRound(100);
      for (const betId of [first, second]) expect(await readBet(h.pool, betId)).toMatchObject({ status: 'LOST', payout: null });
      await eventually(async () => (await round(roundId))?.state, (state) => state === 'SETTLED');
      expect((await h.pool.query(`SELECT count(*)::int AS n FROM wallet_tx WHERE type <> 'DEBIT'`)).rows).toEqual([{ n: 0 }]);
      expect(h.balanceOf()).toBe(START_BALANCE - 1_400);
    });

    it('a crash whose seed is not the one of the published fingerprint is refused by the database: anomaly, nothing archived, no bet lost', async () => {
      await start();
      const roundId = await h.engine.openRound();
      const betId = await acceptBet(h, roundId);
      await h.engine.startRound();
      h.engine.holdDelivery();
      await h.engine.crashRound(200);
      const crashed = h.engine.held[0];
      if (crashed?.type !== 'engine.round_crashed') throw new Error('expected the crash');
      expect(await h.service.applyEngineEvent({ ...crashed, seed: 'ab'.repeat(32) })).toEqual({ disposition: 'APPLY', acknowledge: true, anomaly: true });
      expect(await round(roundId)).toMatchObject({ state: 'RUNNING', crash_point: null, seed: null });
      expect(await readBet(h.pool, betId)).toMatchObject({ status: 'ACTIVE' });
      expect(h.alerts.map((alert) => alert.code)).toEqual(['ENGINE_EVENT_ANOMALY']);
      expect(closures()).toEqual([]);
    });
  });

  describe('closure towards the engine (D-025)', () => {
    it('writes bets.round_closed only once no bet of the round is PENDING: a submitted bet the engine has not answered yet holds the closure', async () => {
      await start();
      const roundId = await h.engine.openRound();
      const playing = await acceptBet(h, roundId);
      // The engine stops reading: the second bet is debited and submitted, never answered.
      h.engine.pauseReading();
      const late = h.service.placeBet(h.placeRequest(roundId, { slot: 2, amount: 300 }));
      const lateId = (await eventually(async () => (await h.pool.query<{ id: string }>(`SELECT id FROM bets WHERE submitted_at IS NOT NULL AND status = 'PENDING'`)).rows, (rows) => rows.length === 1))[0]?.id ?? '';
      await h.engine.startRound();
      await h.engine.crashRound(150);
      expect(await readBet(h.pool, playing)).toMatchObject({ status: 'LOST' });
      expect(await readBet(h.pool, lateId)).toMatchObject({ status: 'PENDING' });
      await pause(300);
      // The round crashed, and it is NOT closed: one of its bets has no outcome.
      expect(h.engine.written.filter((event) => event.type === 'bets.round_closed')).toEqual([]);
      expect(await round(roundId)).toMatchObject({ state: 'CRASHED' });

      // The engine reads the bet at last: refused (the round is over), rolled back; then the round closes.
      await h.engine.resumeReading();
      expect(await late).toMatchObject({ outcome: 'REJECTED', code: 'BETTING_CLOSED', betId: lateId });
      await eventually(async () => (await round(roundId))?.state, (state) => state === 'SETTLED');
      expectClosedOnly(roundId, false);
      await walletTxSettles(h, deriveTxId(lateId, 'ROLLBACK'));
      expect(h.balanceOf()).toBe(START_BALANCE - 1_000);
    });

    it('REPLAY — the closure is lost (stream down), or the service stops before writing it: it is written again until the engine settles', async () => {
      await start({ background: false });
      const roundId = await h.engine.openRound();
      await acceptBet(h, roundId);
      await h.engine.startRound();
      h.engine.failWrites();
      await h.engine.crashRound(120);
      await pause(100);
      expect(h.engine.roundClosures).toEqual([]);
      expect(await round(roundId)).toMatchObject({ state: 'CRASHED' });
      await h.service.stop();

      // A restarted service finds the round that owes its closure in the database.
      h.engine.acceptWrites();
      const restarted = h.newService();
      h.deliverEngineEventsTo(restarted);
      await restarted.recover();
      await eventually(async () => (await round(roundId))?.state, (state) => state === 'SETTLED');
      expectClosedOnly(roundId, false);
    });

    it('writes the closure again every roundClosedResendAfterMs while the engine has not settled, and stops when it has', async () => {
      await start();
      h.engine.autoSettle = false;
      const roundId = await h.engine.openRound();
      await acceptBet(h, roundId);
      await h.engine.startRound();
      await h.engine.crashRound(120);
      await eventually(() => h.engine.roundClosures.length, (count) => count >= 3);
      expect(new Set(h.engine.roundClosures.map((event) => event.eventId)).size).toBe(1);
      await h.engine.settleRound();
      await eventually(async () => (await round(roundId))?.state, (state) => state === 'SETTLED');
      const written = h.engine.roundClosures.length;
      await pause(350);
      expect(h.engine.roundClosures.length).toBeLessThanOrEqual(written + 1);
    });
  });

  describe('voided round (SPEC §8, D-037, D-056)', () => {
    it('voided during RUNNING: confirmed cashouts stand, active bets are refunded once, the voiding is traced, reported and published', async () => {
      await start();
      const roundId = await h.engine.openRound();
      const cashed = await acceptBet(h, roundId, { amount: 2_000 });
      const active = await acceptBet(h, roundId, { amount: 900, slot: 2 });
      const other = await acceptBet(h, roundId, { amount: 450, playerId: OTHER_PLAYER });
      await h.engine.startRound();
      await h.engine.decideCashout(cashed, { multiplierCents: 160 });
      await walletTxSettles(h, deriveTxId(cashed, 'CREDIT'));
      await h.engine.voidRound('ENGINE_FAILOVER', 512);

      // The cashout confirmed before the voiding is kept; it is neither refunded nor rolled back.
      expect(await readBet(h.pool, cashed)).toEqual({ status: 'CASHED', trigger: 'CASHOUT_DECIDED', multiplier: 160, payout: 3_200 });
      expect(await readWalletTx(h.pool, deriveTxId(cashed, 'ROLLBACK'))).toBeNull();
      for (const betId of [active, other]) {
        expect(await readBet(h.pool, betId)).toEqual({ status: 'REFUNDED', trigger: 'ROUND_VOIDED', multiplier: null, payout: null });
        expect(await walletTxSettles(h, deriveTxId(betId, 'ROLLBACK'))).toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
        expect(rollbackMovements(betId)).toHaveLength(1);
      }
      expect(h.balanceOf(TEST_PLAYER)).toBe(START_BALANCE - 2_000 + 3_200);
      expect(h.balanceOf(OTHER_PLAYER)).toBe(START_BALANCE);

      // D-056: alert, `audit_log`, public log; D-074: closed as voided, then settled.
      expect(h.alerts).toMatchObject([{ code: 'ROUND_VOIDED', context: { roundId, reason: 'ENGINE_FAILOVER', voidedInState: 'RUNNING', refundedBets: 2 } }]);
      expect((await h.pool.query(`SELECT payload FROM audit_log WHERE action = 'round.voided'`)).rows).toMatchObject([{ payload: { roundId, reason: 'ENGINE_FAILOVER', voidedInState: 'RUNNING', refundedBets: 2 } }]);
      await eventually(async () => (await round(roundId))?.state, (state) => state === 'SETTLED');
      expect(await round(roundId)).toMatchObject({ state: 'SETTLED', voided: true, void_reason: 'ENGINE_FAILOVER', voided_in_state: 'RUNNING', crash_point: '512' });
      expectClosedOnly(roundId, true);

      // The players who stayed connected learn the refund (`balance.updated`, protocol 4).
      const refunds = await eventually(() => h.broadcasts.filter((entry) => entry.message.type === 'balance.updated' && entry.message.cause === 'ROLLBACK'), (messages) => messages.length === 2);
      expect(refunds.map((entry) => entry.message)).toEqual(
        expect.arrayContaining([
          { type: 'balance.updated', balance: START_BALANCE - 2_000 + 3_200, cause: 'ROLLBACK', bet: { betId: active, roundId, slot: 2, amount: 900, autoCashout: null, status: 'REFUNDED', multiplier: null, payout: null } },
          { type: 'balance.updated', balance: START_BALANCE, cause: 'ROLLBACK', bet: { betId: other, roundId, slot: 1, amount: 450, autoCashout: null, status: 'REFUNDED', multiplier: null, payout: null } },
        ]),
      );
      for (const { message } of h.broadcasts) expect(parseServerMessage(JSON.parse(JSON.stringify(message))).ok).toBe(true);

      // REPLAY — the voiding delivered again, and the rollbacks run again by another instance: nothing more moves.
      const voiding = h.engine.emitted.find((event) => event.type === 'engine.round_voided');
      if (voiding === undefined) throw new Error('no voiding emitted');
      expect(await h.service.applyEngineEvent(voiding)).toMatchObject({ disposition: 'DUPLICATE', acknowledge: true });
      await h.newService().recover();
      await pause(150);
      for (const betId of [active, other]) expect(rollbackMovements(betId)).toHaveLength(1);
      expect(h.walletRequests('rollback', deriveTxId(active, 'ROLLBACK'))).toBe(1);
      expect(h.alerts).toHaveLength(1);
      expect(await h.service.playerState({ playerId: TEST_PLAYER })).toMatchObject({ bets: [{ betId: cashed, status: 'CASHED' }, { betId: active, status: 'REFUNDED' }] });
    });

    it('voided during BETTING: every bet is refunded — active, submitted without answer, and debit still in flight (then no further debit)', async () => {
      await start({ debitTimeoutMs: 400 });
      const roundId = await h.engine.openRound();
      const active = await acceptBet(h, roundId, { amount: 1_000 });
      // A bet debited and submitted that the engine never answers.
      h.engine.pauseReading();
      const submitted = h.service.placeBet(h.placeRequest(roundId, { slot: 2, amount: 600 }));
      const submittedId = (await eventually(async () => (await h.pool.query<{ id: string }>(`SELECT id FROM bets WHERE submitted_at IS NOT NULL AND status = 'PENDING'`)).rows, (rows) => rows.length === 1))[0]?.id ?? '';
      // A bet whose debit never answers.
      h.wallet.injectFault({ call: 'debit', times: 1_000, fault: { kind: 'NO_RESPONSE', effect: 'NOT_APPLIED', connection: 'KEPT_OPEN' } });
      const inFlight = h.service.placeBet(h.placeRequest(roundId, { playerId: OTHER_PLAYER, amount: 250 }));
      const inFlightId = (await eventually(async () => (await h.pool.query<{ id: string }>(`SELECT id FROM bets WHERE player_id = $1`, [OTHER_PLAYER])).rows, (rows) => rows.length === 1))[0]?.id ?? '';
      await eventually(() => h.walletRequests('debit', deriveTxId(inFlightId, 'DEBIT')), (count) => count >= 1);

      await h.engine.voidRound('ENGINE_ABORT');
      for (const betId of [active, submittedId, inFlightId]) expect(await readBet(h.pool, betId), betId).toMatchObject({ status: 'REFUNDED', trigger: 'ROUND_VOIDED' });
      // The two placements in progress are answered: refused, the round is over.
      expect(await submitted).toMatchObject({ outcome: 'REJECTED', code: 'BETTING_CLOSED', betId: submittedId });
      expect(await inFlight).toMatchObject({ outcome: 'REJECTED', code: 'BETTING_CLOSED', betId: inFlightId });

      for (const betId of [active, submittedId]) await walletTxSettles(h, deriveTxId(betId, 'ROLLBACK'));
      // W-1, W-4, W-5: the debit without answer is never sent again, its rollback is replayed until the wallet answers, the case is reported.
      expect(await readWalletTx(h.pool, deriveTxId(inFlightId, 'DEBIT'))).toMatchObject({ status: 'UNRESOLVED' });
      const debitsAtVoiding = h.walletRequests('debit', deriveTxId(inFlightId, 'DEBIT'));
      h.wallet.clearFaults();
      await walletTxSettles(h, deriveTxId(inFlightId, 'ROLLBACK'));
      await pause(150);
      expect(h.walletRequests('debit', deriveTxId(inFlightId, 'DEBIT'))).toBe(debitsAtVoiding);
      expect(h.alerts.map((alert) => alert.code).sort()).toEqual(['DEBIT_CANCELLED_UNRESOLVED', 'ROUND_VOIDED']);
      expect(h.balanceOf(TEST_PLAYER)).toBe(START_BALANCE);
      expect(h.balanceOf(OTHER_PLAYER)).toBe(START_BALANCE);

      // The engine answers the submitted bet after the voiding: nothing to do, it is refunded (table of effects).
      await h.engine.resumeReading();
      await eventually(async () => (await round(roundId))?.state, (state) => state === 'SETTLED');
      expect(await round(roundId)).toMatchObject({ voided: true, voided_in_state: 'BETTING' });
      expect(await readBet(h.pool, submittedId)).toMatchObject({ status: 'REFUNDED' });
      expect(rollbackMovements(submittedId)).toHaveLength(1);
      expect(h.alerts.filter((alert) => alert.code === 'ENGINE_EVENT_ANOMALY')).toEqual([]);
      // No bet can be placed on a voided round.
      expect(await h.service.placeBet(h.placeRequest(roundId, { slot: 1, playerId: 'player-3003' }))).toMatchObject({ outcome: 'REJECTED', code: 'BETTING_CLOSED' });
    });

    it('REPLAY — a refund whose answer is lost after its effect is replayed with the same txId: the stake goes back once', async () => {
      await start();
      const roundId = await h.engine.openRound();
      const betId = await acceptBet(h, roundId, { amount: 4_000 });
      await h.engine.startRound();
      h.wallet.injectFault({ call: 'rollback', txId: deriveTxId(betId, 'ROLLBACK'), times: 1, fault: { kind: 'NO_RESPONSE', effect: 'APPLIED', connection: 'CUT' } });
      await h.engine.voidRound();
      expect(await walletTxSettles(h, deriveTxId(betId, 'ROLLBACK'))).toMatchObject({ status: 'SUCCEEDED', attempts: 2 });
      expect(rollbackMovements(betId)).toHaveLength(1);
      expect(h.balanceOf()).toBe(START_BALANCE);
    });
  });

  describe('recentRounds and voidedRounds (D-047, D-056, D-071)', () => {
    it('serves the rounds whose outcome is recorded, most recent first, with chainIndex and openedAtMs as the engine gave them, over HTTP', async () => {
      await start();
      const opened: { roundId: string; openedAtMs: number; chainIndex: number }[] = [];
      const play = async (end: 'CRASH' | 'VOID' | 'OPEN', crashPointCents = 150) => {
        const roundId = await h.engine.openRound();
        const event = h.engine.emitted.at(-1);
        if (event?.type !== 'engine.round_opened') throw new Error('expected the opening');
        opened.push({ roundId, openedAtMs: event.openedAtMs, chainIndex: event.chainIndex });
        if (end === 'OPEN') return roundId;
        await h.engine.startRound();
        if (end === 'CRASH') await h.engine.crashRound(crashPointCents);
        else await h.engine.voidRound('ENGINE_ABORT', crashPointCents);
        await eventually(() => h.engine.roundState(), (state) => state === 'SETTLED');
        return roundId;
      };
      const first = await play('CRASH', 237);
      const second = await play('VOID', 412);
      const third = await play('CRASH', 100);
      const inPlay = await play('OPEN');

      const app = createBetsHttpServer(h.service);
      try {
        const post = async (path: string, body: unknown) => {
          const response = await app.inject({ method: 'POST', url: path, payload: body as object });
          return { status: response.statusCode, body: response.json<unknown>() };
        };
        const recent = await post(BETS_INTERNAL_API.recentRounds.path, { limit: 50 });
        expect(recent.status).toBe(200);
        const parsed = v.parse(recentRoundsResponseSchema, recent.body);
        expect(parsed.rounds.map((entry) => ({ roundId: entry.roundId, chainIndex: entry.chainIndex, openedAtMs: entry.openedAtMs, crashPointCents: entry.crashPointCents, voided: entry.voided }))).toEqual([
          { roundId: third, chainIndex: opened[2]?.chainIndex, openedAtMs: opened[2]?.openedAtMs, crashPointCents: 100, voided: false },
          { roundId: second, chainIndex: opened[1]?.chainIndex, openedAtMs: opened[1]?.openedAtMs, crashPointCents: 412, voided: true },
          { roundId: first, chainIndex: opened[0]?.chainIndex, openedAtMs: opened[0]?.openedAtMs, crashPointCents: 237, voided: false },
        ]);
        // The round in play is absent, by its identifier and by its fingerprint (EC-25).
        expect(JSON.stringify(recent.body)).not.toContain(inPlay);
        expect(v.parse(recentRoundsResponseSchema, (await post(BETS_INTERNAL_API.recentRounds.path, { limit: 1 })).body).rounds.map((entry) => entry.roundId)).toEqual([third]);
        expect((await post(BETS_INTERNAL_API.recentRounds.path, { limit: 51 })).status).toBe(400);

        const voided = v.parse(voidedRoundsResponseSchema, (await post(BETS_INTERNAL_API.voidedRounds.path, { limit: 50, beforeChainIndex: null })).body);
        expect(voided.rounds).toMatchObject([{ roundId: second, chainIndex: opened[1]?.chainIndex, reason: 'ENGINE_ABORT', voidedInState: 'RUNNING', crashPointCents: 412 }]);
        expect(voided.totals).toEqual({ roundsRecorded: 3, roundsVoided: 1 });
        // Page cursor: nothing voided before the voided round itself.
        expect(v.parse(voidedRoundsResponseSchema, (await post(BETS_INTERNAL_API.voidedRounds.path, { limit: 50, beforeChainIndex: opened[1]?.chainIndex ?? 0 })).body).rounds).toEqual([]);
      } finally {
        await app.close();
      }
    });
  });

  describe('engine.round_opened: the round is archived as opened, the keys bound by the notice are cross-checked (D-071)', () => {
    it('a bound key whose value is the one of a change not yet in force at openedAtMs raises DRAW_PARAMETER_NOTICE_VIOLATED; the round is archived and plays', async () => {
      await start();
      // In force: 300 (first row of the key, no notice). Announced for in 25 hours: 500.
      await h.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('houseEdgeBps', '300', now() - interval '1 hour', 'test')`);
      await h.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('houseEdgeBps', '500', now() + interval '25 hours', 'test')`);

      // The value in force: nothing to report.
      const regular = await h.engine.openRound({ config: { houseEdgeBps: 300 } });
      expect(h.alerts).toEqual([]);
      await h.engine.startRound();
      await h.engine.crashRound(120);
      await eventually(() => h.engine.roundState(), (state) => state === 'SETTLED');

      // The announced value, 25 hours ahead of its entry into force.
      const early = await h.engine.openRound({ config: { houseEdgeBps: 500 } });
      const opening = h.engine.emitted.at(-1);
      if (opening?.type !== 'engine.round_opened') throw new Error('expected the opening');
      expect(h.alerts).toMatchObject([{ code: 'DRAW_PARAMETER_NOTICE_VIOLATED', context: { roundId: early, key: 'houseEdgeBps', openedAtMs: opening.openedAtMs } }]);
      // The round is not stopped: archived with what the engine said, to the millisecond, and bets are taken.
      const archived = (await h.pool.query<{ house_edge_bps: number; opened_at_ms: string }>(`SELECT house_edge_bps, round(extract(epoch FROM opened_at) * 1000)::bigint AS opened_at_ms FROM rounds WHERE id = $1`, [early])).rows;
      expect(archived).toEqual([{ house_edge_bps: 500, opened_at_ms: String(opening.openedAtMs) }]);
      await acceptBet(h, early);
      expect(regular).not.toBe(early);
    });
  });
});
