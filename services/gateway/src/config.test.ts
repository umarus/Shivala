import { describe, expect, it } from 'vitest';

import { GATEWAY_DEV_DEFAULTS, GatewayConfigError, readGatewayConfig } from './config.js';
import { DEFAULT_GATEWAY_SETTINGS } from './gateway.js';
import { GatewayStartRefusedError, startGateway } from './main.js';
import { silentLogger } from './logger.js';

const DEV = { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated' };
const REAL_SECRET = 'k'.repeat(48);
const PRODUCTION = {
  NODE_ENV: 'production',
  REDIS_URL: 'rediss://redis.internal:6380',
  BETS_BASE_URL: 'https://bets.internal',
  WALLET_BASE_URL: 'https://wallet.bet360.example/v1',
  INTERNAL_AUTH_KEY_ID: 'gateway-2026-12',
  INTERNAL_AUTH_SECRET: REAL_SECRET,
  WALLET_KEY_ID: 'game-crash-prod',
  WALLET_HMAC_KEY: `w${REAL_SECRET}`,
  GATEWAY_ALLOWED_ORIGINS: 'https://jeu.bet360.example',
};
const refusal = (env: Record<string, string | undefined>): string => {
  try {
    readGatewayConfig(env);
    return 'STARTS';
  } catch (error) {
    if (error instanceof GatewayConfigError) return error.code;
    throw error;
  }
};

describe('configuration of the gateway process', () => {
  it('development: every variable has a default, the simulation is on only when asked, and a local client on any port is an allowed origin', () => {
    const config = readGatewayConfig(DEV);
    expect(config).toMatchObject({ development: true, mode: 'simulated', host: '127.0.0.1', port: 8080, redisUrl: GATEWAY_DEV_DEFAULTS.redisUrl, betsBaseUrl: 'http://127.0.0.1:8081', walletBaseUrl: 'http://127.0.0.1:8082', internalKeyId: 'gateway-dev', walletKeyId: 'game-crash-dev', simulatedSessionKey: null, logLevel: 'info', gatewayId: null });
    expect(config.settings).toMatchObject({ allowedOrigins: ['http://localhost:*', 'http://127.0.0.1:*'], allowMissingOrigin: true, sessionOpenTimeoutMs: 5_000, cashoutAnswerTimeoutMs: 2_000, holderRecheckMs: 5_000, requestsPerSecond: 10, rateLimitBurst: 20 });
    expect(Buffer.from(config.internalSecret).toString()).toBe(GATEWAY_DEV_DEFAULTS.internalSecret);
    // Without the variable, the mode is `real` — the simulation is never a default (D-097).
    expect(readGatewayConfig({ NODE_ENV: 'development' }).mode).toBe('real');
  });

  it('every variable is read', () => {
    const config = readGatewayConfig({
      ...DEV,
      GATEWAY_HOST: '0.0.0.0',
      GATEWAY_PORT: '9090',
      REDIS_URL: 'redis://127.0.0.1:6383/2',
      BETS_BASE_URL: 'http://127.0.0.1:18081',
      WALLET_BASE_URL: 'http://127.0.0.1:18082',
      GATEWAY_ALLOWED_ORIGINS: 'http://localhost:5173, https://jeu.example',
      GATEWAY_ALLOW_MISSING_ORIGIN: 'false',
      GATEWAY_ID: 'gw-eu-1',
      LOG_LEVEL: 'debug',
      GATEWAY_REQUESTS_PER_SECOND: '25',
      GATEWAY_SESSION_OPEN_TIMEOUT_MS: '3000',
      GATEWAY_CASHOUT_ANSWER_TIMEOUT_MS: '1500',
      GATEWAY_MAX_MESSAGE_BYTES: '8192',
      GATEWAY_MAX_CONNECTIONS_PER_ADDRESS: '7',
      GATEWAY_BETS_TIMEOUT_MS: '9000',
      SIM_SESSION_KEY_ID: 'dev-sim-bet360-2',
      SIM_SESSION_KEY_SECRET: 'dev-only-not-a-secret:another-development-key',
    });
    expect(config).toMatchObject({ host: '0.0.0.0', port: 9090, redisUrl: 'redis://127.0.0.1:6383/2', betsBaseUrl: 'http://127.0.0.1:18081', walletBaseUrl: 'http://127.0.0.1:18082', gatewayId: 'gw-eu-1', logLevel: 'debug', betsTimeoutMs: 9_000, simulatedSessionKey: { keyId: 'dev-sim-bet360-2' } });
    expect(config.settings).toMatchObject({ allowedOrigins: ['http://localhost:5173', 'https://jeu.example'], allowMissingOrigin: false, requestsPerSecond: 25, rateLimitBurst: 50, sessionOpenTimeoutMs: 3_000, cashoutAnswerTimeoutMs: 1_500, maxMessageBytes: 8_192, maxConnectionsPerAddress: 7 });
    // The largest legal client message (a session.open with a 4 096-character token) always fits.
    expect(DEFAULT_GATEWAY_SETTINGS.maxMessageBytes).toBeGreaterThan(4_096 + 200);
  });

  it.each([
    ['a mode that is neither real nor simulated', { ...DEV, BET360_INTEGRATION_MODE: 'mock' }, 'INTEGRATION_MODE_INVALID'],
    ['simulated outside development', { ...PRODUCTION, BET360_INTEGRATION_MODE: 'simulated' }, 'SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT'],
    ['simulated without NODE_ENV', { BET360_INTEGRATION_MODE: 'simulated' }, 'SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT'],
    ['a port that is not a number', { ...DEV, GATEWAY_PORT: '80a' }, 'VARIABLE_INVALID'],
    ['a Redis URL that is not one', { ...DEV, REDIS_URL: 'http://127.0.0.1:6379' }, 'VARIABLE_INVALID'],
    ['an origin that is a pattern of hosts', { ...DEV, GATEWAY_ALLOWED_ORIGINS: 'https://*.example' }, 'VARIABLE_INVALID'],
    ['an internal secret shorter than 256 bits', { ...DEV, INTERNAL_AUTH_SECRET: 'too-short' }, 'SECRET_TOO_SHORT'],
    ['half a simulated session key', { ...DEV, SIM_SESSION_KEY_ID: 'dev-sim-bet360-2' }, 'VARIABLE_INVALID'],
    ['an unknown log level', { ...DEV, LOG_LEVEL: 'verbose' }, 'VARIABLE_INVALID'],
  ])('refuses %s', (_name, env, code) => {
    expect(refusal(env)).toBe(code);
  });

  describe('outside development (D-093, D-097 point 6)', () => {
    it('a complete production configuration is read', () => {
      expect(readGatewayConfig(PRODUCTION)).toMatchObject({ development: false, mode: 'real', host: '0.0.0.0' });
      expect(readGatewayConfig(PRODUCTION).settings).toMatchObject({ allowMissingOrigin: false, allowedOrigins: ['https://jeu.bet360.example'] });
    });

    it.each([
      ['no internal secret', { INTERNAL_AUTH_SECRET: undefined }, 'VARIABLE_MISSING'],
      ['no internal key identifier', { INTERNAL_AUTH_KEY_ID: undefined }, 'VARIABLE_MISSING'],
      ['no wallet key', { WALLET_HMAC_KEY: undefined }, 'VARIABLE_MISSING'],
      ['no Redis URL', { REDIS_URL: undefined }, 'VARIABLE_MISSING'],
      ['no list of origins', { GATEWAY_ALLOWED_ORIGINS: undefined }, 'VARIABLE_MISSING'],
      ['an internal secret that is a development value', { INTERNAL_AUTH_SECRET: GATEWAY_DEV_DEFAULTS.internalSecret }, 'DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT'],
      ['a wallet key that is a development value', { WALLET_HMAC_KEY: GATEWAY_DEV_DEFAULTS.walletSecret }, 'DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT'],
      ['a key identifier of the form dev-sim-…', { INTERNAL_AUTH_KEY_ID: 'dev-sim-gateway-1' }, 'SIMULATION_KEY_OUTSIDE_DEVELOPMENT'],
      ['a wallet key identifier of the form dev-sim-…', { WALLET_KEY_ID: 'dev-sim-bet360-1' }, 'SIMULATION_KEY_OUTSIDE_DEVELOPMENT'],
      ['a simulated session key', { SIM_SESSION_KEY_ID: 'dev-sim-bet360-1', SIM_SESSION_KEY_SECRET: REAL_SECRET }, 'SIMULATION_KEY_OUTSIDE_DEVELOPMENT'],
    ])('refuses to start with %s', (_name, change, code) => {
      expect(refusal({ ...PRODUCTION, ...change })).toBe(code);
    });

    it('a refusal never quotes a secret', () => {
      try {
        readGatewayConfig({ ...PRODUCTION, INTERNAL_AUTH_SECRET: 'dev-only-not-a-secret:this-must-not-be-printed-anywhere' });
        expect.unreachable();
      } catch (error) {
        expect(String(error)).not.toContain('must-not-be-printed');
      }
    });

    it('D-097 point 7 — mode real: no verifier of real tokens exists, THE GATEWAY REFUSES TO START, before it connects to anything', async () => {
      const config = readGatewayConfig(PRODUCTION);
      await expect(startGateway(config, PRODUCTION, silentLogger)).rejects.toThrow(GatewayStartRefusedError);
      await expect(startGateway(config, PRODUCTION, silentLogger)).rejects.toThrow('REAL_SESSION_VERIFIER_MISSING');
      // The same in development when the mode is not asked for.
      await expect(startGateway(readGatewayConfig({ NODE_ENV: 'development' }), { NODE_ENV: 'development' }, silentLogger)).rejects.toThrow('REAL_SESSION_VERIFIER_MISSING');
    });
  });
});
