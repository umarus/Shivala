import { createHash, createHmac, randomBytes } from 'node:crypto';

import { ERROR_CODES, TEST_GAME_CONFIG } from '@shivala/protocol';
import {
  CREDIT_REFUSAL_CODES,
  DEBIT_REFUSAL_CODES,
  ROLLBACK_REFUSAL_CODES,
  SESSION_VALIDATE_REFUSAL_CODES,
  WALLET_API_EXAMPLES,
  WALLET_CALLS,
  WALLET_CALL_TIMEOUTS_MS,
  WALLET_ECHOED_FIELDS,
  WALLET_INVALID_RESPONSE_CAUSES,
  WALLET_NONCE_RETENTION_MS,
  WALLET_PROTOCOL_ERROR_CODES,
  WALLET_PROTOCOL_ERROR_HTTP_STATUS,
  WALLET_SIGNATURE_EXAMPLE_PARTS,
  WALLET_SIGNATURE_HEADERS,
  WALLET_SIGNATURE_MAX_SKEW_MS,
  WALLET_UNKNOWN_REASONS,
  buildBalancePath,
  isKnownOutcome,
  listIgnoredResponseFields,
  readWalletResponse,
  signWalletRequest,
  verifyWalletSignature,
  walletProtocolErrorSchema,
} from '@shivala/wallet-connector';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { walkSchema } from './schema-walk.js';
import { codeBlocks, readDoc, tableRows } from './spec.js';

/**
 * Wallet contract (SPEC §6, docs/WALLET-API.md), checked from the outside:
 * - the signature, recomputed here from the text of WALLET-API.md §7 only (no code of the
 *   connector is used to build the expected value);
 * - what an answer may contain, and what the connector could mistake for a success;
 * - the money cases SPEC §6 leaves without a defined path (`it.fails`, with the gap number).
 *
 * J1-CS1 — contract `1.0.0-draft.2`: answers ignore unknown fields (D-049), `readWalletResponse`
 * compares the echoed `txId` (EC-31), a debit can be refused `DEBIT_ROLLED_BACK` (EC-21),
 * nonces are kept 90 s (EC-37). Each change was tried here before its `it.fails` was turned
 * into an ordinary test; what remains open is at the end.
 */

const sha256Hex = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

/** WALLET-API.md §7.2, written from the document: seven lines joined by "\n", HMAC-SHA256, hex. */
function independentSignature(input: {
  secret: Uint8Array;
  keyId: string;
  timestampMs: number;
  nonce: string;
  method: string;
  target: string;
  body: Uint8Array;
}): string {
  const text = ['v1', input.keyId, String(input.timestampMs), input.nonce, input.method, input.target, sha256Hex(input.body)].join('\n');
  return `v1=${createHmac('sha256', input.secret).update(text, 'utf8').digest('hex')}`;
}

const encoder = new TextEncoder();
// Random at each run, never written anywhere.
const SECRET = randomBytes(32);

describe('WALLET-API.md §7: signature, against an independent computation', () => {
  const body = encoder.encode(JSON.stringify(WALLET_API_EXAMPLES.debit.request));
  const parts = { keyId: 'game-test', timestampMs: 1_795_000_000_000, nonce: 'q3J5kZ0mXv8sT1yB4nA7cw', method: 'POST', requestTarget: '/debit', body };

  it('the connector signs exactly what the document describes (POST with a body, GET without)', () => {
    const post = signWalletRequest({ ...parts, secret: SECRET });
    expect(post[WALLET_SIGNATURE_HEADERS.signature]).toBe(
      independentSignature({ secret: SECRET, keyId: parts.keyId, timestampMs: parts.timestampMs, nonce: parts.nonce, method: 'POST', target: '/debit', body }),
    );
    expect(post[WALLET_SIGNATURE_HEADERS.keyId]).toBe('game-test');
    expect(post[WALLET_SIGNATURE_HEADERS.timestamp]).toBe('1795000000000');
    expect(post[WALLET_SIGNATURE_HEADERS.nonce]).toBe(parts.nonce);

    const target = buildBalancePath('player 1001/é&x=1');
    expect(target).toBe('/balance?playerId=player%201001%2F%C3%A9%26x%3D1');
    const empty = new Uint8Array(0);
    const get = signWalletRequest({ ...parts, method: 'GET', requestTarget: target, body: empty, secret: SECRET });
    expect(get[WALLET_SIGNATURE_HEADERS.signature]).toBe(
      independentSignature({ secret: SECRET, keyId: parts.keyId, timestampMs: parts.timestampMs, nonce: parts.nonce, method: 'GET', target, body: empty }),
    );
  });

  it('the header names are the ones of the document', () => {
    expect(WALLET_SIGNATURE_HEADERS).toEqual({
      keyId: 'x-game-key-id',
      timestamp: 'x-game-timestamp',
      nonce: 'x-game-nonce',
      signature: 'x-game-signature',
    });
  });

  it('the example of §7.5: the body is 159 bytes and its SHA-256 is the one printed in the document', () => {
    const doc = readDoc('WALLET-API.md');
    const textBlocks = codeBlocks(doc, 'text');
    const bodyText = (textBlocks[0] ?? '').trimEnd();
    const signingString = (textBlocks[1] ?? '').trimEnd();
    expect(encoder.encode(bodyText).byteLength).toBe(159);
    expect(JSON.parse(bodyText)).toEqual(WALLET_API_EXAMPLES.debit.request);
    const lines = signingString.split('\n');
    expect(lines).toHaveLength(7);
    expect(lines[6]).toBe(sha256Hex(bodyText));
    expect(lines.slice(0, 6)).toEqual([
      'v1',
      WALLET_SIGNATURE_EXAMPLE_PARTS.keyId,
      String(WALLET_SIGNATURE_EXAMPLE_PARTS.timestampMs),
      WALLET_SIGNATURE_EXAMPLE_PARTS.nonce,
      'POST',
      '/debit',
    ]);
    // §7.2: SHA-256 of the empty string, as printed.
    expect(doc).toContain(sha256Hex(''));
  });

  it('a signature made independently is accepted by the verifier; any change of a signed part is refused', () => {
    const now = parts.timestampMs + 1_000;
    const headers = {
      [WALLET_SIGNATURE_HEADERS.keyId]: parts.keyId,
      [WALLET_SIGNATURE_HEADERS.timestamp]: String(parts.timestampMs),
      [WALLET_SIGNATURE_HEADERS.nonce]: parts.nonce,
      [WALLET_SIGNATURE_HEADERS.signature]: independentSignature({ secret: SECRET, keyId: parts.keyId, timestampMs: parts.timestampMs, nonce: parts.nonce, method: 'POST', target: '/debit', body }),
    };
    const verify = (overrides: Partial<Parameters<typeof verifyWalletSignature>[0]>) =>
      verifyWalletSignature({ headers, method: 'POST', requestTarget: '/debit', body, resolveSecret: () => SECRET, nowMs: now, ...overrides });

    expect(verify({})).toEqual({ ok: true, value: { keyId: parts.keyId, timestampMs: parts.timestampMs, nonce: parts.nonce } });

    const richer = encoder.encode(JSON.stringify({ ...WALLET_API_EXAMPLES.debit.request, amount: 500_000 }));
    const reordered = encoder.encode(JSON.stringify(Object.fromEntries(Object.entries(WALLET_API_EXAMPLES.debit.request).reverse())));
    const tampered: readonly Partial<Parameters<typeof verifyWalletSignature>[0]>[] = [
      { body: richer }, // another amount
      { body: reordered }, // same JSON value, other bytes
      { requestTarget: '/credit' }, // a debit replayed as a credit
      { requestTarget: '/debit?x=1' },
      { method: 'PUT' },
      { resolveSecret: () => randomBytes(32) },
      { resolveSecret: () => null },
      { headers: { ...headers, [WALLET_SIGNATURE_HEADERS.nonce]: 'AAAAAAAAAAAAAAAAAAAAAA' } },
      { headers: { ...headers, [WALLET_SIGNATURE_HEADERS.timestamp]: String(parts.timestampMs + 1) } },
      { headers: { ...headers, [WALLET_SIGNATURE_HEADERS.keyId]: 'other-key' } },
      { headers: { ...headers, [WALLET_SIGNATURE_HEADERS.signature]: undefined } },
      { headers: { ...headers, [WALLET_SIGNATURE_HEADERS.signature]: headers[WALLET_SIGNATURE_HEADERS.signature].toUpperCase() } },
    ];
    for (const overrides of tampered) {
      expect(verify(overrides), JSON.stringify(Object.keys(overrides))).toEqual({ ok: false, error: 'INVALID_SIGNATURE' });
    }
  });

  it('a correctly signed request is refused outside the 30 s window, in the past and in the future', () => {
    const headers = signWalletRequest({ ...parts, secret: SECRET });
    const verifyAt = (nowMs: number) =>
      verifyWalletSignature({ headers, method: 'POST', requestTarget: '/debit', body, resolveSecret: () => SECRET, nowMs });
    expect(WALLET_SIGNATURE_MAX_SKEW_MS).toBe(30_000);
    expect(verifyAt(parts.timestampMs + 30_000).ok).toBe(true);
    expect(verifyAt(parts.timestampMs - 30_000).ok).toBe(true);
    expect(verifyAt(parts.timestampMs + 30_001)).toEqual({ ok: false, error: 'REQUEST_EXPIRED' });
    expect(verifyAt(parts.timestampMs - 30_001)).toEqual({ ok: false, error: 'REQUEST_EXPIRED' });
  });

  it('a short secret is refused, and no error message shows the secret', () => {
    const short = randomBytes(31);
    let message = '';
    try {
      signWalletRequest({ ...parts, secret: short });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toMatch(/32 bytes/);
    expect(message).not.toContain(short.toString('hex'));
    expect(message).not.toContain(short.toString('base64'));
  });

  it('EC-37 — the nonce memory (90 s) outlasts the validity of the request it protects (60 s at most)', () => {
    // A request stamped T is acceptable while the wallet clock is in [T - 30 s ; T + 30 s]. First
    // accepted at T - 30 s, it is still acceptable at T + 30 s: its nonce must be remembered
    // strictly longer than those 60 seconds.
    const acceptedAtMs = parts.timestampMs - WALLET_SIGNATURE_MAX_SKEW_MS;
    const stillValidUntilMs = parts.timestampMs + WALLET_SIGNATURE_MAX_SKEW_MS;
    expect(WALLET_NONCE_RETENTION_MS).toBe(90_000);
    expect(acceptedAtMs + WALLET_NONCE_RETENTION_MS).toBeGreaterThan(stillValidUntilMs);
    // The margin is a whole window, not a millisecond: the retention follows the window.
    expect(WALLET_NONCE_RETENTION_MS).toBe(3 * WALLET_SIGNATURE_MAX_SKEW_MS);
  });
});

describe('answers of the wallet', () => {
  const calls = Object.keys(WALLET_CALLS) as (keyof typeof WALLET_CALLS)[];

  it('requests are strict objects; answers ignore unknown fields (D-049); the only opaque value is `limits` (content undefined, P-1)', () => {
    for (const name of calls) {
      expect(walkSchema(WALLET_CALLS[name].requestSchema, name).findings, `${name} request`).toEqual([]);
      const request: Readonly<Record<string, unknown>> = WALLET_API_EXAMPLES[name].request;
      expect(v.safeParse(WALLET_CALLS[name].requestSchema, { ...request, extra: 1 }).success, `${name} request with an unknown field`).toBe(false);
    }
    const findings = calls.flatMap((name) => walkSchema(WALLET_CALLS[name].responseSchema, name).findings);
    // Reviewed: each of the ten answer variants (OK and REFUSED of five calls) is a non-strict
    // object, by decision; nothing is optional; nothing else is opaque.
    expect(findings.filter((finding) => finding.kind === 'OPAQUE')).toEqual([
      { path: 'sessionValidate<OK>/limits', kind: 'OPAQUE', detail: 'custom' },
    ]);
    expect(findings.filter((finding) => finding.kind === 'OPTIONAL')).toEqual([]);
    expect(findings.filter((finding) => finding.kind === 'LOOSE_OBJECT').map((finding) => finding.path).sort()).toEqual(
      calls.flatMap((name) => [`${name}<OK>`, `${name}<REFUSED>`]).sort(),
    );
  });

  it('an answer with a missing field or a wrong type is not a success; an unknown field is dropped, and only its NAME is reported', () => {
    for (const name of calls) {
      const schema: v.GenericSchema = WALLET_CALLS[name].responseSchema;
      const ok: Readonly<Record<string, unknown>> = WALLET_API_EXAMPLES[name].ok;
      expect(v.safeParse(schema, ok).success).toBe(true);
      // D-049: a field the contract does not know is ignored and removed from the typed value.
      const withExtra = v.safeParse(schema, { ...ok, extra: 'a-value-that-must-not-travel', traceId: 7 });
      expect(withExtra.success, `${name}: unknown field`).toBe(true);
      expect(withExtra.output, `${name}: unknown field dropped`).toEqual(ok);
      const ignored = listIgnoredResponseFields({ ...ok, extra: 'a-value-that-must-not-travel', traceId: 7 }, ok);
      expect(ignored).toEqual(['extra', 'traceId']);
      expect(JSON.stringify(ignored)).not.toContain('a-value-that-must-not-travel');
      for (const field of Object.keys(ok)) {
        const { [field]: _removed, ...rest } = ok;
        expect(v.safeParse(schema, rest).success, `${name}: ${field} omitted`).toBe(false);
      }
      for (const outcome of ['ok', 'SUCCESS', 'ACCEPTED', true, null]) {
        expect(v.safeParse(schema, { ...ok, outcome }).success, `${name}: outcome=${String(outcome)}`).toBe(false);
      }
    }
    for (const balance of [-1, 12.5, '12500', null]) {
      expect(v.safeParse(WALLET_CALLS.debit.responseSchema, { ...WALLET_API_EXAMPLES.debit.ok, balance }).success).toBe(false);
    }
    expect(v.safeParse(WALLET_CALLS.sessionValidate.responseSchema, { ...WALLET_API_EXAMPLES.sessionValidate.ok, currency: 'EUR' }).success).toBe(false);
  });

  it('what is reported about a foreign answer is bounded: 16 names of 64 characters at most, top level only', () => {
    const flood = Object.fromEntries(Array.from({ length: 200 }, (_, index) => [`${'x'.repeat(300)}${String(index)}`, index]));
    const reported = listIgnoredResponseFields(flood, {});
    expect(reported).toHaveLength(16);
    expect(reported.every((name) => name.length <= 64)).toBe(true);
    expect(listIgnoredResponseFields([1, 2], {})).toEqual([]);
    expect(listIgnoredResponseFields(null, {})).toEqual([]);
  });

  it('FACT — only `outcome` carries the issue: an OK answer that also holds a refusal code is read as a success, the code is merely named', () => {
    // Stated to the wallet team in WALLET-API.md §2.1. A wallet that meant "refused" by adding
    // `code` to an `OK` would be misread: the daily reconciliation is the only net (D-049, limit).
    const request = WALLET_API_EXAMPLES.debit.request;
    const reading = readWalletResponse('debit', request, 200, JSON.stringify({ ...WALLET_API_EXAMPLES.debit.ok, code: 'INSUFFICIENT_FUNDS' }));
    expect(reading.result).toEqual(WALLET_API_EXAMPLES.debit.ok);
    expect(reading.ignoredFields).toEqual(['code']);
  });

  it('a refusal code of another call is not accepted (a debit cannot be "refused" as SESSION_EXPIRED)', () => {
    const all = ['INSUFFICIENT_FUNDS', 'PLAYER_BLOCKED', 'PLAYER_NOT_FOUND', 'SESSION_INVALID', 'SESSION_EXPIRED', 'DEBIT_NOT_FOUND', 'DEBIT_ROLLED_BACK', 'DEBIT_ALREADY_CREDITED'];
    for (const name of calls) {
      const call = WALLET_CALLS[name];
      const schema: v.GenericSchema = call.responseSchema;
      const allowed: readonly string[] = call.refusalCodes;
      for (const code of all) {
        expect(v.safeParse(schema, { outcome: 'REFUSED', code }).success, `${name} ${code}`).toBe(allowed.includes(code));
      }
    }
    expect(SESSION_VALIDATE_REFUSAL_CODES).toEqual(['SESSION_INVALID', 'SESSION_EXPIRED', 'PLAYER_BLOCKED']);
    // SPEC §6: "refus si solde insuffisant ou joueur bloqué".
    expect(DEBIT_REFUSAL_CODES).toEqual(expect.arrayContaining(['INSUFFICIENT_FUNDS', 'PLAYER_BLOCKED']));
  });

  it('protocol errors: five codes, each with its HTTP status, none of them a 200', () => {
    expect(WALLET_PROTOCOL_ERROR_HTTP_STATUS).toEqual({
      INVALID_REQUEST: 400,
      INVALID_SIGNATURE: 401,
      REQUEST_EXPIRED: 401,
      REPLAYED_REQUEST: 401,
      TX_ID_CONFLICT: 409,
    });
    for (const code of WALLET_PROTOCOL_ERROR_CODES) {
      expect(v.safeParse(walletProtocolErrorSchema, { outcome: 'ERROR', code }).success).toBe(true);
    }
    expect(v.safeParse(walletProtocolErrorSchema, { outcome: 'ERROR', code: 'INSUFFICIENT_FUNDS' }).success).toBe(false);
  });

  it('an unknown outcome is neither a success nor a failure, and has four causes', () => {
    expect(WALLET_UNKNOWN_REASONS).toEqual(['TIMEOUT', 'NETWORK_ERROR', 'HTTP_ERROR', 'INVALID_RESPONSE']);
    for (const reason of WALLET_UNKNOWN_REASONS) {
      expect(isKnownOutcome({ outcome: 'UNKNOWN', reason })).toBe(false);
    }
    expect(isKnownOutcome(WALLET_API_EXAMPLES.debit.ok)).toBe(true);
    expect(isKnownOutcome(WALLET_API_EXAMPLES.debit.refused)).toBe(true);
    expect(isKnownOutcome({ outcome: 'ERROR', code: 'TX_ID_CONFLICT' })).toBe(true);
  });

  it('timeouts: a debit can be tried at least three times inside the betting window', () => {
    expect(WALLET_CALL_TIMEOUTS_MS).toEqual({ sessionValidate: 2_000, balance: 1_000, debit: 1_500, credit: 3_000, rollback: 3_000 });
    const window = TEST_GAME_CONFIG.bettingDurationMs - TEST_GAME_CONFIG.betIntakeGuardMs;
    expect(Math.floor(window / WALLET_CALL_TIMEOUTS_MS.debit)).toBeGreaterThanOrEqual(3);
  });
});

describe('EC-31 — reading an answer: an OK that does not echo the request is never a success', () => {
  const read = (name: 'debit' | 'credit' | 'rollback', body: unknown, status = 200) =>
    readWalletResponse(name, WALLET_API_EXAMPLES[name].request, status, typeof body === 'string' ? body : JSON.stringify(body));
  const unknown = { outcome: 'UNKNOWN', reason: 'INVALID_RESPONSE' };

  it('the honest answers of the three money calls are read as they are', () => {
    for (const name of ['debit', 'credit', 'rollback'] as const) {
      const reading = read(name, WALLET_API_EXAMPLES[name].ok);
      expect(reading.result).toEqual(WALLET_API_EXAMPLES[name].ok);
      expect(reading.invalidResponseCause).toBeNull();
      expect(reading.immediateAlert).toBe(false);
      expect(read(name, WALLET_API_EXAMPLES[name].refused).result).toEqual(WALLET_API_EXAMPLES[name].refused);
    }
  });

  it('a crossed or forged OK — another txId, another originalTxId, the txId of another movement of the same bet — is UNKNOWN, with an immediate alert', () => {
    expect(WALLET_ECHOED_FIELDS).toEqual(['txId', 'originalTxId']);
    expect(WALLET_INVALID_RESPONSE_CAUSES).toContain('ECHO_MISMATCH');
    const debit = WALLET_API_EXAMPLES.debit;
    const credit = WALLET_API_EXAMPLES.credit;
    const rollback = WALLET_API_EXAMPLES.rollback;
    const crossed: readonly (readonly ['debit' | 'credit' | 'rollback', unknown])[] = [
      ['debit', { ...debit.ok, txId: 'some-other-bet:debit' }],
      ['debit', { ...debit.ok, txId: credit.request.txId }],
      ['debit', { ...debit.ok, txId: debit.request.txId.toUpperCase() }],
      ['debit', { ...debit.ok, txId: `${debit.request.txId} ` }],
      ['credit', { ...credit.ok, txId: debit.request.txId }],
      ['credit', { ...credit.ok, txId: 'some-other-bet:credit' }],
      ['rollback', { ...rollback.ok, txId: 'some-other-bet:rollback' }],
      ['rollback', { ...rollback.ok, originalTxId: 'some-other-bet:debit' }],
      ['rollback', { ...rollback.ok, txId: rollback.request.originalTxId, originalTxId: rollback.request.txId }],
    ];
    const causes: (string | null)[] = [];
    for (const [name, body] of crossed) {
      const reading = read(name, body);
      expect(reading.result, JSON.stringify(body)).toEqual(unknown);
      expect(reading.immediateAlert).toBe(true);
      causes.push(reading.invalidResponseCause);
    }
    // A well-formed identifier that is not the request's: echo mismatch. An identifier that is
    // not even well formed (upper-case movement, trailing space) is refused earlier, by the schema.
    expect(causes.filter((cause) => cause === 'ECHO_MISMATCH')).toHaveLength(7);
    expect(causes.filter((cause) => cause === 'SCHEMA_MISMATCH')).toHaveLength(2);
  });

  it('nothing else turns into a success: no txId, a body that is not an object, an OK under an error status, an ERROR under a 200, a huge balance', () => {
    const { txId: _removed, ...withoutTxId } = WALLET_API_EXAMPLES.debit.ok;
    const txId = WALLET_API_EXAMPLES.debit.request.txId;
    const bodies: readonly (readonly [unknown, number])[] = [
      [withoutTxId, 200],
      [[WALLET_API_EXAMPLES.debit.ok], 200],
      ['not json', 200],
      ['', 200],
      ['null', 200],
      [{ outcome: 'ERROR', code: 'INVALID_REQUEST' }, 200],
      [`{"outcome":"OK","txId":"${txId}","balance":1e400}`, 200],
      [`{"outcome":"OK","txId":"${txId}","balance":12000.5}`, 200],
      [WALLET_API_EXAMPLES.debit.ok, 409],
      [WALLET_API_EXAMPLES.debit.ok, 401],
      [WALLET_API_EXAMPLES.debit.ok, 500],
      [WALLET_API_EXAMPLES.debit.ok, 201],
      [WALLET_API_EXAMPLES.debit.ok, 302],
    ];
    for (const [body, status] of bodies) {
      const reading = read('debit', body, status);
      expect(reading.result.outcome, `${JSON.stringify(body)} (${String(status)})`).toBe('UNKNOWN');
      expect(isKnownOutcome(reading.result)).toBe(false);
    }
    // A prototype smuggled in the JSON does not change what is compared.
    const smuggled = read('debit', `{"outcome":"OK","txId":"other:debit","balance":1,"__proto__":{"txId":"${txId}"}}`);
    expect(smuggled.result).toEqual(unknown);
  });

  it('the schema alone still accepts the crossed answer: the comparison lives in readWalletResponse, and the client contract says every answer goes through it', () => {
    const crossed = { outcome: 'OK', txId: 'some-other-bet:debit', balance: 12_000 };
    expect(v.safeParse(WALLET_CALLS.debit.responseSchema, crossed).success).toBe(true);
    expect(readWalletResponse('debit', WALLET_API_EXAMPLES.debit.request, 200, JSON.stringify(crossed)).result.outcome).toBe('UNKNOWN');
  });

  // DONE by execution (J2-S1): tests/src/integration/wallet-faults.integration.test.ts (crossed OK answers).
  // Was the todo: "EC-31 — J2-S1: the signed HTTP client of J2-M2 (not written yet) reads every answer through readWalletResponse; a simulated wallet that crosses two an…"

  it('FACTS (EC-50) — what the echo does not cover: a refusal, a rejected request and a session answer name nothing', () => {
    const request = WALLET_API_EXAMPLES.debit.request;
    // A refusal meant for another debit, read as the refusal of this one: if this debit was in
    // fact applied, the bet is refused, no rollback is sent (a refused debit has nothing to
    // cancel), and the player stays debited until the reconciliation.
    const refusal = readWalletResponse('debit', request, 200, JSON.stringify({ outcome: 'REFUSED', code: 'INSUFFICIENT_FUNDS' }));
    expect(refusal.result).toEqual({ outcome: 'REFUSED', code: 'INSUFFICIENT_FUNDS' });
    // A rejected request was "nothing was done, no rollback" (D-050). REPLAYED_REQUEST says the
    // opposite: this very request was already received once. EC-50 (b), answered by D-067: the
    // answer is still read as ERROR, and the bets service treats a rejected debit as an unknown
    // outcome (rollback sent) — proven on the real service by the J2-S1 integration tests.
    const replayed = readWalletResponse('debit', request, 401, JSON.stringify({ outcome: 'ERROR', code: 'REPLAYED_REQUEST' }));
    expect(replayed.result).toEqual({ outcome: 'ERROR', code: 'REPLAYED_REQUEST' });
    expect(isKnownOutcome(replayed.result)).toBe(true);
    // EC-50 (c), closed by J2-M2: the code of a rejected request is checked against its HTTP
    // status; a pair the contract does not list is an unreadable answer.
    expect(readWalletResponse('debit', request, 401, JSON.stringify({ outcome: 'ERROR', code: 'TX_ID_CONFLICT' })).result.outcome).toBe('UNKNOWN');
    expect(readWalletResponse('debit', request, 409, JSON.stringify({ outcome: 'ERROR', code: 'TX_ID_CONFLICT' })).result.outcome).toBe('ERROR');
    // A session answer for another player is a success: nothing ties it to the token sent.
    const session = WALLET_API_EXAMPLES.sessionValidate;
    const other = readWalletResponse('sessionValidate', session.request, 200, JSON.stringify({ ...session.ok, playerId: 'someone-else' }));
    expect(other.result).toMatchObject({ outcome: 'OK', playerId: 'someone-else' });
  });

  it.fails('EC-50 — a refusal of a money call should name the movement it refuses, like a success does', () => {
    for (const name of ['debit', 'credit', 'rollback'] as const) {
      const refused = walkSchema(WALLET_CALLS[name].responseSchema, name).leaves.filter((leaf) => leaf.path.includes('<REFUSED>'));
      expect(refused.map((leaf) => leaf.name), name).toContain('txId');
    }
  });

  // DONE by execution (J2-S1): tests/src/integration/wallet-faults.integration.test.ts (EC-50 b).
  // Was the todo: "EC-50 — J2-S1: a debit answered 401 REPLAYED_REQUEST or 409 TX_ID_CONFLICT after a first copy reached the wallet is rolled back like an unknown outcom…"
});

describe('money cases the contract leaves without a safe, defined path', () => {
  it('EC-21 — a debit that reaches the wallet AFTER its rollback now has a refusal code: DEBIT_ROLLED_BACK (draft.2, D-051)', () => {
    expect(DEBIT_REFUSAL_CODES).toContain('DEBIT_ROLLED_BACK');
    const late = { outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' };
    expect(v.safeParse(WALLET_CALLS.debit.responseSchema, late).success).toBe(true);
    expect(readWalletResponse('debit', WALLET_API_EXAMPLES.debit.request, 200, JSON.stringify(late)).result).toEqual(late);
    // The code is a wallet code: it never reaches a player (D-050).
    expect(ERROR_CODES).not.toContain('DEBIT_ROLLED_BACK');
  });

  it('EC-21, the facts: the behaviour is REQUESTED from the wallet, not obtained — the document still says so, in a section of its own', () => {
    expect(ROLLBACK_REFUSAL_CODES).toContain('DEBIT_NOT_FOUND');
    expect(CREDIT_REFUSAL_CODES).toContain('DEBIT_ROLLED_BACK');
    const doc = readDoc('WALLET-API.md');
    expect(doc).toMatch(/Point ouvert — annulation d'un débit que le portefeuille ne connaît pas/);
    expect(doc).toMatch(/### 10\.1 Question prioritaire — P-3/);
    // D-057: what the game does on its side while waiting, rule by rule.
    const decision = readDoc('DECISIONS.md');
    const d057 = decision.slice(decision.indexOf('## D-057'), decision.indexOf('## D-058'));
    for (const rule of ['W-1', 'W-2', 'W-3', 'W-4', 'W-5', 'W-6']) {
      expect(d057, rule).toContain(`**${rule} `);
    }
    expect(d057).toMatch(/reste bloquant pour la mise en ligne/);
  });

  // DONE by execution (J2-S1): tests/src/integration/wallet-faults.integration.test.ts (both modes; the APPLIED mode is an expected failure: EC-21 stays OPEN).
  // Was the todo: "EC-21 — OPEN until the wallet team answers P-3 in writing. J2-S1: the simulated wallet holds a debit and delivers it after the rollback — refused in t…"

  it('EC-23 — every refusal of every wallet call has a row in the mapping table of D-050, and what the player sees is a code of the protocol', () => {
    const decision = readDoc('DECISIONS.md');
    const d050 = decision.slice(decision.indexOf('## D-050'), decision.indexOf('## D-051'));
    const rows = tableRows(d050);
    const rowsOf = (call: string): string => rows.filter(([name = '']) => name === `\`${call}\``).map((cells) => cells[1] ?? '').join(' ');
    const documented: Readonly<Record<keyof typeof WALLET_CALLS, string>> = {
      sessionValidate: rowsOf('session/validate'),
      balance: rowsOf('balance'),
      debit: rowsOf('debit'),
      credit: rowsOf('credit'),
      rollback: rowsOf('rollback'),
    };
    for (const name of Object.keys(WALLET_CALLS) as (keyof typeof WALLET_CALLS)[]) {
      for (const code of WALLET_CALLS[name].refusalCodes) {
        expect(documented[name], `${name} ${code}`).toContain(`\`${code}\``);
      }
    }
    // Third column: what the player sees. Every upper-case code written there is a protocol code.
    const shown = rows.flatMap((cells) => [...(cells[2] ?? '').matchAll(/`([A-Z_]{4,})`/g)].map((match) => match[1] ?? ''));
    expect(shown.length).toBeGreaterThan(5);
    const known: readonly string[] = ERROR_CODES;
    expect(shown.filter((code) => !known.includes(code))).toEqual([]);
    // PLAYER_NOT_FOUND, the code my gap was about, is mapped and never shown as such.
    expect(shown).not.toContain('PLAYER_NOT_FOUND');
  });

  it.todo('EC-23 — J2-S1 / J3-S2: the mapping of D-050 exists as data in the bets service and the gateway, one test per row; no wallet code ever appears in a message to a player');

  // DONE by execution (J2-S1): tests/src/integration/wallet-faults.integration.test.ts; J5-S3 remains for the reconciliation.
  // Was the todo: "J2-S1 / J5-S3 — debit timeout at betting close: bet refused, rollback replayed until answered, no debit left standing (needs the simulated wallet)"
  // DONE by execution (J2-S1): tests/src/integration/idempotency.integration.test.ts.
  // Was the todo: "J2-S1 — double click: the same bet.place replayed, and two different requestId on one slot, give one debit"
  it.todo('J3-S1 — reconnection during a cashout: the player finds the bet CASHED in state.sync, including after the round has ended (gap EC-27)');
  it.todo('J2-S1 — cancel in the last milliseconds of BETTING: exactly one of {rollback, bet plays}, never both, never neither');
});
