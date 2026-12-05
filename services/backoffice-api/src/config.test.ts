import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { AttemptLimiter } from './auth.js';
import { BackofficeConfigError, developmentTotpKey, readBackofficeConfig } from './config.js';
import { DEMO_TOTP_SECRET_BASE32, DemoRefusedError, createDemoAccounts, demoCode, demoSecret } from './demo.js';
import { displayNameOf, readSnapshot } from './handlers/live.js';
import { HANDLERS, UNAVAILABLE_ROUTES } from './handlers/index.js';

const PRODUCTION = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://backoffice@db.internal/shivala',
  REDIS_URL: 'redis://redis.internal:6379',
  BACKOFFICE_SESSION_KEY: 'k'.repeat(48),
  BACKOFFICE_TOTP_KEY: 'ab'.repeat(32),
  BACKOFFICE_PUBLIC_SALT: 'salt-of-the-chain',
  BACKOFFICE_VERIFICATION_URL: 'https://verify.bet360.example/round',
  BACKOFFICE_ALLOWED_ORIGINS: 'https://backoffice.bet360.example',
};

const refusedVariable = (env: Record<string, string | undefined>): string | null => {
  try {
    readBackofficeConfig(env);
    return null;
  } catch (error) {
    return error instanceof BackofficeConfigError ? error.variable : 'other';
  }
};

describe('configuration', () => {
  it('verifies the rounds of `npm run play` in development: same public salt by default (defect 4 of Inès)', () => {
    const play = readFileSync(new URL('../../../scripts/play.sh', import.meta.url), 'utf8');
    const salt = /PUBLIC_SALT="\$\{PUBLIC_SALT:-([^}]+)\}"/.exec(play)?.[1];
    expect(salt).toBeDefined();
    expect(readBackofficeConfig({ NODE_ENV: 'development' }).publicSalt).toBe(salt);
    expect(readBackofficeConfig({ NODE_ENV: 'development', PUBLIC_SALT: 'salt-of-play' }).publicSalt).toBe('salt-of-play');
    expect(readBackofficeConfig({ NODE_ENV: 'development', PUBLIC_SALT: 'salt-of-play', BACKOFFICE_PUBLIC_SALT: 'own' }).publicSalt).toBe('own');
    // Outside development the salt is always named for the API.
    expect(refusedVariable({ ...PRODUCTION, BACKOFFICE_PUBLIC_SALT: undefined, PUBLIC_SALT: 'x' })).toBe('BACKOFFICE_PUBLIC_SALT');
  });

  it('has development defaults in development only', () => {
    const config = readBackofficeConfig({ NODE_ENV: 'development' });
    expect(config.development).toBe(true);
    expect(config.port).toBe(8090);
    expect(config.roomId).toBe('main');
    expect(config.betsOps).toBeNull();
    expect(Buffer.from(config.totpKey).equals(developmentTotpKey())).toBe(true);
    expect(refusedVariable({ NODE_ENV: 'production' })).not.toBeNull();
    expect(readBackofficeConfig(PRODUCTION).development).toBe(false);
  });

  it('refuses a development secret, a short key, a half-configured bets client outside development', () => {
    expect(refusedVariable({ ...PRODUCTION, BACKOFFICE_SESSION_KEY: 'dev-only-not-a-secret-backoffice-session-key-0001' })).toBe('BACKOFFICE_SESSION_KEY');
    expect(refusedVariable({ ...PRODUCTION, BACKOFFICE_TOTP_KEY: developmentTotpKey().toString('hex') })).toBe('BACKOFFICE_TOTP_KEY');
    expect(refusedVariable({ ...PRODUCTION, BACKOFFICE_TOTP_KEY: 'AB'.repeat(32) })).toBe('BACKOFFICE_TOTP_KEY');
    expect(refusedVariable({ ...PRODUCTION, BACKOFFICE_SESSION_KEY: 'short' })).toBe('BACKOFFICE_SESSION_KEY');
    expect(refusedVariable({ ...PRODUCTION, BACKOFFICE_OPS_KEY_ID: 'backoffice-1' })).toBe('BACKOFFICE_OPS_KEY_ID');
    expect(refusedVariable({ ...PRODUCTION, BACKOFFICE_VERIFICATION_URL: 'http://verify.example/round' })).toBe('BACKOFFICE_VERIFICATION_URL');
    const withOps = readBackofficeConfig({ ...PRODUCTION, BACKOFFICE_OPS_KEY_ID: 'backoffice-1', BACKOFFICE_OPS_KEY_SECRET: 's'.repeat(40), BETS_OPS_URL: 'http://bets.internal:8081/' });
    expect(withOps.betsOps?.baseUrl).toBe('http://bets.internal:8081');
  });
});

describe('demonstration accounts', () => {
  it('are refused outside development, before any connection', async () => {
    await expect(createDemoAccounts(readBackofficeConfig(PRODUCTION))).rejects.toBeInstanceOf(DemoRefusedError);
  });

  it('share one documented authenticator secret of 160 bits', () => {
    expect(DEMO_TOTP_SECRET_BASE32).toMatch(/^[A-Z2-7]{32}$/);
    expect(demoSecret()).toHaveLength(20);
    expect(demoCode(0)).toMatch(/^\d{6}$/);
  });
});

describe('pieces of the handlers', () => {
  it('limits the attempts of an address in a window', () => {
    const limiter = new AttemptLimiter(3, 1_000);
    expect([limiter.allow('a', 0), limiter.allow('a', 1), limiter.allow('a', 2), limiter.allow('a', 3), limiter.allow('b', 3), limiter.allow('a', 1_001)]).toEqual([true, true, true, false, true, true]);
  });

  it('reads the public snapshot only, and shows a pseudo the contract accepts', () => {
    expect(readSnapshot(null)).toBeNull();
    expect(readSnapshot('{not json')).toBeNull();
    expect(readSnapshot(JSON.stringify({ state: 'BETTING', roundId: 'r-1', openedAtMs: 1, closesAtMs: 2 }))).toMatchObject({ roundId: 'r-1', startedAtMs: null });
    expect(displayNameOf(null, 'player-1')).toBe('player-1');
    expect(displayNameOf(' Awa K. ', 'p')).toBe('Awa K.');
    expect(displayNameOf('a\u0007b', 'p')).toBe('p');
  });

  it('has a handler for every route but the session, and says which ones are not available', () => {
    // 47 routes and 3 additions (D-120), less the 6 of the session and the 2 steps of an enrolment, answered by the server.
    expect(Object.keys(HANDLERS)).toHaveLength(42);
    for (const name of Object.keys(UNAVAILABLE_ROUTES)) expect(Object.keys(HANDLERS)).toContain(name);
  });
});

describe('names shared with the gateway', () => {
  it('reads the presence hashes under the prefix the gateway writes', async () => {
    const gateway = await import('@shivala/gateway');
    const live = await import('./handlers/live.js');
    expect(live.GATEWAY_PRESENCE_KEY_PREFIX).toBe(gateway.GATEWAY_PRESENCE_KEY_PREFIX);
  });
});
