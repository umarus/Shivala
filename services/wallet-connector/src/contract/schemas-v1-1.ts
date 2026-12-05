import {
  betIdSchema,
  CURRENCIES,
  deriveTxId,
  displayNameSchema,
  minorUnitsSchema,
  nonNegativeMinorUnitsSchema,
  operatorCurrencySchema,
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
} from './codes.js';
import { sessionLimitsSchema, sessionValidateRequestSchema } from './schemas.js';

/**
 * The five calls of the wallet API for the MULTI-OPERATOR platform: contract `1.1.0`, DRAFT
 * (J6-M2 builds it, J6-M5 writes it in docs/WALLET-API.md; D-111, D-114). Additive to 1.0:
 *
 * - every amount is an integer of MINOR units of `currency` (the franc for XOF, the cent for EUR
 *   and USD): 12.34 EUR is `1234`. Never a decimal;
 * - `currency` is MANDATORY in `debit`, `credit` and `rollback`, and is the currency of the
 *   operator: a wallet refuses a movement in another currency than the account's (a guard
 *   against a movement routed to the wrong operator);
 * - an `OK` answer to a money call ECHOES `currency`, like `txId`: an answer in another
 *   currency is unreadable, never a success (`readWalletResponse`);
 * - `session/validate` and `balance` answer the currency of the account, any of `CURRENCIES`;
 *   the connector refuses a session whose currency is not the operator's.
 *
 * - `session/validate` MAY answer `displayName` (D-124), the nickname the operator gives its
 *   player (1 to 32 characters, no control character, no space at either end): the ONLY optional
 *   field of the contract. Absent, the platform shows « Joueur »; malformed, it is ignored as an
 *   unknown field is (named by `listIgnoredResponseFields`), never a reason to refuse the session.
 *
 * Same rules as 1.0 otherwise: strict requests, responses that ignore an unknown field (D-049),
 * no other optional field, `txId` derived from the bet (D-034).
 */

const refused = <const TCodes extends readonly [string, ...string[]]>(codes: TCodes) =>
  v.object({ outcome: v.literal('REFUSED'), code: v.picklist(codes) });

/** Currencies of contract 1.1: those of the platform (D-114). */
export const WALLET_V1_1_CURRENCIES = CURRENCIES;

export const sessionValidateRequestSchemaV11 = sessionValidateRequestSchema;
export type SessionValidateRequestV11 = v.InferOutput<typeof sessionValidateRequestSchemaV11>;

/**
 * `displayName` of `session/validate` 1.1 (D-124): optional; a malformed one is dropped from the
 * answer (the key disappears, so `listIgnoredResponseFields` names it), the session stays valid.
 */
const sessionValidateOkV11 = v.pipe(
  v.object({
    outcome: v.literal('OK'),
    playerId: playerIdSchema,
    currency: operatorCurrencySchema,
    limits: sessionLimitsSchema,
    displayName: v.optional(v.fallback(v.optional(displayNameSchema), undefined)),
  }),
  v.transform(({ displayName, ...answer }) => (displayName === undefined ? answer : { ...answer, displayName })),
);

export const sessionValidateResponseSchemaV11 = v.variant('outcome', [sessionValidateOkV11, refused(SESSION_VALIDATE_REFUSAL_CODES)]);
export type SessionValidateResponseV11 = v.InferOutput<typeof sessionValidateResponseSchemaV11>;

export const balanceRequestSchemaV11 = v.strictObject({ playerId: playerIdSchema });
export type BalanceRequestV11 = v.InferOutput<typeof balanceRequestSchemaV11>;

export const balanceResponseSchemaV11 = v.variant('outcome', [
  v.object({ outcome: v.literal('OK'), balance: nonNegativeMinorUnitsSchema, currency: operatorCurrencySchema }),
  refused(BALANCE_REFUSAL_CODES),
]);
export type BalanceResponseV11 = v.InferOutput<typeof balanceResponseSchemaV11>;

const movementFieldsV11 = {
  txId: txIdSchema,
  playerId: playerIdSchema,
  roundId: roundIdSchema,
  betId: betIdSchema,
  amount: minorUnitsSchema,
  currency: operatorCurrencySchema,
} as const;

const movementAppliedV11 = v.object({
  outcome: v.literal('OK'),
  txId: txIdSchema,
  balance: nonNegativeMinorUnitsSchema,
  currency: operatorCurrencySchema,
});

export const debitRequestSchemaV11 = v.pipe(
  v.strictObject(movementFieldsV11),
  v.check((request) => request.txId === deriveTxId(request.betId, 'DEBIT'), 'txId: expected <betId>:debit'),
);
export type DebitRequestV11 = v.InferOutput<typeof debitRequestSchemaV11>;
export const debitResponseSchemaV11 = v.variant('outcome', [movementAppliedV11, refused(DEBIT_REFUSAL_CODES)]);
export type DebitResponseV11 = v.InferOutput<typeof debitResponseSchemaV11>;

export const creditRequestSchemaV11 = v.pipe(
  v.strictObject(movementFieldsV11),
  v.check((request) => request.txId === deriveTxId(request.betId, 'CREDIT'), 'txId: expected <betId>:credit'),
);
export type CreditRequestV11 = v.InferOutput<typeof creditRequestSchemaV11>;
export const creditResponseSchemaV11 = v.variant('outcome', [movementAppliedV11, refused(CREDIT_REFUSAL_CODES)]);
export type CreditResponseV11 = v.InferOutput<typeof creditResponseSchemaV11>;

const sameBet = (txId: string, originalTxId: string): boolean => {
  const rollback = parseTxId(txId);
  const debit = parseTxId(originalTxId);
  return rollback?.type === 'ROLLBACK' && debit?.type === 'DEBIT' && rollback.betId === debit.betId;
};

/** 1.0's rollback, with the currency of the cancelled debit. */
export const rollbackRequestSchemaV11 = v.pipe(
  v.strictObject({ txId: txIdSchema, originalTxId: txIdSchema, playerId: playerIdSchema, currency: operatorCurrencySchema }),
  v.check((request) => sameBet(request.txId, request.originalTxId), 'txId: expected <betId>:rollback, originalTxId: expected <betId>:debit, same bet'),
);
export type RollbackRequestV11 = v.InferOutput<typeof rollbackRequestSchemaV11>;
export const rollbackResponseSchemaV11 = v.variant('outcome', [
  v.object({
    outcome: v.literal('OK'),
    txId: txIdSchema,
    originalTxId: txIdSchema,
    balance: nonNegativeMinorUnitsSchema,
    currency: operatorCurrencySchema,
  }),
  refused(ROLLBACK_REFUSAL_CODES),
]);
export type RollbackResponseV11 = v.InferOutput<typeof rollbackResponseSchemaV11>;
