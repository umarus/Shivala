import { createHash, createHmac, randomBytes } from 'node:crypto';

import { BET_REJECTION_CODES, ERROR_CODES, TEST_GAME_CONFIG } from '@shivala/protocol';
import {
  CREDIT_REFUSAL_CODES,
  DEBIT_REFUSAL_CODES,
  ROLLBACK_REFUSAL_CODES,
  SESSION_VALIDATE_REFUSAL_CODES,
  WALLET_API_EXAMPLES,
  WALLET_CALLS,
  WALLET_CALL_TIMEOUTS_MS,
  WALLET_PROTOCOL_ERROR_CODES,
  WALLET_PROTOCOL_ERROR_HTTP_STATUS,
  WALLET_SIGNATURE_EXAMPLE_PARTS,
  WALLET_SIGNATURE_HEADERS,
  WALLET_SIGNATURE_MAX_SKEW_MS,
  WALLET_UNKNOWN_REASONS,
  buildBalancePath,
  isKnownOutcome,
  signWalletRequest,
  verifyWalletSignature,
  walletProtocolErrorSchema,
} from '@shivala/wallet-connector';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { walkSchema } from './schema-walk.js';
import { codeBlocks, readDoc } from './spec.js';

/**
 * Wallet contract (SPEC §6, docs/WALLET-API.md), checked from the outside:
 * - the signature, recomputed here from the text of WALLET-API.md §7 only (no code of the
 *   connector is used to build the expected value);
 * - what an answer may contain, and what the connector could mistake for a success;
 * - the money cases SPEC §6 leaves without a defined path (`it.fails`, with the gap number).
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

  it.fails('EC-37 — the nonce memory (60 s after acceptance) should outlast the validity of the request it protects', () => {
    // WALLET-API.md §7.3: a request stamped T is acceptable while the wallet clock is in
    // [T - 30 s ; T + 30 s], and a nonce is remembered "during the last 60 seconds". A request
    // first accepted at T - 30 s is still inside its window at T + 30 s, exactly when its nonce
    // may be forgotten: the two bounds touch instead of overlapping.
    const acceptedAtMs = parts.timestampMs - WALLET_SIGNATURE_MAX_SKEW_MS;
    const nonceForgottenAtMs = acceptedAtMs + 2 * WALLET_SIGNATURE_MAX_SKEW_MS;
    const stillValidUntilMs = parts.timestampMs + WALLET_SIGNATURE_MAX_SKEW_MS;
    expect(nonceForgottenAtMs).toBeGreaterThan(stillValidUntilMs);
  });
});

describe('answers of the wallet', () => {
  const calls = Object.keys(WALLET_CALLS) as (keyof typeof WALLET_CALLS)[];

  it('every answer is a strict object; the only opaque value is `limits` (content undefined, P-1)', () => {
    const findings = calls.flatMap((name) => walkSchema(WALLET_CALLS[name].responseSchema, name).findings);
    expect(findings).toEqual([{ path: 'sessionValidate<OK>/limits', kind: 'OPAQUE', detail: 'custom' }]);
  });

  it('an answer with an unknown field, a missing field or a wrong type is not a success', () => {
    for (const name of calls) {
      const schema: v.GenericSchema = WALLET_CALLS[name].responseSchema;
      const ok: Readonly<Record<string, unknown>> = WALLET_API_EXAMPLES[name].ok;
      expect(v.safeParse(schema, ok).success).toBe(true);
      expect(v.safeParse(schema, { ...ok, extra: 1 }).success, `${name}: unknown field`).toBe(false);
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

describe('money cases the contract leaves without a safe, defined path', () => {
  it.fails('EC-21 — a debit that reaches the wallet AFTER its rollback must be refusable; no debit refusal code says so (P-3)', () => {
    // WALLET-API.md §3.5 and §8.2: the game rolls back a debit whose outcome is unknown; the
    // debit request may still be in flight and land later. If the wallet then applies it, the
    // player is debited for a bet that does not exist. The only safe answer is a refusal of
    // that late debit, and the contract has no code for it: DEBIT_REFUSAL_CODES lacks it.
    expect(DEBIT_REFUSAL_CODES).toContain('DEBIT_ROLLED_BACK');
  });

  it('EC-21, the facts: rollback of an unknown debit is "reserved, not decided", and the credit side does have the code', () => {
    expect(ROLLBACK_REFUSAL_CODES).toContain('DEBIT_NOT_FOUND');
    expect(CREDIT_REFUSAL_CODES).toContain('DEBIT_ROLLED_BACK');
    expect(readDoc('WALLET-API.md')).toMatch(/Point ouvert — annulation d'un débit que le portefeuille ne connaît pas/);
  });

  it.fails('EC-31 — an OK answer that names another txId than the request should not be acceptable as a success', () => {
    // A crossed or forged answer: the request was `<betId>:debit`, the answer confirms another
    // movement. The schema cannot see the request; nothing in the contract (WalletClient,
    // WALLET-API.md §3.3) tells the connector to compare the two, and answers are not signed
    // (WALLET-API.md §7.6). Taken as a success, it is a bet without a debit.
    const request = WALLET_API_EXAMPLES.debit.request;
    const crossed = { outcome: 'OK', txId: 'some-other-bet:debit', balance: 12_000 };
    expect(crossed.txId).not.toBe(request.txId);
    expect(v.safeParse(WALLET_CALLS.debit.responseSchema, crossed).success).toBe(false);
  });

  it.fails('EC-23 — the wallet refusals of a debit should all have a player-facing code', () => {
    // PLAYER_NOT_FOUND refuses a debit but is not a code the player protocol knows; the mapping
    // (PLAYER_BLOCKED? INTERNAL_ERROR?) is left to J2-M3 (journal, Mariam).
    const playerFacing: readonly string[] = [...BET_REJECTION_CODES, ...ERROR_CODES];
    expect(DEBIT_REFUSAL_CODES.filter((code) => !playerFacing.includes(code))).toEqual([]);
  });

  it.todo('J2-S1 / J5-S3 — debit timeout at betting close: bet refused, rollback replayed until answered, no debit left standing (needs the simulated wallet)');
  it.todo('J2-S1 — double click: the same bet.place replayed, and two different requestId on one slot, give one debit');
  it.todo('J3-S1 — reconnection during a cashout: the player finds the bet CASHED in state.sync, including after the round has ended (gap EC-27)');
  it.todo('J2-S1 — cancel in the last milliseconds of BETTING: exactly one of {rollback, bet plays}, never both, never neither');
});
