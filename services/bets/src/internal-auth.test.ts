import { createHash, createHmac } from 'node:crypto';

import { INTERNAL_AUTH_HEADERS, INTERNAL_AUTH_MAX_SKEW_MS, INTERNAL_AUTH_NONCE_RETENTION_MS, INTERNAL_AUTH_SCHEME } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import type { InternalAuthKey, InternalCallToVerify } from './internal-auth.js';
import { InternalCallVerifier, signInternalCall } from './internal-auth.js';

// D-093: verification of the signature of the calls received by the bets service, against the
// contract `@shivala/protocol` `internal-auth.ts`. Fictitious secrets.

const PLACE = '/internal/v1/bets/place';
const STATE = '/internal/v1/players/state';
const GATEWAY: InternalAuthKey = { keyId: 'gateway-1', secret: new TextEncoder().encode('fictitious-gateway-secret-0123456789abcdef'), caller: 'gateway', routes: [PLACE, STATE] };
const OPS: InternalAuthKey = { keyId: 'ops-1', secret: new TextEncoder().encode('fictitious-operations-secret-0123456789abc'), caller: 'operations', routes: ['/ops/v1/measures'] };
const NOW = 1_796_200_000_000;
const BODY = new TextEncoder().encode('{"playerId":"sim-jon-do"}');

function setup() {
  let now = NOW;
  const verifier = new InternalCallVerifier({ keys: [GATEWAY, OPS], nowMs: () => now });
  let nonces = 0;
  const call = (overrides: Partial<{ key: InternalAuthKey; method: string; target: string; body: Uint8Array; timestampMs: number; nonce: string }> = {}): InternalCallToVerify => {
    const key = overrides.key ?? GATEWAY;
    const method = overrides.method ?? 'POST';
    const target = overrides.target ?? STATE;
    const body = overrides.body ?? BODY;
    nonces += 1;
    return { headers: signInternalCall({ keyId: key.keyId, secret: key.secret, method, target, body, timestampMs: overrides.timestampMs ?? now, nonce: overrides.nonce ?? `nonce-${String(nonces).padStart(16, '0')}` }), method, target, body };
  };
  return { verifier, call, advance: (ms: number) => void (now += ms) };
}

describe('authentication of the internal calls, called side (D-093)', () => {
  it('the signature is the HMAC-SHA256 of the seven lines of the contract, written by hand here: scheme, key, timestamp, nonce, method, target, SHA-256 of the body', () => {
    const headers = signInternalCall({ keyId: 'gateway-1', secret: GATEWAY.secret, method: 'POST', target: STATE, body: BODY, timestampMs: NOW, nonce: 'abcdefghijklmnop' });
    const text = [INTERNAL_AUTH_SCHEME, 'gateway-1', String(NOW), 'abcdefghijklmnop', 'POST', STATE, createHash('sha256').update(BODY).digest('hex')].join('\n');
    expect(headers).toEqual({
      [INTERNAL_AUTH_HEADERS.keyId]: 'gateway-1',
      [INTERNAL_AUTH_HEADERS.timestamp]: String(NOW),
      [INTERNAL_AUTH_HEADERS.nonce]: 'abcdefghijklmnop',
      [INTERNAL_AUTH_HEADERS.signature]: `v1=${createHmac('sha256', GATEWAY.secret).update(text, 'utf8').digest('hex')}`,
    });
  });

  it('accepts a signed call and says who called', () => {
    const { verifier, call } = setup();
    expect(verifier.verify(call())).toEqual({ ok: true, keyId: 'gateway-1', caller: 'gateway' });
    expect(verifier.verify(call({ key: OPS, method: 'GET', target: '/ops/v1/measures', body: new Uint8Array(0) }))).toEqual({ ok: true, keyId: 'ops-1', caller: 'operations' });
  });

  it('refuses a call without the four headers, with one of them twice, or malformed', () => {
    const { verifier, call } = setup();
    for (const name of Object.values(INTERNAL_AUTH_HEADERS)) {
      const signed = call();
      expect(verifier.verify({ ...signed, headers: { ...signed.headers, [name]: undefined } }), name).toEqual({ ok: false, reason: 'HEADER_MISSING_OR_MALFORMED' });
      const twice = call();
      expect(verifier.verify({ ...twice, headers: { ...twice.headers, [name]: [String(twice.headers[name]), String(twice.headers[name])] } }), name).toEqual({ ok: false, reason: 'HEADER_MISSING_OR_MALFORMED' });
    }
    const signed = call();
    expect(verifier.verify({ ...signed, headers: { ...signed.headers, [INTERNAL_AUTH_HEADERS.timestamp]: '12.5' } })).toEqual({ ok: false, reason: 'HEADER_MISSING_OR_MALFORMED' });
    expect(verifier.verify({ ...signed, headers: { ...signed.headers, [INTERNAL_AUTH_HEADERS.signature]: 'v1=XYZ' } })).toEqual({ ok: false, reason: 'HEADER_MISSING_OR_MALFORMED' });
    expect(verifier.verify({ ...signed, headers: { ...signed.headers, [INTERNAL_AUTH_HEADERS.nonce]: 'short' } })).toEqual({ ok: false, reason: 'HEADER_MISSING_OR_MALFORMED' });
  });

  it('refuses an unknown key', () => {
    const { verifier, call } = setup();
    expect(verifier.verify(call({ key: { ...GATEWAY, keyId: 'gateway-9' } }))).toEqual({ ok: false, reason: 'KEY_UNKNOWN' });
  });

  it('refuses a signature that does not bind this very call: another secret, one character changed, another body, method, target, timestamp or nonce', () => {
    const { verifier, call } = setup();
    const wrong = { ok: false, reason: 'SIGNATURE_INVALID' };
    expect(verifier.verify(call({ key: { ...GATEWAY, secret: OPS.secret } }))).toEqual(wrong);
    const signed = call();
    const signature = String(signed.headers[INTERNAL_AUTH_HEADERS.signature]);
    const flipped = `${signature.slice(0, -1)}${signature.endsWith('0') ? '1' : '0'}`;
    expect(verifier.verify({ ...signed, headers: { ...signed.headers, [INTERNAL_AUTH_HEADERS.signature]: flipped } })).toEqual(wrong);
    expect(verifier.verify({ ...call(), body: new TextEncoder().encode('{"playerId":"sim-jon-dO"}') })).toEqual(wrong);
    expect(verifier.verify({ ...call(), method: 'PUT' })).toEqual(wrong);
    expect(verifier.verify({ ...call(), target: PLACE })).toEqual(wrong);
    expect(verifier.verify({ ...call(), target: `${STATE}?x=1` })).toEqual(wrong);
    const other = call();
    expect(verifier.verify({ ...other, headers: { ...other.headers, [INTERNAL_AUTH_HEADERS.timestamp]: String(NOW + 1) } })).toEqual(wrong);
    expect(verifier.verify({ ...other, headers: { ...other.headers, [INTERNAL_AUTH_HEADERS.nonce]: 'another-nonce-0000001' } })).toEqual(wrong);
    // A signature of the WALLET contract (first line `v1`) is not a signature of this one.
    const walletText = ['v1', 'gateway-1', String(NOW), 'abcdefghijklmnop', 'POST', STATE, createHash('sha256').update(BODY).digest('hex')].join('\n');
    const walletSigned = { ...call({ nonce: 'abcdefghijklmnop' }) };
    expect(verifier.verify({ ...walletSigned, headers: { ...walletSigned.headers, [INTERNAL_AUTH_HEADERS.signature]: `v1=${createHmac('sha256', GATEWAY.secret).update(walletText, 'utf8').digest('hex')}` } })).toEqual(wrong);
  });

  it('accepts a timestamp at the edge of the window and refuses one millisecond beyond, in the past and in the future', () => {
    const { verifier, call } = setup();
    expect(verifier.verify(call({ timestampMs: NOW - INTERNAL_AUTH_MAX_SKEW_MS }))).toMatchObject({ ok: true });
    expect(verifier.verify(call({ timestampMs: NOW + INTERNAL_AUTH_MAX_SKEW_MS }))).toMatchObject({ ok: true });
    expect(verifier.verify(call({ timestampMs: NOW - INTERNAL_AUTH_MAX_SKEW_MS - 1 }))).toEqual({ ok: false, reason: 'TIMESTAMP_OUT_OF_WINDOW' });
    expect(verifier.verify(call({ timestampMs: NOW + INTERNAL_AUTH_MAX_SKEW_MS + 1 }))).toEqual({ ok: false, reason: 'TIMESTAMP_OUT_OF_WINDOW' });
  });

  it('refuses the same call presented twice (same key, same nonce), and forgets a nonce only once its call is expired anyway', () => {
    const { verifier, call, advance } = setup();
    const signed = call({ nonce: 'single-use-nonce-0001' });
    expect(verifier.verify(signed)).toMatchObject({ ok: true });
    expect(verifier.verify(signed)).toEqual({ ok: false, reason: 'NONCE_REPLAYED' });
    advance(INTERNAL_AUTH_MAX_SKEW_MS);
    expect(verifier.verify(signed)).toEqual({ ok: false, reason: 'NONCE_REPLAYED' });
    // After the retention the pair is forgotten, and the call is refused by its timestamp.
    advance(INTERNAL_AUTH_NONCE_RETENTION_MS);
    expect(verifier.verify(call())).toMatchObject({ ok: true });
    expect(verifier.rememberedNonces).toBe(1);
    expect(verifier.verify(signed)).toEqual({ ok: false, reason: 'TIMESTAMP_OUT_OF_WINDOW' });
    // The same nonce under ANOTHER key is another pair.
    expect(verifier.verify(call({ key: OPS, method: 'GET', target: '/ops/v1/measures', body: new Uint8Array(0), nonce: 'shared-nonce-00000001' }))).toMatchObject({ ok: true });
    expect(verifier.verify(call({ nonce: 'shared-nonce-00000001' }))).toMatchObject({ ok: true });
  });

  it('a refused call does not burn its nonce: a call refused for its signature can be sent again, signed properly', () => {
    const { verifier, call } = setup();
    const signed = call({ nonce: 'nonce-used-twice-0001' });
    expect(verifier.verify({ ...signed, method: 'PUT' })).toEqual({ ok: false, reason: 'SIGNATURE_INVALID' });
    expect(verifier.verify(signed)).toMatchObject({ ok: true });
  });

  it('a key only opens its own routes: the gateway cannot call operations, operations cannot place a bet', () => {
    const { verifier, call } = setup();
    expect(verifier.verify(call({ method: 'GET', target: '/ops/v1/measures', body: new Uint8Array(0) }))).toEqual({ ok: false, reason: 'ROUTE_NOT_ALLOWED' });
    expect(verifier.verify(call({ key: OPS, target: PLACE }))).toEqual({ ok: false, reason: 'ROUTE_NOT_ALLOWED' });
  });

  it('refuses to be built without a key, with a short secret or with the same key twice', () => {
    expect(() => new InternalCallVerifier({ keys: [] })).toThrow(RangeError);
    expect(() => new InternalCallVerifier({ keys: [{ ...GATEWAY, secret: new Uint8Array(31) }] })).toThrow(RangeError);
    expect(() => new InternalCallVerifier({ keys: [GATEWAY, GATEWAY] })).toThrow(RangeError);
    expect(() => signInternalCall({ keyId: 'k', secret: new Uint8Array(8), method: 'POST', target: '/', body: new Uint8Array(0) })).toThrow(RangeError);
  });
});
