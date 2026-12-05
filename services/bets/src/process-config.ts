import { INTERNAL_AUTH_KEY_ID_PATTERN, INTERNAL_AUTH_MIN_SECRET_BYTES, isDevelopmentEnvironment, isDevelopmentSecret, isSimulationKeyId, resolveIntegrationMode } from '@shivala/protocol';
import type { IntegrationMode, RoomId } from '@shivala/protocol';
import { DEFAULT_ROOM_ID } from '@shivala/protocol';
import { JON_DO_DEMO_ACCOUNT } from '@shivala/protocol/simulated';
import { SIMULATOR_DEV_WALLET_KEY, WALLET_SIGNATURE_MIN_SECRET_BYTES } from '@shivala/wallet-connector';

import { BETS_GATEWAY_PATHS, BETS_OPS_PATHS } from './http.js';
import type { InternalAuthKey } from './internal-auth.js';

/**
 * Configuration of the bets PROCESS, read from environment variables and from nothing else
 * (PLAN J3-M1). Pure: no connection is opened here, so every refusal is tested without
 * infrastructure. A refusal names the VARIABLE to fix, never a value: a secret or a
 * connection string never reaches a message.
 *
 * The parameters of the GAME are not here: they live in `game_config` (D-030).
 */

/** Why the process refuses to start on its environment. Stable codes, for the log and `RUNBOOK.md`. */
export const PROCESS_CONFIG_REFUSALS = [
  'INTEGRATION_MODE_INVALID',
  'SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT',
  'VARIABLE_MISSING',
  'VARIABLE_INVALID',
  'DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT',
  'INTERNAL_AUTH_SECRET_MISSING',
  'INSECURE_WALLET_URL',
  'MIGRATIONS_APPLIED_BY_THE_SERVICE',
] as const;
export type ProcessConfigRefusal = (typeof PROCESS_CONFIG_REFUSALS)[number];

export class ProcessConfigError extends Error {
  override readonly name = 'ProcessConfigError';
  readonly code: ProcessConfigRefusal;

  constructor(code: ProcessConfigRefusal, message: string) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

export const BETS_DEFAULT_PORT = 8081;
export const BETS_DEFAULT_HOST = '127.0.0.1';
/** Local address of the simulated wallet started by `npm run simulator -w @shivala/wallet-connector`. */
export const SIMULATED_WALLET_DEFAULT_BASE_URL = 'http://127.0.0.1:8082';
/**
 * R-8 IS NOT DECIDED BY THE PRODUCT. Provisional format of the masked nickname of the public
 * feed: the first three characters of the nickname, then `***` ("Jon***"). Tunable
 * (`BETS_FEED_NAME_VISIBLE_CHARS`), to be replaced by the product decision.
 */
export const PROVISIONAL_FEED_NAME_VISIBLE_CHARS = 3;

export interface BetsProcessConfig {
  /** `NODE_ENV` is `development` or `test`. Anything else, absent included, is a real environment. */
  readonly development: boolean;
  readonly integrationMode: IntegrationMode;
  readonly databaseUrl: string;
  readonly redisUrl: string;
  readonly host: string;
  /** 0: an ephemeral port (tests). */
  readonly port: number;
  readonly wallet: { readonly baseUrl: string; readonly keyId: string; readonly secret: Uint8Array; readonly allowInsecureHttp: boolean };
  /** Keys of the callers of the internal API (D-093). Empty: the calls are NOT authenticated — development only. */
  readonly internalAuthKeys: readonly InternalAuthKey[];
  /** `apply`: the process applies the pending migrations (development). `verify`: it refuses to start when one is pending. */
  readonly migrations: 'apply' | 'verify';
  /** `bullmq`: the credits are relaunched by the BullMQ queue (D-007). `local`: in process. */
  readonly creditQueue: 'bullmq' | 'local';
  /** Name of this replica in the consumer group of the engine events. */
  readonly instanceId: string;
  /** R-8, provisional: nickname of a player, by `playerId`, and how many of its characters the public feed shows. */
  readonly feed: { readonly displayNames: Readonly<Record<string, string>>; readonly visibleChars: number };
  readonly logLevel: 'info' | 'warn' | 'error' | 'silent';
  /**
   * J6-M3 — the room this service plays with the engine of that room (`ENGINE_ROOM_ID`, the very
   * variable of the engine of J6-K1): Redis names of the room and multi-operator contracts
   * (`room-mode.ts`). `null` (variable absent): the single-operator contract of J3, unchanged.
   * One room in this version (D-102): `main` only.
   */
  readonly roomId: RoomId | null;
  /**
   * J6-M3 — `BETS_CONFIG_DATABASE_URL`: a login member of `shivala_config` only, with which
   * `/ops/v2/config/apply` writes a validated change (D-033, D-075). `null`: that route answers 503.
   */
  readonly configDatabaseUrl: string | null;
}

type Environment = Readonly<Record<string, string | undefined>>;

const present = (env: Environment, name: string): string | undefined => (env[name] === undefined || env[name] === '' ? undefined : env[name]);

function required(env: Environment, name: string): string {
  const value = present(env, name);
  if (value === undefined) throw new ProcessConfigError('VARIABLE_MISSING', `${name} is not set`);
  return value;
}

function oneOf<T extends string>(env: Environment, name: string, allowed: readonly T[], fallback: T): T {
  const value = present(env, name);
  if (value === undefined) return fallback;
  if (!(allowed as readonly string[]).includes(value)) throw new ProcessConfigError('VARIABLE_INVALID', `${name} must be one of: ${allowed.join(', ')}`);
  return value as T;
}

function integer(env: Environment, name: string, fallback: number, min: number, max: number): number {
  const raw = present(env, name);
  if (raw === undefined) return fallback;
  const value = /^[0-9]{1,9}$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new ProcessConfigError('VARIABLE_INVALID', `${name} must be a whole number between ${String(min)} and ${String(max)}`);
  return value;
}

function url(env: Environment, name: string, value: string, protocols: readonly string[]): URL {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ProcessConfigError('VARIABLE_INVALID', `${name} is not a URL`);
  }
  if (!protocols.includes(parsed.protocol)) throw new ProcessConfigError('VARIABLE_INVALID', `${name} must start with ${protocols.map((protocol) => `${protocol}//`).join(' or ')}`);
  return parsed;
}

/**
 * Keys of the callers (D-093). `BETS_INTERNAL_AUTH_KEYS`: the gateway, the six routes of
 * `/internal/v1` and `/internal/v2` (`BETS_GATEWAY_PATHS`). `BETS_OPS_AUTH_KEYS`: operations,
 * customer service and the back-office API, the routes of `BETS_OPS_PATHS` (D-066, J6-M3, J6-M4). Same format for both: `keyId=secret`, several separated by a comma
 * (two keys valid at once: a secret is changed without a stop). The secret is the text after
 * the first `=`, used as UTF-8 bytes, at least 32 bytes; it holds no comma.
 */
function authKeys(env: Environment, name: string, caller: string, routes: readonly string[], development: boolean): InternalAuthKey[] {
  const raw = present(env, name);
  if (raw === undefined) return [];
  return raw.split(',').map((pair) => {
    const separator = pair.indexOf('=');
    const keyId = separator < 0 ? '' : pair.slice(0, separator).trim();
    const secret = new TextEncoder().encode(separator < 0 ? '' : pair.slice(separator + 1));
    if (!INTERNAL_AUTH_KEY_ID_PATTERN.test(keyId)) throw new ProcessConfigError('VARIABLE_INVALID', `${name}: every entry is keyId=secret, with a key identifier of 1-64 characters [A-Za-z0-9_-]`);
    if (secret.byteLength < INTERNAL_AUTH_MIN_SECRET_BYTES) throw new ProcessConfigError('VARIABLE_INVALID', `${name}: the secret of every key is at least ${String(INTERNAL_AUTH_MIN_SECRET_BYTES)} bytes long (D-093)`);
    if (!development && (isDevelopmentSecret(secret) || isSimulationKeyId(keyId))) throw new ProcessConfigError('DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT', `${name} holds a development key or secret (D-097)`);
    return { keyId, secret, caller, routes };
  });
}

function internalAuthKeys(env: Environment, development: boolean): readonly InternalAuthKey[] {
  const gateway = authKeys(env, 'BETS_INTERNAL_AUTH_KEYS', 'gateway', BETS_GATEWAY_PATHS, development);
  if (gateway.length === 0 && !development) {
    throw new ProcessConfigError('INTERNAL_AUTH_SECRET_MISSING', 'BETS_INTERNAL_AUTH_KEYS is not set: outside development the internal API never serves unauthenticated calls (D-093)');
  }
  const operations = authKeys(env, 'BETS_OPS_AUTH_KEYS', 'operations', BETS_OPS_PATHS, development);
  // Without a key of the gateway nothing is authenticated: a key of operations alone would close the routes of the gateway.
  if (gateway.length === 0 && operations.length > 0) throw new ProcessConfigError('VARIABLE_MISSING', 'BETS_OPS_AUTH_KEYS is set without BETS_INTERNAL_AUTH_KEYS: set both, or neither (development)');
  const keys = [...gateway, ...operations];
  // One secret per calling service (D-093, rule 1): neither an identifier nor a secret is shared.
  const secrets = keys.map((key) => Buffer.from(key.secret).toString('hex'));
  if (new Set(keys.map((key) => key.keyId)).size !== keys.length || new Set(secrets).size !== keys.length) {
    throw new ProcessConfigError('VARIABLE_INVALID', 'BETS_INTERNAL_AUTH_KEYS and BETS_OPS_AUTH_KEYS: every key has its own identifier and its own secret (D-093)');
  }
  return keys;
}

function feedDisplayNames(env: Environment, mode: IntegrationMode): Readonly<Record<string, string>> {
  const name = 'BETS_FEED_DISPLAY_NAMES';
  const raw = present(env, name);
  // Simulated mode: the nickname of the demonstration account comes from the simulated contract (D-098).
  if (raw === undefined) return mode === 'simulated' ? { [JON_DO_DEMO_ACCOUNT.playerId]: JON_DO_DEMO_ACCOUNT.displayName } : {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed) || !Object.values(parsed).every((value) => typeof value === 'string' && value.length >= 1 && value.length <= 32)) {
    throw new ProcessConfigError('VARIABLE_INVALID', `${name} must be a JSON object of nicknames (1 to 32 characters) by playerId`);
  }
  return parsed as Record<string, string>;
}

function configDatabaseUrl(env: Environment): string | null {
  const value = present(env, 'BETS_CONFIG_DATABASE_URL');
  if (value === undefined) return null;
  url(env, 'BETS_CONFIG_DATABASE_URL', value, ['postgres:', 'postgresql:']);
  if (value === present(env, 'DATABASE_URL')) throw new ProcessConfigError('VARIABLE_INVALID', 'BETS_CONFIG_DATABASE_URL must be another login than DATABASE_URL: a member of shivala_config only (D-075)');
  return value;
}

/** `ENGINE_ROOM_ID`: absent, the single-operator contract; `main`, the room of V1 (D-102); anything else is refused. */
function roomOf(env: Environment): RoomId | null {
  const raw = present(env, 'ENGINE_ROOM_ID');
  if (raw === undefined) return null;
  if (raw !== DEFAULT_ROOM_ID) throw new ProcessConfigError('VARIABLE_INVALID', `ENGINE_ROOM_ID must be ${DEFAULT_ROOM_ID}: one room in this version (D-102)`);
  return raw;
}

export function readBetsProcessConfig(env: Environment): BetsProcessConfig {
  const development = isDevelopmentEnvironment(env);
  const mode = resolveIntegrationMode(env);
  if (!mode.ok) {
    throw new ProcessConfigError(mode.code, mode.code === 'INTEGRATION_MODE_INVALID' ? 'BET360_INTEGRATION_MODE must be real or simulated' : 'BET360_INTEGRATION_MODE=simulated needs NODE_ENV=development or test (D-097)');
  }
  const simulated = mode.mode === 'simulated';

  const databaseUrl = required(env, 'DATABASE_URL');
  url(env, 'DATABASE_URL', databaseUrl, ['postgres:', 'postgresql:']);
  const redisUrl = required(env, 'REDIS_URL');
  url(env, 'REDIS_URL', redisUrl, ['redis:', 'rediss:']);

  // The wallet. In simulated mode only, the address and the PUBLISHED development key of the
  // local simulator are the defaults; in real mode nothing is guessed.
  const walletBaseUrl = present(env, 'WALLET_BASE_URL') ?? (simulated ? SIMULATED_WALLET_DEFAULT_BASE_URL : required(env, 'WALLET_BASE_URL'));
  const walletUrl = url(env, 'WALLET_BASE_URL', walletBaseUrl, ['http:', 'https:']);
  const insecure = walletUrl.protocol === 'http:';
  if (insecure && !simulated) throw new ProcessConfigError('INSECURE_WALLET_URL', 'WALLET_BASE_URL must be https:// — plain http:// is for the simulated wallet only (SPEC §9)');
  const walletKeyId = present(env, 'WALLET_KEY_ID');
  const walletSecretText = present(env, 'WALLET_HMAC_KEY');
  if ((walletKeyId === undefined) !== (walletSecretText === undefined)) throw new ProcessConfigError('VARIABLE_MISSING', 'WALLET_KEY_ID and WALLET_HMAC_KEY go together: set both');
  if (walletKeyId === undefined && !simulated) throw new ProcessConfigError('VARIABLE_MISSING', 'WALLET_KEY_ID and WALLET_HMAC_KEY are not set');
  const wallet = {
    baseUrl: walletBaseUrl,
    keyId: walletKeyId ?? SIMULATOR_DEV_WALLET_KEY.keyId,
    secret: new TextEncoder().encode(walletSecretText ?? SIMULATOR_DEV_WALLET_KEY.secret),
    allowInsecureHttp: insecure,
  };
  if (wallet.secret.byteLength < WALLET_SIGNATURE_MIN_SECRET_BYTES) throw new ProcessConfigError('VARIABLE_INVALID', `WALLET_HMAC_KEY must be at least ${String(WALLET_SIGNATURE_MIN_SECRET_BYTES)} bytes long (docs/WALLET-API.md §7)`);
  // D-097, lock 6: a published development secret is worth nothing; a real service never runs on one.
  if (!development && (isDevelopmentSecret(wallet.secret) || isSimulationKeyId(wallet.keyId))) throw new ProcessConfigError('DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT', 'WALLET_HMAC_KEY or WALLET_KEY_ID is a development value (D-097)');

  const internalKeys = internalAuthKeys(env, development);
  // D-093, rule 1: the secret of an internal caller is never the secret of the wallet.
  if (internalKeys.some((key) => Buffer.from(key.secret).equals(Buffer.from(wallet.secret)))) {
    throw new ProcessConfigError('VARIABLE_INVALID', 'BETS_INTERNAL_AUTH_KEYS and BETS_OPS_AUTH_KEYS: a secret must differ from WALLET_HMAC_KEY (D-093)');
  }

  const migrations = oneOf(env, 'BETS_MIGRATIONS', ['apply', 'verify'] as const, development ? 'apply' : 'verify');
  // Outside development the service connects with a role that owns nothing (D-075): it cannot, and must not, change the schema.
  if (migrations === 'apply' && !development) throw new ProcessConfigError('MIGRATIONS_APPLIED_BY_THE_SERVICE', 'BETS_MIGRATIONS=apply is for development only: apply the migrations with `npm run migrate -w @shivala/db` under the owner role (D-075)');

  const instanceId = present(env, 'BETS_INSTANCE_ID') ?? `bets-${String(process.pid)}`;
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(instanceId)) throw new ProcessConfigError('VARIABLE_INVALID', 'BETS_INSTANCE_ID must be 1-64 characters of [A-Za-z0-9_.-]');

  return {
    development,
    integrationMode: mode.mode,
    databaseUrl,
    redisUrl,
    host: present(env, 'BETS_HOST') ?? BETS_DEFAULT_HOST,
    port: integer(env, 'BETS_PORT', BETS_DEFAULT_PORT, 0, 65_535),
    wallet,
    internalAuthKeys: internalKeys,
    migrations,
    creditQueue: oneOf(env, 'BETS_CREDIT_QUEUE', ['bullmq', 'local'] as const, 'bullmq'),
    instanceId,
    feed: { displayNames: feedDisplayNames(env, mode.mode), visibleChars: integer(env, 'BETS_FEED_NAME_VISIBLE_CHARS', PROVISIONAL_FEED_NAME_VISIBLE_CHARS, 1, 29) },
    logLevel: oneOf(env, 'LOG_LEVEL', ['info', 'warn', 'error', 'silent'] as const, 'info'),
    roomId: roomOf(env),
    configDatabaseUrl: configDatabaseUrl(env),
  };
}
