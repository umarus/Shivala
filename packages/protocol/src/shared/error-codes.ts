import * as v from 'valibot';

/**
 * Stable error codes (CONVENTIONS §7). An expected error is a typed return value carrying one
 * of these codes. The player receives the code, never an internal message or a stack trace.
 *
 * Rules: a code is never renamed nor reused with another meaning; adding a code is a contract
 * change (CHANGELOG.md). Codes of the wallet API that have no equivalent here are defined by
 * the wallet contract (`@shivala/wallet-connector`).
 */
export const ERROR_CODES = [
  // --- Transport and session (gateway) ---
  /** The message is not valid JSON or does not match any schema. */
  'INVALID_MESSAGE',
  /** Missing, invalid or expired session token. */
  'UNAUTHENTICATED',
  /** Another connection of the same account took over; this one is evicted (GAME-RULES R-6). */
  'SESSION_REPLACED',
  /** Per-player request rate limit exceeded (SPEC §8). */
  'RATE_LIMITED',
  /** A required internal service did not answer in time. Retry with the same `requestId`. */
  'SERVICE_UNAVAILABLE',
  /** Unexpected failure. Details stay in the server logs. */
  'INTERNAL_ERROR',

  // --- Placing a bet ---
  /** The round is not (or no longer) in `BETTING`, or the engine did not register the bet in time. */
  'BETTING_CLOSED',
  /** `roundId` is not the round currently open. */
  'ROUND_NOT_FOUND',
  /** The player already has a bet on this slot for this round. */
  'SLOT_TAKEN',
  /** Amount below the minimum bet. */
  'AMOUNT_BELOW_MIN',
  /** Amount above the maximum bet. */
  'AMOUNT_ABOVE_MAX',
  /** Auto-cashout target below 1.01x or above the maximum multiplier. */
  'AUTO_CASHOUT_OUT_OF_RANGE',
  /** Accepting the bet would exceed the exposure cap of the round (SPEC §8). */
  'ROUND_EXPOSURE_EXCEEDED',
  /** The wallet refused the debit: insufficient balance (SPEC §6). */
  'INSUFFICIENT_FUNDS',
  /** The wallet refused the debit: player blocked (SPEC §6). */
  'PLAYER_BLOCKED',
  /** The wallet gave no usable answer before betting closed; any debit is rolled back (SPEC §6). */
  'WALLET_UNAVAILABLE',
  /** The same `requestId` was already used with different content. */
  'REQUEST_ID_CONFLICT',

  // --- Cancelling and cashing out ---
  /** Unknown bet, or bet of another player (the two cases are not distinguished on purpose). */
  'BET_NOT_FOUND',
  /**
   * The bet is not `ACTIVE` (already cashed, lost, refunded, or cancelled). One exception for
   * `bet.cancel`: replaying the cancellation of a bet the player cancelled successfully answers
   * `ACCEPTED` again, not this code (D-062).
   */
  'BET_NOT_ACTIVE',
  /** The round of the bet is not in `RUNNING`. */
  'ROUND_NOT_RUNNING',
  /** The cashout request was received at or after the crash instant (SPEC §8). */
  'CASHOUT_TOO_LATE',

  // --- Multi-operator platform (D-107; live since J6-A3, D-119) ---
  /** The operator of the player is suspended: no new bet; bets already accepted go to the end of their round. */
  'GAME_SUSPENDED',
  /** The player is blocked from this game by the operator's staff (not by the wallet: that is `PLAYER_BLOCKED`). */
  'PLAYER_EXCLUDED',
] as const;

export const errorCodeSchema = v.picklist(ERROR_CODES);
export type ErrorCode = v.InferOutput<typeof errorCodeSchema>;

/** Codes that may refuse a `bet.place`. */
export const BET_REJECTION_CODES = [
  'BETTING_CLOSED',
  'ROUND_NOT_FOUND',
  'SLOT_TAKEN',
  'AMOUNT_BELOW_MIN',
  'AMOUNT_ABOVE_MAX',
  'AUTO_CASHOUT_OUT_OF_RANGE',
  'ROUND_EXPOSURE_EXCEEDED',
  'INSUFFICIENT_FUNDS',
  'PLAYER_BLOCKED',
  'WALLET_UNAVAILABLE',
  'REQUEST_ID_CONFLICT',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const satisfies readonly ErrorCode[];
export const betRejectionCodeSchema = v.picklist(BET_REJECTION_CODES);
export type BetRejectionCode = v.InferOutput<typeof betRejectionCodeSchema>;

/** Codes that may refuse a `bet.cancel`. */
export const CANCEL_REJECTION_CODES = [
  'BETTING_CLOSED',
  'BET_NOT_FOUND',
  'BET_NOT_ACTIVE',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const satisfies readonly ErrorCode[];
export const cancelRejectionCodeSchema = v.picklist(CANCEL_REJECTION_CODES);
export type CancelRejectionCode = v.InferOutput<typeof cancelRejectionCodeSchema>;

/** Codes that may refuse a `bet.cashout`. Decided by the engine only (D-013). */
export const CASHOUT_REJECTION_CODES = [
  'BET_NOT_FOUND',
  'BET_NOT_ACTIVE',
  'ROUND_NOT_RUNNING',
  'CASHOUT_TOO_LATE',
] as const satisfies readonly ErrorCode[];
export const cashoutRejectionCodeSchema = v.picklist(CASHOUT_REJECTION_CODES);
export type CashoutRejectionCode = v.InferOutput<typeof cashoutRejectionCodeSchema>;

/**
 * The two codes of the multi-operator platform (D-107). LIVE since J6-A3 (D-119): they are in
 * `ERROR_CODES` (every player of protocol version 8 may read them, the game client has their
 * labels) but NOT in `BET_REJECTION_CODES`, which is the list of version 7 (`bet.rejected` of
 * PROTOCOL.md §5.10): a version 8 `bet.rejected` and a multi-operator refusal accept
 * `BET_REJECTION_CODES` plus these two (`betRejectionCodeV8Schema`,
 * `multiOperatorBetRejectionCodeSchema`). Never renamed nor reused, like every code.
 */
export const MULTI_OPERATOR_ERROR_CODES = ['GAME_SUSPENDED', 'PLAYER_EXCLUDED'] as const satisfies readonly ErrorCode[];
export const multiOperatorErrorCodeSchema = v.picklist(MULTI_OPERATOR_ERROR_CODES);
export type MultiOperatorErrorCode = v.InferOutput<typeof multiOperatorErrorCodeSchema>;

/**
 * Codes still RESERVED for the multi-operator platform (D-118): NONE since J6-A3 (D-119). The
 * list stays, EMPTY, so that `ERROR_CODES_V8` (`[...ERROR_CODES, ...this]`) lists each code once;
 * it goes at J6-A2 with protocol version 7.
 * @deprecated use `MULTI_OPERATOR_ERROR_CODES`.
 */
export const RESERVED_MULTI_OPERATOR_ERROR_CODES = [] as const satisfies readonly ErrorCode[];
/**
 * The two codes of the platform (`multiOperatorErrorCodeSchema`), under the name the version 8
 * protocol, the launcher and the multi-operator bets API import (they read: "the codes of the
 * platform added to those of version 7"). Goes at J6-A2.
 * @deprecated use `multiOperatorErrorCodeSchema`.
 */
export const reservedMultiOperatorErrorCodeSchema = multiOperatorErrorCodeSchema;
/** @deprecated use `MultiOperatorErrorCode`. */
export type ReservedMultiOperatorErrorCode = MultiOperatorErrorCode;
