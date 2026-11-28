import {
  amountXofSchema,
  balanceXofSchema,
  betIdSchema,
  currencySchema,
  deriveTxId,
  parseTxId,
  playerIdSchema,
  roundIdSchema,
  txIdSchema,
} from '@shivala/protocol';
import * as v from 'valibot';

import {
  BALANCE_REFUSAL_CODES,
  CREDIT_REFUSAL_CODES,
  DEBIT_REFUSAL_CODES,
  ROLLBACK_REFUSAL_CODES,
  SESSION_VALIDATE_REFUSAL_CODES,
  walletProtocolErrorCodeSchema,
} from './codes.js';

/**
 * Requests and responses of the five wallet calls of SPEC §6.
 *
 * - Objects are strict (an unknown field is refused) and have no optional field.
 * - Amounts are integers of XOF (`amountXofSchema`, `balanceXofSchema`).
 * - A final answer is HTTP 200 with `outcome: 'OK'` or `outcome: 'REFUSED'`.
 * - For the wallet a `txId` is an opaque idempotency key. On the game side it is always built
 *   by `deriveTxId` (D-034); the request schemas refuse a `txId` that is not the one derived
 *   from the bet, so that a mistaken identifier never reaches the wallet.
 */

const refused = <const TCodes extends readonly [string, ...string[]]>(codes: TCodes) =>
  v.strictObject({ outcome: v.literal('REFUSED'), code: v.picklist(codes) });

// --- POST /session/validate -------------------------------------------------

/**
 * Session token issued by Bet360. Its format and lifetime are unknown (journal Q-13,
 * WALLET-API.md §10 P-4): the schema only bounds its size. Never logged, never put in a URL.
 */
export const SESSION_TOKEN_MAX_LENGTH = 4096;
export const sessionTokenSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(SESSION_TOKEN_MAX_LENGTH));
export type SessionToken = v.InferOutput<typeof sessionTokenSchema>;

/**
 * "Limits" of SPEC §6. Their content is not specified (GAME-RULES R-9, WALLET-API.md §10 P-1):
 * a JSON object carried as is. No game rule reads any of its fields until R-9 is answered.
 */
export const sessionLimitsSchema = v.custom<Readonly<Record<string, unknown>>>(
  (limits) => typeof limits === 'object' && limits !== null && !Array.isArray(limits),
  'limits: expected a JSON object',
);
export type SessionLimits = v.InferOutput<typeof sessionLimitsSchema>;

export const sessionValidateRequestSchema = v.strictObject({
  token: sessionTokenSchema,
});
export type SessionValidateRequest = v.InferOutput<typeof sessionValidateRequestSchema>;

export const sessionValidateResponseSchema = v.variant('outcome', [
  v.strictObject({
    outcome: v.literal('OK'),
    playerId: playerIdSchema,
    currency: currencySchema,
    limits: sessionLimitsSchema,
  }),
  refused(SESSION_VALIDATE_REFUSAL_CODES),
]);
export type SessionValidateResponse = v.InferOutput<typeof sessionValidateResponseSchema>;

// --- GET /balance?playerId=… ------------------------------------------------

/** Travels as the `playerId` query parameter, percent-encoded (see `buildBalancePath`). */
export const balanceRequestSchema = v.strictObject({
  playerId: playerIdSchema,
});
export type BalanceRequest = v.InferOutput<typeof balanceRequestSchema>;

export const balanceResponseSchema = v.variant('outcome', [
  v.strictObject({
    outcome: v.literal('OK'),
    balance: balanceXofSchema,
  }),
  refused(BALANCE_REFUSAL_CODES),
]);
export type BalanceResponse = v.InferOutput<typeof balanceResponseSchema>;

// --- POST /debit and POST /credit -------------------------------------------

const movementFields = {
  txId: txIdSchema,
  playerId: playerIdSchema,
  roundId: roundIdSchema,
  betId: betIdSchema,
  amount: amountXofSchema,
} as const;

/** Answer to an applied movement. `balance` is the player's balance right after it. */
const movementApplied = v.strictObject({
  outcome: v.literal('OK'),
  txId: txIdSchema,
  balance: balanceXofSchema,
});

export const debitRequestSchema = v.pipe(
  v.strictObject(movementFields),
  v.check((request) => request.txId === deriveTxId(request.betId, 'DEBIT'), 'txId: expected <betId>:debit'),
);
export type DebitRequest = v.InferOutput<typeof debitRequestSchema>;

export const debitResponseSchema = v.variant('outcome', [movementApplied, refused(DEBIT_REFUSAL_CODES)]);
export type DebitResponse = v.InferOutput<typeof debitResponseSchema>;

export const creditRequestSchema = v.pipe(
  v.strictObject(movementFields),
  v.check((request) => request.txId === deriveTxId(request.betId, 'CREDIT'), 'txId: expected <betId>:credit'),
);
export type CreditRequest = v.InferOutput<typeof creditRequestSchema>;

export const creditResponseSchema = v.variant('outcome', [movementApplied, refused(CREDIT_REFUSAL_CODES)]);
export type CreditResponse = v.InferOutput<typeof creditResponseSchema>;

// --- POST /rollback ---------------------------------------------------------

const sameBet = (txId: string, originalTxId: string): boolean => {
  const rollback = parseTxId(txId);
  const debit = parseTxId(originalTxId);
  return rollback?.type === 'ROLLBACK' && debit?.type === 'DEBIT' && rollback.betId === debit.betId;
};

/**
 * `originalTxId` designates the debit to cancel (SPEC §6: "txId of the original debit").
 * `txId` is the rollback's own identifier (`<betId>:rollback`, D-034): the idempotency key of
 * this call and the key of its `wallet_tx` line, for the daily reconciliation.
 */
export const rollbackRequestSchema = v.pipe(
  v.strictObject({
    txId: txIdSchema,
    originalTxId: txIdSchema,
  }),
  v.check(
    (request) => sameBet(request.txId, request.originalTxId),
    'txId: expected <betId>:rollback, originalTxId: expected <betId>:debit, same bet',
  ),
);
export type RollbackRequest = v.InferOutput<typeof rollbackRequestSchema>;

export const rollbackResponseSchema = v.variant('outcome', [
  v.strictObject({
    outcome: v.literal('OK'),
    txId: txIdSchema,
    originalTxId: txIdSchema,
    balance: balanceXofSchema,
  }),
  refused(ROLLBACK_REFUSAL_CODES),
]);
export type RollbackResponse = v.InferOutput<typeof rollbackResponseSchema>;

// --- Protocol error (HTTP 400, 401, 409), common to the five calls ----------

export const walletProtocolErrorSchema = v.strictObject({
  outcome: v.literal('ERROR'),
  code: walletProtocolErrorCodeSchema,
});
export type WalletProtocolError = v.InferOutput<typeof walletProtocolErrorSchema>;
