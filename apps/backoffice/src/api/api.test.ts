import * as v from 'valibot';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { BACKOFFICE_ADDITION_EXAMPLES, BACKOFFICE_API, BACKOFFICE_EXAMPLES, backofficeUserSchema } from '@shivala/protocol/backoffice';
import type { BackofficeRouteName, BackofficeUser, ConfirmEnrollmentResponse, IssueInvitationResponse, LiveDashboard, StartEnrollmentResponse } from '@shivala/protocol/backoffice';

import { ApiClient, fillPath } from './client.js';
import type { ResponseOf, Transport, TransportRequest } from './client.js';
import { DOUBLE_LOCK_AFTER_FAILURES, EUR_DEMO_OPERATOR, XOF_DEMO_OPERATOR, createDoubleTransport, scenarioFromSearch } from './double.js';
import type { DoubleScenario } from './double.js';
import { CSRF_HEADER, createHttpTransport, encodeQuery } from './http.js';
import { DOUBLE_CODES, DOUBLE_PASSWORD, DOUBLE_PERSONAS } from './personas.js';

const ROUTE_NAMES = Object.keys(BACKOFFICE_API) as BackofficeRouteName[];
const SESSION_ROUTES = new Set<BackofficeRouteName>(['login', 'secondFactor', 'reauthenticate', 'logout', 'me']);

function persona(email: string) {
  const found = DOUBLE_PERSONAS.find((candidate) => candidate.email === email);
  if (found === undefined) throw new Error(`no persona ${email}`);
  return found;
}
const PLATFORM_ADMIN = persona('plateforme@plateforme.example');
const EUR_ADMIN = persona('admin@operateur.example');
const XOF_READER = persona('lecture@demo-xof.example');

async function signedIn(email: string, scenario: DoubleScenario = 'NORMAL'): Promise<ApiClient> {
  const client = new ApiClient(createDoubleTransport({ scenario }));
  expect((await client.call('login', { body: { email, password: DOUBLE_PASSWORD } })).ok).toBe(true);
  expect((await client.call('secondFactor', { body: { code: DOUBLE_CODES[0] } })).ok).toBe(true);
  return client;
}

describe('accounts of the double', () => {
  it('are valid users of the contract, one per address, covering platform and both operators', () => {
    for (const user of DOUBLE_PERSONAS) expect(v.safeParse(backofficeUserSchema, user).success, user.email).toBe(true);
    expect(new Set(DOUBLE_PERSONAS.map((user) => user.email)).size).toBe(DOUBLE_PERSONAS.length);
    const scopes = new Set(DOUBLE_PERSONAS.map((user) => (user.belongsTo.kind === 'PLATFORM' ? 'PLATFORM' : user.belongsTo.operatorId)));
    expect(scopes).toEqual(new Set(['PLATFORM', EUR_DEMO_OPERATOR, XOF_DEMO_OPERATOR]));
    expect(BACKOFFICE_EXAMPLES.me.response.user).toEqual(EUR_ADMIN);
  });
});

describe('typed answers', () => {
  it('are the types of the contract (J6-A3, D-119), additions included: none declared by the application', () => {
    expectTypeOf<ResponseOf<'live'>>().toEqualTypeOf<LiveDashboard>();
    expectTypeOf<ResponseOf<'users'>['items'][number]>().toEqualTypeOf<BackofficeUser>();
    expectTypeOf<ResponseOf<'issueInvitation'>>().toEqualTypeOf<IssueInvitationResponse>();
    expectTypeOf<ResponseOf<'startEnrollment'>>().toEqualTypeOf<StartEnrollmentResponse>();
    expectTypeOf<ResponseOf<'confirmEnrollment'>>().toEqualTypeOf<ConfirmEnrollmentResponse>();
  });
});

describe('ApiClient', () => {
  it('substitutes and encodes path parameters', () => {
    expect(fillPath('/bo/v1/operators/{operatorId}/players/{playerId}', { operatorId: 'demo-eur', playerId: 'a b' })).toBe('/bo/v1/operators/demo-eur/players/a%20b');
    expect(() => fillPath('/bo/v1/operators/{operatorId}', {})).toThrow(TypeError);
  });

  it('checks the input against the contract and sends NOTHING when it does not match', async () => {
    const sent: TransportRequest[] = [];
    const client = new ApiClient({ send: async (request) => (sent.push(request), { status: 200, body: {} }) });
    const shortPassword = await client.call('login', { body: { email: 'a@b.example', password: 'court' } });
    expect(shortPassword).toMatchObject({ ok: false, error: { kind: 'INVALID_INPUT' } });
    const extraField = await client.call('live', { query: { operatorId: null, secret: 1 } });
    expect(extraField.ok).toBe(false);
    const unexpectedBody = await client.call('me', { body: {} });
    expect(unexpectedBody.ok).toBe(false);
    expect(sent).toEqual([]);
  });

  it('refuses before sending a proposal whose XOF amount carries cents (D-114)', async () => {
    const sent: TransportRequest[] = [];
    const client = new ApiClient({ send: async (request) => (sent.push(request), { status: 200, body: {} }) });
    const example = BACKOFFICE_EXAMPLES.proposeChangeRequest.body;
    const body = { ...example, payload: { ...example.payload, entries: [{ ...example.payload.entries[0], value: 100.5 }] } };
    expect((await client.callRoute('proposeChangeRequest', { body })).ok).toBe(false);
    expect(sent).toEqual([]);
  });

  it('shows nothing of an answer that does not match the contract', async () => {
    const client = new ApiClient({ send: async () => ({ status: 200, body: { ...BACKOFFICE_EXAMPLES.me.response, password: 'x' } }) });
    expect(await client.call('me')).toEqual({ ok: false, error: { kind: 'UNREADABLE' } });
    const garbled = new ApiClient({ send: async () => ({ status: 500, body: '<html>' }) });
    expect(await garbled.call('me')).toEqual({ ok: false, error: { kind: 'UNREADABLE' } });
  });

  it('reports a transport that throws as a network failure', async () => {
    const client = new ApiClient({ send: () => Promise.reject(new Error('offline')) });
    expect(await client.call('me')).toEqual({ ok: false, error: { kind: 'NETWORK' } });
  });

  it('keeps the anti-forgery value in memory, sends it on writes only, forgets it at logout', async () => {
    const seen: TransportRequest[] = [];
    const double = createDoubleTransport();
    const spy: Transport = { send: (request) => (seen.push(request), double.send(request)) };
    const client = new ApiClient(spy);
    await client.call('login', { body: { email: EUR_ADMIN.email, password: DOUBLE_PASSWORD } });
    expect(client.hasCsrf).toBe(false);
    await client.call('secondFactor', { body: { code: DOUBLE_CODES[0] } });
    expect(client.hasCsrf).toBe(true);
    await client.call('live', { query: { operatorId: null } });
    const suspend = BACKOFFICE_EXAMPLES.suspendOperator;
    expect((await client.callRoute('suspendOperator', { params: suspend.params, body: suspend.body })).ok).toBe(true);
    expect(seen.find((request) => request.name === 'live')?.csrf).toBeNull();
    expect(seen.find((request) => request.name === 'suspendOperator')?.csrf).toBe(BACKOFFICE_EXAMPLES.me.response.csrf);
    await client.call('logout', { body: {} });
    expect(client.hasCsrf).toBe(false);
  });
});

describe('double of the API: session', () => {
  it('asks the password, then the one-time code, before anything else', async () => {
    const client = new ApiClient(createDoubleTransport());
    expect(await client.call('me')).toMatchObject({ ok: false, error: { kind: 'API', code: 'UNAUTHENTICATED', status: 401 } });
    expect((await client.call('login', { body: { email: EUR_ADMIN.email, password: DOUBLE_PASSWORD } })).ok).toBe(true);
    expect(await client.call('live', { query: { operatorId: null } })).toMatchObject({ ok: false, error: { code: 'SECOND_FACTOR_REQUIRED' } });
    expect(await client.call('secondFactor', { body: { code: '000000' } })).toMatchObject({ ok: false, error: { code: 'UNAUTHENTICATED' } });
    expect(await client.call('login', { body: { email: EUR_ADMIN.email, password: DOUBLE_PASSWORD } })).toMatchObject({ ok: true });
    const me = await client.call('secondFactor', { body: { code: DOUBLE_CODES[1] ?? '' } });
    expect(me.ok && me.value.user.userId).toBe(EUR_ADMIN.userId);
    expect((await client.call('logout', { body: {} })).ok).toBe(true);
    expect(await client.call('me')).toMatchObject({ ok: false, error: { code: 'UNAUTHENTICATED' } });
  });

  it('refuses an unknown account or a wrong password, and locks after five failures', async () => {
    const client = new ApiClient(createDoubleTransport());
    expect(await client.call('login', { body: { email: 'inconnu@example.org', password: DOUBLE_PASSWORD } })).toMatchObject({ ok: false, error: { code: 'UNAUTHENTICATED' } });
    for (let attempt = 0; attempt < DOUBLE_LOCK_AFTER_FAILURES; attempt += 1) {
      await client.call('login', { body: { email: EUR_ADMIN.email, password: 'mauvais mot de passe' } });
    }
    expect(await client.call('login', { body: { email: EUR_ADMIN.email, password: DOUBLE_PASSWORD } })).toMatchObject({ ok: false, error: { code: 'ACCOUNT_LOCKED', status: 423 } });
  });

  it('refuses a write without the anti-forgery value', async () => {
    const double = createDoubleTransport();
    const client = new ApiClient(double);
    await client.call('login', { body: { email: EUR_ADMIN.email, password: DOUBLE_PASSWORD } });
    await client.call('secondFactor', { body: { code: DOUBLE_CODES[0] } });
    client.setCsrf(null);
    const suspend = BACKOFFICE_EXAMPLES.suspendOperator;
    expect(await client.callRoute('suspendOperator', { params: suspend.params, body: suspend.body })).toMatchObject({ ok: false, error: { code: 'CSRF_REJECTED' } });
  });
});

describe('double of the API: scope (a user of an operator sees that operator only)', () => {
  it('gives the platform both operators, and an operator only its own', async () => {
    const platform = await signedIn(PLATFORM_ADMIN.email);
    const all = await platform.call('operators', { query: { cursor: null, limit: 50 } });
    expect(all.ok && all.value.items.map((sheet) => sheet.operatorId)).toEqual([XOF_DEMO_OPERATOR, EUR_DEMO_OPERATOR]);
    const live = await platform.call('live', { query: { operatorId: null } });
    expect(live.ok && live.value.operators.map((entry) => entry.currency)).toEqual(['XOF', 'EUR']);
    expect(live.ok && live.value.connectedPlayersTotal).toBeGreaterThan(0);

    const eur = await signedIn(EUR_ADMIN.email);
    const own = await eur.call('operators', { query: { cursor: null, limit: 50 } });
    expect(own.ok && own.value.items.map((sheet) => sheet.operatorId)).toEqual([EUR_DEMO_OPERATOR]);
    const ownLive = await eur.call('live', { query: { operatorId: null } });
    expect(ownLive.ok && ownLive.value.operators.map((entry) => entry.operatorId)).toEqual([EUR_DEMO_OPERATOR]);
    expect(ownLive.ok && ownLive.value.connectedPlayersTotal).toBeNull();
    expect(await eur.call('live', { query: { operatorId: XOF_DEMO_OPERATOR } })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN', status: 403 } });
  });

  it('answers every route of the contract, for every account, with a valid answer or a refusal — never an unreadable one', async () => {
    for (const user of DOUBLE_PERSONAS.filter((persona) => persona.secondFactorEnrolled)) {
      for (const scenario of ['NORMAL', 'EMPTY'] as const) {
        const client = await signedIn(user.email, scenario);
        for (const name of [...ROUTE_NAMES.filter((route) => !SESSION_ROUTES.has(route)), 'issueInvitation' as const]) {
          const example = ({ ...BACKOFFICE_EXAMPLES, ...BACKOFFICE_ADDITION_EXAMPLES } as Record<string, { params?: unknown; query?: unknown; body?: unknown }>)[name] ?? {};
          const result = await client.callRoute(name, { params: example.params, query: example.query, body: example.body });
          if (!result.ok) expect(result.error, `${user.email} ${scenario} ${name}`).toMatchObject({ kind: 'API', code: 'FORBIDDEN' });
        }
      }
    }
  });

  it('refuses outside the rights even inside the scope: customer service has no reports', async () => {
    const support = await signedIn(persona(BACKOFFICE_EXAMPLES.createUser.body.email).email);
    const example = BACKOFFICE_EXAMPLES.reportDays;
    expect(await support.callRoute('reportDays', { query: example.query })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    const reader = await signedIn(XOF_READER.email);
    expect(await reader.callRoute('createExport', { body: { ...BACKOFFICE_EXAMPLES.createExport.body, operatorIds: [XOF_DEMO_OPERATOR] } })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });
});

describe('double of the API: scenarios', () => {
  it('EMPTY: no round, no activity, empty pages', async () => {
    const client = await signedIn(PLATFORM_ADMIN.email, 'EMPTY');
    const live = await client.call('live', { query: { operatorId: null } });
    expect(live.ok && live.value.round).toBeNull();
    expect(live.ok && live.value.operators.every((entry) => entry.betCount === 0 && entry.staked === 0)).toBe(true);
    const rounds = await client.callRoute('rounds', { query: BACKOFFICE_EXAMPLES.rounds.query });
    expect(rounds).toEqual({ ok: true, value: { items: [], nextCursor: null } });
  });

  it('FAILURE: the session works, every other route answers 503', async () => {
    const client = await signedIn(PLATFORM_ADMIN.email, 'FAILURE');
    expect(await client.call('live', { query: { operatorId: null } })).toMatchObject({ ok: false, error: { code: 'SERVICE_UNAVAILABLE', status: 503 } });
    expect((await client.call('me')).ok).toBe(true);
  });

  it('is chosen from the address of the page', () => {
    expect(scenarioFromSearch('')).toBe('NORMAL');
    expect(scenarioFromSearch('?doublure=vide')).toBe('EMPTY');
    expect(scenarioFromSearch('?doublure=panne&x=1')).toBe('FAILURE');
    expect(scenarioFromSearch('?doublure=autre')).toBe('NORMAL');
  });
});

describe('HTTP transport (for J6-Y2, not used yet)', () => {
  it('encodes a query: arrays repeated, nulls left out', () => {
    expect(encodeQuery({ operatorIds: ['demo-xof', 'demo-eur'], cursor: null, limit: 50, voidedOnly: false })).toBe('operatorIds=demo-xof&operatorIds=demo-eur&limit=50&voidedOnly=false');
    expect(encodeQuery(null)).toBe('');
    expect(() => encodeQuery({ nested: { a: 1 } })).toThrow(TypeError);
  });

  it('sends the cookie of the same origin only, the anti-forgery header on writes, JSON bodies', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const transport = createHttpTransport(async (url, init) => (calls.push({ url, init }), { status: 200, json: async () => ({}) }));
    await transport.send({ name: 'live', method: 'GET', path: '/bo/v1/live', params: null, query: { operatorId: 'demo-eur' }, body: null, csrf: null });
    await transport.send({ name: 'suspendOperator', method: 'POST', path: '/bo/v1/operators/demo-eur/suspend', params: null, query: null, body: { a: 1 }, csrf: 'A'.repeat(43) });
    expect(calls[0]?.url).toBe('/bo/v1/live?operatorId=demo-eur');
    expect(calls[0]?.init).toMatchObject({ method: 'GET', credentials: 'same-origin', redirect: 'error' });
    expect(calls[0]?.init.body).toBeUndefined();
    expect(calls[1]?.init.headers).toMatchObject({ [CSRF_HEADER]: 'A'.repeat(43), 'Content-Type': 'application/json' });
    expect(calls[1]?.init.body).toBe('{"a":1}');
  });

  it('gives a null body when the answer is not JSON', async () => {
    const transport = createHttpTransport(async () => ({ status: 502, json: () => Promise.reject(new SyntaxError('html')) }));
    expect(await transport.send({ name: 'me', method: 'GET', path: '/bo/v1/me', params: null, query: null, body: null, csrf: null })).toEqual({ status: 502, body: null });
  });
});
