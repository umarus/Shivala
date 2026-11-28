import { describe, expect, it } from 'vitest';

import {
  BET_STATUSES,
  CASHOUT_KINDS,
  ROUND_STATES,
  WALLET_TX_TYPES,
  betStatusSchema,
  cashoutKindSchema,
  currencySchema,
  roundStateSchema,
  roundVoidReasonSchema,
  walletTxTypeSchema,
} from './enums.js';
import {
  BET_REJECTION_CODES,
  CANCEL_REJECTION_CODES,
  CASHOUT_REJECTION_CODES,
  ERROR_CODES,
  betRejectionCodeSchema,
  cancelRejectionCodeSchema,
  cashoutRejectionCodeSchema,
  errorCodeSchema,
} from './error-codes.js';
import { validate } from './validation.js';

describe('enumerations', () => {
  it('has the four round states of SPEC §3, in order', () => {
    expect(ROUND_STATES).toEqual(['BETTING', 'RUNNING', 'CRASHED', 'SETTLED']);
  });

  it('has the six bet statuses of SPEC §7', () => {
    expect([...BET_STATUSES].sort()).toEqual(['ACTIVE', 'CANCELLED', 'CASHED', 'LOST', 'PENDING', 'REFUNDED']);
  });

  it('has the three wallet movement types of SPEC §7', () => {
    expect(WALLET_TX_TYPES).toEqual(['DEBIT', 'CREDIT', 'ROLLBACK']);
  });

  it.each([
    ['roundState', roundStateSchema, 'RUNNING', 'PAUSED'],
    ['betStatus', betStatusSchema, 'CASHED', 'WON'],
    ['walletTxType', walletTxTypeSchema, 'ROLLBACK', 'REFUND'],
    ['cashoutKind', cashoutKindSchema, 'MAX_MULTIPLIER', 'FORCED'],
    ['roundVoidReason', roundVoidReasonSchema, 'ENGINE_FAILOVER', 'OPERATOR'],
    ['currency', currencySchema, 'XOF', 'EUR'],
    ['errorCode', errorCodeSchema, 'INSUFFICIENT_FUNDS', 'insufficient_funds'],
    ['betRejectionCode', betRejectionCodeSchema, 'BETTING_CLOSED', 'CASHOUT_TOO_LATE'],
    ['cancelRejectionCode', cancelRejectionCodeSchema, 'BET_NOT_ACTIVE', 'INSUFFICIENT_FUNDS'],
    ['cashoutRejectionCode', cashoutRejectionCodeSchema, 'CASHOUT_TOO_LATE', 'BETTING_CLOSED'],
  ])('%s accepts a member and refuses a stranger', (_name, schema, valid, invalid) => {
    expect(validate(schema, valid).ok).toBe(true);
    expect(validate(schema, invalid).ok).toBe(false);
  });

  it('covers every cashout decision of SPEC §8', () => {
    expect(CASHOUT_KINDS).toEqual(['MANUAL', 'AUTO', 'MAX_PAYOUT', 'MAX_MULTIPLIER']);
  });
});

describe('error codes (CONVENTIONS §7)', () => {
  it('are unique, stable SCREAMING_SNAKE_CASE identifiers', () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
    for (const code of ERROR_CODES) {
      expect(code).toMatch(/^[A-Z]+(_[A-Z]+)*$/);
    }
  });

  it('include the two codes named by CONVENTIONS §7', () => {
    expect(ERROR_CODES).toContain('INSUFFICIENT_FUNDS');
    expect(ERROR_CODES).toContain('BETTING_CLOSED');
  });

  it('keep every rejection subset inside the full list', () => {
    const all: readonly string[] = ERROR_CODES;
    for (const code of [...BET_REJECTION_CODES, ...CANCEL_REJECTION_CODES, ...CASHOUT_REJECTION_CODES]) {
      expect(all).toContain(code);
    }
  });
});
