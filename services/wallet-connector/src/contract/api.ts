import type { PlayerId } from '@shivala/protocol';

import {
  BALANCE_REFUSAL_CODES,
  CREDIT_REFUSAL_CODES,
  DEBIT_REFUSAL_CODES,
  ROLLBACK_REFUSAL_CODES,
  SESSION_VALIDATE_REFUSAL_CODES,
} from './codes.js';
import {
  balanceRequestSchema,
  balanceResponseSchema,
  creditRequestSchema,
  creditResponseSchema,
  debitRequestSchema,
  debitResponseSchema,
  rollbackRequestSchema,
  rollbackResponseSchema,
  sessionValidateRequestSchema,
  sessionValidateResponseSchema,
} from './schemas.js';
import {
  balanceRequestSchemaV11,
  balanceResponseSchemaV11,
  creditRequestSchemaV11,
  creditResponseSchemaV11,
  debitRequestSchemaV11,
  debitResponseSchemaV11,
  rollbackRequestSchemaV11,
  rollbackResponseSchemaV11,
  sessionValidateRequestSchemaV11,
  sessionValidateResponseSchemaV11,
} from './schemas-v1-1.js';

/** Version of this contract. Any change of field, code or rule bumps it (CHANGELOG.md). */
export const WALLET_CONTRACT_VERSION = '1.0.0-draft.2';

/** Content type of every request and response body. */
export const WALLET_CONTENT_TYPE = 'application/json; charset=utf-8';

/**
 * Starting values of the per-call timeouts, in milliseconds. Every value is configurable and
 * is to be confirmed with the latency the real wallet commits to (WALLET-API.md §8, §10 P-8).
 * The debit timeout is short on purpose: betting is open for 6 s only (SPEC §3).
 */
export const WALLET_CALL_TIMEOUTS_MS = {
  sessionValidate: 2_000,
  balance: 1_000,
  debit: 1_500,
  credit: 3_000,
  rollback: 3_000,
} as const;

/**
 * The five calls of SPEC §6. Paths are relative to the base URL of the wallet, which is
 * configuration. `idempotentByTxId` marks the money calls: the wallet answers a `txId` it has
 * already answered with its first response.
 */
export const WALLET_CALLS = {
  sessionValidate: {
    method: 'POST',
    path: '/session/validate',
    idempotentByTxId: false,
    timeoutMs: WALLET_CALL_TIMEOUTS_MS.sessionValidate,
    requestSchema: sessionValidateRequestSchema,
    responseSchema: sessionValidateResponseSchema,
    refusalCodes: SESSION_VALIDATE_REFUSAL_CODES,
  },
  balance: {
    method: 'GET',
    path: '/balance',
    idempotentByTxId: false,
    timeoutMs: WALLET_CALL_TIMEOUTS_MS.balance,
    requestSchema: balanceRequestSchema,
    responseSchema: balanceResponseSchema,
    refusalCodes: BALANCE_REFUSAL_CODES,
  },
  debit: {
    method: 'POST',
    path: '/debit',
    idempotentByTxId: true,
    timeoutMs: WALLET_CALL_TIMEOUTS_MS.debit,
    requestSchema: debitRequestSchema,
    responseSchema: debitResponseSchema,
    refusalCodes: DEBIT_REFUSAL_CODES,
  },
  credit: {
    method: 'POST',
    path: '/credit',
    idempotentByTxId: true,
    timeoutMs: WALLET_CALL_TIMEOUTS_MS.credit,
    requestSchema: creditRequestSchema,
    responseSchema: creditResponseSchema,
    refusalCodes: CREDIT_REFUSAL_CODES,
  },
  rollback: {
    method: 'POST',
    path: '/rollback',
    idempotentByTxId: true,
    timeoutMs: WALLET_CALL_TIMEOUTS_MS.rollback,
    requestSchema: rollbackRequestSchema,
    responseSchema: rollbackResponseSchema,
    refusalCodes: ROLLBACK_REFUSAL_CODES,
  },
} as const;
export type WalletCallName = keyof typeof WALLET_CALLS;
export const WALLET_CALL_NAMES = Object.keys(WALLET_CALLS) as readonly WalletCallName[];

/**
 * Path and query of `GET /balance`. The `playerId` format is not ours (journal Q-3): it is
 * percent-encoded. The signature covers this exact string (see `signature.ts`).
 */
export function buildBalancePath(playerId: PlayerId): string {
  return `${WALLET_CALLS.balance.path}?playerId=${encodeURIComponent(playerId)}`;
}

// ---------------------------------------------------------------------------
// Contract 1.1 (multi-operator, DRAFT): same calls, amounts in minor units with `currency`
// ---------------------------------------------------------------------------

/**
 * Version of the multi-operator contract (J6-M2 built it, J6-M5 wrote it in WALLET-API.md §12).
 * A proposal to each operator, like 1.0 to Bet360: 1.0 stays the version handed over.
 */
export const WALLET_CONTRACT_VERSION_V1_1 = '1.1.0';

/** The five calls of contract 1.1: the paths, methods, timeouts and codes of 1.0; the schemas of `schemas-v1-1.ts`. */
export const WALLET_CALLS_V1_1 = {
  sessionValidate: { ...WALLET_CALLS.sessionValidate, requestSchema: sessionValidateRequestSchemaV11, responseSchema: sessionValidateResponseSchemaV11 },
  balance: { ...WALLET_CALLS.balance, requestSchema: balanceRequestSchemaV11, responseSchema: balanceResponseSchemaV11 },
  debit: { ...WALLET_CALLS.debit, requestSchema: debitRequestSchemaV11, responseSchema: debitResponseSchemaV11 },
  credit: { ...WALLET_CALLS.credit, requestSchema: creditRequestSchemaV11, responseSchema: creditResponseSchemaV11 },
  rollback: { ...WALLET_CALLS.rollback, requestSchema: rollbackRequestSchemaV11, responseSchema: rollbackResponseSchemaV11 },
} as const satisfies Record<WalletCallName, unknown>;
