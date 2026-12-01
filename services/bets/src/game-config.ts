import type { DbNoticeVerdict, DbNoticeVerdictReason } from '@shivala/db';
import type { DrawParameterScheduleResponse, GameConfig, GameConfigKey, NoticeBoundChange, NoticeBoundGameConfigKey } from '@shivala/protocol';
import {
  DRAW_PARAMETER_SCHEDULE_MAX,
  GAME_CONFIG_KEYS,
  GAME_CONFIG_VALUE_SCHEMAS,
  NOTICE_BOUND_GAME_CONFIG_KEYS,
  NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY,
  TEST_GAME_CONFIG,
  earliestPublicationToEngineAtMs,
  gameConfigSchema,
  isAnnouncementCommittedPromptly,
  satisfiesDrawParameterNotice,
} from '@shivala/protocol';
import * as v from 'valibot';

/**
 * The game configuration read from `game_config` (PLAN J2-M5; D-015, D-030, D-055, D-063,
 * D-071, D-072, D-077). Pure functions: rows in, decisions out. No database, no clock of its
 * own — every instant is an integer of milliseconds read on the DATABASE clock by the caller.
 *
 * Vocabulary:
 * - a row is the FIRST of its key when no row of that key has a lower id: it is a starting
 *   value, not a change, and has no notice (D-055, rule 4);
 * - a CHANGE is any later row of one of the five keys bound by the notice. It counts only
 *   once the service has ACCEPTED it (verdict recorded once, D-072); a change that is
 *   rejected is never applied, never published, never listed;
 * - a row of any other key applies from its `valid_from` (D-015): to the next round.
 */

export interface NoticeVerdict {
  readonly verdict: DbNoticeVerdict;
  readonly reason: DbNoticeVerdictReason;
}

/** One row of `game_config`, with the instant its insertion was committed and its recorded verdict. */
export interface GameConfigRow {
  readonly id: number;
  readonly key: string;
  readonly value: unknown;
  /** `created_at`: the announcement (database clock at the INSERT). */
  readonly createdAtMs: number;
  /** `valid_from`: the entry into force. */
  readonly validFromMs: number;
  /** `pg_xact_commit_timestamp(xmin)`, or `null` when the server has none for the row. */
  readonly committedAtMs: number | null;
  /** The verdict recorded in `game_config_notice_verdicts`, or `null` when none is. */
  readonly verdict: NoticeVerdict | null;
}

export interface JudgementOptions {
  /** Development only: a change whose commit instant is unknown is accepted on its `created_at` alone. */
  readonly development: boolean;
}

const isKnownKey = (key: string): key is GameConfigKey => (GAME_CONFIG_KEYS as readonly string[]).includes(key);
const isBoundKey = (key: string): key is NoticeBoundGameConfigKey => (NOTICE_BOUND_GAME_CONFIG_KEYS as readonly string[]).includes(key);
const hasValidValue = (row: GameConfigRow): boolean => isKnownKey(row.key) && v.is(GAME_CONFIG_VALUE_SCHEMAS[row.key], row.value);

/** Ids of the rows that are the first of their key. */
function firstRowIds(rows: readonly GameConfigRow[]): ReadonlySet<number> {
  const first = new Map<string, number>();
  for (const row of rows) {
    const known = first.get(row.key);
    if (known === undefined || row.id < known) first.set(row.key, row.id);
  }
  return new Set(first.values());
}

/** `true` for a row the notice binds: a later row of one of the five keys. */
export function isNoticeBoundChange(row: GameConfigRow, rows: readonly GameConfigRow[]): boolean {
  return isBoundKey(row.key) && !firstRowIds(rows).has(row.id);
}

interface Applicable {
  readonly row: GameConfigRow;
  readonly key: GameConfigKey;
  readonly change: boolean;
}

/** The rows that count: known key, valid value, and — for a change — an accepted verdict. */
function applicableRows(rows: readonly GameConfigRow[], verdicts: ReadonlyMap<number, NoticeVerdict> = new Map()): Applicable[] {
  const first = firstRowIds(rows);
  const kept: Applicable[] = [];
  for (const row of rows) {
    if (!isKnownKey(row.key) || !hasValidValue(row)) continue;
    const change = isBoundKey(row.key) && !first.has(row.id);
    if (change && (verdicts.get(row.id) ?? row.verdict)?.verdict !== 'ACCEPTED') continue;
    kept.push({ row, key: row.key, change });
  }
  return kept;
}

/**
 * The row of `key` in force at `atMs`: the latest change in force when there is one, else the
 * first row of the key once its own `valid_from` is reached. `guard` is the margin a CHANGE
 * waits after its `valid_from` (0 for the public calendar, `NOTICE_PUBLICATION_GUARD_MS` for
 * what is handed to the engine: D-071).
 */
function rowInForce(applicable: readonly Applicable[], key: GameConfigKey, atMs: number, guarded: boolean): GameConfigRow | undefined {
  let best: Applicable | undefined;
  for (const entry of applicable) {
    if (entry.key !== key) continue;
    const from = entry.change && guarded ? earliestPublicationToEngineAtMs(entry.row.validFromMs) : entry.row.validFromMs;
    if (from > atMs) continue;
    if (best === undefined || (entry.change && !best.change)) best = entry;
    else if (entry.change === best.change && (entry.row.validFromMs > best.row.validFromMs || (entry.row.validFromMs === best.row.validFromMs && entry.row.id > best.row.id))) best = entry;
  }
  return best?.row;
}

// ---------------------------------------------------------------------------
// D-072: the verdict, given once
// ---------------------------------------------------------------------------

const PAIRED_LIMITS: Readonly<Partial<Record<GameConfigKey, GameConfigKey>>> = { maxBet: 'maxPayoutPerBet', maxPayoutPerBet: 'maxBet' };

/**
 * D-063 rule 5, D-077: `maxBet` never exceeds `maxPayoutPerBet`, at any instant of the reign
 * of the candidate — at its own entry into force, and at every later change of the other key
 * that is already accepted, until the next accepted change of its own key.
 */
function keepsLimitsCoherent(candidate: GameConfigRow, key: GameConfigKey, accepted: readonly Applicable[]): boolean {
  const partner = PAIRED_LIMITS[key];
  if (partner === undefined) return true;
  const withCandidate = [...accepted, { row: candidate, key, change: true }];
  const end = Math.min(...accepted.filter((entry) => entry.key === key && entry.change && entry.row.validFromMs > candidate.validFromMs).map((entry) => entry.row.validFromMs), Number.POSITIVE_INFINITY);
  const instants = [candidate.validFromMs, ...accepted.filter((entry) => entry.key === partner && entry.row.validFromMs > candidate.validFromMs && entry.row.validFromMs < end).map((entry) => entry.row.validFromMs)];
  for (const atMs of instants) {
    const maxBet = rowInForce(withCandidate, 'maxBet', atMs, false)?.value;
    const maxPayout = rowInForce(withCandidate, 'maxPayoutPerBet', atMs, false)?.value;
    if (typeof maxBet === 'number' && typeof maxPayout === 'number' && maxBet > maxPayout) return false;
  }
  return true;
}

/**
 * Judges every change that has no recorded verdict yet, oldest first (a verdict may depend on
 * the changes accepted before it). Returns the verdicts to record, by row id; the recorded
 * ones are never judged again — not even when the commit instant has since disappeared.
 *
 * A change is accepted only if, in this order: its value is valid; it leaves the full notice
 * (`valid_from >= created_at + 24 h`); its key did not already have four pending changes when
 * it was announced (D-071); the commit that made it readable came at most 5 s after its
 * announcement (D-072) — unknown commit instant: refused, except in development; and it keeps
 * `maxBet <= maxPayoutPerBet` (D-077).
 */
export function judgeUnjudgedChanges(rows: readonly GameConfigRow[], options: JudgementOptions): ReadonlyMap<number, NoticeVerdict & { readonly committedAtMs: number | null }> {
  const first = firstRowIds(rows);
  const ordered = [...rows].sort((a, b) => a.id - b.id);
  const fresh = new Map<number, NoticeVerdict & { readonly committedAtMs: number | null }>();
  for (const row of ordered) {
    if (!isBoundKey(row.key) || first.has(row.id) || row.verdict !== null) continue;
    const key = row.key;
    const judge = (): NoticeVerdict => {
      if (!hasValidValue(row)) return { verdict: 'REJECTED', reason: 'VALUE_INVALID' };
      if (!satisfiesDrawParameterNotice({ announcedAtMs: row.createdAtMs, effectiveAtMs: row.validFromMs })) return { verdict: 'REJECTED', reason: 'NOTICE_TOO_SHORT' };
      const pendingBefore = ordered.filter((other) => other.key === key && other.id < row.id && other.validFromMs > row.createdAtMs).length;
      if (pendingBefore >= NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY) return { verdict: 'REJECTED', reason: 'PENDING_CAP_EXCEEDED' };
      if (row.committedAtMs === null && !options.development) return { verdict: 'REJECTED', reason: 'COMMIT_INSTANT_UNKNOWN' };
      if (row.committedAtMs !== null && !isAnnouncementCommittedPromptly(row.createdAtMs, row.committedAtMs)) return { verdict: 'REJECTED', reason: 'COMMITTED_TOO_LATE' };
      if (!keepsLimitsCoherent(row, key, applicableRows(rows, fresh))) return { verdict: 'REJECTED', reason: 'LIMITS_INCOHERENT' };
      return { verdict: 'ACCEPTED', reason: row.committedAtMs === null ? 'COMMIT_INSTANT_UNKNOWN_IN_DEVELOPMENT' : 'NOTICE_RESPECTED' };
    };
    fresh.set(row.id, { ...judge(), committedAtMs: row.committedAtMs });
  }
  return fresh;
}

// ---------------------------------------------------------------------------
// D-030: the configuration handed to the engine
// ---------------------------------------------------------------------------

export type EngineConfigResolution =
  | { readonly status: 'OK'; readonly config: GameConfig; readonly configVersion: number; readonly defaultedKeys: readonly GameConfigKey[] }
  /** Outside development: a key has no value in force. The service does not start. */
  | { readonly status: 'MISSING_KEYS'; readonly keys: readonly GameConfigKey[]; readonly configVersion: number }
  /** The values in force do not make a coherent configuration: not published, the previous one is kept (D-063 rule 5). */
  | { readonly status: 'INCOHERENT'; readonly issues: readonly string[]; readonly configVersion: number };

/**
 * The configuration a round created at `nowMs` (database clock) must use, as the engine may
 * receive it: the latest valid value of every key, a change of a bound key counting only
 * `NOTICE_PUBLICATION_GUARD_MS` after its entry into force (D-071).
 *
 * `configVersion` is 1 + the number of rows that count at `nowMs`. Rows are never deleted, a
 * verdict never changes and time only moves forward: the number never decreases, and it grows
 * exactly when the set of rows that count grows. It needs no memory of its own, so every
 * replica and every restart computes the same version for the same configuration.
 */
export function resolveEngineConfig(rows: readonly GameConfigRow[], nowMs: number, options: JudgementOptions): EngineConfigResolution {
  const applicable = applicableRows(rows);
  const counted = applicable.filter((entry) => (entry.change ? earliestPublicationToEngineAtMs(entry.row.validFromMs) : entry.row.validFromMs) <= nowMs).length;
  const configVersion = counted + 1;
  const values: Partial<Record<GameConfigKey, unknown>> = {};
  const missing: GameConfigKey[] = [];
  for (const key of GAME_CONFIG_KEYS) {
    const row = rowInForce(applicable, key, nowMs, true);
    if (row !== undefined) values[key] = row.value;
    else missing.push(key);
  }
  if (missing.length > 0) {
    if (!options.development) return { status: 'MISSING_KEYS', keys: missing, configVersion };
    // Development only: the fictitious test values (GAME-RULES §5.2), never a default elsewhere.
    for (const key of missing) values[key] = TEST_GAME_CONFIG[key];
  }
  const parsed = v.safeParse(gameConfigSchema, values);
  if (!parsed.success) return { status: 'INCOHERENT', issues: parsed.issues.map((issue) => issue.message), configVersion };
  return { status: 'OK', config: parsed.output, configVersion, defaultedKeys: missing };
}

/** Earliest instant after `nowMs` at which `resolveEngineConfig` may give another answer, or `null`. */
export function nextEngineConfigChangeAtMs(rows: readonly GameConfigRow[], nowMs: number): number | null {
  const instants = applicableRows(rows)
    .map((entry) => (entry.change ? earliestPublicationToEngineAtMs(entry.row.validFromMs) : entry.row.validFromMs))
    .filter((atMs) => atMs > nowMs);
  return instants.length === 0 ? null : Math.min(...instants);
}

// ---------------------------------------------------------------------------
// D-055, D-063, D-071: the public calendar
// ---------------------------------------------------------------------------

/** A value of the five bound keys is missing: the calendar cannot be built. Outside development only. */
export class GameConfigIncompleteError extends Error {
  override readonly name = 'GameConfigIncompleteError';
}

const toChange = (row: GameConfigRow): NoticeBoundChange => ({ key: row.key, value: row.value, announcedAtMs: row.createdAtMs, effectiveAtMs: row.validFromMs }) as NoticeBoundChange;

/**
 * The answer of `drawParameterSchedule` at `asOfMs` (database clock): the values in force of
 * the five bound keys, EVERY accepted change still pending (at most four per key), then the
 * latest change in force of each key, then the others, most recent first (D-071). The caller
 * validates it against `drawParameterScheduleResponseSchema` before it leaves.
 *
 * "In force" is the calendar rule (`valid_from <= asOfMs`); the engine receives a change a few
 * seconds later (D-071), which no round opened in between contradicts.
 */
export function buildDrawParameterSchedule(rows: readonly GameConfigRow[], asOfMs: number, options: JudgementOptions): DrawParameterScheduleResponse {
  const applicable = applicableRows(rows);
  const inForce = (key: NoticeBoundGameConfigKey): unknown => {
    const row = rowInForce(applicable, key, asOfMs, false);
    if (row !== undefined) return row.value;
    if (!options.development) throw new GameConfigIncompleteError(`game_config has no value in force for ${key}`);
    return TEST_GAME_CONFIG[key];
  };
  const changes = applicable.filter((entry) => entry.change).map((entry) => entry.row);
  const pending = changes.filter((row) => row.validFromMs > asOfMs).sort((a, b) => a.validFromMs - b.validFromMs || a.id - b.id);
  const past = changes.filter((row) => row.validFromMs <= asOfMs).sort((a, b) => b.validFromMs - a.validFromMs || b.id - a.id);
  const latest = NOTICE_BOUND_GAME_CONFIG_KEYS.map((key) => past.find((row) => row.key === key)).filter((row): row is GameConfigRow => row !== undefined);
  const others = past.filter((row) => !latest.includes(row));
  const listed = [...pending, ...latest, ...others].slice(0, DRAW_PARAMETER_SCHEDULE_MAX);
  return {
    asOfMs,
    current: { houseEdgeBps: inForce('houseEdgeBps'), maxMultiplierCents: inForce('maxMultiplierCents') },
    currentLimits: { maxPayoutPerBet: inForce('maxPayoutPerBet'), maxBet: inForce('maxBet'), maxRoundExposure: inForce('maxRoundExposure') },
    changes: listed.map(toChange),
  } as DrawParameterScheduleResponse;
}

/** The public form of an accepted change, for `parameters.announced`. */
export function announcedChange(row: GameConfigRow): NoticeBoundChange {
  return toChange(row);
}

/** Rows whose key the protocol does not know, or whose value its schema refuses: reported, never applied. */
export function unusableRows(rows: readonly GameConfigRow[]): readonly GameConfigRow[] {
  return rows.filter((row) => !hasValidValue(row));
}
