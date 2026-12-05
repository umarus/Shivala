import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import {
  DRAW_PARAMETER_NOTICE_MS,
  NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS,
  NOTICE_PUBLICATION_GUARD_MS,
  satisfiesDrawParameterNotice,
} from '../shared/draw-parameter-notice.js';
import {
  AUDIT_EVENTS,
  BACKOFFICE_ACTIONS,
  BACKOFFICE_ACTION_NAMES,
  mayApprove,
  mayPerform,
} from './actions.js';
import type { ActionTarget, BackofficeAction } from './actions.js';
import {
  CHANGE_REQUEST_TTL_MS,
  ROOM_DRAW_PARAMETER_OPERATOR_NOTICE_MS,
  SETTING_NOTICE_CLOCK_MARGIN_MS,
  changeRequestPayloadSchema,
  changeRequestSchema,
  earliestSettingEffectiveAtMs,
  settingNoticeRefusal,
} from './change-requests.js';
import { BACKOFFICE_ERROR_CODES, BACKOFFICE_ERROR_HTTP_STATUS } from './errors.js';
import { BACKOFFICE_EXAMPLES } from './examples.js';
import type { RouteExample } from './examples.js';
import { consolidateIndicative, fxRateSchema, monthlyStatementFigures, monthlyStatementSchema, reportSummaryResponseSchema } from './finance.js';
import { MIN_PLATFORM_SUPER_ADMINS, ROLE_SCOPE_KINDS, backofficeUserSchema, roleAssignmentSchema } from './roles.js';
import type { RoleAssignment } from './roles.js';
import { BACKOFFICE_API, CHANGE_REQUEST_ACTIONS, changeRequestAction } from './routes.js';
import type { BackofficeRoute } from './routes.js';
import { liveDashboardSchema } from './screens.js';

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

const ROUTES = Object.entries(BACKOFFICE_API) as [keyof typeof BACKOFFICE_API, BackofficeRoute][];
const issuesOf = (schema: v.GenericSchema, value: unknown): string[] =>
  v.safeParse(schema, value).issues?.map((issue) => `${v.getDotPath(issue) ?? ''}: ${issue.message}`) ?? [];

const platform = (role: RoleAssignment['role'], exportsAllowed = false): RoleAssignment => ({ role, scope: { kind: 'PLATFORM' }, exportsAllowed });
const ofOperator = (role: RoleAssignment['role'], operatorId: string, exportsAllowed = false): RoleAssignment => ({ role, scope: { kind: 'OPERATOR', operatorId }, exportsAllowed });
const A: ActionTarget = { kind: 'OPERATOR', operatorId: 'demo-xof' };
const B: ActionTarget = { kind: 'OPERATOR', operatorId: 'demo-eur' };
const ROOM: ActionTarget = { kind: 'ROOM', roomId: 'main' };

describe('J6-A1 — every route of /bo/v1 declares its rights and its schemas', () => {
  it('paths are under /bo/v1, unique per method, and their placeholders are exactly the parameters', () => {
    const seen = new Set<string>();
    for (const [name, route] of ROUTES) {
      expect(route.path.startsWith('/bo/v1/'), name).toBe(true);
      const key = `${route.method} ${route.path}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      const placeholders = [...route.path.matchAll(/\{([A-Za-z]+)\}/g)].map((match) => match[1]).sort();
      const params = route.params === null ? [] : Object.keys((route.params as unknown as { entries: Json }).entries).sort();
      expect(params, name).toEqual(placeholders);
    }
  });

  it('every route declares the right it needs; only the session routes and the generic change-request routes do not name one', () => {
    for (const [name, route] of ROUTES) {
      if (route.action !== null) {
        expect(BACKOFFICE_ACTION_NAMES, name).toContain(route.action);
        continue;
      }
      const isSession = route.target === 'SESSION';
      const isChangeRequest = route.path.startsWith('/bo/v1/change-requests');
      expect(isSession || isChangeRequest, `${name} names no right`).toBe(true);
    }
    // Every kind of change request maps to a right that needs two people.
    const kinds = (changeRequestPayloadSchema.options as readonly { entries?: Json; pipe?: readonly { entries?: Json }[] }[]).map((option) => {
      const entries = option.entries ?? option.pipe?.[0]?.entries;
      return (entries?.['kind'] as { literal: string }).literal;
    });
    expect(Object.keys(CHANGE_REQUEST_ACTIONS).sort()).toEqual([...kinds].sort());
    for (const kind of kinds) {
      const action = changeRequestAction({ kind: kind as keyof typeof CHANGE_REQUEST_ACTIONS });
      if (kind !== 'ROLE_REMOVAL') expect(BACKOFFICE_ACTIONS[action].approvals, kind).toBe(2);
    }
    expect(changeRequestAction({ kind: 'SETTING', scope: { kind: 'ROOM' } })).toBe('CHANGE_ROOM_SETTING');
    expect(changeRequestAction({ kind: 'ROLE_ASSIGNMENT', assignment: { role: 'OPERATOR_ADMIN' } })).toBe('ASSIGN_ADMIN_ROLE');
  });

  it('every route that writes carries a requestId (idempotence), and is a POST', () => {
    for (const [name, route] of ROUTES.filter(([, r]) => r.writes)) {
      expect(route.method, name).toBe('POST');
      expect(fieldNames(route.body).has('requestId'), name).toBe(true);
    }
    for (const [name, route] of ROUTES.filter(([, r]) => r.method === 'GET')) expect(route.body, name).toBeNull();
  });

  it('every route has a valid example of each of its parts (the doubles of the application are built from them)', () => {
    expect(Object.keys(BACKOFFICE_EXAMPLES).sort()).toEqual(ROUTES.map(([name]) => name).sort());
    for (const [name, route] of ROUTES) {
      const example: RouteExample = BACKOFFICE_EXAMPLES[name];
      for (const part of ['params', 'query', 'body'] as const) {
        const schema = route[part];
        if (schema === null) expect(example[part], `${name}.${part}`).toBeUndefined();
        else expect(issuesOf(schema, example[part]), `${name}.${part}`).toEqual([]);
      }
      expect(issuesOf(route.response, example.response), `${name}.response`).toEqual([]);
    }
  });

  it('no answer carries a secret: no password, second-factor secret, backup code, key secret, token or HMAC', () => {
    for (const [name, route] of ROUTES) {
      expect([...fieldNames(route.response)].filter((field) => /password|secret|otp|totp|hmac|token|backup/i.test(field)), name).toEqual([]);
    }
  });

  it('SPEC §3 — the live screen never carries a crash point or a seed; they appear only for finished rounds', () => {
    expect([...fieldNames(liveDashboardSchema)].filter((field) => /crash|seed/i.test(field))).toEqual([]);
    expect([...fieldNames(BACKOFFICE_API.currentRoundBets.response)].filter((field) => /crash|seed/i.test(field))).toEqual([]);
  });

  it('error codes are stable and each has its HTTP status', () => {
    expect(BACKOFFICE_ERROR_CODES.length).toBe(Object.keys(BACKOFFICE_ERROR_HTTP_STATUS).length);
    expect(BACKOFFICE_ERROR_HTTP_STATUS.FORBIDDEN).toBe(403);
    expect(BACKOFFICE_ERROR_HTTP_STATUS.OWN_REQUEST).toBe(422);
    expect(BACKOFFICE_ERROR_HTTP_STATUS.OPERATOR_NOTICE_TOO_SHORT).toBe(422);
    expect(BACKOFFICE_ERROR_HTTP_STATUS.LAST_SUPER_ADMINS).toBe(422);
  });
});

describe('D-108 — rights by role and scope', () => {
  it('a role is given with the scopes it allows: super-admin of the platform only, operator admin of an operator only', () => {
    for (const [role, scopes] of Object.entries(ROLE_SCOPE_KINDS) as [RoleAssignment['role'], readonly string[]][]) {
      expect(v.is(roleAssignmentSchema, platform(role)), `${role} platform`).toBe(scopes.includes('PLATFORM'));
      expect(v.is(roleAssignmentSchema, ofOperator(role, 'demo-xof')), `${role} operator`).toBe(scopes.includes('OPERATOR'));
    }
    expect(v.is(roleAssignmentSchema, platform('RISK', true))).toBe(false);
    expect(MIN_PLATFORM_SUPER_ADMINS).toBeGreaterThanOrEqual(2);
  });

  it('a user of an operator holds roles of that operator only', () => {
    const user = BACKOFFICE_EXAMPLES.me.response.user;
    expect(v.is(backofficeUserSchema, user)).toBe(true);
    expect(v.is(backofficeUserSchema, { ...user, roles: [...user.roles, ofOperator('RISK', 'demo-xof')] })).toBe(false);
    expect(v.is(backofficeUserSchema, { ...user, roles: [platform('RISK')] })).toBe(false);
  });

  it('a role of an operator acts on that operator, never on another one, a room or the platform', () => {
    const adminA = [ofOperator('OPERATOR_ADMIN', 'demo-xof')];
    expect(mayPerform(adminA, 'SUSPEND_OPERATOR', A)).toBe(true);
    expect(mayPerform(adminA, 'SUSPEND_OPERATOR', B)).toBe(false);
    expect(mayPerform(adminA, 'VIEW_PLAYER', B)).toBe(false);
    expect(mayPerform(adminA, 'PAUSE_ROOM', ROOM)).toBe(false);
    expect(mayPerform([ofOperator('RISK', 'demo-xof')], 'CHANGE_ROOM_SETTING', ROOM)).toBe(false);
    expect(mayPerform([ofOperator('FINANCE', 'demo-xof')], 'VIEW_CONSOLIDATED', { kind: 'PLATFORM' })).toBe(false);
  });

  it('a role of the platform acts on every operator; the room is the platform\'s', () => {
    expect(mayPerform([platform('RISK')], 'SUSPEND_OPERATOR', B)).toBe(true);
    expect(mayPerform([platform('RISK')], 'PAUSE_ROOM', ROOM)).toBe(true);
    expect(mayPerform([platform('PLATFORM_SUPER_ADMIN')], 'CREATE_OPERATOR', { kind: 'PLATFORM' })).toBe(true);
    expect(mayPerform([platform('CUSTOMER_SERVICE')], 'PAUSE_ROOM', ROOM)).toBe(false);
  });

  it('the table of BACKOFFICE.md §4.2, a few lines: customer service blocks but never changes a limit; finance pays; read-only exports only when allowed', () => {
    const cs = [ofOperator('CUSTOMER_SERVICE', 'demo-xof')];
    expect(mayPerform(cs, 'BLOCK_PLAYER', A)).toBe(true);
    expect(mayPerform(cs, 'CHANGE_OPERATOR_SETTING', A)).toBe(false);
    expect(mayPerform(cs, 'VIEW_REPORTS', A)).toBe(false);
    expect(mayPerform([ofOperator('FINANCE', 'demo-xof')], 'RECORD_REFUSED_CREDIT_PAYOUT', A)).toBe(true);
    expect(mayPerform([ofOperator('FINANCE', 'demo-xof')], 'BLOCK_PLAYER', A)).toBe(false);
    expect(mayPerform([ofOperator('READ_ONLY', 'demo-xof')], 'EXPORT_REPORTS', A)).toBe(false);
    expect(mayPerform([ofOperator('READ_ONLY', 'demo-xof', true)], 'EXPORT_REPORTS', A)).toBe(true);
    expect(mayPerform([ofOperator('READ_ONLY', 'demo-xof', true)], 'BLOCK_PLAYER', A)).toBe(false);
  });

  it('nobody approves their own request; the approver needs the right now; the wallet of an operator is approved by the platform', () => {
    const risk = (userId: string, assignments: RoleAssignment[]) => ({ userId, assignments });
    expect(mayApprove(risk('u-1', [ofOperator('RISK', 'demo-xof')]), 'u-1', 'CHANGE_OPERATOR_SETTING', A)).toBe(false);
    expect(mayApprove(risk('u-2', [ofOperator('RISK', 'demo-xof')]), 'u-1', 'CHANGE_OPERATOR_SETTING', A)).toBe(true);
    expect(mayApprove(risk('u-2', [ofOperator('RISK', 'demo-eur')]), 'u-1', 'CHANGE_OPERATOR_SETTING', A)).toBe(false);
    expect(mayApprove(risk('u-2', [ofOperator('OPERATOR_ADMIN', 'demo-xof')]), 'u-1', 'CONFIGURE_OPERATOR_WALLET', A)).toBe(false);
    expect(mayApprove(risk('u-2', [platform('PLATFORM_SUPER_ADMIN')]), 'u-1', 'CONFIGURE_OPERATOR_WALLET', A)).toBe(true);
    expect(mayApprove(risk('u-2', [platform('RISK')]), 'u-1', 'SUSPEND_OPERATOR', A)).toBe(false);
  });

  it('every action that changes something is audited and every action at two people asks the second factor again', () => {
    for (const action of BACKOFFICE_ACTION_NAMES) {
      const rule = BACKOFFICE_ACTIONS[action as BackofficeAction];
      if (rule.audit === 'CHANGE') expect(AUDIT_EVENTS, action).toContain(action);
      if (rule.approvals === 2) expect(rule.reauthentication, action).toBe(true);
      if (rule.approvalByPlatform) expect(rule.approvals, action).toBe(2);
    }
    for (const read of ['VIEW_PLAYER', 'READ_AUDIT_LOG', 'READ_PLAYER_BALANCE'] as const) expect(BACKOFFICE_ACTIONS[read].audit, read).toBe('SENSITIVE_READ');
    for (const one of ['SUSPEND_OPERATOR', 'BLOCK_PLAYER', 'RECORD_REFUSED_CREDIT_PAYOUT', 'PAUSE_ROOM'] as const) expect(BACKOFFICE_ACTIONS[one].approvals, one).toBe(1);
    for (const two of ['UNBLOCK_PLAYER', 'CHANGE_OPERATOR_SETTING', 'CHANGE_ROOM_SETTING', 'ENTER_FX_RATE', 'SET_PLATFORM_FEE', 'CREATE_OPERATOR'] as const) expect(BACKOFFICE_ACTIONS[two].approvals, two).toBe(2);
  });
});

describe('D-106, D-117 — change requests and notices', () => {
  it('a margin change of the room enters into force 30 days after approval at the earliest; a bound limit 24 hours; another key at once', () => {
    expect(ROOM_DRAW_PARAMETER_OPERATOR_NOTICE_MS).toBe(30 * DRAW_PARAMETER_NOTICE_MS);
    expect(earliestSettingEffectiveAtMs({ kind: 'ROOM', roomId: 'main' }, ['houseEdgeBps'], 0)).toBe(ROOM_DRAW_PARAMETER_OPERATOR_NOTICE_MS);
    expect(earliestSettingEffectiveAtMs({ kind: 'ROOM', roomId: 'main' }, ['bettingDurationMs', 'maxMultiplierCents'], 10)).toBe(10 + ROOM_DRAW_PARAMETER_OPERATOR_NOTICE_MS);
    expect(earliestSettingEffectiveAtMs({ kind: 'OPERATOR', operatorId: 'demo-eur' }, ['maxBet'], 10)).toBe(10 + DRAW_PARAMETER_NOTICE_MS + SETTING_NOTICE_CLOCK_MARGIN_MS);
    expect(earliestSettingEffectiveAtMs({ kind: 'OPERATOR', operatorId: 'demo-eur' }, ['minBet'], 10)).toBe(10);
    expect(earliestSettingEffectiveAtMs({ kind: 'ROOM', roomId: 'main' }, ['bettingDurationMs'], 10)).toBe(10);
  });

  it('D-130 — the earliest entry into force of a bound key passes the database, judged a call later at its own clock, and never gives less than 24 hours', () => {
    const operator = { kind: 'OPERATOR', operatorId: 'demo-xof' } as const;
    const approvedAtMs = 1_780_000_000_123;
    const earliest = earliestSettingEffectiveAtMs(operator, ['maxBet'], approvedAtMs);
    // The margin is explicit, a constant, and wider than the agreement asked of the clocks (D-071).
    expect(SETTING_NOTICE_CLOCK_MARGIN_MS).toBe(60_000);
    expect(SETTING_NOTICE_CLOCK_MARGIN_MS).toBeGreaterThan(NOTICE_PUBLICATION_GUARD_MS + NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS);
    expect(SETTING_NOTICE_CLOCK_MARGIN_MS * 60).toBeLessThan(DRAW_PARAMETER_NOTICE_MS);
    // The database inserts the row d ms after the approval (call + clock difference): accepted for any d up to the margin.
    for (const delayMs of [0, 1, 7, 250, 5_000, 30_000, SETTING_NOTICE_CLOCK_MARGIN_MS]) {
      expect(satisfiesDrawParameterNotice({ announcedAtMs: approvedAtMs + delayMs, effectiveAtMs: earliest }), String(delayMs)).toBe(true);
    }
    // Beyond the margin the database refuses: the players never get less than 24 hours.
    expect(satisfiesDrawParameterNotice({ announcedAtMs: approvedAtMs + SETTING_NOTICE_CLOCK_MARGIN_MS + 1, effectiveAtMs: earliest })).toBe(false);
    expect(earliest - approvedAtMs).toBeGreaterThanOrEqual(DRAW_PARAMETER_NOTICE_MS);
    // The defect of 2026-12-05: exactly approval + 24 h is refused by an insertion 1 ms later.
    expect(satisfiesDrawParameterNotice({ announcedAtMs: approvedAtMs + 1, effectiveAtMs: approvedAtMs + DRAW_PARAMETER_NOTICE_MS })).toBe(false);
    // Several keys at once: the margin once, not per key; a key not bound gets none.
    expect(earliestSettingEffectiveAtMs(operator, ['minBet', 'maxBet', 'maxPayoutPerBet'], approvedAtMs)).toBe(earliest);
    expect(earliestSettingEffectiveAtMs(operator, ['minBet'], approvedAtMs)).toBe(approvedAtMs);
  });

  it('D-130 — the API refuses at approval any date earlier than the earliest, with the code the database would have given, and accepts the earliest itself', () => {
    const operator = { kind: 'OPERATOR', operatorId: 'demo-xof' } as const;
    const room = { kind: 'ROOM', roomId: 'main' } as const;
    const at = 1_780_000_000_000;
    for (const [scope, keys] of [[operator, ['maxBet']], [operator, ['minBet']], [room, ['houseEdgeBps']], [room, ['bettingDurationMs']]] as const) {
      expect(settingNoticeRefusal(scope, keys, earliestSettingEffectiveAtMs(scope, keys, at), at), keys.join()).toBeNull();
    }
    expect(settingNoticeRefusal(operator, ['maxBet'], at + DRAW_PARAMETER_NOTICE_MS, at)).toBe('NOTICE_TOO_SHORT');
    expect(settingNoticeRefusal(operator, ['maxBet'], at + DRAW_PARAMETER_NOTICE_MS + SETTING_NOTICE_CLOCK_MARGIN_MS - 1, at)).toBe('NOTICE_TOO_SHORT');
    expect(settingNoticeRefusal(operator, ['maxBet'], at + 2 * DRAW_PARAMETER_NOTICE_MS, at)).toBeNull();
    expect(settingNoticeRefusal(room, ['houseEdgeBps'], at + ROOM_DRAW_PARAMETER_OPERATOR_NOTICE_MS - 1, at)).toBe('OPERATOR_NOTICE_TOO_SHORT');
    expect(settingNoticeRefusal(room, ['bettingDurationMs', 'maxMultiplierCents'], at + DRAW_PARAMETER_NOTICE_MS * 2, at)).toBe('OPERATOR_NOTICE_TOO_SHORT');
    expect(settingNoticeRefusal(operator, ['minBet'], at, at)).toBeNull();
    // The example of an approval "at the earliest": the database instants leave the full notice.
    const approved = v.parse(changeRequestSchema, BACKOFFICE_EXAMPLES.approveChangeRequest.response);
    const payload = approved.payload;
    if (payload.kind !== 'SETTING' || approved.decidedAtMs === null || approved.announcedAtMs === null || approved.effectiveAtMs === null) throw new Error('example');
    expect(payload.requestedEffectiveAtMs).toBeNull();
    expect(approved.effectiveAtMs).toBe(earliestSettingEffectiveAtMs(payload.scope, payload.entries.map((entry) => entry.key), approved.decidedAtMs));
    expect(approved.announcedAtMs).toBeGreaterThan(approved.decidedAtMs);
    expect(satisfiesDrawParameterNotice({ announcedAtMs: approved.announcedAtMs, effectiveAtMs: approved.effectiveAtMs })).toBe(true);
  });

  it('a request expires 72 hours after its proposal, never changes the currency, and is never decided by its author', () => {
    const request = BACKOFFICE_EXAMPLES.proposeChangeRequest.response;
    expect(CHANGE_REQUEST_TTL_MS).toBe(72 * 3_600_000);
    expect(v.is(changeRequestSchema, { ...request, expiresAtMs: request.expiresAtMs + 1 })).toBe(false);
    expect(v.is(changeRequestSchema, { ...request, state: 'APPROVED', decidedBy: request.proposedBy, decidedAtMs: request.proposedAtMs + 1 })).toBe(false);
    expect(v.is(changeRequestSchema, { ...request, state: 'REJECTED', decidedBy: 'u-x', decidedAtMs: request.proposedAtMs + 1, refusalReason: null })).toBe(false);
    const currency = { kind: 'SETTING', scope: { kind: 'OPERATOR', operatorId: 'demo-eur' }, entries: [{ key: 'currency', scope: { kind: 'OPERATOR', operatorId: 'demo-eur' }, value: 'USD' }], requestedEffectiveAtMs: null };
    expect(v.is(changeRequestPayloadSchema, currency)).toBe(false);
    const mixed = { ...request.payload, entries: [{ key: 'houseEdgeBps', scope: { kind: 'ROOM', roomId: 'main' }, value: 300 }] };
    expect(v.is(changeRequestPayloadSchema, mixed)).toBe(false);
  });
});

describe('D-115 — consolidation between currencies is indicative, exact and reproducible', () => {
  it('EUR -> XOF at the fixed parity, rounded down to the franc; XOF -> EUR rounded down to the cent', () => {
    expect(consolidateIndicative(100, 'EUR', 'XOF', '655.957')).toBe(655);
    expect(consolidateIndicative(30_723, 'EUR', 'XOF', '655.957')).toBe(201_529);
    expect(consolidateIndicative(655_957, 'XOF', 'EUR', '0.001524490')).toBe(99_999);
    expect(consolidateIndicative(1_234, 'USD', 'USD', '1')).toBe(1_234);
  });

  it('a negative GGR is rounded down too (toward minus infinity), never toward zero', () => {
    expect(consolidateIndicative(-100, 'EUR', 'XOF', '655.957')).toBe(-656);
    expect(consolidateIndicative(-456, 'EUR', 'USD', '1.05')).toBe(-479);
  });

  it('a rate is decimal text, positive, with two different currencies and two people', () => {
    const [rate] = BACKOFFICE_EXAMPLES.fxRates.response.items;
    if (rate === undefined) throw new Error('example without a rate');
    expect(v.is(fxRateSchema, rate)).toBe(true);
    for (const bad of ['0', '0.000', '-1', '1e3', '655,957', '1.0000000001', ' 1']) expect(v.is(fxRateSchema, { ...rate, rate: bad }), bad).toBe(false);
    expect(v.is(fxRateSchema, { ...rate, to: rate.from })).toBe(false);
    expect(v.is(fxRateSchema, { ...rate, approvedBy: rate.enteredBy })).toBe(false);
    expect(() => consolidateIndicative(1.5, 'EUR', 'XOF', '655.957')).toThrow(RangeError);
    expect(() => consolidateIndicative(1, 'EUR', 'XOF', '655,957')).toThrow(RangeError);
  });

  it('a report never adds two currencies: one group per currency', () => {
    const report = BACKOFFICE_EXAMPLES.reportSummary.response;
    expect(v.is(reportSummaryResponseSchema, report)).toBe(true);
    expect(v.is(reportSummaryResponseSchema, { groups: [report.groups[0], report.groups[0]] })).toBe(false);
    expect(v.is(reportSummaryResponseSchema, { groups: [{ ...report.groups[0], ggr: report.groups[0].ggr + 1 }] })).toBe(false);
  });
});

describe('Q-33, D-117 — the monthly statement carries the negative months forward', () => {
  it('three months: positive, negative, positive', () => {
    const fee = 1_500;
    const november = monthlyStatementFigures(100_000, 0, fee);
    expect(november).toEqual({ net: 100_000, base: 100_000, carriedLossOut: 0, platformShare: 15_000 });
    const december = monthlyStatementFigures(-60_000, november.carriedLossOut, fee);
    expect(december).toEqual({ net: -60_000, base: 0, carriedLossOut: 60_000, platformShare: 0 });
    const january = monthlyStatementFigures(50_000, december.carriedLossOut, fee);
    expect(january).toEqual({ net: -10_000, base: 0, carriedLossOut: 10_000, platformShare: 0 });
    const february = monthlyStatementFigures(40_001, january.carriedLossOut, fee);
    expect(february).toEqual({ net: 30_001, base: 30_001, carriedLossOut: 0, platformShare: 4_500 });
  });

  it('the schema refuses a statement whose arithmetic is not the rule', () => {
    const statement = BACKOFFICE_EXAMPLES.reportMonthly.response.statements[0];
    expect(v.is(monthlyStatementSchema, statement)).toBe(true);
    expect(v.is(monthlyStatementSchema, { ...statement, platformShare: statement.platformShare + 1 })).toBe(false);
    expect(v.is(monthlyStatementSchema, { ...statement, carriedLossOut: 1 })).toBe(false);
    expect(v.is(monthlyStatementSchema, { ...statement, base: statement.ggr })).toBe(false);
    const negative = { ...statement, ggr: -5_000, net: -45_000, base: 0, carriedLossOut: 45_000, platformShare: 0 };
    expect(v.is(monthlyStatementSchema, negative)).toBe(true);
    expect(v.is(monthlyStatementSchema, { ...negative, platformShare: -750 })).toBe(false);
  });
});
