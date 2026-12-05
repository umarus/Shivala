import { LAUNCH_TICKET_PATTERN, LAUNCH_TICKET_TTL_MS, launchResponseSchema, launchUrlKeepsTicketInFragment } from '@shivala/protocol/multi-operator';
import { INTERNAL_AUTH_MAX_SKEW_MS, WS_CLOSE_CODES, validate } from '@shivala/protocol';
import { JON_DO_DEMO_ACCOUNT } from '@shivala/protocol/simulated';
import { afterEach, describe, expect, it } from 'vitest';

import { WS_CLOSE_TRY_AGAIN_LATER } from './gateway.js';
import { buildLaunchUrl, gameUrlDefect, generateLaunchTicket, sha256HexOf } from './launcher.js';
import { createSessionVerifier } from './session-verifier.js';
import type { TestGateway } from './testing/doubles.js';
import {
  EUR_OPERATOR,
  FakeBetsV2,
  FakeWallet,
  JON,
  TEST_GAME_URL,
  TEST_LAUNCH_KEYS,
  TableVerifier,
  TestClientV8,
  XOF_OPERATOR,
  callLaunch,
  freshToken,
  launchBody,
  startTestGateway,
  testOperators,
  ticketOf,
  tokenSession,
} from './testing/doubles.js';
import type { LaunchCall } from './testing/doubles.js';

// J6-Y1 — the launcher of the operators (D-111): `POST /operator/v1/launch`, signed by the
// operator's server, answers a launch URL with a single-use ticket of 60 s; the ticket opens ONE
// version 8 session of THAT operator. Every refusal: 401 without detail (call), or REFUSED with
// a code (launch), or UNAUTHENTICATED and 4002 (ticket) — never which check failed.

const [XOF_KEY, EUR_KEY] = TEST_LAUNCH_KEYS as [(typeof TEST_LAUNCH_KEYS)[0], (typeof TEST_LAUNCH_KEYS)[0]];
const open: TestGateway[] = [];
const clients: TestClientV8[] = [];

afterEach(async () => {
  for (const each of clients.splice(0)) each.terminate();
  for (const each of open.splice(0)) await each.close();
});

interface Setup {
  readonly g: TestGateway;
  readonly eurVerifier: TableVerifier;
  now: number;
}

async function setUp(options: { readonly clock?: boolean } = {}): Promise<Setup> {
  const eurVerifier = new TableVerifier();
  const wallet = new FakeWallet();
  const setup = { now: Date.now() } as Setup;
  const nowMs = options.clock === true ? (): number => setup.now : undefined;
  const g = await startTestGateway({
    wallet,
    betsApi: new FakeBetsV2(),
    operators: testOperators(wallet, [], { eur: { wallet: new FakeWallet(), verifier: eurVerifier }, ...(nowMs === undefined ? {} : { nowMs }) }),
    ...(nowMs === undefined ? {} : { nowMs }),
  });
  open.push(g);
  return Object.assign(setup, { g, eurVerifier });
}

const launched = (call: LaunchCall): { launchUrl: string; currency: string; ticketExpiresAtMs: number } => {
  expect(call.status).toBe(200);
  const parsed = validate(launchResponseSchema, call.body);
  expect(parsed.ok && parsed.value.outcome).toBe('LAUNCHED');
  return call.body as { launchUrl: string; currency: string; ticketExpiresAtMs: number };
};

/** Presents a credential in version 8 and returns the client, its close code (or null) and what it received. */
async function present(g: TestGateway, operatorId: string, ticket: string): Promise<TestClientV8> {
  const client = new TestClientV8(g.url);
  clients.push(client);
  await client.opened();
  client.openWithTicket(operatorId, ticket);
  return client;
}

describe('POST /operator/v1/launch — a signed call of the operator gives a launch URL with a ticket', () => {
  it('LAUNCHED: the URL of the game with the operator in the query and the ticket in the FRAGMENT; the ticket opens a version 8 session of that operator', async () => {
    const s = await setUp();
    const call = await callLaunch(s.g.httpUrl, XOF_KEY, launchBody(XOF_OPERATOR, freshToken()));
    const answer = launched(call);
    const url = new URL(answer.launchUrl);
    expect(`${url.origin}${url.pathname}`).toBe(TEST_GAME_URL);
    expect(url.searchParams.get('operator')).toBe(XOF_OPERATOR);
    expect([...url.searchParams.keys()]).toEqual(['operator']);
    const ticket = ticketOf(answer.launchUrl);
    expect(ticket).toMatch(LAUNCH_TICKET_PATTERN);
    expect(answer.currency).toBe('XOF');
    expect(answer.ticketExpiresAtMs - Date.now()).toBeGreaterThan(LAUNCH_TICKET_TTL_MS - 5_000);
    expect(answer.ticketExpiresAtMs - Date.now()).toBeLessThanOrEqual(LAUNCH_TICKET_TTL_MS);
    // The token went to the wallet of THIS operator, once.
    expect(s.g.wallet.validated).toHaveLength(1);

    const client = await present(s.g, XOF_OPERATOR, ticket);
    const sync = await client.next('state.sync');
    expect(sync).toMatchObject({ protocolVersion: 8, currency: 'XOF', currencyExponent: 0, balance: 5_000_000 });
    // D-124: the player learns his own pseudo, the one of his session, never his identifier.
    expect(sync).toMatchObject({ displayName: JON_DO_DEMO_ACCOUNT.displayName });
    expect(JON_DO_DEMO_ACCOUNT.displayName).not.toBe(JON);
    expect(s.g.hub.holderOf({ operatorId: XOF_OPERATOR, playerId: JON })?.holder.connectionId).toBeDefined();
    // The session is opened without asking the wallet again: the launch did (D-111).
    expect(s.g.wallet.validated).toHaveLength(1);
    expect(s.g.log.of('session_opened')[0]).toMatchObject({ operatorId: XOF_OPERATOR, credential: 'TICKET', protocolVersion: 8 });
  });

  it('D-123: a launch request that names the page of the operator gets it back in the query of the launch URL', async () => {
    const s = await setUp();
    const answer = launched(await callLaunch(s.g.httpUrl, XOF_KEY, { ...launchBody(XOF_OPERATOR, freshToken()), embedOrigin: 'https://www.bet360.ci' }));
    const url = new URL(answer.launchUrl);
    expect([...url.searchParams.entries()]).toEqual([
      ['operator', XOF_OPERATOR],
      ['embedOrigin', 'https://www.bet360.ci'],
    ]);
    expect(launchUrlKeepsTicketInFragment(answer.launchUrl)).toBe(true);
    // A page origin that is not one (a path, plain http elsewhere than the loopback): the request is refused as malformed.
    expect((await callLaunch(s.g.httpUrl, XOF_KEY, { ...launchBody(XOF_OPERATOR, freshToken()), embedOrigin: 'http://www.bet360.ci' })).status).toBe(400);
  });

  it('a player of demo-eur, launched by demo-eur, plays in EUR with the limits of demo-eur', async () => {
    const s = await setUp();
    s.eurVerifier.sessions.set('op-token-eur-0000000001', tokenSession('12345', 'EUR'));
    const answer = launched(await callLaunch(s.g.httpUrl, EUR_KEY, launchBody(EUR_OPERATOR, 'op-token-eur-0000000001')));
    expect(answer.currency).toBe('EUR');
    const client = await present(s.g, EUR_OPERATOR, ticketOf(answer.launchUrl));
    expect(await client.next('state.sync')).toMatchObject({ currency: 'EUR', currencyExponent: 2, operatorConfig: { currency: 'EUR', maxBet: 15_000 } });
  });

  it('the refusals of the operator\'s wallet, of its state and of the currency are told to the operator\'s server with a code, never with the detail of a check', async () => {
    const s = await setUp();
    const launch = (token: string, key = EUR_KEY, operatorId = EUR_OPERATOR): Promise<LaunchCall> => callLaunch(s.g.httpUrl, key, launchBody(operatorId, token));
    expect((await launch('unknown-token-000000001')).body).toEqual({ outcome: 'REFUSED', code: 'TOKEN_REFUSED' });
    s.eurVerifier.answer = () => ({ ok: false, reason: 'WALLET_PLAYER_BLOCKED', code: 'PLAYER_BLOCKED', sessionId: 's-1' });
    expect((await launch('blocked-token-000000001')).body).toEqual({ outcome: 'REFUSED', code: 'PLAYER_BLOCKED' });
    s.eurVerifier.answer = () => ({ ok: true, session: tokenSession('12345', 'XOF') });
    expect((await launch('xof-token-0000000000001')).body).toEqual({ outcome: 'REFUSED', code: 'CURRENCY_MISMATCH' });
    s.eurVerifier.answer = () => ({ ok: false, reason: 'WALLET_UNAVAILABLE', code: 'SERVICE_UNAVAILABLE', sessionId: null });
    expect(await launch('any-token-0000000000001')).toEqual({ status: 503, body: { error: 'SERVICE_UNAVAILABLE' } });
    s.eurVerifier.answer = null;
    s.eurVerifier.sessions.set('good-token-000000000001', tokenSession('12345', 'EUR'));
    // Suspended operator, excluded player: as the back-office said on the broadcast.
    s.g.hub.publishRoom({ audience: { kind: 'PLAYER', operatorId: EUR_OPERATOR, playerId: '12345' }, message: { type: 'game.state', scope: 'PLAYER', state: 'EXCLUDED', sinceMs: Date.now() } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await launch('good-token-000000000001')).body).toEqual({ outcome: 'REFUSED', code: 'PLAYER_EXCLUDED' });
    s.g.hub.publishRoom({ audience: { kind: 'OPERATOR', operatorId: EUR_OPERATOR }, message: { type: 'game.state', scope: 'OPERATOR', state: 'SUSPENDED', sinceMs: Date.now() } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await launch('good-token-000000000001')).body).toEqual({ outcome: 'REFUSED', code: 'GAME_SUSPENDED' });
    // Every answer is a response of the contract.
    expect(s.g.gateway.measures().launches.refused).toMatchObject({ TOKEN_REFUSED: 1, PLAYER_BLOCKED: 1, CURRENCY_MISMATCH: 1, PLAYER_EXCLUDED: 1, GAME_SUSPENDED: 1, SERVICE_UNAVAILABLE: 1 });
  });

  it('a call that is not signed by the key of the operator it names is refused 401 with an empty body: bad signature, unknown key, another operator, old timestamp, replayed nonce, missing header', async () => {
    const s = await setUp();
    const body = launchBody(XOF_OPERATOR, freshToken());
    const denied = async (call: Promise<LaunchCall>): Promise<void> => {
      expect(await call).toEqual({ status: 401, body: {} });
    };
    await denied(callLaunch(s.g.httpUrl, XOF_KEY, body, { signWith: EUR_KEY.secret }));
    await denied(callLaunch(s.g.httpUrl, { ...XOF_KEY, keyId: 'launch-unknown' }, body));
    await denied(callLaunch(s.g.httpUrl, EUR_KEY, body));
    await denied(callLaunch(s.g.httpUrl, XOF_KEY, body, { timestampMs: Date.now() - INTERNAL_AUTH_MAX_SKEW_MS - 1_000 }));
    expect(launched(await callLaunch(s.g.httpUrl, XOF_KEY, body, { nonce: 'nonce-used-once-0001' })).currency).toBe('XOF');
    await denied(callLaunch(s.g.httpUrl, XOF_KEY, body, { nonce: 'nonce-used-once-0001' }));
    await denied(callLaunch(s.g.httpUrl, XOF_KEY, body, { headers: { 'x-operator-signature': 'not-a-signature' } }));
    expect(s.g.log.of('launch_denied').map((line) => line['reason'])).toEqual(['SIGNATURE_INVALID', 'KEY_UNKNOWN', 'OPERATOR_OF_ANOTHER_KEY', 'TIMESTAMP_SKEW', 'NONCE_REPLAYED', 'HEADERS']);
    // Nothing was asked to a wallet for a call that was refused.
    expect(s.g.wallet.validated).toHaveLength(1);
    // A body of the wrong form, signed: 400; another method: 405; a body too long: 413.
    expect(await callLaunch(s.g.httpUrl, XOF_KEY, { ...body, playerId: 'p-1' })).toEqual({ status: 400, body: { error: 'INVALID_REQUEST' } });
    expect((await callLaunch(s.g.httpUrl, XOF_KEY, body, { method: 'GET' })).status).toBe(405);
    expect((await callLaunch(s.g.httpUrl, XOF_KEY, 'x'.repeat(20_000))).status).toBe(413);
  });
});

describe('opaque tokens of the operators, read by the REAL verifier of each (play:full: Jane Doe of demo-eur; D-111, D-129)', () => {
  const JANE_TOKEN = `shop1.demo-eur.${'J'.repeat(43)}`;
  const JON_TOKEN = `shop1.demo-xof.${'X'.repeat(43)}`;
  /** Each operator's wallet knows the tokens it issued and nothing else, as the simulated operators' ledgers. */
  const issuedBy = (wallet: FakeWallet, currency: 'XOF' | 'EUR', issued: Record<string, string>): FakeWallet => {
    const simulated = wallet.validateSession;
    wallet.validateSession = (request) => {
      const playerId = issued[request.token];
      if (playerId !== undefined) {
        wallet.validated.push(request.token);
        return Promise.resolve({ outcome: 'OK', playerId, currency, limits: {} });
      }
      return simulated(request);
    };
    return wallet;
  };

  async function realVerifiers(): Promise<{ readonly g: TestGateway; readonly eurWallet: FakeWallet }> {
    const xofWallet = issuedBy(new FakeWallet(), 'XOF', { [JON_TOKEN]: JON });
    const eurWallet = issuedBy(new FakeWallet(), 'EUR', { [JANE_TOKEN]: 'sim-jane-doe' });
    eurWallet.balance = 1_000_000;
    const g = await startTestGateway({
      wallet: xofWallet,
      betsApi: new FakeBetsV2(),
      operators: testOperators(xofWallet, [], { eur: { wallet: eurWallet, verifier: createSessionVerifier({ mode: 'simulated', wallet: eurWallet }) } }),
    });
    open.push(g);
    return { g, eurWallet };
  }

  it('a VALID opaque token of demo-eur, launched by demo-eur: LAUNCHED in EUR, and the ticket opens a version 8 session of demo-eur in euros', async () => {
    const { g, eurWallet } = await realVerifiers();
    const answer = launched(await callLaunch(g.httpUrl, EUR_KEY, launchBody(EUR_OPERATOR, JANE_TOKEN)));
    expect(answer.currency).toBe('EUR');
    expect(eurWallet.validated).toEqual([JANE_TOKEN]);
    expect(g.wallet.validated).toEqual([]);
    const client = await present(g, EUR_OPERATOR, ticketOf(answer.launchUrl));
    expect(await client.next('state.sync')).toMatchObject({ protocolVersion: 8, currency: 'EUR', currencyExponent: 2, balance: 1_000_000, displayName: 'Joueur' });
    expect(g.hub.holderOf({ operatorId: EUR_OPERATOR, playerId: 'sim-jane-doe' })?.holder.connectionId).toBeDefined();
    expect(g.log.text()).not.toContain(JANE_TOKEN);
    // demo-xof launches its own player with its own opaque token, in XOF.
    expect(launched(await callLaunch(g.httpUrl, XOF_KEY, launchBody(XOF_OPERATOR, JON_TOKEN))).currency).toBe('XOF');
  });

  it('an INVALID token, or the token of ANOTHER operator: TOKEN_REFUSED, without detail; an operator cannot launch for another', async () => {
    const { g, eurWallet } = await realVerifiers();
    expect((await callLaunch(g.httpUrl, EUR_KEY, launchBody(EUR_OPERATOR, `shop1.demo-eur.${'Z'.repeat(43)}`))).body).toEqual({ outcome: 'REFUSED', code: 'TOKEN_REFUSED' });
    // demo-eur presents a token demo-xof issued: asked to demo-eur's wallet, which does not know it.
    expect((await callLaunch(g.httpUrl, EUR_KEY, launchBody(EUR_OPERATOR, JON_TOKEN))).body).toEqual({ outcome: 'REFUSED', code: 'TOKEN_REFUSED' });
    expect(eurWallet.validated).toEqual([`shop1.demo-eur.${'Z'.repeat(43)}`, JON_TOKEN]);
    // demo-xof presents Jane's token for itself: its own wallet does not know it either.
    expect((await callLaunch(g.httpUrl, XOF_KEY, launchBody(XOF_OPERATOR, JANE_TOKEN))).body).toEqual({ outcome: 'REFUSED', code: 'TOKEN_REFUSED' });
    // demo-xof signs a launch that names demo-eur: 401, nobody's wallet is asked.
    expect(await callLaunch(g.httpUrl, XOF_KEY, launchBody(EUR_OPERATOR, JANE_TOKEN))).toEqual({ status: 401, body: {} });
    expect(eurWallet.validated).toHaveLength(2);
    expect(g.wallet.validated).toEqual([JANE_TOKEN]);
    expect(g.log.text()).not.toContain('J'.repeat(43));
  });
});

describe('the ticket: single use, 60 seconds, its operator only; never written anywhere', () => {
  it('REPLAYED: the second presentation is refused (UNAUTHENTICATED, 4002) and the first session stays', async () => {
    const s = await setUp();
    const ticket = ticketOf(launched(await callLaunch(s.g.httpUrl, XOF_KEY, launchBody(XOF_OPERATOR, freshToken()))).launchUrl);
    const first = await present(s.g, XOF_OPERATOR, ticket);
    await first.next('state.sync');
    const second = await present(s.g, XOF_OPERATOR, ticket);
    expect(await second.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(second.received).toEqual([{ type: 'error', code: 'UNAUTHENTICATED', requestId: null }]);
    expect(first.closeCode).toBeNull();
    expect(s.g.log.of('session_refused').map((line) => line['reason'])).toEqual(['TICKET_UNKNOWN']);
  });

  it('EXPIRED: presented 60 s after its issue, it is refused, as an unknown ticket', async () => {
    const s = await setUp({ clock: true });
    const ticket = ticketOf(launched(await callLaunch(s.g.httpUrl, XOF_KEY, launchBody(XOF_OPERATOR, freshToken({}, s.now)), { timestampMs: s.now })).launchUrl);
    s.now += LAUNCH_TICKET_TTL_MS;
    const late = await present(s.g, XOF_OPERATOR, ticket);
    expect(await late.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(late.received).toEqual([{ type: 'error', code: 'UNAUTHENTICATED', requestId: null }]);
    expect(s.g.log.of('session_refused').map((line) => line['reason'])).toEqual(['TICKET_EXPIRED']);
  });

  it('OF ANOTHER OPERATOR: a ticket of demo-xof presented for demo-eur is refused, and spent', async () => {
    const s = await setUp();
    const ticket = ticketOf(launched(await callLaunch(s.g.httpUrl, XOF_KEY, launchBody(XOF_OPERATOR, freshToken()))).launchUrl);
    const wrong = await present(s.g, EUR_OPERATOR, ticket);
    expect(await wrong.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(wrong.received).toEqual([{ type: 'error', code: 'UNAUTHENTICATED', requestId: null }]);
    const right = await present(s.g, XOF_OPERATOR, ticket);
    expect(await right.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(s.g.log.of('session_refused').map((line) => line['reason'])).toEqual(['TICKET_OTHER_OPERATOR', 'TICKET_UNKNOWN']);
  });

  it('FORGED or never issued: refused like the others', async () => {
    const s = await setUp();
    const forged = await present(s.g, XOF_OPERATOR, generateLaunchTicket());
    expect(await forged.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(forged.received).toEqual([{ type: 'error', code: 'UNAUTHENTICATED', requestId: null }]);
  });

  it('D-096 — a ticket issued before the current session of the account opened does not replace it', async () => {
    const s = await setUp();
    const older = ticketOf(launched(await callLaunch(s.g.httpUrl, XOF_KEY, launchBody(XOF_OPERATOR, freshToken()))).launchUrl);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const newer = ticketOf(launched(await callLaunch(s.g.httpUrl, XOF_KEY, launchBody(XOF_OPERATOR, freshToken()))).launchUrl);
    const current = await present(s.g, XOF_OPERATOR, newer);
    await current.next('state.sync');
    const stale = await present(s.g, XOF_OPERATOR, older);
    expect(await stale.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(current.closeCode).toBeNull();
    expect(s.g.log.of('session_refused').map((line) => line['reason'])).toEqual(['TOKEN_OLDER_THAN_SESSION']);
  });

  it('NOTHING IN REDIS, THE JOURNAL OR A URL: neither the ticket nor the operator\'s token; Redis holds the SHA-256 of the ticket and the verified session, until its use', async () => {
    const s = await setUp();
    const token = freshToken();
    const answer = launched(await callLaunch(s.g.httpUrl, XOF_KEY, launchBody(XOF_OPERATOR, token)));
    const ticket = ticketOf(answer.launchUrl);
    expect([...s.g.hub.tickets.keys()]).toEqual([sha256HexOf(ticket)]);
    expect(s.g.hub.dump()).not.toContain(ticket);
    expect(s.g.hub.dump()).not.toContain(token);
    expect(JSON.parse(s.g.hub.tickets.get(sha256HexOf(ticket))?.json ?? '{}')).toMatchObject({ operatorId: XOF_OPERATOR, session: { operatorId: XOF_OPERATOR, playerId: JON, currency: 'XOF' } });
    // The token is in no URL; the ticket only in the fragment of the launch URL.
    expect(answer.launchUrl).not.toContain(token);
    expect(new URL(answer.launchUrl).search).not.toContain(ticket);
    const client = await present(s.g, XOF_OPERATOR, ticket);
    await client.next('state.sync');
    expect(s.g.hub.tickets.size).toBe(0);
    expect(s.g.hub.dump()).not.toContain(ticket);
    expect(s.g.log.text()).not.toContain(ticket);
    expect(s.g.log.text()).not.toContain(token);
    expect(s.g.log.text()).not.toContain(sha256HexOf(ticket));
  });

  it('the store of tickets does not answer: the launch is 503 (the operator calls again), the presentation is SERVICE_UNAVAILABLE and 1013', async () => {
    const s = await setUp();
    const ticket = ticketOf(launched(await callLaunch(s.g.httpUrl, XOF_KEY, launchBody(XOF_OPERATOR, freshToken()))).launchUrl);
    s.g.hub.failTickets = true;
    expect(await callLaunch(s.g.httpUrl, XOF_KEY, launchBody(XOF_OPERATOR, freshToken()))).toEqual({ status: 503, body: { error: 'SERVICE_UNAVAILABLE' } });
    const client = await present(s.g, XOF_OPERATOR, ticket);
    expect(await client.closed()).toBe(WS_CLOSE_TRY_AGAIN_LATER);
    expect(client.received).toEqual([{ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: null }]);
  });
});

describe('launch URL and ticket form', () => {
  it('the game URL must be https without query, fragment or credentials; the launch URL keeps the ticket out of the query', () => {
    expect(gameUrlDefect('https://jeu.example/play')).toBeNull();
    for (const url of ['http://jeu.example/play', 'https://jeu.example/play?x=1', 'https://jeu.example/#a', 'https://u:p@jeu.example/', 'jeu.example']) expect(gameUrlDefect(url), url).not.toBeNull();
    const ticket = generateLaunchTicket();
    expect(ticket).toMatch(LAUNCH_TICKET_PATTERN);
    expect(generateLaunchTicket()).not.toBe(ticket);
    expect(buildLaunchUrl('https://jeu.example/play', 'demo-eur', ticket)).toBe(`https://jeu.example/play?operator=demo-eur#ticket=${ticket}`);
  });

  it('D-123: http on the loopback only where development allows it; the origin of the operator\'s page in the query, the ticket still in the fragment', () => {
    expect(gameUrlDefect('http://127.0.0.1:5273/')).not.toBeNull();
    for (const url of ['http://127.0.0.1:5273/', 'http://localhost:5273/', 'http://[::1]:5273/']) expect(gameUrlDefect(url, true), url).toBeNull();
    for (const url of ['http://jeu.example/', 'http://127.0.0.2/', 'http://localhost.example/']) expect(gameUrlDefect(url, true), url).not.toBeNull();
    const ticket = generateLaunchTicket();
    const url = buildLaunchUrl('http://127.0.0.1:5273/', 'demo-xof', ticket, 'https://www.bet360.ci');
    expect(url).toBe(`http://127.0.0.1:5273/?operator=demo-xof&embedOrigin=https%3A%2F%2Fwww.bet360.ci#ticket=${ticket}`);
    expect(launchUrlKeepsTicketInFragment(url)).toBe(true);
  });
});
