import { describe, expect, it } from 'vitest';

import { OPERATIONAL_ALERTS } from '../shared/alerts.js';
import { validate } from '../shared/validation.js';
import { BETS_API_EXAMPLES } from './examples.js';
import { PLAYER_STATE_ROUNDS, drawParameterScheduleResponseSchema, playerStateResponseSchema } from './bets-api.js';
import { deriveEventId } from './event-id.js';
import {
  BET_ORDERING_STATES,
  BET_SUBMISSION_WRITE_ORDER,
  ENGINE_EVENT_BET_EFFECTS,
  INITIAL_ENGINE_EVENT_CURSOR,
  appliedEngineEventSchema,
  classifyEngineEvent,
  owesBetPlacedEvent,
  resolveEngineEvent,
} from './event-order.js';
import type { AppliedEngineEvent, EngineEventCursor, EngineEventDisposition } from './event-order.js';

/**
 * D-065 (EC-43): a redelivery and another event at an applied position do not get the same
 * answer. D-064 (EC-44): order of the two writes of a bet submission, and recovery.
 */

interface StreamEvent {
  readonly engineEpoch: number;
  readonly seq: number;
  readonly eventId: string;
}

const R = 'r-9';
const applied: readonly StreamEvent[] = [
  { engineEpoch: 2, seq: 8, eventId: deriveEventId('engine.round_opened', R) },
  { engineEpoch: 2, seq: 9, eventId: deriveEventId('engine.bet_registered', R, 'b-1') },
  { engineEpoch: 2, seq: 10, eventId: deriveEventId('engine.round_started', R) },
];
const cursor: EngineEventCursor = { engineEpoch: 2, lastSeq: 10 };
const recordAt = (seq: number): AppliedEngineEvent | null => applied.find((event) => event.seq === seq) ?? null;
const resolve = (event: StreamEvent, record: AppliedEngineEvent | null = recordAt(event.seq)): EngineEventDisposition =>
  resolveEngineEvent(cursor, event, record);

describe('resolveEngineEvent: identity of an event at an applied position (D-065, EC-43)', () => {
  it('a redelivery of the very event recorded at the position is a DUPLICATE', () => {
    for (const event of applied) {
      expect(resolve(event)).toBe('DUPLICATE');
    }
  });

  it('another event at an applied position, same epoch, is a CONFLICT — where the position-only function says DUPLICATE', () => {
    const stranger = { engineEpoch: 2, seq: 9, eventId: deriveEventId('engine.cashout_decided', R, 'b-1') };
    expect(classifyEngineEvent(cursor, stranger)).toBe('DUPLICATE');
    expect(resolve(stranger)).toBe('CONFLICT');
  });

  it('the same eventId at an applied position under another epoch is a CONFLICT', () => {
    const older = { engineEpoch: 1, seq: 9, eventId: deriveEventId('engine.bet_registered', R, 'b-1') };
    expect(classifyEngineEvent(cursor, older)).toBe('DUPLICATE');
    expect(resolve(older)).toBe('CONFLICT');
    const newer = { ...older, engineEpoch: 3 };
    expect(resolve(newer)).toBe('CONFLICT');
  });

  it('an applied position without a record, or with the record of another position, is never called a duplicate', () => {
    const event = applied[1];
    if (event === undefined) throw new Error('missing fixture');
    expect(resolve(event, null)).toBe('CONFLICT');
    expect(resolve(event, recordAt(8))).toBe('CONFLICT');
  });

  it('positions that are not applied yet get the answer of the position rule, whatever record is passed', () => {
    const next = { engineEpoch: 2, seq: 11, eventId: deriveEventId('engine.round_crashed', R) };
    const early = { ...next, seq: 13 };
    const stale = { ...next, engineEpoch: 1 };
    for (const record of [null, recordAt(10)]) {
      expect(resolveEngineEvent(cursor, next, record)).toBe('APPLY');
      expect(resolveEngineEvent(cursor, early, record)).toBe('EARLY');
      expect(resolveEngineEvent(cursor, stale, record)).toBe('STALE');
    }
    expect(resolveEngineEvent(INITIAL_ENGINE_EVENT_CURSOR, { engineEpoch: 1, seq: 1, eventId: next.eventId }, null)).toBe('APPLY');
  });

  it('agrees with classifyEngineEvent everywhere except at an applied position it cannot confirm', () => {
    for (let lastSeq = 0; lastSeq <= 4; lastSeq += 1) {
      for (let cursorEpoch = 0; cursorEpoch <= 3; cursorEpoch += 1) {
        const at: EngineEventCursor = { engineEpoch: cursorEpoch, lastSeq };
        for (let seq = 1; seq <= 6; seq += 1) {
          for (let engineEpoch = 1; engineEpoch <= 4; engineEpoch += 1) {
            const event = { engineEpoch, seq, eventId: `engine.round_opened:r-${String(seq)}` };
            const byPosition = classifyEngineEvent(at, event);
            const same = resolveEngineEvent(at, event, { seq, engineEpoch, eventId: event.eventId });
            const other = resolveEngineEvent(at, event, { seq, engineEpoch, eventId: 'engine.round_started:r-0' });
            expect(same).toBe(byPosition);
            expect(other).toBe(byPosition === 'DUPLICATE' ? 'CONFLICT' : byPosition);
          }
        }
      }
    }
  });

  it('a consumer that follows it applies each event once and sets a stranger aside without acknowledging it', () => {
    let at: EngineEventCursor = INITIAL_ENGINE_EVENT_CURSOR;
    const records = new Map<number, AppliedEngineEvent>();
    const acknowledged: string[] = [];
    const setAside: string[] = [];
    const deliver = (event: StreamEvent): void => {
      const disposition = resolveEngineEvent(at, event, records.get(event.seq) ?? null);
      if (disposition === 'APPLY') {
        records.set(event.seq, event);
        at = { engineEpoch: event.engineEpoch, lastSeq: event.seq };
      }
      if (disposition === 'APPLY' || disposition === 'DUPLICATE' || disposition === 'STALE') acknowledged.push(event.eventId);
      if (disposition === 'CONFLICT') setAside.push(event.eventId);
    };
    const history = applied.map((event, index) => ({ ...event, seq: index + 1 }));
    const stranger = { engineEpoch: 2, seq: 2, eventId: deriveEventId('engine.cashout_decided', R, 'b-1') };
    for (const event of [...history, ...history, stranger, ...history]) deliver(event);
    expect(at).toEqual({ engineEpoch: 2, lastSeq: 3 });
    expect(records.size).toBe(3);
    expect(acknowledged).toHaveLength(9);
    expect(setAside).toEqual([stranger.eventId]);
  });

  it('the record of an applied position is its seq, its epoch and its eventId, and nothing else', () => {
    expect(validate(appliedEngineEventSchema, applied[0]).ok).toBe(true);
    expect(validate(appliedEngineEventSchema, { ...applied[0], seq: 0 }).ok).toBe(false);
    expect(validate(appliedEngineEventSchema, { ...applied[0], engineEpoch: 0 }).ok).toBe(false);
    expect(validate(appliedEngineEventSchema, { ...applied[0], eventId: 'not an event id' }).ok).toBe(false);
    expect(validate(appliedEngineEventSchema, { ...applied[0], seed: 'x' }).ok).toBe(false);
    expect(OPERATIONAL_ALERTS.ENGINE_SEQUENCE_CONFLICT).toBe('IMMEDIATE');
  });
});

describe('submission of a bet: the database mark first, the stream event second (D-064, EC-44)', () => {
  it('fixes the order of the two writes', () => {
    expect(BET_SUBMISSION_WRITE_ORDER).toEqual(['DATABASE_MARK', 'STREAM_EVENT']);
  });

  it('only a bet marked as submitted and still unanswered owes its bets.bet_placed event', () => {
    expect(BET_ORDERING_STATES.filter(owesBetPlacedEvent)).toEqual(['PENDING_SUBMITTED']);
  });

  it('with the mark first, the engine can only answer a bet the table knows as submitted: both answers settle it', () => {
    expect(ENGINE_EVENT_BET_EFFECTS['engine.bet_registered'].PENDING_SUBMITTED).toEqual({ effect: 'TRANSITION', trigger: 'ENGINE_REGISTERED' });
    expect(ENGINE_EVENT_BET_EFFECTS['engine.bet_refused'].PENDING_SUBMITTED).toEqual({ effect: 'TRANSITION', trigger: 'ENGINE_REFUSED' });
    // An answer for a bet that was never marked stays an anomaly (D-064): a person decides.
    expect(ENGINE_EVENT_BET_EFFECTS['engine.bet_registered'].PENDING_UNSUBMITTED).toEqual({ effect: 'ANOMALY' });
  });

  it('a submitted bet survives the start and the crash untouched, so the event written again after a restart still finds it', () => {
    expect(ENGINE_EVENT_BET_EFFECTS['engine.round_started'].PENDING_SUBMITTED).toEqual({ effect: 'NO_EFFECT' });
    expect(ENGINE_EVENT_BET_EFFECTS['engine.round_crashed'].PENDING_SUBMITTED).toEqual({ effect: 'NO_EFFECT' });
    // A voided round refunds it: nothing is owed to the engine any more.
    expect(ENGINE_EVENT_BET_EFFECTS['engine.round_voided'].PENDING_SUBMITTED).toEqual({ effect: 'TRANSITION', trigger: 'ROUND_VOIDED' });
    expect(owesBetPlacedEvent('REFUNDED')).toBe(false);
  });

  it('a round blocked by an unanswered submission has its alert', () => {
    expect(OPERATIONAL_ALERTS.BET_SUBMISSION_UNANSWERED).toBe('THRESHOLD');
  });
});

describe('playerState: bets of the two most recent rounds (D-068)', () => {
  const example = BETS_API_EXAMPLES.playerStateResponse;
  const [bet] = example.bets;

  it('accepts bets of two rounds and refuses a third round', () => {
    if (bet === undefined) throw new Error('the playerState example must contain a bet');
    expect(PLAYER_STATE_ROUNDS).toBe(2);
    const inRound = (roundId: string, betId: string) => ({ ...bet, roundId, betId });
    expect(validate(playerStateResponseSchema, { ...example, bets: [inRound('r-41', 'b-a'), inRound('r-42', 'b-b')] }).ok).toBe(true);
    expect(
      validate(playerStateResponseSchema, { ...example, bets: [inRound('r-40', 'b-a'), inRound('r-41', 'b-b'), inRound('r-42', 'b-c')] }).ok,
    ).toBe(false);
  });
});

describe('published values of the keys bound by the notice (D-063)', () => {
  const example = BETS_API_EXAMPLES.drawParameterScheduleResponse;

  it('the schedule carries the three bound limits in force, all mandatory', () => {
    expect(Object.keys(example.currentLimits).sort()).toEqual(['maxBet', 'maxPayoutPerBet', 'maxRoundExposure']);
    const { currentLimits: _removed, ...without } = example;
    expect(validate(drawParameterScheduleResponseSchema, without).ok).toBe(false);
    expect(validate(drawParameterScheduleResponseSchema, { ...example, currentLimits: { maxBet: 1, maxPayoutPerBet: 1 } }).ok).toBe(false);
  });

  it('the schedule can announce a change of a bound limit, with the same 24-hour rule', () => {
    const announcedAtMs = example.asOfMs - 1_000;
    const change = { key: 'maxPayoutPerBet', value: 1_000_000, announcedAtMs, effectiveAtMs: announcedAtMs + 86_400_000 };
    expect(validate(drawParameterScheduleResponseSchema, { ...example, changes: [change] }).ok).toBe(true);
    expect(validate(drawParameterScheduleResponseSchema, { ...example, changes: [{ ...change, effectiveAtMs: change.effectiveAtMs - 1 }] }).ok).toBe(false);
    expect(validate(drawParameterScheduleResponseSchema, { ...example, changes: [{ ...change, key: 'minBet' }] }).ok).toBe(false);
  });
});
