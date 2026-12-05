import { BETS_INTERNAL_API } from '@shivala/protocol';
import { BETS_INTERNAL_API_ADDITIONS, BETS_INTERNAL_API as BETS_INTERNAL_API_V2, BETS_OPS_API as BETS_OPS_API_V2 } from '@shivala/protocol/multi-operator';
import { SIMULATOR_DEV_WALLET_KEY } from '@shivala/wallet-connector';
import { describe, expect, it } from 'vitest';

import { BETS_OPS_PATHS } from './http.js';
import { PROCESS_CONFIG_REFUSALS, ProcessConfigError, readBetsProcessConfig } from './process-config.js';
import type { ProcessConfigRefusal } from './process-config.js';

// The environment of the bets process, judged without opening anything (J3-M1). Every value
// below is fictitious; the "secrets" are test strings.

const DEV = { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated', DATABASE_URL: 'postgres://user:fictitious-password@127.0.0.1:5442/shivala_dev', REDIS_URL: 'redis://127.0.0.1:6382' };
const GATEWAY_SECRET = 'fictitious-gateway-secret-0123456789abcdef';
const OPS_SECRET = 'fictitious-operations-secret-0123456789abc';
const REAL = {
  NODE_ENV: 'production',
  DATABASE_URL: DEV.DATABASE_URL,
  REDIS_URL: DEV.REDIS_URL,
  WALLET_BASE_URL: 'https://wallet.bet360.invalid/v1',
  WALLET_KEY_ID: 'game-crash-1',
  WALLET_HMAC_KEY: 'fictitious-wallet-secret-0123456789abcdef',
  BETS_INTERNAL_AUTH_KEYS: `gateway-1=${GATEWAY_SECRET}`,
};

function refusal(env: Record<string, string | undefined>): { code: ProcessConfigRefusal; message: string } {
  try {
    readBetsProcessConfig(env);
  } catch (error) {
    if (error instanceof ProcessConfigError) return { code: error.code, message: error.message };
    throw error;
  }
  throw new Error('the configuration should have been refused');
}

describe('configuration of the bets process, read from the environment (J3-M1)', () => {
  it('development with the simulated Bet360: four variables are enough — local simulator, published development key, migrations applied, no authentication', () => {
    const config = readBetsProcessConfig(DEV);
    expect(config).toMatchObject({
      development: true,
      integrationMode: 'simulated',
      host: '127.0.0.1',
      port: 8081,
      migrations: 'apply',
      creditQueue: 'bullmq',
      internalAuthKeys: [],
      logLevel: 'info',
      feed: { displayNames: { 'sim-jon-do': 'Jon Do' }, visibleChars: 3 },
      roomId: null,
    });
    expect(config.wallet).toMatchObject({ baseUrl: 'http://127.0.0.1:8082', keyId: SIMULATOR_DEV_WALLET_KEY.keyId, allowInsecureHttp: true });
    expect(new TextDecoder().decode(config.wallet.secret)).toBe(SIMULATOR_DEV_WALLET_KEY.secret);
  });

  it('J6-M3: ENGINE_ROOM_ID=main, the variable of the engine, turns the room mode on; another room is refused (D-102)', () => {
    expect(readBetsProcessConfig({ ...DEV, ENGINE_ROOM_ID: 'main' }).roomId).toBe('main');
    expect(readBetsProcessConfig({ ...DEV, ENGINE_ROOM_ID: '' }).roomId).toBeNull();
    expect(refusal({ ...DEV, ENGINE_ROOM_ID: 'vip' })).toMatchObject({ code: 'VARIABLE_INVALID' });
    expect(refusal({ ...DEV, ENGINE_ROOM_ID: 'vip' }).message).toContain('ENGINE_ROOM_ID');
  });

  it('J6-M3: BETS_CONFIG_DATABASE_URL, the login of shivala_config for /ops/v2/config/apply, is optional and never the login of the service', () => {
    expect(readBetsProcessConfig(DEV).configDatabaseUrl).toBeNull();
    expect(readBetsProcessConfig({ ...DEV, BETS_CONFIG_DATABASE_URL: 'postgres://config:x@127.0.0.1:5432/shivala' }).configDatabaseUrl).toBe('postgres://config:x@127.0.0.1:5432/shivala');
    expect(refusal({ ...DEV, BETS_CONFIG_DATABASE_URL: DEV.DATABASE_URL ?? '' })).toMatchObject({ code: 'VARIABLE_INVALID' });
    expect(refusal({ ...DEV, BETS_CONFIG_DATABASE_URL: 'mysql://x' })).toMatchObject({ code: 'VARIABLE_INVALID' });
  });

  it('J6-M3: a key of the gateway calls /internal/v1 and /internal/v2; a key of operations the routes of the back-office (/ops/v2), never the other way round', () => {
    expect(BETS_OPS_PATHS).toEqual(expect.arrayContaining([...Object.values(BETS_OPS_API_V2).map((route) => route.path), '/ops/v1/measures']));
    expect(BETS_OPS_PATHS.some((path) => path.startsWith('/internal/'))).toBe(false);
  });

  it('a real environment: everything is explicit, the migrations are verified, the calls are authenticated', () => {
    const config = readBetsProcessConfig({ ...REAL, BETS_PORT: '9001', BETS_HOST: '10.0.0.5', BETS_INSTANCE_ID: 'bets-a', BETS_OPS_AUTH_KEYS: `ops-1=${OPS_SECRET}` });
    expect(config).toMatchObject({ development: false, integrationMode: 'real', host: '10.0.0.5', port: 9001, migrations: 'verify', instanceId: 'bets-a', feed: { displayNames: {} } });
    expect(config.wallet).toMatchObject({ baseUrl: REAL.WALLET_BASE_URL, keyId: 'game-crash-1', allowInsecureHttp: false });
    expect(config.internalAuthKeys.map((key) => [key.keyId, key.caller, key.routes])).toEqual([
      ['gateway-1', 'gateway', [...Object.values(BETS_INTERNAL_API), ...Object.values(BETS_INTERNAL_API_V2), BETS_INTERNAL_API_ADDITIONS.playerStateV2, BETS_INTERNAL_API_ADDITIONS.drawParameterScheduleV2].map((route) => route.path)],
      ['ops-1', 'operations', BETS_OPS_PATHS],
    ]);
    // A key of the gateway cannot call an operations route, and the reverse.
    expect(config.internalAuthKeys[0]?.routes.some((path) => path.startsWith('/ops/'))).toBe(false);
    expect(config.internalAuthKeys[1]?.routes.some((path) => path.startsWith('/internal/'))).toBe(false);
  });

  it('two keys of the gateway may be valid at once (a secret is changed without a stop); a secret may hold "="', () => {
    const config = readBetsProcessConfig({ ...REAL, BETS_INTERNAL_AUTH_KEYS: `gateway-1=${GATEWAY_SECRET},gateway-2=second=fictitious=secret-0123456789abcdef` });
    expect(config.internalAuthKeys.map((key) => key.keyId)).toEqual(['gateway-1', 'gateway-2']);
    expect(new TextDecoder().decode(config.internalAuthKeys[1]?.secret)).toBe('second=fictitious=secret-0123456789abcdef');
  });

  const refused: readonly [string, Record<string, string | undefined>, ProcessConfigRefusal, string][] = [
    ['simulated outside development (D-097, lock 1)', { ...REAL, BET360_INTEGRATION_MODE: 'simulated' }, 'SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT', 'BET360_INTEGRATION_MODE'],
    ['simulated without NODE_ENV', { ...DEV, NODE_ENV: undefined }, 'SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT', 'NODE_ENV'],
    ['an integration mode that is a typing mistake', { ...DEV, BET360_INTEGRATION_MODE: 'simulate' }, 'INTEGRATION_MODE_INVALID', 'BET360_INTEGRATION_MODE'],
    ['no database', { ...DEV, DATABASE_URL: undefined }, 'VARIABLE_MISSING', 'DATABASE_URL'],
    ['no Redis', { ...DEV, REDIS_URL: '' }, 'VARIABLE_MISSING', 'REDIS_URL'],
    ['a database address that is not one', { ...DEV, DATABASE_URL: 'mysql://127.0.0.1/x' }, 'VARIABLE_INVALID', 'DATABASE_URL'],
    ['real mode without the address of the wallet: nothing is guessed', { ...REAL, WALLET_BASE_URL: undefined }, 'VARIABLE_MISSING', 'WALLET_BASE_URL'],
    ['real mode without the key of the wallet', { ...REAL, WALLET_KEY_ID: undefined, WALLET_HMAC_KEY: undefined }, 'VARIABLE_MISSING', 'WALLET_HMAC_KEY'],
    ['a key identifier without its secret', { ...DEV, WALLET_KEY_ID: 'game-crash-1' }, 'VARIABLE_MISSING', 'WALLET_HMAC_KEY'],
    ['a wallet secret shorter than 32 bytes', { ...DEV, WALLET_KEY_ID: 'k', WALLET_HMAC_KEY: 'dev-only-not-a-secret' }, 'VARIABLE_INVALID', 'WALLET_HMAC_KEY'],
    ['the wallet over plain http in real mode', { ...REAL, WALLET_BASE_URL: 'http://wallet.bet360.invalid' }, 'INSECURE_WALLET_URL', 'WALLET_BASE_URL'],
    ['the published development key of the wallet outside development (D-097, lock 6)', { ...REAL, WALLET_HMAC_KEY: SIMULATOR_DEV_WALLET_KEY.secret }, 'DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT', 'WALLET_HMAC_KEY'],
    ['no internal secret outside development (D-093, rule 3)', { ...REAL, BETS_INTERNAL_AUTH_KEYS: undefined }, 'INTERNAL_AUTH_SECRET_MISSING', 'BETS_INTERNAL_AUTH_KEYS'],
    ['an internal secret shorter than 32 bytes', { ...REAL, BETS_INTERNAL_AUTH_KEYS: 'gateway-1=too-short' }, 'VARIABLE_INVALID', 'BETS_INTERNAL_AUTH_KEYS'],
    ['an internal key without a secret', { ...REAL, BETS_INTERNAL_AUTH_KEYS: 'gateway-1' }, 'VARIABLE_INVALID', 'BETS_INTERNAL_AUTH_KEYS'],
    ['a development internal secret outside development', { ...REAL, BETS_INTERNAL_AUTH_KEYS: 'gateway-1=dev-only-not-a-secret:internal-0123456789abcdef' }, 'DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT', 'BETS_INTERNAL_AUTH_KEYS'],
    ['the same key identifier twice', { ...REAL, BETS_INTERNAL_AUTH_KEYS: `gateway-1=${GATEWAY_SECRET},gateway-1=${OPS_SECRET}` }, 'VARIABLE_INVALID', 'BETS_INTERNAL_AUTH_KEYS'],
    ['one secret shared by the gateway and operations (D-093, rule 1)', { ...REAL, BETS_OPS_AUTH_KEYS: `ops-1=${GATEWAY_SECRET}` }, 'VARIABLE_INVALID', 'BETS_OPS_AUTH_KEYS'],
    ['an internal secret equal to the secret of the wallet (D-093, rule 1)', { ...REAL, BETS_INTERNAL_AUTH_KEYS: `gateway-1=${REAL.WALLET_HMAC_KEY}` }, 'VARIABLE_INVALID', 'WALLET_HMAC_KEY'],
    ['a key of operations without a key of the gateway', { ...DEV, BETS_OPS_AUTH_KEYS: `ops-1=${OPS_SECRET}` }, 'VARIABLE_MISSING', 'BETS_INTERNAL_AUTH_KEYS'],
    ['migrations applied by the service outside development (D-075)', { ...REAL, BETS_MIGRATIONS: 'apply' }, 'MIGRATIONS_APPLIED_BY_THE_SERVICE', 'BETS_MIGRATIONS'],
    ['a port that is not one', { ...DEV, BETS_PORT: '80a' }, 'VARIABLE_INVALID', 'BETS_PORT'],
    ['a port out of range', { ...DEV, BETS_PORT: '70000' }, 'VARIABLE_INVALID', 'BETS_PORT'],
    ['an unknown credit queue', { ...DEV, BETS_CREDIT_QUEUE: 'kafka' }, 'VARIABLE_INVALID', 'BETS_CREDIT_QUEUE'],
    ['nicknames that are not a JSON object of texts', { ...DEV, BETS_FEED_DISPLAY_NAMES: '["Jon Do"]' }, 'VARIABLE_INVALID', 'BETS_FEED_DISPLAY_NAMES'],
    ['a mask that shows nothing', { ...DEV, BETS_FEED_NAME_VISIBLE_CHARS: '0' }, 'VARIABLE_INVALID', 'BETS_FEED_NAME_VISIBLE_CHARS'],
  ];
  it.each(refused)('refuses to start: %s', (_label, env, code, variable) => {
    const answer = refusal(env);
    expect(answer.code).toBe(code);
    expect(PROCESS_CONFIG_REFUSALS).toContain(answer.code);
    // The message names the variable to fix...
    expect(answer.message).toContain(variable);
  });

  it('no refusal ever quotes a value of the environment: neither a secret nor a connection string', () => {
    for (const [, env] of refused) {
      const { message } = refusal(env);
      for (const secret of ['fictitious-password', GATEWAY_SECRET, OPS_SECRET, REAL.WALLET_HMAC_KEY, SIMULATOR_DEV_WALLET_KEY.secret, 'too-short', 'internal-0123456789abcdef']) expect(message).not.toContain(secret);
    }
  });

  it('the public feed (R-8, provisional) is tunable: nicknames by player, number of characters shown', () => {
    const config = readBetsProcessConfig({ ...DEV, BETS_FEED_DISPLAY_NAMES: '{"sim-jon-do":"Jonathan"}', BETS_FEED_NAME_VISIBLE_CHARS: '2' });
    expect(config.feed).toEqual({ displayNames: { 'sim-jon-do': 'Jonathan' }, visibleChars: 2 });
  });
});
