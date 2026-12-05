import { OPERATOR_RANGED_GAME_CONFIG_KEYS, ROOM_GAME_CONFIG_KEYS, OPERATOR_GAME_CONFIG_KEYS } from '@shivala/protocol';
import type { OperatorAllowedRanges } from '@shivala/protocol';
import type { UserScope } from '@shivala/protocol/backoffice';
import type { OperatorPlayState } from '@shivala/protocol/multi-operator';

import type { Tx } from '../database.js';
import { ApiError } from '../errors.js';
import type { HandlerInput } from '../server.js';
import { toInt, toMs } from '../users.js';

/**
 * Pieces shared by the handlers: cursors, the operators of a scope, the configuration in
 * force, the allowed ranges, the play state of an operator.
 */

// ---------------------------------------------------------------------------
// Cursors: opaque to the client, base64url of the sort key of the last item of the page
// ---------------------------------------------------------------------------

export function encodeCursor(key: readonly (string | number)[]): string {
  return Buffer.from(JSON.stringify(key), 'utf8').toString('base64url');
}

/** The sort key of a cursor, or `null` for the first page; a cursor that is not ours: `400`. */
export function decodeCursor(cursor: unknown, arity: number): (string | number)[] | null {
  if (cursor === null || cursor === undefined) return null;
  try {
    const key = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8')) as unknown;
    if (Array.isArray(key) && key.length === arity && key.every((part) => typeof part === 'string' || typeof part === 'number')) return key as (string | number)[];
  } catch {
    // falls through
  }
  throw new ApiError('INVALID_REQUEST');
}

/** A page from `limit + 1` rows: the extra row says there is a next page. */
export function pageFrom<TRow, TItem>(rows: readonly TRow[], limit: number, toItem: (row: TRow) => TItem, keyOf: (row: TRow) => readonly (string | number)[]) {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return { items: items.map(toItem), nextCursor: rows.length > limit && last !== undefined ? encodeCursor(keyOf(last)) : null };
}

export const limitOf = (input: HandlerInput): number => Number(input.query['limit']);

/** The operator a query names, or `null` for every operator of the user's scope (the RLS keeps the rest out). */
export const queryOperator = (input: HandlerInput): string | null => (typeof input.query['operatorId'] === 'string' ? input.query['operatorId'] : null);

export const scopeOperatorId = (scope: UserScope): string | null => (scope.kind === 'OPERATOR' ? scope.operatorId : null);

/** `ms` of a timestamp column read as text-free epoch milliseconds. */
export const EPOCH_MS = (column: string): string => `floor(extract(epoch FROM ${column}) * 1000)::bigint`;

// ---------------------------------------------------------------------------
// Operators
// ---------------------------------------------------------------------------

export interface OperatorRow extends Record<string, unknown> {
  id: string;
  name: string;
  legal_entity: string;
  country: string;
  currency: 'XOF' | 'EUR' | 'USD';
  time_zone: string;
  room_id: string;
  status: 'DRAFT' | 'TEST' | 'LIVE' | 'CLOSED';
  created_at: Date;
}

export const OPERATOR_COLUMNS = 'o.id, o.name, o.legal_entity, o.country, o.currency, o.time_zone, o.room_id, o.status, o.created_at';

/** Operators visible in the transaction (its scope), optionally one. */
export async function operatorsInScope(tx: Tx, operatorId: string | null = null): Promise<OperatorRow[]> {
  return tx.query<OperatorRow>(`SELECT ${OPERATOR_COLUMNS} FROM operators o WHERE ($1::text IS NULL OR o.id = $1) ORDER BY o.id`, [operatorId]);
}

export async function requireOperator(tx: Tx, operatorId: string): Promise<OperatorRow> {
  const [row] = await operatorsInScope(tx, operatorId);
  if (row === undefined) throw new ApiError('NOT_FOUND');
  return row;
}

export async function playStates(tx: Tx, operatorIds: readonly string[]): Promise<Map<string, OperatorPlayState>> {
  const rows = await tx.query<{ operator_id: string; state: 'ACTIVE' | 'SUSPENDED'; since: Date; changed_by: string | null; reason: string | null }>(
    `SELECT operator_id, state, since, changed_by, reason FROM operator_play_states WHERE operator_id = ANY($1::text[])`,
    [operatorIds],
  );
  return new Map(rows.map((row) => [row.operator_id, { operatorId: row.operator_id, state: row.state, sinceMs: toMs(row.since), changedBy: row.changed_by, reason: row.reason }]));
}

// ---------------------------------------------------------------------------
// Configuration in force (game_config, D-106)
// ---------------------------------------------------------------------------

export interface ConfigRow extends Record<string, unknown> {
  id: string;
  key: string;
  value: unknown;
  valid_from: Date;
  created_at: Date;
  room_id: string | null;
  operator_id: string | null;
}

/**
 * The value in force of each key of a scope at the database's instant: the latest row whose
 * entry into force has come, leaving out a change the bets service rejected (D-072).
 */
export async function configInForce(tx: Tx, scope: { kind: 'ROOM'; roomId: string } | { kind: 'OPERATOR'; operatorId: string }): Promise<ConfigRow[]> {
  return tx.query<ConfigRow>(
    `SELECT DISTINCT ON (g.key) g.id::text AS id, g.key, g.value, g.valid_from, g.created_at, g.room_id, g.operator_id
       FROM game_config g
      WHERE ${scope.kind === 'ROOM' ? 'g.room_id' : 'g.operator_id'} = $1 AND g.valid_from <= clock_timestamp()
        AND NOT EXISTS (SELECT 1 FROM game_config_notice_verdicts n WHERE n.config_id = g.id AND n.verdict = 'REJECTED')
      ORDER BY g.key, g.valid_from DESC, g.id DESC`,
    [scope.kind === 'ROOM' ? scope.roomId : scope.operatorId],
  );
}

/** Announced changes (entry into force still to come) of a scope. */
export async function configAnnounced(tx: Tx, scope: { kind: 'ROOM'; roomId: string } | { kind: 'OPERATOR'; operatorId: string }): Promise<ConfigRow[]> {
  return tx.query<ConfigRow>(
    `SELECT g.id::text AS id, g.key, g.value, g.valid_from, g.created_at, g.room_id, g.operator_id
       FROM game_config g
      WHERE ${scope.kind === 'ROOM' ? 'g.room_id' : 'g.operator_id'} = $1 AND g.valid_from > clock_timestamp()
        AND NOT EXISTS (SELECT 1 FROM game_config_notice_verdicts n WHERE n.config_id = g.id AND n.verdict = 'REJECTED')
      ORDER BY g.valid_from, g.id`,
    [scope.kind === 'ROOM' ? scope.roomId : scope.operatorId],
  );
}

export function configValues(rows: readonly ConfigRow[]): Record<string, unknown> {
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

export const KEYS_OF_SCOPE = { ROOM: ROOM_GAME_CONFIG_KEYS as readonly string[], OPERATOR: OPERATOR_GAME_CONFIG_KEYS as readonly string[] } as const;

/**
 * The allowed ranges of an operator (latest row). An operator whose ranges the platform has not
 * set yet gets, for each key, the range [value in force, value in force]: nothing may change
 * until the platform sets them (BACKOFFICE.md §5.2), and nothing is invented.
 */
export async function allowedRanges(tx: Tx, operatorId: string): Promise<OperatorAllowedRanges> {
  const [row] = await tx.query<{ ranges: OperatorAllowedRanges }>(`SELECT ranges FROM operator_allowed_ranges WHERE operator_id = $1 ORDER BY id DESC LIMIT 1`, [operatorId]);
  if (row !== undefined) return row.ranges;
  const values = configValues(await configInForce(tx, { kind: 'OPERATOR', operatorId }));
  const entries = OPERATOR_RANGED_GAME_CONFIG_KEYS.map((key) => {
    const value = typeof values[key] === 'number' && (values[key] as number) >= 1 ? (values[key] as number) : 1;
    return [key, { min: value, max: value }] as const;
  });
  return Object.fromEntries(entries) as unknown as OperatorAllowedRanges;
}

export { toInt };
