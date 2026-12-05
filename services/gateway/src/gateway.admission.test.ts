import { PROTOCOL_VERSION, WS_CLOSE_CODES } from '@shivala/protocol';
import { SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE, SIMULATED_SESSION_TOKEN_EXAMPLE } from '@shivala/protocol/simulated';
import { afterEach, describe, expect, it } from 'vitest';

import { WS_CLOSE_TRY_AGAIN_LATER } from './gateway.js';
import type { TestGateway } from './testing/doubles.js';
import { JON, TestClient, XOF_OPERATOR, claimsFor, connectPlayer, eventually, freshToken, pause, signToken, startTestGateway, unavailable } from './testing/doubles.js';
import { MemoryHub } from './testing/memory.js';

// J3-Y1 — connections and admission, seen from a WebSocket client: the token travels in the
// first frame (`session.open`, protocol 7), every refusal reads the same for the player, the
// reason is in the journal, and the token is nowhere.

const UNAUTHENTICATED = { type: 'error', code: 'UNAUTHENTICATED', requestId: null };
/** The holder of Jon Do: a player is (operator, identifier) since J6-Y1. */
const JON_KEY = `${XOF_OPERATOR}/${JON}`;
const open: TestGateway[] = [];
const clients: TestClient[] = [];
const start = async (...args: Parameters<typeof startTestGateway>): Promise<TestGateway> => {
  const started = await startTestGateway(...args);
  open.push(started);
  return started;
};
const client = async (url: string, options?: ConstructorParameters<typeof TestClient>[1]): Promise<TestClient> => {
  const created = new TestClient(url, options);
  clients.push(created);
  await created.opened();
  return created;
};

afterEach(async () => {
  for (const each of clients.splice(0)) each.terminate();
  for (const each of open.splice(0)) await each.close();
});

describe('opening a session (protocol 7): session.open, then state.sync and history.rounds', () => {
  it('a fresh token of Jon Do opens the session: state.sync first, with the balance read ONCE at the wallet (5 000 000), then history.rounds', async () => {
    const g = await start();
    const c = await client(g.url);
    // Nothing is sent to a connection that has not opened its session.
    await pause(40);
    expect(c.received).toEqual([]);
    c.open(freshToken());
    const sync = await c.next('state.sync');
    expect(sync).toMatchObject({ protocolVersion: PROTOCOL_VERSION, round: null, bets: [], previousRoundBets: [], balance: 5_000_000 });
    expect(await c.next('history.rounds')).toEqual({ type: 'history.rounds', openRoundId: null, rounds: [] });
    expect(c.types()).toEqual(['state.sync', 'history.rounds']);
    expect(g.wallet.balanceReads).toEqual([JON]);
    expect(g.log.of('session_opened')).toEqual([expect.objectContaining({ sessionId: 'sim-session-test', playerId: JON })]);
    expect(g.gateway.measures()).toMatchObject({ connections: 1, sessionsOpen: 1, connectionsAccepted: 1 });
  });

  it('the reference token of the contract is accepted during its life', async () => {
    const now = SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE.issuedAtMs + 60_000;
    const g = await start({ nowMs: () => now });
    const c = await client(g.url);
    c.open(SIMULATED_SESSION_TOKEN_EXAMPLE);
    expect(await c.next('state.sync')).toMatchObject({ serverTime: now, balance: 5_000_000 });
    expect(g.log.of('session_opened')[0]).toMatchObject({ sessionId: 'sim-session-0001', playerId: 'sim-jon-do' });
  });

  it('the wallet cannot give the balance: the session opens all the same, with the balance the bets service knows', async () => {
    const g = await start();
    g.wallet.balanceAnswer = () => ({ outcome: 'UNKNOWN', reason: 'TIMEOUT' });
    g.bets.onState = (playerId) => ({ ok: true, value: { playerId, bets: [], balance: 4_321 } });
    const c = await client(g.url);
    c.open(freshToken());
    expect((await c.next('state.sync')).balance).toBe(4_321);
  });

  it('an expired token does not close an OPEN connection: it is checked once, at the opening (D-096)', async () => {
    let now = Date.now();
    const g = await start({ nowMs: () => now });
    const c = await client(g.url);
    c.open(freshToken({ expiresAtMs: now + 1_000 }, now));
    await c.next('state.sync');
    now += 3_600_000;
    await pause(250); // several re-reads of the holder
    c.send({ type: 'state.request' });
    expect(await c.next('state.sync')).toMatchObject({ serverTime: now });
    expect(c.closeCode).toBeNull();
  });
});

describe('every refusal: error / UNAUTHENTICATED, close 4002, the reason in the journal, never which check failed', () => {
  const now = Date.now();
  const valid = signToken(claimsFor({}, now));
  const [prefix, payload, signature] = valid.split('.') as [string, string, string];
  const flip = (text: string): string => `${text.slice(0, -1)}${text.endsWith('0') ? '1' : '0'}`;
  const tampered = signToken(claimsFor({ playerId: 'sim-someone-else' }, now)).split('.')[1] ?? '';

  it.each([
    ['malformed', 'not-a-token', 'TOKEN_MALFORMED'],
    ['unknown key', signToken(claimsFor({ keyId: 'dev-sim-unknown-9' }, now)), 'TOKEN_KEY_UNKNOWN'],
    ['signature with one character changed', flip(valid), 'TOKEN_SIGNATURE_INVALID'],
    ['content changed without signing again', `${prefix}.${tampered}.${signature}`, 'TOKEN_SIGNATURE_INVALID'],
    ['expired by one millisecond', signToken(claimsFor({ issuedAtMs: now - 10_000, expiresAtMs: now }, now)), 'TOKEN_EXPIRED'],
    ['issued more than 5 s in the future', signToken(claimsFor({ issuedAtMs: now + 5_001, expiresAtMs: now + 60_000 }, now)), 'TOKEN_NOT_YET_VALID'],
    ['a life of more than one hour', signToken(claimsFor({ expiresAtMs: now + 3_600_001 }, now)), 'TOKEN_LIFE_TOO_LONG'],
  ])('%s', async (_name, token, reason) => {
    const g = await start({ nowMs: () => now });
    const c = await client(g.url);
    c.open(token);
    expect(await c.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(c.received).toEqual([UNAUTHENTICATED]);
    expect(g.log.of('session_refused')).toEqual([expect.objectContaining({ reason })]);
    expect(g.gateway.measures().sessionsRefused).toEqual({ [reason]: 1 });
    // The token is in no line of the journal, in nothing the gateway wrote, and no service was called for it.
    expect(g.log.text()).not.toContain(token);
    expect(g.log.text()).not.toContain(payload);
    expect(g.hub.dump()).not.toContain(payload);
    expect(g.wallet.validated).toEqual([]);
    expect(g.bets.calls).toEqual([]);
  });

  it('no token: nothing sent within the delay', async () => {
    const g = await start({ settings: { sessionOpenTimeoutMs: 80 } });
    const c = await client(g.url);
    expect(await c.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(c.received).toEqual([UNAUTHENTICATED]);
    expect(g.log.of('session_refused')).toEqual([expect.objectContaining({ reason: 'TOKEN_MISSING' })]);
  });

  it.each([
    ['a request before session.open', { type: 'state.request' }, 'TOKEN_MISSING'],
    ['a bet before session.open', { type: 'bet.place', roundId: 'r-1', slot: 1, amount: 100, autoCashout: null, requestId: 'req-1' }, 'TOKEN_MISSING'],
    ['a session.open without token', { type: 'session.open', protocolVersion: PROTOCOL_VERSION }, 'TOKEN_MALFORMED'],
    ['a session.open with an empty token', { type: 'session.open', protocolVersion: PROTOCOL_VERSION, token: '' }, 'TOKEN_MALFORMED'],
    ['a session.open that names a player', { type: 'session.open', protocolVersion: PROTOCOL_VERSION, token: 'x', playerId: JON }, 'TOKEN_MALFORMED'],
    ['a frame that is not JSON', 'hello', 'TOKEN_MISSING'],
  ])('first frame is %s', async (_name, frame, reason) => {
    const g = await start();
    const c = await client(g.url);
    c.send(frame);
    expect(await c.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(c.received).toEqual([UNAUTHENTICATED]);
    expect(g.log.of('session_refused')).toEqual([expect.objectContaining({ reason })]);
    expect(g.bets.calls).toEqual([]);
  });

  it('the wallet answers for another player than the token (EC-50 d)', async () => {
    const g = await start();
    g.wallet.sessionAnswer = () => ({ outcome: 'OK', playerId: 'sim-someone-else', currency: 'XOF', limits: {} });
    const c = await client(g.url);
    c.open(freshToken());
    expect(await c.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(c.received).toEqual([UNAUTHENTICATED]);
    expect(g.log.of('session_refused')).toEqual([expect.objectContaining({ reason: 'SESSION_ANSWER_MISMATCH', sessionId: 'sim-session-test' })]);
    expect(g.hub.holders.size).toBe(0);
  });

  it('the refusals of the wallet keep the translation of D-050: blocked account, wallet down', async () => {
    const g = await start();
    g.wallet.sessionAnswer = () => ({ outcome: 'REFUSED', code: 'PLAYER_BLOCKED' });
    const blocked = await client(g.url);
    blocked.open(freshToken());
    expect(await blocked.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(blocked.received).toEqual([{ type: 'error', code: 'PLAYER_BLOCKED', requestId: null }]);

    g.wallet.sessionAnswer = () => ({ outcome: 'UNKNOWN', reason: 'NETWORK_ERROR' });
    const down = await client(g.url);
    down.open(freshToken());
    expect(await down.closed()).toBe(WS_CLOSE_TRY_AGAIN_LATER);
    expect(down.received).toEqual([{ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: null }]);
    expect(g.log.of('session_refused').map((line) => line['reason'])).toEqual(['WALLET_PLAYER_BLOCKED', 'WALLET_UNAVAILABLE']);
  });

  it('the bets service is down while the session opens: SERVICE_UNAVAILABLE, close 1013, and the holder is released', async () => {
    const g = await start();
    g.bets.onState = () => unavailable;
    const c = await client(g.url);
    c.open(freshToken());
    expect(await c.closed()).toBe(WS_CLOSE_TRY_AGAIN_LATER);
    expect(c.received).toEqual([{ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: null }]);
    await eventually('the holder is released', () => g.hub.holders.size === 0);
  });

  it('another protocol version than the gateway speaks: close 4005 without a message, and the token is not even read', async () => {
    const g = await start();
    // J6-Y1: the gateway speaks 7 and 8; the versions around them are refused, and so is a
    // frame of version 7 that announces 8 (a client built against another version).
    for (const version of [PROTOCOL_VERSION - 1, PROTOCOL_VERSION + 1]) {
      const c = await client(g.url);
      c.open(freshToken(), version);
      expect(await c.closed()).toBe(WS_CLOSE_CODES.protocolMismatch);
      expect(c.received).toEqual([]);
    }
    const v8Frame = await client(g.url);
    v8Frame.send({ type: 'session.open', protocolVersion: 7, operatorId: 'demo-xof', credential: { kind: 'TOKEN', token: freshToken() } });
    expect(await v8Frame.closed()).toBe(WS_CLOSE_CODES.protocolMismatch);
    const future = await client(g.url);
    future.open(freshToken(), PROTOCOL_VERSION + 2);
    expect(await future.closed()).toBe(WS_CLOSE_CODES.protocolMismatch);
    expect(g.wallet.validated).toEqual([]);
    expect(g.log.of('protocol_mismatch')).toHaveLength(4);
  });

  it('a second frame while the session is being opened closes the connection; a second session.open on an open session is INVALID_MESSAGE and the connection is kept', async () => {
    const g = await start();
    const hasty = await client(g.url);
    hasty.open(freshToken());
    hasty.send({ type: 'state.request' });
    expect(await hasty.closed()).toBe(WS_CLOSE_CODES.unauthenticated);

    const c = await connectPlayer(g.url, 'sim-patient');
    clients.push(c);
    c.open(freshToken({ playerId: 'sim-patient' }));
    expect(await c.next('error')).toEqual({ type: 'error', code: 'INVALID_MESSAGE', requestId: null });
    c.send({ type: 'state.request' });
    await c.next('state.sync');
    expect(c.closeCode).toBeNull();
  });
});

describe('the token is never in the URL, in a journal, nor in Redis', () => {
  it('a URL with a query is refused at the handshake (400), a wrong path too (404), and no URL is ever logged', async () => {
    const g = await start();
    const token = freshToken();
    await expect(new TestClient(`${g.url}?token=${token}`).opened()).rejects.toThrow('400');
    await expect(new TestClient(`ws://127.0.0.1:${String(g.port)}/other`).opened()).rejects.toThrow('404');
    expect(g.log.text()).not.toContain(token);
    expect(g.log.text()).not.toContain('token=');
    expect(g.gateway.measures().handshakesRefused).toBe(2);
  });

  it('after a session was opened, used and evicted: the token is in no line of the journal (debug included) and in nothing the gateway wrote', async () => {
    const g = await start();
    const token = freshToken();
    const [, payload, signature] = token.split('.') as [string, string, string];
    const c = await client(g.url);
    c.open(token);
    await c.next('state.sync');
    c.send({ type: 'bet.place', roundId: 'r-unknown', slot: 1, amount: 100, autoCashout: null, requestId: 'req-1' });
    await c.next('bet.rejected');
    c.send({ type: 'bet.cashout', betId: 'bet-1', requestId: 'req-2' });
    c.open(token); // presented a second time on the open session
    await c.next('error');
    c.send(`{"type":"session.open","protocolVersion":${String(PROTOCOL_VERSION)},"token":"${token}","extra":true}`); // malformed, with the token in it
    await c.next('error');
    for (const text of [g.log.text(), g.hub.dump(), JSON.stringify(g.bets.calls)]) {
      expect(text).not.toContain(token);
      expect(text).not.toContain(payload);
      expect(text).not.toContain(signature);
      expect(text).not.toContain('shsim1');
    }
    // The wallet is the one service that received it.
    expect(g.wallet.validated).toEqual([token]);
    expect(g.log.lines.length).toBeGreaterThan(3);
  });
});

describe('one account, one session (D-024, D-092, D-095, D-096)', () => {
  it('a second connection of the account replaces the first, which receives session.replaced and the close 4001', async () => {
    const g = await start();
    const now = Date.now();
    const first = await client(g.url);
    first.open(freshToken({}, now - 2_000));
    await first.next('state.sync');
    const second = await client(g.url);
    second.open(freshToken({}, Date.now() + 1));
    await second.next('state.sync');
    expect(await first.closed()).toBe(WS_CLOSE_CODES.sessionReplaced);
    expect(first.received.at(-1)).toEqual({ type: 'session.replaced', code: 'SESSION_REPLACED' });
    await pause(250);
    expect(second.closeCode).toBeNull();
    expect(g.gateway.measures()).toMatchObject({ evictions: 1, counterRegressions: 0, sessionsOpen: 1 });
    // The holder is the second connection; closing the first did not delete it (rule 4).
    expect(g.hub.holders.get(JON_KEY)?.holder.generation).toBe(2);
  });

  it('TWO GATEWAYS — the second connection, on the other gateway, evicts the first; another player is not touched', async () => {
    const hub = new MemoryHub();
    const a = await start({ hub, gatewayId: 'gw-a' });
    const b = await start({ hub, gatewayId: 'gw-b' });
    const onA = await client(a.url);
    onA.open(freshToken({}, Date.now() - 1_000));
    await onA.next('state.sync');
    const other = await connectPlayer(a.url, 'sim-other');
    clients.push(other);
    const onB = await client(b.url);
    onB.open(freshToken({}, Date.now() + 1));
    await onB.next('state.sync');
    expect(await onA.closed()).toBe(WS_CLOSE_CODES.sessionReplaced);
    await pause(250);
    expect([onB.closeCode, other.closeCode]).toEqual([null, null]);
    expect(hub.holders.get(JON_KEY)?.holder.gatewayId).toBe('gw-b');
  });

  it('TWO GATEWAYS, SIGNAL LOST (channel cut) — the first connection is evicted by the re-read of the holder, in less than 6 s', async () => {
    const hub = new MemoryHub();
    // The real pace: a re-read every 5 s.
    const a = await start({ hub, gatewayId: 'gw-a', settings: { holderRecheckMs: 5_000 } });
    const b = await start({ hub, gatewayId: 'gw-b', settings: { holderRecheckMs: 5_000 } });
    const onA = await client(a.url);
    onA.open(freshToken({}, Date.now() - 1_000));
    await onA.next('state.sync');
    hub.dropSignals = true;
    const onB = await client(b.url);
    const startedAt = Date.now();
    onB.open(freshToken({}, Date.now() + 1));
    await onB.next('state.sync');
    await pause(300);
    expect(onA.closeCode).toBeNull(); // no signal: two sessions coexist, for 5 s at most
    expect(await onA.closed()).toBe(WS_CLOSE_CODES.sessionReplaced);
    expect(Date.now() - startedAt).toBeLessThan(6_000);
    expect(onA.received.at(-1)).toEqual({ type: 'session.replaced', code: 'SESSION_REPLACED' });
    expect(a.log.of('session_evicted')).toEqual([expect.objectContaining({ cause: 'EVICT' })]);
    expect(onB.closeCode).toBeNull();
  }, 15_000);

  it('EC-36, second half — the evicted client comes back with ITS TOKEN: refused, and its replacement stays; with a FRESH token: accepted, and the replacement is evicted', async () => {
    const g = await start();
    const oldToken = freshToken({ sessionId: 'sim-session-phone' }, Date.now() - 5_000);
    const phone = await client(g.url);
    phone.open(oldToken);
    await phone.next('state.sync');
    const laptop = await client(g.url);
    laptop.open(freshToken({ sessionId: 'sim-session-laptop' }, Date.now() + 1));
    await laptop.next('state.sync');
    expect(await phone.closed()).toBe(WS_CLOSE_CODES.sessionReplaced);

    // The phone presents the token it already used.
    const phoneAgain = await client(g.url);
    phoneAgain.open(oldToken);
    expect(await phoneAgain.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(phoneAgain.received).toEqual([UNAUTHENTICATED]);
    expect(g.log.of('session_refused')).toEqual([expect.objectContaining({ reason: 'TOKEN_OLDER_THAN_SESSION', sessionId: 'sim-session-phone' })]);
    await pause(250);
    expect(laptop.closeCode).toBeNull();
    // Nothing was written for the refused connection: the holder and the counter are those of the laptop.
    expect(g.hub.holders.get(JON_KEY)?.holder.generation).toBe(2);
    expect(g.hub.generation).toBe(2);

    // A fresh token: an act of the player on the Bet360 page.
    const phoneFresh = await client(g.url);
    phoneFresh.open(freshToken({ sessionId: 'sim-session-phone' }, Date.now() + 2));
    await phoneFresh.next('state.sync');
    expect(await laptop.closed()).toBe(WS_CLOSE_CODES.sessionReplaced);
    await pause(150);
    expect(phoneFresh.closeCode).toBeNull();
  });

  it('COUNTER LOST (D-095) — the generation key is deleted while a connection lives: a second connection of the account, then ONE session, well under 6 s, by the ordinary path', async () => {
    const g = await start();
    g.hub.generation = 5_000;
    const first = await client(g.url);
    first.open(freshToken({}, Date.now() - 1_000));
    await first.next('state.sync');
    expect(g.hub.holders.get(JON_KEY)?.holder.generation).toBe(5_001);
    g.hub.generation = 0; // Redis lost the counter
    const second = await client(g.url);
    const startedAt = Date.now();
    second.open(freshToken({}, Date.now() + 1));
    await second.next('state.sync');
    expect(await first.closed()).toBe(WS_CLOSE_CODES.sessionReplaced);
    expect(Date.now() - startedAt).toBeLessThan(6_000);
    // The counter healed itself: the new generation is above the holder's, and the counter with it.
    expect(g.hub.holders.get(JON_KEY)?.holder.generation).toBe(5_002);
    expect(g.hub.generation).toBe(5_002);
    expect(g.gateway.measures()).toMatchObject({ sessionsOpen: 1, counterRegressions: 0 });
    await pause(250);
    expect(second.closeCode).toBeNull();
  });

  it('COUNTER AND HOLDER LOST — a holder of a LOWER generation that is not this connection evicts it all the same, and the event is logged and counted (EVICT_COUNTER_REGRESSED)', async () => {
    const hub = new MemoryHub();
    const a = await start({ hub, gatewayId: 'gw-a' });
    const b = await start({ hub, gatewayId: 'gw-b' });
    hub.generation = 5_000;
    const onA = await client(a.url);
    onA.open(freshToken({}, Date.now() - 1_000));
    await onA.next('state.sync');
    // Redis loses everything, and the signal of the next connection is lost too.
    hub.holders.clear();
    hub.generation = 0;
    hub.dropSignals = true;
    const onB = await client(b.url);
    onB.open(freshToken({}, Date.now() + 1));
    await onB.next('state.sync');
    expect(hub.holders.get(JON_KEY)?.holder.generation).toBe(1);
    // Exactly one of the two stays, whatever the pair of generations: here the one Redis names.
    expect(await onA.closed()).toBe(WS_CLOSE_CODES.sessionReplaced);
    expect(a.log.of('session_counter_regressed')).toEqual([expect.objectContaining({ generation: 5_001 })]);
    expect(a.gateway.measures().counterRegressions).toBe(1);
    await pause(250);
    expect(onB.closeCode).toBeNull();
  });

  it('a holder that expired is written again with the SAME generation by the gateway that holds the connection', async () => {
    const g = await start();
    const c = await client(g.url);
    c.open(freshToken());
    await c.next('state.sync');
    const before = g.hub.holders.get(JON_KEY);
    g.hub.holders.delete(JON_KEY);
    await eventually('the holder is written again', () => g.hub.holders.has(JON_KEY));
    expect(g.hub.holders.get(JON_KEY)).toEqual(before);
    expect(c.closeCode).toBeNull();
  });

  it('closing a connection deletes its holder; the connection count follows openings and closings', async () => {
    const g = await start();
    expect(g.gateway.measures().connections).toBe(0);
    const c = await connectPlayer(g.url);
    clients.push(c);
    const idle = await client(g.url);
    expect(g.gateway.measures()).toMatchObject({ connections: 2, sessionsOpen: 1 });
    c.close();
    idle.close();
    await eventually('both connections are gone', () => g.gateway.measures().connections === 0);
    await eventually('the holder is deleted', () => g.hub.holders.size === 0);
  });
});

describe('origin of the page (handshake)', () => {
  it('an origin of the list is accepted, any other is refused with 403 before the WebSocket opens; without Origin only when allowed', async () => {
    const g = await start({ settings: { allowedOrigins: ['http://localhost:*', 'https://jeu.example'], allowMissingOrigin: false } });
    for (const origin of ['http://localhost:5173', 'http://localhost:4000', 'https://jeu.example']) {
      await client(g.url, { origin });
    }
    for (const origin of ['https://evil.example', 'http://localhost.evil.example:5173', 'https://jeu.example:8443', 'http://jeu.example']) {
      await expect(new TestClient(g.url, { origin }).opened()).rejects.toThrow('403');
    }
    await expect(new TestClient(g.url).opened()).rejects.toThrow('403');
    expect(g.log.of('handshake_refused').map((line) => line['reason'])).toEqual(['ORIGIN_NOT_ALLOWED', 'ORIGIN_NOT_ALLOWED', 'ORIGIN_NOT_ALLOWED', 'ORIGIN_NOT_ALLOWED', 'ORIGIN_MISSING']);
  });
});
