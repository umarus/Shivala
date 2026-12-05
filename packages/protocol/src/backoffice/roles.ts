import * as v from 'valibot';

import { operatorIdSchema } from '../shared/operators.js';
import { userIdSchema } from '../internal/multi-operator/identifiers.js';

/**
 * Roles of the back-office and their scope (D-108, BACKOFFICE.md §4.1).
 *
 * A role is always given WITH A SCOPE: the platform (every operator, every room) or one
 * operator. A user belongs either to the platform or to one operator; all its roles have that
 * scope. The platform is not an operator (D-117, Q-34): Bet360 Côte d'Ivoire is the operator
 * `bet360-ci`, and its staff does not see the other operators.
 */
export const BACKOFFICE_ROLES = [
  /** Two or three named people of the platform: create operators, set the room, see everything. */
  'PLATFORM_SUPER_ADMIN',
  /** Responsible for the game at an operator: its users and its settings. */
  'OPERATOR_ADMIN',
  /** Follows the exposure, suspends, proposes and approves limits. */
  'RISK',
  /** Reports, exports, reconciliation, manual payouts. */
  'FINANCE',
  /** Player sheet, block, gains to pay, verification of a round. */
  'CUSTOMER_SERVICE',
  /** Sees without acting (management, internal auditor); exports only when allowed. No regulator access in V1 (D-116). */
  'READ_ONLY',
] as const;
export const backofficeRoleSchema = v.picklist(BACKOFFICE_ROLES);
export type BackofficeRole = v.InferOutput<typeof backofficeRoleSchema>;

export const SCOPE_KINDS = ['PLATFORM', 'OPERATOR'] as const;
export type ScopeKind = (typeof SCOPE_KINDS)[number];

/** Which scope each role may be given with. */
export const ROLE_SCOPE_KINDS = {
  PLATFORM_SUPER_ADMIN: ['PLATFORM'],
  OPERATOR_ADMIN: ['OPERATOR'],
  RISK: ['PLATFORM', 'OPERATOR'],
  FINANCE: ['PLATFORM', 'OPERATOR'],
  CUSTOMER_SERVICE: ['PLATFORM', 'OPERATOR'],
  READ_ONLY: ['PLATFORM', 'OPERATOR'],
} as const satisfies Record<BackofficeRole, readonly ScopeKind[]>;

/** At least two active super-administrators, never one (D-117, Q-34): two-person rules need two people. */
export const MIN_PLATFORM_SUPER_ADMINS = 2;

export const userScopeSchema = v.variant('kind', [
  v.strictObject({ kind: v.literal('PLATFORM') }),
  v.strictObject({ kind: v.literal('OPERATOR'), operatorId: operatorIdSchema }),
]);
export type UserScope = v.InferOutput<typeof userScopeSchema>;

/** One role of a user, with its scope. `exportsAllowed` only widens `READ_ONLY` (BACKOFFICE.md §4.2). */
export const roleAssignmentSchema = v.pipe(
  v.strictObject({
    role: backofficeRoleSchema,
    scope: userScopeSchema,
    exportsAllowed: v.boolean(),
  }),
  v.check((assignment) => (ROLE_SCOPE_KINDS[assignment.role] as readonly ScopeKind[]).includes(assignment.scope.kind), 'this role cannot be given with this scope'),
  v.check((assignment) => assignment.role === 'READ_ONLY' || !assignment.exportsAllowed, 'exportsAllowed only applies to READ_ONLY'),
);
export type RoleAssignment = v.InferOutput<typeof roleAssignmentSchema>;

const sameScope = (a: UserScope, b: UserScope): boolean =>
  a.kind === b.kind && (a.kind === 'PLATFORM' || (b.kind === 'OPERATOR' && a.operatorId === b.operatorId));

/** A user as the back-office shows it. Never a password, a second-factor secret, a backup code. */
export const backofficeUserSchema = v.pipe(
  v.strictObject({
    userId: userIdSchema,
    email: v.pipe(v.string(), v.maxLength(254), v.email()),
    displayName: v.pipe(v.string(), v.minLength(1), v.maxLength(80)),
    belongsTo: userScopeSchema,
    roles: v.pipe(v.array(roleAssignmentSchema), v.maxLength(BACKOFFICE_ROLES.length)),
    secondFactorEnrolled: v.boolean(),
    disabled: v.boolean(),
    lastLoginAtMs: v.nullable(v.pipe(v.number(), v.safeInteger(), v.minValue(0))),
  }),
  v.check((user) => user.roles.every((assignment) => sameScope(assignment.scope, user.belongsTo)), 'every role of a user has the scope the user belongs to'),
  v.check((user) => new Set(user.roles.map((assignment) => assignment.role)).size === user.roles.length, 'a role once per user'),
);
export type BackofficeUser = v.InferOutput<typeof backofficeUserSchema>;
