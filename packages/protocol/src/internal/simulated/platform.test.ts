import { readFileSync, readdirSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { amountXofSchema } from '../../shared/primitives.js';
import { validate } from '../../shared/validation.js';
import { DEVELOPMENT_SECRET_MARKER, INTERNAL_AUTH_MIN_SECRET_BYTES, isDevelopmentSecret, isSimulationKeyId } from '../index.js';
import { SIMULATED_PLATFORM_EXAMPLES, SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE } from './examples.js';
import {
  DEMO_PLAYER_ID_PATTERN,
  JON_DO_DEMO_ACCOUNT,
  SIMULATED_INTEGRATION_DEFAULTS,
  SIMULATED_PLATFORM_API,
  SIMULATED_PLATFORM_DEFAULT_HOST,
  SIMULATED_PLATFORM_DEV_KEY,
  SIMULATED_PLATFORM_REFUSALS,
  SIMULATION_START_REFUSALS,
  demoAccountSchema,
  listSimulationStartRefusals,
  simulatedIntegrationSettingsSchema,
  simulatedPlatformRefusalSchema,
} from './platform.js';
import { parseUnverifiedSimulatedSessionToken } from './session-token.js';

// D-096 to D-098 — the simulated Bet360 platform: demonstration account, settings, route, guards.

describe('D-098 — the demonstration account "Jon Do"', () => {
  it('is the account the product owner decided: Jon Do, 5 000 000 F CFA, in XOF', () => {
    expect(JON_DO_DEMO_ACCOUNT).toEqual({ playerId: 'sim-jon-do', displayName: 'Jon Do', currency: 'XOF', openingBalance: 5_000_000 });
    expect(validate(demoAccountSchema, JON_DO_DEMO_ACCOUNT).ok).toBe(true);
    // A whole number of francs, a valid amount of money for every contract of the game.
    expect(validate(amountXofSchema, JON_DO_DEMO_ACCOUNT.openingBalance).ok).toBe(true);
  });

  it('a demonstration identifier always starts with sim-, and fits every identifier rule of the game', () => {
    expect(DEMO_PLAYER_ID_PATTERN.test(JON_DO_DEMO_ACCOUNT.playerId)).toBe(true);
    for (const playerId of ['player-1001', 'jon-do', 'sim-', 'SIM-jon', 'sim-Jon', 'sim-jon do', 'sim-jon:do', `sim-${'a'.repeat(61)}`]) {
      expect(validate(demoAccountSchema, { ...JON_DO_DEMO_ACCOUNT, playerId }).ok, playerId).toBe(false);
    }
  });

  it('refuses a balance that is not a whole, non-negative number of francs', () => {
    for (const openingBalance of [-1, 0.5, 5_000_000.5, '5000000', Number.MAX_SAFE_INTEGER + 1, null]) {
      expect(validate(demoAccountSchema, { ...JON_DO_DEMO_ACCOUNT, openingBalance }).ok, String(openingBalance)).toBe(false);
    }
    expect(validate(demoAccountSchema, { ...JON_DO_DEMO_ACCOUNT, openingBalance: 0 }).ok).toBe(true);
  });
});

describe('D-097 — the development key is named, public, and recognisable', () => {
  it('has a simulation key identifier and a secret that says what it is', () => {
    expect(isSimulationKeyId(SIMULATED_PLATFORM_DEV_KEY.keyId)).toBe(true);
    expect(isDevelopmentSecret(SIMULATED_PLATFORM_DEV_KEY.secret)).toBe(true);
    expect(SIMULATED_PLATFORM_DEV_KEY.secret.startsWith(`${DEVELOPMENT_SECRET_MARKER}:`)).toBe(true);
    expect(new TextEncoder().encode(SIMULATED_PLATFORM_DEV_KEY.secret).length).toBeGreaterThanOrEqual(INTERNAL_AUTH_MIN_SECRET_BYTES);
  });

  it('the example token names that key', () => {
    expect(SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE.keyId).toBe(SIMULATED_PLATFORM_DEV_KEY.keyId);
  });
});

describe('D-097 — the simulation starts only in development, in simulated mode, with a development key and demonstration accounts', () => {
  const allowed = {
    env: { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated' },
    key: SIMULATED_PLATFORM_DEV_KEY,
    accounts: [JON_DO_DEMO_ACCOUNT],
  } as const;

  it('starts when everything is in order, in development and in tests', () => {
    expect(listSimulationStartRefusals(allowed)).toEqual([]);
    expect(listSimulationStartRefusals({ ...allowed, env: { NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' } })).toEqual([]);
  });

  it('never starts outside development, whatever else is set', () => {
    for (const NODE_ENV of ['production', 'staging', 'preprod', '', undefined]) {
      expect(listSimulationStartRefusals({ ...allowed, env: { NODE_ENV, BET360_INTEGRATION_MODE: 'simulated' } }), String(NODE_ENV)).toContain('NOT_A_DEVELOPMENT_ENVIRONMENT');
    }
  });

  it('never starts by default: the mode must be asked for', () => {
    expect(listSimulationStartRefusals({ ...allowed, env: { NODE_ENV: 'development' } })).toEqual(['SIMULATED_MODE_NOT_REQUESTED']);
    expect(listSimulationStartRefusals({ ...allowed, env: { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'real' } })).toEqual(['SIMULATED_MODE_NOT_REQUESTED']);
  });

  it('never signs with a key that is not recognisable as a development key — a real secret pasted by mistake is refused', () => {
    expect(listSimulationStartRefusals({ ...allowed, key: { keyId: 'bet360-prod-1', secret: SIMULATED_PLATFORM_DEV_KEY.secret } })).toEqual(['KEY_ID_NOT_A_SIMULATION_KEY']);
    expect(listSimulationStartRefusals({ ...allowed, key: { keyId: 'dev-sim-bet360-1', secret: '9f2c'.repeat(16) } })).toEqual(['SECRET_NOT_A_DEVELOPMENT_SECRET']);
    expect(listSimulationStartRefusals({ ...allowed, key: { keyId: 'dev-sim-bet360-1', secret: new TextEncoder().encode('9f2c'.repeat(16)) } })).toEqual(['SECRET_NOT_A_DEVELOPMENT_SECRET']);
  });

  it('never holds an account that is not a demonstration account', () => {
    expect(listSimulationStartRefusals({ ...allowed, accounts: [JON_DO_DEMO_ACCOUNT, { playerId: 'player-1001' }] })).toEqual(['ACCOUNT_NOT_A_DEMO_ACCOUNT']);
  });

  it('lists every reason at once, each of them known', () => {
    const all = listSimulationStartRefusals({ env: { NODE_ENV: 'production' }, key: { keyId: 'k', secret: 's' }, accounts: [{ playerId: 'p' }] });
    expect([...all].sort()).toEqual([...SIMULATION_START_REFUSALS].sort());
  });

  it('listens on the loopback interface', () => {
    expect(SIMULATED_PLATFORM_DEFAULT_HOST).toBe('127.0.0.1');
  });
});

describe('D-098 — provisional answers of the simulator to P-1, P-2 and P-3, each one a setting', () => {
  it('the defaults are valid and are the provisional answers', () => {
    expect(validate(simulatedIntegrationSettingsSchema, SIMULATED_INTEGRATION_DEFAULTS).ok).toBe(true);
    expect(SIMULATED_INTEGRATION_DEFAULTS).toEqual({
      tokenLifeMs: 300_000,
      sessionLimits: {}, // P-1: no limit object content; the wallet applies the limits
      stakeFunding: 'SINGLE_REAL_BALANCE', // P-2: no bonus, no freebet
      unknownDebitRollback: 'OK_WITHOUT_MOVEMENT', // P-3 (D-051)
      lateDebit: 'REFUSED', // P-3 (D-051): a rolled back debit is never applied
    });
  });

  it('P-1 can carry any object; P-3 can rehearse the wallet that applies a cancelled debit (EC-21); P-2 has one value', () => {
    const settings = SIMULATED_INTEGRATION_DEFAULTS;
    expect(validate(simulatedIntegrationSettingsSchema, { ...settings, sessionLimits: { maxStake: 10_000, nested: { a: [1] } } }).ok).toBe(true);
    expect(validate(simulatedIntegrationSettingsSchema, { ...settings, sessionLimits: [] }).ok).toBe(false);
    expect(validate(simulatedIntegrationSettingsSchema, { ...settings, lateDebit: 'APPLIED' }).ok).toBe(true);
    expect(validate(simulatedIntegrationSettingsSchema, { ...settings, unknownDebitRollback: 'DEBIT_NOT_FOUND' }).ok).toBe(true);
    expect(validate(simulatedIntegrationSettingsSchema, { ...settings, lateDebit: 'IGNORED' }).ok).toBe(false);
    expect(validate(simulatedIntegrationSettingsSchema, { ...settings, stakeFunding: 'BONUS_FIRST' }).ok).toBe(false);
  });

  it('the life of a token is a setting, between one second and one hour; every setting is required', () => {
    const settings = SIMULATED_INTEGRATION_DEFAULTS;
    for (const tokenLifeMs of [1_000, 2_000, 3_600_000]) expect(validate(simulatedIntegrationSettingsSchema, { ...settings, tokenLifeMs }).ok).toBe(true);
    for (const tokenLifeMs of [0, 999, 3_600_001, 1.5]) expect(validate(simulatedIntegrationSettingsSchema, { ...settings, tokenLifeMs }).ok).toBe(false);
    for (const field of Object.keys(settings)) {
      const { [field as keyof typeof settings]: _removed, ...rest } = settings;
      expect(validate(simulatedIntegrationSettingsSchema, rest).ok, field).toBe(false);
    }
    expect(validate(simulatedIntegrationSettingsSchema, { ...settings, other: 1 }).ok).toBe(false);
  });
});

describe('D-096 — the one route of the simulated platform', () => {
  const { requestSchema, responseSchema } = SIMULATED_PLATFORM_API.issueSession;

  it('is POST /sim/session, under a path no wallet call uses', () => {
    expect(SIMULATED_PLATFORM_API.issueSession.method).toBe('POST');
    expect(SIMULATED_PLATFORM_API.issueSession.path).toBe('/sim/session');
    for (const walletPath of ['/session/validate', '/balance', '/debit', '/credit', '/rollback']) {
      expect(walletPath.startsWith('/sim/')).toBe(false);
    }
  });

  it('accepts a new login and a renewal; only a demonstration player can be named', () => {
    expect(validate(requestSchema, SIMULATED_PLATFORM_EXAMPLES.request).ok).toBe(true);
    expect(validate(requestSchema, SIMULATED_PLATFORM_EXAMPLES.renewalRequest).ok).toBe(true);
    expect(validate(requestSchema, { playerId: 'player-1001', sessionId: null }).ok).toBe(false);
    expect(validate(requestSchema, { playerId: 'sim-jon-do' }).ok).toBe(false);
    expect(validate(requestSchema, { playerId: 'sim-jon-do', sessionId: null, balance: 1 }).ok).toBe(false);
  });

  it('answers with the token and, beside it, what the token says — the client never has to read the token', () => {
    const response = SIMULATED_PLATFORM_EXAMPLES.response;
    expect(validate(responseSchema, response).ok).toBe(true);
    const parsed = parseUnverifiedSimulatedSessionToken(response.token);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const { token: _token, ...beside } = response;
    const { issuer: _issuer, keyId: _keyId, ...said } = parsed.value.claims;
    expect(beside).toEqual(said);
    for (const field of Object.keys(response)) {
      const { [field as keyof typeof response]: _removed, ...rest } = response;
      expect(validate(responseSchema, rest).ok, field).toBe(false);
    }
  });

  it('the answer carries no balance and no secret', () => {
    expect(Object.keys(responseSchema.entries).sort()).toEqual(['currency', 'displayName', 'expiresAtMs', 'issuedAtMs', 'playerId', 'sessionId', 'token']);
  });

  it('has three refusals, each with its HTTP status', () => {
    expect(SIMULATED_PLATFORM_REFUSALS).toEqual({ INVALID_REQUEST: 400, UNKNOWN_DEMO_PLAYER: 404, UNKNOWN_SESSION: 404 });
    for (const code of Object.keys(SIMULATED_PLATFORM_REFUSALS)) expect(validate(simulatedPlatformRefusalSchema, { code }).ok, code).toBe(true);
    expect(validate(simulatedPlatformRefusalSchema, { code: 'OTHER' }).ok).toBe(false);
  });
});

describe('D-097 — the simulation stays apart inside the package', () => {
  const internal = new URL('../', import.meta.url);
  const packageRoot = new URL('../../../', import.meta.url);

  it('no source of the package outside simulated/ imports simulated/', () => {
    const sources = (readdirSync(new URL('../../', import.meta.url), { recursive: true, encoding: 'utf8' }) as string[])
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.startsWith('internal/simulated/'));
    expect(sources.length).toBeGreaterThan(30);
    const importers = sources.filter((file) => /['"][^'"]*\/simulated\/[^'"]*['"]/.test(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')));
    expect(importers).toEqual([]);
    expect(readFileSync(new URL('index.ts', internal), 'utf8')).not.toContain('simulated');
  });

  it('the package has a separate entry for it', () => {
    const manifest = JSON.parse(readFileSync(new URL('package.json', packageRoot), 'utf8')) as { exports: Record<string, Record<string, string>> };
    // J6-A1 (D-118): two more entries, for the multi-operator contracts and the back-office; the simulation keeps its own.
    expect(Object.keys(manifest.exports).sort()).toEqual(['.', './backoffice', './multi-operator', './simulated']);
    expect(manifest.exports['./simulated']?.['@shivala/source']).toBe('./src/internal/simulated/index.ts');
    expect(manifest.exports['./simulated']?.['default']).toBe('./dist/internal/simulated/index.js');
  });
});
