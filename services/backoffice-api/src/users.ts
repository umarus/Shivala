import { backofficeUserSchema } from '@shivala/protocol/backoffice';
import type { ActionTarget, AuditEntry, BackofficeRole, BackofficeUser, RoleAssignment, UserScope } from '@shivala/protocol/backoffice';
import * as v from 'valibot';

import type { Tx } from './database.js';

/**
 * The users of the back-office as the API knows them. `backoffice_users` is never read with
 * `SELECT *`: the role of the back-office is granted its columns one by one (no password hash,
 * no encrypted secret); the credentials go through `backoffice_user_credentials…` (auth.ts).
 */

/** A connected user: who, the scope it belongs to, its roles at this instant. */
export interface Actor {
  readonly userId: string;
  readonly scope: UserScope;
  readonly assignments: readonly RoleAssignment[];
  readonly user: BackofficeUser;
}

/** The target that stands for "everything the user may see": the platform, or its operator. */
export function ownTarget(scope: UserScope): ActionTarget {
  return scope.kind === 'PLATFORM' ? { kind: 'PLATFORM' } : { kind: 'OPERATOR', operatorId: scope.operatorId };
}

export const toMs = (value: unknown): number => {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Number(value);
  throw new TypeError('not an instant');
};
export const toMsOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : toMs(value));

/** A bigint column of the database as a safe integer (amounts in minor units, counts). */
export const toInt = (value: unknown): number => {
  const number = typeof value === 'number' ? value : Number(value as string);
  if (!Number.isSafeInteger(number)) throw new RangeError('integer column beyond the safe range');
  return number;
};

export const USER_COLUMNS = `u.id, u.email, u.display_name, u.operator_id, u.second_factor_enrolled_at IS NOT NULL AS enrolled,
  u.disabled_at IS NOT NULL AS disabled, u.last_login_at`;

interface UserRow extends Record<string, unknown> {
  id: string;
  email: string;
  display_name: string;
  operator_id: string | null;
  enrolled: boolean;
  disabled: boolean;
  last_login_at: Date | null;
}

interface RoleRow extends Record<string, unknown> {
  user_id: string;
  role: string;
  operator_id: string | null;
  exports_allowed: boolean;
}

const scopeOf = (operatorId: string | null): UserScope => (operatorId === null ? { kind: 'PLATFORM' } : { kind: 'OPERATOR', operatorId });

function toUser(row: UserRow, roles: readonly RoleRow[]): BackofficeUser {
  const user: BackofficeUser = {
    userId: row.id,
    email: row.email,
    displayName: row.display_name,
    belongsTo: scopeOf(row.operator_id),
    roles: roles.map((role) => ({ role: role.role as BackofficeRole, scope: scopeOf(role.operator_id), exportsAllowed: role.exports_allowed })),
    secondFactorEnrolled: row.enrolled,
    disabled: row.disabled,
    lastLoginAtMs: toMsOrNull(row.last_login_at),
  };
  return v.parse(backofficeUserSchema, user);
}

/** Users by identifier, in the scope of the transaction (a user out of the scope is simply absent). */
export async function loadUsers(tx: Tx, userIds: readonly string[]): Promise<Map<string, BackofficeUser>> {
  if (userIds.length === 0) return new Map();
  const rows = await tx.query<UserRow>(`SELECT ${USER_COLUMNS} FROM backoffice_users u WHERE u.id = ANY($1::text[])`, [userIds]);
  const roles = await tx.query<RoleRow>(
    `SELECT user_id, role, operator_id, exports_allowed FROM backoffice_role_assignments WHERE user_id = ANY($1::text[]) AND revoked_at IS NULL ORDER BY id`,
    [userIds],
  );
  return new Map(rows.map((row) => [row.id, toUser(row, roles.filter((role) => role.user_id === row.id))]));
}

export async function loadUser(tx: Tx, userId: string): Promise<BackofficeUser | null> {
  return (await loadUsers(tx, [userId])).get(userId) ?? null;
}

export function actorOf(user: BackofficeUser): Actor {
  return { userId: user.userId, scope: user.belongsTo, assignments: user.roles, user };
}

// ---------------------------------------------------------------------------
// Audit (D-108, BACKOFFICE.md §4.4): one line per action, chained by the database
// ---------------------------------------------------------------------------

export interface AuditLine {
  readonly event: AuditEntry['event'];
  /** `null`: the system (failed login of an unknown address, expiry). */
  readonly actor: { readonly userId: string; readonly scope: UserScope } | null;
  readonly operatorId: string | null;
  readonly objectType: string;
  readonly objectId: string | null;
  readonly before?: string | null;
  readonly after?: string | null;
  readonly reason?: string | null;
  readonly requestId?: string | null;
  readonly clientAddress: string | null;
}

/** Bounded JSON of a changed value (`before`/`after`): never a secret, at most 4 096 characters. */
export function auditValue(value: unknown): string {
  const text = JSON.stringify(value);
  return text.length <= 4_096 ? text : `${text.slice(0, 4_093)}...`;
}

/**
 * Appends one line. The instant, the sequence and the hashes are the database's
 * (`audit_log_guard_insert`); `payload` stays `{}`: what the line says is in its columns.
 */
export async function appendAudit(tx: Tx, line: AuditLine): Promise<void> {
  await tx.query(
    `INSERT INTO audit_log (actor, action, payload, operator_id, user_id, user_scope, user_scope_operator_id, object_type, object_id,
       before_value, after_value, reason, request_id, client_address)
     VALUES ($1, $2, '{}'::jsonb, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      line.actor === null ? 'system' : `user:${line.actor.userId}`,
      line.event,
      line.operatorId,
      line.actor?.userId ?? null,
      line.actor?.scope.kind ?? null,
      line.actor !== null && line.actor.scope.kind === 'OPERATOR' ? line.actor.scope.operatorId : null,
      line.objectType,
      line.objectId,
      line.before ?? null,
      line.after ?? null,
      line.reason ?? null,
      line.requestId ?? null,
      line.clientAddress,
    ],
  );
}
