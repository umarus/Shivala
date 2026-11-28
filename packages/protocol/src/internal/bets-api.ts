import * as v from 'valibot';

import { betStatusSchema } from '../shared/enums.js';
import { betRejectionCodeSchema, cancelRejectionCodeSchema } from '../shared/error-codes.js';
import { roundDrawParametersSchema } from '../shared/game-config.js';
import {
  amountXofSchema,
  autoCashoutCentsSchema,
  balanceXofSchema,
  betIdSchema,
  multiplierCentsSchema,
  playerIdSchema,
  requestIdSchema,
  roundIdSchema,
  seedHashSchema,
  seedSchema,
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
 * - `recentRounds` is the only route that carries a crash point and a seed: those of rounds
 *   whose outcome is already public, never those of a round in `BETTING` or `RUNNING`.
 * - All bodies are JSON; `playerId` travels in the body (its format is not ours, see
 *   `playerIdSchema`), never in the URL.
 */
export const BETS_INTERNAL_API = {
  placeBet: { method: 'POST', path: '/internal/v1/bets/place' },
  cancelBet: { method: 'POST', path: '/internal/v1/bets/cancel' },
  playerState: { method: 'POST', path: '/internal/v1/players/state' },
  recentRounds: { method: 'POST', path: '/internal/v1/rounds/recent' },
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

// --- Latest finished rounds, for `history.rounds` and the verification page (D-047) ---

/** Most rounds one `recentRounds` call may return; also the size of `history.rounds`. */
export const RECENT_ROUNDS_MAX = 50;

export const recentRoundsRequestSchema = v.strictObject({
  limit: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(RECENT_ROUNDS_MAX)),
});
export type RecentRoundsRequest = v.InferOutput<typeof recentRoundsRequestSchema>;

/**
 * A finished round as archived in `rounds`, with everything needed to verify it apart from
 * the public salt: the published fingerprint, the draw parameters of THIS round (D-039), the
 * revealed seed and the crash point.
 */
export const archivedRoundViewSchema = v.strictObject({
  roundId: roundIdSchema,
  seedHash: seedHashSchema,
  ...roundDrawParametersSchema.entries,
  /** Crash point in hundredths; for a voided round, the one it would have had. */
  crashPointCents: multiplierCentsSchema,
  seed: seedSchema,
  /** `true` when the round was voided (D-037): bets were refunded, there was no crash. */
  voided: v.boolean(),
});
export type ArchivedRoundView = v.InferOutput<typeof archivedRoundViewSchema>;

/**
 * Most recent first. Only rounds whose crash or voiding is recorded in the database: the
 * bets service learns a crash point from `engine.round_crashed` / `engine.round_voided` and
 * has none to give before (SPEC §3). May be empty.
 */
export const recentRoundsResponseSchema = v.strictObject({
  rounds: v.pipe(v.array(archivedRoundViewSchema), v.maxLength(RECENT_ROUNDS_MAX)),
});
export type RecentRoundsResponse = v.InferOutput<typeof recentRoundsResponseSchema>;
