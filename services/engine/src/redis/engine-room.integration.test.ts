import { randomUUID } from 'node:crypto';

import { REDIS_KEYS, REDIS_STREAMS, TEST_ROOM_GAME_CONFIG } from '@shivala/protocol';
import { engineEventSchema, roomPlayStateSchema } from '@shivala/protocol/multi-operator';
import type { EngineEvent } from '@shivala/protocol/multi-operator';
import { validate } from '@shivala/protocol';
import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createEngineRuntime } from '../engine-runtime.js';
import type { EngineRuntime } from '../engine-runtime.js';
import { engineRoom } from '../room.js';
import { createSequentialRoundIdSource } from '../round-ids.js';
import { pauseRequested, resumeRequested, roomConfigSnapshot, TEST_PUBLIC_SALT, testChain } from '../testing/fixtures.js';
import { ManualClock } from '../testing/manual-clock.js';
import { MemoryLogger } from '../testing/memory.js';
import { connectTestEngineRedis, connectTestRedis, createTestEngineIdentity, readStream } from '../testing/redis-harness.js';
import { ENGINE_CONSUMER_GROUP, STREAM_PAYLOAD_FIELD } from './scripts.js';

/**
 * J6-K1 against a real Redis (`npm run test:integration`, parallel pass): the engine of a room
 * reads and writes the names of ITS room only, is paused and resumed by durable commands, and
 * the engine that takes over after a failure stays paused. A room of its own per run
 * (`k1-<random>`): nothing here is seen by another test file, Pub/Sub included.
 */

const IDENTITY = createTestEngineIdentity();
const ROOM_ID = `k1-${randomUUID().slice(0, 8)}`;
const ROOM = engineRoom(ROOM_ID);
const N = ROOM.names;
const chain = testChain(200, 'room-integration');

let admin: Redis;
const opened: Redis[] = [];

beforeEach(async () => {
  admin = connectTestRedis();
  opened.push(admin);
  await admin.flushdb();
  await admin.set(N.config, JSON.stringify(roomConfigSnapshot({}, 1, ROOM_ID)));
});

afterEach(() => {
  for (const redis of opened.splice(0)) redis.disconnect();
});

interface Engine {
  readonly runtime: EngineRuntime;
  readonly clock: ManualClock;
  readonly redis: Redis;
}

async function startEngine(engineEpoch: number, wallOriginMs: number): Promise<Engine> {
  const redis = await connectTestEngineRedis(IDENTITY);
  opened.push(redis);
  const clock = new ManualClock({ wallOriginMs });
  const runtime = await createEngineRuntime({
    redis,
    engineEpoch,
    seedChain: chain,
    publicSalt: TEST_PUBLIC_SALT,
    clock,
    logger: new MemoryLogger(),
    roundIds: createSequentialRoundIdSource(`e${String(engineEpoch)}`),
    room: ROOM,
  });
  await runtime.startManual();
  return { runtime, clock, redis };
}

async function events(): Promise<EngineEvent[]> {
  return (await readStream(admin, N.engineEvents)).map((record) => {
    const event = validate(engineEventSchema, JSON.parse(record.payload));
    if (!event.ok) throw new Error(`not an event of a room: ${event.error.map((issue) => issue.path).join(', ')}`);
    return event.value;
  });
}

async function playState(): Promise<unknown> {
  const raw = await admin.get(N.playState ?? '');
  return raw === null ? null : JSON.parse(raw);
}

const closed = new Set<string>();

/** Stand-in for the bets service of the room: closes every round that ended. */
async function closeRounds(): Promise<void> {
  for (const event of await events()) {
    if ((event.type === 'engine.round_crashed' || event.type === 'engine.round_voided') && !closed.has(event.roundId)) {
      closed.add(event.roundId);
      const closure = { type: 'bets.round_closed', eventId: `bets.round_closed:${event.roundId}`, roundId: event.roundId, roomId: ROOM_ID, emittedAtMs: event.emittedAtMs, voided: event.type === 'engine.round_voided' };
      await admin.xadd(N.betsEvents, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(closure));
    }
  }
}

async function runUntil(engine: Engine, done: () => Promise<boolean>, stepMs = 500, maxSteps = 2_000): Promise<void> {
  for (let i = 0; i < maxSteps; i += 1) {
    if (await done()) return;
    engine.clock.advance(stepMs);
    await engine.runtime.step();
    await closeRounds();
  }
  throw new Error('runUntil: condition never met');
}

describe('J6-K1 — the engine of a room on a real Redis', () => {
  it('pause, failure, the successor stays paused; resume opens the next round at the next chain index; nothing global is touched', async () => {
    const first = await startEngine(1, 1_893_456_000_000);
    await runUntil(first, async () => (await events()).filter((event) => event.type === 'engine.round_settled').length >= 1);
    expect(await playState()).toMatchObject({ roomId: ROOM_ID, state: 'OPEN', requestId: null });
    expect(validate(roomPlayStateSchema, await playState()).ok).toBe(true);

    await admin.xadd(N.engineCommands, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(pauseRequested('pause-1', { roomId: ROOM_ID })));
    await first.runtime.step();
    expect(await playState()).toMatchObject({ state: 'PAUSE_REQUESTED', requestId: 'pause-1' });
    expect((await admin.xpending(N.engineCommands, ENGINE_CONSUMER_GROUP))[0]).toBe(0);
    // The same command written twice: one effect.
    await admin.xadd(N.engineCommands, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(pauseRequested('pause-1', { roomId: ROOM_ID })));
    await runUntil(first, async () => ((await playState()) as { state?: string } | null)?.state === 'PAUSED');
    expect(first.runtime.status).toMatchObject({ phase: 'PAUSED', playState: 'PAUSED', roomId: ROOM_ID });
    const atPause = await events();
    expect(atPause.at(-1)?.type).toBe('engine.round_settled');
    const lastIndex = Math.max(...atPause.flatMap((event) => (event.type === 'engine.round_opened' ? [event.chainIndex] : [])));
    for (const event of atPause) expect(event.roomId).toBe(ROOM_ID);

    // The active engine dies (its connection cut, never called again).
    const wall = first.clock.wallClockMs();
    first.redis.disconnect();
    const second = await startEngine(2, wall + 3_000);
    expect(second.runtime.status).toMatchObject({ phase: 'PAUSED', playState: 'PAUSED', roundId: null });
    for (let i = 0; i < 20; i += 1) {
      second.clock.advance(5_000);
      await second.runtime.step();
    }
    expect(await events()).toHaveLength(atPause.length);
    expect(await playState()).toMatchObject({ state: 'PAUSED', requestId: 'pause-1' });

    await admin.xadd(N.engineCommands, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(resumeRequested('resume-1', { roomId: ROOM_ID })));
    await second.runtime.step();
    expect(await playState()).toMatchObject({ state: 'OPEN', requestId: 'resume-1' });
    const reopened = (await events()).at(-1);
    expect(reopened).toMatchObject({ type: 'engine.round_opened', chainIndex: lastIndex + 1, engineEpoch: 2, seq: (atPause.at(-1)?.seq ?? 0) + 1, roomId: ROOM_ID });
    expect(reopened?.type === 'engine.round_opened' ? Object.keys(reopened.config).sort() : []).toEqual(Object.keys(TEST_ROOM_GAME_CONFIG).sort());
    const snapshot: unknown = JSON.parse((await admin.get(N.roundSnapshot)) ?? 'null');
    expect(snapshot).toMatchObject({ state: 'BETTING', roomId: ROOM_ID, publicConfig: { growthRatePerMs: TEST_ROOM_GAME_CONFIG.growthRatePerMs } });

    // Not one global name was written: the services of the single-operator contract are untouched.
    const globals = [REDIS_KEYS.engineEpoch, REDIS_KEYS.engineEventCursor, REDIS_KEYS.chainCursor, REDIS_KEYS.roundSnapshot, REDIS_STREAMS.engineEvents, REDIS_STREAMS.betsEvents, REDIS_STREAMS.engineCommands];
    expect(await admin.exists(...globals)).toBe(0);
    await second.runtime.stop();
  }, 60_000);
});
