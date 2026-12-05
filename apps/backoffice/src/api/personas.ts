import { BACKOFFICE_ADDITION_EXAMPLES, BACKOFFICE_EXAMPLES } from '@shivala/protocol/backoffice';
import type { BackofficeUser, RoleAssignment, UserScope } from '@shivala/protocol/backoffice';

/**
 * Accounts of the DOUBLE of the API (J6-I1), to try the application role by role before the real
 * API exists. Every account is drawn from the contract's examples (`BACKOFFICE_EXAMPLES`): the
 * example user itself, and copies of it whose identifier, address and roles are those the
 * examples name elsewhere (`u-plat-0001` approves, `u-fin-0003` enters a rate, the support
 * account of `createUser`…). A test validates each of them against `backofficeUserSchema`.
 * Nothing here is real; nothing here ships in a build that talks to the real API.
 */

const EXAMPLE_USER = BACKOFFICE_EXAMPLES.me.response.user as BackofficeUser;
const SUPPORT = BACKOFFICE_EXAMPLES.createUser.body;
const PLATFORM: UserScope = { kind: 'PLATFORM' };
const ENROLMENT_EXAMPLE = BACKOFFICE_ADDITION_EXAMPLES.startEnrollment.response;

function persona(userId: string, email: string, displayName: string, belongsTo: UserScope, roles: readonly Omit<RoleAssignment, 'scope'>[]): BackofficeUser {
  return {
    ...EXAMPLE_USER,
    userId,
    email,
    displayName,
    belongsTo,
    roles: roles.map((role) => ({ ...role, scope: belongsTo })),
  };
}

const XOF_SCOPE: UserScope = { kind: 'OPERATOR', operatorId: BACKOFFICE_EXAMPLES.rounds.response.items[0]?.perOperator[0]?.operatorId ?? 'demo-xof' };

export const DOUBLE_PERSONAS: readonly BackofficeUser[] = [
  EXAMPLE_USER,
  persona('u-plat-0001', 'plateforme@plateforme.example', 'Super-admin plateforme', PLATFORM, [{ role: 'PLATFORM_SUPER_ADMIN', exportsAllowed: false }]),
  persona('u-fin-0003', 'finance@plateforme.example', 'Finance plateforme', PLATFORM, [{ role: 'FINANCE', exportsAllowed: false }]),
  persona('u-cs-0004', SUPPORT.email, SUPPORT.displayName, SUPPORT.belongsTo as UserScope, [{ role: 'CUSTOMER_SERVICE', exportsAllowed: false }]),
  persona('u-ro-0005', 'lecture@demo-xof.example', 'Lecture démo XOF', XOF_SCOPE, [{ role: 'READ_ONLY', exportsAllowed: false }]),
  // Created, never enrolled: the account of the enrolment examples (D-120), to be invited.
  { ...persona(ENROLMENT_EXAMPLE.userId, ENROLMENT_EXAMPLE.email, 'Service client (à enrôler)', SUPPORT.belongsTo as UserScope, [{ role: 'CUSTOMER_SERVICE', exportsAllowed: false }]), secondFactorEnrolled: false, lastLoginAtMs: null },
];

/** The password and codes of the examples: the only ones the double accepts. */
export const DOUBLE_PASSWORD = BACKOFFICE_EXAMPLES.login.body.password;
export const DOUBLE_CODES: readonly string[] = [BACKOFFICE_EXAMPLES.secondFactor.body.code, BACKOFFICE_EXAMPLES.reauthenticate.body.code];
