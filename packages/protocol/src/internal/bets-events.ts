import * as v from 'valibot';

import { gameConfigSnapshotSchema } from '../shared/game-config.js';
import {
  amountXofSchema,
  autoCashoutCentsSchema,
  betIdSchema,
  multiplierCentsSchema,
  playerIdSchema,
  roundIdSchema,
  slotSchema,
  wallClockMsSchema,
} from '../shared/primitives.js';
import { eventIdSchema } from './event-id.js';

/**
 * Durable events bets service -> engine (`REDIS_STREAMS.betsEvents`, D-014).
 * Same conventions as the engine events: strict objects, `null` instead of optional fields.
 * None of them can carry the crash point or the seed: the bets service does not know them
 * before the engine reveals them.
 */

const roundEventHeader = {
  eventId: eventIdSchema,
  roundId: roundIdSchema,
  emittedAtMs: wallClockMsSchema,
};

/**
 * A bet was debited and asks to join the round ("mise acceptee" of PLAN J1-A1). The engine
 * answers with exactly one `engine.bet_registered` or `engine.bet_refused` (D-035).
 */
export const betsBetPlacedSchema = v.strictObject({
  type: v.literal('bets.bet_placed'),
  ...roundEventHeader,
  betId: betIdSchema,
  playerId: playerIdSchema,
  slot: slotSchema,
  amount: amountXofSchema,
  /** Auto-cashout target, or `null` when the player set none. */
  autoCashoutCents: v.nullable(autoCashoutCentsSchema),
  /**
   * Multiplier at which `amount x multiplier` reaches the maximum payout per bet: the engine
   * forces the cashout there (`MAX_PAYOUT`). Computed by the bets service, so that the engine
   * does no money arithmetic.
   */
  forcedCashoutCents: multiplierCentsSchema,
});
export type BetsBetPlaced = v.InferOutput<typeof betsBetPlacedSchema>;

/**
 * The player asked to cancel a bet ("mise annulee" of PLAN J1-A1). The engine answers with
 * exactly one `engine.bet_unregistered` or `engine.cancel_refused`. The bets service rolls the
 * debit back only after `engine.bet_unregistered`.
 */
export const betsCancelRequestedSchema = v.strictObject({
  type: v.literal('bets.cancel_requested'),
  ...roundEventHeader,
  betId: betIdSchema,
  playerId: playerIdSchema,
});
export type BetsCancelRequested = v.InferOutput<typeof betsCancelRequestedSchema>;

/**
 * Every outcome of the round is recorded in the database: bet statuses, and one `wallet_tx`
 * row per credit or rollback owed (recorded, not necessarily delivered yet: R-7). The engine
 * waits for this event before it moves the round to `SETTLED`.
 */
export const betsRoundClosedSchema = v.strictObject({
  type: v.literal('bets.round_closed'),
  ...roundEventHeader,
  voided: v.boolean(),
});
export type BetsRoundClosed = v.InferOutput<typeof betsRoundClosedSchema>;

/**
 * The game configuration changed, or the bets service (re)started (D-030). Not tied to a
 * round. Idempotence is by `configVersion`: the engine keeps the highest version it has seen
 * and applies it to the next round it creates.
 */
export const betsConfigPublishedSchema = v.strictObject({
  type: v.literal('bets.config_published'),
  emittedAtMs: wallClockMsSchema,
  snapshot: gameConfigSnapshotSchema,
});
export type BetsConfigPublished = v.InferOutput<typeof betsConfigPublishedSchema>;

export const betsEventSchema = v.variant('type', [
  betsBetPlacedSchema,
  betsCancelRequestedSchema,
  betsRoundClosedSchema,
  betsConfigPublishedSchema,
]);
export type BetsEvent = v.InferOutput<typeof betsEventSchema>;
export type BetsEventType = BetsEvent['type'];
