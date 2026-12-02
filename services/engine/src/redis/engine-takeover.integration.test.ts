import { verifyRound } from '@shivala/fairness';
import type { SeedChain } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import { broadcastEnvelopeSchema, publicRoundSnapshotSchema, REDIS_KEYS, REDIS_STREAMS, serverMessageSchema, TEST_GAME_CONFIG, validate } from '@shivala/protocol';
import type { EngineEvent, ServerMessage } from '@shivala/protocol';
import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createEngineRuntime } from '../engine-runtime.js';
import type { EngineRuntime } from '../engine-runtime.js';
import { createSequentialRoundIdSource } from '../round-ids.js';
import { EngineStartupError } from '../seed-source.js';
import { betPlaced, configSnapshot, TEST_PUBLIC_SALT, testChain } from '../testing/fixtures.js';
import { ManualClock } from '../testing/manual-clock.js';
import { MemoryLogger } from '../testing/memory.js';
import {
  BetsStandIn,
  BroadcastListener,
  connectTestEngineRedis,
  connectTestRedis,
  createTestEngineIdentity,
  driveRedisRounds,
  publishGameConfig,
  readEngineEvents,
  readStream,
  writeBetsEvent,
  writeEngineCommand,
} from '../testing/redis-harness.js';
import { takeoverChain } from '../testing/takeover.js';
import type { LeftState } from '../testing/takeover.js';
import { ENGINE_CONSUMER_GROUP, ENGINE_CONSUMER_NAME } from './scripts.js';

/**
 * PLAN J3-K1, the takeover against a real Redis (`npm run test:integration`, parallel pass;
 * SPEC §8 "Pannes"; D-037, D-059 E-4, D-086 point 3; EC-52, EC-53).
 *
 * An engine is "killed" the way a SIGKILL kills it as far as Redis can tell: its connection is
 * cut, nothing it had not written is written, and it is never called again. Its successor is
 * the assembled engine, started by `createEngineRuntime` under a newer epoch, exactly as the
 * tester's processes start it. The clock is manual: no waiting. The same scenarios with real
 * processes, the real bets service and the money are the tester's
 * (`tests/src/integration/service-crashes.integration.test.ts`).
 */

const IDENTITY = createTestEngineIdentity();
const BETTING_MS = TEST_GAME_CONFIG.bettingDurationMs;
const CRASHED_MS = TEST_GAME_CONFIG.crashedDurationMs;
const broadcastSchema = broadcastEnvelopeSchema(serverMessageSchema);

let admin: Redis;
let listener: BroadcastListener;
const opened: Redis[] = [];

beforeEach(async () => {
  admin = connectTestRedis();
  opened.push(admin);
  await admin.flushdb();
  await publishGameConfig(admin, configSnapshot());
  listener = await BroadcastListener.open(IDENTITY.channel);
});

afterEach(async () => {
  await listener.close();
  for (const redis of opened.splice(0)) redis.disconnect();
});

interface Engine {
  readonly runtime: EngineRuntime;
  readonly clock: ManualClock;
  readonly redis: Redis;
  readonly logger: MemoryLogger;
}

let lastWallMs = 1_893_456_000_000;

/** Builds an engine under `engineEpoch` (the epoch is taken, the position read); starts it unless told not to. */
async function startEngine(engineEpoch: number, chain: SeedChain, options: { readonly start?: boolean; readonly laterMs?: number } = {}): Promise<Engine> {
  const redis = await connectTestEngineRedis(IDENTITY);
  opened.push(redis);
  // A new process: its monotonic clock starts again, the wall clock goes on.
  const clock = new ManualClock({ wallOriginMs: lastWallMs + (options.laterMs ?? 1_200) });
  const logger = new MemoryLogger();
  const runtime = await createEngineRuntime({
    redis,
    engineEpoch,
    seedChain: chain,
    publicSalt: TEST_PUBLIC_SALT,
    clock,
    logger,
    roundIds: createSequentialRoundIdSource(`e${String(engineEpoch)}`),
  });
  const engine = { runtime, clock, redis, logger };
  if (options.start !== false) await runtime.startManual();
  return engine;
}

/** SIGKILL, seen from Redis: the connection is gone, and the engine is never called again. */
function kill(engine: Engine): void {
  lastWallMs = engine.clock.wallClockMs();
  engine.redis.disconnect();
}

async function step(engine: Engine, deltaMs: number): Promise<void> {
  engine.clock.advance(deltaMs);
  await engine.runtime.step();
}

interface Scene {
  readonly chain: SeedChain;
  readonly bets: BetsStandIn;
  /** The round the first engine leaves unfinished (chain index 1). */
  readonly roundId: string;
  /** Everything the first engine wrote. */
  readonly before: readonly EngineEvent[];
}

/**
 * A first engine (epoch 1) plays one whole round, then a second one up to `left` with two
 * bets; from `RUNNING` on, `b-1` is cashed out before the stop. Then it is killed.
 */
async function leaveRoundIn(left: LeftState): Promise<Scene> {
  lastWallMs = 1_893_456_000_000;
  const chain = takeoverChain();
  const first = await startEngine(1, chain, { laterMs: 0 });
  const bets = new BetsStandIn(admin);
  await driveRedisRounds({ runtime: first.runtime, clock: first.clock, bets, stepMs: 100, rounds: 1 });
  const roundId = first.runtime.status.roundId ?? '';
  await writeBetsEvent(admin, betPlaced(roundId, 'b-1'));
  await writeBetsEvent(admin, betPlaced(roundId, 'b-2', { playerId: 'player-2', slot: 2 }));
  await step(first, 100);
  if (left !== 'BETTING') {
    await step(first, BETTING_MS + 100);
    await writeEngineCommand(admin, { type: 'gateway.cashout_requested', requestId: 'req-before-stop', playerId: 'player-1', betId: 'b-1', gatewayReceivedAtMs: 1 });
    await step(first, 100);
    if (left === 'VOIDED') await first.runtime.abortRound();
    if (left === 'CRASHED') {
      while (first.runtime.status.phase === 'RUNNING') await step(first, 100);
    }
  }
  expect(first.runtime.stopReason).toBeNull();
  kill(first);
  // The bets service goes on: it applies what the dead engine wrote (and closes a round that ended).
  await bets.pump();
  return { chain, bets, roundId, before: await readEngineEvents(admin) };
}

function eventsOf<T extends EngineEvent['type']>(events: readonly EngineEvent[], type: T): Extract<EngineEvent, { type: T }>[] {
  return events.filter((event): event is Extract<EngineEvent, { type: T }> => event.type === type);
}

async function broadcasts(): Promise<ServerMessage[]> {
  await listener.sync(admin);
  return listener.messages.flatMap((raw) => {
    const envelope = validate(broadcastSchema, JSON.parse(raw));
    return envelope.ok ? [envelope.value.message] : [];
  });
}

/** Everything the engine can write to, as it stands: used to prove that nothing moved. */
async function durableState(): Promise<Record<string, unknown>> {
  return {
    events: await readStream(admin, REDIS_STREAMS.engineEvents),
    eventCursor: await admin.get(REDIS_KEYS.engineEventCursor),
    chainCursor: await admin.get(REDIS_KEYS.chainCursor),
    snapshot: await admin.get(REDIS_KEYS.roundSnapshot),
    keys: (await admin.keys('*')).sort(),
  };
}

/** Every value Redis holds, as one text: keys, strings, and the entries of the three streams. */
async function everythingInRedis(): Promise<string> {
  const parts: string[] = [];
  for (const key of (await admin.keys('*')).sort()) {
    const type = await admin.type(key);
    parts.push(key, type === 'string' ? ((await admin.get(key)) ?? '') : JSON.stringify(await admin.xrange(key, '-', '+')));
  }
  return parts.join('\n');
}

/** No round is ever opened while another one is not settled; seq and chain indexes have no gap. */
function expectOneSequence(events: readonly EngineEvent[]): void {
  expect(events.map((event) => event.seq)).toEqual(events.map((_, index) => index + 1));
  const epochs = events.map((event) => event.engineEpoch);
  expect([...epochs].sort((a, b) => a - b)).toEqual(epochs);
  expect(eventsOf(events, 'engine.round_opened').map((event) => event.chainIndex)).toEqual(eventsOf(events, 'engine.round_opened').map((_, index) => index));
  let open: string | null = null;
  for (const event of events) {
    if (event.type === 'engine.round_opened') {
      expect(open, `round ${event.roundId} opened while ${String(open)} is not settled`).toBeNull();
      open = event.roundId;
    } else if (event.type === 'engine.round_settled') {
      expect(event.roundId).toBe(open);
      open = null;
    }
  }
}

describe('engine killed in BETTING or RUNNING, a new engine under the next epoch (SPEC §8, EC-52)', () => {
  it.each(['BETTING', 'RUNNING'] as const)('killed in %s: the first write of the new engine voids the round — durable event, public state and announcement together — and reveals its seed, which verifies', async (left) => {
    const { chain, roundId, before } = await leaveRoundIn(left);
    expect(JSON.parse((await admin.get(REDIS_KEYS.roundSnapshot)) ?? 'null')).toMatchObject({ roundId, state: left });
    const messagesBefore = (await broadcasts()).length;

    const second = await startEngine(2, chain);
    expect(second.runtime.position).toMatchObject({ engineEpoch: 2, lastEventSeq: before.length, nextChainIndex: 2, interruptedRound: { left, opened: { roundId, chainIndex: 1 } } });
    const events = await readEngineEvents(admin);
    expect(events.slice(0, before.length)).toEqual(before);
    expect(events.slice(before.length)).toMatchObject([
      { type: 'engine.round_voided', roundId, seq: before.length + 1, engineEpoch: 2, reason: 'ENGINE_FAILOVER', voidedInState: left, seed: chain.seedAt(1) },
    ]);
    const snapshot = validate(publicRoundSnapshotSchema, JSON.parse((await admin.get(REDIS_KEYS.roundSnapshot)) ?? 'null'));
    expect(snapshot.ok && snapshot.value).toMatchObject({ roundId, state: 'SETTLED', voided: true, seed: chain.seedAt(1) });
    expect((await broadcasts()).slice(messagesBefore)).toMatchObject([{ type: 'round.voided', roundId, reason: 'ENGINE_FAILOVER', voidedInState: left, seed: chain.seedAt(1) }]);
    // The chain cursor did not move: no seed was taken for anything else.
    expect(JSON.parse((await admin.get(REDIS_KEYS.chainCursor)) ?? 'null')).toMatchObject({ chainIndex: 1, roundId });

    const voided = eventsOf(events, 'engine.round_voided').at(-1);
    const openedEvent = eventsOf(events, 'engine.round_opened').at(-1);
    if (voided === undefined || openedEvent === undefined) throw new Error('missing events');
    const verification = verifyRound(
      { seed: voided.seed, previousSeed: openedEvent.seedHash, publicSalt: TEST_PUBLIC_SALT, houseEdgeBps: openedEvent.config.houseEdgeBps, maxMultiplierCents: openedEvent.config.maxMultiplierCents, claimedCrashPointCents: voided.crashPointCents },
      nodeHashProvider,
    );
    expect(verification.verdict).toBe('VERIFIED');
  });

  it.each(['BETTING', 'RUNNING'] as const)('killed in %s: the round is settled once the bets service closed it, the next round opens at the next chain index, and never two rounds are open', async (left) => {
    const { chain, bets, roundId, before } = await leaveRoundIn(left);
    const second = await startEngine(2, chain);
    await step(second, 100);
    expect((await readEngineEvents(admin)).slice(before.length).map((event) => event.type)).toEqual(['engine.round_voided']);

    expect((await bets.pump()).map((event) => event.type)).toEqual(['engine.round_voided']);
    await step(second, 100);
    const events = await readEngineEvents(admin);
    expect(events.slice(before.length + 1)).toMatchObject([
      { type: 'engine.round_settled', roundId, voided: true, engineEpoch: 2 },
      { type: 'engine.round_opened', chainIndex: 2, seedHash: chain.seedAt(1), engineEpoch: 2 },
    ]);
    expectOneSequence(events);
    expect(JSON.parse((await admin.get(REDIS_KEYS.chainCursor)) ?? 'null')).toMatchObject({ chainIndex: 2 });
    expect(JSON.parse((await admin.get(REDIS_KEYS.roundSnapshot)) ?? 'null')).toMatchObject({ state: 'BETTING' });

    // The new engine plays on: two more rounds, crashed and settled as usual.
    await bets.pump();
    await driveRedisRounds({ runtime: second.runtime, clock: second.clock, bets, stepMs: 100, rounds: 2 });
    const later = await readEngineEvents(admin);
    expectOneSequence(later);
    expect(eventsOf(later, 'engine.round_voided')).toHaveLength(1);
    expect(eventsOf(later, 'engine.round_opened').map((event) => event.chainIndex)).toEqual([0, 1, 2, 3, 4]);
  });

  it('killed in RUNNING: a cashout decision written before the kill stands; the inputs the dead engine left unanswered are read again, refused and acknowledged', async () => {
    const { chain, bets, roundId, before } = await leaveRoundIn('RUNNING');
    const decided = eventsOf(before, 'engine.cashout_decided');
    expect(decided).toMatchObject([{ roundId, betId: 'b-1', kind: 'MANUAL', requestId: 'req-before-stop', engineEpoch: 1 }]);

    // Delivered to the dead engine and never acknowledged: a bet and a cashout request...
    await writeBetsEvent(admin, betPlaced(roundId, 'b-delivered'));
    await writeEngineCommand(admin, { type: 'gateway.cashout_requested', requestId: 'req-delivered', playerId: 'player-2', betId: 'b-2', gatewayReceivedAtMs: 1 });
    await admin.xreadgroup('GROUP', ENGINE_CONSUMER_GROUP, ENGINE_CONSUMER_NAME, 'COUNT', 10, 'STREAMS', REDIS_STREAMS.betsEvents, REDIS_STREAMS.engineCommands, '>', '>');
    expect((await admin.xpending(REDIS_STREAMS.betsEvents, ENGINE_CONSUMER_GROUP))[0]).toBe(1);
    expect((await admin.xpending(REDIS_STREAMS.engineCommands, ENGINE_CONSUMER_GROUP))[0]).toBe(1);
    // ... and written after its death, never read at all.
    await writeBetsEvent(admin, betPlaced(roundId, 'b-unread'));

    const second = await startEngine(2, chain);
    const messagesBefore = (await broadcasts()).length;
    await step(second, 50);
    const answers = (await readEngineEvents(admin)).slice(before.length);
    // The invalidation comes FIRST (D-059 E-4), then one refusal per bet.
    expect(answers).toMatchObject([
      { type: 'engine.round_voided', roundId },
      { type: 'engine.bet_refused', betId: 'b-delivered', roundId, code: 'BETTING_CLOSED' },
      { type: 'engine.bet_refused', betId: 'b-unread', roundId, code: 'BETTING_CLOSED' },
    ]);
    expect((await broadcasts()).slice(messagesBefore)).toEqual([{ type: 'bet.cashout_rejected', betId: 'b-2', requestId: 'req-delivered', code: 'ROUND_NOT_RUNNING' }]);
    expect((await admin.xpending(REDIS_STREAMS.betsEvents, ENGINE_CONSUMER_GROUP))[0]).toBe(0);
    expect((await admin.xpending(REDIS_STREAMS.engineCommands, ENGINE_CONSUMER_GROUP))[0]).toBe(0);

    await bets.pump();
    await driveRedisRounds({ runtime: second.runtime, clock: second.clock, bets, stepMs: 100, rounds: 2 });
    const events = await readEngineEvents(admin);
    // One decision for the interrupted round, the one written before the kill: nothing added, nothing repeated.
    expect(eventsOf(events, 'engine.cashout_decided').filter((event) => event.roundId === roundId)).toEqual(decided);
    expect(eventsOf(events, 'engine.round_crashed').filter((event) => event.roundId === roundId)).toEqual([]);
    expectOneSequence(events);
  });
});

describe('engine killed once the outcome is written: the round is settled, never voided (D-037, EC-53)', () => {
  it('killed in CRASHED: nothing is written at start; the closure of the bets service and what is left of the display time settle the round', async () => {
    const { chain, bets, roundId, before } = await leaveRoundIn('CRASHED');
    const state = await durableState();
    const second = await startEngine(2, chain, { laterMs: 1_000 });
    expect(second.runtime.position).toMatchObject({ interruptedRound: { left: 'CRASHED', opened: { roundId }, crashed: { roundId, seed: chain.seedAt(1) } } });
    expect(await durableState()).toEqual(state);
    expect(second.runtime.status).toMatchObject({ phase: 'CRASHED', roundId });

    // `bets.round_closed` was written while no engine was alive: it is read now. The round stays
    // CRASHED until `crashedDurationMs` has passed since the crash (1 000 ms went by already).
    await step(second, CRASHED_MS - 1_200);
    expect((await readEngineEvents(admin)).length).toBe(before.length);
    await step(second, 400);
    const events = await readEngineEvents(admin);
    expect(events.slice(before.length)).toMatchObject([
      { type: 'engine.round_settled', roundId, voided: false, engineEpoch: 2 },
      { type: 'engine.round_opened', chainIndex: 2, seedHash: chain.seedAt(1) },
    ]);
    expect(eventsOf(events, 'engine.round_voided')).toEqual([]);
    expectOneSequence(events);
    await driveRedisRounds({ runtime: second.runtime, clock: second.clock, bets, stepMs: 100, rounds: 1 });
    expectOneSequence(await readEngineEvents(admin));
  });

  it('killed after it voided the round itself, before the settlement: no second invalidation, the round is settled as voided', async () => {
    const { chain, bets, roundId, before } = await leaveRoundIn('VOIDED');
    expect(eventsOf(before, 'engine.round_voided')).toMatchObject([{ roundId, reason: 'ENGINE_ABORT', voidedInState: 'RUNNING', engineEpoch: 1 }]);
    const second = await startEngine(2, chain);
    expect(second.runtime.position).toMatchObject({ interruptedRound: { left: 'VOIDED', opened: { roundId } } });
    await step(second, 100);
    const events = await readEngineEvents(admin);
    expect(events.slice(before.length)).toMatchObject([
      { type: 'engine.round_settled', roundId, voided: true, engineEpoch: 2 },
      { type: 'engine.round_opened', chainIndex: 2 },
    ]);
    expect(eventsOf(events, 'engine.round_voided')).toHaveLength(1);
    expectOneSequence(events);
    await driveRedisRounds({ runtime: second.runtime, clock: second.clock, bets, stepMs: 100, rounds: 1 });
  });
});

describe('the takeover is idempotent: an engine killed DURING its takeover, then another one (PLAN J3-K1)', () => {
  it.each(['BETTING', 'RUNNING'] as const)('killed in %s; the second engine is killed before its first write, the third right after the invalidation, the fourth after the settlement: one invalidation, one settlement, no seed skipped or reused', async (left) => {
    const { chain, bets, roundId, before } = await leaveRoundIn(left);

    // Second engine: epoch taken, position read, killed before it wrote anything.
    const second = await startEngine(2, chain, { start: false });
    expect(second.runtime.position.interruptedRound).toMatchObject({ left });
    kill(second);
    expect((await readEngineEvents(admin)).length).toBe(before.length);

    // Third engine: finds the round exactly as the second did, voids it, and is killed.
    const third = await startEngine(3, chain);
    expect(third.runtime.position.interruptedRound).toEqual(second.runtime.position.interruptedRound);
    kill(third);
    const afterVoid = await readEngineEvents(admin);
    expect(afterVoid.slice(before.length)).toMatchObject([{ type: 'engine.round_voided', roundId, engineEpoch: 3, voidedInState: left }]);

    // Fourth engine: the round is voided already. It voids nothing; it settles it once closed.
    const fourth = await startEngine(4, chain);
    expect(fourth.runtime.position.interruptedRound).toMatchObject({ left: 'VOIDED', voided: { engineEpoch: 3 } });
    await step(fourth, 100);
    expect((await readEngineEvents(admin)).length).toBe(afterVoid.length);
    await bets.pump();
    await step(fourth, 100);
    kill(fourth);
    const afterSettle = await readEngineEvents(admin);
    expect(afterSettle.slice(afterVoid.length).map((event) => [event.type, event.engineEpoch])).toEqual([
      ['engine.round_settled', 4],
      ['engine.round_opened', 4],
    ]);

    // Fifth engine: what is interrupted now is the round the fourth opened, and only that one.
    const fifth = await startEngine(5, chain);
    const reopened = eventsOf(afterSettle, 'engine.round_opened').at(-1)?.roundId ?? '';
    expect(fifth.runtime.position.interruptedRound).toMatchObject({ left: 'BETTING', opened: { roundId: reopened, chainIndex: 2 } });
    await bets.pump();
    await driveRedisRounds({ runtime: fifth.runtime, clock: fifth.clock, bets, stepMs: 100, rounds: 2 });

    const events = await readEngineEvents(admin);
    expectOneSequence(events);
    expect(eventsOf(events, 'engine.round_voided').map((event) => [event.roundId, event.engineEpoch, event.seed])).toEqual([
      [roundId, 3, chain.seedAt(1)],
      [reopened, 5, chain.seedAt(2)],
    ]);
    expect(eventsOf(events, 'engine.round_settled').filter((event) => event.roundId === roundId)).toHaveLength(1);
    expect(events.map((event) => event.eventId)).toHaveLength(new Set(events.map((event) => event.eventId)).size);
    // The bets service applied every event once, in order, whatever engine wrote it.
    expect(bets.applied.map((event) => event.seq)).toEqual(events.map((event) => event.seq));
    // A decision written before the first kill was never touched by the four takeovers.
    expect(eventsOf(events, 'engine.cashout_decided').filter((event) => event.roundId === roundId)).toEqual(eventsOf(before, 'engine.cashout_decided').filter((event) => event.roundId === roundId));
  });
});

describe('a takeover never voids the round of an engine that is alive and in charge (D-059)', () => {
  it('an engine started under an epoch that is not newer writes nothing: the engine in charge keeps its round and finishes it', async () => {
    lastWallMs = 1_893_456_000_000;
    const chain = takeoverChain();
    const alive = await startEngine(5, chain, { laterMs: 0 });
    const bets = new BetsStandIn(admin);
    const roundId = alive.runtime.status.roundId ?? '';
    await writeBetsEvent(admin, betPlaced(roundId, 'b-1'));
    await step(alive, 100);
    await step(alive, BETTING_MS);
    expect(alive.runtime.status.phase).toBe('RUNNING');
    const state = await durableState();
    const messagesBefore = (await broadcasts()).length;

    for (const engineEpoch of [5, 4, 1]) {
      const attempt = startEngine(engineEpoch, chain).then(
        () => 'STARTED',
        (error: unknown) => (error instanceof EngineStartupError ? error.code : 'OTHER'),
      );
      expect(await attempt).toBe('EPOCH_NOT_NEWER');
    }
    expect(await durableState()).toEqual(state);
    expect(await admin.get(REDIS_KEYS.engineEpoch)).toBe('5');
    expect((await broadcasts()).slice(messagesBefore)).toEqual([]);

    // The engine in charge goes on: its round runs, is cashed out, crashes, is settled.
    await writeEngineCommand(admin, { type: 'gateway.cashout_requested', requestId: 'req-1', playerId: 'player-1', betId: 'b-1', gatewayReceivedAtMs: 1 });
    await driveRedisRounds({ runtime: alive.runtime, clock: alive.clock, bets, stepMs: 100, rounds: 1 });
    const events = await readEngineEvents(admin);
    expect(alive.runtime.stopReason).toBeNull();
    expect(eventsOf(events, 'engine.round_voided')).toEqual([]);
    expect(events.map((event) => event.type)).toEqual(expect.arrayContaining(['engine.cashout_decided', 'engine.round_crashed', 'engine.round_settled']));
    expect(events.every((event) => event.engineEpoch === 5)).toBe(true);
  });

  it.each(['BETTING', 'RUNNING'] as const)('two engines read the same round left in %s; the one that holds the older epoch writes nothing: one invalidation, by the engine in charge', async (left) => {
    const { chain, bets, roundId, before } = await leaveRoundIn(left);
    const older = await startEngine(2, chain, { start: false });
    const newer = await startEngine(3, chain, { start: false });
    expect(older.runtime.position.interruptedRound).toMatchObject({ left });
    expect(newer.runtime.position.interruptedRound).toMatchObject({ left });

    // The older one starts first: it is deposed already, its invalidation does not land.
    await older.runtime.startManual();
    expect(older.runtime.stopReason).toBe('STALE_EPOCH');
    expect((await readEngineEvents(admin)).length).toBe(before.length);
    expect(JSON.parse((await admin.get(REDIS_KEYS.roundSnapshot)) ?? 'null')).toMatchObject({ roundId, state: left });
    expect((await broadcasts()).some((message) => message.type === 'round.voided')).toBe(false);

    await newer.runtime.startManual();
    await bets.pump();
    await step(newer, 100);
    // Still trying, the deposed engine changes nothing.
    await step(older, 60_000);
    const events = await readEngineEvents(admin);
    expect(eventsOf(events, 'engine.round_voided')).toMatchObject([{ roundId, engineEpoch: 3 }]);
    expect(events.slice(before.length).every((event) => event.engineEpoch === 3)).toBe(true);
    expectOneSequence(events);
  });

  it('a round that is not interrupted is never voided: after a round was settled and the engine killed before the next opening, the successor just opens it', async () => {
    lastWallMs = 1_893_456_000_000;
    // A chain of ONE seed: the first engine settles its only round and has nothing left to open.
    const chain = testChain(1, 'takeover-single');
    const first = await startEngine(1, chain, { laterMs: 0 });
    const bets = new BetsStandIn(admin);
    await driveRedisRounds({ runtime: first.runtime, clock: first.clock, bets, stepMs: 100, rounds: 1 }).catch(() => undefined);
    expect(first.runtime.status).toMatchObject({ phase: 'HALTED', haltCode: 'SEED_CHAIN_EXHAUSTED' });
    kill(first);
    const before = await readEngineEvents(admin);
    expect(before.at(-1)).toMatchObject({ type: 'engine.round_settled' });

    const second = await startEngine(2, chain);
    expect(second.runtime.position.interruptedRound).toBeNull();
    expect(await readEngineEvents(admin)).toEqual(before);
    expect(second.runtime.status).toMatchObject({ phase: 'HALTED', haltCode: 'SEED_CHAIN_EXHAUSTED' });
  });
});

describe('the takeover reveals the seed of the interrupted round and of no other (SPEC §3)', () => {
  it.each(['BETTING', 'RUNNING'] as const)('killed in %s: the seed is nowhere in Redis before the invalidation; afterwards the seed of the next round, open to bets, is nowhere', async (left) => {
    const { chain, bets } = await leaveRoundIn(left);
    const second = await startEngine(2, chain, { start: false });
    // Epoch taken, state read: Redis and the logs still hold nothing of the seed.
    expect(await everythingInRedis()).not.toContain(chain.seedAt(1));
    expect(JSON.stringify([second.logger.lines, second.runtime.position, second.runtime.status])).not.toContain(chain.seedAt(1));

    await second.runtime.startManual();
    await bets.pump();
    await step(second, 100);
    expect(second.runtime.status.phase).toBe('BETTING');
    await step(second, BETTING_MS + 50);
    const everything = [await everythingInRedis(), JSON.stringify(await broadcasts()), JSON.stringify(second.logger.lines)].join('\n');
    expect(everything).toContain(chain.seedAt(1));
    for (let index = 2; index < 8; index += 1) {
      expect(everything.includes(chain.seedAt(index)), `seed of index ${String(index)}`).toBe(false);
    }
    // The logs name the round and the state it was left in, never its seed.
    expect(second.logger.lines.some((line) => line.event === 'round_taken_over')).toBe(true);
    expect(JSON.stringify(second.logger.lines)).not.toContain(chain.seedAt(1));
  });

  it.each(['BETTING', 'RUNNING', 'CRASHED', 'VOIDED'] as const)('killed in %s: an engine given another seed chain does not start and writes nothing', async (left) => {
    const { before } = await leaveRoundIn(left);
    const state = await durableState();
    const attempt = startEngine(2, testChain(64, 'another-chain')).then(
      () => 'STARTED',
      (error: unknown) => (error instanceof EngineStartupError ? `${error.code} ${/[0-9a-f]{64}/.test(error.message) ? 'WITH A SEED' : ''}`.trim() : 'OTHER'),
    );
    expect(await attempt).toBe('INTERRUPTED_ROUND_SEED_MISMATCH');
    expect(await durableState()).toEqual(state);
    expect((await readEngineEvents(admin)).length).toBe(before.length);
  });
});
