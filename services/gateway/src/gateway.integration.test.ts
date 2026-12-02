import { randomUUID } from 'node:crypto';

import { multiplierCentsAt } from '@shivala/fairness';
import { PROTOCOL_VERSION, REDIS_KEYS, REDIS_STREAMS, WS_CLOSE_CODES, deriveTxId, publicRoundSnapshotSchema, validate } from '@shivala/protocol';
import type { ServerMessage } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { TestClient, eventually, pause } from './testing/doubles.js';
import type { Stack } from './testing/stack.js';
import { crashPointAt, dumpRedis, findChain, startStack } from './testing/stack.js';

// FINAL PROOF OF J3-Y1 / J3-Y2 (mission of 2026-12-02; criterion of the product owner, D-098):
// "Jon Do can bet and cash out end to end, and his balance is right to the franc" — THROUGH A
// WEBSOCKET. Nothing is doubled: the real engine on the real clock, the real bets service
// behind its HTTP API (called with signed requests), the simulated Bet360 (platform and
// wallet) over HTTP, the real gateway, PostgreSQL and Redis. The client is a plain WebSocket
// client that only knows docs/PROTOCOL.md.

const JON = 'sim-jon-do';
const OPENING = 5_000_000;
const STAKE = 10_000;

let stack: Stack | null = null;
const clients: TestClient[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) client.terminate();
  await stack?.close();
  stack = null;
});

async function connect(url: string, token: string): Promise<TestClient> {
  const client = new TestClient(url);
  clients.push(client);
  await client.opened();
  client.open(token);
  return client;
}

describe('JON DO PLAYS THROUGH THE GATEWAY — token of the simulated platform, state.sync, a round opens, he bets, watches the multiplier rise, cashes out, and his balance is right to the franc', () => {
  it('5 000 000 -> stake 10 000 -> cashed out by hand above 1.50x -> 5 000 000 - 10 000 + payout, counted at the wallet, in the database and in the messages he received', async () => {
    // Round 0 crashes between 20.00x and 60.00x: a cashout a little above 1.50x wins on the real
    // clock, even on a machine busy with other suites (6 to 8 s of flight at this growth rate).
    const chain = findChain('jon-do-plays', ([first]) => (first ?? 0) >= 2_000 && (first ?? 0) <= 6_000, 1);
    const s = (stack = await startStack({ chain }));

    // ------------------------------------------------------------ 1. the token, then the connection
    const session = await s.issueSession();
    expect(session).toMatchObject({ playerId: JON, displayName: 'Jon Do', currency: 'XOF' });
    const jon = await connect(s.gateway.url, session.token);
    const first = await jon.next('state.sync');
    // No engine yet: no round; the balance is the one of the wallet, read once (D-073).
    expect(first).toMatchObject({ protocolVersion: PROTOCOL_VERSION, round: null, bets: [], previousRoundBets: [], balance: OPENING });
    expect(await jon.next('history.rounds')).toEqual({ type: 'history.rounds', openRoundId: null, rounds: [] });
    expect(s.gateway.log.of('session_opened')).toEqual([expect.objectContaining({ sessionId: session.sessionId, playerId: JON })]);

    // ------------------------------------------------------------ 2. a round opens
    await s.startEngine();
    const betting = await jon.next('round.betting', 10_000);
    expect(betting.publicConfig.growthRatePerMs).toBe(s.config.growthRatePerMs);
    expect(betting.closesAt - betting.openedAtMs).toBe(s.config.bettingDurationMs);

    // ------------------------------------------------------------ 3. he bets
    const placeRequestId = randomUUID();
    jon.send({ type: 'bet.place', roundId: betting.roundId, slot: 1, amount: STAKE, autoCashout: null, requestId: placeRequestId });
    const accepted = await jon.find('bet.accepted', () => true, 10_000);
    expect(accepted).toEqual({ type: 'bet.accepted', requestId: placeRequestId, betId: accepted.betId, roundId: betting.roundId, slot: 1, amount: STAKE, autoCashout: null, balance: OPENING - STAKE });
    expect(await s.walletBalance()).toBe(OPENING - STAKE);
    // The same request sent again (a click twice, a retry): the same answer, one debit.
    jon.send({ type: 'bet.place', roundId: betting.roundId, slot: 1, amount: STAKE, autoCashout: null, requestId: placeRequestId });
    await eventually('the replayed request is answered', () => jon.received.filter((message) => message.type === 'bet.accepted').length === 2, 10_000);
    expect(jon.received.filter((message) => message.type === 'bet.accepted')).toEqual([accepted, accepted]);
    expect(await s.walletBalance()).toBe(OPENING - STAKE);

    // ------------------------------------------------------------ 4. the multiplier rises
    const started = await jon.find('round.started', (message) => message.roundId === betting.roundId, 15_000);
    // What a client shows: the curve of the round, from `startedAt`, on the time of the server
    // it learns from the heartbeats. (The gateway itself computes none of this.)
    const shown: number[] = [];
    let heartbeat: Extract<ServerMessage, { type: 'sync.heartbeat' }>;
    do {
      heartbeat = await jon.next('sync.heartbeat', 5_000);
      if (heartbeat.roundId === betting.roundId && heartbeat.state === 'RUNNING' && heartbeat.serverTime >= started.startedAt) shown.push(multiplierCentsAt(heartbeat.serverTime - started.startedAt, betting.publicConfig.growthRatePerMs));
    } while ((shown.at(-1) ?? 100) < 150);
    expect(shown.length).toBeGreaterThanOrEqual(3);
    expect(shown).toEqual([...shown].sort((a, b) => a - b));
    expect(shown[0]).toBeLessThan(shown.at(-1) ?? 0);

    // ------------------------------------------------------------ 5. he cashes out
    const cashoutRequestId = randomUUID();
    jon.send({ type: 'bet.cashout', betId: accepted.betId, requestId: cashoutRequestId });
    const cashed = await jon.find('bet.cashed', () => true, 10_000);
    expect(cashed).toMatchObject({ betId: accepted.betId, roundId: betting.roundId, requestId: cashoutRequestId, kind: 'MANUAL' });
    const crashPoint = crashPointAt(chain, 0);
    expect(cashed.multiplier).toBeGreaterThanOrEqual(150);
    expect(cashed.multiplier).toBeLessThan(crashPoint);
    // The payout is the one of the bets service, to the franc: 10 000 x multiplier / 100.
    expect(cashed.payout).toBe((STAKE * cashed.multiplier) / 100);
    const expected = OPENING - STAKE + cashed.payout;

    // ------------------------------------------------------------ 6. his balance, to the franc
    const updated = await jon.find('balance.updated', () => true, 10_000);
    expect(updated).toMatchObject({ cause: 'CREDIT', balance: expected, bet: { betId: accepted.betId, status: 'CASHED', multiplier: cashed.multiplier, payout: cashed.payout } });
    // (a) at the wallet, over its signed API;
    expect(await s.walletBalance()).toBe(expected);
    // (b) the movements the simulator applied: one debit, one credit, nothing else, no other account;
    const movements = s.simulator.wallet.ledger.movements();
    expect(movements.map((movement) => [movement.playerId, movement.type, movement.amount, movement.txId])).toEqual([
      [JON, 'DEBIT', STAKE, deriveTxId(accepted.betId, 'DEBIT')],
      [JON, 'CREDIT', cashed.payout, deriveTxId(accepted.betId, 'CREDIT')],
    ]);
    expect(movements.at(-1)?.balanceAfter).toBe(expected);
    // (c) the database of the game;
    const bet = (await s.pool.query<{ player_id: string; status: string; amount: string; cashout_multiplier: string; payout: string }>(`SELECT player_id, status, amount, cashout_multiplier, payout FROM bets WHERE id = $1`, [accepted.betId])).rows[0];
    expect(bet).toEqual({ player_id: JON, status: 'CASHED', amount: String(STAKE), cashout_multiplier: String(cashed.multiplier), payout: String(cashed.payout) });
    const recorded = (await s.pool.query<{ type: string; amount: string; status: string }>(`SELECT type, amount, status FROM wallet_tx WHERE bet_id = $1 ORDER BY type`, [accepted.betId])).rows;
    expect(recorded).toEqual([
      { type: 'CREDIT', amount: String(cashed.payout), status: 'SUCCEEDED' },
      { type: 'DEBIT', amount: String(STAKE), status: 'SUCCEEDED' },
    ]);
    // (d) and what he is told when he asks again, without reconnecting (EC-27).
    jon.send({ type: 'state.request' });
    const after = await jon.next('state.sync', 10_000);
    expect(after.balance).toBe(expected);
    expect([...after.bets, ...after.previousRoundBets].find((each) => each.betId === accepted.betId)).toMatchObject({ status: 'CASHED', multiplier: cashed.multiplier, payout: cashed.payout });

    // ------------------------------------------------------------ 7. the round ends, the next one opens
    const crashed = await jon.find('round.crashed', () => true, 30_000);
    expect(crashed).toMatchObject({ roundId: betting.roundId, crashPoint });
    const next = await jon.find('round.betting', (message) => message.roundId !== betting.roundId, 10_000);
    expect(next.openedAtMs).toBeGreaterThan(betting.openedAtMs);
    expect(jon.received.filter((message) => message.type === 'feed.cashout')).toEqual([{ type: 'feed.cashout', roundId: betting.roundId, player: 'jon***', amount: STAKE, multiplier: cashed.multiplier, payout: cashed.payout }]);
    // Before the crash, nothing he received could hold the crash point or the seed of the round.
    const beforeCrash = jon.received.slice(0, jon.received.indexOf(crashed));
    expect(JSON.stringify(beforeCrash)).not.toMatch(/"crashPoint"|"seed"/);
    expect(jon.invalid).toEqual([]);
    expect(jon.closeCode).toBeNull();
    expect(await s.walletBalance()).toBe(expected);

    // ------------------------------------------------------------ 8. nothing went wrong on the way
    expect(s.engine?.stopReason).toBeNull();
    expect(s.betsAlerts).toEqual([]);
    expect((await s.pool.query(`SELECT count(*)::int AS n FROM engine_events_applied WHERE anomaly IS NOT NULL`)).rows).toEqual([{ n: 0 }]);
    expect(s.gateway.log.lines.filter((line) => line.level === 'error')).toEqual([]);
    // The cashout went through the durable stream, under the player of the session.
    const commands = (await s.redis.xrange(REDIS_STREAMS.engineCommands, '-', '+')).map(([, fields]) => JSON.parse(fields[1] ?? '') as Record<string, unknown>);
    expect(commands).toEqual([{ type: 'gateway.cashout_requested', requestId: cashoutRequestId, playerId: JON, betId: accepted.betId, gatewayReceivedAtMs: expect.any(Number) as number }]);
    // THE TOKEN: in no key, no stream, no Pub/Sub message, no line of the journal of the gateway.
    const [, payload, signature] = session.token.split('.') as [string, string, string];
    for (const text of [await dumpRedis(s.redis), s.published.join('\n'), s.gateway.log.text()]) {
      expect(text.length).toBeGreaterThan(100);
      for (const secret of [session.token, payload, signature, 'shsim1']) expect(text.includes(secret)).toBe(false);
    }
  }, 60_000);

  it('RECONNECTION IN RUNNING — the state.sync he receives is the state read in Redis and in the database: round, bet, balance; and his old connection, another device with a fresh token, a stale token', async () => {
    const chain = findChain('jon-do-reconnects', ([first]) => (first ?? 0) >= 5_000, 1);
    const s = (stack = await startStack({ chain }));
    const jon = await connect(s.gateway.url, (await s.issueSession()).token);
    await jon.next('state.sync');
    await s.startEngine();
    const betting = await jon.next('round.betting', 10_000);
    jon.send({ type: 'bet.place', roundId: betting.roundId, slot: 2, amount: 2_500, autoCashout: 5_000, requestId: randomUUID() });
    const accepted = await jon.find('bet.accepted', () => true, 10_000);
    await jon.find('round.started', (message) => message.roundId === betting.roundId, 15_000);

    // The network drops in the middle of the flight.
    jon.terminate();
    await eventually('the gateway saw the connection close', () => s.gateway.gateway.measures().connections === 0);

    // He comes back: a fresh token, as before EVERY connection.
    await pause(5);
    const back = await connect(s.gateway.url, (await s.issueSession()).token);
    const sync = await back.next('state.sync', 10_000);
    const snapshot = validate(publicRoundSnapshotSchema, JSON.parse((await s.redis.get(REDIS_KEYS.roundSnapshot)) ?? 'null'));
    if (!snapshot.ok || snapshot.value.state !== 'RUNNING') throw new Error('the round should still be RUNNING (it crashes at 50.00x or more)');
    expect(sync.round).toEqual({
      state: 'RUNNING',
      roundId: betting.roundId,
      seedHash: snapshot.value.seedHash,
      houseEdgeBps: snapshot.value.houseEdgeBps,
      maxMultiplierCents: snapshot.value.maxMultiplierCents,
      publicConfig: snapshot.value.publicConfig,
      openedAtMs: snapshot.value.openedAtMs,
      startedAt: snapshot.value.startedAtMs,
    });
    const row = (await s.pool.query<{ id: string; round_id: string; slot: number; amount: string; auto_cashout: string; status: string }>(`SELECT id, round_id, slot, amount, auto_cashout, status FROM bets WHERE player_id = $1`, [JON])).rows;
    expect(row).toEqual([{ id: accepted.betId, round_id: betting.roundId, slot: 2, amount: '2500', auto_cashout: '5000', status: 'ACTIVE' }]);
    expect(sync.bets).toEqual([{ betId: accepted.betId, roundId: betting.roundId, slot: 2, amount: 2_500, autoCashout: 5_000, status: 'ACTIVE', multiplier: null, payout: null }]);
    expect(sync.previousRoundBets).toEqual([]);
    expect(sync.balance).toBe(OPENING - 2_500);
    expect(sync.balance).toBe(await s.walletBalance());
    expect(JSON.stringify(sync)).not.toMatch(/"crashPoint"|"seed"/);
    expect(await back.next('history.rounds')).toEqual({ type: 'history.rounds', openRoundId: betting.roundId, rounds: [] });
    // The flight goes on for him: he can still cash out the bet he placed on the other connection.
    const cashoutRequestId = randomUUID();
    back.send({ type: 'bet.cashout', betId: accepted.betId, requestId: cashoutRequestId });
    const cashed = await back.find('bet.cashed', () => true, 10_000);
    expect(cashed).toMatchObject({ betId: accepted.betId, requestId: cashoutRequestId, kind: 'MANUAL' });
    await eventually('the credit reached the wallet', async () => (await s.walletBalance()) === OPENING - 2_500 + cashed.payout, 10_000);

    // Another device, a fresh token: it replaces this connection (D-024).
    await pause(5);
    const staleToken = (await s.issueSession()).token;
    await pause(5);
    const other = await connect(s.gateway.url, (await s.issueSession()).token);
    await other.next('state.sync', 10_000);
    expect(await back.closed()).toBe(WS_CLOSE_CODES.sessionReplaced);
    expect(back.received.at(-1)).toEqual({ type: 'session.replaced', code: 'SESSION_REPLACED' });
    // A token issued BEFORE that session was opened does not replace it (D-096), even unused and unexpired.
    const stale = await connect(s.gateway.url, staleToken);
    expect(await stale.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(stale.received).toEqual([{ type: 'error', code: 'UNAUTHENTICATED', requestId: null }]);
    expect(s.gateway.log.of('session_refused')).toEqual([expect.objectContaining({ reason: 'TOKEN_OLDER_THAN_SESSION' })]);
    await pause(200);
    expect(other.closeCode).toBeNull();
  }, 60_000);
});
