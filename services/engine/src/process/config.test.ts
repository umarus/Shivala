import { describe, expect, it } from 'vitest';

import { DEFAULT_EPHEMERAL_CHAIN_LENGTH, DEFAULT_METRICS_INTERVAL_MS, DEFAULT_STOP_TIMEOUT_MS, ENGINE_ENV_VARIABLES, readEngineProcessConfig } from './config.js';
import type { Environment } from './config.js';

/** PLAN J3-K2 — the configuration of the engine process: environment variables, and refusals with a code. */

const DEV: Environment = { NODE_ENV: 'development', REDIS_URL: 'redis://127.0.0.1:6379', PUBLIC_SALT: 'fictitious-salt', SEED_CHAIN_SOURCE: 'file', SEED_CHAIN_FILE: 'seed-chain.demo.json' };

function codes(env: Environment): string[] {
  const result = readEngineProcessConfig(env);
  return result.ok ? [] : result.refusals.map((refusal) => `${refusal.code}:${refusal.variable}`);
}

describe('readEngineProcessConfig', () => {
  it('reads a development configuration; the stop mode defaults to the rule in force (immediate)', () => {
    expect(readEngineProcessConfig(DEV)).toEqual({
      ok: true,
      config: {
        development: true,
        redisUrl: 'redis://127.0.0.1:6379',
        publicSalt: 'fictitious-salt',
        seedChain: { source: 'file', file: 'seed-chain.demo.json' },
        logLevel: 'info',
        stopMode: 'immediate',
        stopTimeoutMs: DEFAULT_STOP_TIMEOUT_MS,
        metricsIntervalMs: DEFAULT_METRICS_INTERVAL_MS,
        lockLifeMs: undefined,
        lockRenewIntervalMs: undefined,
        lockAcquireIntervalMs: undefined,
        roomId: null,
      },
    });
  });

  it('ENGINE_ROOM_ID (J6-K1): absent, the single-operator contract; a room identifier, that room; anything else refused', () => {
    expect(readEngineProcessConfig({ ...DEV, ENGINE_ROOM_ID: '' })).toMatchObject({ ok: true, config: { roomId: null } });
    expect(readEngineProcessConfig({ ...DEV, ENGINE_ROOM_ID: 'main' })).toMatchObject({ ok: true, config: { roomId: 'main' } });
    expect(readEngineProcessConfig({ ...DEV, ENGINE_ROOM_ID: 'Main:1' })).toEqual({ ok: false, refusals: [{ code: 'ENGINE_ROOM_ID_INVALID', variable: 'ENGINE_ROOM_ID' }] });
  });

  it('reads every optional setting', () => {
    const result = readEngineProcessConfig({
      ...DEV,
      NODE_ENV: 'test',
      SEED_CHAIN_SOURCE: 'ephemeral',
      SEED_CHAIN_LENGTH: '500',
      LOG_LEVEL: 'warn',
      ENGINE_STOP_MODE: 'after-round',
      ENGINE_STOP_TIMEOUT_MS: '30000',
      ENGINE_METRICS_INTERVAL_MS: '0',
      ENGINE_LOCK_LIFE_MS: '5000',
      ENGINE_LOCK_RENEW_INTERVAL_MS: '1000',
      ENGINE_LOCK_ACQUIRE_INTERVAL_MS: '250',
    });
    expect(result).toMatchObject({
      ok: true,
      config: { seedChain: { source: 'ephemeral', length: 500 }, logLevel: 'warn', stopMode: 'after-round', stopTimeoutMs: 30_000, metricsIntervalMs: 0, lockLifeMs: 5_000, lockRenewIntervalMs: 1_000, lockAcquireIntervalMs: 250 },
    });
    expect(readEngineProcessConfig({ ...DEV, SEED_CHAIN_SOURCE: 'ephemeral' })).toMatchObject({ config: { seedChain: { source: 'ephemeral', length: DEFAULT_EPHEMERAL_CHAIN_LENGTH } } });
  });

  it.each([undefined, 'production', 'staging', ''])('NODE_ENV=%s: a chain in a file or made up at start-up is refused; only the vault is accepted', (nodeEnv) => {
    const env = { ...DEV, NODE_ENV: nodeEnv };
    expect(codes(env)).toEqual(['SEED_CHAIN_SOURCE_FORBIDDEN_OUTSIDE_DEVELOPMENT:SEED_CHAIN_SOURCE']);
    expect(codes({ ...env, SEED_CHAIN_SOURCE: 'ephemeral' })).toEqual(['SEED_CHAIN_SOURCE_FORBIDDEN_OUTSIDE_DEVELOPMENT:SEED_CHAIN_SOURCE']);
    expect(readEngineProcessConfig({ ...env, SEED_CHAIN_SOURCE: 'vault' })).toMatchObject({ ok: true, config: { development: false, seedChain: { source: 'vault' } } });
  });

  it('refuses what is missing or invalid, each with its code and the NAME of the variable, all at once', () => {
    expect(codes({})).toEqual(['REDIS_URL_MISSING:REDIS_URL', 'PUBLIC_SALT_MISSING:PUBLIC_SALT', 'SEED_CHAIN_SOURCE_MISSING:SEED_CHAIN_SOURCE']);
    expect(codes({ ...DEV, REDIS_URL: 'http://example.test' })).toEqual(['REDIS_URL_INVALID:REDIS_URL']);
    expect(codes({ ...DEV, PUBLIC_SALT: 'with a space' })).toEqual(['INVALID_PUBLIC_SALT:PUBLIC_SALT']);
    expect(codes({ ...DEV, SEED_CHAIN_SOURCE: 'database' })).toEqual(['SEED_CHAIN_SOURCE_INVALID:SEED_CHAIN_SOURCE']);
    expect(codes({ ...DEV, SEED_CHAIN_FILE: '' })).toEqual(['SEED_CHAIN_FILE_MISSING:SEED_CHAIN_FILE']);
    expect(codes({ ...DEV, SEED_CHAIN_SOURCE: 'ephemeral', SEED_CHAIN_LENGTH: '0' })).toEqual(['ENGINE_SETTING_INVALID:SEED_CHAIN_LENGTH']);
    expect(codes({ ...DEV, LOG_LEVEL: 'verbose' })).toEqual(['LOG_LEVEL_INVALID:LOG_LEVEL']);
    expect(codes({ ...DEV, ENGINE_STOP_MODE: 'now' })).toEqual(['ENGINE_STOP_MODE_INVALID:ENGINE_STOP_MODE']);
    expect(codes({ ...DEV, ENGINE_STOP_TIMEOUT_MS: '-1', ENGINE_METRICS_INTERVAL_MS: '50', ENGINE_LOCK_LIFE_MS: '1.5' })).toEqual([
      'ENGINE_SETTING_INVALID:ENGINE_STOP_TIMEOUT_MS',
      'ENGINE_SETTING_INVALID:ENGINE_METRICS_INTERVAL_MS',
      'ENGINE_SETTING_INVALID:ENGINE_LOCK_LIFE_MS',
    ]);
  });

  it('never quotes a value in a refusal (a Redis URL may hold a password)', () => {
    const result = readEngineProcessConfig({ ...DEV, REDIS_URL: 'tcp://user:fictitious-password@host', PUBLIC_SALT: 'a b' });
    expect(JSON.stringify(result)).not.toContain('fictitious-password');
    expect(JSON.stringify(result)).not.toContain('a b');
  });

  it('lists every variable it reads', () => {
    const read = new Set<string>();
    readEngineProcessConfig(new Proxy({}, { get: (_target, name) => (read.add(String(name)), name === 'SEED_CHAIN_SOURCE' ? 'file' : name === 'NODE_ENV' ? 'test' : undefined) }));
    readEngineProcessConfig(new Proxy({}, { get: (_target, name) => (read.add(String(name)), name === 'SEED_CHAIN_SOURCE' ? 'ephemeral' : name === 'NODE_ENV' ? 'test' : undefined) }));
    expect([...read].sort()).toEqual([...ENGINE_ENV_VARIABLES].sort());
  });
});
