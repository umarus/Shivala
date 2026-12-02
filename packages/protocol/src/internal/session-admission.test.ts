import { describe, expect, it } from 'vitest';

import { OPERATIONAL_ALERTS, OPERATIONAL_ALERT_CODES } from '../shared/alerts.js';
import { validate } from '../shared/validation.js';
import * as root from '../index.js';
import { SESSION_HOLDER_EXAMPLE } from './examples.js';
import {
  DEVELOPMENT_NODE_ENVS,
  DEVELOPMENT_SECRET_MARKER,
  INTEGRATION_MODES,
  INTEGRATION_MODE_ENV,
  SESSION_REFUSAL_REASONS,
  SIMULATED_SESSION_TOKEN_PREFIX,
  displayNameSchema,
  isDevelopmentEnvironment,
  isDevelopmentSecret,
  isSimulationKeyId,
  looksLikeSimulatedSessionToken,
  resolveIntegrationMode,
  sessionMayReplaceHolder,
  verifiedSessionSchema,
} from './session-admission.js';

// D-096, D-097: what the gateway knows of a session, and how a service refuses the simulation.

const SESSION = {
  playerId: 'player-1001',
  displayName: 'Awa K.',
  currency: 'XOF',
  sessionId: 'b360-sess-77',
  issuedAtMs: 1_796_200_000_000,
  expiresAtMs: 1_796_200_300_000,
} as const;

describe('D-096 — the verified session', () => {
  it('accepts a session and requires each of its six facts', () => {
    expect(validate(verifiedSessionSchema, SESSION).ok).toBe(true);
    for (const field of Object.keys(SESSION)) {
      const { [field as keyof typeof SESSION]: _removed, ...rest } = SESSION;
      expect(validate(verifiedSessionSchema, rest).ok, field).toBe(false);
    }
    expect(Object.keys(SESSION).sort()).toEqual(['currency', 'displayName', 'expiresAtMs', 'issuedAtMs', 'playerId', 'sessionId']);
  });

  it('is strict: neither the token nor a limit nor a balance travels with it', () => {
    for (const extra of ['token', 'limits', 'balance', 'keyId', 'issuer']) {
      expect(validate(verifiedSessionSchema, { ...SESSION, [extra]: 'x' }).ok, extra).toBe(false);
    }
  });

  it('refuses another currency, a token that expires before it is issued, and a session identifier that is not opaque', () => {
    expect(validate(verifiedSessionSchema, { ...SESSION, currency: 'EUR' }).ok).toBe(false);
    expect(validate(verifiedSessionSchema, { ...SESSION, expiresAtMs: SESSION.issuedAtMs }).ok).toBe(false);
    expect(validate(verifiedSessionSchema, { ...SESSION, expiresAtMs: SESSION.issuedAtMs - 1 }).ok).toBe(false);
    for (const sessionId of ['', 'a.b', 'a:b', 'a b', 'x'.repeat(65)]) {
      expect(validate(verifiedSessionSchema, { ...SESSION, sessionId }).ok, sessionId).toBe(false);
    }
  });

  it('a display name is 1 to 32 characters, accents allowed, no control character, no space at either end', () => {
    for (const name of ['Jon Do', 'Aïssatou', 'K', 'x'.repeat(32), '莉']) {
      expect(validate(displayNameSchema, name).ok, name).toBe(true);
    }
    for (const name of ['', ' Jon', 'Jon ', 'Jon\nDo', 'Jon\u0000', 'Jon Do', 'x'.repeat(33), 7, null]) {
      expect(validate(displayNameSchema, name).ok, JSON.stringify(name)).toBe(false);
    }
  });

  it('names the reasons of a refusal once each; none is an error code shown to a player', () => {
    expect(new Set(SESSION_REFUSAL_REASONS).size).toBe(SESSION_REFUSAL_REASONS.length);
    expect(SESSION_REFUSAL_REASONS).toContain('SIMULATED_TOKEN_FORBIDDEN');
    expect(SESSION_REFUSAL_REASONS).toContain('TOKEN_OLDER_THAN_SESSION');
    expect(SESSION_REFUSAL_REASONS).toContain('SESSION_ANSWER_MISMATCH');
    const shown: readonly string[] = root.ERROR_CODES;
    expect(SESSION_REFUSAL_REASONS.filter((reason) => shown.includes(reason))).toEqual([]);
  });
});

describe('D-096 — EC-36, second half: a token issued before the current session cannot replace it', () => {
  const holder = { playerId: SESSION.playerId, openedAtMs: 1_796_200_010_000 };

  it('any token opens the first session of an account', () => {
    expect(sessionMayReplaceHolder(SESSION, null)).toBe(true);
  });

  it('THE CASE — the evicted client comes back with the token it already used: refused', () => {
    // A connected with a token issued at t0; B replaced A at t0 + 10 s with a fresher token.
    expect(sessionMayReplaceHolder({ playerId: SESSION.playerId, issuedAtMs: SESSION.issuedAtMs }, holder)).toBe(false);
  });

  it('a token issued after the session was opened replaces it (D-024); the same instant does not', () => {
    expect(sessionMayReplaceHolder({ playerId: SESSION.playerId, issuedAtMs: holder.openedAtMs + 1 }, holder)).toBe(true);
    expect(sessionMayReplaceHolder({ playerId: SESSION.playerId, issuedAtMs: holder.openedAtMs }, holder)).toBe(false);
  });

  it('two clients that each keep one token cannot evict each other more than once', () => {
    // A (token at 100) connects at 110; B (token at 120) replaces it at 130; A tries again; B tries again.
    const tokenA = { playerId: 'p-1', issuedAtMs: 100 };
    const tokenB = { playerId: 'p-1', issuedAtMs: 120 };
    expect(sessionMayReplaceHolder(tokenA, null)).toBe(true);
    expect(sessionMayReplaceHolder(tokenB, { playerId: 'p-1', openedAtMs: 110 })).toBe(true);
    expect(sessionMayReplaceHolder(tokenA, { playerId: 'p-1', openedAtMs: 130 })).toBe(false);
    expect(sessionMayReplaceHolder(tokenB, { playerId: 'p-1', openedAtMs: 130 })).toBe(false);
  });

  it('reads the holder of the session contract as it is, and refuses the holder of another player', () => {
    expect(sessionMayReplaceHolder({ playerId: SESSION_HOLDER_EXAMPLE.playerId, issuedAtMs: SESSION_HOLDER_EXAMPLE.openedAtMs + 1 }, SESSION_HOLDER_EXAMPLE)).toBe(true);
    expect(() => sessionMayReplaceHolder(SESSION, { playerId: 'someone-else', openedAtMs: 0 })).toThrow(RangeError);
  });
});

describe('D-097 — the simulation needs two keys: the mode asked for, and a development environment', () => {
  it('development is NODE_ENV=development or test, and nothing else — absent included', () => {
    expect(DEVELOPMENT_NODE_ENVS).toEqual(['development', 'test']);
    expect(isDevelopmentEnvironment({ NODE_ENV: 'development' })).toBe(true);
    expect(isDevelopmentEnvironment({ NODE_ENV: 'test' })).toBe(true);
    for (const NODE_ENV of ['production', 'staging', 'Development', 'dev', '', ' test']) {
      expect(isDevelopmentEnvironment({ NODE_ENV }), NODE_ENV).toBe(false);
    }
    expect(isDevelopmentEnvironment({})).toBe(false);
  });

  it('the mode is real unless asked otherwise: the simulation is never a default', () => {
    expect(INTEGRATION_MODE_ENV).toBe('BET360_INTEGRATION_MODE');
    expect(INTEGRATION_MODES).toEqual(['real', 'simulated']);
    for (const NODE_ENV of ['development', 'test', 'production', undefined]) {
      expect(resolveIntegrationMode({ NODE_ENV }), String(NODE_ENV)).toEqual({ ok: true, mode: 'real' });
      expect(resolveIntegrationMode({ NODE_ENV, BET360_INTEGRATION_MODE: 'real' }), String(NODE_ENV)).toEqual({ ok: true, mode: 'real' });
    }
  });

  it('simulated is granted in development and in tests only', () => {
    expect(resolveIntegrationMode({ NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated' })).toEqual({ ok: true, mode: 'simulated' });
    expect(resolveIntegrationMode({ NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' })).toEqual({ ok: true, mode: 'simulated' });
    for (const NODE_ENV of ['production', 'staging', 'preprod', '', undefined]) {
      expect(resolveIntegrationMode({ NODE_ENV, BET360_INTEGRATION_MODE: 'simulated' }), String(NODE_ENV)).toEqual({
        ok: false,
        code: 'SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT',
      });
    }
  });

  it('a value that is neither real nor simulated stops the service instead of meaning one of them', () => {
    for (const value of ['', 'mock', 'Simulated', 'SIMULATED', 'simulated ', 'true', '1']) {
      expect(resolveIntegrationMode({ NODE_ENV: 'development', BET360_INTEGRATION_MODE: value }), value).toEqual({ ok: false, code: 'INTEGRATION_MODE_INVALID' });
    }
  });
});

describe('D-097 — a production service recognises the simulation without importing it', () => {
  it('recognises a simulated token on its prefix alone, whatever follows', () => {
    expect(SIMULATED_SESSION_TOKEN_PREFIX).toBe('shsim1');
    expect(looksLikeSimulatedSessionToken('shsim1.anything.at-all')).toBe(true);
    expect(looksLikeSimulatedSessionToken('shsim1.')).toBe(true);
    for (const token of ['', 'shsim1', 'shsim2.x.y', 'Shsim1.x.y', ' shsim1.x.y', 'eyJhbGciOi.x.y']) {
      expect(looksLikeSimulatedSessionToken(token), token).toBe(false);
    }
  });

  it('recognises a simulation key identifier', () => {
    for (const keyId of ['dev-sim-bet360-1', 'dev-sim-a']) expect(isSimulationKeyId(keyId), keyId).toBe(true);
    for (const keyId of ['', 'dev-sim-', 'bet360-prod-1', 'DEV-SIM-1', 'dev-sim-A', 'xdev-sim-1', `dev-sim-${'a'.repeat(49)}`]) {
      expect(isSimulationKeyId(keyId), keyId).toBe(false);
    }
  });

  it('recognises a development secret, as text or as bytes', () => {
    expect(DEVELOPMENT_SECRET_MARKER).toBe('dev-only-not-a-secret');
    expect(isDevelopmentSecret('dev-only-not-a-secret')).toBe(true);
    expect(isDevelopmentSecret('dev-only-not-a-secret:anything')).toBe(true);
    expect(isDevelopmentSecret(new TextEncoder().encode('dev-only-not-a-secret:anything'))).toBe(true);
    for (const secret of ['', 'dev-only', 'x-dev-only-not-a-secret', 'DEV-ONLY-NOT-A-SECRET', '9f2c'.repeat(16)]) {
      expect(isDevelopmentSecret(secret), secret).toBe(false);
      expect(isDevelopmentSecret(new TextEncoder().encode(secret)), secret).toBe(false);
    }
  });

  it('has an alert for a simulated token presented where the simulation is not allowed: twenty codes', () => {
    expect(OPERATIONAL_ALERTS.SIMULATED_TOKEN_PRESENTED).toBe('IMMEDIATE');
    expect(OPERATIONAL_ALERT_CODES).toHaveLength(20);
  });

  it('the root of the package exports what refuses the simulation, and nothing of the simulation itself', () => {
    const names = Object.keys(root);
    for (const name of ['resolveIntegrationMode', 'looksLikeSimulatedSessionToken', 'isSimulationKeyId', 'isDevelopmentSecret', 'verifiedSessionSchema', 'sessionMayReplaceHolder']) {
      expect(names, name).toContain(name);
    }
    for (const name of ['SIMULATED_PLATFORM_DEV_KEY', 'JON_DO_DEMO_ACCOUNT', 'SIMULATED_SESSION_TOKEN_EXAMPLE', 'buildSimulatedSessionTokenSigningText', 'SIMULATED_PLATFORM_API']) {
      expect(names, name).not.toContain(name);
    }
    // No development key, nor the reference token, is a value reachable from the root.
    const texts = (Object.values(root) as unknown[]).filter((value): value is string => typeof value === 'string');
    expect(texts.filter((text) => text.startsWith(`${DEVELOPMENT_SECRET_MARKER}:`) || looksLikeSimulatedSessionToken(text))).toEqual([]);
  });
});
