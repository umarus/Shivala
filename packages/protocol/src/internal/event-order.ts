import * as v from 'valibot';

import type { BetStatus } from '../shared/enums.js';
import type { BetTransitionTrigger } from '../shared/transitions.js';

/**
 * Order of the durable engine events and identity of the engine that wrote them (D-058, D-059).
 *
 * The engine is the only writer of `REDIS_STREAMS.engineEvents`. It numbers its events with a
 * contiguous sequence (`seq`) and stamps them with its epoch (`engineEpoch`). The bets service,
 * whatever its number of replicas and whatever the order in which the events reach it, applies
 * them in the order of `seq`, each one exactly once. This file holds the rule as data and as
 * one pure function, so that it can be tested from outside (docs/ARCHITECTURE.md §8.2).
 */

/** Epoch of an engine instance: 1 for the first engine that ever took the active lock. */
export const engineEpochSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
export type EngineEpoch = v.InferOutput<typeof engineEpochSchema>;

/** Position of an event in the engine-events stream: 1, 2, 3... without gap. */
export const engineEventSeqSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
export type EngineEventSeq = v.InferOutput<typeof engineEventSeqSchema>;

/**
 * How far the engine events have been written (Redis key `REDIS_KEYS.engineEventCursor`,
 * engine side) or applied (database row, bets service side).
 *
 * - Engine side: the active engine writes an event only through an atomic operation that
 *   checks that `REDIS_KEYS.engineEpoch` still holds its own epoch and that the cursor holds
 *   `seq - 1`, appends the event and advances the cursor. An engine that lost the lock cannot
 *   append any more; an engine that takes over reads the cursor and continues at `lastSeq + 1`.
 * - Bets service side: the cursor is advanced in the very database transaction that applies
 *   the event. `lastSeq: 0` and `engineEpoch: 0` describe a service that applied nothing yet.
 */
export const engineEventCursorSchema = v.strictObject({
  /** Epoch of the last event written or applied; 0 when there is none. */
  engineEpoch: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
  /** `seq` of the last event written or applied; 0 when there is none. */
  lastSeq: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
});
export type EngineEventCursor = v.InferOutput<typeof engineEventCursorSchema>;

export const INITIAL_ENGINE_EVENT_CURSOR = Object.freeze({ engineEpoch: 0, lastSeq: 0 }) satisfies EngineEventCursor;

/**
 * What the consumer does with an engine event, given its cursor.
 *
 * - `APPLY`: the next event. Apply it and advance the cursor, in one database transaction.
 * - `DUPLICATE`: already applied (redelivery). Acknowledge, no effect.
 * - `EARLY`: an earlier event is still missing. No effect, NOT acknowledged: it is read again
 *   later. It is never dropped and never applied out of turn.
 * - `STALE`: written by a deposed engine after a newer epoch was applied. Acknowledge, no
 *   effect, alert `STALE_ENGINE_EPOCH`.
 * - `CONFLICT`: a newer epoch claims a position that is already applied. No effect, not
 *   acknowledged, alert `ENGINE_SEQUENCE_CONFLICT`: the conditional write of the engine was
 *   bypassed (Redis lost data); a person decides (RUNBOOK).
 */
export const ENGINE_EVENT_DISPOSITIONS = ['APPLY', 'DUPLICATE', 'EARLY', 'STALE', 'CONFLICT'] as const;
export type EngineEventDisposition = (typeof ENGINE_EVENT_DISPOSITIONS)[number];

/**
 * The ordering rule (D-058 invariants O-1 to O-4, D-059). Pure: same cursor and same event,
 * same answer. It looks at nothing but `engineEpoch` and `seq`: neither the type of the event
 * nor the status of a bet may change the order.
 *
 * A `DUPLICATE` is confirmed by the consumer with the `eventId` recorded at that position: a
 * different `eventId` at an applied position is a `CONFLICT`.
 */
export function classifyEngineEvent(
  cursor: EngineEventCursor,
  event: { readonly engineEpoch: number; readonly seq: number },
): EngineEventDisposition {
  if (event.seq <= cursor.lastSeq) {
    return event.engineEpoch > cursor.engineEpoch ? 'CONFLICT' : 'DUPLICATE';
  }
  if (event.engineEpoch < cursor.engineEpoch) return 'STALE';
  return event.seq === cursor.lastSeq + 1 ? 'APPLY' : 'EARLY';
}

// ---------------------------------------------------------------------------
// Effect of an event applied in order on a bet (D-058, invariants O-5 to O-8)
// ---------------------------------------------------------------------------

/**
 * Status of a bet as the ordering rule needs it: `PENDING` is split in two, because what
 * `engine.round_started` does to a pending bet depends on whether the bet was already handed
 * to the engine.
 *
 * - `PENDING_UNSUBMITTED`: recorded, `bets.bet_placed` not written (debit in flight, refused
 *   answer not yet processed, or outcome unknown).
 * - `PENDING_SUBMITTED`: debit succeeded and `bets.bet_placed` written; the engine owes exactly
 *   one answer (`engine.bet_registered` or `engine.bet_refused`, D-035).
 */
export const BET_ORDERING_STATES = [
  'PENDING_UNSUBMITTED',
  'PENDING_SUBMITTED',
  'ACTIVE',
  'CASHED',
  'LOST',
  'CANCELLED',
  'REFUNDED',
] as const;
export type BetOrderingState = (typeof BET_ORDERING_STATES)[number];

/** The `BetStatus` stored in the database for an ordering state. */
export function betStatusOfOrderingState(state: BetOrderingState): BetStatus {
  return state === 'PENDING_UNSUBMITTED' || state === 'PENDING_SUBMITTED' ? 'PENDING' : state;
}

/**
 * - `TRANSITION`: the bet changes status through the named trigger of `BET_STATUS_TRANSITIONS`
 *   (with its wallet movement), in the transaction that advances the cursor.
 * - `NO_EFFECT`: expected situation, nothing to do for this bet (the reason is in the table of
 *   docs/ARCHITECTURE.md §8.2).
 * - `ANOMALY`: cannot happen if the engine and the bets service follow their contracts. The
 *   bet is left untouched, the event is recorded in full, the cursor advances, and the alert
 *   `ENGINE_EVENT_ANOMALY` is raised. A cashout decision in this case is kept as a disputed
 *   gain: it is never silently dropped.
 */
export type EngineEventBetEffect =
  | { readonly effect: 'TRANSITION'; readonly trigger: BetTransitionTrigger }
  | { readonly effect: 'NO_EFFECT' }
  | { readonly effect: 'ANOMALY' };

const to = (trigger: BetTransitionTrigger): EngineEventBetEffect => ({ effect: 'TRANSITION', trigger });
const NO_EFFECT: EngineEventBetEffect = { effect: 'NO_EFFECT' };
const ANOMALY: EngineEventBetEffect = { effect: 'ANOMALY' };

/** Engine events that change, or may change, the status of bets. */
export const BET_AFFECTING_ENGINE_EVENT_TYPES = [
  'engine.bet_registered',
  'engine.bet_refused',
  'engine.bet_unregistered',
  'engine.cancel_refused',
  'engine.cashout_decided',
  'engine.round_started',
  'engine.round_crashed',
  'engine.round_voided',
] as const;
export type BetAffectingEngineEventType = (typeof BET_AFFECTING_ENGINE_EVENT_TYPES)[number];

/**
 * Effect of each engine event, applied in the order of `seq`, on a bet according to the state
 * the bet is in at that moment. The first five events concern the bet they name; the last
 * three concern every bet of the round. `engine.round_opened` and `engine.round_settled`
 * change no bet.
 *
 * This table is the whole rule: there is no "ignore because the bet is in a final status".
 */
export const ENGINE_EVENT_BET_EFFECTS = {
  'engine.bet_registered': {
    PENDING_UNSUBMITTED: ANOMALY,
    PENDING_SUBMITTED: to('ENGINE_REGISTERED'),
    ACTIVE: ANOMALY,
    CASHED: ANOMALY,
    LOST: ANOMALY,
    CANCELLED: ANOMALY,
    REFUNDED: ANOMALY,
  },
  'engine.bet_refused': {
    PENDING_UNSUBMITTED: ANOMALY,
    PENDING_SUBMITTED: to('ENGINE_REFUSED'),
    ACTIVE: ANOMALY,
    CASHED: ANOMALY,
    LOST: ANOMALY,
    CANCELLED: ANOMALY,
    // The round was voided before the engine answered: the bet is already refunded.
    REFUNDED: NO_EFFECT,
  },
  'engine.bet_unregistered': {
    PENDING_UNSUBMITTED: ANOMALY,
    PENDING_SUBMITTED: ANOMALY,
    ACTIVE: to('PLAYER_CANCELLED'),
    CASHED: ANOMALY,
    LOST: ANOMALY,
    CANCELLED: ANOMALY,
    REFUNDED: ANOMALY,
  },
  // The bet stays as it is; the refusal is the answer to the player's `bet.cancel`.
  'engine.cancel_refused': {
    PENDING_UNSUBMITTED: ANOMALY,
    PENDING_SUBMITTED: ANOMALY,
    ACTIVE: NO_EFFECT,
    CASHED: NO_EFFECT,
    LOST: NO_EFFECT,
    CANCELLED: NO_EFFECT,
    REFUNDED: NO_EFFECT,
  },
  'engine.cashout_decided': {
    PENDING_UNSUBMITTED: ANOMALY,
    PENDING_SUBMITTED: ANOMALY,
    ACTIVE: to('CASHOUT_DECIDED'),
    CASHED: ANOMALY,
    LOST: ANOMALY,
    CANCELLED: ANOMALY,
    REFUNDED: ANOMALY,
  },
  'engine.round_started': {
    // Never handed to the engine and betting is closed: refused, debit rolled back if it
    // succeeded or if its outcome is unknown. `bets.bet_placed` is never written afterwards.
    PENDING_UNSUBMITTED: to('DEBIT_UNRESOLVED_AT_CLOSE'),
    // Waits for the engine's answer, which has a lower `seq` if the bet plays.
    PENDING_SUBMITTED: NO_EFFECT,
    ACTIVE: NO_EFFECT,
    CASHED: ANOMALY,
    LOST: ANOMALY,
    CANCELLED: NO_EFFECT,
    REFUNDED: ANOMALY,
  },
  'engine.round_crashed': {
    PENDING_UNSUBMITTED: ANOMALY,
    // Not registered before the start: `engine.bet_refused` follows.
    PENDING_SUBMITTED: NO_EFFECT,
    ACTIVE: to('ROUND_CRASHED'),
    CASHED: NO_EFFECT,
    LOST: ANOMALY,
    CANCELLED: NO_EFFECT,
    REFUNDED: ANOMALY,
  },
  'engine.round_voided': {
    PENDING_UNSUBMITTED: to('ROUND_VOIDED'),
    PENDING_SUBMITTED: to('ROUND_VOIDED'),
    ACTIVE: to('ROUND_VOIDED'),
    // Confirmed cashouts stand (SPEC §8).
    CASHED: NO_EFFECT,
    LOST: ANOMALY,
    CANCELLED: NO_EFFECT,
    REFUNDED: ANOMALY,
  },
} as const satisfies Record<BetAffectingEngineEventType, Record<BetOrderingState, EngineEventBetEffect>>;
