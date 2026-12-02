import type { EngineEvent } from '@shivala/protocol';
import { ENGINE_EVENT_EXAMPLES, deriveEventId, deriveTxId } from '@shivala/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { OUTCOME_ENGINE_EVENT_TYPES, PLACEMENT_ENGINE_EVENT_TYPES } from './engine-events.js';
import type { BetsHarness } from './testing/harness.js';
import { eventually, startBetsHarness } from './testing/harness.js';

// Integration (CONVENTIONS §8): the engine events of the placement, applied in the order of
// `seq` on a real PostgreSQL (D-058, D-059, D-065). The events of the outcome of a round
// (cashouts, crash, voiding, settlement) have their own files: `cashout*.integration.test.ts`,
// `round-outcome.integration.test.ts`, `event-order.integration.test.ts` (J2-M4).

describe('bets service: application of the engine events of the placement (J2-M3; ARCHITECTURE §8.9)', () => {
  let h: BetsHarness;

  beforeEach(async () => {
    h = await startBetsHarness();
  });
  afterEach(async () => {
    await h.close();
  });

  const cursor = async () => (await h.pool.query<{ engine_epoch: string; last_seq: string }>(`SELECT engine_epoch, last_seq FROM engine_event_cursor`)).rows.map((row) => [Number(row.engine_epoch), Number(row.last_seq)])[0];
  const bet = async (betId: string) => (await h.pool.query<{ status: string; submitted: boolean }>(`SELECT status, submitted_at IS NOT NULL AS submitted FROM bets WHERE id = $1`, [betId])).rows[0] ?? null;
  const acceptedBet = async () => {
    const roundId = await h.engine.openRound();
    const response = await h.service.placeBet(h.placeRequest(roundId));
    if (response.outcome !== 'ACCEPTED') throw new Error('the bet should have been accepted');
    return { roundId, betId: response.bet.betId };
  };
  const lastEvent = (): EngineEvent => {
    const event = h.engine.emitted.at(-1);
    if (event === undefined) throw new Error('the engine double emitted nothing');
    return event;
  };

  it('applies each event once, in order, and records one row per position with its epoch and eventId (O-1, O-2, D-065)', async () => {
    const { roundId, betId } = await acceptedBet();
    await h.engine.startRound();
    expect(await cursor()).toEqual([1, 3]);
    const { rows } = await h.pool.query(`SELECT seq::int, engine_epoch::int, event_id, event_type, anomaly FROM engine_events_applied ORDER BY seq`);
    expect(rows).toEqual([
      { seq: 1, engine_epoch: 1, event_id: deriveEventId('engine.round_opened', roundId), event_type: 'engine.round_opened', anomaly: null },
      { seq: 2, engine_epoch: 1, event_id: deriveEventId('engine.bet_registered', roundId, betId), event_type: 'engine.bet_registered', anomaly: null },
      { seq: 3, engine_epoch: 1, event_id: deriveEventId('engine.round_started', roundId), event_type: 'engine.round_started', anomaly: null },
    ]);
    expect((await h.pool.query(`SELECT state, started_at IS NOT NULL AS started FROM rounds WHERE id = $1`, [roundId])).rows).toEqual([{ state: 'RUNNING', started: true }]);
  });

  it('acknowledges a redelivery without any effect: same eventId and same epoch as the record of the position (DUPLICATE)', async () => {
    const { betId } = await acceptedBet();
    const registered = lastEvent();
    expect(await h.service.applyEngineEvent(registered)).toEqual({ disposition: 'DUPLICATE', acknowledge: true, anomaly: false });
    expect(await h.service.applyEngineEvent(registered)).toEqual({ disposition: 'DUPLICATE', acknowledge: true, anomaly: false });
    expect(await cursor()).toEqual([1, 2]);
    expect(await bet(betId)).toMatchObject({ status: 'ACTIVE' });
    expect((await h.pool.query(`SELECT count(*)::int AS n FROM bet_status_history WHERE bet_id = $1`, [betId])).rows).toEqual([{ n: 2 }]);
    expect(h.alerts).toEqual([]);
  });

  it('never acknowledges another event at an applied position: kept in full, one alert, and the next positions still apply (CONFLICT)', async () => {
    const { roundId, betId } = await acceptedBet();
    const foreign: EngineEvent = { ...ENGINE_EVENT_EXAMPLES['engine.bet_unregistered'], roundId, betId, eventId: deriveEventId('engine.bet_unregistered', roundId, betId), engineEpoch: 1, seq: 2 };
    for (let sighting = 0; sighting < 3; sighting += 1) {
      expect(await h.service.applyEngineEvent(foreign)).toEqual({ disposition: 'CONFLICT', acknowledge: false, anomaly: false });
    }
    expect(await bet(betId)).toMatchObject({ status: 'ACTIVE' });
    expect((await h.pool.query(`SELECT seq::int, event_id, event FROM engine_event_conflicts`)).rows).toEqual([{ seq: 2, event_id: foreign.eventId, event: foreign }]);
    expect(h.alerts.map((alert) => alert.code)).toEqual(['ENGINE_SEQUENCE_CONFLICT']);
    // Same event, newer epoch at an applied position: a conflict too (D-059, E-5).
    expect(await h.service.applyEngineEvent({ ...lastEvent(), engineEpoch: 2 })).toMatchObject({ disposition: 'CONFLICT', acknowledge: false });
    await h.engine.startRound();
    expect(await cursor()).toEqual([1, 3]);
  });

  it('leaves an early event unapplied and unacknowledged, and ignores a stale epoch with an alert (EARLY, STALE)', async () => {
    const { roundId } = await acceptedBet();
    const started: EngineEvent = { ...ENGINE_EVENT_EXAMPLES['engine.round_started'], roundId, eventId: deriveEventId('engine.round_started', roundId), engineEpoch: 1, seq: 4, registeredBetCount: 1 };
    expect(await h.service.applyEngineEvent(started)).toEqual({ disposition: 'EARLY', acknowledge: false, anomaly: false });
    expect(await cursor()).toEqual([1, 2]);
    expect((await h.pool.query(`SELECT state FROM rounds WHERE id = $1`, [roundId])).rows).toEqual([{ state: 'BETTING' }]);

    // A newer engine wrote position 3; the deposed one then claims position 4.
    expect(await h.service.applyEngineEvent({ ...started, seq: 3, engineEpoch: 2 })).toMatchObject({ disposition: 'APPLY', acknowledge: true });
    expect(await h.service.applyEngineEvent({ ...started, seq: 4, engineEpoch: 1 })).toEqual({ disposition: 'STALE', acknowledge: true, anomaly: false });
    expect(await cursor()).toEqual([2, 3]);
    expect(h.alerts.map((alert) => alert.code)).toEqual(['STALE_ENGINE_EPOCH']);
  });

  it('S-6: engine.bet_registered on a bet that was never submitted is an anomaly: the bet is untouched, the event kept, the cursor advances', async () => {
    const roundId = await h.engine.openRound();
    h.wallet.injectFault({ call: 'debit', times: 1_000, fault: { kind: 'NO_RESPONSE', effect: 'NOT_APPLIED', connection: 'KEPT_OPEN' } });
    const pending = h.service.placeBet(h.placeRequest(roundId));
    const betId = (await eventually(async () => (await h.pool.query<{ id: string }>(`SELECT id FROM bets`)).rows, (rows) => rows.length === 1))[0]?.id ?? '';
    const forged: EngineEvent = { ...ENGINE_EVENT_EXAMPLES['engine.bet_registered'], roundId, betId, eventId: deriveEventId('engine.bet_registered', roundId, betId), engineEpoch: 1, seq: 2 };
    expect(await h.service.applyEngineEvent(forged)).toEqual({ disposition: 'APPLY', acknowledge: true, anomaly: true });
    expect(await bet(betId)).toEqual({ status: 'PENDING', submitted: false });
    expect((await h.pool.query(`SELECT anomaly, event FROM engine_events_applied WHERE seq = 2`)).rows).toEqual([{ anomaly: 'ENGINE_EVENT_ANOMALY', event: forged }]);
    expect(h.alerts.map((alert) => alert.code)).toEqual(['ENGINE_EVENT_ANOMALY']);
    expect(await cursor()).toEqual([1, 2]);

    // The round then starts for real (position 3): the bet is refused like any unsubmitted bet.
    await h.service.applyEngineEvent({ ...ENGINE_EVENT_EXAMPLES['engine.round_started'], roundId, eventId: deriveEventId('engine.round_started', roundId), engineEpoch: 1, seq: 3, registeredBetCount: 0 });
    expect(await pending).toMatchObject({ outcome: 'REJECTED', code: 'WALLET_UNAVAILABLE', betId });
    await eventually(async () => (await h.pool.query<{ status: string }>(`SELECT status FROM wallet_tx WHERE tx_id = $1`, [deriveTxId(betId, 'ROLLBACK')])).rows[0]?.status, (status) => status === 'SUCCEEDED');
    expect(h.balanceOf()).toBe(100_000);
  });

  it('reports a registered bet count that differs from the bets ACTIVE in the database at the start', async () => {
    const { roundId } = await acceptedBet();
    await h.service.applyEngineEvent({ ...ENGINE_EVENT_EXAMPLES['engine.round_started'], roundId, eventId: deriveEventId('engine.round_started', roundId), engineEpoch: 1, seq: 3, registeredBetCount: 4 });
    expect(h.alerts).toMatchObject([{ code: 'REGISTERED_BET_COUNT_MISMATCH', context: { roundId, engine: 4, bets: 1 } }]);
  });

  describe('ROUND_LEFT_OPEN (D-080, EC-52): a round opens while an earlier one is neither settled nor voided', () => {
    const leftOpen = () => h.alerts.filter((alert) => alert.code === 'ROUND_LEFT_OPEN').map((alert) => alert.context);

    it('raises the alert, once, naming the round left open with its state and the round that opened; the new round is recorded all the same', async () => {
      // The engine died in RUNNING with a stake debited (EC-52), and a new engine opens the next round without voiding it.
      const { roundId: left, betId } = await acceptedBet();
      await h.engine.startRound();
      const next = await h.engine.openRound();
      expect(leftOpen()).toMatchObject([{ roundId: left, state: 'RUNNING', openedRoundId: next }]);
      expect((await h.pool.query(`SELECT state FROM rounds WHERE id = $1`, [next])).rows).toEqual([{ state: 'BETTING' }]);
      expect(await bet(betId)).toMatchObject({ status: 'ACTIVE' });
      // The round after that: `left` is not reported again by this process, `next` is reported in its turn.
      const third = await h.engine.openRound();
      expect(leftOpen()).toMatchObject([{ roundId: left }, { roundId: next, state: 'BETTING', openedRoundId: third }]);
    });

    it('stays silent in the ordinary chain of rounds: a settled round, a voided round, then the next one', async () => {
      await acceptedBet();
      await h.engine.startRound();
      await h.engine.crashRound(150);
      await eventually(async () => (await h.pool.query<{ state: string }>(`SELECT state FROM rounds`)).rows.map((row) => row.state), (states) => states.every((state) => state === 'SETTLED'));
      await h.engine.openRound();
      await h.engine.voidRound();
      await h.engine.openRound();
      expect(leftOpen()).toEqual([]);
    });
  });

  it('applies the ten engine events: the outcome of a round no longer stops the application (J2-M4)', () => {
    const outcomeTypes = (Object.keys(ENGINE_EVENT_EXAMPLES) as EngineEvent['type'][]).filter((type) => !(PLACEMENT_ENGINE_EVENT_TYPES as readonly string[]).includes(type));
    expect(outcomeTypes.sort()).toEqual([...OUTCOME_ENGINE_EVENT_TYPES].sort());
  });
});
