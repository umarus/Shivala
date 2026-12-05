import { DB_LEGACY_OPERATOR_ID, DATABASE_SESSION_FACTS_SQL, GAME_CONFIG_CLOCK_SQL, GAME_CONFIG_ROWS_OF_OPERATOR_SQL, GAME_CONFIG_ROWS_SQL, RECORD_NOTICE_VERDICT_SQL } from '@shivala/db';
import type { DbNoticeVerdict, DbNoticeVerdictReason } from '@shivala/db';
import type { DrawParameterScheduleResponse, GameConfigKey, GameConfigSnapshot, OperatorCurrency } from '@shivala/protocol';
import type { DrawParameterScheduleResponse as MultiOperatorDrawParameterScheduleResponse } from '@shivala/protocol/multi-operator';
import { drawParameterScheduleResponseSchema as multiOperatorDrawParameterScheduleResponseSchema } from '@shivala/protocol/multi-operator';
import { DEFAULT_ROOM_ID, GAME_CONFIG_KEY_SCOPES, REDIS_KEYS, drawParameterScheduleResponseSchema, gameConfigSnapshotSchema } from '@shivala/protocol';
import type { Redis } from 'ioredis';
import type pg from 'pg';
import * as v from 'valibot';

import type { GameConfigRow, NoticeVerdict } from './game-config.js';
import { announcedChange, buildDrawParameterSchedule, judgeUnjudgedChanges, nextEngineConfigChangeAtMs, resolveEngineConfig, unusableRows } from './game-config.js';
import type { AlertSink, BetsAlert, BetsBroadcaster, BetsEventSink, BetsLogger, WallClock } from './ports.js';
import { silentLogger, systemWallClock } from './ports.js';
import { UnknownOperatorError } from './ops-v2.js';
import { publishValidated, silentBroadcaster } from './publications.js';

/**
 * The game configuration service of the bets service (PLAN J2-M5; ARCHITECTURE §8.6).
 *
 * - reads `game_config` — the bets service is the only reader (D-030);
 * - judges once every change of a key bound by the 24 h notice and records its verdict
 *   (D-055, D-063, D-071, D-072); a rejected change is never applied: alert
 *   `DRAW_PARAMETER_NOTICE_VIOLATED`, the previous value stays in force;
 * - hands the complete configuration to the engine through Redis only: the key
 *   `REDIS_KEYS.gameConfig`, then the durable event `bets.config_published` — at every start
 *   and every time the configuration in force changes. The engine applies it to the next
 *   round it creates, never to a round in progress;
 * - answers `drawParameterSchedule`: the values in force and the announced changes.
 *
 * Every instant is read on the DATABASE clock. The service keeps no state that matters: the
 * version of a configuration is computed from the rows (`resolveEngineConfig`), so a restart,
 * or another replica, publishes the same version for the same configuration.
 */

/** `true` in development and in tests only (`NODE_ENV`). Anything else is treated as a real environment. */
export function isDevelopmentEnvironment(env: Readonly<Record<string, string | undefined>>): boolean {
  return env['NODE_ENV'] === 'development' || env['NODE_ENV'] === 'test';
}

// ---------------------------------------------------------------------------
// Start conditions (D-072, D-075)
// ---------------------------------------------------------------------------

export const CONFIG_START_REFUSALS = ['COMMIT_TIMESTAMPS_NOT_TRACKED', 'DATABASE_SUPERUSER', 'DATABASE_TABLE_OWNER', 'DATABASE_EXCESSIVE_RIGHTS', 'GAME_CONFIG_KEY_MISSING', 'GAME_CONFIG_INCOHERENT'] as const;
export type ConfigStartRefusal = (typeof CONFIG_START_REFUSALS)[number];

/** The service must not start. The message names what to fix; it never holds a secret or a connection string. */
export class ConfigStartupError extends Error {
  override readonly name = 'ConfigStartupError';
  readonly code: ConfigStartRefusal;

  constructor(code: ConfigStartRefusal, message: string) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

/** What the session says of itself (`DATABASE_SESSION_FACTS_SQL`). */
export interface DatabaseSessionFacts {
  readonly sessionUser: string;
  readonly currentUser: string;
  readonly tracksCommitTimestamps: boolean;
  readonly superuser: boolean;
  readonly ownsTables: boolean;
  readonly excessiveRights: boolean;
}

/** Why a session with these facts must not serve, most serious first. Empty: it may. */
export function sessionRefusals(facts: DatabaseSessionFacts): readonly { readonly code: ConfigStartRefusal; readonly message: string }[] {
  const refusals: { code: ConfigStartRefusal; message: string }[] = [];
  if (facts.superuser) refusals.push({ code: 'DATABASE_SUPERUSER', message: `the database role ${facts.sessionUser} is a superuser: a service connects with a login that is a member of shivala_bets and nothing else (D-075)` });
  if (facts.ownsTables) refusals.push({ code: 'DATABASE_TABLE_OWNER', message: `the database role ${facts.sessionUser} owns tables of the schema (or is a member of their owner): it could disable their triggers (D-075)` });
  if (facts.excessiveRights) refusals.push({ code: 'DATABASE_EXCESSIVE_RIGHTS', message: `the database role ${facts.currentUser} may DELETE, TRUNCATE or create objects: a service holds none of these rights (D-075)` });
  if (!facts.tracksCommitTimestamps) refusals.push({ code: 'COMMIT_TIMESTAMPS_NOT_TRACKED', message: 'the PostgreSQL server runs without track_commit_timestamp = on: the notice period cannot be re-checked (D-072)' });
  return refusals;
}

export async function readDatabaseSessionFacts(db: Pick<pg.Pool, 'query'>): Promise<DatabaseSessionFacts> {
  const { rows } = await db.query<{ session_user_name: string; current_user_name: string; tracks_commit_timestamps: boolean; superuser: boolean; owns_tables: boolean; excessive_rights: boolean }>(DATABASE_SESSION_FACTS_SQL);
  const row = rows[0];
  if (row === undefined) throw new Error('the database gave no answer about the session');
  return { sessionUser: row.session_user_name, currentUser: row.current_user_name, tracksCommitTimestamps: row.tracks_commit_timestamps, superuser: row.superuser, ownsTables: row.owns_tables, excessiveRights: row.excessive_rights };
}

// ---------------------------------------------------------------------------
// Publication to the engine (D-030): Redis only
// ---------------------------------------------------------------------------

/** Where the current snapshot is kept for an engine that starts (`REDIS_KEYS.gameConfig`). */
export interface GameConfigSnapshotStore {
  /** Writes the snapshot unless a HIGHER version is already there. Returns whether it was written. Rejects when Redis did not answer. */
  put(snapshot: GameConfigSnapshot): Promise<boolean>;
}

/** A replica that is late must not put an older configuration back: compare, then set, in one step. Also used for the configuration of a room (`room-mode.ts`). */
export const PUT_SNAPSHOT_LUA = `
local current = redis.call('GET', KEYS[1])
if current then
  local ok, decoded = pcall(cjson.decode, current)
  if ok and type(decoded) == 'table' and type(decoded.configVersion) == 'number' and decoded.configVersion > tonumber(ARGV[2]) then
    return 0
  end
end
redis.call('SET', KEYS[1], ARGV[1])
return 1`;

export class RedisGameConfigSnapshotStore implements GameConfigSnapshotStore {
  readonly #redis: Redis;
  readonly #key: string;

  constructor(redis: Redis, options: { readonly key?: string } = {}) {
    this.#redis = redis;
    this.#key = options.key ?? REDIS_KEYS.gameConfig;
  }

  async put(snapshot: GameConfigSnapshot): Promise<boolean> {
    const valid = v.parse(gameConfigSnapshotSchema, snapshot);
    return (await this.#redis.eval(PUT_SNAPSHOT_LUA, 1, this.#key, JSON.stringify(valid), String(valid.configVersion))) === 1;
  }
}

// ---------------------------------------------------------------------------
// The service
// ---------------------------------------------------------------------------

export interface GameConfigServiceDependencies {
  readonly pool: pg.Pool;
  /** Durable stream bets service -> engine (`bets.config_published`). */
  readonly events: BetsEventSink;
  readonly snapshots: GameConfigSnapshotStore;
  /** `true` in development and in tests only (`isDevelopmentEnvironment`). Decides what refuses to start. */
  readonly development: boolean;
  readonly alerts?: AlertSink;
  readonly logger?: BetsLogger;
  /** Broadcast to the gateways (`parameters.announced`). Default: publishes nothing. */
  readonly broadcaster?: BetsBroadcaster;
  readonly clock?: WallClock;
  /** Written in `game_config_notice_verdicts.recorded_by`. Default `bets-service`. */
  readonly recordedBy?: string;
  /**
   * Test hook: what the server answers for the commit instant of a row. Default: what the
   * query read. Lets a test play a server that no longer holds a commit timestamp.
   */
  readonly commitInstantOf?: (row: GameConfigRow) => number | null;
}

export interface ConfigRefreshReport {
  /** Database clock of this reading (moved by `clockAdvanceMs`). */
  readonly asOfMs: number;
  /** Verdicts this call recorded, by `game_config.id`. */
  readonly recorded: readonly { readonly configId: number; readonly key: string; readonly verdict: DbNoticeVerdict; readonly reason: DbNoticeVerdictReason }[];
  /** The snapshot this call handed to the engine, or `null` when nothing was published. */
  readonly published: GameConfigSnapshot | null;
  /** Why nothing new could be published although the configuration changed, or `null`. */
  readonly blocked: 'MISSING_KEYS' | 'INCOHERENT' | null;
  /** Earliest database instant at which the configuration in force may change again, or `null`. */
  readonly nextChangeAtMs: number | null;
}

interface Reading {
  readonly rows: readonly GameConfigRow[];
  readonly nowMs: number;
  readonly chainWatermark: number | null;
  /** `null`: the room `main` and the legacy operator (the configuration of the engine). Otherwise the room and THIS operator (J6-M3). */
  readonly operator: { readonly operatorId: string; readonly currency: OperatorCurrency } | null;
}

const describe = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

export class GameConfigService {
  readonly #deps: GameConfigServiceDependencies;
  readonly #alerts: AlertSink;
  readonly #logger: BetsLogger;
  readonly #broadcaster: BetsBroadcaster;
  readonly #clock: WallClock;
  /** Highest version this process handed to the engine (key AND event written). */
  #publishedVersion = 0;
  #current: GameConfigSnapshot | null = null;
  /** The last versions this process published, whole (sixteen keys): the operator part of a round of the room (J6-M3, `room-mode.ts`). */
  readonly #published = new Map<number, GameConfigSnapshot['config']>();
  /** Problems already reported by this process: one alert per row, or per blocked version. */
  readonly #reported = new Set<string>();
  #refreshing: Promise<ConfigRefreshReport> | null = null;

  constructor(deps: GameConfigServiceDependencies) {
    this.#deps = deps;
    this.#alerts = deps.alerts ?? { raise: (): void => undefined };
    this.#logger = deps.logger ?? silentLogger;
    this.#broadcaster = deps.broadcaster ?? silentBroadcaster;
    this.#clock = deps.clock ?? systemWallClock;
  }

  /**
   * J6-M3, room mode: the whole configuration (sixteen keys) of a version this process published,
   * or `null` when it does not know it (published by another replica, or forgotten). The engine
   * of a room only knows the nine keys of the room; the legacy operator's keys of its round are
   * those of the same version.
   */
  configOfVersion(configVersion: number): GameConfigSnapshot['config'] | null {
    return this.#published.get(configVersion) ?? null;
  }

  /** The last snapshot this process handed to the engine, or `null` before `start()`. */
  get current(): GameConfigSnapshot | null {
    return this.#current;
  }

  /**
   * What must hold before the service serves. Outside development it REFUSES TO START — it
   * throws `ConfigStartupError` — when the session is a superuser or owns the tables (D-075),
   * when the server does not track commit timestamps (D-072), or when a key of the
   * configuration has no value in force (the message names the keys). In development the same
   * facts are logged as warnings. Then the configuration is published: the engine cannot start
   * without it (D-030), and a restart of this service publishes it again.
   */
  async start(): Promise<GameConfigSnapshot> {
    const refusals = sessionRefusals(await readDatabaseSessionFacts(this.#deps.pool));
    for (const refusal of refusals) {
      if (!this.#deps.development) throw new ConfigStartupError(refusal.code, refusal.message);
      this.#logger.warn('config_start_condition_ignored_in_development', { code: refusal.code });
    }
    const reading = await this.#judge(await this.#read(0));
    const resolution = resolveEngineConfig(reading.rows, reading.nowMs, this.#deps);
    if (resolution.status === 'MISSING_KEYS') {
      throw new ConfigStartupError('GAME_CONFIG_KEY_MISSING', `game_config has no value in force for: ${resolution.keys.join(', ')}. Insert them before starting (GAME-RULES §5.2; docs/RUNBOOK.md)`);
    }
    if (resolution.status === 'INCOHERENT') {
      throw new ConfigStartupError('GAME_CONFIG_INCOHERENT', `the values in force do not make a valid configuration: ${resolution.issues.join('; ')}`);
    }
    this.#warnDefaults(resolution.defaultedKeys);
    const snapshot = this.#snapshot(resolution.config, resolution.configVersion, reading.chainWatermark);
    // At every start, even when this very version is already in Redis (D-030).
    await this.#handToEngine(snapshot);
    return snapshot;
  }

  /**
   * One turn of the configuration: judges the changes that have no verdict yet, announces the
   * accepted ones (`parameters.announced`, after the commit of their insertion: D-072), and
   * hands a new snapshot to the engine when the configuration in force changed. Concurrent
   * calls share one turn. `clockAdvanceMs` moves the database clock forward for this turn
   * only: it exists for the tests (24 hours cannot be waited for).
   */
  refresh(clockAdvanceMs = 0): Promise<ConfigRefreshReport> {
    if (this.#refreshing !== null && clockAdvanceMs === 0) return this.#refreshing;
    const turn = this.#refresh(clockAdvanceMs).finally(() => {
      if (this.#refreshing === turn) this.#refreshing = null;
    });
    if (clockAdvanceMs === 0) this.#refreshing = turn;
    return turn;
  }

  /**
   * `drawParameterSchedule` of the internal API (D-055, D-063, D-071, D-077): validated
   * against its schema before it leaves. A change without a verdict is judged first, so that
   * the calendar never lists a change the service would not apply.
   */
  async schedule(clockAdvanceMs = 0): Promise<DrawParameterScheduleResponse> {
    const reading = await this.#judge(await this.#read(clockAdvanceMs));
    return v.parse(drawParameterScheduleResponseSchema, buildDrawParameterSchedule(reading.rows, reading.nowMs, this.#deps));
  }

  async #refresh(clockAdvanceMs: number): Promise<ConfigRefreshReport> {
    const before = await this.#read(clockAdvanceMs);
    const recorded: ConfigRefreshReport['recorded'][number][] = [];
    const reading = await this.#judge(before, recorded);
    const nextChangeAtMs = nextEngineConfigChangeAtMs(reading.rows, reading.nowMs);
    const resolution = resolveEngineConfig(reading.rows, reading.nowMs, this.#deps);
    const report = (published: GameConfigSnapshot | null, blocked: ConfigRefreshReport['blocked']): ConfigRefreshReport => ({ asOfMs: reading.nowMs, recorded, published, blocked, nextChangeAtMs });

    if (resolution.status !== 'OK') {
      // D-063 rule 5: nothing incoherent or incomplete is handed to the engine; it keeps the previous configuration.
      const detail = resolution.status === 'MISSING_KEYS' ? resolution.keys.join(',') : resolution.issues.join('; ');
      this.#reportOnce(`blocked:${String(resolution.configVersion)}`, { code: 'GAME_CONFIG_NOT_PUBLISHED', context: { cause: resolution.status, configVersion: resolution.configVersion, detail, keptVersion: this.#publishedVersion } });
      return report(null, resolution.status);
    }
    if (resolution.configVersion <= this.#publishedVersion) return report(null, null);
    this.#warnDefaults(resolution.defaultedKeys);
    const snapshot = this.#snapshot(resolution.config, resolution.configVersion, reading.chainWatermark);
    await this.#handToEngine(snapshot);
    return report(snapshot, null);
  }

  /**
   * J6-M3 — `drawParameterSchedule` of `/internal/v2` for a player of `operatorId`: the two draw
   * parameters of the room, the three limits of ITS operator in minor units of its currency, and
   * their announced changes. The changes of that operator without a verdict are judged first and
   * announced to its players (the room mode routes them to that operator only).
   * Throws `UnknownOperatorError` for an operator that does not exist.
   */
  async scheduleOfOperator(operatorId: string, clockAdvanceMs = 0): Promise<MultiOperatorDrawParameterScheduleResponse> {
    const { rows } = await this.#deps.pool.query<{ currency: OperatorCurrency }>(`SELECT currency FROM operators WHERE id = $1`, [operatorId]);
    const currency = rows[0]?.currency;
    if (currency === undefined) throw new UnknownOperatorError(`unknown operator ${operatorId}`);
    const reading = await this.#judge(await this.#read(clockAdvanceMs, { operatorId, currency }));
    const single = buildDrawParameterSchedule(reading.rows, reading.nowMs, this.#deps);
    return v.parse(multiOperatorDrawParameterScheduleResponseSchema, { ...single, roomId: DEFAULT_ROOM_ID, operatorId, currency });
  }

  async #read(clockAdvanceMs: number, operator: Reading['operator'] = null): Promise<Reading> {
    type ConfigRowRecord = { id: string; key: string; value: unknown; created_at_ms: string; valid_from_ms: string; committed_at_ms: string | null; verdict: DbNoticeVerdict | null; reason: DbNoticeVerdictReason | null };
    const found = operator === null || operator.operatorId === DB_LEGACY_OPERATOR_ID ? await this.#deps.pool.query<ConfigRowRecord>(GAME_CONFIG_ROWS_SQL) : await this.#deps.pool.query<ConfigRowRecord>(GAME_CONFIG_ROWS_OF_OPERATOR_SQL, [operator.operatorId]);
    const clock = await this.#deps.pool.query<{ now_ms: string; chain_watermark: string | null }>(GAME_CONFIG_CLOCK_SQL);
    const now = clock.rows[0];
    if (now === undefined) throw new Error('the database gave no clock');
    const rows = found.rows.map((row): GameConfigRow => {
      const read: GameConfigRow = {
        id: Number(row.id),
        key: row.key,
        value: row.value,
        createdAtMs: Number(row.created_at_ms),
        validFromMs: Number(row.valid_from_ms),
        committedAtMs: row.committed_at_ms === null ? null : Number(row.committed_at_ms),
        verdict: row.verdict === null || row.reason === null ? null : ({ verdict: row.verdict, reason: row.reason } as NoticeVerdict),
      };
      return this.#deps.commitInstantOf === undefined ? read : { ...read, committedAtMs: this.#deps.commitInstantOf(read) };
    });
    for (const row of unusableRows(rows)) {
      this.#reportOnce(`unusable:${String(row.id)}`, { code: 'GAME_CONFIG_NOT_PUBLISHED', context: { cause: 'ROW_UNUSABLE', configId: row.id, key: row.key } });
    }
    return { rows, nowMs: Number(now.now_ms) + clockAdvanceMs, chainWatermark: now.chain_watermark === null ? null : Number(now.chain_watermark), operator };
  }

  /**
   * D-072: gives and records the verdict of every change that has none, then reads the rows
   * again — the RECORDED verdict is the truth, whoever recorded it. A change this process
   * accepted is announced; one it rejected raises `DRAW_PARAMETER_NOTICE_VIOLATED`.
   */
  async #judge(reading: Reading, recorded: ConfigRefreshReport['recorded'][number][] = []): Promise<Reading> {
    const fresh = judgeUnjudgedChanges(reading.rows, this.#deps);
    if (fresh.size === 0) {
      this.#recallRejectedPending(reading);
      return reading;
    }
    const mine = new Set<number>();
    for (const [configId, verdict] of fresh) {
      const inserted = await this.#deps.pool.query(RECORD_NOTICE_VERDICT_SQL, [configId, verdict.verdict, verdict.reason, verdict.committedAtMs, this.#deps.recordedBy ?? 'bets-service']);
      if (inserted.rowCount === 1) mine.add(configId);
    }
    const judged = await this.#read(0, reading.operator);
    const after: Reading = { ...judged, nowMs: reading.nowMs };
    for (const row of after.rows) {
      if (!mine.has(row.id) || row.verdict === null) continue;
      recorded.push({ configId: row.id, key: row.key, verdict: row.verdict.verdict, reason: row.verdict.reason });
      if (row.verdict.verdict === 'ACCEPTED') {
        this.#logger.info('config_change_accepted', { configId: row.id, key: row.key, effectiveAtMs: row.validFromMs });
        // A change of an operator's limit concerns the players of that operator only (room mode, J6-M3).
        const routing = (GAME_CONFIG_KEY_SCOPES as Readonly<Record<string, string>>)[row.key] === 'OPERATOR' ? (reading.operator ?? { operatorId: DB_LEGACY_OPERATOR_ID, currency: 'XOF' as const }) : undefined;
        publishValidated(this.#broadcaster, this.#logger, { kind: 'ALL' }, { type: 'parameters.announced', change: announcedChange(row) }, routing);
      } else {
        this.#reportRejected(row);
      }
    }
    this.#recallRejectedPending(after);
    return after;
  }

  /** A rejected change that is still ahead is recalled once by every process that starts: somebody must act before its date. */
  #recallRejectedPending(reading: Reading): void {
    for (const row of reading.rows) {
      if (row.verdict?.verdict === 'REJECTED' && row.validFromMs > reading.nowMs) this.#reportRejected(row);
    }
  }

  #reportRejected(row: GameConfigRow): void {
    this.#reportOnce(`rejected:${String(row.id)}`, {
      code: 'DRAW_PARAMETER_NOTICE_VIOLATED',
      context: { configId: row.id, key: row.key, reason: row.verdict?.reason ?? null, announcedAtMs: row.createdAtMs, effectiveAtMs: row.validFromMs, committedAtMs: row.committedAtMs },
    });
  }

  #snapshot(config: GameConfigSnapshot['config'], configVersion: number, chainWatermark: number | null): GameConfigSnapshot {
    return v.parse(gameConfigSnapshotSchema, { configVersion, config, chainWatermark, publishedAtMs: this.#clock.nowMs() });
  }

  /** The key first (an engine that starts reads it), then the durable event (a running engine follows it). */
  async #handToEngine(snapshot: GameConfigSnapshot): Promise<void> {
    try {
      const written = await this.#deps.snapshots.put(snapshot);
      if (!written) this.#logger.info('config_snapshot_superseded', { configVersion: snapshot.configVersion });
      await this.#deps.events.write({ type: 'bets.config_published', emittedAtMs: this.#clock.nowMs(), snapshot });
    } catch (error) {
      // Not handed over: the version stays owed, the next turn tries again.
      this.#logger.error('config_not_published', { configVersion: snapshot.configVersion, error: describe(error) });
      throw error;
    }
    this.#publishedVersion = Math.max(this.#publishedVersion, snapshot.configVersion);
    this.#current = snapshot;
    this.#published.set(snapshot.configVersion, snapshot.config);
    if (this.#published.size > 64) this.#published.delete(Math.min(...this.#published.keys()));
    this.#logger.info('config_published', { configVersion: snapshot.configVersion, chainWatermark: snapshot.chainWatermark });
  }

  #warnDefaults(keys: readonly GameConfigKey[]): void {
    if (keys.length > 0) this.#logger.warn('config_keys_defaulted_to_test_values', { keys: keys.join(','), development: this.#deps.development });
  }

  #reportOnce(mark: string, alert: BetsAlert): void {
    if (this.#reported.has(mark)) return;
    this.#reported.add(mark);
    this.#logger.warn('alert', { code: alert.code, ...alert.context });
    this.#alerts.raise(alert);
  }
}
