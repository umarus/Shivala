import { describe, expect, it } from 'vitest';

import { BETS_INTERNAL_API } from './bets-api.js';
import {
  INTERNAL_AUTH_HEADERS,
  INTERNAL_AUTH_KEY_ID_PATTERN,
  INTERNAL_AUTH_MAX_SKEW_MS,
  INTERNAL_AUTH_MIN_SECRET_BYTES,
  INTERNAL_AUTH_NONCE_PATTERN,
  INTERNAL_AUTH_NONCE_RETENTION_MS,
  INTERNAL_AUTH_SCHEME,
  INTERNAL_AUTH_SIGNATURE_PATTERN,
  INTERNAL_AUTH_SIGNATURE_PREFIX,
  buildInternalSigningText,
} from './internal-auth.js';
import type { InternalCallSignedParts } from './internal-auth.js';

// D-093 (D-060 point 2): authentication of the calls between our own services.

const EMPTY_BODY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

const parts: InternalCallSignedParts = {
  keyId: 'gateway-2026-12',
  timestampMs: 1_795_000_000_000,
  nonce: 'q3J5kZ0mXv8sT1yB4nA7cw',
  method: 'POST',
  target: BETS_INTERNAL_API.placeBet.path,
  bodySha256Hex: EMPTY_BODY_SHA256,
};

describe('D-093 — headers and constants of an authenticated internal call', () => {
  it('names four headers of its own, none of them a header of the wallet contract', () => {
    const names = Object.values(INTERNAL_AUTH_HEADERS);
    expect(names).toEqual(['x-shivala-key-id', 'x-shivala-timestamp', 'x-shivala-nonce', 'x-shivala-signature']);
    expect(new Set(names).size).toBe(4);
    for (const name of names) {
      expect(name).toBe(name.toLowerCase());
      expect(name.startsWith('x-game-')).toBe(false);
    }
  });

  it('remembers a nonce longer than a call stays acceptable, and asks for a 256-bit secret', () => {
    expect(INTERNAL_AUTH_MAX_SKEW_MS).toBe(30_000);
    expect(INTERNAL_AUTH_NONCE_RETENTION_MS).toBeGreaterThan(2 * INTERNAL_AUTH_MAX_SKEW_MS);
    expect(INTERNAL_AUTH_MIN_SECRET_BYTES).toBe(32);
  });

  it('a signature is the prefix and 64 lower-case hexadecimal characters', () => {
    expect(INTERNAL_AUTH_SIGNATURE_PATTERN.test(`${INTERNAL_AUTH_SIGNATURE_PREFIX}${'a'.repeat(64)}`)).toBe(true);
    expect(INTERNAL_AUTH_SIGNATURE_PATTERN.test('a'.repeat(64))).toBe(false);
    expect(INTERNAL_AUTH_SIGNATURE_PATTERN.test(`v1=${'A'.repeat(64)}`)).toBe(false);
    expect(INTERNAL_AUTH_SIGNATURE_PATTERN.test(`v1=${'a'.repeat(63)}`)).toBe(false);
  });

  it('key identifiers and nonces are short, without space nor line break', () => {
    expect(INTERNAL_AUTH_KEY_ID_PATTERN.test('gateway-2026-12')).toBe(true);
    expect(INTERNAL_AUTH_KEY_ID_PATTERN.test('gateway 1')).toBe(false);
    expect(INTERNAL_AUTH_KEY_ID_PATTERN.test('')).toBe(false);
    expect(INTERNAL_AUTH_NONCE_PATTERN.test('q3J5kZ0mXv8sT1yB4nA7cw')).toBe(true);
    expect(INTERNAL_AUTH_NONCE_PATTERN.test('short')).toBe(false);
  });
});

describe('D-093 — the text to sign', () => {
  it('is seven lines, the scheme first, without a final line break', () => {
    expect(buildInternalSigningText(parts)).toBe(
      ['shivala-internal-v1', 'gateway-2026-12', '1795000000000', 'q3J5kZ0mXv8sT1yB4nA7cw', 'POST', '/internal/v1/bets/place', EMPTY_BODY_SHA256].join('\n'),
    );
    expect(INTERNAL_AUTH_SCHEME).toBe('shivala-internal-v1');
  });

  it('cannot be mistaken for the text of a wallet signature, whose first line is "v1"', () => {
    expect(buildInternalSigningText(parts).split('\n')[0]).not.toBe('v1');
  });

  it('changes with each part: the caller, the instant, the nonce, the method, the route, the body', () => {
    const texts = new Set([
      buildInternalSigningText(parts),
      buildInternalSigningText({ ...parts, keyId: 'support-2026-12' }),
      buildInternalSigningText({ ...parts, timestampMs: parts.timestampMs + 1 }),
      buildInternalSigningText({ ...parts, nonce: 'AAAAAAAAAAAAAAAAAAAAAA' }),
      buildInternalSigningText({ ...parts, method: 'GET' }),
      buildInternalSigningText({ ...parts, target: BETS_INTERNAL_API.cancelBet.path }),
      buildInternalSigningText({ ...parts, bodySha256Hex: 'b'.repeat(64) }),
    ]);
    expect(texts.size).toBe(7);
  });

  it('signs the target exactly as sent, query included', () => {
    expect(buildInternalSigningText({ ...parts, target: '/internal/v1/x?playerId=player-1001' }).split('\n')[5]).toBe('/internal/v1/x?playerId=player-1001');
  });

  it('refuses a part that is malformed or could hold a line break, without quoting it', () => {
    const malformed: readonly Partial<InternalCallSignedParts>[] = [
      { keyId: 'a\nb' },
      { keyId: '' },
      { timestampMs: -1 },
      { timestampMs: 1.5 },
      { timestampMs: Number.NaN },
      { nonce: 'short' },
      { nonce: 'q3J5kZ0mXv8sT1yB\nA7cw' },
      { method: 'post' },
      { method: 'POST\n' },
      { target: 'internal/v1/bets/place' },
      { target: '/a b' },
      { target: '/a\nb' },
      { bodySha256Hex: 'zz' },
      { bodySha256Hex: 'A'.repeat(64) },
    ];
    for (const override of malformed) {
      let message = '';
      try {
        buildInternalSigningText({ ...parts, ...override });
      } catch (error) {
        expect(error).toBeInstanceOf(RangeError);
        message = error instanceof Error ? error.message : '';
      }
      expect(message, JSON.stringify(override)).toMatch(/^internal call: /);
      for (const value of Object.values(override)) {
        if (typeof value === 'string' && value.length > 2) expect(message).not.toContain(value);
      }
    }
  });
});
