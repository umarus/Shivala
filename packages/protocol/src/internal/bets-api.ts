import * as v from 'valibot';

import { betStatusSchema } from '../shared/enums.js';
import { betRejectionCodeSchema, cancelRejectionCodeSchema } from '../shared/error-codes.js';
import {
  amountXofSchema,
  autoCashoutCentsSchema,
  balanceXofSchema,
  betIdSchema,
  multiplierCentsSchema,
  playerIdSchema,
  requestIdSchema,
  roundIdSchema,
  slotSchema,
} from '../shared/primitives.js';

/**
 * Internal HTTP API gateway -> bets service (Fastify, internal network only).
 *
 * - The gateway authenticates the player and sets `playerId` itself: it never forwards a
 *   `playerId` chosen by the client.
 * - An expected refusal is a `200` response with `outcome: 'REJECTED'` and a stable code. Any
 *   other HTTP status, or a timeout, means "outcome unknown": the gateway answers
 *   `SERVICE_UNAVAILABLE` and the client replays the same request (same `requestId`).
 * - Every route is idempotent: replaying a request returns the first answer.
 * - All bodies are JSON; `playerId` travels in the body (its format is not ours, see
 *   `playerIdSchema`), never in the URL.
 */
export const BETS_INTERNAL_API = {
  placeBet: { method: 'POST', path: '/internal/v1/bets/place' },
  cancelBet: { method: 'POST', path: '/internal/v1/bets/cancel' },
  playerState: { method: 'POST', path: '/internal/v1/players/state' },
} as const;

/** A bet as shown to its owner. */
export const betViewSchema = v.strictObject({
  betId: betIdSchema,
  roundId: roundIdSchema,
  slot: slotSchema,
  amount: amountXofSchema,
  autoCashoutCents: v.nullable(autoCashoutCentsSchema),
  status: betStatusSchema,
  /** Set when `status` is `CASHED`, otherwise `null`. */
  cashoutMultiplierCents: v.nullable(multiplierCentsSchema),
  /** Payout in XOF when `status` is `CASHED`, otherwise `null`. */
  payout: v.nullable(amountXofSchema),
});
export type BetView = v.InferOutput<typeof betViewSchema>;

/**
 * Balance known to the bets service when it answers, or `null` when the wallet could not be
 * read. Display only (SPEC §6): the game holds no balance.
 */
const knownBalanceSchema = v.nullable(balanceXofSchema);

// --- Place a bet (SPEC §5 `bet.place`) ---

export const placeBetRequestSchema = v.strictObject({
  requestId: requestIdSchema,
  playerId: playerIdSchema,
  roundId: roundIdSchema,
  slot: slotSchema,
  amount: amountXofSchema,
  autoCashoutCents: v.nullable(autoCashoutCentsSchema),
});
export type PlaceBetRequest = v.InferOutput<typeof placeBetRequestSchema>;

/**
 * `ACCEPTED` is answered only once the debit succeeded AND the engine registered the bet
 * (`engine.bet_registered`): the bet is `ACTIVE`.
 */
export const placeBetResponseSchema = v.variant('outcome', [
  v.strictObject({
    outcome: v.literal('ACCEPTED'),
    bet: betViewSchema,
    balance: knownBalanceSchema,
  }),
  v.strictObject({
    outcome: v.literal('REJECTED'),
    code: betRejectionCodeSchema,
    /** Identifier of the refused bet when one was recorded, otherwise `null`. */
    betId: v.nullable(betIdSchema),
    balance: knownBalanceSchema,
  }),
]);
export type PlaceBetResponse = v.InferOutput<typeof placeBetResponseSchema>;

// --- Cancel a bet (SPEC §5 `bet.cancel`) ---

/** `bet.cancel` carries no `requestId` in SPEC §5: the bet itself is the idempotency key. */
export const cancelBetRequestSchema = v.strictObject({
  playerId: playerIdSchema,
  betId: betIdSchema,
});
export type CancelBetRequest = v.InferOutput<typeof cancelBetRequestSchema>;

export const cancelBetResponseSchema = v.variant('outcome', [
  v.strictObject({
    outcome: v.literal('ACCEPTED'),
    bet: betViewSchema,
    balance: knownBalanceSchema,
  }),
  v.strictObject({
    outcome: v.literal('REJECTED'),
    code: cancelRejectionCodeSchema,
  }),
]);
export type CancelBetResponse = v.InferOutput<typeof cancelBetResponseSchema>;

// --- State of a player, for `state.sync` (SPEC §5) ---

export const playerStateRequestSchema = v.strictObject({
  playerId: playerIdSchema,
});
export type PlayerStateRequest = v.InferOutput<typeof playerStateRequestSchema>;

export const playerStateResponseSchema = v.strictObject({
  playerId: playerIdSchema,
  /**
   * The player's bets in the round that is not settled yet, whatever their status, so that a
   * reconnected client shows a bet it has already cashed out. Empty when there is none.
   */
  bets: v.array(betViewSchema),
  balance: knownBalanceSchema,
});
export type PlayerStateResponse = v.InferOutput<typeof playerStateResponseSchema>;
