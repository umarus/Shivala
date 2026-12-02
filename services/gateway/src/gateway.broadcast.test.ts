import { ROUND_SNAPSHOT_EXAMPLES, SERVER_MESSAGE_EXAMPLES, STATE_SYNC_EXAMPLES, BETS_API_EXAMPLES } from '@shivala/protocol';
import type { BetView } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import type { TestGateway } from './testing/doubles.js';
import { JON, TestClient, connectPlayer, eventually, freshToken, pause, startTestGateway } from './testing/doubles.js';
import { MemoryHub } from './testing/memory.js';

// J3-Y2 — broadcast (`round.*`, `feed.*`, heartbeat) to everyone, delivery to the one player
// concerned, `state.sync` at connection and reconnection, slow clients. Services are doubles;
// the same through real services is `gateway.integration.test.ts`.

const open: TestGateway[] = [];
const clients: TestClient[] = [];
const start = async (...args: Parameters<typeof startTestGateway>): Promise<TestGateway> => {
  const started = await startTestGateway(...args);
  open.push(started);
  return started;
};
const player = async (url: string, playerId: string): Promise<TestClient> => {
  const client = await connectPlayer(url, playerId);
  clients.push(client);
  await client.next('history.rounds');
  return client;
};
const all = (message: unknown) => ({ audience: { kind: 'ALL' }, message });
const to = (playerId: string, message: unknown) => ({ audience: { kind: 'PLAYER', playerId }, message });

afterEach(async () => {
  for (const each of clients.splice(0)) each.terminate();
  for (const each of open.splice(0)) await each.close();
});

describe('broadcast', () => {
  it('TWO GATEWAYS — an event published once is received once by every client, whatever its gateway, exactly as it was published', async () => {
    const hub = new MemoryHub();
    const a = await start({ hub, gatewayId: 'gw-a' });
    const b = await start({ hub, gatewayId: 'gw-b' });
    const onA = [await player(a.url, 'sim-a1'), await player(a.url, 'sim-a2')];
    const onB = [await player(b.url, 'sim-b1')];
    const published = [
      SERVER_MESSAGE_EXAMPLES['round.betting'],
      SERVER_MESSAGE_EXAMPLES['feed.bet'],
      SERVER_MESSAGE_EXAMPLES['round.started'],
      SERVER_MESSAGE_EXAMPLES['sync.heartbeat'],
      SERVER_MESSAGE_EXAMPLES['feed.cashout'],
      SERVER_MESSAGE_EXAMPLES['round.crashed'],
      SERVER_MESSAGE_EXAMPLES['parameters.announced'],
    ];
    for (const message of published) hub.publish(all(message));
    for (const client of [...onA, ...onB]) {
      await eventually('every message arrived', () => client.received.length >= 2 + published.length);
      await pause(30);
      // Once each, in the order published, unchanged.
      expect(client.received.slice(2)).toEqual(published);
      expect(client.invalid).toEqual([]);
    }
  });

  it('a message for ONE player (bet.cashed, bet.cashout_rejected, balance.updated) reaches that player only, on whichever gateway holds his session', async () => {
    const hub = new MemoryHub();
    const a = await start({ hub, gatewayId: 'gw-a' });
    const b = await start({ hub, gatewayId: 'gw-b' });
    const jon = await player(b.url, JON);
    const others = [await player(a.url, 'sim-other-a'), await player(b.url, 'sim-other-b')];
    const personal = [SERVER_MESSAGE_EXAMPLES['bet.cashed'], SERVER_MESSAGE_EXAMPLES['bet.cashout_rejected'], SERVER_MESSAGE_EXAMPLES['balance.updated']];
    for (const message of personal) hub.publish(to(JON, message));
    hub.publish(all(SERVER_MESSAGE_EXAMPLES['sync.heartbeat']));
    for (const client of [jon, ...others]) await client.next('sync.heartbeat');
    expect(jon.received.slice(2)).toEqual([...personal, SERVER_MESSAGE_EXAMPLES['sync.heartbeat']]);
    for (const other of others) expect(other.received.slice(2)).toEqual([SERVER_MESSAGE_EXAMPLES['sync.heartbeat']]);
    // A player nobody holds: nothing happens.
    hub.publish(to('sim-nobody', SERVER_MESSAGE_EXAMPLES['bet.cashed']));
  });

  it('nothing is broadcast to a connection that has not opened its session', async () => {
    const g = await start();
    const anonymous = new TestClient(g.url);
    clients.push(anonymous);
    await anonymous.opened();
    const jon = await player(g.url, JON);
    g.hub.publish(all(SERVER_MESSAGE_EXAMPLES['round.crashed']));
    await jon.next('round.crashed');
    await pause(30);
    expect(anonymous.received).toEqual([]);
  });

  it('what is not a message of the protocol is never forwarded, and the journal names fields, not values', async () => {
    const g = await start();
    const jon = await player(g.url, JON);
    for (const bad of ['not json', '{"audience":{"kind":"ALL"}}', all({ type: 'round.crashed', roundId: 'r-1', crashPoint: 250 }), all({ ...SERVER_MESSAGE_EXAMPLES['round.started'], crashPoint: 250 }), { audience: { kind: 'EVERYONE' }, message: SERVER_MESSAGE_EXAMPLES['sync.heartbeat'] }, all({ type: 'gateway.session_opened' })]) {
      g.hub.publish(bad);
    }
    g.hub.publish(all(SERVER_MESSAGE_EXAMPLES['sync.heartbeat']));
    await jon.next('sync.heartbeat');
    expect(jon.received.slice(2)).toEqual([SERVER_MESSAGE_EXAMPLES['sync.heartbeat']]);
    expect(g.log.of('broadcast_invalid')).toHaveLength(6);
    expect(g.log.text()).not.toContain('"crashPoint":250');
  });

  it('a message broadcast while state.sync is being built is delivered right after it, never before', async () => {
    const g = await start();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    g.bets.onState = async (playerId) => {
      await held;
      return { ok: true, value: { playerId, bets: [], balance: null } };
    };
    const client = new TestClient(g.url);
    clients.push(client);
    await client.opened();
    client.open(freshToken());
    await eventually('the bets service is being asked', () => g.bets.count('playerState') === 1);
    g.hub.publish(all(SERVER_MESSAGE_EXAMPLES['round.started']));
    g.hub.publish(all(SERVER_MESSAGE_EXAMPLES['sync.heartbeat']));
    await pause(30);
    expect(client.received).toEqual([]);
    release();
    await client.next('history.rounds');
    expect(client.types()).toEqual(['state.sync', 'round.started', 'sync.heartbeat', 'history.rounds']);
  });

  it('A CLIENT THAT NO LONGER READS is disconnected (4004) without delaying the others', async () => {
    const g = await start({ settings: { maxBufferedBytes: 64 * 1024 } });
    const slow = await player(g.url, 'sim-slow');
    const fast = await player(g.url, 'sim-fast');
    slow.stopReading();
    // Public messages of the protocol, padded to their largest legal size by a long feed.
    const big = { ...SERVER_MESSAGE_EXAMPLES['feed.bet'], player: 'x'.repeat(32) };
    let sent = 0;
    const startedAt = Date.now();
    while (g.gateway.measures().slowConsumers === 0) {
      for (let i = 0; i < 2_000; i += 1) g.hub.publish(all(big));
      sent += 2_000;
      await pause(1);
      if (Date.now() - startedAt > 20_000) throw new Error('the slow client was never cut');
    }
    expect(g.log.of('slow_consumer')).toEqual([expect.objectContaining({ sessionId: 'sim-session-sim-slow' })]);
    // The fast client received everything, in order, and is still connected.
    g.hub.publish(all(SERVER_MESSAGE_EXAMPLES['sync.heartbeat']));
    await fast.next('sync.heartbeat', 20_000);
    expect(fast.received.filter((message) => message.type === 'feed.bet')).toHaveLength(sent);
    expect(fast.closeCode).toBeNull();
    await eventually('the slow connection is gone on the server side', () => g.gateway.measures().connections === 1);
  }, 60_000);
});

describe('state.sync at connection and at reconnection', () => {
  const ROUND = ROUND_SNAPSHOT_EXAMPLES.RUNNING.roundId;
  const active: BetView = { ...BETS_API_EXAMPLES.placeBetAccepted.bet, roundId: ROUND, slot: 1, status: 'ACTIVE' };
  const cashedBefore: BetView = { betId: 'bet-previous-1', roundId: 'r-000041', slot: 2, amount: 2_000, autoCashoutCents: null, status: 'CASHED', cashoutMultiplierCents: 180, payout: 3_600 };

  it('a player disconnected in RUNNING and reconnected receives the round of the public state, his bets of that round, his bets of the round before (CASHED, with the payout) and his balance', async () => {
    const g = await start();
    g.hub.snapshot = JSON.stringify(ROUND_SNAPSHOT_EXAMPLES.RUNNING);
    g.bets.onState = (playerId) => ({ ok: true, value: { playerId, bets: [active, cashedBefore], balance: 4_998_000 } });
    g.wallet.balance = 4_998_000;
    const first = await player(g.url, JON);
    first.close();
    await first.closed();
    const again = new TestClient(g.url);
    clients.push(again);
    await again.opened();
    again.open(freshToken({}, Date.now() + 1));
    const sync = await again.next('state.sync');
    const snapshot = ROUND_SNAPSHOT_EXAMPLES.RUNNING;
    expect(sync).toEqual({
      type: 'state.sync',
      protocolVersion: STATE_SYNC_EXAMPLES.RUNNING.protocolVersion,
      serverTime: sync.serverTime,
      round: { state: 'RUNNING', roundId: ROUND, seedHash: snapshot.seedHash, houseEdgeBps: snapshot.houseEdgeBps, maxMultiplierCents: snapshot.maxMultiplierCents, publicConfig: snapshot.publicConfig, openedAtMs: snapshot.openedAtMs, startedAt: snapshot.startedAtMs },
      bets: [{ betId: active.betId, roundId: ROUND, slot: 1, amount: active.amount, autoCashout: active.autoCashoutCents, status: 'ACTIVE', multiplier: null, payout: null }],
      previousRoundBets: [{ betId: 'bet-previous-1', roundId: 'r-000041', slot: 2, amount: 2_000, autoCashout: null, status: 'CASHED', multiplier: 180, payout: 3_600 }],
      balance: 4_998_000,
    });
    // No field of a RUNNING round can hold its outcome.
    expect(JSON.stringify(sync)).not.toMatch(/crashPoint|"seed"/);
    expect(await again.next('history.rounds')).toMatchObject({ openRoundId: ROUND });
  });

  it('EC-27 — the player stayed connected and his bet.cashed was lost: state.request tells him his gain without reconnecting', async () => {
    const g = await start();
    g.hub.snapshot = JSON.stringify(ROUND_SNAPSHOT_EXAMPLES.RUNNING);
    const jon = await player(g.url, JON);
    // The bets service recorded the cashout; the broadcast lost `bet.cashed`.
    g.bets.onState = (playerId) => ({ ok: true, value: { playerId, bets: [{ ...active, status: 'CASHED', cashoutMultiplierCents: 200, payout: 2 * active.amount }], balance: 5_001_000 } });
    jon.send({ type: 'state.request' });
    const sync = await jon.next('state.sync');
    expect(sync.bets).toEqual([expect.objectContaining({ status: 'CASHED', multiplier: 200, payout: 2 * active.amount })]);
    expect(sync.balance).toBe(5_001_000);
  });

  it('D-077 — the public state is absent, or one round ahead of the bets service: previousRoundBets carries the most recent round where the player has a bet', async () => {
    const g = await start();
    g.bets.onState = (playerId) => ({ ok: true, value: { playerId, bets: [{ ...active, status: 'CASHED', cashoutMultiplierCents: 200, payout: 2 * active.amount }, cashedBefore], balance: null } });
    const jon = await player(g.url, JON);
    const absent = jon.received[0];
    expect(absent).toMatchObject({ type: 'state.sync', round: null, bets: [] });
    expect(absent?.type === 'state.sync' ? absent.previousRoundBets.map((bet) => bet.roundId) : null).toEqual([ROUND]);
    g.hub.snapshot = JSON.stringify({ ...ROUND_SNAPSHOT_EXAMPLES.BETTING, roundId: 'r-000099' });
    jon.send({ type: 'state.request' });
    const ahead = await jon.next('state.sync');
    expect(ahead.round?.roundId).toBe('r-000099');
    expect(ahead.bets).toEqual([]);
    expect(ahead.previousRoundBets.map((bet) => bet.roundId)).toEqual([ROUND]);
  });

  it('a state the schema refuses (a LOST bet in a RUNNING round) is never sent: the two sources are read again, then the player is told SERVICE_UNAVAILABLE', async () => {
    const g = await start();
    g.hub.snapshot = JSON.stringify(ROUND_SNAPSHOT_EXAMPLES.RUNNING);
    const jon = await player(g.url, JON);
    const before = g.bets.count('playerState');
    g.bets.onState = (playerId) => ({ ok: true, value: { playerId, bets: [{ ...active, status: 'LOST' }], balance: null } });
    jon.send({ type: 'state.request' });
    expect(await jon.next('error')).toEqual({ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: null });
    expect(g.bets.count('playerState') - before).toBe(2);
    expect(jon.received.filter((message) => message.type === 'state.sync')).toHaveLength(1);
  });

  it('every variant of the public state becomes the matching round of state.sync; a CRASHED or voided SETTLED round carries its crash point and seed, the two others cannot', async () => {
    const g = await start();
    const jon = await player(g.url, JON);
    for (const state of ['BETTING', 'RUNNING', 'CRASHED', 'SETTLED'] as const) {
      g.hub.snapshot = JSON.stringify(ROUND_SNAPSHOT_EXAMPLES[state]);
      jon.send({ type: 'state.request' });
      const round = (await jon.next('state.sync')).round;
      expect(round?.state).toBe(state);
      expect(round !== null && 'crashPoint' in round).toBe(state === 'CRASHED' || state === 'SETTLED');
      expect(JSON.stringify(round)).not.toMatch(/configVersion|settledAtMs|crashedAtMs|closesAtMs|startedAtMs/);
    }
    // An unreadable public state is "no round", and it is reported.
    g.hub.snapshot = '{"state":"RUNNING"}';
    jon.send({ type: 'state.request' });
    expect((await jon.next('state.sync')).round).toBeNull();
    expect(g.log.of('round_snapshot_invalid')).toHaveLength(1);
  });
});
