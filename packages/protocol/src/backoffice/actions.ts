import * as v from 'valibot';

import { operatorIdSchema, roomIdSchema } from '../shared/operators.js';
import { requestIdSchema, wallClockMsSchema } from '../shared/primitives.js';
import { reasonSchema, userIdSchema } from '../internal/multi-operator/identifiers.js';
import type { BackofficeRole, RoleAssignment, ScopeKind } from './roles.js';
import { userScopeSchema } from './roles.js';

/**
 * Who may do what in the back-office (D-108, BACKOFFICE.md §4.2), as DATA: one source for the
 * API (checked on the server at every request), the application (menus) and the tester.
 *
 * For each action:
 * - `roles`: the roles that may do it, and with which scope of the role (a role of the platform
 *   acts on every operator; a role of an operator on that operator only);
 * - `approvals`: 1 (one person) or 2 (proposed by one, approved by ANOTHER who also holds the
 *   right at the instant of approval, second factor asked again: D-108);
 * - `approvalByPlatform`: the second person must hold a role of the platform;
 * - `reauthentication`: the second factor is asked again to act (or to approve);
 * - `audit`: `CHANGE` (the action changes something), `SENSITIVE_READ` (a read that is logged:
 *   player sheet, search, audit log), `NONE` (plain read). Every action that writes is audited.
 */
export interface ActionRule {
  readonly roles: Partial<Record<BackofficeRole, readonly ScopeKind[]>>;
  readonly approvals: 1 | 2;
  readonly approvalByPlatform: boolean;
  readonly reauthentication: boolean;
  readonly audit: 'CHANGE' | 'SENSITIVE_READ' | 'NONE';
  /** What the action is about: decides which scopes cover it (`mayPerform`). */
  readonly target: 'OPERATOR' | 'ROOM' | 'PLATFORM';
}

const P = ['PLATFORM'] as const;
const O = ['OPERATOR'] as const;
const PO = ['PLATFORM', 'OPERATOR'] as const;
const EVERY_ROLE = { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O, RISK: PO, FINANCE: PO, CUSTOMER_SERVICE: PO, READ_ONLY: PO } as const;

const read = (target: ActionRule['target'], roles: ActionRule['roles'] = EVERY_ROLE, audit: ActionRule['audit'] = 'NONE'): ActionRule => ({
  roles,
  approvals: 1,
  approvalByPlatform: false,
  reauthentication: false,
  audit,
  target,
});
const act = (target: ActionRule['target'], roles: ActionRule['roles'], extra: Partial<Pick<ActionRule, 'approvals' | 'approvalByPlatform' | 'reauthentication'>> = {}): ActionRule => ({
  roles,
  approvals: extra.approvals ?? 1,
  approvalByPlatform: extra.approvalByPlatform ?? false,
  reauthentication: extra.reauthentication ?? (extra.approvals === 2),
  audit: 'CHANGE',
  target,
});

export const BACKOFFICE_ACTIONS = {
  // --- A. Live and exposure ---
  VIEW_LIVE: read('OPERATOR'),
  VIEW_ROUNDS: read('OPERATOR'),
  SUSPEND_OPERATOR: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O, RISK: PO }),
  RESUME_OPERATOR: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O, RISK: PO }),
  PAUSE_ROOM: act('ROOM', { PLATFORM_SUPER_ADMIN: P, RISK: P }),
  RESUME_ROOM: act('ROOM', { PLATFORM_SUPER_ADMIN: P, RISK: P }),
  // --- B. Settings and limits ---
  VIEW_SETTINGS: read('OPERATOR'),
  CHANGE_OPERATOR_SETTING: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O, RISK: PO }, { approvals: 2 }),
  CHANGE_ROOM_SETTING: act('ROOM', { PLATFORM_SUPER_ADMIN: P, RISK: P }, { approvals: 2 }),
  SET_ALLOWED_RANGES: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, RISK: P }, { approvals: 2 }),
  // --- C. Reports and finance ---
  VIEW_REPORTS: read('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O, RISK: PO, FINANCE: PO, READ_ONLY: PO }),
  VIEW_CONSOLIDATED: read('PLATFORM', { PLATFORM_SUPER_ADMIN: P, RISK: P, FINANCE: P, READ_ONLY: P }),
  EXPORT_REPORTS: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O, FINANCE: PO, READ_ONLY: PO }, { reauthentication: true }),
  ENTER_FX_RATE: act('PLATFORM', { PLATFORM_SUPER_ADMIN: P, FINANCE: P }, { approvals: 2 }),
  SET_PLATFORM_FEE: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, FINANCE: P }, { approvals: 2 }),
  // --- D. Players and customer service ---
  VIEW_PLAYER: read('OPERATOR', EVERY_ROLE, 'SENSITIVE_READ'),
  READ_PLAYER_BALANCE: read('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O, RISK: PO, FINANCE: PO, CUSTOMER_SERVICE: PO }, 'SENSITIVE_READ'),
  BLOCK_PLAYER: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O, RISK: PO, CUSTOMER_SERVICE: PO }),
  UNBLOCK_PLAYER: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O, RISK: PO, CUSTOMER_SERVICE: PO }, { approvals: 2 }),
  ADD_PLAYER_NOTE: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O, RISK: PO, CUSTOMER_SERVICE: PO }),
  RECORD_REFUSED_CREDIT_PAYOUT: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O, FINANCE: PO, CUSTOMER_SERVICE: PO }),
  VERIFY_ROUND: read('OPERATOR'),
  // --- E. Administration ---
  VIEW_OPERATORS: read('OPERATOR'),
  CREATE_OPERATOR: act('PLATFORM', { PLATFORM_SUPER_ADMIN: P }, { approvals: 2 }),
  CHANGE_OPERATOR_STATUS: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P }, { approvals: 2 }),
  CONFIGURE_OPERATOR_WALLET: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O }, { approvals: 2, approvalByPlatform: true }),
  ROTATE_OPERATOR_KEYS: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P }, { approvals: 2 }),
  VIEW_USERS: read('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O }),
  MANAGE_USER: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O }, { reauthentication: true }),
  ASSIGN_SENSITIVE_ROLE: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O }, { approvals: 2 }),
  ASSIGN_ADMIN_ROLE: act('PLATFORM', { PLATFORM_SUPER_ADMIN: P }, { approvals: 2 }),
  RESET_SECOND_FACTOR: act('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O }, { approvals: 2 }),
  READ_AUDIT_LOG: read('OPERATOR', { PLATFORM_SUPER_ADMIN: P, OPERATOR_ADMIN: O, RISK: PO, FINANCE: PO, READ_ONLY: PO }, 'SENSITIVE_READ'),
} as const satisfies Record<string, ActionRule>;

export type BackofficeAction = keyof typeof BACKOFFICE_ACTIONS;
export const BACKOFFICE_ACTION_NAMES = Object.freeze(Object.keys(BACKOFFICE_ACTIONS)) as readonly BackofficeAction[];
export const backofficeActionSchema = v.picklist(BACKOFFICE_ACTION_NAMES);

/** Roles whose assignment is itself an action at two people (D-108). */
export const SENSITIVE_ROLES = ['RISK', 'FINANCE'] as const satisfies readonly BackofficeRole[];

/** What an action is about. A room is covered only by a role of the platform. */
export type ActionTarget =
  | { readonly kind: 'PLATFORM' }
  | { readonly kind: 'OPERATOR'; readonly operatorId: string }
  | { readonly kind: 'ROOM'; readonly roomId: string };

export const actionTargetSchema = v.variant('kind', [
  v.strictObject({ kind: v.literal('PLATFORM') }),
  v.strictObject({ kind: v.literal('OPERATOR'), operatorId: operatorIdSchema }),
  v.strictObject({ kind: v.literal('ROOM'), roomId: roomIdSchema }),
]);

/**
 * The rule of the server, as a function: may a user holding `assignments` do `action` on
 * `target`? A role of the platform covers every target; a role of an operator covers that
 * operator only, never a room nor the platform. `READ_ONLY` exports only with `exportsAllowed`.
 * The interface uses it to show menus; the API applies it to EVERY request (a hidden button is
 * not a control). Approval at two people is a second call, by another user (`mayApprove`).
 */
export function mayPerform(assignments: readonly RoleAssignment[], action: BackofficeAction, target: ActionTarget): boolean {
  const rule: ActionRule = BACKOFFICE_ACTIONS[action];
  if (rule.target !== target.kind && !(rule.target === 'OPERATOR' && target.kind === 'PLATFORM')) return false;
  return assignments.some((assignment) => {
    const scopes = rule.roles[assignment.role];
    if (scopes === undefined || !scopes.includes(assignment.scope.kind)) return false;
    if (action === 'EXPORT_REPORTS' && assignment.role === 'READ_ONLY' && !assignment.exportsAllowed) return false;
    if (assignment.scope.kind === 'PLATFORM') return true;
    return target.kind === 'OPERATOR' && target.operatorId === assignment.scope.operatorId;
  });
}

/**
 * May `approver` approve a request of `action` on `target` proposed by `proposerUserId`? Never
 * the author (D-108), always someone who holds the right at this instant, of the platform when
 * the action says so.
 */
export function mayApprove(
  approver: { readonly userId: string; readonly assignments: readonly RoleAssignment[] },
  proposerUserId: string,
  action: BackofficeAction,
  target: ActionTarget,
): boolean {
  const rule: ActionRule = BACKOFFICE_ACTIONS[action];
  if (rule.approvals !== 2 || approver.userId === proposerUserId) return false;
  const usable = rule.approvalByPlatform ? approver.assignments.filter((assignment) => assignment.scope.kind === 'PLATFORM') : approver.assignments;
  return mayPerform(usable, action, target);
}

/** Events of the audit log besides the actions themselves (D-108, BACKOFFICE.md §4.4). */
export const AUDIT_SESSION_EVENTS = [
  'LOGIN_SUCCEEDED',
  'LOGIN_FAILED',
  'LOGOUT',
  'REAUTHENTICATED',
  'SECOND_FACTOR_ENROLLED',
  'ACCOUNT_LOCKED',
  'CHANGE_REQUEST_PROPOSED',
  'CHANGE_REQUEST_APPROVED',
  'CHANGE_REQUEST_REJECTED',
  'CHANGE_REQUEST_WITHDRAWN',
  'CHANGE_REQUEST_EXPIRED',
  'EXPORT_DOWNLOADED',
] as const;

/** Every event an audit line may record: each audited action, and the session and request events. */
export const AUDIT_EVENTS = [
  ...BACKOFFICE_ACTION_NAMES.filter((action) => BACKOFFICE_ACTIONS[action].audit !== 'NONE'),
  ...AUDIT_SESSION_EVENTS,
] as const;
export const auditEventSchema = v.picklist(AUDIT_EVENTS as readonly string[]);

const sha256HexSchema = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/, '64 lowercase hex chars'));

/** The first line of the chain points to this value (D-108). */
export const AUDIT_CHAIN_GENESIS = '0'.repeat(64);

/**
 * One line of the audit log: append-only, CHAINED by the SHA-256 of the previous line of the
 * installation (D-108). Never a secret, a password, a code, a key, a token, a seed: `before` and
 * `after` hold the JSON text of the changed values (settings, roles), bounded.
 */
export const auditEntrySchema = v.strictObject({
  sequence: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  /** Database clock. */
  atMs: wallClockMsSchema,
  /** `null` for an event of the system (expiry of a request, failed login of an unknown address). */
  userId: v.nullable(userIdSchema),
  userScope: v.nullable(userScopeSchema),
  /** Operator concerned; `null` for an action of the platform. */
  operatorId: v.nullable(operatorIdSchema),
  event: auditEventSchema,
  objectType: v.pipe(v.string(), v.regex(/^[a-z][a-z_]{0,40}$/, 'object type')),
  objectId: v.nullable(v.pipe(v.string(), v.minLength(1), v.maxLength(160))),
  before: v.nullable(v.pipe(v.string(), v.maxLength(4_096))),
  after: v.nullable(v.pipe(v.string(), v.maxLength(4_096))),
  reason: v.nullable(reasonSchema),
  requestId: v.nullable(requestIdSchema),
  /** Address of the client as seen by the API (IPv4 or IPv6 text). */
  clientAddress: v.nullable(v.pipe(v.string(), v.maxLength(45))),
  previousHash: sha256HexSchema,
  hash: sha256HexSchema,
});
export type AuditEntry = v.InferOutput<typeof auditEntrySchema>;
