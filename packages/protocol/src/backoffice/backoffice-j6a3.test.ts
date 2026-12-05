import * as v from 'valibot';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { BACKOFFICE_ACTIONS } from './actions.js';
import {
  BACKUP_CODE_COUNT,
  ENROLLMENT_PENDING_TTL_MS,
  INVITATION_TTL_MS,
  ONE_TIME_SECRET_FIELDS,
  TOTP_PARAMETERS,
  confirmEnrollmentResponseSchema,
  startEnrollmentBodySchema,
} from './enrollment.js';
import type { ConfirmEnrollmentResponse } from './enrollment.js';
import { BACKOFFICE_ERROR_CODES } from './errors.js';
import { BACKOFFICE_ADDITION_EXAMPLES, BACKOFFICE_EXAMPLES } from './examples.js';
import type { RouteExample } from './examples.js';
import type { LiveDashboard } from './screens.js';
import { secondFactorCodeSchema } from './screens.js';
import { BACKOFFICE_API, BACKOFFICE_API_ADDITIONS, BACKOFFICE_API_ADDITIONS_TYPED, BACKOFFICE_API_ALL, BACKOFFICE_API_TYPED } from './routes.js';
import type { BackofficeAnyResponse, BackofficeBody, BackofficeParams, BackofficeQuery, BackofficeResponse, BackofficeRoute } from './routes.js';
import { BACKOFFICE_DB_SCOPE_SETTING, BACKOFFICE_PLATFORM_SCOPE, backofficeDbScopeValue } from './scope.js';

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null;
function fieldNames(schema: unknown, names: Set<string> = new Set(), seen: Set<unknown> = new Set()): Set<string> {
  if (!isRecord(schema) || seen.has(schema)) return names;
  seen.add(schema);
  const { entries, options, wrapped, item, items, pipe } = schema;
  if (isRecord(entries)) {
    for (const [name, child] of Object.entries(entries)) {
      names.add(name);
      fieldNames(child, names, seen);
    }
  }
  for (const group of [options, items, pipe]) if (Array.isArray(group)) for (const child of group) fieldNames(child, names, seen);
  for (const child of [wrapped, item]) fieldNames(child, names, seen);
  return names;
}
const issuesOf = (schema: v.GenericSchema, value: unknown): string[] =>
  v.safeParse(schema, value).issues?.map((issue) => `${v.getDotPath(issue) ?? ''}: ${issue.message}`) ?? [];
const ADDITIONS = Object.entries(BACKOFFICE_API_ADDITIONS) as [keyof typeof BACKOFFICE_API_ADDITIONS, BackofficeRoute][];

describe('J6-A3 — the types of the back-office answers come from the contract (request of Inès, J6-I1; D-119)', () => {
  it('each part of each route keeps the type of its schema', () => {
    expectTypeOf<BackofficeResponse<'live'>>().toEqualTypeOf<LiveDashboard>();
    expectTypeOf<BackofficeResponse<'login'>>().toEqualTypeOf<{ outcome: 'SECOND_FACTOR_REQUIRED' }>();
    expectTypeOf<BackofficeBody<'secondFactor'>>().toEqualTypeOf<{ code: string }>();
    expectTypeOf<BackofficeParams<'playerSheet'>>().toEqualTypeOf<{ operatorId: string; playerId: string }>();
    expectTypeOf<BackofficeQuery<'live'>>().toEqualTypeOf<{ operatorId: string | null }>();
    expectTypeOf<BackofficeBody<'me'>>().toEqualTypeOf<never>();
    expectTypeOf<BackofficeAnyResponse<'confirmEnrollment'>>().toEqualTypeOf<ConfirmEnrollmentResponse>();
    // Still the same data: 47 routes, every one a `BackofficeRoute`.
    expect(Object.keys(BACKOFFICE_API)).toHaveLength(47);
    // The typed record and the plain one are the same objects; the plain one keeps its old type.
    for (const name of Object.keys(BACKOFFICE_API) as (keyof typeof BACKOFFICE_API)[]) expect(BACKOFFICE_API_TYPED[name]).toBe(BACKOFFICE_API[name]);
    expectTypeOf(BACKOFFICE_API.live).toEqualTypeOf<BackofficeRoute>();
    expectTypeOf(BACKOFFICE_API_TYPED.live.response).not.toEqualTypeOf<v.GenericSchema>();
  });
});

describe('J6-A3 — enrolment of a user created by the API (request of Yao, J6-Y2 point 1; D-120)', () => {
  it('three routes, apart from the 47, under /bo/v1, each with a valid example', () => {
    expect(Object.keys(BACKOFFICE_API_ADDITIONS).sort()).toEqual(['confirmEnrollment', 'issueInvitation', 'startEnrollment']);
    expect(Object.keys(BACKOFFICE_API_ALL)).toHaveLength(50);
    const known = new Set(Object.values(BACKOFFICE_API).map((route) => `${route.method} ${route.path}`));
    for (const [name, route] of ADDITIONS) {
      expect(route.path.startsWith('/bo/v1/'), name).toBe(true);
      expect(known.has(`${route.method} ${route.path}`), name).toBe(false);
      const example: RouteExample = BACKOFFICE_ADDITION_EXAMPLES[name];
      for (const part of ['params', 'query', 'body'] as const) {
        const schema = route[part];
        if (schema === null) expect(example[part], `${name}.${part}`).toBeUndefined();
        else expect(issuesOf(schema, example[part]), `${name}.${part}`).toEqual([]);
      }
      expect(issuesOf(route.response, example.response), `${name}.response`).toEqual([]);
    }
    expect(Object.keys(BACKOFFICE_EXAMPLES)).toHaveLength(47);
  });

  it('the invitation is a write of MANAGE_USER (reauthentication, audit, requestId); the two steps need no session and write nothing replayable', () => {
    const { issueInvitation, startEnrollment, confirmEnrollment } = BACKOFFICE_API_ADDITIONS;
    expect([issueInvitation.action, issueInvitation.writes]).toEqual(['MANAGE_USER', true]);
    expect(BACKOFFICE_ACTIONS.MANAGE_USER.reauthentication).toBe(true);
    expect(fieldNames(issueInvitation.body).has('requestId')).toBe(true);
    for (const route of [startEnrollment, confirmEnrollment]) {
      expect([route.action, route.target, route.writes, route.method]).toEqual([null, 'SESSION', false, 'POST']);
      expect(fieldNames(route.body).has('requestId')).toBe(false);
    }
    expect([INVITATION_TTL_MS, ENROLLMENT_PENDING_TTL_MS]).toEqual([86_400_000, 900_000]);
  });

  it('a secret is answered once, by these three routes only, in the fields listed; no other answer of /bo/v1 carries one', () => {
    const secretLike = /password|secret|otp|totp|hmac|token|backup/i;
    for (const [name, route] of ADDITIONS) {
      const allowed: readonly string[] = ONE_TIME_SECRET_FIELDS[name];
      expect([...fieldNames(route.response)].filter((field) => secretLike.test(field) && !allowed.includes(field)), name).toEqual([]);
      expect([...fieldNames(route.response)].filter((field) => allowed.includes(field)).sort(), name).toEqual([...allowed].sort());
    }
    // The replay of an invitation answers without the token.
    expect(v.is(issueInvitationResponse(), { ...BACKOFFICE_ADDITION_EXAMPLES.issueInvitation.response, invitationToken: null })).toBe(true);
  });

  it('TOTP of RFC 6238 (SHA-1, six digits, thirty seconds); ten different backup codes the second factor accepts; a password of twelve characters', () => {
    expect(TOTP_PARAMETERS).toEqual({ algorithm: 'SHA1', digits: 6, periodSeconds: 30, issuer: 'Shivala' });
    const { backupCodes } = BACKOFFICE_ADDITION_EXAMPLES.confirmEnrollment.response;
    expect(backupCodes).toHaveLength(BACKUP_CODE_COUNT);
    for (const code of backupCodes) expect(v.is(secondFactorCodeSchema, code), code).toBe(true);
    expect(v.is(confirmEnrollmentResponseSchema, { userId: 'u-1', backupCodes: [...backupCodes.slice(0, 9), backupCodes[0]] })).toBe(false);
    expect(v.is(confirmEnrollmentResponseSchema, { userId: 'u-1', backupCodes: backupCodes.slice(0, 9) })).toBe(false);
    expect(v.is(startEnrollmentBodySchema, { ...BACKOFFICE_ADDITION_EXAMPLES.startEnrollment.body, password: 'onze lettre' })).toBe(false);
    // A backup code cannot confirm an enrolment: six digits only.
    expect(v.is(BACKOFFICE_API_ADDITIONS_TYPED.confirmEnrollment.body, { ...BACKOFFICE_ADDITION_EXAMPLES.confirmEnrollment.body, code: '7K2Q-M9XD' })).toBe(false);
  });

  it('no new error code: the application keeps one label per code', () => {
    expect(BACKOFFICE_ERROR_CODES).toHaveLength(22);
  });
});

describe('J6-A3 — the scope of a transaction of the back-office (request of Mariam, J6-M1 point 2)', () => {
  it('names the setting and the platform scope, and writes a value the database accepts', () => {
    expect(BACKOFFICE_DB_SCOPE_SETTING).toBe('shivala.scope_operator_ids');
    expect(BACKOFFICE_PLATFORM_SCOPE).toBe('*');
    expect(backofficeDbScopeValue({ kind: 'PLATFORM' })).toBe('*');
    expect(backofficeDbScopeValue({ kind: 'OPERATORS', operatorIds: ['demo-xof', 'demo-eur'] })).toBe('demo-xof,demo-eur');
    expect(() => backofficeDbScopeValue({ kind: 'OPERATORS', operatorIds: [] })).toThrow(RangeError);
    expect(() => backofficeDbScopeValue({ kind: 'OPERATORS', operatorIds: ['*'] })).toThrow(RangeError);
    expect(() => backofficeDbScopeValue({ kind: 'OPERATORS', operatorIds: ['demo-xof,demo-eur'] })).toThrow(RangeError);
    expect(() => backofficeDbScopeValue({ kind: 'OPERATORS', operatorIds: Array.from({ length: 65 }, (_, i) => `op-${String(i)}`) })).toThrow(RangeError);
  });
});

function issueInvitationResponse(): v.GenericSchema {
  return BACKOFFICE_API_ADDITIONS.issueInvitation.response;
}
