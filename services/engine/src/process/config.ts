import { isDevelopmentEnvironment, publicSaltSchema, roomIdSchema, validate } from '@shivala/protocol';

/**
 * Configuration of the engine PROCESS, read from the environment and from nowhere else (PLAN
 * J3-K2). Pure: no input/output, no clock. Every refusal has a stable code and names the
 * variable, never its value (a Redis URL may hold a password).
 *
 * Game parameters (durations, house edge, limits) are NOT here: they come from the game
 * configuration the bets service publishes in Redis (D-030).
 */

export type Environment = Readonly<Record<string, string | undefined>>;

export const SEED_CHAIN_SOURCES = ['file', 'ephemeral', 'vault'] as const;
export type SeedChainSourceKind = (typeof SEED_CHAIN_SOURCES)[number];

/**
 * What a clean stop (SIGTERM, SIGINT) does with the round in progress — question Q-27, which
 * the product owner has NOT decided. Hence a setting:
 *
 * - `immediate` (default, THE RULE IN FORCE: D-056 rule 3, D-094 point 8): the engine stops at
 *   once and frees the lock; the round in progress is voided by the next active engine
 *   (`ENGINE_FAILOVER`), its bets refunded.
 * - `after-round`: the engine lets the round in progress reach `SETTLED`, opens no other, then
 *   frees the lock; nothing is voided. Past `ENGINE_STOP_TIMEOUT_MS` it stops as `immediate`.
 */
export const STOP_MODES = ['immediate', 'after-round'] as const;
export type StopMode = (typeof STOP_MODES)[number];

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export type SeedChainSetting =
  /** DEVELOPMENT ONLY. A chain file written by `npm run seed-chain:demo`: survives a restart. */
  | { readonly source: 'file'; readonly file: string }
  /** DEVELOPMENT ONLY. A throw-away chain, lost with the process: needs a new Redis each time. */
  | { readonly source: 'ephemeral'; readonly length: number }
  /** The secret vault (`SeedVault`): the only source outside development. */
  | { readonly source: 'vault' };

export interface EngineProcessConfig {
  readonly development: boolean;
  readonly redisUrl: string;
  readonly publicSalt: string;
  readonly seedChain: SeedChainSetting;
  readonly logLevel: LogLevel;
  readonly stopMode: StopMode;
  /** `after-round` only: how long the engine waits for the end of its round. */
  readonly stopTimeoutMs: number;
  /** Pace of the `engine_metrics` log line; 0 turns it off. */
  readonly metricsIntervalMs: number;
  /** Settings of the active lock; `undefined` leaves the default of the engine (D-094 point 9). */
  readonly lockLifeMs: number | undefined;
  readonly lockRenewIntervalMs: number | undefined;
  readonly lockAcquireIntervalMs: number | undefined;
  /**
   * `ENGINE_ROOM_ID` (J6-K1): the room this engine plays, with the Redis names and contracts of
   * `@shivala/protocol/multi-operator` (pause and resume included). `null` (variable absent):
   * the single-operator contract of J3, global names — the default until the bets service and
   * the gateway read the names of the room (J6-M3, J6-Y1); then `main`, and later the default.
   */
  readonly roomId: string | null;
}

export interface ConfigRefusal {
  readonly code: string;
  /** Name of the environment variable at fault. Never its value. */
  readonly variable: string;
}

export type ConfigResult = { readonly ok: true; readonly config: EngineProcessConfig } | { readonly ok: false; readonly refusals: readonly ConfigRefusal[] };

/** Every environment variable the engine process reads, for the documentation and its test. */
export const ENGINE_ENV_VARIABLES = [
  'NODE_ENV',
  'REDIS_URL',
  'PUBLIC_SALT',
  'SEED_CHAIN_SOURCE',
  'SEED_CHAIN_FILE',
  'SEED_CHAIN_LENGTH',
  'LOG_LEVEL',
  'ENGINE_STOP_MODE',
  'ENGINE_STOP_TIMEOUT_MS',
  'ENGINE_METRICS_INTERVAL_MS',
  'ENGINE_LOCK_LIFE_MS',
  'ENGINE_LOCK_RENEW_INTERVAL_MS',
  'ENGINE_LOCK_ACQUIRE_INTERVAL_MS',
  'ENGINE_ROOM_ID',
] as const;

export const DEFAULT_EPHEMERAL_CHAIN_LENGTH = 10_000;
export const MAX_DEVELOPMENT_CHAIN_LENGTH = 10_000_000;
export const DEFAULT_STOP_TIMEOUT_MS = 120_000;
export const DEFAULT_METRICS_INTERVAL_MS = 10_000;

function present(value: string | undefined): value is string {
  return value !== undefined && value !== '';
}

function oneOf<T extends string>(values: readonly T[], raw: string): T | null {
  return values.find((value) => value === raw) ?? null;
}

export function readEngineProcessConfig(env: Environment): ConfigResult {
  const refusals: ConfigRefusal[] = [];
  const refuse = (code: string, variable: string): void => {
    refusals.push({ code, variable });
  };
  /** An optional whole number of milliseconds (or a length) in `[min, max]`. */
  const integer = (variable: string, min: number, max: number): number | undefined => {
    const raw = env[variable];
    if (!present(raw)) return undefined;
    const value = /^\d{1,12}$/.test(raw) ? Number(raw) : Number.NaN;
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      refuse('ENGINE_SETTING_INVALID', variable);
      return undefined;
    }
    return value;
  };

  // D-085 point 5: anything but `development` or `test`, absent included, is strict.
  const development = isDevelopmentEnvironment(env);

  const redisUrl = env['REDIS_URL'];
  if (!present(redisUrl)) {
    refuse('REDIS_URL_MISSING', 'REDIS_URL');
  } else if (!/^rediss?:\/\/\S+$/.test(redisUrl)) {
    refuse('REDIS_URL_INVALID', 'REDIS_URL');
  }

  const publicSalt = env['PUBLIC_SALT'];
  if (!present(publicSalt)) {
    refuse('PUBLIC_SALT_MISSING', 'PUBLIC_SALT');
  } else if (!validate(publicSaltSchema, publicSalt).ok) {
    refuse('INVALID_PUBLIC_SALT', 'PUBLIC_SALT');
  }

  let seedChain: SeedChainSetting | null = null;
  const rawSource = env['SEED_CHAIN_SOURCE'];
  const source = present(rawSource) ? oneOf(SEED_CHAIN_SOURCES, rawSource) : null;
  if (!present(rawSource)) {
    // Never a default: a seed chain is not something an engine picks by itself.
    refuse('SEED_CHAIN_SOURCE_MISSING', 'SEED_CHAIN_SOURCE');
  } else if (source === null) {
    refuse('SEED_CHAIN_SOURCE_INVALID', 'SEED_CHAIN_SOURCE');
  } else if (source === 'vault') {
    seedChain = { source };
  } else if (!development) {
    // A chain in a file or made up at start-up is development material (SPEC §4).
    refuse('SEED_CHAIN_SOURCE_FORBIDDEN_OUTSIDE_DEVELOPMENT', 'SEED_CHAIN_SOURCE');
  } else if (source === 'file') {
    const file = env['SEED_CHAIN_FILE'];
    if (!present(file)) {
      refuse('SEED_CHAIN_FILE_MISSING', 'SEED_CHAIN_FILE');
    } else {
      seedChain = { source, file };
    }
  } else {
    seedChain = { source, length: integer('SEED_CHAIN_LENGTH', 1, MAX_DEVELOPMENT_CHAIN_LENGTH) ?? DEFAULT_EPHEMERAL_CHAIN_LENGTH };
  }

  const rawLevel = env['LOG_LEVEL'];
  const logLevel = present(rawLevel) ? oneOf(LOG_LEVELS, rawLevel) : 'info';
  if (logLevel === null) {
    refuse('LOG_LEVEL_INVALID', 'LOG_LEVEL');
  }

  const rawStopMode = env['ENGINE_STOP_MODE'];
  const stopMode = present(rawStopMode) ? oneOf(STOP_MODES, rawStopMode) : 'immediate';
  if (stopMode === null) {
    refuse('ENGINE_STOP_MODE_INVALID', 'ENGINE_STOP_MODE');
  }

  const stopTimeoutMs = integer('ENGINE_STOP_TIMEOUT_MS', 0, 3_600_000) ?? DEFAULT_STOP_TIMEOUT_MS;
  const metricsIntervalMs = integer('ENGINE_METRICS_INTERVAL_MS', 0, 3_600_000) ?? DEFAULT_METRICS_INTERVAL_MS;
  if (metricsIntervalMs !== 0 && metricsIntervalMs < 100) {
    refuse('ENGINE_SETTING_INVALID', 'ENGINE_METRICS_INTERVAL_MS');
  }
  const lockLifeMs = integer('ENGINE_LOCK_LIFE_MS', 1, 600_000);
  const lockRenewIntervalMs = integer('ENGINE_LOCK_RENEW_INTERVAL_MS', 1, 600_000);
  const lockAcquireIntervalMs = integer('ENGINE_LOCK_ACQUIRE_INTERVAL_MS', 1, 600_000);

  const rawRoomId = env['ENGINE_ROOM_ID'];
  const roomId = present(rawRoomId) ? rawRoomId : null;
  if (roomId !== null && !validate(roomIdSchema, roomId).ok) {
    refuse('ENGINE_ROOM_ID_INVALID', 'ENGINE_ROOM_ID');
  }

  if (refusals.length > 0 || !present(redisUrl) || !present(publicSalt) || seedChain === null || logLevel === null || stopMode === null) {
    return { ok: false, refusals };
  }
  return {
    ok: true,
    config: { development, redisUrl, publicSalt, seedChain, logLevel, stopMode, stopTimeoutMs, metricsIntervalMs, lockLifeMs, lockRenewIntervalMs, lockAcquireIntervalMs, roomId },
  };
}
