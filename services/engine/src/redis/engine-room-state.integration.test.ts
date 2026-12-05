import { randomUUID } from 'node:crypto';

import { REDIS_STREAMS, validate } from '@shivala/protocol';
import {
  BACKOFFICE_REDIS_PREFIX,
  engineEventSchema,
  GATEWAY_PRESENCE_KEY_PREFIX,
  gameStateBroadcastSchema,
  LAUNCH_TICKET_KEY_PREFIX,
  PLATFORM_REDIS_RIGHTS,
  ROOM_REDIS_PREFIX,
  roomEngineBroadcastSchema,
  SESSION_OWNER_KEY_PREFIX,
} from '@shivala/protocol/multi-operator';
import type { EngineEvent } from '@shivala/protocol/multi-operator';
import type { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createEngineCandidate } from '../engine-candidate.js';
import type { EngineCandidate } from '../engine-candidate.js';
import { createEngineRuntime } from '../engine-runtime.js';
import type { EngineRuntime } from '../engine-runtime.js';
import { engineRoom } from '../room.js';
import { createSequentialRoundIdSource } from '../round-ids.js';
import { createSystemScheduler } from '../scheduler.js';
import { pauseRequested, resumeRequested, roomConfigSnapshot, TEST_PUBLIC_SALT, testChain } from '../testing/fixtures.js';
import { ManualClock } from '../testing/manual-clock.js';
import { MemoryLogger } from '../testing/memory.js';
import { connectTestRedis, readStream, testRedisUrl } from '../testing/redis-harness.js';
import { connectEngineRedis } from './connection.js';
import { STREAM_PAYLOAD_FIELD } from './scripts.js';

/**
 * J6-K2 (D-121, D-125, and what Inès saw in J6-I4), against a real Redis, parallel pass.
 *
 * The engine runs under a REDIS ACCOUNT OF ITS OWN that can touch the names of its room only
 * (D-091 for a room, D-125): read and write its engine keys, its public state, its play state
 * and its streams; READ ONLY the configuration of the room; publish on the broadcast of the
 * room only. Nothing global, nothing of the platform (launch tickets, gateway presence,
 * back-office, sessions). Any access outside these rights is refused by Redis (`NOPERM`), and
 * the engine would stop: the test proves the engine never needs one.
 *
 * A room of its own per run; the ACL user is created for the file and deleted after it.
 */

const ROOM_ID = `k2-${randomUUID().slice(0, 8)}`;
const ROOM = engineRoom(ROOM_ID);
const N = ROOM.names;
const ACL_USER = `shivala-test-engine-${ROOM_ID}`;
const ACL_PASSWORD = randomUUID();
const chain = testChain(200, 'room-state-integration');

/** The rights of the engine account of one room (D-091 for a room). */
function engineAclRules(): string[] {
  const room = `${ROOM_REDIS_PREFIX}${ROOM_ID}:`;
  return [
    'reset',
    'on',
    `>${ACL_PASSWORD}`,
    '+@all',
    '-@dangerous',
    '-@admin',
    '+info',
    '+client|setname',
    '-script|flush',
    // Read and write: what the engine of the room owns or consumes (streams: group reads and acks).
    `~${room}engine:*`,
    `~${room}round:current`,
    `~${room}play-state`,
    `~${room}stream:*`,
    // Read only: the configuration of the room is the bets service's.
    `%R~${room}config:current`,
    `&${room}pubsub:broadcast`,
  ];
}

let admin: Redis;
const opened: Redis[] = [];

beforeAll(async () => {
  const setup = connectTestRedis();
  await setup.call('ACL', 'SETUSER', ACL_USER, ...engineAclRules());
  setup.disconnect();
});

afterAll(async () => {
  const cleanup = connectTestRedis();
  await cleanup.call('ACL', 'DELUSER', ACL_USER);
  cleanup.disconnect();
});

beforeEach(async () => {
  admin = connectTestRedis();
  opened.push(admin);
  await admin.flushdb();
});

afterEach(() => {
  for (const redis of opened.splice(0)) redis.disconnect();
});

/** A connection of the engine under the account of its room. */
async function connectRoomEngine(): Promise<Redis> {
  const url = new URL(testRedisUrl());
  url.username = ACL_USER;
  url.password = ACL_PASSWORD;
  const redis = await connectEngineRedis(url.toString(), { connectionName: `shivala-engine-test-${ROOM_ID}` });
  opened.push(redis);
  return redis;
}

async function subscribeBroadcast(): Promise<unknown[]> {
  const subscriber = connectTestRedis();
  opened.push(subscriber);
  const received: unknown[] = [];
  subscriber.on('message', (channel: string, message: string) => {
    if (channel === N.broadcast) received.push(JSON.parse(message));
  });
  await subscriber.subscribe(N.broadcast);
  return received;
}

async function events(): Promise<EngineEvent[]> {
  return (await readStream(admin, N.engineEvents)).map((record) => {
    const event = validate(engineEventSchema, JSON.parse(record.payload));
    if (!event.ok) throw new Error(`not an event of a room: ${event.error.map((issue) => issue.path).join(', ')}`);
    return event.value;
  });
}

async function playStateValue(): Promise<string | null> {
  const raw = await admin.get(N.playState ?? '');
  return raw === null ? null : (JSON.parse(raw) as { state: string }).state;
}

function closure(roundId: string, overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ type: 'bets.round_closed', eventId: `bets.round_closed:${roundId}`, roundId, roomId: ROOM_ID, emittedAtMs: 1_893_456_000_000, voided: false, ...overrides });
}

interface Engine {
  readonly runtime: EngineRuntime;
  readonly clock: ManualClock;
  readonly logger: MemoryLogger;
}

async function startEngine(engineEpoch: number): Promise<Engine> {
  const redis = await connectRoomEngine();
  const clock = new ManualClock();
  const logger = new MemoryLogger();
  const runtime = await createEngineRuntime({
    redis,
    engineEpoch,
    seedChain: chain,
    publicSalt: TEST_PUBLIC_SALT,
    clock,
    logger,
    roundIds: createSequentialRoundIdSource(`s${String(engineEpoch)}`),
    room: ROOM,
  });
  await runtime.startManual();
  return { runtime, clock, logger };
}

async function steps(engine: Engine, count: number, stepMs = 500): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    engine.clock.advance(stepMs);
    await engine.runtime.step();
  }
}

/** Stand-in for the bets service in room mode: the closure of every round that ended. */
async function closeEndedRounds(done: Set<string>): Promise<void> {
  for (const event of await events()) {
    if ((event.type === 'engine.round_crashed' || event.type === 'engine.round_voided') && !done.has(event.roundId)) {
      done.add(event.roundId);
      await admin.xadd(N.betsEvents, '*', STREAM_PAYLOAD_FIELD, closure(event.roundId, { voided: event.type === 'engine.round_voided' }));
    }
  }
}

describe('J6-K2 — the engine of a room under the Redis rights of its room (D-091, D-125)', () => {
  it('the account is really restricted: it cannot write the configuration, nor any name of the platform, nor a global name', async () => {
    const engineRedis = await connectRoomEngine();
    const refused = async (attempt: Promise<unknown>): Promise<string> => {
      try {
        await attempt;
        return 'ALLOWED';
      } catch (error) {
        return error instanceof Error && error.message.startsWith('NOPERM') ? 'NOPERM' : 'OTHER';
      }
    };
    expect(await refused(engineRedis.set(N.config, '{}'))).toBe('NOPERM');
    expect(await refused(engineRedis.set(`${LAUNCH_TICKET_KEY_PREFIX}${'0'.repeat(64)}`, '{}'))).toBe('NOPERM');
    expect(await refused(engineRedis.get(`${GATEWAY_PRESENCE_KEY_PREFIX}gw-1`))).toBe('NOPERM');
    expect(await refused(engineRedis.get(`${BACKOFFICE_REDIS_PREFIX}request:u:r`))).toBe('NOPERM');
    expect(await refused(engineRedis.get(`${SESSION_OWNER_KEY_PREFIX}demo-xof:p-1`))).toBe('NOPERM');
    expect(await refused(engineRedis.xadd(REDIS_STREAMS.engineEvents, '*', 'payload', '{}'))).toBe('NOPERM');
    expect(await refused(engineRedis.flushdb())).toBe('NOPERM');
    // The platform families have no engine among their writers or readers (D-125).
    for (const family of Object.values(PLATFORM_REDIS_RIGHTS)) {
      expect([...family.writers, ...family.readers]).not.toContain('engine');
    }
  });

  it('rounds, pause, failure, resume: game.state ROOM announces each state, every message is in the contract, and the engine never needs a right it lacks', async () => {
    await admin.set(N.config, JSON.stringify(roomConfigSnapshot({}, 1, ROOM_ID)));
    const received = await subscribeBroadcast();
    const closed = new Set<string>();
    const first = await startEngine(1);
    for (let i = 0; i < 400 && !(await events()).some((event) => event.type === 'engine.round_settled'); i += 1) {
      await steps(first, 1);
      await closeEndedRounds(closed);
    }
    await admin.xadd(N.engineCommands, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(pauseRequested('pause-1', { roomId: ROOM_ID })));
    for (let i = 0; i < 400 && (await playStateValue()) !== 'PAUSED'; i += 1) {
      await steps(first, 1);
      await closeEndedRounds(closed);
    }
    expect(await playStateValue()).toBe('PAUSED');
    await first.runtime.stop();

    // The successor starts in the paused room: it writes no new state and announces nothing.
    const second = await startEngine(2);
    await steps(second, 10);
    await admin.xadd(N.engineCommands, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(resumeRequested('resume-1', { roomId: ROOM_ID })));
    await steps(second, 2);
    expect(await playStateValue()).toBe('OPEN');
    expect(second.runtime.status).toMatchObject({ phase: 'BETTING', playState: 'OPEN' });
    await second.runtime.stop();
    await new Promise((resolve) => setTimeout(resolve, 200));

    for (const engine of [first, second]) {
      expect(engine.logger.lines.filter((line) => line.level === 'error')).toEqual([]);
    }
    for (const envelope of received) {
      expect(validate(roomEngineBroadcastSchema, envelope).ok).toBe(true);
    }
    const announced = received.flatMap((envelope) => (validate(gameStateBroadcastSchema, envelope).ok ? [(envelope as { message: { state: string; sinceMs: number } }).message] : []));
    expect(announced.map((message) => message.state)).toEqual(['OPEN', 'PAUSE_REQUESTED', 'PAUSED', 'OPEN']);
    // Same sinceMs as the key, for the last write.
    const key = JSON.parse((await admin.get(N.playState ?? '')) ?? 'null') as { sinceMs: number };
    expect(announced.at(-1)?.sinceMs).toBe(key.sinceMs);
  }, 60_000);
});

describe('J6-K2 — PAUSE_REQUESTED -> PAUSED: what triggers it (seen by Inès in J6-I4)', () => {
  it('the round asked to pause waits for ITS closure by the bets service of the room; nothing else moves it to PAUSED', async () => {
    await admin.set(N.config, JSON.stringify(roomConfigSnapshot({}, 1, ROOM_ID)));
    const engine = await startEngine(1);
    const roundId = engine.runtime.status.roundId ?? '';
    await admin.xadd(N.engineCommands, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(pauseRequested('pause-1', { roomId: ROOM_ID })));
    await steps(engine, 1);
    expect(await playStateValue()).toBe('PAUSE_REQUESTED');

    // Ten minutes without any closure: the round has crashed long ago, the room stays PAUSE_REQUESTED.
    await steps(engine, 1_200);
    expect(engine.runtime.status).toMatchObject({ phase: 'CRASHED', roundId, playState: 'PAUSE_REQUESTED' });

    // Closures that are not the one awaited: nothing changes.
    await admin.xadd(REDIS_STREAMS.betsEvents, '*', STREAM_PAYLOAD_FIELD, JSON.stringify({ type: 'bets.round_closed', eventId: `bets.round_closed:${roundId}`, roundId, emittedAtMs: 1_893_456_000_000, voided: false }));
    const { roomId: _omitted, ...withoutRoom } = JSON.parse(closure(roundId)) as Record<string, unknown>;
    await admin.xadd(N.betsEvents, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(withoutRoom));
    await admin.xadd(N.betsEvents, '*', STREAM_PAYLOAD_FIELD, closure(roundId, { roomId: 'main' }));
    await admin.xadd(N.betsEvents, '*', STREAM_PAYLOAD_FIELD, closure(roundId, { voided: true }));
    await admin.xadd(N.betsEvents, '*', STREAM_PAYLOAD_FIELD, closure('another-round'));
    await steps(engine, 20);
    expect(engine.runtime.status).toMatchObject({ phase: 'CRASHED', playState: 'PAUSE_REQUESTED' });
    expect(await playStateValue()).toBe('PAUSE_REQUESTED');
    expect(engine.logger.lines.filter((line) => line.event === 'input_rejected')).toHaveLength(2);
    expect(engine.logger.lines.filter((line) => line.event === 'round_closed_ignored')).toHaveLength(2);

    // The closure of the bets service of the room: PAUSED at once, in the same batch as the settlement.
    await admin.xadd(N.betsEvents, '*', STREAM_PAYLOAD_FIELD, closure(roundId));
    await steps(engine, 1);
    expect(engine.runtime.status).toMatchObject({ phase: 'PAUSED', playState: 'PAUSED', roundId: null });
    expect(await playStateValue()).toBe('PAUSED');
    expect((await events()).at(-1)).toMatchObject({ type: 'engine.round_settled', roundId, roomId: ROOM_ID });
    await engine.runtime.stop();
  }, 60_000);
});

describe('J6-K2 — an engine of a room without the configuration of its room (seen by Inès in J6-I4)', () => {
  let candidate: EngineCandidate | null = null;

  afterEach(async () => {
    await candidate?.stop();
    candidate = null;
  });

  it('waits: no lock, no epoch, no round, a clear warning; plays as soon as the bets service publishes it', async () => {
    const logger = new MemoryLogger();
    candidate = createEngineCandidate({
      redis: await connectRoomEngine(),
      seedChain: chain,
      publicSalt: TEST_PUBLIC_SALT,
      scheduler: createSystemScheduler(),
      logger,
      room: ROOM,
      lockLifeMs: 1_000,
      lockRenewIntervalMs: 200,
      lockAcquireIntervalMs: 100,
    });
    candidate.start();
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect([candidate.role, candidate.engineEpoch, candidate.runtime, candidate.holdsLock]).toEqual(['STANDBY', null, null, false]);
    expect(await admin.exists(N.engineActiveLock, N.engineEpoch, N.engineEvents, N.playState ?? '')).toBe(0);
    expect(logger.lines.filter((line) => line.event === 'standby_without_game_config')).toEqual([
      {
        level: 'warn',
        event: 'standby_without_game_config',
        context: expect.objectContaining({ roomId: ROOM_ID, reason: 'MISSING', configKey: N.config, expectedEvent: 'bets.room_config_published' }) as unknown,
      },
    ]);

    await admin.set(N.config, JSON.stringify(roomConfigSnapshot({}, 1, ROOM_ID)));
    expect(await candidate.active).not.toBeNull();
    expect([candidate.role, candidate.engineEpoch]).toEqual(['ACTIVE', 1]);
    expect(logger.lines.find((line) => line.event === 'standby_game_config_found')?.context).toMatchObject({ roomId: ROOM_ID, configKey: N.config });
    expect(logger.lines.filter((line) => line.level === 'error')).toEqual([]);
  }, 30_000);
});
