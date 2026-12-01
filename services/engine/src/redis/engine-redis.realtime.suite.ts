import type { SeedChain } from '@shivala/fairness';
import { broadcastEnvelopeSchema, REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS, serverMessageSchema, validate } from '@shivala/protocol';
import type { EngineEvent } from '@shivala/protocol';
import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createEngineRuntime } from '../engine-runtime.js';
import type { EngineRuntime } from '../engine-runtime.js';
import { betPlaced, configSnapshot, crashPointOf, TEST_PUBLIC_SALT, testChain } from '../testing/fixtures.js';
import { MemoryLogger } from '../testing/memory.js';
import { BetsStandIn, connectTestEngineRedis, connectTestRedis, createTestEngineIdentity, publishGameConfig, readEngineEvents, writeBetsEvent, writeEngineCommand } from '../testing/redis-harness.js';
import { ENGINE_CONSUMER_GROUP } from './scripts.js';

/**
 * PLAN J2-K3 in REAL time: the system clock, the real polling timer and the blocking read of
 * the inputs. These are the only tests of the engine that wait; everything else runs on a
 * manual clock. Rounds are made short through the configuration (fast curve, short phases).
 */

const FAST = { bettingDurationMs: 400, crashedDurationMs: 300, growthRatePerMs: 0.002 } as const;
const broadcastSchema = broadcastEnvelopeSchema(serverMessageSchema);

/** Connection name of the engines of this suite (D-088); the real broadcast channel: the suite runs alone. */
const IDENTITY = createTestEngineIdentity();

let admin: Redis;
const opened: Redis[] = [];
const runtimes: EngineRuntime[] = [];
const timers: ReturnType<typeof setInterval>[] = [];

// One outer block per suite: its hooks must not apply to the other suites of the file.
describe('engine on Redis / real time', () => {
beforeEach(async () => {
  admin = connectTestRedis();
  opened.push(admin);
  await admin.flushdb();
  await publishGameConfig(admin, configSnapshot(FAST));
});

afterEach(async () => {
  for (const timer of timers.splice(0)) clearInterval(timer);
  await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  for (const redis of opened.splice(0)) redis.disconnect();
});

async function until(condition: () => boolean | Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!(await condition())) {
    if (performance.now() > deadline) throw new Error('condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

async function startRealEngine(
  chain: SeedChain,
  engineEpoch = 1,
): Promise<{ runtime: EngineRuntime; logger: MemoryLogger; startedAtMs: number; redis: Redis }> {
  const redis = await connectTestEngineRedis(IDENTITY, { privateChannel: false });
  opened.push(redis);
  const logger = new MemoryLogger();
  const runtime = await createEngineRuntime({ redis, engineEpoch, seedChain: chain, publicSalt: TEST_PUBLIC_SALT, logger });
  runtimes.push(runtime);
  const startedAtMs = performance.now();
  await runtime.start();
  return { runtime, logger, startedAtMs, redis };
}

/** The bets service of the test: closes the rounds as they end, every 10 ms. */
function runBetsStandIn(): BetsStandIn {
  const bets = new BetsStandIn(connectTestRedisTracked());
  let busy = false;
  timers.push(
    setInterval(() => {
      if (busy) return;
      busy = true;
      void bets
        .pump()
        .catch(() => undefined)
        .finally(() => {
          busy = false;
        });
    }, 10),
  );
  return bets;
}

function connectTestRedisTracked(): Redis {
  const redis = connectTestRedis();
  opened.push(redis);
  return redis;
}

function chainWithFirstCrash(accept: (crashPointCents: number) => boolean): SeedChain {
  const config = configSnapshot(FAST).config;
  for (let i = 0; i < 10_000; i += 1) {
    const chain = testChain(500, `realtime-${String(i)}`);
    if (accept(crashPointOf(chain.seedAt(0), config))) return chain;
  }
  throw new Error('no fictitious chain matches');
}

describe('engine on Redis — real time (PLAN J2-K3)', () => {
  it('the heartbeat leaves every 1 000 ms ± 50 ms with the server time, while rounds follow one another', async () => {
    const subscriber = connectTestRedisTracked();
    const arrivals: { atMs: number; serverTime: number }[] = [];
    subscriber.on('message', (_channel: string, raw: string) => {
      const envelope = validate(broadcastSchema, JSON.parse(raw));
      if (envelope.ok && envelope.value.message.type === 'sync.heartbeat') {
        arrivals.push({ atMs: performance.now(), serverTime: envelope.value.message.serverTime });
      }
    });
    await subscriber.subscribe(REDIS_PUBSUB_CHANNELS.broadcast);
    const bets = runBetsStandIn();
    const { runtime, logger, startedAtMs } = await startRealEngine(testChain(500, 'realtime-heartbeat'));

    await until(() => arrivals.length >= 5, 7_000);
    const first = arrivals[0];
    expect(first).toBeDefined();
    expect(Math.abs((first?.atMs ?? 0) - startedAtMs - 1_000)).toBeLessThanOrEqual(50);
    const gaps = arrivals.slice(1).map((arrival, index) => arrival.atMs - (arrivals[index]?.atMs ?? 0));
    const serverGaps = arrivals.slice(1).map((arrival, index) => arrival.serverTime - (arrivals[index]?.serverTime ?? 0));
    for (const gap of [...gaps, ...serverGaps]) {
      expect(Math.abs(gap - 1_000)).toBeLessThanOrEqual(50);
    }
    process.stdout.write(`[engine heartbeat] gaps between arrivals (ms): ${gaps.map((gap) => gap.toFixed(1)).join(', ')}; server time: ${serverGaps.join(', ')}\n`);

    // Meanwhile the engine ran rounds on its own, in real time, with the real loops.
    await until(() => bets.applied.filter((event) => event.type === 'engine.round_settled').length >= 2, 20_000);
    expect(runtime.stopReason).toBeNull();
    const events = await readEngineEvents(admin);
    expect(events.map((event) => event.seq)).toEqual(events.map((_, index) => index + 1));
    expect(logger.lines.filter((line) => line.level !== 'info')).toEqual([]);

    // Stopped: nothing more is written.
    await runtime.stop();
    expect(runtime.stopReason).toBe('STOPPED');
    const lengthAtStop = await admin.xlen(REDIS_STREAMS.engineEvents);
    const beatsAtStop = arrivals.length;
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    expect(await admin.xlen(REDIS_STREAMS.engineEvents)).toBe(lengthAtStop);
    expect(arrivals.length).toBe(beatsAtStop);
  }, 40_000);

  it('a bet and a cashout command written to the streams are read by the blocking reader and answered at once (D-036)', async () => {
    const bets = runBetsStandIn();
    const find = <T extends EngineEvent['type']>(type: T): Extract<EngineEvent, { type: T }> | undefined =>
      bets.applied.find((event): event is Extract<EngineEvent, { type: T }> => event.type === type);
    // A first round that runs long enough for a cashout: at least 5.00x, 800 ms on the fast curve.
    const { runtime } = await startRealEngine(chainWithFirstCrash((cents) => cents >= 500));
    await until(() => find('engine.round_opened') !== undefined, 2_000);
    const roundId = find('engine.round_opened')?.roundId ?? '';
    await writeBetsEvent(admin, betPlaced(roundId, 'b-1'));
    await until(() => find('engine.bet_registered') !== undefined, 2_000);
    await until(() => find('engine.round_started') !== undefined, 2_000);

    const sentAtMs = performance.now();
    await writeEngineCommand(admin, { type: 'gateway.cashout_requested', requestId: 'req-1', playerId: 'player-1', betId: 'b-1', gatewayReceivedAtMs: 1 });
    await until(async () => (await readEngineEvents(admin)).some((event) => event.type === 'engine.cashout_decided'), 2_000);
    const seenAfterMs = performance.now() - sentAtMs;
    const decision = (await readEngineEvents(admin)).find((event) => event.type === 'engine.cashout_decided');
    expect(decision).toMatchObject({ betId: 'b-1', kind: 'MANUAL', requestId: 'req-1', roundId });
    expect(decision?.multiplierCents).toBeGreaterThanOrEqual(100);
    expect(decision?.multiplierCents).toBeLessThan(500);
    // Written, decided, appended and read back by the test: far below the blocking time (1 000 ms).
    expect(seenAfterMs).toBeLessThan(250);
    process.stdout.write(`[engine cashout] command written -> decision read back by the test: ${seenAfterMs.toFixed(1)} ms\n`);

    await until(async () => (await admin.xpending(REDIS_STREAMS.engineCommands, ENGINE_CONSUMER_GROUP))[0] === 0, 2_000);
    expect(runtime.stopReason).toBeNull();
  }, 20_000);

  it('deposed while running in real time, the engine stops by itself at its next write', async () => {
    const { runtime } = await startRealEngine(testChain(500, 'realtime-deposed'));
    await until(async () => (await admin.xlen(REDIS_STREAMS.engineEvents)) >= 1, 2_000);
    await admin.set(REDIS_KEYS.engineEpoch, '2');
    const length = await admin.xlen(REDIS_STREAMS.engineEvents);
    const reason = await Promise.race([runtime.stopped, new Promise((resolve) => setTimeout(() => resolve('timeout'), 3_000))]);
    expect(reason).toBe('STALE_EPOCH');
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(await admin.xlen(REDIS_STREAMS.engineEvents)).toBe(length);
  }, 20_000);
});

describe('engine on Redis — real time, lost connections (PLAN J2-K3)', () => {
  it('the write connection is lost: the outcome of a write is unknown, the engine stops and writes nothing more', async () => {
    const { runtime, redis, logger } = await startRealEngine(testChain(500, 'realtime-write-lost'));
    await until(async () => (await admin.xlen(REDIS_STREAMS.engineEvents)) >= 1, 2_000);
    const before = { length: await admin.xlen(REDIS_STREAMS.engineEvents), cursor: await admin.get(REDIS_KEYS.engineEventCursor) };
    redis.disconnect();
    const reason = await Promise.race([runtime.stopped, new Promise((resolve) => setTimeout(() => resolve('timeout'), 3_000))]);
    expect(reason).toBe('WRITE_ERROR');
    expect(logger.lines.some((line) => line.event === 'engine_writer_stopped')).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect({ length: await admin.xlen(REDIS_STREAMS.engineEvents), cursor: await admin.get(REDIS_KEYS.engineEventCursor) }).toEqual(before);

    // Its successor, under a newer epoch, continues the numbering.
    const next = await startRealEngine(testChain(500, 'realtime-write-lost'), 2);
    expect(next.runtime.position).toMatchObject({ lastEventSeq: before.length, nextChainIndex: 1 });
    await until(async () => (await admin.xlen(REDIS_STREAMS.engineEvents)) > before.length, 2_000);
    const events = await readEngineEvents(admin);
    expect(events.map((event) => event.seq)).toEqual(events.map((_, index) => index + 1));
  }, 20_000);

  it('the blocking read connection is cut: the reader comes back by itself and no input is lost', async () => {
    const bets = runBetsStandIn();
    const { runtime, logger } = await startRealEngine(chainWithFirstCrash((cents) => cents >= 800));
    await until(() => bets.applied.some((event) => event.type === 'engine.round_opened'), 2_000);
    const roundId = bets.applied.find((event) => event.type === 'engine.round_opened')?.roundId ?? '';

    // Cut the connection of THIS engine that is waiting in a blocking read: found under the
    // connection name of the test, cut by its identifier, never by a name (D-088, rule 2).
    const clients = String(await admin.client('LIST')).split('\n');
    const blocked = clients.filter((line) => line.includes(` name=${IDENTITY.connectionName} `) && /\scmd=xreadgroup\s/.test(line));
    expect(blocked).toHaveLength(1);
    const id = /(?:^|\s)id=(\d+)/.exec(blocked[0] ?? '')?.[1] ?? '';
    await admin.client('KILL', 'ID', id);
    await writeBetsEvent(admin, betPlaced(roundId, 'b-after-cut'));

    await until(() => bets.applied.some((event) => 'betId' in event && event.betId === 'b-after-cut'), 3_000);
    expect(logger.lines.filter((line) => line.event === 'input_read_failed').length).toBeGreaterThanOrEqual(1);
    expect(runtime.stopReason).toBeNull();
    await until(async () => (await admin.xpending(REDIS_STREAMS.betsEvents, ENGINE_CONSUMER_GROUP))[0] === 0, 2_000);
  }, 20_000);
});

}); // engine on Redis / real time
