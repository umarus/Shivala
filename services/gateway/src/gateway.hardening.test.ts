import { ROUND_SNAPSHOT_EXAMPLES, WS_CLOSE_CODES } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { GATEWAY_HEALTH_PATH } from './gateway.js';
import type { TestGateway } from './testing/doubles.js';
import { PLACE_EXAMPLE, TestClient, connectPlayer, eventually, pause, startTestGateway } from './testing/doubles.js';

// J3-Y3 — rate limit, message size, connections per address, the connection count, and the
// bound on what one player can keep open at the bets service (EC-57).

const open: TestGateway[] = [];
const clients: TestClient[] = [];
const start = async (...args: Parameters<typeof startTestGateway>): Promise<TestGateway> => {
  const started = await startTestGateway(...args);
  open.push(started);
  return started;
};
const player = async (url: string, playerId?: string): Promise<TestClient> => {
  const client = await connectPlayer(url, playerId);
  clients.push(client);
  await client.next('history.rounds');
  return client;
};

afterEach(async () => {
  for (const each of clients.splice(0)) each.terminate();
  for (const each of open.splice(0)) await each.close();
});

describe('rate limit per player', () => {
  it('beyond the limit a request is refused with RATE_LIMITED (and its requestId), nothing is routed for it, and the connection is closed 4003 after repeated offences', async () => {
    const g = await start({ settings: { requestsPerSecond: 5, rateLimitBurst: 5, rateLimitStrikes: 10, maxInFlightBetsCalls: 100 } });
    g.hub.snapshot = JSON.stringify(ROUND_SNAPSHOT_EXAMPLES.BETTING);
    const c = await player(g.url);
    for (let i = 0; i < 8; i += 1) c.send({ ...PLACE_EXAMPLE, roundId: ROUND_SNAPSHOT_EXAMPLES.BETTING.roundId, requestId: `req-${String(i)}` });
    await eventually('eight answers', () => c.received.length >= 2 + 8);
    const answers = c.received.slice(2);
    expect(answers.filter((message) => message.type === 'bet.accepted')).toHaveLength(5);
    const limited = answers.filter((message) => message.type === 'error');
    expect(limited).toHaveLength(3);
    expect(limited.map((message) => (message.type === 'error' ? [message.code, message.requestId] : null))).toEqual([['RATE_LIMITED', 'req-5'], ['RATE_LIMITED', 'req-6'], ['RATE_LIMITED', 'req-7']]);
    expect(g.bets.count('placeBet')).toBe(5);
    expect(c.closeCode).toBeNull();
    // He keeps going: closed after the tenth refusal in a row.
    for (let i = 0; i < 20; i += 1) c.send({ type: 'state.request' });
    expect(await c.closed()).toBe(WS_CLOSE_CODES.rateLimited);
    expect(c.received.at(-1)).toEqual({ type: 'error', code: 'RATE_LIMITED', requestId: null });
    expect(c.received.filter((message) => message.type === 'error')).toHaveLength(10);
    expect(g.log.of('rate_limit_closed')).toHaveLength(1);
  });

  it('the allowance comes back with time, and each player has his own', async () => {
    const g = await start({ settings: { requestsPerSecond: 50, rateLimitBurst: 2 } });
    const one = await player(g.url, 'sim-one');
    const two = await player(g.url, 'sim-two');
    for (let i = 0; i < 3; i += 1) one.send({ type: 'state.request' });
    await one.next('error');
    two.send({ type: 'state.request' });
    await two.next('state.sync');
    await pause(100); // 5 requests of allowance at 50/s, capped to the burst of 2
    for (let i = 0; i < 2; i += 1) one.send({ type: 'state.request' });
    await eventually('both are answered', () => one.received.filter((message) => message.type === 'state.sync').length === 1 + 2 + 2);
    expect(one.received.filter((message) => message.type === 'error')).toHaveLength(1);
  });

  it('EC-57 — a burst of bets on unknown rounds: none reaches the bets service; and on a known round the requests of one player open at the bets service stay bounded', async () => {
    const g = await start({ settings: { requestsPerSecond: 1_000, rateLimitBurst: 1_000, maxInFlightBetsCalls: 4 } });
    g.hub.snapshot = JSON.stringify(ROUND_SNAPSHOT_EXAMPLES.BETTING);
    const c = await player(g.url);
    for (let i = 0; i < 150; i += 1) c.send({ ...PLACE_EXAMPLE, roundId: `r-unknown-${String(i)}`, requestId: `req-u-${String(i)}` });
    await eventually('150 refusals', () => c.received.filter((message) => message.type === 'bet.rejected').length + c.received.filter((message) => message.type === 'error').length >= 150);
    expect(g.bets.count('placeBet')).toBe(0);
    // A bets service that holds every request (as it does 400 ms for an unknown round, D-083).
    let openCalls = 0;
    let highest = 0;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    g.bets.onPlace = async () => {
      openCalls += 1;
      highest = Math.max(highest, openCalls);
      await held;
      openCalls -= 1;
      return { ok: true, value: { outcome: 'REJECTED', code: 'ROUND_NOT_FOUND', betId: null, balance: null } };
    };
    for (let i = 0; i < 100; i += 1) c.send({ ...PLACE_EXAMPLE, roundId: ROUND_SNAPSHOT_EXAMPLES.BETTING.roundId, requestId: `req-k-${String(i)}` });
    await eventually('96 are refused at the gateway', () => c.received.filter((message) => message.type === 'error' && message.requestId?.startsWith('req-k-') === true).length === 96);
    expect(highest).toBe(4);
    expect(g.bets.count('placeBet')).toBe(4);
    release();
    await eventually('the four held requests are answered', () => c.received.filter((message) => message.type === 'bet.rejected' && message.requestId.startsWith('req-k-')).length === 4);
  });
});

describe('message size', () => {
  it('a frame of 1 MiB is refused WITHOUT BEING PARSED: the connection is closed (1009) and nothing is routed, before and after the session is open', async () => {
    const g = await start();
    const c = await player(g.url);
    // Valid JSON, a valid message but for its size: were it parsed, it would be answered.
    const huge = JSON.stringify({ type: 'state.request', padding: 'x'.repeat(1024 * 1024) });
    c.send(huge);
    expect(await c.closed()).toBe(1009);
    expect(c.received.slice(2)).toEqual([]);
    expect(g.log.of('message_invalid')).toEqual([]);
    const anonymous = new TestClient(g.url);
    clients.push(anonymous);
    await anonymous.opened();
    anonymous.send(huge);
    expect(await anonymous.closed()).toBe(1009);
    expect(g.wallet.validated).toHaveLength(1);
  });

  it('the largest legal message fits: a session.open with a token of 4 096 characters is read (and refused on its content)', async () => {
    const g = await start();
    const c = new TestClient(g.url);
    clients.push(c);
    await c.opened();
    c.open('t'.repeat(4_096));
    expect(await c.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    // Not a simulated token: an operator's opaque one (D-129), read whole and handed to the wallet, which refuses it.
    expect(g.log.of('session_refused')).toEqual([expect.objectContaining({ reason: 'WALLET_SESSION_INVALID' })]);
    expect(g.wallet.validated).toEqual(['t'.repeat(4_096)]);
  });
});

describe('connections', () => {
  it('connections per address are bounded at the handshake (429), and a closed connection gives its place back', async () => {
    const g = await start({ settings: { maxConnectionsPerAddress: 3 } });
    const held: TestClient[] = [];
    for (let i = 0; i < 3; i += 1) {
      const c = new TestClient(g.url);
      clients.push(c);
      held.push(c);
      await c.opened();
    }
    await expect(new TestClient(g.url).opened()).rejects.toThrow('429');
    expect(g.gateway.measures()).toMatchObject({ connections: 3, handshakesRefused: 1 });
    held[0]?.close();
    await eventually('a place is free', () => g.gateway.measures().connections === 2);
    const again = new TestClient(g.url);
    clients.push(again);
    await again.opened();
  });

  it('a connection that does not answer the ping is cut at the next one; one that answers stays', async () => {
    const g = await start({ settings: { pingIntervalMs: 80 } });
    const alive = await player(g.url, 'sim-alive');
    const dead = await player(g.url, 'sim-dead');
    dead.stopReading(); // no pong will ever leave
    await eventually('the silent connection is cut', () => g.gateway.measures().connections === 1, 3_000);
    expect(g.log.of('connection_idle')).toHaveLength(1);
    expect(alive.closeCode).toBeNull();
  });

  it('the health route says the gateway is up and how many connections it holds; nothing else is served over HTTP', async () => {
    const g = await start();
    await player(g.url);
    const health = await fetch(`http://127.0.0.1:${String(g.port)}${GATEWAY_HEALTH_PATH}`);
    expect([health.status, await health.json()]).toEqual([200, { status: 'ok', connections: 1 }]);
    expect((await fetch(`http://127.0.0.1:${String(g.port)}/ws`)).status).toBe(404);
    expect((await fetch(`http://127.0.0.1:${String(g.port)}/`, { method: 'POST', body: '{}' })).status).toBe(404);
  });

  it('CLEAN STOP — every connection is closed with 1001, the holders are released, the port is free, and a second close does nothing', async () => {
    const g = await startTestGateway();
    const c = await player(g.url);
    expect(g.hub.holders.size).toBe(1);
    await g.close();
    expect(await c.closed()).toBe(1001);
    expect(g.hub.holders.size).toBe(0);
    await expect(new TestClient(g.url).opened()).rejects.toThrow();
    await g.close();
    expect(g.log.of('gateway_stopped')).toHaveLength(1);
  });
});
