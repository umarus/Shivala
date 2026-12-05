import { describe, expect, it } from 'vitest';

import { WALLET_CALLS, WALLET_CALL_NAMES } from './api.js';
import type { WalletCallName } from './api.js';
import { isKnownOutcome } from './client.js';
import { WALLET_PROTOCOL_ERROR_CODES, WALLET_PROTOCOL_ERROR_HTTP_STATUS } from './codes.js';
import { WALLET_API_EXAMPLES, WALLET_API_EXAMPLES_V1_1, WALLET_PROTOCOL_ERROR_EXAMPLE } from './examples.js';
import { WALLET_INVALID_RESPONSE_CAUSES, readWalletResponse, readWalletResponseV11 } from './response.js';

const MONEY_CALLS = ['debit', 'credit', 'rollback'] as const;
const OTHER_BET_ID = 'another-bet';

const text = (value: unknown): string => JSON.stringify(value);
const unreadable = (cause: (typeof WALLET_INVALID_RESPONSE_CAUSES)[number], immediateAlert: boolean) => ({
  result: { outcome: 'UNKNOWN', reason: 'INVALID_RESPONSE' },
  invalidResponseCause: cause,
  ignoredFields: [],
  immediateAlert,
});
const isMoneyCall = (name: WalletCallName): boolean => WALLET_CALLS[name].idempotentByTxId;

describe.each(WALLET_CALL_NAMES)('readWalletResponse for %s', (name) => {
  const examples = WALLET_API_EXAMPLES[name];
  const read = (httpStatus: number, body: string) => readWalletResponse(name, examples.request, httpStatus, body);

  it('reads its OK and REFUSED examples as known outcomes, without alert', () => {
    for (const example of [examples.ok, examples.refused]) {
      const reading = read(200, text(example));
      expect(reading).toEqual({ result: example, invalidResponseCause: null, ignoredFields: [], immediateAlert: false });
      expect(isKnownOutcome(reading.result)).toBe(true);
    }
  });

  it('accepts an OK answer with unknown fields, drops them from the typed value and names them (D-049)', () => {
    const reading = read(200, text({ ...examples.ok, bonusBalance: 4_200, traceId: 't-1' }));
    expect(reading.result).toEqual(examples.ok);
    expect(reading.ignoredFields).toEqual(['bonusBalance', 'traceId']);
    expect(reading.immediateAlert).toBe(false);
  });

  it('reads an OK answer with a missing field as an unknown outcome, even with an extra field', () => {
    for (const key of Object.keys(examples.ok)) {
      const body: Record<string, unknown> = { ...examples.ok, unexpected: true };
      delete body[key];
      expect(read(200, text(body)), key).toEqual(unreadable('SCHEMA_MISMATCH', isMoneyCall(name)));
    }
  });

  it('reads a body that is not JSON, an unknown outcome or an unknown code as an unknown outcome', () => {
    expect(read(200, '<html>gateway</html>')).toEqual(unreadable('NOT_JSON', isMoneyCall(name)));
    expect(read(200, '')).toEqual(unreadable('NOT_JSON', isMoneyCall(name)));
    for (const body of [{ ...examples.ok, outcome: 'PENDING' }, { outcome: 'REFUSED', code: 'NEW_CODE' }, WALLET_PROTOCOL_ERROR_EXAMPLE, null, []]) {
      const reading = read(200, text(body));
      expect(reading, text(body)).toEqual(unreadable('SCHEMA_MISMATCH', isMoneyCall(name)));
      expect(isKnownOutcome(reading.result)).toBe(false);
    }
  });

  it('reads a rejected request (400, 401, 409) as ERROR, ignoring unknown fields', () => {
    for (const code of WALLET_PROTOCOL_ERROR_CODES) {
      const reading = read(WALLET_PROTOCOL_ERROR_HTTP_STATUS[code], text({ outcome: 'ERROR', code, detail: 'x' }));
      expect(reading).toEqual({ result: { outcome: 'ERROR', code }, invalidResponseCause: null, ignoredFields: ['detail'], immediateAlert: false });
    }
  });

  it('cross-checks the code of a rejection with its HTTP status: a contradiction is an unknown outcome (EC-50 c, D-067)', () => {
    for (const code of WALLET_PROTOCOL_ERROR_CODES) {
      for (const status of [400, 401, 409]) {
        const reading = read(status, text({ outcome: 'ERROR', code }));
        if (status === WALLET_PROTOCOL_ERROR_HTTP_STATUS[code]) {
          expect(reading.result, `${code} under ${String(status)}`).toEqual({ outcome: 'ERROR', code });
        } else {
          expect(reading, `${code} under ${String(status)}`).toEqual(unreadable('STATUS_CODE_MISMATCH', false));
          expect(isKnownOutcome(reading.result)).toBe(false);
        }
      }
    }
  });

  it('never reads an error status as a success or a refusal: unknown outcome, no immediate alert', () => {
    for (const status of [400, 401, 409]) {
      expect(read(status, text(examples.ok)), String(status)).toEqual(unreadable('SCHEMA_MISMATCH', false));
      expect(read(status, 'Bad Request'), String(status)).toEqual(unreadable('NOT_JSON', false));
    }
    for (const status of [500, 502, 503, 504, 429, 404, 403, 302, 201, 204]) {
      expect(read(status, text(examples.ok)), String(status)).toEqual({
        result: { outcome: 'UNKNOWN', reason: 'HTTP_ERROR' },
        invalidResponseCause: null,
        ignoredFields: [],
        immediateAlert: false,
      });
    }
  });
});

describe('readWalletResponse: the answer must be the answer to the request (EC-31, D-049)', () => {
  it.each(MONEY_CALLS)('refuses an OK answer to %s that names the txId of another bet: unknown outcome, immediate alert', (name) => {
    const examples = WALLET_API_EXAMPLES[name];
    const crossed = { ...examples.ok, txId: examples.ok.txId.replace(examples.request.txId.split(':')[0] ?? '', OTHER_BET_ID) };
    expect(crossed.txId).not.toBe(examples.request.txId);
    expect(readWalletResponse(name, examples.request, 200, text(crossed))).toEqual(unreadable('ECHO_MISMATCH', true));
  });

  it('refuses an OK answer that names another movement of the same bet (a credit confirmed as a debit)', () => {
    const { debit, credit } = WALLET_API_EXAMPLES;
    expect(readWalletResponse('debit', debit.request, 200, text(credit.ok))).toEqual(unreadable('ECHO_MISMATCH', true));
    expect(readWalletResponse('credit', credit.request, 200, text(debit.ok))).toEqual(unreadable('ECHO_MISMATCH', true));
  });

  it('refuses a rollback answer whose originalTxId is not the debit named by the request', () => {
    const { rollback } = WALLET_API_EXAMPLES;
    const crossed = { ...rollback.ok, originalTxId: `${OTHER_BET_ID}:debit` };
    expect(readWalletResponse('rollback', rollback.request, 200, text(crossed))).toEqual(unreadable('ECHO_MISMATCH', true));
  });

  it('accepts the echo whatever the balance, and does not check an echo on a refusal', () => {
    const { debit } = WALLET_API_EXAMPLES;
    expect(readWalletResponse('debit', debit.request, 200, text({ ...debit.ok, balance: 0 })).result).toEqual({ ...debit.ok, balance: 0 });
    expect(readWalletResponse('debit', debit.request, 200, text({ ...debit.refused, txId: 'ignored:debit' })).result).toEqual(debit.refused);
  });
});

describe('readWalletResponse: immediate alert (D-049, point 4)', () => {
  it('raises it for an unreadable 200 answer to a money call only', () => {
    const flagged = WALLET_CALL_NAMES.filter(
      (name) => readWalletResponse(name, WALLET_API_EXAMPLES[name].request, 200, '{').immediateAlert,
    );
    expect(flagged).toEqual([...MONEY_CALLS]);
  });

  it('lists four causes of an unreadable answer', () => {
    expect(WALLET_INVALID_RESPONSE_CAUSES).toEqual(['NOT_JSON', 'SCHEMA_MISMATCH', 'ECHO_MISMATCH', 'STATUS_CODE_MISMATCH']);
  });
});

describe('readWalletResponseV11 — session/validate: displayName, the only optional field (D-124)', () => {
  const { request, ok } = WALLET_API_EXAMPLES_V1_1.sessionValidate;
  const { displayName: _displayName, ...withoutName } = ok;
  const read = (body: unknown) => readWalletResponseV11('sessionValidate', request, 200, text(body));

  it('present or absent, the answer is read as given', () => {
    expect(read(ok)).toEqual({ result: ok, invalidResponseCause: null, ignoredFields: [], immediateAlert: false });
    expect(read(withoutName)).toEqual({ result: withoutName, invalidResponseCause: null, ignoredFields: [], immediateAlert: false });
    expect(read({ ...ok, displayName: 'x'.repeat(32) }).result).toEqual({ ...ok, displayName: 'x'.repeat(32) });
  });

  it('malformed, it is dropped and named like an unknown field; the session is never refused for it', () => {
    for (const displayName of ['', ' Awa', 'Awa ', 'x'.repeat(33), 'A\nB', null, 7, { first: 'Awa' }]) {
      expect(read({ ...ok, displayName }), JSON.stringify(displayName)).toEqual({ result: withoutName, invalidResponseCause: null, ignoredFields: ['displayName'], immediateAlert: false });
    }
  });

  it('a refusal carries no nickname: the field is ignored there as any unknown field', () => {
    expect(read({ outcome: 'REFUSED', code: 'SESSION_EXPIRED', displayName: 'Awa K.' })).toEqual({
      result: { outcome: 'REFUSED', code: 'SESSION_EXPIRED' },
      invalidResponseCause: null,
      ignoredFields: ['displayName'],
      immediateAlert: false,
    });
  });
});
