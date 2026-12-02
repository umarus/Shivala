import { INTEGRATION_MODE_ENV, INTERNAL_AUTH_KEY_ID_PATTERN, INTERNAL_AUTH_MIN_SECRET_BYTES, isDevelopmentEnvironment, isDevelopmentSecret, isSimulationKeyId, resolveIntegrationMode } from '@shivala/protocol';
import type { IntegrationMode } from '@shivala/protocol';

import type { GatewaySettings } from './gateway.js';
import { DEFAULT_GATEWAY_SETTINGS } from './gateway.js';
import { LOG_LEVELS } from './logger.js';
import type { LogLevel } from './logger.js';
import { parseOriginRules } from './origin.js';

/**
 * Configuration of the gateway process, read from the environment (README.md of this
 * workspace lists every variable). Reading it starts nothing and opens nothing.
 *
 * REFUSALS TO START (D-093, D-097; PLAN J3-Y1, addition of 2026-12-02, point 2). Outside
 * development (`NODE_ENV` other than `development` or `test`): no default secret, no key
 * identifier of the form `dev-sim-…`, no secret that starts with `dev-only-not-a-secret`, and
 * an explicit list of origins. Every refusal has a stable code; the message never quotes a
 * secret.
 */
export const GATEWAY_CONFIG_REFUSALS = [
  'INTEGRATION_MODE_INVALID',
  'SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT',
  'VARIABLE_MISSING',
  'VARIABLE_INVALID',
  'DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT',
  'SIMULATION_KEY_OUTSIDE_DEVELOPMENT',
  'SECRET_TOO_SHORT',
] as const;
export type GatewayConfigRefusal = (typeof GATEWAY_CONFIG_REFUSALS)[number];

export class GatewayConfigError extends Error {
  override readonly name = 'GatewayConfigError';
  readonly code: GatewayConfigRefusal;
  constructor(code: GatewayConfigRefusal, detail: string) {
    super(`${code}: ${detail}`);
    this.code = code;
  }
}

/** Development values, public by construction: each secret starts with the development marker. */
export const GATEWAY_DEV_DEFAULTS = {
  host: '127.0.0.1',
  port: 8080,
  redisUrl: 'redis://127.0.0.1:6379',
  betsBaseUrl: 'http://127.0.0.1:8081',
  walletBaseUrl: 'http://127.0.0.1:8082',
  /** The key of the development wallet simulator (`npm run simulator -w @shivala/wallet-connector`). */
  walletKeyId: 'game-crash-dev',
  walletSecret: 'dev-only-not-a-secret:shivala-simulated-wallet-api:v1',
  internalKeyId: 'gateway-dev',
  internalSecret: 'dev-only-not-a-secret:shivala-internal-gateway:v1',
  /** A game client served locally, on the port of its choice (Vite: 5173 by default). */
  allowedOrigins: ['http://localhost:*', 'http://127.0.0.1:*'],
} as const;

export interface GatewayConfig {
  readonly development: boolean;
  readonly mode: IntegrationMode;
  readonly host: string;
  readonly port: number;
  readonly redisUrl: string;
  readonly betsBaseUrl: string;
  readonly betsTimeoutMs: number;
  readonly internalKeyId: string;
  readonly internalSecret: Uint8Array;
  readonly walletBaseUrl: string;
  readonly walletKeyId: string;
  readonly walletSecret: Uint8Array;
  /** Key of the simulated session tokens, when configured; otherwise the published development key. */
  readonly simulatedSessionKey: { readonly keyId: string; readonly secret: string } | null;
  readonly logLevel: LogLevel;
  readonly gatewayId: string | null;
  readonly settings: GatewaySettings;
}

type Environment = Readonly<Record<string, string | undefined>>;

export function readGatewayConfig(env: Environment): GatewayConfig {
  const development = isDevelopmentEnvironment(env);
  const resolved = resolveIntegrationMode(env);
  if (!resolved.ok) throw new GatewayConfigError(resolved.code, `${INTEGRATION_MODE_ENV} (with NODE_ENV) does not name a mode this process may run in`);

  const present = (name: string): string | undefined => (env[name] === undefined || env[name] === '' ? undefined : env[name]);
  /** A value that has a default in development only. */
  const required = (name: string, developmentDefault: string): string => {
    const value = present(name);
    if (value !== undefined) return value;
    if (!development) throw new GatewayConfigError('VARIABLE_MISSING', `${name} must be set outside development`);
    return developmentDefault;
  };
  const integer = (name: string, fallback: number, min: number, max: number): number => {
    const raw = present(name);
    if (raw === undefined) return fallback;
    const value = Number(raw);
    if (!/^[0-9]{1,9}$/.test(raw) || value < min || value > max) throw new GatewayConfigError('VARIABLE_INVALID', `${name} must be a whole number between ${String(min)} and ${String(max)}`);
    return value;
  };
  const url = (name: string, value: string, protocols: readonly string[]): string => {
    if (!URL.canParse(value) || !protocols.includes(new URL(value).protocol)) throw new GatewayConfigError('VARIABLE_INVALID', `${name} must be a URL (${protocols.join(', ')})`);
    return value;
  };
  const secret = (name: string, text: string): Uint8Array => {
    const bytes = new TextEncoder().encode(text);
    if (bytes.byteLength < INTERNAL_AUTH_MIN_SECRET_BYTES) throw new GatewayConfigError('SECRET_TOO_SHORT', `${name} must be at least ${String(INTERNAL_AUTH_MIN_SECRET_BYTES)} bytes long`);
    if (!development && isDevelopmentSecret(text)) throw new GatewayConfigError('DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT', `${name} is a development value`);
    return bytes;
  };
  const keyId = (name: string, value: string): string => {
    if (!INTERNAL_AUTH_KEY_ID_PATTERN.test(value)) throw new GatewayConfigError('VARIABLE_INVALID', `${name} must be 1 to 64 characters among A-Z a-z 0-9 _ -`);
    if (!development && isSimulationKeyId(value)) throw new GatewayConfigError('SIMULATION_KEY_OUTSIDE_DEVELOPMENT', `${name} is a simulation key identifier`);
    return value;
  };

  const redisUrl = url('REDIS_URL', required('REDIS_URL', GATEWAY_DEV_DEFAULTS.redisUrl), ['redis:', 'rediss:']);
  const internalKeyId = keyId('INTERNAL_AUTH_KEY_ID', required('INTERNAL_AUTH_KEY_ID', GATEWAY_DEV_DEFAULTS.internalKeyId));
  const internalSecret = secret('INTERNAL_AUTH_SECRET', required('INTERNAL_AUTH_SECRET', GATEWAY_DEV_DEFAULTS.internalSecret));
  const walletKeyId = keyId('WALLET_KEY_ID', required('WALLET_KEY_ID', GATEWAY_DEV_DEFAULTS.walletKeyId));
  const walletSecret = secret('WALLET_HMAC_KEY', required('WALLET_HMAC_KEY', GATEWAY_DEV_DEFAULTS.walletSecret));

  const simKeyId = present('SIM_SESSION_KEY_ID');
  const simSecret = present('SIM_SESSION_KEY_SECRET');
  if ((simKeyId === undefined) !== (simSecret === undefined)) throw new GatewayConfigError('VARIABLE_INVALID', 'SIM_SESSION_KEY_ID and SIM_SESSION_KEY_SECRET go together: set both, or neither');
  if (!development && simKeyId !== undefined) throw new GatewayConfigError('SIMULATION_KEY_OUTSIDE_DEVELOPMENT', 'SIM_SESSION_KEY_ID is set outside development');
  if (!development && simSecret !== undefined && isDevelopmentSecret(simSecret)) throw new GatewayConfigError('DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT', 'SIM_SESSION_KEY_SECRET is a development value');

  const rawOrigins = present('GATEWAY_ALLOWED_ORIGINS');
  if (rawOrigins === undefined && !development) throw new GatewayConfigError('VARIABLE_MISSING', 'GATEWAY_ALLOWED_ORIGINS must be set outside development');
  const allowedOrigins = rawOrigins === undefined ? [...GATEWAY_DEV_DEFAULTS.allowedOrigins] : rawOrigins.split(',').map((entry) => entry.trim()).filter((entry) => entry !== '');
  try {
    parseOriginRules(allowedOrigins);
  } catch (error) {
    throw new GatewayConfigError('VARIABLE_INVALID', `GATEWAY_ALLOWED_ORIGINS: ${error instanceof Error ? error.message : 'malformed'}`);
  }
  const rawMissingOrigin = present('GATEWAY_ALLOW_MISSING_ORIGIN');
  if (rawMissingOrigin !== undefined && rawMissingOrigin !== 'true' && rawMissingOrigin !== 'false') throw new GatewayConfigError('VARIABLE_INVALID', 'GATEWAY_ALLOW_MISSING_ORIGIN must be true or false');

  const logLevel = present('LOG_LEVEL') ?? 'info';
  if (!(LOG_LEVELS as readonly string[]).includes(logLevel)) throw new GatewayConfigError('VARIABLE_INVALID', `LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}`);
  const gatewayId = present('GATEWAY_ID') ?? null;
  if (gatewayId !== null && !INTERNAL_AUTH_KEY_ID_PATTERN.test(gatewayId)) throw new GatewayConfigError('VARIABLE_INVALID', 'GATEWAY_ID must be 1 to 64 characters among A-Z a-z 0-9 _ -');

  const requestsPerSecond = integer('GATEWAY_REQUESTS_PER_SECOND', DEFAULT_GATEWAY_SETTINGS.requestsPerSecond, 1, 1_000);
  return {
    development,
    mode: resolved.mode,
    host: present('GATEWAY_HOST') ?? (development ? GATEWAY_DEV_DEFAULTS.host : '0.0.0.0'),
    port: integer('GATEWAY_PORT', GATEWAY_DEV_DEFAULTS.port, 0, 65_535),
    redisUrl,
    betsBaseUrl: url('BETS_BASE_URL', required('BETS_BASE_URL', GATEWAY_DEV_DEFAULTS.betsBaseUrl), ['http:', 'https:']),
    betsTimeoutMs: integer('GATEWAY_BETS_TIMEOUT_MS', 16_000, 100, 120_000),
    internalKeyId,
    internalSecret,
    walletBaseUrl: url('WALLET_BASE_URL', required('WALLET_BASE_URL', GATEWAY_DEV_DEFAULTS.walletBaseUrl), ['http:', 'https:']),
    walletKeyId,
    walletSecret,
    simulatedSessionKey: simKeyId === undefined || simSecret === undefined ? null : { keyId: simKeyId, secret: simSecret },
    logLevel: logLevel as LogLevel,
    gatewayId,
    settings: {
      ...DEFAULT_GATEWAY_SETTINGS,
      allowedOrigins,
      allowMissingOrigin: rawMissingOrigin === undefined ? development : rawMissingOrigin === 'true',
      sessionOpenTimeoutMs: integer('GATEWAY_SESSION_OPEN_TIMEOUT_MS', DEFAULT_GATEWAY_SETTINGS.sessionOpenTimeoutMs, 100, 60_000),
      cashoutAnswerTimeoutMs: integer('GATEWAY_CASHOUT_ANSWER_TIMEOUT_MS', DEFAULT_GATEWAY_SETTINGS.cashoutAnswerTimeoutMs, 100, 60_000),
      maxMessageBytes: integer('GATEWAY_MAX_MESSAGE_BYTES', DEFAULT_GATEWAY_SETTINGS.maxMessageBytes, 6_000, 1_048_576),
      maxConnectionsPerAddress: integer('GATEWAY_MAX_CONNECTIONS_PER_ADDRESS', DEFAULT_GATEWAY_SETTINGS.maxConnectionsPerAddress, 1, 100_000),
      requestsPerSecond,
      rateLimitBurst: 2 * requestsPerSecond,
    },
  };
}
