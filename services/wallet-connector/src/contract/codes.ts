import type { ErrorCode } from '@shivala/protocol';
import * as v from 'valibot';

/**
 * Codes of the wallet API (SPEC §6, docs/WALLET-API.md §6).
 *
 * Two families, never mixed:
 * - a REFUSAL is a business answer of the wallet (HTTP 200, `outcome: 'REFUSED'`). It is final
 *   and, for a call that carries a `txId`, it is the answer replayed for that `txId`;
 * - a PROTOCOL ERROR means the request itself was not acceptable (HTTP 400, 401 or 409,
 *   `outcome: 'ERROR'`). THIS copy of the request did nothing and nothing is remembered for it;
 *   it does not prove that no other copy was applied (`REPLAYED_REQUEST`, D-067, EC-50).
 *
 * `INSUFFICIENT_FUNDS` and `PLAYER_BLOCKED` are the codes already defined by
 * `@shivala/protocol`; the others exist only between the connector and the wallet. A code is
 * never renamed nor reused with another meaning.
 */

/** Refusal codes shared with the player-facing codes of `@shivala/protocol`. */
export const SHARED_WALLET_REFUSAL_CODES = [
  'INSUFFICIENT_FUNDS',
  'PLAYER_BLOCKED',
] as const satisfies readonly ErrorCode[];

export const WALLET_REFUSAL_CODES = [
  ...SHARED_WALLET_REFUSAL_CODES,
  /** The wallet knows no player with this `playerId`. */
  'PLAYER_NOT_FOUND',
  /** The session token is unknown, malformed or revoked. */
  'SESSION_INVALID',
  /** The session token was valid and has expired. */
  'SESSION_EXPIRED',
  /** The wallet knows no successful debit for the bet (credit) or for `originalTxId` (rollback). */
  'DEBIT_NOT_FOUND',
  /**
   * The debit of the bet was rolled back. Answers a credit for that bet, and a debit that
   * reaches the wallet AFTER its own rollback (D-051): a rolled back debit is never applied.
   */
  'DEBIT_ROLLED_BACK',
  /** Rollback refused: a credit was already paid for the bet. */
  'DEBIT_ALREADY_CREDITED',
] as const;
export const walletRefusalCodeSchema = v.picklist(WALLET_REFUSAL_CODES);
export type WalletRefusalCode = v.InferOutput<typeof walletRefusalCodeSchema>;

export const SESSION_VALIDATE_REFUSAL_CODES = [
  'SESSION_INVALID',
  'SESSION_EXPIRED',
  'PLAYER_BLOCKED',
] as const satisfies readonly WalletRefusalCode[];

export const BALANCE_REFUSAL_CODES = ['PLAYER_NOT_FOUND'] as const satisfies readonly WalletRefusalCode[];

/**
 * SPEC §6: a debit is refused for insufficient balance or blocked player.
 * `DEBIT_ROLLED_BACK` (D-051) answers a debit whose `txId` was already rolled back: the game
 * gave up on that bet at betting close and cancelled it before the wallet received the debit.
 * It is what the game ASKS of the wallet; the real wallet has not confirmed it (P-3).
 */
export const DEBIT_REFUSAL_CODES = [
  'INSUFFICIENT_FUNDS',
  'PLAYER_BLOCKED',
  'PLAYER_NOT_FOUND',
  'DEBIT_ROLLED_BACK',
] as const satisfies readonly WalletRefusalCode[];

/**
 * SPEC §6: a credit is always accepted for a debited bet. These refusals can only answer a
 * credit whose bet has no standing debit; the connector treats them as an anomaly (alert).
 */
export const CREDIT_REFUSAL_CODES = [
  'DEBIT_NOT_FOUND',
  'DEBIT_ROLLED_BACK',
] as const satisfies readonly WalletRefusalCode[];

/**
 * Rollback of a debit the wallet never saw, or refused: the game asks for `OK` without any
 * movement (D-051). `DEBIT_NOT_FOUND` stays possible because the real wallet may answer so
 * (WALLET-API.md §10, P-3); the bets service handles both (D-050).
 */
export const ROLLBACK_REFUSAL_CODES = [
  'DEBIT_NOT_FOUND',
  'DEBIT_ALREADY_CREDITED',
] as const satisfies readonly WalletRefusalCode[];

export const WALLET_PROTOCOL_ERROR_CODES = [
  /** HTTP 400: body or query not matching the contract (unknown field, missing field, bad amount). */
  'INVALID_REQUEST',
  /** HTTP 401: missing or malformed signature headers, unknown key, signature mismatch. */
  'INVALID_SIGNATURE',
  /** HTTP 401: `X-Game-Timestamp` outside the accepted window. */
  'REQUEST_EXPIRED',
  /** HTTP 401: `X-Game-Nonce` already seen for this key inside the window. */
  'REPLAYED_REQUEST',
  /** HTTP 409: this `txId` was already received with a different content. */
  'TX_ID_CONFLICT',
] as const;
export const walletProtocolErrorCodeSchema = v.picklist(WALLET_PROTOCOL_ERROR_CODES);
export type WalletProtocolErrorCode = v.InferOutput<typeof walletProtocolErrorCodeSchema>;

/** HTTP status the wallet answers with for each protocol error. */
export const WALLET_PROTOCOL_ERROR_HTTP_STATUS = {
  INVALID_REQUEST: 400,
  INVALID_SIGNATURE: 401,
  REQUEST_EXPIRED: 401,
  REPLAYED_REQUEST: 401,
  TX_ID_CONFLICT: 409,
} as const satisfies Record<WalletProtocolErrorCode, number>;
