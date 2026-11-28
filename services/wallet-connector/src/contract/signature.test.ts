import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { WALLET_API_EXAMPLES, WALLET_SIGNATURE_EXAMPLE_PARTS } from './examples.js';
import {
  WALLET_NONCE_PATTERN,
  WALLET_NONCE_RETENTION_MS,
  WALLET_SIGNATURE_HEADERS,
  WALLET_SIGNATURE_MAX_SKEW_MS,
  WALLET_SIGNATURE_MIN_SECRET_BYTES,
  buildWalletSigningString,
  generateWalletNonce,
  hashWalletBody,
  signWalletRequest,
  verifyWalletSignature,
} from './signature.js';
import type { SignWalletRequestInput, VerifyWalletSignatureInput } from './signature.js';

// Throw-away test keys, generated at each run. No key is ever stored in the repository.
const secret = randomBytes(WALLET_SIGNATURE_MIN_SECRET_BYTES);
const otherSecret = randomBytes(WALLET_SIGNATURE_MIN_SECRET_BYTES);

const encode = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));

const NOW_MS = WALLET_SIGNATURE_EXAMPLE_PARTS.timestampMs;
const body = encode(WALLET_API_EXAMPLES.debit.request);
const signInput: SignWalletRequestInput = { ...WALLET_SIGNATURE_EXAMPLE_PARTS, body, secret };

const verifyInput = (overrides: Partial<VerifyWalletSignatureInput> = {}): VerifyWalletSignatureInput => ({
  headers: signWalletRequest(signInput),
  method: signInput.method,
  requestTarget: signInput.requestTarget,
  body,
  resolveSecret: (keyId) => (keyId === signInput.keyId ? secret : null),
  nowMs: NOW_MS,
  ...overrides,
});

const INVALID = { ok: false, error: 'INVALID_SIGNATURE' };

describe('wallet request signature (SPEC §6: signed calls)', () => {
  it('gives the same signature for the same request and the same key', () => {
    const first = signWalletRequest(signInput);
    const second = signWalletRequest({ ...signInput, body: encode(WALLET_API_EXAMPLES.debit.request) });
    expect(second).toEqual(first);
    expect(first[WALLET_SIGNATURE_HEADERS.signature]).toMatch(/^v1=[0-9a-f]{64}$/);
    expect(first[WALLET_SIGNATURE_HEADERS.keyId]).toBe(signInput.keyId);
    expect(first[WALLET_SIGNATURE_HEADERS.timestamp]).toBe(String(signInput.timestampMs));
    expect(first[WALLET_SIGNATURE_HEADERS.nonce]).toBe(signInput.nonce);
  });

  it('accepts a request it signed', () => {
    expect(verifyWalletSignature(verifyInput())).toEqual({
      ok: true,
      value: { keyId: signInput.keyId, timestampMs: signInput.timestampMs, nonce: signInput.nonce },
    });
  });

  it('refuses the request when any single byte of the body is modified', () => {
    for (let index = 0; index < body.byteLength; index += 1) {
      const tampered = Uint8Array.from(body);
      tampered[index] = (tampered[index] ?? 0) ^ 0x01;
      expect(verifyWalletSignature(verifyInput({ body: tampered })), `byte ${index}`).toEqual(INVALID);
    }
  });

  it('refuses a body with one byte added or removed', () => {
    expect(verifyWalletSignature(verifyInput({ body: Uint8Array.from([...body, 0x20]) }))).toEqual(INVALID);
    expect(verifyWalletSignature(verifyInput({ body: body.slice(0, -1) }))).toEqual(INVALID);
    expect(verifyWalletSignature(verifyInput({ body: new Uint8Array() }))).toEqual(INVALID);
  });

  it('refuses a changed amount (500 -> 5000 XOF)', () => {
    const forged = encode({ ...WALLET_API_EXAMPLES.debit.request, amount: 5_000 });
    expect(verifyWalletSignature(verifyInput({ body: forged }))).toEqual(INVALID);
  });

  it('refuses a changed method or request target', () => {
    expect(verifyWalletSignature(verifyInput({ method: 'GET' }))).toEqual(INVALID);
    expect(verifyWalletSignature(verifyInput({ requestTarget: '/credit' }))).toEqual(INVALID);
    expect(verifyWalletSignature(verifyInput({ requestTarget: '/debit?x=1' }))).toEqual(INVALID);
  });

  it('refuses a changed timestamp, nonce or key id header', () => {
    const headers = signWalletRequest(signInput);
    const changed = [
      { ...headers, [WALLET_SIGNATURE_HEADERS.timestamp]: String(signInput.timestampMs + 1) },
      { ...headers, [WALLET_SIGNATURE_HEADERS.nonce]: `${signInput.nonce}x` },
      { ...headers, [WALLET_SIGNATURE_HEADERS.keyId]: 'another-key' },
    ];
    for (const tampered of changed) {
      expect(verifyWalletSignature(verifyInput({ headers: tampered, resolveSecret: () => secret }))).toEqual(INVALID);
    }
  });

  it('refuses every single-character change of the signature', () => {
    const headers = signWalletRequest(signInput);
    const signature = headers[WALLET_SIGNATURE_HEADERS.signature];
    for (let index = 3; index < signature.length; index += 1) {
      const replacement = signature[index] === '0' ? '1' : '0';
      const tampered = signature.slice(0, index) + replacement + signature.slice(index + 1);
      const result = verifyWalletSignature(verifyInput({ headers: { ...headers, [WALLET_SIGNATURE_HEADERS.signature]: tampered } }));
      expect(result, `char ${index}`).toEqual(INVALID);
    }
  });

  it('refuses a signature made with another key, an unknown key or a too short key', () => {
    const forged = signWalletRequest({ ...signInput, secret: otherSecret });
    expect(verifyWalletSignature(verifyInput({ headers: forged }))).toEqual(INVALID);
    expect(verifyWalletSignature(verifyInput({ resolveSecret: () => null }))).toEqual(INVALID);
    expect(verifyWalletSignature(verifyInput({ resolveSecret: () => secret.subarray(0, 16) }))).toEqual(INVALID);
  });

  it('refuses a missing or malformed header', () => {
    const headers = signWalletRequest(signInput);
    for (const name of Object.values(WALLET_SIGNATURE_HEADERS)) {
      expect(verifyWalletSignature(verifyInput({ headers: { ...headers, [name]: undefined } })), name).toEqual(INVALID);
      expect(verifyWalletSignature(verifyInput({ headers: { ...headers, [name]: '' } })), name).toEqual(INVALID);
    }
    const signature = headers[WALLET_SIGNATURE_HEADERS.signature];
    for (const malformed of [signature.slice(3), signature.toUpperCase(), `v2=${signature.slice(3)}`, `${signature}00`]) {
      expect(verifyWalletSignature(verifyInput({ headers: { ...headers, [WALLET_SIGNATURE_HEADERS.signature]: malformed } }))).toEqual(INVALID);
    }
  });

  it('gives different signatures for different nonces, timestamps and keys', () => {
    const signatureOf = (input: SignWalletRequestInput): string => signWalletRequest(input)[WALLET_SIGNATURE_HEADERS.signature];
    const reference = signatureOf(signInput);
    expect(signatureOf({ ...signInput, nonce: generateWalletNonce() })).not.toBe(reference);
    expect(signatureOf({ ...signInput, timestampMs: signInput.timestampMs + 1 })).not.toBe(reference);
    expect(signatureOf({ ...signInput, secret: otherSecret })).not.toBe(reference);
  });
});

describe('wallet signature replay protection', () => {
  it('accepts a timestamp at the edge of the window and refuses one beyond it', () => {
    const skew = WALLET_SIGNATURE_MAX_SKEW_MS;
    expect(verifyWalletSignature(verifyInput({ nowMs: NOW_MS + skew })).ok).toBe(true);
    expect(verifyWalletSignature(verifyInput({ nowMs: NOW_MS - skew })).ok).toBe(true);
    expect(verifyWalletSignature(verifyInput({ nowMs: NOW_MS + skew + 1 }))).toEqual({ ok: false, error: 'REQUEST_EXPIRED' });
    expect(verifyWalletSignature(verifyInput({ nowMs: NOW_MS - skew - 1 }))).toEqual({ ok: false, error: 'REQUEST_EXPIRED' });
  });

  it('honours a configured window', () => {
    expect(verifyWalletSignature(verifyInput({ nowMs: NOW_MS + 5_001, maxSkewMs: 5_000 }))).toEqual({ ok: false, error: 'REQUEST_EXPIRED' });
    expect(verifyWalletSignature(verifyInput({ nowMs: NOW_MS + 5_000, maxSkewMs: 5_000 })).ok).toBe(true);
  });

  it('reports a forged old request as INVALID_SIGNATURE, not as expired', () => {
    const forged = signWalletRequest({ ...signInput, secret: otherSecret });
    expect(verifyWalletSignature(verifyInput({ headers: forged, nowMs: NOW_MS + 3_600_000 }))).toEqual(INVALID);
  });

  it('returns the verified nonce so that the server can refuse a second use', () => {
    const result = verifyWalletSignature(verifyInput());
    expect(result.ok && result.value.nonce).toBe(signInput.nonce);
  });

  it('remembers a nonce longer than the request it protects stays acceptable (EC-37)', () => {
    // A request stamped T, first accepted when the verifier's clock reads T - skew, is still
    // inside its window until T + skew: the nonce memory must reach beyond that instant.
    const acceptedAtMs = NOW_MS - WALLET_SIGNATURE_MAX_SKEW_MS;
    const stillAcceptableUntilMs = NOW_MS + WALLET_SIGNATURE_MAX_SKEW_MS;
    expect(verifyWalletSignature(verifyInput({ nowMs: acceptedAtMs })).ok).toBe(true);
    expect(verifyWalletSignature(verifyInput({ nowMs: stillAcceptableUntilMs })).ok).toBe(true);
    expect(acceptedAtMs + WALLET_NONCE_RETENTION_MS).toBeGreaterThan(stillAcceptableUntilMs);
    expect(WALLET_NONCE_RETENTION_MS).toBe(90_000);
  });

  it('generates 128-bit nonces that match the nonce format and do not repeat', () => {
    const nonces = Array.from({ length: 1_000 }, () => generateWalletNonce());
    expect(new Set(nonces).size).toBe(nonces.length);
    for (const nonce of nonces) {
      expect(nonce).toMatch(WALLET_NONCE_PATTERN);
      expect(nonce).toHaveLength(22);
    }
  });
});

describe('wallet signing string', () => {
  it('is seven lines: version, key id, timestamp, nonce, method, target, body hash', () => {
    expect(buildWalletSigningString(signInput).split('\n')).toEqual([
      'v1',
      signInput.keyId,
      String(signInput.timestampMs),
      signInput.nonce,
      'POST',
      '/debit',
      hashWalletBody(body),
    ]);
  });

  it('hashes an absent body as the SHA-256 of the empty string', () => {
    expect(hashWalletBody(new Uint8Array())).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('refuses to sign a part that could forge another line, or a malformed part', () => {
    const malformed: Partial<SignWalletRequestInput>[] = [
      { requestTarget: '/debit\nPOST' },
      { requestTarget: 'debit' },
      { requestTarget: '/debit x' },
      { method: 'post' },
      { method: 'POST\n/credit' },
      { keyId: 'key\nid' },
      { keyId: '' },
      { nonce: 'short' },
      { nonce: `${signInput.nonce}\n` },
      { timestampMs: 0 },
      { timestampMs: -1 },
      { timestampMs: 1.5 },
      { timestampMs: Number.NaN },
    ];
    for (const part of malformed) {
      expect(() => signWalletRequest({ ...signInput, ...part }), JSON.stringify(part)).toThrow(RangeError);
    }
  });

  it('refuses to sign with a secret shorter than 256 bits, without echoing it', () => {
    const shortSecret = randomBytes(WALLET_SIGNATURE_MIN_SECRET_BYTES - 1);
    let message = '';
    try {
      signWalletRequest({ ...signInput, secret: shortSecret });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('at least 32 bytes');
    expect(message).not.toContain(shortSecret.toString('hex'));
    expect(message).not.toContain(shortSecret.toString('base64'));
  });
});
