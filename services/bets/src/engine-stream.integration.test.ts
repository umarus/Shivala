import type { EngineEvent } from '@shivala/protocol';
import { BETS_CONSUMER_GROUP, REDIS_STREAMS, deriveTxId } from '@shivala/protocol';
import { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RedisEngineEventReader } from './engine-stream.js';
import type { BetsLogger } from './ports.js';
import { STREAM_PAYLOAD_FIELD } from './redis-events.js';
import type { BetsService } from './service.js';
import type { BetsHarness } from './testing/harness.js';
import { TEST_SETTINGS, acceptBet, eventually, pause, readBet, startBetsHarness, walletTxSettles } from './testing/harness.js';

// Integration (CONVENTIONS §8), PLAN J2-M4: the reader of the durable stream engine -> bets,
// on a real Redis and a real PostgreSQL. The engine double WRITES its events to the stream in
// the layout of the real engine (one entry, one field `payload`, the event as JSON); the real
// service reads them through the consumer group `bets`. The real engine itself is in
// `real-engine.integration.test.ts`.

const STREAM = REDIS_STREAMS.engineEvents;
const START_BALANCE = 100_000;

function requireRedisUrl(): string {
  const url = process.env['REDIS_URL'];
  if (url === undefined || url === '') throw new Error('REDIS_URL is not set: run these tests with `npm run test:integration` (CONVENTIONS §8)');
  return url;
}

describe('bets service: reader of the engine events stream, consumer group `bets` (J2-M4; ARCHITECTURE §8.9)', () => {
  let redis: Redis;
  let h: BetsHarness;
  let readers: RedisEngineEventReader[];
  const logged: { event: string; context: unknown }[] = [];
  const logger: BetsLogger = {
    info: () => undefined,
    warn: (event, context) => logged.push({ event, context }),
    error: (event, context) => logged.push({ event, context }),
  };

  const writeToStream = (event: EngineEvent) => redis.xadd(STREAM, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(event));
  const newReader = (service: BetsService, consumer: string): RedisEngineEventReader => {
    const reader = new RedisEngineEventReader({ redis, consumer, apply: (event) => service.applyEngineEvent(event), settings: TEST_SETTINGS, alerts: { raise: (alert) => h.alerts.push(alert) }, logger });
    readers.push(reader);
    return reader;
  };
  const pendingCount = async (): Promise<number> => Number(((await redis.xpending(STREAM, BETS_CONSUMER_GROUP)) as unknown[])[0]);
  const cursorSeq = async (): Promise<number> => Number((await h.pool.query<{ last_seq: string }>(`SELECT last_seq FROM engine_event_cursor`)).rows[0]?.last_seq);

  beforeEach(async () => {
    redis = new Redis(requireRedisUrl(), { maxRetriesPerRequest: 2 });
    redis.on('error', () => undefined);
    await redis.flushdb();
    readers = [];
    logged.length = 0;
    // The engine double writes to the stream; nothing reaches the service but through its reader.
    h = await startBetsHarness({ engineDeliver: writeToStream, service: { drainEngineEvents: () => Promise.resolve() } });
  });
  afterEach(async () => {
    await Promise.all(readers.map((reader) => reader.stop()));
    await h.close();
    await redis.flushdb();
    redis.disconnect();
  });

  it('creates the group from the first event when the engine has not created it, reads the field `payload`, applies a whole round in order and acknowledges everything', async () => {
    const reader = newReader(h.service, 'bets-a');
    // The first events are written BEFORE the group exists: a group created at `$` would miss them.
    const roundId = await h.engine.openRound();
    await reader.start();
    await eventually(async () => (await h.pool.query(`SELECT id FROM rounds`)).rows.length, (count) => count === 1);
    const betId = await acceptBet(h, roundId, { amount: 1_000 });
    await h.engine.startRound();
    await h.engine.decideCashout(betId, { multiplierCents: 175 });
    await h.engine.crashRound(180);

    await eventually(async () => (await h.pool.query<{ state: string }>(`SELECT state FROM rounds WHERE id = $1`, [roundId])).rows[0]?.state, (state) => state === 'SETTLED');
    expect(await readBet(h.pool, betId)).toMatchObject({ status: 'CASHED', payout: 1_750 });
    await walletTxSettles(h, deriveTxId(betId, 'CREDIT'));
    expect(h.balanceOf()).toBe(START_BALANCE - 1_000 + 1_750);
    // Every entry of the stream has the single field the engine writes, and all are acknowledged.
    const entries = await redis.xrange(STREAM, '-', '+');
    expect(entries.length).toBe(h.engine.emitted.length);
    for (const [, fields] of entries) expect(fields.filter((_, index) => index % 2 === 0)).toEqual(['payload']);
    await eventually(pendingCount, (count) => count === 0);
    expect(await cursorSeq()).toBe(h.engine.emitted.length);
    expect(h.alerts).toEqual([]);
  });

  it('REPLAY — an event delivered twice by the stream (applied, then read again because its acknowledgement was lost) has one effect', async () => {
    const reader = newReader(h.service, 'bets-a');
    await reader.ensureGroup();
    const roundId = await h.engine.openRound();
    await reader.drain();
    const placing = h.service.placeBet(h.placeRequest(roundId));
    await eventually(() => h.engine.emitted.length, (count) => count === 2);
    await reader.drain();
    const placed = await placing;
    const betId = placed.outcome === 'ACCEPTED' ? placed.bet.betId : '';
    await h.engine.startRound();
    await h.engine.decideCashout(betId, { multiplierCents: 200 });
    // The decision is applied by a path that never acknowledges it: the entry stays to be read.
    const decision = h.engine.emitted.at(-1);
    if (decision === undefined) throw new Error('no decision');
    await reader.pump();
    expect(await readBet(h.pool, betId)).toMatchObject({ status: 'CASHED', payout: 2_000 });
    // The same entries written a second time by a restored stream, and the first ones read again.
    await writeToStream(decision);
    await writeToStream(decision);
    const report = await reader.pump();
    expect(report).toMatchObject({ applied: 0, held: 0 });
    expect(report.acknowledged).toBe(2);
    await walletTxSettles(h, deriveTxId(betId, 'CREDIT'));
    await pause(100);
    expect(h.wallet.ledger.movements().filter((movement) => movement.txId === deriveTxId(betId, 'CREDIT'))).toHaveLength(1);
    expect(h.balanceOf()).toBe(START_BALANCE - 1_000 + 2_000);
    expect(await pendingCount()).toBe(0);
  });

  it('two replicas in the same group: whatever entries each one is handed, every event is applied once, in order, and nothing stays pending', async () => {
    const replica = h.newService({ drainEngineEvents: () => Promise.resolve() });
    const a = newReader(h.service, 'bets-a');
    const b = newReader(replica, 'bets-b');
    await a.ensureGroup();
    const roundId = await h.engine.openRound();
    // The two replicas take turns: Redis hands each entry to one of them only.
    const turn = async () => {
      await b.pump();
      await a.pump();
      await b.pump();
    };
    await turn();
    const placing = [h.service.placeBet(h.placeRequest(roundId, { amount: 1_000 })), replica.placeBet(h.placeRequest(roundId, { amount: 400, slot: 2 }))];
    await eventually(async () => {
      await turn();
      return (await h.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM bets WHERE status = 'ACTIVE'`)).rows[0]?.n;
    }, (active) => active === 2);
    const [first, second] = await Promise.all(placing);
    if (first?.outcome !== 'ACCEPTED' || second?.outcome !== 'ACCEPTED') throw new Error('both bets should have been accepted');
    await h.engine.startRound();
    await b.pump();
    await h.engine.decideCashout(first.bet.betId, { multiplierCents: 150 });
    await a.pump(); // `a` may hold the decision while `b` holds the start: one of them waits for the other
    await h.engine.decideCashout(second.bet.betId, { multiplierCents: 260 });
    await h.engine.crashRound(300);
    await eventually(async () => {
      await turn();
      return cursorSeq();
    }, (seq) => seq >= h.engine.emitted.length);
    await eventually(async () => {
      await turn();
      return pendingCount();
    }, (count) => count === 0);

    expect((await h.pool.query(`SELECT seq::int FROM engine_events_applied ORDER BY seq`)).rows.map((row: { seq: number }) => row.seq)).toEqual(Array.from({ length: h.engine.emitted.length }, (_, index) => index + 1));
    expect(await readBet(h.pool, first.bet.betId)).toMatchObject({ status: 'CASHED', payout: 1_500 });
    expect(await readBet(h.pool, second.bet.betId)).toMatchObject({ status: 'CASHED', payout: 1_040 });
    for (const betId of [first.bet.betId, second.bet.betId]) {
      await walletTxSettles(h, deriveTxId(betId, 'CREDIT'));
      expect(h.wallet.ledger.movements().filter((movement) => movement.txId === deriveTxId(betId, 'CREDIT'))).toHaveLength(1);
    }
    expect(h.balanceOf()).toBe(START_BALANCE - 1_400 + 1_500 + 1_040);
    expect(h.alerts.filter((alert) => alert.code !== 'BET_SUBMISSION_UNANSWERED')).toEqual([]);
  });

  it('a replica that read events and stopped before applying them: another one takes its entries over after engineEventClaimIdleMs', async () => {
    const reader = newReader(h.service, 'bets-alive');
    await reader.ensureGroup();
    const roundId = await h.engine.openRound();
    // A consumer reads the opening and dies: the entry is in ITS pending list, never acknowledged.
    const taken = await redis.xreadgroup('GROUP', BETS_CONSUMER_GROUP, 'bets-dead', 'COUNT', 10, 'STREAMS', STREAM, '>');
    expect(taken).not.toBeNull();
    expect((await reader.pump()).applied).toBe(0);
    expect(await cursorSeq()).toBe(0);
    await pause(TEST_SETTINGS.engineEventClaimIdleMs + 100);
    expect(await reader.pump()).toMatchObject({ applied: 1, acknowledged: 1, held: 0 });
    expect((await h.pool.query(`SELECT id FROM rounds`)).rows).toEqual([{ id: roundId }]);
    expect(await pendingCount()).toBe(0);
  });

  it('O-3, O-9 — an event ahead of the cursor is neither applied nor acknowledged; the gap raises ENGINE_EVENT_GAP once and is never skipped; when the missing event comes, both apply', async () => {
    const reader = newReader(h.service, 'bets-a');
    await reader.ensureGroup();
    h.engine.holdDelivery();
    const roundId = await h.engine.openRound();
    await h.engine.startRound();
    const [opened, started] = h.engine.held;
    if (opened === undefined || started === undefined) throw new Error('two events expected');

    // Position 2 is in the stream, position 1 is not (lost entry, Redis restored...).
    await writeToStream(started);
    expect(await reader.pump()).toMatchObject({ applied: 0, acknowledged: 0, held: 1 });
    expect(await cursorSeq()).toBe(0);
    await pause(TEST_SETTINGS.engineEventGapAlertMs + 50);
    await reader.pump();
    await reader.pump();
    expect(h.alerts).toMatchObject([{ code: 'ENGINE_EVENT_GAP', context: { heldSeq: 2 } }]);
    // Still stopped at the missing position: nothing was skipped, the entry is still pending.
    expect(await cursorSeq()).toBe(0);
    expect(await pendingCount()).toBe(1);

    await writeToStream(opened);
    expect(await reader.pump()).toMatchObject({ applied: 2, acknowledged: 2, held: 0 });
    expect((await h.pool.query(`SELECT state FROM rounds WHERE id = $1`, [roundId])).rows).toEqual([{ state: 'RUNNING' }]);
    expect(await pendingCount()).toBe(0);
    expect(h.alerts).toHaveLength(1);
  });

  it('an entry that is not an engine event in the field `payload` (the former `event` layout, or a broken message) is never applied: it is set aside — acknowledged — and reported once by STREAM_ENTRY_REJECTED (D-078, D-080)', async () => {
    const reader = newReader(h.service, 'bets-a');
    await reader.ensureGroup();
    h.engine.holdDelivery();
    await h.engine.openRound();
    const opened = h.engine.held[0];
    if (opened === undefined) throw new Error('one event expected');
    await redis.xadd(STREAM, '*', 'event', JSON.stringify(opened));
    await redis.xadd(STREAM, '*', STREAM_PAYLOAD_FIELD, '{"type":"engine.round_opened","seq":1');
    await redis.xadd(STREAM, '*', STREAM_PAYLOAD_FIELD, JSON.stringify({ ...opened, crashPointCents: 250 }));
    expect(await reader.pump()).toMatchObject({ read: 3, applied: 0, acknowledged: 3, held: 0 });
    for (let turn = 0; turn < 2; turn += 1) expect(await reader.pump()).toMatchObject({ read: 0, applied: 0, acknowledged: 0, held: 0 });
    expect(await cursorSeq()).toBe(0);
    expect(await pendingCount()).toBe(0);
    // Reported once per entry, with the names of the fields only.
    expect(logged.filter((line) => line.event === 'engine_event_rejected')).toHaveLength(3);
    const rejected = h.alerts.filter((alert) => alert.code === 'STREAM_ENTRY_REJECTED');
    expect(rejected.map((alert) => alert.context['problem'])).toEqual(['no payload field', 'payload is not JSON', 'schema: crashPointCents']);
    expect(rejected.every((alert) => alert.context['stream'] === STREAM)).toBe(true);
    expect(JSON.stringify([logged, h.alerts])).not.toContain('250');

    // The real entry then applies.
    await writeToStream(opened);
    expect(await reader.pump()).toMatchObject({ applied: 1, acknowledged: 1 });
    expect(await cursorSeq()).toBe(1);
  });
});
