import { createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { validate } from '../../shared/validation.js';
import { looksLikeSimulatedSessionToken, verifiedSessionSchema } from '../session-admission.js';
import { SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE, SIMULATED_SESSION_TOKEN_EXAMPLE } from './examples.js';
import { SIMULATED_PLATFORM_DEV_KEY } from './platform.js';
import {
  SIMULATED_SESSION_TOKEN_CLAIM_ORDER,
  SIMULATED_SESSION_TOKEN_MAX_LENGTH,
  SIMULATED_SESSION_TOKEN_TIMES,
  assembleSimulatedSessionToken,
  buildSimulatedSessionTokenSigningText,
  judgeSimulatedSessionTokenTimes,
  parseUnverifiedSimulatedSessionToken,
  simulatedSessionTokenClaimsSchema,
  toVerifiedSession,
} from './session-token.js';
import type { SimulatedSessionTokenClaims } from './session-token.js';

// D-096 — the simulated session token. The package holds no cryptography; this TEST signs with
// node:crypto, as the simulated platform will, to fix the reference token both sides must agree on.

const claims = SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE;
const sign = (signingText: string, secret: string = SIMULATED_PLATFORM_DEV_KEY.secret): string =>
  createHmac('sha256', Buffer.from(secret, 'utf8')).update(signingText, 'ascii').digest('hex');
const issue = (value: SimulatedSessionTokenClaims): string => {
  const signingText = buildSimulatedSessionTokenSigningText(value);
  return assembleSimulatedSessionToken(signingText, sign(signingText));
};
const encode = (value: unknown): string => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

describe('D-096 — form of the simulated token', () => {
  it('REFERENCE VECTOR: the example claims signed with the development key give exactly the example token', () => {
    expect(issue(claims)).toBe(SIMULATED_SESSION_TOKEN_EXAMPLE);
  });

  it('is three parts, starts with the simulation prefix, and stays within what POST /session/validate accepts (4 096)', () => {
    const parts = SIMULATED_SESSION_TOKEN_EXAMPLE.split('.');
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe('shsim1');
    expect(looksLikeSimulatedSessionToken(SIMULATED_SESSION_TOKEN_EXAMPLE)).toBe(true);
    expect(SIMULATED_SESSION_TOKEN_EXAMPLE).toMatch(/^[A-Za-z0-9_.-]+$/);
    expect(SIMULATED_SESSION_TOKEN_MAX_LENGTH).toBeLessThanOrEqual(4_096);
    expect(SIMULATED_SESSION_TOKEN_EXAMPLE.length).toBeLessThan(SIMULATED_SESSION_TOKEN_MAX_LENGTH);
  });

  it('the payload is the JSON of the claims, in the fixed order, readable by anyone: it hides nothing', () => {
    const payload = SIMULATED_SESSION_TOKEN_EXAMPLE.split('.')[1] ?? '';
    const text = Buffer.from(payload, 'base64url').toString('utf8');
    expect(JSON.parse(text)).toEqual(claims);
    expect(Object.keys(JSON.parse(text) as object)).toEqual([...SIMULATED_SESSION_TOKEN_CLAIM_ORDER]);
    expect([...SIMULATED_SESSION_TOKEN_CLAIM_ORDER].sort()).toEqual(Object.keys(simulatedSessionTokenClaimsSchema.entries).sort());
  });

  it('carries the five things asked of it — player, shown name, currency, expiry, session — plus issuer, key and issue time', () => {
    expect([...SIMULATED_SESSION_TOKEN_CLAIM_ORDER].sort()).toEqual(
      ['currency', 'displayName', 'expiresAtMs', 'issuedAtMs', 'issuer', 'keyId', 'playerId', 'sessionId'].sort(),
    );
  });

  it('the order of the keys given by the caller does not change the text to sign', () => {
    const shuffled = Object.fromEntries(Object.entries(claims).reverse()) as unknown as SimulatedSessionTokenClaims;
    expect(buildSimulatedSessionTokenSigningText(shuffled)).toBe(buildSimulatedSessionTokenSigningText(claims));
  });

  it('a display name with accents survives the round trip', () => {
    const accented = { ...claims, displayName: 'Aïssatou Ñ 莉' };
    const parsed = parseUnverifiedSimulatedSessionToken(issue(accented));
    expect(parsed.ok && parsed.value.claims.displayName).toBe('Aïssatou Ñ 莉');
  });
});

describe('D-096 — claims', () => {
  it('requires each claim and refuses an unknown one', () => {
    expect(validate(simulatedSessionTokenClaimsSchema, claims).ok).toBe(true);
    for (const field of Object.keys(claims)) {
      const { [field as keyof typeof claims]: _removed, ...rest } = claims;
      expect(validate(simulatedSessionTokenClaimsSchema, rest).ok, field).toBe(false);
    }
    expect(validate(simulatedSessionTokenClaimsSchema, { ...claims, limits: {} }).ok).toBe(false);
    expect(validate(simulatedSessionTokenClaimsSchema, { ...claims, balance: 5_000_000 }).ok).toBe(false);
  });

  it('refuses another issuer, a key that is not a simulation key, another currency, an expiry not after the issue', () => {
    expect(validate(simulatedSessionTokenClaimsSchema, { ...claims, issuer: 'bet360' }).ok).toBe(false);
    expect(validate(simulatedSessionTokenClaimsSchema, { ...claims, keyId: 'bet360-prod-1' }).ok).toBe(false);
    expect(validate(simulatedSessionTokenClaimsSchema, { ...claims, currency: 'EUR' }).ok).toBe(false);
    expect(validate(simulatedSessionTokenClaimsSchema, { ...claims, expiresAtMs: claims.issuedAtMs }).ok).toBe(false);
    expect(() => buildSimulatedSessionTokenSigningText({ ...claims, keyId: 'bet360-prod-1' })).toThrow(RangeError);
  });

  it('an error on the claims names the faulty claim and quotes no value', () => {
    let message = '';
    try {
      buildSimulatedSessionTokenSigningText({ ...claims, displayName: ' secret-looking-value ' });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('displayName');
    expect(message).not.toContain('secret-looking-value');
  });
});

describe('D-096 — reading a token: shape first, and nothing is believed before the signature', () => {
  it('reads the example and gives back what the signature must cover', () => {
    const parsed = parseUnverifiedSimulatedSessionToken(SIMULATED_SESSION_TOKEN_EXAMPLE);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.claims).toEqual(claims);
    expect(`${parsed.value.signingText}.${parsed.value.signatureHex}`).toBe(SIMULATED_SESSION_TOKEN_EXAMPLE);
    expect(sign(parsed.value.signingText)).toBe(parsed.value.signatureHex);
  });

  it('a token with a wrong signature still PARSES: the signature is the caller\'s check (step 3)', () => {
    const signingText = buildSimulatedSessionTokenSigningText({ ...claims, playerId: 'sim-someone-else' });
    const forged = assembleSimulatedSessionToken(signingText, '0'.repeat(64));
    const parsed = parseUnverifiedSimulatedSessionToken(forged);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(sign(parsed.value.signingText)).not.toBe(parsed.value.signatureHex);
  });

  it('a token signed with another secret does not carry the expected signature', () => {
    const signingText = buildSimulatedSessionTokenSigningText(claims);
    expect(sign(signingText, 'dev-only-not-a-secret:another-key')).not.toBe(sign(signingText));
  });

  it('changing one claim changes the text to sign', () => {
    const base = buildSimulatedSessionTokenSigningText(claims);
    const variants: SimulatedSessionTokenClaims[] = [
      { ...claims, playerId: 'sim-other' },
      { ...claims, displayName: 'Jon D0' },
      { ...claims, sessionId: 'sim-session-0002' },
      { ...claims, issuedAtMs: claims.issuedAtMs + 1 },
      { ...claims, expiresAtMs: claims.expiresAtMs + 1 },
      { ...claims, keyId: 'dev-sim-bet360-2' },
    ];
    expect(new Set([base, ...variants.map(buildSimulatedSessionTokenSigningText)]).size).toBe(variants.length + 1);
  });

  it('says a token is missing when there is none', () => {
    for (const token of ['', undefined, null, 42, {}]) {
      expect(parseUnverifiedSimulatedSessionToken(token)).toEqual({ ok: false, error: 'TOKEN_MISSING' });
    }
  });

  it('refuses every malformed token without throwing', () => {
    const [prefix = '', payload = '', signature = ''] = SIMULATED_SESSION_TOKEN_EXAMPLE.split('.');
    const malformed = [
      'not-a-token',
      `${prefix}.${payload}`,
      `${prefix}.${payload}.${signature}.extra`,
      `shsim2.${payload}.${signature}`,
      `${prefix}.${payload}.${signature.toUpperCase()}`,
      `${prefix}.${payload}.${signature.slice(1)}`,
      `${prefix}.${payload}=.${signature}`,
      `${prefix}..${signature}`,
      `${prefix}.${encode('a string')}.${signature}`,
      `${prefix}.${encode({ ...claims, admin: true })}.${signature}`,
      `${prefix}.${encode({ ...claims, issuer: 'bet360' })}.${signature}`,
      `${prefix}.${encode({ ...claims, keyId: 'bet360-prod-1' })}.${signature}`,
      `${prefix}.${Buffer.from('{not json', 'utf8').toString('base64url')}.${signature}`,
      `${prefix}.${Buffer.from([0xff, 0xfe, 0xfd]).toString('base64url')}.${signature}`,
      // Same claims, other text (keys in another order, white space): one content, one token.
      `${prefix}.${encode(Object.fromEntries(Object.entries(claims).reverse()))}.${signature}`,
      `${prefix}.${Buffer.from(JSON.stringify(claims, null, 1), 'utf8').toString('base64url')}.${signature}`,
      `${prefix}.${'A'.repeat(SIMULATED_SESSION_TOKEN_MAX_LENGTH)}.${signature}`,
      ` ${SIMULATED_SESSION_TOKEN_EXAMPLE}`,
      `${SIMULATED_SESSION_TOKEN_EXAMPLE}\n`,
    ];
    for (const token of malformed) {
      expect(parseUnverifiedSimulatedSessionToken(token), token.slice(0, 60)).toEqual({ ok: false, error: 'TOKEN_MALFORMED' });
    }
  });

  it('refuses to assemble a token with a malformed signature', () => {
    const signingText = buildSimulatedSessionTokenSigningText(claims);
    expect(() => assembleSimulatedSessionToken(signingText, 'abc')).toThrow(RangeError);
    expect(() => assembleSimulatedSessionToken(signingText, 'G'.repeat(64))).toThrow(RangeError);
  });
});

describe('D-096 — life of a token', () => {
  const { issuedAtMs, expiresAtMs } = claims;

  it('lives five minutes by default, an hour at most', () => {
    expect(SIMULATED_SESSION_TOKEN_TIMES.defaultLifeMs).toBe(300_000);
    expect(expiresAtMs - issuedAtMs).toBe(SIMULATED_SESSION_TOKEN_TIMES.defaultLifeMs);
    expect(SIMULATED_SESSION_TOKEN_TIMES.maxLifeMs).toBe(3_600_000);
    expect(SIMULATED_SESSION_TOKEN_TIMES.minLifeMs).toBeLessThanOrEqual(SIMULATED_SESSION_TOKEN_TIMES.defaultLifeMs);
  });

  it('opens a connection from its issue to the millisecond before its expiry', () => {
    expect(judgeSimulatedSessionTokenTimes(claims, issuedAtMs)).toBeNull();
    expect(judgeSimulatedSessionTokenTimes(claims, expiresAtMs - 1)).toBeNull();
    expect(judgeSimulatedSessionTokenTimes(claims, expiresAtMs)).toBe('TOKEN_EXPIRED');
    expect(judgeSimulatedSessionTokenTimes(claims, expiresAtMs + 86_400_000)).toBe('TOKEN_EXPIRED');
  });

  it('tolerates a gateway clock five seconds behind the platform, not more', () => {
    expect(judgeSimulatedSessionTokenTimes(claims, issuedAtMs - 5_000)).toBeNull();
    expect(judgeSimulatedSessionTokenTimes(claims, issuedAtMs - 5_001)).toBe('TOKEN_NOT_YET_VALID');
  });

  it('refuses a token that claims a life longer than an hour, even inside that life', () => {
    const long = { issuedAtMs, expiresAtMs: issuedAtMs + SIMULATED_SESSION_TOKEN_TIMES.maxLifeMs + 1 };
    expect(judgeSimulatedSessionTokenTimes(long, issuedAtMs + 1)).toBe('TOKEN_LIFE_TOO_LONG');
    expect(judgeSimulatedSessionTokenTimes({ issuedAtMs, expiresAtMs: issuedAtMs + SIMULATED_SESSION_TOKEN_TIMES.maxLifeMs }, issuedAtMs + 1)).toBeNull();
  });
});

describe('D-096 — what the gateway keeps', () => {
  it('a verified session: six facts, neither the key nor the issuer nor the token', () => {
    const session = toVerifiedSession(claims);
    expect(validate(verifiedSessionSchema, session).ok).toBe(true);
    expect(Object.keys(session).sort()).toEqual(['currency', 'displayName', 'expiresAtMs', 'issuedAtMs', 'playerId', 'sessionId']);
    expect(JSON.stringify(session)).not.toContain('dev-sim');
  });
});
