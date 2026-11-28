import * as v from 'valibot';

import {
  amountXofSchema,
  autoCashoutCentsSchema,
  betIdSchema,
  requestIdSchema,
  roundIdSchema,
  slotSchema,
} from '../shared/primitives.js';

/**
 * Client -> server messages (SPEC §5). Strict objects: an unknown field is refused. No
 * optional field: an absent value is `null`.
 *
 * None of them carries a `playerId`: the gateway takes it from the authenticated session.
 */

/** Place a bet during `BETTING`. Replayable: the same `requestId` gives the same answer. */
export const betPlaceMessageSchema = v.strictObject({
  type: v.literal('bet.place'),
  roundId: roundIdSchema,
  slot: slotSchema,
  /** Stake in whole XOF. */
  amount: amountXofSchema,
  /** Auto-cashout target in hundredths (at least 101 = 1.01x), or `null` for none. */
  autoCashout: v.nullable(autoCashoutCentsSchema),
  requestId: requestIdSchema,
});
export type BetPlaceMessage = v.InferOutput<typeof betPlaceMessageSchema>;

/**
 * Cancel a bet during `BETTING`.
 *
 * `requestId` is an addition to SPEC §5 (EC-28): every money request carries one (SPEC §1), the
 * answer echoes it, and an `error` can name the request. The idempotency key of the
 * cancellation itself stays the bet (a bet is cancelled at most once, its rollback `txId` is
 * derived from it): replaying `bet.cancel` for a bet already cancelled, with the same
 * `requestId` or a new one, is answered `bet.cancelled` again and moves no money.
 */
export const betCancelMessageSchema = v.strictObject({
  type: v.literal('bet.cancel'),
  betId: betIdSchema,
  requestId: requestIdSchema,
});
export type BetCancelMessage = v.InferOutput<typeof betCancelMessageSchema>;

/** Cash a bet out during `RUNNING`. The engine's reception time decides (D-013). */
export const betCashoutMessageSchema = v.strictObject({
  type: v.literal('bet.cashout'),
  betId: betIdSchema,
  requestId: requestIdSchema,
});
export type BetCashoutMessage = v.InferOutput<typeof betCashoutMessageSchema>;

export const clientMessageSchema = v.variant('type', [
  betPlaceMessageSchema,
  betCancelMessageSchema,
  betCashoutMessageSchema,
]);
export type ClientMessage = v.InferOutput<typeof clientMessageSchema>;
export type ClientMessageType = ClientMessage['type'];
