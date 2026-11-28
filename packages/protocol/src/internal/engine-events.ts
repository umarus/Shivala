import * as v from 'valibot';

import { cashoutKindSchema, roundVoidReasonSchema } from '../shared/enums.js';
import { gameConfigSchema } from '../shared/game-config.js';
import {
  betIdSchema,
  chainIndexSchema,
  multiplierCentsSchema,
  playerIdSchema,
  requestIdSchema,
  roundIdSchema,
  seedHashSchema,
  seedSchema,
  wallClockMsSchema,
} from '../shared/primitives.js';
import { eventIdSchema } from './event-id.js';

/**
 * Durable events engine -> bets service (`REDIS_STREAMS.engineEvents`, D-014).
 *
 * - Strict objects: an unknown field is refused. No optional field: absent data is `null`.
 * - `emittedAtMs` and the other `...AtMs` fields are wall-clock times for display and archive.
 *   They never take part in a decision: decisions are made on the engine's monotonic clock.
 * - Secrecy (SPEC §3): the crash point and the seed appear in `engine.round_crashed` and
 *   `engine.round_voided` only. Every other event can be emitted while the round is in
 *   `BETTING` or `RUNNING` and carries neither.
 */

const roundEventHeader = {
  eventId: eventIdSchema,
  roundId: roundIdSchema,
  emittedAtMs: wallClockMsSchema,
};

/** Milliseconds elapsed since the start of the run, on the engine's monotonic clock. */
const elapsedMsSchema = v.pipe(v.number(), v.finite(), v.minValue(0));

/**
 * A round was created and betting is open. Carries the configuration the round runs with.
 *
 * D-039: `config.houseEdgeBps` and `config.maxMultiplierCents` are the parameters of the draw of
 * this round. The engine used exactly these values to compute the crash point, publishes them
 * in `round.betting` before betting opens, and the bets service archives them with the round.
 */
export const engineRoundOpenedSchema = v.strictObject({
  type: v.literal('engine.round_opened'),
  ...roundEventHeader,
  chainIndex: chainIndexSchema,
  seedHash: seedHashSchema,
  openedAtMs: wallClockMsSchema,
  /** Indicative wall-clock end of betting. The engine's monotonic clock decides (D-035). */
  closesAtMs: wallClockMsSchema,
  configVersion: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  config: gameConfigSchema,
});
export type EngineRoundOpened = v.InferOutput<typeof engineRoundOpenedSchema>;

/** Answer to `bets.bet_placed`: the bet is in the round. The bet becomes `ACTIVE`. */
export const engineBetRegisteredSchema = v.strictObject({
  type: v.literal('engine.bet_registered'),
  ...roundEventHeader,
  betId: betIdSchema,
});
export type EngineBetRegistered = v.InferOutput<typeof engineBetRegisteredSchema>;

/** Answer to `bets.bet_placed`: received too late or for another round. Roll the debit back. */
export const engineBetRefusedSchema = v.strictObject({
  type: v.literal('engine.bet_refused'),
  ...roundEventHeader,
  betId: betIdSchema,
  code: v.picklist(['BETTING_CLOSED', 'ROUND_NOT_FOUND']),
});
export type EngineBetRefused = v.InferOutput<typeof engineBetRefusedSchema>;

/** Answer to `bets.cancel_requested`: the bet left the round. Roll the debit back. */
export const engineBetUnregisteredSchema = v.strictObject({
  type: v.literal('engine.bet_unregistered'),
  ...roundEventHeader,
  betId: betIdSchema,
});
export type EngineBetUnregistered = v.InferOutput<typeof engineBetUnregisteredSchema>;

/** Answer to `bets.cancel_requested`: the bet stays in the round. */
export const engineCancelRefusedSchema = v.strictObject({
  type: v.literal('engine.cancel_refused'),
  ...roundEventHeader,
  betId: betIdSchema,
  code: v.picklist(['BETTING_CLOSED', 'BET_NOT_FOUND', 'BET_NOT_ACTIVE']),
});
export type EngineCancelRefused = v.InferOutput<typeof engineCancelRefusedSchema>;

/** Betting is closed and the run started. No bet can join or leave the round any more. */
export const engineRoundStartedSchema = v.strictObject({
  type: v.literal('engine.round_started'),
  ...roundEventHeader,
  startedAtMs: wallClockMsSchema,
  /** Number of bets in the engine's registry. The bets service checks it against its own count. */
  registeredBetCount: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
});
export type EngineRoundStarted = v.InferOutput<typeof engineRoundStartedSchema>;

/**
 * The engine decided a cashout (D-013). The bets service computes the payout, records it and
 * credits the wallet; it never questions the decision.
 */
export const engineCashoutDecidedSchema = v.strictObject({
  type: v.literal('engine.cashout_decided'),
  ...roundEventHeader,
  betId: betIdSchema,
  playerId: playerIdSchema,
  kind: cashoutKindSchema,
  /**
   * `MANUAL`: multiplier at the reception time, rounded down to the hundredth (R-3).
   * `AUTO`: exactly the player's target. `MAX_PAYOUT`: the bet's `forcedCashoutCents`.
   * `MAX_MULTIPLIER`: the maximum multiplier of the round (R-1).
   */
  multiplierCents: multiplierCentsSchema,
  /** Instant of the decision since the start of the run, for audit and dispute handling. */
  elapsedMs: elapsedMsSchema,
  /** `requestId` of the player's `bet.cashout` when `kind` is `MANUAL`, otherwise `null`. */
  requestId: v.nullable(requestIdSchema),
});
export type EngineCashoutDecided = v.InferOutput<typeof engineCashoutDecidedSchema>;

/** The crash point was reached. Bets still active are `LOST`. Reveals the outcome. */
export const engineRoundCrashedSchema = v.strictObject({
  type: v.literal('engine.round_crashed'),
  ...roundEventHeader,
  crashPointCents: multiplierCentsSchema,
  seed: seedSchema,
  crashedAtMs: wallClockMsSchema,
  /** Duration of the run. */
  elapsedMs: elapsedMsSchema,
});
export type EngineRoundCrashed = v.InferOutput<typeof engineRoundCrashedSchema>;

/**
 * The round is voided (SPEC §8, "Pannes"): confirmed cashouts stand, bets still pending or
 * active are refunded. The seed is revealed anyway. Reveals the outcome.
 */
export const engineRoundVoidedSchema = v.strictObject({
  type: v.literal('engine.round_voided'),
  ...roundEventHeader,
  reason: roundVoidReasonSchema,
  voidedInState: v.picklist(['BETTING', 'RUNNING']),
  /** Crash point the round would have had, recomputed from the seed, for the archive. */
  crashPointCents: multiplierCentsSchema,
  seed: seedSchema,
  voidedAtMs: wallClockMsSchema,
});
export type EngineRoundVoided = v.InferOutput<typeof engineRoundVoidedSchema>;

/** The round is archived (`SETTLED`), after `bets.round_closed`. The next round can open. */
export const engineRoundSettledSchema = v.strictObject({
  type: v.literal('engine.round_settled'),
  ...roundEventHeader,
  voided: v.boolean(),
  settledAtMs: wallClockMsSchema,
});
export type EngineRoundSettled = v.InferOutput<typeof engineRoundSettledSchema>;

export const engineEventSchema = v.variant('type', [
  engineRoundOpenedSchema,
  engineBetRegisteredSchema,
  engineBetRefusedSchema,
  engineBetUnregisteredSchema,
  engineCancelRefusedSchema,
  engineRoundStartedSchema,
  engineCashoutDecidedSchema,
  engineRoundCrashedSchema,
  engineRoundVoidedSchema,
  engineRoundSettledSchema,
]);
export type EngineEvent = v.InferOutput<typeof engineEventSchema>;
export type EngineEventType = EngineEvent['type'];
