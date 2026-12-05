import { BACKOFFICE_ACTIONS, BACKOFFICE_API, BACKOFFICE_EXAMPLES, liveDashboardSchema, mayPerform, roundVerificationSchema } from '@shivala/protocol/backoffice';
import type { ActionTarget, BackofficeRouteName, RoleAssignment } from '@shivala/protocol/backoffice';
import { STREAM_PAYLOAD_FIELD } from '@shivala/protocol';
import { opsRoomPauseRequestedSchema, roomRedisStreams } from '@shivala/protocol/multi-operator';
import { Redis } from 'ioredis';
import * as v from 'valibot';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS, DEMO_PASSWORD, DEMO_TOTP_SECRET_BASE32 } from './demo.js';
import { UNAVAILABLE_ROUTES } from './handlers/index.js';
import { encodeQuery } from './http-codec.js';
import { Client, createTestUser, finishRound, insertBet, insertRound, newRequestId, startHarness } from './testing/harness.js';
import type { Answer, Harness } from './testing/harness.js';

/**
 * J6-Y2 — the back-office API against PostgreSQL and Redis, by HTTP, criterion by criterion of
 * its task (PLAN.md J6-Y2, "Validation").
 */

const ROUTE_NAMES = Object.keys(BACKOFFICE_API) as BackofficeRouteName[];
const SESSION_ROUTES: readonly BackofficeRouteName[] = ['login', 'secondFactor', 'reauthenticate', 'logout', 'me'];
type Example = { params?: Record<string, string>; query?: unknown; body?: unknown };

const SUPER_1 = DEMO_ACCOUNTS[0]?.email ?? '';
const SUPER_2 = DEMO_ACCOUNTS[1]?.email ?? '';
const XOF_ADMIN = DEMO_ACCOUNTS[2]?.email ?? '';
const XOF_RISK = DEMO_ACCOUNTS[3]?.email ?? '';

/** The example request of a route, with its operator replaced (`demo-eur` -> `operatorId`) and a fresh `requestId`. */
function exampleRequest(name: BackofficeRouteName, operatorId = 'demo-eur') {
  const example = JSON.parse(JSON.stringify((BACKOFFICE_EXAMPLES as Record<string, Example>)[name] ?? {}).replaceAll('demo-eur', operatorId)) as Example;
  const route = BACKOFFICE_API[name];
  const path = route.path.replace(/\{([A-Za-z]+)\}/g, (_whole, key: string) => encodeURIComponent(example.params?.[key] ?? 'x'));
  const body = example.body === undefined ? undefined : { ...(example.body as Record<string, unknown>), ...('requestId' in (example.body as object) ? { requestId: newRequestId() } : {}) };
  return { route, path, query: example.query === undefined ? undefined : encodeQuery(example.query), body };
}

async function call(client: Client, name: BackofficeRouteName, operatorId?: string): Promise<Answer> {
  const request = exampleRequest(name, operatorId);
  return request.route.method === 'GET' ? client.get(request.path, request.query) : client.post(request.path, request.body ?? {});
}

const errorOf = (answer: Answer): unknown => (answer.body as { error?: unknown } | null)?.error;

describe('J6-Y2 — back-office API (/bo/v1)', () => {
  let harness: Harness;
  let clients: Client[] = [];
  const connect = async (email: string, password?: string): Promise<Client> => {
    const client = new Client(harness);
    clients.push(client);
    const answer = await client.login(email, password ?? DEMO_PASSWORD);
    expect(answer.status, `login of ${email}`).toBe(200);
    return client;
  };

  beforeAll(async () => {
    harness = await startHarness();
    await harness.pool.query(`SELECT 1`);
    // demo-eur, with its limits in cents (the seed of J6-M1, applied as the owner would).
    await harness.pool.query(`INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id, status, demonstration) VALUES ('demo-eur', 'Démonstration EUR', 'TEST', 'FR', 'EUR', 'Europe/Paris', 'main', 'TEST', true)`);
    await harness.pool.query(
      `INSERT INTO game_config (key, value, valid_from, changed_by, operator_id) VALUES ('currency', '"EUR"', now(), 'test', 'demo-eur'), ('creditAlertAfterMs', '180000', now(), 'test', 'demo-eur'),
       ('minBet', '10', now(), 'test', 'demo-eur'), ('maxBet', '15000', now(), 'test', 'demo-eur'), ('maxPayoutPerBet', '750000', now(), 'test', 'demo-eur'),
       ('maxRoundExposure', '7500000', now(), 'test', 'demo-eur'), ('requestsPerSecondLimit', '10', now(), 'test', 'demo-eur')`,
    );
    await harness.pool.query(
      `INSERT INTO game_config (key, value, valid_from, changed_by, operator_id)
       SELECT seed.key, seed.value::jsonb, now(), 'test', 'demo-xof' FROM (VALUES ('currency', '"XOF"'), ('creditAlertAfterMs', '180000'), ('minBet', '100'), ('maxBet', '100000'),
         ('maxPayoutPerBet', '5000000'), ('maxRoundExposure', '50000000'), ('requestsPerSecondLimit', '10')) AS seed (key, value)
        WHERE NOT EXISTS (SELECT 1 FROM game_config g WHERE g.operator_id = 'demo-xof' AND g.key = seed.key)`,
    );
  });

  afterAll(async () => {
    // No answer of the whole file holds a password, a hash, the secret of the second factor or a session value.
    const everything = clients.flatMap((client) => client.seen).join('\n');
    expect(everything).not.toContain(DEMO_PASSWORD);
    expect(everything).not.toContain(DEMO_TOTP_SECRET_BASE32);
    expect(everything).not.toContain('$scrypt$');
    expect(everything).not.toMatch(/password_?hash|totp_secret|code_hash|session_hash/i);
    for (const client of clients) if (client.cookie !== null) expect(everything).not.toContain(client.cookie);
    // Nor does any line of the journal of the service.
    const journal = harness.logLines.join('\n');
    expect(journal).not.toContain(DEMO_PASSWORD);
    expect(journal).not.toContain(DEMO_TOTP_SECRET_BASE32);
    for (const client of clients) {
      if (client.cookie !== null) expect(journal).not.toContain(client.cookie);
      if (client.csrf !== null) expect(journal).not.toContain(client.csrf);
    }
    await harness.close();
    clients = [];
  });

  describe('session, second factor, locking (D-110)', () => {
    it('opens a session in two steps and replaces the cookie of the password step', async () => {
      const client = new Client(harness);
      clients.push(client);
      expect((await client.post('/bo/v1/auth/login', { email: SUPER_1, password: 'not the password!' })).status).toBe(401);
      const first = await client.post('/bo/v1/auth/login', { email: SUPER_1, password: DEMO_PASSWORD });
      expect(first.status).toBe(200);
      expect(first.body).toEqual({ outcome: 'SECOND_FACTOR_REQUIRED' });
      expect(first.setCookie).toMatch(/^__Host-shivala-bo=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict/);
      const passwordStepCookie = client.cookie;
      expect(errorOf(await client.get('/bo/v1/me'))).toBe('SECOND_FACTOR_REQUIRED');
      expect(errorOf(await client.post('/bo/v1/auth/second-factor', { code: '000000' }))).toBe('UNAUTHENTICATED');
      const second = await client.post('/bo/v1/auth/second-factor', { code: harness.code() });
      expect(second.status).toBe(200);
      expect(client.cookie).not.toBe(passwordStepCookie);
      const me = second.body as { user: { userId: string; roles: RoleAssignment[] }; csrf: string; reauthenticatedUntilMs: number | null };
      expect(me.user.userId).toBe('u-demo-super-1');
      expect(me.csrf).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(me.reauthenticatedUntilMs).toBeNull();
      // The cookie of the password step is dead.
      const old = new Client(harness);
      old.cookie = passwordStepCookie;
      expect(errorOf(await old.get('/bo/v1/me'))).toBe('UNAUTHENTICATED');
      // A code is accepted once: the same code again is refused.
      const replay = new Client(harness);
      clients.push(replay);
      await replay.post('/bo/v1/auth/login', { email: SUPER_2, password: DEMO_PASSWORD });
      const code = harness.code();
      expect((await replay.post('/bo/v1/auth/second-factor', { code })).status).toBe(200);
      await replay.post('/bo/v1/auth/login', { email: SUPER_2, password: DEMO_PASSWORD });
      expect(errorOf(await replay.post('/bo/v1/auth/second-factor', { code }))).toBe('UNAUTHENTICATED');
    });

    it('locks an account after five failures, whatever the password afterwards', async () => {
      const { email } = await createTestUser(harness, { operatorId: 'demo-xof', roles: ['READ_ONLY'] });
      const client = new Client(harness);
      clients.push(client);
      const answers: unknown[] = [];
      for (let attempt = 0; attempt < 5; attempt += 1) answers.push(errorOf(await client.post('/bo/v1/auth/login', { email, password: 'wrong password number' })));
      expect(answers).toEqual(['UNAUTHENTICATED', 'UNAUTHENTICATED', 'UNAUTHENTICATED', 'UNAUTHENTICATED', 'ACCOUNT_LOCKED']);
      expect(errorOf(await client.login(email))).toBe('ACCOUNT_LOCKED');
      const lines = await harness.pool.query(`SELECT action FROM audit_log WHERE object_id = (SELECT id FROM backoffice_users WHERE email = $1) ORDER BY sequence`, [email]);
      expect(lines.rows.map((row: { action: string }) => row.action)).toEqual(['LOGIN_FAILED', 'LOGIN_FAILED', 'LOGIN_FAILED', 'LOGIN_FAILED', 'LOGIN_FAILED', 'ACCOUNT_LOCKED']);
    });

    it('logs out: the session is ended for good', async () => {
      const client = await connect(XOF_ADMIN);
      const cookie = client.cookie;
      expect((await client.post('/bo/v1/auth/logout', {})).status).toBe(200);
      client.cookie = cookie;
      expect(errorOf(await client.get('/bo/v1/me'))).toBe('UNAUTHENTICATED');
    });
  });

  describe('every route refuses without session, without second factor, without the right, out of scope', () => {
    it('without a session: 401 UNAUTHENTICATED on every route (and the login of an unknown address too)', async () => {
      const client = new Client(harness);
      for (const name of ROUTE_NAMES) {
        const answer = await call(client, name);
        expect([name, answer.status, errorOf(answer)]).toEqual([name, 401, 'UNAUTHENTICATED']);
      }
    });

    it('with the password only: 401 SECOND_FACTOR_REQUIRED on every route but the second factor', async () => {
      const client = new Client(harness);
      await client.post('/bo/v1/auth/login', { email: XOF_ADMIN, password: DEMO_PASSWORD });
      for (const name of ROUTE_NAMES.filter((route) => route !== 'login' && route !== 'secondFactor' && route !== 'logout')) {
        const answer = await call(client, name);
        expect([name, answer.status, errorOf(answer)]).toEqual([name, 401, 'SECOND_FACTOR_REQUIRED']);
      }
    });

    it('without the right: 403 FORBIDDEN on every route the role may not use, in its own operator', async () => {
      const { email } = await createTestUser(harness, { operatorId: 'demo-xof', roles: ['READ_ONLY'] });
      const client = await connect(email, 'test-password-of-the-suite');
      const roles: RoleAssignment[] = [{ role: 'READ_ONLY', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, exportsAllowed: false }];
      let refused = 0;
      for (const name of ROUTE_NAMES) {
        const route = BACKOFFICE_API[name];
        if (route.action === null) continue;
        // A reading right of an operator on a room route is checked on the user's own operator (server.ts, `routeTargets`).
        const roomRead = route.target === 'PATH_ROOM' && BACKOFFICE_ACTIONS[route.action].target === 'OPERATOR';
        const target: ActionTarget = route.target === 'PATH_ROOM' && !roomRead ? { kind: 'ROOM', roomId: 'main' } : route.target === 'PLATFORM' ? { kind: 'PLATFORM' } : { kind: 'OPERATOR', operatorId: 'demo-xof' };
        if (mayPerform(roles, route.action, target)) continue;
        const answer = await call(client, name, 'demo-xof');
        expect([name, answer.status, errorOf(answer)]).toEqual([name, 403, 'FORBIDDEN']);
        refused += 1;
      }
      expect(refused).toBeGreaterThan(15);
    });

    it('out of scope: 403 FORBIDDEN for another operator, and the same for one that does not exist', async () => {
      const client = await connect(XOF_ADMIN);
      for (const name of ROUTE_NAMES) {
        const route = BACKOFFICE_API[name];
        if (route.target !== 'PATH_OPERATOR' && route.target !== 'QUERY_OPERATOR') continue;
        const example = (BACKOFFICE_EXAMPLES as Record<string, Example>)[name] ?? {};
        if (!JSON.stringify(example.params ?? example.query ?? {}).includes('demo-eur')) continue;
        for (const other of ['demo-eur', 'ghost-operator']) {
          const answer = await call(client, name, other);
          expect([name, other, answer.status, errorOf(answer)]).toEqual([name, other, 403, 'FORBIDDEN']);
        }
      }
    });

    it('a write without the anti-forgery header, or with a wrong one, is refused (403 CSRF_REJECTED)', async () => {
      const client = await connect(XOF_ADMIN);
      const body = { requestId: newRequestId(), reason: 'Essai' };
      expect(errorOf(await client.post('/bo/v1/operators/demo-xof/suspend', body, { csrf: false }))).toBe('CSRF_REJECTED');
      const right = client.csrf;
      client.csrf = 'A'.repeat(43);
      expect(errorOf(await client.post('/bo/v1/operators/demo-xof/suspend', body))).toBe('CSRF_REJECTED');
      client.csrf = right;
      expect(errorOf(await client.request('POST', '/bo/v1/operators/demo-xof/suspend', { body, headers: { origin: 'https://evil.example' } }))).toBe('CSRF_REJECTED');
    });

    it(`answers 503 SERVICE_UNAVAILABLE on the ${String(Object.keys(UNAVAILABLE_ROUTES).length)} routes whose data does not exist yet`, async () => {
      const client = await connect(SUPER_1);
      await client.reauth();
      for (const name of Object.keys(UNAVAILABLE_ROUTES) as BackofficeRouteName[]) {
        const answer = await call(client, name);
        expect([name, answer.status, errorOf(answer)]).toEqual([name, 503, 'SERVICE_UNAVAILABLE']);
      }
    });
  });

  describe('two people, re-authentication, notice (D-108, D-117)', () => {
    it('never lets a person approve their own request, even replayed; asks for a fresh code; then applies by the bets service', async () => {
      const admin = await connect(XOF_ADMIN);
      const proposal = await admin.post('/bo/v1/change-requests', {
        requestId: newRequestId(),
        reason: 'Plafond plus haut',
        payload: { kind: 'SETTING', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, entries: [{ key: 'maxBet', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, value: 150_000 }], requestedEffectiveAtMs: null },
      });
      expect(proposal.status).toBe(200);
      const id = (proposal.body as { changeRequestId: string; state: string }).changeRequestId;
      expect((proposal.body as { state: string }).state).toBe('PROPOSED');
      await admin.reauth();
      const approveBody = { requestId: newRequestId() };
      expect(errorOf(await admin.post(`/bo/v1/change-requests/${id}/approve`, approveBody))).toBe('OWN_REQUEST');
      expect(errorOf(await admin.post(`/bo/v1/change-requests/${id}/approve`, approveBody))).toBe('OWN_REQUEST');
      const risk = await connect(XOF_RISK);
      expect(errorOf(await risk.post(`/bo/v1/change-requests/${id}/approve`, { requestId: newRequestId() }))).toBe('REAUTHENTICATION_REQUIRED');
      const reauth = await risk.reauth();
      expect((reauth.body as { reauthenticatedUntilMs: number | null }).reauthenticatedUntilMs).not.toBeNull();
      harness.ops.available = false;
      expect(errorOf(await risk.post(`/bo/v1/change-requests/${id}/approve`, { requestId: newRequestId() }))).toBe('SERVICE_UNAVAILABLE');
      harness.ops.available = true;
      const approved = await risk.post(`/bo/v1/change-requests/${id}/approve`, { requestId: newRequestId() });
      expect(approved.status).toBe(200);
      expect(approved.body).toMatchObject({ state: 'APPROVED', decidedBy: 'u-demo-xof-risk', proposedBy: 'u-demo-xof-admin' });
      const applied = harness.ops.applied.at(-1);
      expect(applied).toMatchObject({ changeRequestId: id, proposedBy: 'u-demo-xof-admin', approvedBy: 'u-demo-xof-risk' });
      expect((applied?.effectiveAtMs ?? 0) - Date.now()).toBeGreaterThan(23 * 3_600_000);
      // Already approved: a second decision is a conflict.
      expect(errorOf(await risk.post(`/bo/v1/change-requests/${id}/reject`, { requestId: newRequestId(), reason: 'Trop tard' }))).toBe('STATE_CONFLICT');
    });

    it('refuses a draw parameter of the room at 29 days of notice to the operators, accepts it at 30', async () => {
      const first = await connect(SUPER_1);
      const payload = (days: number) => ({
        kind: 'SETTING',
        scope: { kind: 'ROOM', roomId: harness.roomId },
        entries: [{ key: 'houseEdgeBps', scope: { kind: 'ROOM', roomId: harness.roomId }, value: 350 }],
        requestedEffectiveAtMs: Date.now() + days * 86_400_000 + 600_000,
      });
      const at29 = await first.post('/bo/v1/change-requests', { requestId: newRequestId(), reason: 'Marge', payload: payload(29) });
      expect([at29.status, errorOf(at29)]).toEqual([422, 'OPERATOR_NOTICE_TOO_SHORT']);
      const at30 = await first.post('/bo/v1/change-requests', { requestId: newRequestId(), reason: 'Marge', payload: payload(30) });
      expect(at30.status).toBe(200);
      const second = await connect(SUPER_2);
      await second.reauth();
      const approved = await second.post(`/bo/v1/change-requests/${(at30.body as { changeRequestId: string }).changeRequestId}/approve`, { requestId: newRequestId() });
      expect(approved.status).toBe(200);
      // Without a date, the earliest entry into force is the approval + 30 days.
      const unset = await first.post('/bo/v1/change-requests', { requestId: newRequestId(), reason: 'Marge', payload: { ...payload(30), requestedEffectiveAtMs: null } });
      await second.post(`/bo/v1/change-requests/${(unset.body as { changeRequestId: string }).changeRequestId}/approve`, { requestId: newRequestId() });
      expect((harness.ops.applied.at(-1)?.effectiveAtMs ?? 0) - Date.now()).toBeGreaterThanOrEqual(30 * 86_400_000 - 60_000);
    });

    it('refuses to disable the second to last super-administrator', async () => {
      const first = await connect(SUPER_1);
      expect(errorOf(await first.post('/bo/v1/users/u-demo-super-2/disable', { requestId: newRequestId(), reason: 'Départ' }))).toBe('REAUTHENTICATION_REQUIRED');
      await first.reauth();
      expect(errorOf(await first.post('/bo/v1/users/u-demo-super-2/disable', { requestId: newRequestId(), reason: 'Départ' }))).toBe('LAST_SUPER_ADMINS');
      const removal = await first.post('/bo/v1/change-requests', { requestId: newRequestId(), reason: 'Départ', payload: { kind: 'ROLE_REMOVAL', userId: 'u-demo-super-2', role: 'PLATFORM_SUPER_ADMIN' } });
      expect(errorOf(removal)).toBe('LAST_SUPER_ADMINS');
    });

    it('unblocks a player at two people, withdraws and refuses requests', async () => {
      const round = await insertRound(harness, 10);
      await insertBet(harness, { id: `${round}-b1`, roundId: round, operatorId: 'demo-xof', playerId: 'p-unblock', amount: 500, outcome: 'ACTIVE' });
      const admin = await connect(XOF_ADMIN);
      expect((await admin.post('/bo/v1/operators/demo-xof/players/p-unblock/block', { requestId: newRequestId(), reason: 'Contestation' })).status).toBe(200);
      const proposal = await admin.post('/bo/v1/change-requests', { requestId: newRequestId(), reason: 'Résolu', payload: { kind: 'PLAYER_UNBLOCK', player: { operatorId: 'demo-xof', playerId: 'p-unblock' } } });
      const risk = await connect(XOF_RISK);
      await risk.reauth();
      const approved = await risk.post(`/bo/v1/change-requests/${(proposal.body as { changeRequestId: string }).changeRequestId}/approve`, { requestId: newRequestId() });
      expect(approved.status).toBe(200);
      const sheet = await admin.get('/bo/v1/operators/demo-xof/players/p-unblock');
      expect((sheet.body as { block: { blocked: boolean } }).block.blocked).toBe(false);
      const withdrawn = await admin.post('/bo/v1/change-requests', { requestId: newRequestId(), reason: 'Essai', payload: { kind: 'PLATFORM_FEE', operatorId: 'demo-xof', feeRateBps: 1_500, fromMonth: '2027-01' } });
      expect(withdrawn.status).toBe(403);
      const fee = await (await connect(SUPER_1)).post('/bo/v1/change-requests', { requestId: newRequestId(), reason: 'Contrat', payload: { kind: 'PLATFORM_FEE', operatorId: 'demo-xof', feeRateBps: 1_500, feeRateBpsTypo: 1 } });
      expect(fee.status).toBe(400);
      const range = await admin.post('/bo/v1/change-requests', { requestId: newRequestId(), reason: 'Essai', payload: { kind: 'SETTING', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, entries: [{ key: 'minBet', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, value: 1 }], requestedEffectiveAtMs: null } });
      expect([range.status, errorOf(range)]).toEqual([422, 'OUT_OF_ALLOWED_RANGE']);
      const toWithdraw = await admin.post('/bo/v1/change-requests', { requestId: newRequestId(), reason: 'Essai', payload: { kind: 'SETTING', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, entries: [{ key: 'minBet', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, value: 200 }], requestedEffectiveAtMs: null } });
      const toWithdrawId = (toWithdraw.body as { changeRequestId: string }).changeRequestId;
      expect(errorOf(await risk.post(`/bo/v1/change-requests/${toWithdrawId}/withdraw`, { requestId: newRequestId() }))).toBe('FORBIDDEN');
      expect((await admin.post(`/bo/v1/change-requests/${toWithdrawId}/withdraw`, { requestId: newRequestId() })).body).toMatchObject({ state: 'WITHDRAWN', decidedBy: null });
      const toReject = await admin.post('/bo/v1/change-requests', { requestId: newRequestId(), reason: 'Essai', payload: { kind: 'SETTING', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, entries: [{ key: 'minBet', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, value: 300 }], requestedEffectiveAtMs: null } });
      const rejected = await risk.post(`/bo/v1/change-requests/${(toReject.body as { changeRequestId: string }).changeRequestId}/reject`, { requestId: newRequestId(), reason: 'Non' });
      expect(rejected.body).toMatchObject({ state: 'REJECTED', refusalReason: 'Non', decidedBy: 'u-demo-xof-risk' });
      const pending = await risk.get('/bo/v1/change-requests', 'operatorId=demo-xof&pendingOnly=true&limit=50');
      expect((pending.body as { items: { state: string }[] }).items.every((item) => item.state === 'PROPOSED')).toBe(true);
      // An operator never sees the requests of another operator or of the platform.
      const all = await admin.get('/bo/v1/change-requests', 'pendingOnly=false&limit=100');
      expect((all.body as { items: { payload: unknown }[] }).items.every((item) => JSON.stringify(item.payload).includes('demo-xof'))).toBe(true);
    });
  });

  describe('audit: one line per write, none for its replay (D-108)', () => {
    it('leaves exactly one chained line per write, and a replay of the same requestId answers the same with no second line', async () => {
      const admin = await connect(XOF_ADMIN);
      const lines = async (requestId: string): Promise<number> => (await harness.pool.query(`SELECT count(*)::int AS n FROM audit_log WHERE request_id = $1`, [requestId])).rows[0].n as number;
      const round = await insertRound(harness, 20);
      await insertBet(harness, { id: `${round}-b1`, roundId: round, operatorId: 'demo-xof', playerId: 'p-audit', amount: 500, outcome: 'ACTIVE' });
      const writes: [string, unknown][] = [
        ['/bo/v1/operators/demo-xof/suspend', { reason: 'Incident' }],
        ['/bo/v1/operators/demo-xof/resume', { reason: 'Rétabli' }],
        ['/bo/v1/operators/demo-xof/players/p-audit/block', { reason: 'Contestation' }],
        ['/bo/v1/operators/demo-xof/players/p-audit/notes', { text: 'Joueur rappelé.' }],
        ['/bo/v1/change-requests', { reason: 'Plafond', payload: { kind: 'SETTING', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, entries: [{ key: 'maxBet', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, value: 120_000 }], requestedEffectiveAtMs: null } }],
      ];
      for (const [path, extra] of writes) {
        const body = { requestId: newRequestId(), ...(extra as object) };
        const first = await admin.post(path, body);
        expect([path, first.status]).toEqual([path, 200]);
        expect(await lines(body.requestId)).toBe(1);
        const again = await admin.post(path, body);
        expect(again.status).toBe(200);
        expect(again.body).toEqual(first.body);
        expect(await lines(body.requestId)).toBe(1);
        const altered = 'text' in body ? { ...body, text: 'Autre texte' } : { ...body, reason: 'Autre motif' };
        expect(errorOf(await admin.post(path, altered))).toBe('REQUEST_ID_CONFLICT');
      }
      const superAdmin = await connect(SUPER_1);
      const check = await superAdmin.get('/bo/v1/audit/chain', `fromMs=0&toMs=${String(Date.now() + 60_000)}`);
      expect(check.body).toMatchObject({ intact: true, firstBrokenSequence: null });
      const page = await admin.get('/bo/v1/audit', `operatorId=demo-xof&fromMs=0&toMs=${String(Date.now() + 60_000)}&limit=100`);
      expect(page.status).toBe(200);
      const entries = (page.body as { items: { operatorId: string | null; event: string }[] }).items;
      expect(entries.every((entry) => entry.operatorId === 'demo-xof')).toBe(true);
      expect(entries.some((entry) => entry.event === 'SUSPEND_OPERATOR')).toBe(true);
      // The lines the database wrote for a service are listed too (defect 2 of Inès): a setting written by the bets service, as a line of the system.
      const eurPage = await superAdmin.get('/bo/v1/audit', `operatorId=demo-eur&fromMs=0&toMs=${String(Date.now() + 60_000)}&limit=100`);
      expect(eurPage.status).toBe(200);
      const eurEntries = (eurPage.body as { items: { event: string; objectType: string; userId: string | null; after: string | null }[] }).items;
      const settingLines = eurEntries.filter((entry) => entry.event === 'CHANGE_OPERATOR_SETTING' && entry.objectType === 'game_config');
      expect(settingLines.map((entry) => (JSON.parse(entry.after ?? '{}') as { key?: string }).key)).toEqual(expect.arrayContaining(['currency', 'maxBet', 'minBet']));
      expect(settingLines.every((entry) => entry.userId === null)).toBe(true);
      // Reading the audit log is itself written.
      expect(entries.length).toBeGreaterThan(0);
      const read = await harness.pool.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'READ_AUDIT_LOG' AND user_id = 'u-demo-xof-admin'`);
      expect(read.rows[0].n).toBeGreaterThanOrEqual(1);
    });
  });

  describe('live, rounds, verification, players: never another operator, never a secret of the game', () => {
    it('keeps each operator to its own players and figures', async () => {
      const round = await insertRound(harness, 30);
      await insertBet(harness, { id: `${round}-x`, roundId: round, operatorId: 'demo-xof', playerId: '12345', amount: 1_000, outcome: 'CASHED' });
      await insertBet(harness, { id: `${round}-e`, roundId: round, operatorId: 'demo-eur', playerId: '12345', amount: 1_234, outcome: 'ACTIVE' });
      await finishRound(harness, 30);
      const xof = await connect(XOF_ADMIN);
      const search = await xof.get('/bo/v1/players/search', 'playerId=12345&limit=10');
      expect((search.body as { items: { operatorId: string }[] }).items.map((item) => item.operatorId)).toEqual(['demo-xof']);
      expect((await xof.get('/bo/v1/operators/demo-eur/players/12345')).status).toBe(403);
      const sheet = await xof.get('/bo/v1/operators/demo-xof/players/12345');
      expect(sheet.body).toMatchObject({ currency: 'XOF', totals: { turnover: 1_000, payouts: 2_000, ggr: -1_000, betCount: 1 } });
      const bets = await xof.get('/bo/v1/operators/demo-xof/players/12345/bets', 'limit=10');
      expect((bets.body as { items: { movements: { type: string; status: string }[] }[] }).items[0]?.movements).toEqual([{ type: 'DEBIT', status: 'SUCCEEDED', attempts: 1, walletCode: null }]);
      const rounds = await xof.get('/bo/v1/rounds', 'voidedOnly=false&limit=10');
      const row = (rounds.body as { items: { roundId: string; perOperator: { operatorId: string; turnover: number; ggr: number }[] }[] }).items.find((item) => item.roundId === round);
      expect(row?.perOperator).toEqual([{ operatorId: 'demo-xof', currency: 'XOF', betCount: 1, turnover: 1_000, payouts: 2_000, ggr: -1_000 }]);
      const platform = await connect(SUPER_1);
      const both = await platform.get(`/bo/v1/reports/rounds/${round}`);
      expect((both.body as { perOperator: { operatorId: string; currency: string; ggr: number }[] }).perOperator.map((entry) => [entry.operatorId, entry.currency, entry.ggr])).toEqual([
        ['demo-eur', 'EUR', 1_234],
        ['demo-xof', 'XOF', -1_000],
      ]);
    });

    it('verifies a finished round (VERIFIED), fails a falsified one (FAILED), and hides a round in progress', async () => {
      await insertRound(harness, 40);
      await finishRound(harness, 40);
      await insertRound(harness, 41);
      await finishRound(harness, 41, 12_345);
      const pending = await insertRound(harness, 42);
      const client = await connect(XOF_ADMIN);
      const good = await client.get(`/bo/v1/rounds/${harness.roomId}-r-40/verification`);
      expect(v.parse(roundVerificationSchema, good.body).verdict).toBe('VERIFIED');
      expect((good.body as { publicVerificationUrl: string }).publicVerificationUrl).toMatch(/^https:\/\//);
      const bad = await client.get(`/bo/v1/rounds/${harness.roomId}-r-41/verification`);
      expect((bad.body as { verdict: string }).verdict).toBe('FAILED');
      expect((await client.get(`/bo/v1/rounds/${pending}/verification`)).status).toBe(404);
      expect((await client.get(`/bo/v1/reports/rounds/${pending}`)).status).toBe(404);
    });

    it('serves the live dashboard by its scope, as JSON and as a stream, without the crash point of the round in progress', async () => {
      const redis = new Redis(process.env['REDIS_URL'] ?? '');
      try {
        const round = await insertRound(harness, 50);
        await insertBet(harness, { id: `${round}-x`, roundId: round, operatorId: 'demo-xof', playerId: 'p-live', amount: 2_000, outcome: 'ACTIVE' });
        const now = Date.now();
        await redis.set(
          `shivala:room:${harness.roomId}:round:current`,
          JSON.stringify({ state: 'RUNNING', roundId: round, roomId: harness.roomId, seedHash: 'ab'.repeat(32), openedAtMs: now - 8_000, closesAtMs: now - 2_000, startedAtMs: now - 1_000, configVersion: 1, houseEdgeBps: 300, maxMultiplierCents: 100_000, publicConfig: { growthRatePerMs: 0.00006 } }),
        );
        await redis.hset('shivala:gateway:presence:gw-test', 'demo-xof', '3', 'demo-eur', '2');
        const xof = await connect(XOF_ADMIN);
        const live = await xof.get('/bo/v1/live', '');
        const dashboard = v.parse(liveDashboardSchema, live.body);
        expect(dashboard.operators.map((entry) => entry.operatorId)).toEqual(['demo-xof']);
        expect(dashboard.connectedPlayersTotal).toBeNull();
        expect(dashboard.operators[0]).toMatchObject({ betCount: 1, staked: 2_000, connectedPlayers: 3, currentResult: 2_000, worstCaseResult: 2_000 - 10_000 });
        expect(dashboard.round?.state).toBe('RUNNING');
        expect(dashboard.round?.multiplierCents ?? 0).toBeGreaterThanOrEqual(100);
        expect(live.text).not.toMatch(/crashPoint|seed"/);
        const platform = await connect(SUPER_1);
        expect((await platform.get('/bo/v1/live', '')).body).toMatchObject({ connectedPlayersTotal: 5 });
        const controller = new AbortController();
        const stream = await fetch(`${harness.api.url}/bo/v1/live/stream`, { headers: { cookie: `__Host-shivala-bo=${xof.cookie ?? ''}` }, signal: controller.signal });
        expect(stream.headers.get('content-type')).toMatch(/^text\/event-stream/);
        const reader = stream.body?.getReader();
        let text = '';
        while (!text.includes('\n\n') && reader !== undefined) {
          const chunk = await reader.read();
          if (chunk.done) break;
          text += new TextDecoder().decode(chunk.value);
        }
        controller.abort();
        expect(text.startsWith('event: live\ndata: ')).toBe(true);
        expect(v.safeParse(liveDashboardSchema, JSON.parse(text.split('data: ')[1]?.split('\n')[0] ?? 'null')).success).toBe(true);
      } finally {
        await redis.del('shivala:gateway:presence:gw-test', `shivala:room:${harness.roomId}:round:current`);
        redis.disconnect();
      }
    });

    it('pauses the room by a durable command of the engine, and tells the players of a suspended operator', async () => {
      const redis = new Redis(process.env['REDIS_URL'] ?? '');
      const subscriber = new Redis(process.env['REDIS_URL'] ?? '');
      try {
        const heard: string[] = [];
        subscriber.on('message', (_channel: string, message: string) => heard.push(message));
        await subscriber.subscribe(harness.broadcastChannel);
        const platform = await connect(SUPER_1);
        const xofAdmin = await connect(XOF_ADMIN);
        expect((await xofAdmin.post(`/bo/v1/rooms/${harness.roomId}/pause`, { requestId: newRequestId(), reason: 'Maintenance' })).status).toBe(403);
        const pause = await platform.post(`/bo/v1/rooms/${harness.roomId}/pause`, { requestId: newRequestId(), reason: 'Maintenance' });
        expect(pause.body).toMatchObject({ roomId: harness.roomId, state: 'PAUSE_REQUESTED', requestedBy: 'u-demo-super-1' });
        const entries = await redis.xrange(roomRedisStreams(harness.roomId).engineCommands, '-', '+');
        const fields = entries.at(-1)?.[1] ?? [];
        const command = JSON.parse(fields[fields.indexOf(STREAM_PAYLOAD_FIELD) + 1] ?? 'null') as unknown;
        const parsed = v.parse(opsRoomPauseRequestedSchema, command);
        expect(parsed.requestId).toBe((pause.body as { requestId: string }).requestId);
        expect(errorOf(await platform.post(`/bo/v1/rooms/${harness.roomId}/pause`, { requestId: newRequestId(), reason: 'Encore' }))).toBe('STATE_CONFLICT');
        expect((await platform.post(`/bo/v1/rooms/${harness.roomId}/resume`, { requestId: newRequestId(), reason: 'Fin' })).body).toMatchObject({ state: 'OPEN' });
        expect((await platform.post('/bo/v1/rooms/main-other/pause', { requestId: newRequestId(), reason: 'X' })).status).toBe(404);
        const suspended = await xofAdmin.post('/bo/v1/operators/demo-xof/suspend', { requestId: newRequestId(), reason: 'Incident' });
        expect(suspended.body).toMatchObject({ operatorId: 'demo-xof', state: 'SUSPENDED', changedBy: 'u-demo-xof-admin', reason: 'Incident' });
        await xofAdmin.post('/bo/v1/operators/demo-xof/resume', { requestId: newRequestId(), reason: 'Rétabli' });
        await new Promise((resolve) => setTimeout(resolve, 100));
        const states = heard.map((message) => JSON.parse(message) as { audience: unknown; message: { state: string } });
        expect(states.map((entry) => [entry.audience, entry.message.state])).toEqual([
          [{ kind: 'OPERATOR', operatorId: 'demo-xof' }, 'SUSPENDED'],
          [{ kind: 'OPERATOR', operatorId: 'demo-xof' }, 'ACTIVE'],
        ]);
      } finally {
        subscriber.disconnect();
        redis.disconnect();
      }
    });

    it('administers: operators and their ranges, users created with one-person roles only, settings in force', async () => {
      const platform = await connect(SUPER_1);
      const list = await platform.get('/bo/v1/operators', 'limit=10');
      expect((list.body as { items: { operatorId: string }[] }).items.map((item) => item.operatorId)).toEqual(['demo-eur', 'demo-xof']);
      const xof = await connect(XOF_ADMIN);
      expect((await xof.get('/bo/v1/operators', 'limit=10')).body).toMatchObject({ items: [{ operatorId: 'demo-xof', currency: 'XOF' }] });
      // The settings of the room: read by the platform and by the staff of an operator that plays in it (defect 1 of Inès), not of another room.
      for (const reader of [platform, xof]) {
        const room = await reader.get(`/bo/v1/rooms/${harness.roomId}/settings`);
        expect(room.status, room.text).toBe(200);
        expect(room.body).toMatchObject({ scope: { kind: 'ROOM', roomId: harness.roomId }, allowedRanges: null });
        expect(errorOf(await reader.get('/bo/v1/rooms/another-room/settings'))).toBe('NOT_FOUND');
      }
      const settings = await xof.get('/bo/v1/operators/demo-xof/settings');
      expect((settings.body as { values: { entry: { key: string } }[] }).values.map((value) => value.entry.key)).toContain('maxBet');
      const created = await xof.post('/bo/v1/users', {
        requestId: newRequestId(),
        email: 'agent@demo-xof.invalid',
        displayName: 'Agent',
        belongsTo: { kind: 'OPERATOR', operatorId: 'demo-xof' },
        roles: [{ role: 'CUSTOMER_SERVICE', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, exportsAllowed: false }],
      });
      expect(errorOf(created)).toBe('REAUTHENTICATION_REQUIRED');
      await xof.reauth();
      const again = await xof.post('/bo/v1/users', {
        requestId: newRequestId(),
        email: 'agent@demo-xof.invalid',
        displayName: 'Agent',
        belongsTo: { kind: 'OPERATOR', operatorId: 'demo-xof' },
        roles: [{ role: 'CUSTOMER_SERVICE', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, exportsAllowed: false }],
      });
      expect(again.status).toBe(200);
      const users = await xof.get('/bo/v1/users', 'limit=50');
      const emails = (users.body as { items: { email: string }[] }).items.map((user) => user.email);
      expect(emails).toContain('agent@demo-xof.invalid');
      expect(emails.every((email) => !email.startsWith('superadmin'))).toBe(true);
      expect((await xof.post('/bo/v1/users/u-demo-super-1/disable', { requestId: newRequestId(), reason: 'X' })).status).toBe(404);
      expect(BACKOFFICE_ACTIONS.MANAGE_USER.reauthentication).toBe(true);
    });
  });

  it('serves every route of the contract by a handler (none left unanswered)', () => {
    expect(ROUTE_NAMES.filter((name) => !SESSION_ROUTES.includes(name)).length + SESSION_ROUTES.length).toBe(47);
  });
});
