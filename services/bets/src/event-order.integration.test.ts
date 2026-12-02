import type { EngineEvent } from '@shivala/protocol';
import { ENGINE_EVENT_EXAMPLES, deriveEventId, deriveTxId } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import type { EngineEventApplication } from './engine-events.js';
import type { BetsService } from './service.js';
import type { BetsHarness, BetsHarnessOptions } from './testing/harness.js';
import { TEST_PLAYER, eventually, pause, readBet, readWalletTx, startBetsHarness, walletTxSettles } from './testing/harness.js';

// Integration (CONVENTIONS §8), PLAN J2-M4: the events of the outcome of a round delivered
// twice, out of order, to several instances, or interrupted in the middle of their
// transaction (D-058 O-1 to O-9, D-059, D-065). The order of ARRIVAL never changes the result.

const START_BALANCE = 100_000;

describe('bets service: the order of arrival of the engine events never changes the money (J2-M4; ARCHITECTURE §8.9)', () => {
  let h: BetsHarness;
  const start = async (options: BetsHarnessOptions = {}): Promise<BetsHarness> => {
    h = await startBetsHarness(options);
    return h;
  };
  afterEach(async () => {
    await h.close();
  });

  const cursor = async () => (await h.pool.query<{ engine_epoch: string; last_seq: string }>(`SELECT engine_epoch, last_seq FROM engine_event_cursor`)).rows.map((row) => [Number(row.engine_epoch), Number(row.last_seq)])[0];
  const creditMovements = (betId: string) => h.wallet.ledger.movements().filter((movement) => movement.txId === deriveTxId(betId, 'CREDIT'));

  /**
   * What a reader of the stream does with a batch that reached it in `order`: it hands every
   * event it holds, again and again, until none of them is applied any more. An event that is
   * `EARLY` stays in its hands (not acknowledged) and is tried again at the next turn.
   */
  const deliver = async (service: BetsService, order: readonly EngineEvent[]): Promise<EngineEventApplication['disposition'][]> => {
    const seen: EngineEventApplication['disposition'][] = [];
    let holding = [...order];
    for (let turn = 0; turn < order.length + 2 && holding.length > 0; turn += 1) {
      const kept: EngineEvent[] = [];
      for (const event of holding) {
        const application = await service.applyEngineEvent(event);
        seen.push(application.disposition);
        if (!application.acknowledge) kept.push(event);
      }
      if (kept.length === holding.length && turn > 0) break;
      holding = kept;
    }
    return seen;
  };

  /** A round with one bet in play; from the start of the run the engine emits without delivering. */
  const heldRound = async () => {
    const roundId = await h.engine.openRound();
    const placing = h.service.placeBet(h.placeRequest(roundId, { amount: 1_000 }));
    const accepted = await placing;
    if (accepted.outcome !== 'ACCEPTED') throw new Error('the bet should have been accepted');
    h.engine.holdDelivery();
    return { roundId, betId: accepted.bet.betId };
  };

  it('engine.round_crashed delivered BEFORE engine.cashout_decided: the bet is CASHED, credited once — the crash waits its turn (O-3, O-5)', async () => {
    await start();
    const { roundId, betId } = await heldRound();
    await h.engine.startRound();
    await h.engine.decideCashout(betId, { multiplierCents: 230 });
    await h.engine.crashRound(231);
    const [started, decided, crashed] = h.engine.held;
    if (started === undefined || decided === undefined || crashed === undefined) throw new Error('three events expected');

    // The crash arrives first, twice: ahead of the cursor, no effect, NOT acknowledged.
    for (let sighting = 0; sighting < 2; sighting += 1) {
      expect(await h.service.applyEngineEvent(crashed)).toEqual({ disposition: 'EARLY', acknowledge: false, anomaly: false });
    }
    expect(await readBet(h.pool, betId)).toMatchObject({ status: 'ACTIVE' });
    expect((await h.pool.query(`SELECT state, crash_point FROM rounds WHERE id = $1`, [roundId])).rows).toEqual([{ state: 'BETTING', crash_point: null }]);
    // The decision arrives before the start it follows: early as well.
    expect(await h.service.applyEngineEvent(decided)).toMatchObject({ disposition: 'EARLY', acknowledge: false });

    expect(await deliver(h.service, [crashed, decided, started])).toEqual(['EARLY', 'EARLY', 'APPLY', 'EARLY', 'APPLY', 'APPLY']);
    expect(await readBet(h.pool, betId)).toEqual({ status: 'CASHED', trigger: 'CASHOUT_DECIDED', multiplier: 230, payout: 2_300 });
    expect(await walletTxSettles(h, deriveTxId(betId, 'CREDIT'))).toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
    expect(creditMovements(betId)).toHaveLength(1);
    expect(h.balanceOf()).toBe(START_BALANCE - 1_000 + 2_300);
    expect((await h.pool.query(`SELECT state, crash_point FROM rounds WHERE id = $1`, [roundId])).rows).toEqual([{ state: 'CRASHED', crash_point: '231' }]);
    expect(h.alerts).toEqual([]);
  });

  it('engine.round_started delivered BEFORE engine.bet_registered: the bet is ACTIVE and no rollback is issued (O-6)', async () => {
    await start({ settings: { submissionUnansweredAlertMs: 20_000 } });
    const roundId = await h.engine.openRound();
    h.engine.holdDelivery();
    const placing = h.service.placeBet(h.placeRequest(roundId, { amount: 800 }));
    // The bet is debited and submitted; the engine registered it and started, nothing delivered yet.
    await eventually(() => h.engine.held.length, (held) => held === 1);
    await h.engine.startRound();
    const [registered, started] = h.engine.held;
    if (registered === undefined || started === undefined) throw new Error('two events expected');

    expect(await h.service.applyEngineEvent(started)).toEqual({ disposition: 'EARLY', acknowledge: false, anomaly: false });
    expect(await deliver(h.service, [started, registered])).toEqual(['EARLY', 'APPLY', 'APPLY']);
    const response = await placing;
    expect(response).toMatchObject({ outcome: 'ACCEPTED', bet: { status: 'ACTIVE' } });
    const betId = response.outcome === 'ACCEPTED' ? response.bet.betId : '';
    await pause(100);
    expect(await readWalletTx(h.pool, deriveTxId(betId, 'ROLLBACK'))).toBeNull();
    expect(h.walletRequests('rollback', deriveTxId(betId, 'ROLLBACK'))).toBe(0);
    expect(h.balanceOf()).toBe(START_BALANCE - 800);
    expect(h.alerts).toEqual([]);
  });

  it('the same events delivered to two instances in different orders, with duplicates, at the same time: one effect each (O-1, O-2)', async () => {
    await start();
    const roundId = await h.engine.openRound();
    const first = await h.service.placeBet(h.placeRequest(roundId, { amount: 1_000 }));
    const second = await h.service.placeBet(h.placeRequest(roundId, { amount: 500, slot: 2 }));
    if (first.outcome !== 'ACCEPTED' || second.outcome !== 'ACCEPTED') throw new Error('both bets should have been accepted');
    h.engine.holdDelivery();
    await h.engine.startRound();
    await h.engine.decideCashout(first.bet.betId, { multiplierCents: 150 });
    await h.engine.decideCashout(second.bet.betId, { multiplierCents: 320 });
    await h.engine.crashRound(400);
    const events = [...h.engine.held];
    expect(events).toHaveLength(4);
    const replica = h.newService();

    const reversed = [...events].reverse();
    const shuffled = [events[2], events[0], events[3], events[1], events[2], events[0]].filter((event): event is EngineEvent => event !== undefined);
    // Each instance keeps trying what it holds until everything is acknowledged, as two readers would.
    const drain = async (service: BetsService, order: readonly EngineEvent[]) => {
      for (let turn = 0; turn < 12; turn += 1) {
        const dispositions = await deliver(service, order);
        if (dispositions.every((disposition) => disposition === 'DUPLICATE')) return;
      }
      throw new Error('the instance never finished');
    };
    await Promise.all([drain(h.service, reversed), drain(replica, shuffled)]);

    expect(await cursor()).toEqual([1, events.at(-1)?.seq]);
    expect((await h.pool.query(`SELECT seq::int FROM engine_events_applied ORDER BY seq`)).rows.map((row: { seq: number }) => row.seq)).toEqual(Array.from({ length: events.at(-1)?.seq ?? 0 }, (_, index) => index + 1));
    expect(await readBet(h.pool, first.bet.betId)).toMatchObject({ status: 'CASHED', payout: 1_500 });
    expect(await readBet(h.pool, second.bet.betId)).toMatchObject({ status: 'CASHED', payout: 1_600 });
    for (const betId of [first.bet.betId, second.bet.betId]) {
      await walletTxSettles(h, deriveTxId(betId, 'CREDIT'));
      expect((await h.pool.query(`SELECT count(*)::int AS n FROM bet_status_history WHERE bet_id = $1 AND to_status = 'CASHED'`, [betId])).rows).toEqual([{ n: 1 }]);
    }
    await pause(150);
    for (const betId of [first.bet.betId, second.bet.betId]) expect(creditMovements(betId)).toHaveLength(1);
    expect(h.balanceOf()).toBe(START_BALANCE - 1_500 + 1_500 + 1_600);
    // Each cashout was told to its player once, by the instance that applied it.
    expect(h.broadcasts.filter((entry) => entry.message.type === 'bet.cashed')).toHaveLength(2);
    expect(h.alerts).toEqual([]);
  });

  it('CONFLICT — a foreign event at a position already applied (it holds a cashout decision): no effect, kept in full, one alert, never acknowledged, and the next positions apply (D-065)', async () => {
    await start();
    const { roundId, betId } = await heldRound();
    h.engine.resumeDelivery();
    await h.engine.startRound();
    const startedSeq = h.engine.emitted.at(-1)?.seq ?? 0;
    // Another event claims the position of the start: a decision for the bet, same epoch, another eventId.
    const foreign: EngineEvent = { ...ENGINE_EVENT_EXAMPLES['engine.cashout_decided'], roundId, betId, playerId: TEST_PLAYER, eventId: deriveEventId('engine.cashout_decided', roundId, betId), kind: 'MANUAL', multiplierCents: 900, requestId: 'forged-1', engineEpoch: 1, seq: startedSeq };
    for (let sighting = 0; sighting < 3; sighting += 1) {
      expect(await h.service.applyEngineEvent(foreign)).toEqual({ disposition: 'CONFLICT', acknowledge: false, anomaly: false });
    }
    expect(await readBet(h.pool, betId)).toMatchObject({ status: 'ACTIVE', payout: null });
    expect(await readWalletTx(h.pool, deriveTxId(betId, 'CREDIT'))).toBeNull();
    expect((await h.pool.query(`SELECT seq::int, event_id, event FROM engine_event_conflicts`)).rows).toEqual([{ seq: startedSeq, event_id: foreign.eventId, event: foreign }]);
    expect(h.alerts.map((alert) => alert.code)).toEqual(['ENGINE_SEQUENCE_CONFLICT']);

    // The stream goes on: the real decision and the crash apply at the next positions.
    await h.engine.decideCashout(betId, { multiplierCents: 140 });
    await h.engine.crashRound(160);
    expect(await readBet(h.pool, betId)).toMatchObject({ status: 'CASHED', payout: 1_400 });
    await walletTxSettles(h, deriveTxId(betId, 'CREDIT'));
    expect(creditMovements(betId).map((movement) => movement.amount)).toEqual([1_400]);
    expect(h.alerts).toHaveLength(1);
  });

  it('STALE — a decision written by a deposed engine after a newer epoch was applied: no effect, acknowledged, alert (D-059, E-5)', async () => {
    await start();
    const { roundId, betId } = await heldRound();
    h.engine.resumeDelivery();
    await h.engine.startRound();
    // The engine that took over (epoch 2) voids the interrupted round at the next position.
    h.engine.holdDelivery();
    await h.engine.voidRound('ENGINE_FAILOVER', 300);
    const emitted = h.engine.held.at(-1);
    if (emitted?.type !== 'engine.round_voided') throw new Error('expected the voiding');
    const nextSeq = emitted.seq;
    const voided: EngineEvent = { ...emitted, engineEpoch: 2 };
    expect(await h.service.applyEngineEvent(voided)).toMatchObject({ disposition: 'APPLY', acknowledge: true, anomaly: false });
    // The deposed engine (epoch 1) still decides a cashout, at the position after.
    const late: EngineEvent = { ...ENGINE_EVENT_EXAMPLES['engine.cashout_decided'], roundId, betId, playerId: TEST_PLAYER, eventId: deriveEventId('engine.cashout_decided', roundId, betId), kind: 'MANUAL', multiplierCents: 250, requestId: 'late-1', engineEpoch: 1, seq: nextSeq + 1 };
    expect(await h.service.applyEngineEvent(late)).toEqual({ disposition: 'STALE', acknowledge: true, anomaly: false });

    expect(await readBet(h.pool, betId)).toMatchObject({ status: 'REFUNDED', payout: null });
    expect(await readWalletTx(h.pool, deriveTxId(betId, 'CREDIT'))).toBeNull();
    await walletTxSettles(h, deriveTxId(betId, 'ROLLBACK'));
    expect(h.balanceOf()).toBe(START_BALANCE);
    expect(h.alerts.map((alert) => alert.code).sort()).toEqual(['ROUND_VOIDED', 'STALE_ENGINE_EPOCH']);
    expect(await cursor()).toEqual([2, nextSeq]);
  });

  it('the transaction that applies an event is interrupted: the cursor AND the effect are both absent; applied again, both are there (O-2)', async () => {
    let failing = true;
    await start({
      background: false,
      service: {
        beforeEngineEventStep: (step) => {
          if (failing && step === 'EFFECT_BEFORE_POSITION_RECORD') throw new Error('simulated stop before the position is recorded');
        },
      },
    });
    failing = false;
    const roundId = await h.engine.openRound();
    const placed = await h.service.placeBet(h.placeRequest(roundId, { amount: 1_000 }));
    if (placed.outcome !== 'ACCEPTED') throw new Error('the bet should have been accepted');
    const betId = placed.bet.betId;
    await h.engine.startRound();
    const before = await cursor();

    failing = true;
    await expect(h.engine.crashRound(170)).rejects.toThrow('simulated stop');
    const crashed = h.engine.emitted.at(-1);
    if (crashed === undefined) throw new Error('no crash emitted');
    // The effect of the crash (bet LOST, outcome archived) was rolled back with the cursor.
    expect(await cursor()).toEqual(before);
    expect(await readBet(h.pool, betId)).toMatchObject({ status: 'ACTIVE' });
    expect((await h.pool.query(`SELECT state, crash_point, seed FROM rounds WHERE id = $1`, [roundId])).rows).toEqual([{ state: 'RUNNING', crash_point: null, seed: null }]);
    expect((await h.pool.query(`SELECT count(*)::int AS n FROM engine_events_applied WHERE seq = $1`, [crashed.seq])).rows).toEqual([{ n: 0 }]);
    expect(h.engine.roundClosures).toEqual([]);

    failing = false;
    // Once the crash is applied the service closes the round and the engine double settles it
    // at once: the round was then read `SETTLED` instead of `CRASHED` one run in ten, and the
    // cursor one position further (D-088, EC-55). The engine double therefore does NOT settle
    // here: the state read below is the one the crash leaves, whatever the load.
    h.engine.autoSettle = false;
    expect(await h.service.applyEngineEvent(crashed)).toEqual({ disposition: 'APPLY', acknowledge: true, anomaly: false });
    expect(await readBet(h.pool, betId)).toMatchObject({ status: 'LOST' });
    expect((await h.pool.query(`SELECT state, crash_point FROM rounds WHERE id = $1`, [roundId])).rows).toEqual([{ state: 'CRASHED', crash_point: '170' }]);
    expect(await cursor()).toEqual([1, crashed.seq]);
    // The closure is asked for all the same, and the settlement then applies in its turn.
    await eventually(() => h.engine.roundClosures.length, (count) => count >= 1);
    await h.engine.settleRound();
    expect((await h.pool.query(`SELECT state FROM rounds WHERE id = $1`, [roundId])).rows).toEqual([{ state: 'SETTLED' }]);
    expect(await cursor()).toEqual([1, crashed.seq + 1]);
  });
});
