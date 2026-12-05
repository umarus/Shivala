import {
  CURRENCIES,
  INTEGRATION_MODE_ENV,
  INTERNAL_AUTH_KEY_ID_PATTERN,
  INTERNAL_AUTH_MIN_SECRET_BYTES,
  OPERATOR_ID_PATTERN,
  TEST_OPERATOR_GAME_CONFIGS,
  isDevelopmentEnvironment,
  isDevelopmentSecret,
  isSimulationKeyId,
  resolveIntegrationMode,
  toOperatorPublicConfig,
} from '@shivala/protocol';
import type { IntegrationMode, OperatorCurrency, OperatorPublicConfig } from '@shivala/protocol';

import type { GatewaySettings } from './gateway.js';
import { DEFAULT_GATEWAY_SETTINGS } from './gateway.js';
import { gameUrlDefect } from './launcher.js';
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
  /** The operator of the demonstration player Jon Do, in XOF (J6-M2), and of every session of protocol version 7. */
  defaultOperatorId: 'demo-xof',
  /** A launch key of the default operator, for the simulated platform (J6-M2) and the tests. Public, like every development value. */
  launchKeys: 'dev-sim-launch-demo-xof:demo-xof=dev-only-not-a-secret:shivala-operator-launch-demo-xof:v1',
  /**
   * The game page the launch URL points to. The contract admits `https` only (`launchResponseSchema`):
   * the development page (`http://127.0.0.1:5273`) cannot be written there. Said to Awa (journal J6-Y1).
   */
  gameUrl: 'https://localhost:5273/',
} as const;

/** The default operator outside development: Bet360 Côte d'Ivoire (D-117). */
export const PRODUCTION_DEFAULT_OPERATOR_ID = 'bet360-ci';

/** Version of the internal API of the bets service: `v1` single-operator (until J6-M3), `v2` multi-operator. */
export const BETS_API_VERSIONS = ['v1', 'v2'] as const;
export type BetsApiVersion = (typeof BETS_API_VERSIONS)[number];

/** One operator as the process knows it: its currency, its wallet (URL, key), its public configuration in development. */
export interface OperatorConfig {
  readonly operatorId: string;
  readonly currency: OperatorCurrency;
  readonly live: boolean;
  readonly walletBaseUrl: string;
  readonly walletKeyId: string;
  readonly walletSecret: Uint8Array;
  /** Development only (the test values of `TEST_OPERATOR_GAME_CONFIGS`); `null` elsewhere. */
  readonly fallbackPublicConfig: OperatorPublicConfig | null;
}

/** A key of an operator's server for `POST /operator/v1/launch`. */
export interface LaunchKeyConfig {
  readonly keyId: string;
  readonly operatorId: string;
  readonly secret: Uint8Array;
}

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
  /** The operator of protocol version 7 and of the single-operator bets service; its wallet is `WALLET_*`. */
  readonly defaultOperatorId: string;
  readonly betsApiVersion: BetsApiVersion;
  /** Every operator served, the default one first. */
  readonly operators: readonly OperatorConfig[];
  /** Empty: the launch route is closed. */
  readonly launchKeys: readonly LaunchKeyConfig[];
  readonly gameUrl: string | null;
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

  // --- Operators (J6-Y1) ---
  const operatorId = (name: string, value: string): string => {
    if (!OPERATOR_ID_PATTERN.test(value)) throw new GatewayConfigError('VARIABLE_INVALID', `${name} must be an operator identifier (1 to 32 characters among a-z 0-9 -)`);
    return value;
  };
  // Outside development the default operator is Bet360 Côte d'Ivoire, `bet360-ci` (D-117): the
  // operator the single-operator game has always served. Not a secret; any other is set here.
  const defaultOperatorId = operatorId('GATEWAY_DEFAULT_OPERATOR_ID', present('GATEWAY_DEFAULT_OPERATOR_ID') ?? (development ? GATEWAY_DEV_DEFAULTS.defaultOperatorId : PRODUCTION_DEFAULT_OPERATOR_ID));
  const rawBetsVersion = present('BETS_INTERNAL_API_VERSION') ?? 'v1';
  if (!(BETS_API_VERSIONS as readonly string[]).includes(rawBetsVersion)) throw new GatewayConfigError('VARIABLE_INVALID', `BETS_INTERNAL_API_VERSION must be one of ${BETS_API_VERSIONS.join(', ')}`);
  const betsApiVersion = rawBetsVersion as BetsApiVersion;
  /** The test values of an operator, in development only: limits change with notice and are the bets service's. */
  const fallback = (id: string, currency: OperatorCurrency): OperatorPublicConfig | null => {
    if (!development || !(id in TEST_OPERATOR_GAME_CONFIGS)) return null;
    const config = toOperatorPublicConfig(TEST_OPERATOR_GAME_CONFIGS[id as keyof typeof TEST_OPERATOR_GAME_CONFIGS]);
    return config.currency === currency ? config : null;
  };
  const walletBaseUrl = url('WALLET_BASE_URL', required('WALLET_BASE_URL', GATEWAY_DEV_DEFAULTS.walletBaseUrl), ['http:', 'https:']);
  const operators: OperatorConfig[] = [{ operatorId: defaultOperatorId, currency: 'XOF', live: true, walletBaseUrl, walletKeyId, walletSecret, fallbackPublicConfig: fallback(defaultOperatorId, 'XOF') }];
  const rawOperators = present('GATEWAY_OPERATORS');
  if (rawOperators !== undefined) {
    let list: unknown;
    try {
      list = JSON.parse(rawOperators);
    } catch {
      list = null;
    }
    if (!Array.isArray(list)) throw new GatewayConfigError('VARIABLE_INVALID', 'GATEWAY_OPERATORS must be a JSON array of operators');
    for (const [index, entry] of list.entries()) {
      const name = `GATEWAY_OPERATORS[${String(index)}]`;
      const record = typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>) : {};
      const text = (field: string): string => {
        const value = record[field];
        if (typeof value !== 'string' || value === '') throw new GatewayConfigError('VARIABLE_INVALID', `${name}.${field} must be a non-empty text`);
        return value;
      };
      const id = operatorId(`${name}.operatorId`, text('operatorId'));
      const currency = text('currency');
      if (!(CURRENCIES as readonly string[]).includes(currency)) throw new GatewayConfigError('VARIABLE_INVALID', `${name}.currency must be one of ${CURRENCIES.join(', ')}`);
      const secretEnv = text('walletSecretEnv');
      const secretText = present(secretEnv);
      if (secretText === undefined) throw new GatewayConfigError('VARIABLE_MISSING', `${secretEnv} (the wallet secret of ${id}) must be set`);
      const live = record['live'] === undefined ? true : record['live'];
      if (typeof live !== 'boolean') throw new GatewayConfigError('VARIABLE_INVALID', `${name}.live must be true or false`);
      operators.push({
        operatorId: id,
        currency: currency as OperatorCurrency,
        live,
        walletBaseUrl: url(`${name}.walletBaseUrl`, text('walletBaseUrl'), ['http:', 'https:']),
        walletKeyId: keyId(`${name}.walletKeyId`, text('walletKeyId')),
        walletSecret: secret(secretEnv, secretText),
        fallbackPublicConfig: fallback(id, currency as OperatorCurrency),
      });
    }
  }
  const ids = operators.map((operator) => operator.operatorId);
  if (new Set(ids).size !== ids.length) throw new GatewayConfigError('VARIABLE_INVALID', 'GATEWAY_OPERATORS lists an operator twice, or the default operator');
  const walletKeys = operators.map((operator) => Buffer.from(operator.walletSecret).toString('hex'));
  if (!development && new Set(walletKeys).size !== walletKeys.length) throw new GatewayConfigError('VARIABLE_INVALID', 'two operators share a wallet secret');
  if (betsApiVersion === 'v1' && operators.length > 1) throw new GatewayConfigError('VARIABLE_INVALID', 'GATEWAY_OPERATORS needs BETS_INTERNAL_API_VERSION=v2: the single-operator bets service plays for the default operator only');

  // --- Launch keys of the operators' servers (D-111) ---
  const rawLaunchKeys = present('GATEWAY_LAUNCH_KEYS') ?? (development ? GATEWAY_DEV_DEFAULTS.launchKeys : undefined);
  const launchKeys: LaunchKeyConfig[] = [];
  for (const entry of (rawLaunchKeys ?? '').split(',').map((item) => item.trim()).filter((item) => item !== '')) {
    const equal = entry.indexOf('=');
    const colon = entry.indexOf(':');
    if (equal < 0 || colon < 0 || colon > equal) throw new GatewayConfigError('VARIABLE_INVALID', 'GATEWAY_LAUNCH_KEYS: each entry is <keyId>:<operatorId>=<secret>');
    const launchKeyId = keyId('GATEWAY_LAUNCH_KEYS (key identifier)', entry.slice(0, colon));
    const launchOperator = operatorId('GATEWAY_LAUNCH_KEYS (operator)', entry.slice(colon + 1, equal));
    if (!ids.includes(launchOperator)) throw new GatewayConfigError('VARIABLE_INVALID', `GATEWAY_LAUNCH_KEYS: ${launchOperator} is not an operator of this gateway`);
    launchKeys.push({ keyId: launchKeyId, operatorId: launchOperator, secret: secret('GATEWAY_LAUNCH_KEYS', entry.slice(equal + 1)) });
  }
  if (new Set(launchKeys.map((key) => key.keyId)).size !== launchKeys.length) throw new GatewayConfigError('VARIABLE_INVALID', 'GATEWAY_LAUNCH_KEYS names a key twice');
  const gameUrlText = present('GATEWAY_GAME_URL') ?? (launchKeys.length > 0 && development ? GATEWAY_DEV_DEFAULTS.gameUrl : undefined);
  if (launchKeys.length > 0 && gameUrlText === undefined) throw new GatewayConfigError('VARIABLE_MISSING', 'GATEWAY_GAME_URL must be set when GATEWAY_LAUNCH_KEYS is');
  if (gameUrlText !== undefined) {
    const defect = gameUrlDefect(gameUrlText);
    if (defect !== null) throw new GatewayConfigError('VARIABLE_INVALID', `GATEWAY_GAME_URL: ${defect}`);
  }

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
    walletBaseUrl,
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
    defaultOperatorId,
    betsApiVersion,
    operators,
    launchKeys,
    gameUrl: gameUrlText ?? null,
  };
}
