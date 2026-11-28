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

/**
 * Place a bet during `BETTING`. Replayable: the same `requestId` gives the same answer. A
 * `requestId` is unique for the whole game (D-062, EC-29): the client draws it from a
 * cryptographic generator (UUID version 4).
 */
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
 * No `requestId`: deliberate exception to SPEC §1 (D-062, EC-28). The bet is the idempotency
 * key of the cancellation: a bet is cancelled at most once and the `txId` of its rollback is
 * derived from it. Replay rule (D-062): once the player's cancellation has succeeded, every
 * replay is answered `bet.cancelled` with the same bet and moves no money; a refusal is not
 * remembered, it reflects the state of the bet at each call; a bet that is `CANCELLED` for
 * another reason (refused bet) is answered `BET_NOT_ACTIVE`.
 */
export const betCancelMessageSchema = v.strictObject({
  type: v.literal('bet.cancel'),
  betId: betIdSchema,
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
