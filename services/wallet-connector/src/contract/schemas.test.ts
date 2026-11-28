import { ERROR_CODES, deriveTxId, validate } from '@shivala/protocol';
import type * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { WALLET_CALLS, WALLET_CALL_NAMES, WALLET_CALL_TIMEOUTS_MS, buildBalancePath } from './api.js';
import {
  CREDIT_REFUSAL_CODES,
  DEBIT_REFUSAL_CODES,
  ROLLBACK_REFUSAL_CODES,
  SHARED_WALLET_REFUSAL_CODES,
  WALLET_PROTOCOL_ERROR_CODES,
  WALLET_PROTOCOL_ERROR_HTTP_STATUS,
  WALLET_REFUSAL_CODES,
} from './codes.js';
import { WALLET_API_EXAMPLES, WALLET_PROTOCOL_ERROR_EXAMPLE } from './examples.js';
import {
  IGNORED_FIELDS_MAX_COUNT,
  IGNORED_FIELD_NAME_MAX_LENGTH,
  SESSION_TOKEN_MAX_LENGTH,
  creditRequestSchema,
  debitRequestSchema,
  listIgnoredResponseFields,
  rollbackRequestSchema,
  sessionValidateRequestSchema,
  sessionValidateResponseSchema,
  walletProtocolErrorSchema,
} from './schemas.js';

type Json = Record<string, unknown>;

const without = (value: Json, key: string): Json => {
  const copy = { ...value };
  delete copy[key];
  return copy;
};

/** Valid example accepted; unknown field, missing field and non-object refused. */
const expectStrictContract = (schema: v.GenericSchema, example: Json): void => {
  expect(validate(schema, example)).toEqual({ ok: true, value: example });
  expect(validate(schema, { ...example, unexpected: true }).ok, 'unknown field').toBe(false);
  for (const key of Object.keys(example)) {
    expect(validate(schema, without(example, key)).ok, `missing "${key}"`).toBe(false);
  }
  expect(validate(schema, JSON.stringify(example)).ok, 'JSON text instead of object').toBe(false);
  expect(validate(schema, null).ok).toBe(false);
};

/**
 * D-049: a response of the wallet ignores an unknown field (dropped from the typed value) and
 * still requires every known field.
 */
const expectTolerantResponse = (schema: v.GenericSchema, example: Json): void => {
  expect(validate(schema, example)).toEqual({ ok: true, value: example });
  const withExtra = validate(schema, { ...example, unexpected: true, pending: 'yes' });
  expect(withExtra, 'unknown fields are ignored and dropped').toEqual({ ok: true, value: example });
  for (const key of Object.keys(example)) {
    expect(validate(schema, without(example, key)).ok, `missing "${key}"`).toBe(false);
    expect(validate(schema, { ...without(example, key), unexpected: true }).ok, `missing "${key}", with an extra field`).toBe(false);
  }
  expect(validate(schema, JSON.stringify(example)).ok, 'JSON text instead of object').toBe(false);
  expect(validate(schema, null).ok).toBe(false);
};

const INVALID_AMOUNTS = [0, -1, 0.5, 500.5, '500', null, Number.MAX_SAFE_INTEGER + 1, Number.NaN, Infinity];

const BET_ID = WALLET_API_EXAMPLES.debit.request.betId;
const OTHER_BET_ID = 'another-bet';

describe.each(WALLET_CALL_NAMES)('wallet call %s (SPEC §6)', (name) => {
  const call = WALLET_CALLS[name];
  const examples = WALLET_API_EXAMPLES[name];

  it('accepts its request example and refuses an unknown or missing field', () => {
    expectStrictContract(call.requestSchema, examples.request);
  });

  it('accepts its OK response example, ignores an unknown field and refuses a missing field (D-049)', () => {
    expectTolerantResponse(call.responseSchema, examples.ok);
  });

  it('accepts its REFUSED response example, ignores an unknown field and refuses a missing field (D-049)', () => {
    expectTolerantResponse(call.responseSchema, examples.refused);
  });

  it('does not let an unknown field change the issue: only `outcome` carries it (D-049)', () => {
    const parsed = validate(call.responseSchema, { ...examples.refused, status: 'OK', success: true });
    expect(parsed).toEqual({ ok: true, value: examples.refused });
  });

  it('accepts each of its refusal codes and no other code', () => {
    for (const code of call.refusalCodes) {
      expect(validate(call.responseSchema, { outcome: 'REFUSED', code }).ok, code).toBe(true);
    }
    const foreignCodes = [...WALLET_REFUSAL_CODES, ...WALLET_PROTOCOL_ERROR_CODES, 'WALLET_UNAVAILABLE', ''].filter(
      (code) => !(call.refusalCodes as readonly string[]).includes(code),
    );
    for (const code of foreignCodes) {
      expect(validate(call.responseSchema, { outcome: 'REFUSED', code }).ok, code).toBe(false);
    }
  });

  it('refuses a response with an unknown outcome', () => {
    expect(validate(call.responseSchema, { ...examples.ok, outcome: 'PENDING' }).ok).toBe(false);
    expect(validate(call.responseSchema, WALLET_PROTOCOL_ERROR_EXAMPLE).ok).toBe(false);
  });

  it('has a positive timeout', () => {
    expect(call.timeoutMs).toBe(WALLET_CALL_TIMEOUTS_MS[name]);
    expect(Number.isSafeInteger(call.timeoutMs) && call.timeoutMs > 0).toBe(true);
  });
});

describe('wallet API catalog (SPEC §6)', () => {
  it('lists the five calls of SPEC §6 with their method and path', () => {
    expect(
      Object.fromEntries(WALLET_CALL_NAMES.map((name) => [name, `${WALLET_CALLS[name].method} ${WALLET_CALLS[name].path}`])),
    ).toEqual({
      sessionValidate: 'POST /session/validate',
      balance: 'GET /balance',
      debit: 'POST /debit',
      credit: 'POST /credit',
      rollback: 'POST /rollback',
    });
  });

  it('marks exactly the three money calls as idempotent by txId (SPEC §1, §6)', () => {
    expect(WALLET_CALL_NAMES.filter((name) => WALLET_CALLS[name].idempotentByTxId)).toEqual(['debit', 'credit', 'rollback']);
  });

  it('percent-encodes the playerId of GET /balance', () => {
    expect(buildBalancePath('player-1001')).toBe('/balance?playerId=player-1001');
    expect(buildBalancePath('a&b=c/d?e#f+g')).toBe('/balance?playerId=a%26b%3Dc%2Fd%3Fe%23f%2Bg');
  });
});

describe('money amounts are integers of XOF (SPEC §1)', () => {
  it.each(['debit', 'credit'] as const)('refuses a non-integer, zero, negative or unsafe amount in %s', (name) => {
    for (const amount of INVALID_AMOUNTS) {
      expect(validate(WALLET_CALLS[name].requestSchema, { ...WALLET_API_EXAMPLES[name].request, amount }).ok, String(amount)).toBe(false);
    }
  });

  it.each(['balance', 'debit', 'credit', 'rollback'] as const)('refuses a non-integer or negative balance in the %s response', (name) => {
    for (const balance of [-1, 0.5, '12500', null]) {
      expect(validate(WALLET_CALLS[name].responseSchema, { ...WALLET_API_EXAMPLES[name].ok, balance }).ok, String(balance)).toBe(false);
    }
    expect(validate(WALLET_CALLS[name].responseSchema, { ...WALLET_API_EXAMPLES[name].ok, balance: 0 }).ok).toBe(true);
  });
});

describe('txId of each movement (D-034)', () => {
  it('refuses a debit whose txId is not <betId>:debit of its own bet', () => {
    const request = WALLET_API_EXAMPLES.debit.request;
    for (const txId of [deriveTxId(BET_ID, 'CREDIT'), deriveTxId(BET_ID, 'ROLLBACK'), deriveTxId(OTHER_BET_ID, 'DEBIT'), BET_ID, '']) {
      expect(validate(debitRequestSchema, { ...request, txId }).ok, txId).toBe(false);
    }
  });

  it('refuses a credit whose txId is not <betId>:credit of its own bet', () => {
    const request = WALLET_API_EXAMPLES.credit.request;
    for (const txId of [deriveTxId(BET_ID, 'DEBIT'), deriveTxId(BET_ID, 'ROLLBACK'), deriveTxId(OTHER_BET_ID, 'CREDIT'), BET_ID]) {
      expect(validate(creditRequestSchema, { ...request, txId }).ok, txId).toBe(false);
    }
  });

  it('accepts a rollback only when txId is <betId>:rollback and originalTxId is <betId>:debit of the same bet', () => {
    const playerId = WALLET_API_EXAMPLES.rollback.request.playerId;
    const valid = { txId: deriveTxId(BET_ID, 'ROLLBACK'), originalTxId: deriveTxId(BET_ID, 'DEBIT'), playerId };
    expect(validate(rollbackRequestSchema, valid).ok).toBe(true);
    const invalid = [
      { txId: deriveTxId(BET_ID, 'DEBIT'), originalTxId: deriveTxId(BET_ID, 'DEBIT'), playerId },
      { txId: deriveTxId(BET_ID, 'ROLLBACK'), originalTxId: deriveTxId(BET_ID, 'CREDIT'), playerId },
      { txId: deriveTxId(BET_ID, 'ROLLBACK'), originalTxId: deriveTxId(BET_ID, 'ROLLBACK'), playerId },
      { txId: deriveTxId(BET_ID, 'ROLLBACK'), originalTxId: deriveTxId(OTHER_BET_ID, 'DEBIT'), playerId },
      { txId: deriveTxId(BET_ID, 'ROLLBACK'), originalTxId: BET_ID, playerId },
    ];
    for (const request of invalid) {
      expect(validate(rollbackRequestSchema, request).ok, JSON.stringify(request)).toBe(false);
    }
  });

  it('refuses a rollback that does not name the player (D-048)', () => {
    const { playerId, ...withoutPlayer } = WALLET_API_EXAMPLES.rollback.request;
    expect(validate(rollbackRequestSchema, withoutPlayer).ok).toBe(false);
    for (const invalid of ['', 'with space', null, 1001]) {
      expect(validate(rollbackRequestSchema, { ...withoutPlayer, playerId: invalid }).ok, String(invalid)).toBe(false);
    }
    expect(validate(rollbackRequestSchema, { ...withoutPlayer, playerId }).ok).toBe(true);
  });
});

describe('POST /session/validate', () => {
  it('refuses an empty or oversized token', () => {
    expect(validate(sessionValidateRequestSchema, { token: '' }).ok).toBe(false);
    expect(validate(sessionValidateRequestSchema, { token: 'x'.repeat(SESSION_TOKEN_MAX_LENGTH) }).ok).toBe(true);
    expect(validate(sessionValidateRequestSchema, { token: 'x'.repeat(SESSION_TOKEN_MAX_LENGTH + 1) }).ok).toBe(false);
  });

  it('refuses a currency other than XOF (SPEC §1)', () => {
    expect(validate(sessionValidateResponseSchema, { ...WALLET_API_EXAMPLES.sessionValidate.ok, currency: 'EUR' }).ok).toBe(false);
  });

  it('carries limits as an object whose content is not interpreted (R-9 open)', () => {
    const ok = WALLET_API_EXAMPLES.sessionValidate.ok;
    expect(validate(sessionValidateResponseSchema, { ...ok, limits: { anything: [1, 'two'] } }).ok).toBe(true);
    for (const limits of [null, 'none', 3, []]) {
      expect(validate(sessionValidateResponseSchema, { ...ok, limits }).ok, JSON.stringify(limits)).toBe(false);
    }
  });
});

describe('wallet codes', () => {
  it('reuses INSUFFICIENT_FUNDS and PLAYER_BLOCKED exactly as defined by @shivala/protocol', () => {
    expect(SHARED_WALLET_REFUSAL_CODES).toEqual(['INSUFFICIENT_FUNDS', 'PLAYER_BLOCKED']);
    for (const code of SHARED_WALLET_REFUSAL_CODES) {
      expect(ERROR_CODES).toContain(code);
    }
  });

  it('has no duplicate code and keeps refusals and protocol errors disjoint', () => {
    const all = [...WALLET_REFUSAL_CODES, ...WALLET_PROTOCOL_ERROR_CODES];
    expect(new Set(all).size).toBe(all.length);
  });

  it('uses every refusal code in at least one call', () => {
    const used = new Set<string>(WALLET_CALL_NAMES.flatMap((name) => [...WALLET_CALLS[name].refusalCodes]));
    expect([...used].sort()).toEqual([...WALLET_REFUSAL_CODES].sort());
  });

  it('refuses a debit that arrives after its rollback with DEBIT_ROLLED_BACK (D-051)', () => {
    expect(DEBIT_REFUSAL_CODES).toEqual(['INSUFFICIENT_FUNDS', 'PLAYER_BLOCKED', 'PLAYER_NOT_FOUND', 'DEBIT_ROLLED_BACK']);
    expect(validate(WALLET_CALLS.debit.responseSchema, { outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' }).ok).toBe(true);
    // The rollback of an unknown debit may still be refused by the real wallet (P-3, D-050).
    expect(ROLLBACK_REFUSAL_CODES).toEqual(['DEBIT_NOT_FOUND', 'DEBIT_ALREADY_CREDITED']);
    expect(CREDIT_REFUSAL_CODES).toEqual(['DEBIT_NOT_FOUND', 'DEBIT_ROLLED_BACK']);
  });

  it('accepts each protocol error and maps it to a 4xx status', () => {
    expectTolerantResponse(walletProtocolErrorSchema, WALLET_PROTOCOL_ERROR_EXAMPLE);
    for (const code of WALLET_PROTOCOL_ERROR_CODES) {
      expect(validate(walletProtocolErrorSchema, { outcome: 'ERROR', code }).ok, code).toBe(true);
      expect([400, 401, 409]).toContain(WALLET_PROTOCOL_ERROR_HTTP_STATUS[code]);
    }
    expect(validate(walletProtocolErrorSchema, { outcome: 'ERROR', code: 'INSUFFICIENT_FUNDS' }).ok).toBe(false);
  });
});

describe('unknown fields of a wallet response (D-049)', () => {
  it('names the top-level fields the schema dropped, never their values', () => {
    const raw = { ...WALLET_API_EXAMPLES.debit.ok, bonusBalance: 4_200, traceId: 'secret-value' };
    const parsed = validate(WALLET_CALLS.debit.responseSchema, raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const names = listIgnoredResponseFields(raw, parsed.value);
      expect(names).toEqual(['bonusBalance', 'traceId']);
      expect(JSON.stringify(names)).not.toContain('secret-value');
    }
  });

  it('reports nothing for a response that has only known fields, nor for the content of limits', () => {
    expect(listIgnoredResponseFields(WALLET_API_EXAMPLES.credit.ok, WALLET_API_EXAMPLES.credit.ok)).toEqual([]);
    const raw = { ...WALLET_API_EXAMPLES.sessionValidate.ok, limits: { maxStake: 1 } };
    expect(listIgnoredResponseFields(raw, raw)).toEqual([]);
    expect(listIgnoredResponseFields(null, {})).toEqual([]);
    expect(listIgnoredResponseFields([1], {})).toEqual([]);
  });

  it('bounds the number and the length of the reported names', () => {
    const raw = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`${'x'.repeat(200)}${index}`, index]));
    const names = listIgnoredResponseFields(raw, {});
    expect(names).toHaveLength(IGNORED_FIELDS_MAX_COUNT);
    expect(names.every((name) => name.length === IGNORED_FIELD_NAME_MAX_LENGTH)).toBe(true);
  });
});
