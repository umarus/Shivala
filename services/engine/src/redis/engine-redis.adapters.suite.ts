import { elapsedMsToReach, multiplierCentsAt, verifyRound } from '@shivala/fairness';
import type { SeedChain } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import {
  BETS_CONSUMER_GROUP,
  broadcastEnvelopeSchema,
  chainCursorSchema,
  engineEventCursorSchema,
  publicRoundSnapshotSchema,
  REDIS_KEYS,
  REDIS_STREAMS,
  serverMessageSchema,
  TEST_GAME_CONFIG,
  toPublicGameConfig,
  validate,
} from '@shivala/protocol';
import type { EngineEvent } from '@shivala/protocol';
import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createEngineRuntime } from '../engine-runtime.js';
import type { EngineRuntime } from '../engine-runtime.js';
import { createSequentialRoundIdSource } from '../round-ids.js';
import { EngineStartupError } from '../seed-source.js';
import { betPlaced, cancelRequested, configSnapshot, crashPointOf, fictitiousSeed, TEST_PUBLIC_SALT, testChain } from '../testing/fixtures.js';
import { ManualClock } from '../testing/manual-clock.js';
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
import { ENGINE_CONSUMER_GROUP, runEngineWrite, STREAM_PAYLOAD_FIELD } from './scripts.js';
import type { WriteOp } from './scripts.js';

/**
 * PLAN J2-K3, validation against a real Redis (`npm run test:integration`): the adapters of
 * the engine, the conditional write (D-058, D-059, EC-32) and the start-up position (D-030).
 * The clock is manual wherever a test does not measure real time: no waiting.
 */

const K = TEST_GAME_CONFIG.growthRatePerMs;
const BETTING_MS = TEST_GAME_CONFIG.bettingDurationMs;
const broadcastSchema = broadcastEnvelopeSchema(serverMessageSchema);

/** Connection name and broadcast channel of this file: it runs beside other files (D-088, rule 2). */
const IDENTITY = createTestEngineIdentity();

let admin: Redis;
const opened: Redis[] = [];
const listeners: BroadcastListener[] = [];

// One outer block per suite: its hooks must not apply to the other suites of the file.
describe('engine on Redis / adapters', () => {
beforeEach(async () => {
  admin = connectTestRedis();
  opened.push(admin);
  await admin.flushdb();
  await publishGameConfig(admin, configSnapshot());
});

afterEach(async () => {
  await Promise.all(listeners.splice(0).map((listener) => listener.close()));
  for (const redis of opened.splice(0)) {
    redis.disconnect();
  }
});

interface Engine {
  readonly runtime: EngineRuntime;
  readonly clock: ManualClock;
  readonly redis: Redis;
}

async function startEngine(options: { engineEpoch: number; chain?: SeedChain; clock?: ManualClock; firstRound?: number }): Promise<Engine> {
  const redis = await connectTestEngineRedis(IDENTITY);
  opened.push(redis);
  const clock = options.clock ?? new ManualClock();
  const runtime = await createEngineRuntime({
    redis,
    engineEpoch: options.engineEpoch,
    seedChain: options.chain ?? testChain(200),
    publicSalt: TEST_PUBLIC_SALT,
    clock,
    roundIds: createSequentialRoundIdSource('r', options.firstRound ?? 1),
  });
  await runtime.startManual();
  return { runtime, clock, redis };
}

async function listen(): Promise<BroadcastListener> {
  const listener = await BroadcastListener.open(IDENTITY.channel);
  listeners.push(listener);
  return listener;
}

/** A chain whose first seed gives a crash point accepted by `accept`. Deterministic. */
function chainWithFirstCrash(accept: (crashPointCents: number) => boolean): SeedChain {
  for (let i = 0; i < 10_000; i += 1) {
    const chain = testChain(50, `first-crash-${String(i)}`);
    if (accept(crashPointOf(chain.seedAt(0)))) return chain;
  }
  throw new Error('no fictitious chain matches');
}

async function advance(engine: Engine, toMs: number): Promise<void> {
  engine.clock.advanceTo(toMs);
  await engine.runtime.step();
}

/** Everything the engine can write to, as it stands: used to prove that nothing moved. */
async function durableState(redis: Redis): Promise<Record<string, unknown>> {
  return {
    events: await readStream(redis, REDIS_STREAMS.engineEvents),
    eventCursor: await redis.get(REDIS_KEYS.engineEventCursor),
    chainCursor: await redis.get(REDIS_KEYS.chainCursor),
    snapshot: await redis.get(REDIS_KEYS.roundSnapshot),
    keys: (await redis.keys('*')).sort(),
    pendingBets: (await redis.xpending(REDIS_STREAMS.betsEvents, ENGINE_CONSUMER_GROUP))[0],
    pendingCommands: (await redis.xpending(REDIS_STREAMS.engineCommands, ENGINE_CONSUMER_GROUP))[0],
  };
}

function eventOp(engineEpoch: number, seq: number, marker: string): WriteOp & { readonly kind: 'EVENT' } {
  const event: EngineEvent = {
    type: 'engine.bet_registered',
    eventId: `engine.bet_registered:r-race:${marker}-${String(seq)}`,
    roundId: 'r-race',
    emittedAtMs: 1_893_456_000_000,
    engineEpoch,
    seq,
    betId: `${marker}-${String(seq)}`,
  };
  return { kind: 'EVENT', seq, json: JSON.stringify(event) };
}

describe('engine on Redis — rounds, numbering and public state (PLAN J2-K3)', () => {
  it('a series of rounds: seq 1, 2, 3... without gap or duplicate, in stream order; cursors and public state follow', async () => {
    const chain = testChain(200, 'series');
    const seeds = Array.from(chain.seeds(), (entry) => entry.seed);
    const listener = await listen();
    const engine = await startEngine({ engineEpoch: 1, chain });
    const bets = new BetsStandIn(admin);
    const snapshots: string[] = [];
    let betCount = 0;

    const ROUNDS = 40;
    await driveRedisRounds({
      runtime: engine.runtime,
      clock: engine.clock,
      bets,
      stepMs: 250,
      rounds: ROUNDS,
      onStep: async () => {
        const snapshot = await admin.get(REDIS_KEYS.roundSnapshot);
        if (snapshot !== null && snapshots.at(-1) !== snapshot) snapshots.push(snapshot);
        const { roundId, phase } = engine.runtime.status;
        if (roundId !== null && phase === 'BETTING') {
          betCount += 1;
          await writeBetsEvent(admin, betPlaced(roundId, `b-${String(betCount)}`, { playerId: `p-${String(betCount % 7)}`, autoCashoutCents: 150 }));
        }
      },
    });

    const events = await readEngineEvents(admin);
    expect(events.map((event) => event.seq)).toEqual(events.map((_, index) => index + 1));
    expect(new Set(events.map((event) => event.engineEpoch))).toEqual(new Set([1]));
    expect(bets.applied).toEqual(events);
    expect(events.filter((event) => event.type === 'engine.round_settled')).toHaveLength(ROUNDS);
    expect(events.some((event) => event.type === 'engine.bet_registered')).toBe(true);
    expect(events.some((event) => event.type === 'engine.cashout_decided' && event.kind === 'AUTO')).toBe(true);

    // The cursor of the events names the last event of the stream (D-058).
    const cursor = validate(engineEventCursorSchema, JSON.parse((await admin.get(REDIS_KEYS.engineEventCursor)) ?? 'null'));
    expect(cursor).toEqual({ ok: true, value: { engineEpoch: 1, lastSeq: events.length } });
    expect(engine.runtime.lastWrittenSeq).toBe(events.length);

    // The chain cursor names the round in progress (D-030): one seed per round, in order.
    const openings = events.filter((event) => event.type === 'engine.round_opened');
    expect(openings.map((event) => event.chainIndex)).toEqual(openings.map((_, index) => index));
    const chainCursor = validate(chainCursorSchema, JSON.parse((await admin.get(REDIS_KEYS.chainCursor)) ?? 'null'));
    expect(chainCursor.ok && chainCursor.value).toMatchObject({ chainIndex: openings.length - 1, roundId: openings.at(-1)?.roundId });

    // Every round verifies with the parameters published at its opening (D-039, D-052).
    for (const crashed of events.filter((event) => event.type === 'engine.round_crashed')) {
      const open = openings.find((event) => event.roundId === crashed.roundId);
      expect(open).toBeDefined();
      if (open === undefined) continue;
      expect(crashed.seed).toBe(seeds[open.chainIndex]);
      const verification = verifyRound(
        {
          seed: crashed.seed,
          previousSeed: open.seedHash,
          publicSalt: TEST_PUBLIC_SALT,
          houseEdgeBps: open.config.houseEdgeBps,
          maxMultiplierCents: open.config.maxMultiplierCents,
          claimedCrashPointCents: crashed.crashPointCents,
        },
        nodeHashProvider,
      );
      expect(verification.verdict).toBe('VERIFIED');
    }

    // Public state of the round (D-039, D-046): every value ever read matches its schema.
    // (`SETTLED` is replaced by the next round's `BETTING` in the batch that settles the round.)
    expect(snapshots.length).toBeGreaterThan(ROUNDS * 2);
    const states = new Set<string>();
    for (const raw of snapshots) {
      const snapshot = validate(publicRoundSnapshotSchema, JSON.parse(raw));
      expect(snapshot.ok).toBe(true);
      if (!snapshot.ok) continue;
      states.add(snapshot.value.state);
      expect(snapshot.value.publicConfig).toEqual(toPublicGameConfig(TEST_GAME_CONFIG));
      expect(snapshot.value.houseEdgeBps).toBe(TEST_GAME_CONFIG.houseEdgeBps);
      expect(snapshot.value.maxMultiplierCents).toBe(TEST_GAME_CONFIG.maxMultiplierCents);
    }
    expect(states).toEqual(new Set(['BETTING', 'RUNNING', 'CRASHED']));

    // Broadcast: every message is a valid envelope (D-053); the round messages are all there.
    await listener.sync(admin);
    const types = new Map<string, number>();
    for (const raw of listener.messages) {
      const envelope = validate(broadcastSchema, JSON.parse(raw));
      expect(envelope.ok).toBe(true);
      if (envelope.ok) types.set(envelope.value.message.type, (types.get(envelope.value.message.type) ?? 0) + 1);
    }
    expect(types.get('round.betting')).toBe(ROUNDS + 1);
    expect(types.get('round.crashed')).toBe(ROUNDS);
    expect(types.get('sync.heartbeat')).toBeGreaterThan(ROUNDS * 9);

    // Every input was acknowledged, and no key of the engine has a time to live.
    expect((await admin.xpending(REDIS_STREAMS.betsEvents, ENGINE_CONSUMER_GROUP))[0]).toBe(0);
    for (const key of await admin.keys('*')) {
      expect(await admin.pttl(key), key).toBe(-1);
    }
  });

  it('the heartbeat carries the server time and the public state of the round, every syncIntervalMs of the clock (SPEC §5)', async () => {
    const engine = await startEngine({ engineEpoch: 1, chain: chainWithFirstCrash((cents) => cents > 300) });
    const listener = await listen();
    for (let t = 100; t <= 7_500; t += 100) await advance(engine, t);
    await listener.sync(admin);
    const beats = listener.messages
      .map((raw) => validate(broadcastSchema, JSON.parse(raw)))
      .flatMap((envelope) => (envelope.ok && envelope.value.message.type === 'sync.heartbeat' ? [{ audience: envelope.value.audience, ...envelope.value.message }] : []));
    expect(beats.map((beat) => beat.serverTime - 1_893_456_000_000)).toEqual([1_000, 2_000, 3_000, 4_000, 5_000, 6_000, 7_000]);
    expect(beats.map((beat) => beat.state)).toEqual(['BETTING', 'BETTING', 'BETTING', 'BETTING', 'BETTING', 'RUNNING', 'RUNNING']);
    expect(new Set(beats.map((beat) => beat.roundId))).toEqual(new Set(['r-000001']));
    expect(beats.every((beat) => beat.audience.kind === 'ALL')).toBe(true);
  });
});

describe('engine on Redis — bets and cashouts through the streams (PLAN J2-K3, D-035, D-036, D-064)', () => {
  it('a bet read during BETTING is registered; read after the start, or for another round, it is refused; all are acknowledged', async () => {
    const engine = await startEngine({ engineEpoch: 1, chain: chainWithFirstCrash((cents) => cents > 300) });
    await writeBetsEvent(admin, betPlaced('r-000001', 'b-1'));
    await writeBetsEvent(admin, betPlaced('r-000999', 'b-other'));
    await advance(engine, 1_000);
    await writeBetsEvent(admin, cancelRequested('r-000001', 'b-1'));
    await writeBetsEvent(admin, betPlaced('r-000001', 'b-2', { playerId: 'player-2' }));
    await advance(engine, 2_000);
    await advance(engine, BETTING_MS + 10);
    await writeBetsEvent(admin, betPlaced('r-000001', 'b-late'));
    // The same submission again (D-064, S-4): one answer per bet.
    await writeBetsEvent(admin, betPlaced('r-000001', 'b-2', { playerId: 'player-2' }));
    await advance(engine, BETTING_MS + 20);

    const events = await readEngineEvents(admin);
    expect(events.map((event) => [event.type, 'betId' in event ? event.betId : null, 'code' in event ? event.code : null])).toEqual([
      ['engine.round_opened', null, null],
      ['engine.bet_registered', 'b-1', null],
      ['engine.bet_refused', 'b-other', 'ROUND_NOT_FOUND'],
      ['engine.bet_unregistered', 'b-1', null],
      ['engine.bet_registered', 'b-2', null],
      ['engine.round_started', null, null],
      ['engine.bet_refused', 'b-late', 'BETTING_CLOSED'],
    ]);
    expect(events.find((event) => event.type === 'engine.round_started')).toMatchObject({ registeredBetCount: 1 });
    expect((await admin.xpending(REDIS_STREAMS.betsEvents, ENGINE_CONSUMER_GROUP))[0]).toBe(0);
  });

  it('a cashout command is decided at the reading time; a refusal goes to the player who asked, and to nobody else (D-053)', async () => {
    const engine = await startEngine({ engineEpoch: 1, chain: chainWithFirstCrash((cents) => cents > 300) });
    const listener = await listen();
    await writeBetsEvent(admin, betPlaced('r-000001', 'b-1', { playerId: 'player-1' }));
    await advance(engine, 1_000);
    await advance(engine, BETTING_MS);
    const elapsedMs = elapsedMsToReach(150, K) + 3.5;
    const command = { type: 'gateway.cashout_requested', gatewayReceivedAtMs: 1_893_456_000_000 } as const;
    await writeEngineCommand(admin, { ...command, requestId: 'req-1', playerId: 'player-1', betId: 'b-1' });
    await writeEngineCommand(admin, { ...command, requestId: 'req-2', playerId: 'player-9', betId: 'b-unknown' });
    await writeEngineCommand(admin, { ...command, requestId: 'req-1', playerId: 'player-1', betId: 'b-1' });
    await writeEngineCommand(admin, { ...command, requestId: 'req-3', playerId: 'player-1', betId: 'b-1' });
    await advance(engine, BETTING_MS + elapsedMs);

    const decisions = (await readEngineEvents(admin)).filter((event) => event.type === 'engine.cashout_decided');
    expect(decisions).toHaveLength(1);
    const [decision] = decisions;
    expect(decision).toMatchObject({ betId: 'b-1', playerId: 'player-1', kind: 'MANUAL', requestId: 'req-1' });
    // The multiplier is the curve at the instant the engine read the command (D-013, D-021).
    expect(decision?.elapsedMs).toBeCloseTo(elapsedMs, 6);
    expect(decision?.multiplierCents).toBe(multiplierCentsAt(decision?.elapsedMs ?? 0, K));
    expect(decision?.multiplierCents).toBe(150);

    await listener.sync(admin);
    const refusals = listener.messages
      .map((raw) => validate(broadcastSchema, JSON.parse(raw)))
      .flatMap((envelope) => (envelope.ok && envelope.value.message.type === 'bet.cashout_rejected' ? [envelope.value] : []));
    expect(refusals).toEqual([
      { audience: { kind: 'PLAYER', playerId: 'player-9' }, message: { type: 'bet.cashout_rejected', betId: 'b-unknown', requestId: 'req-2', code: 'BET_NOT_FOUND' } },
      { audience: { kind: 'PLAYER', playerId: 'player-1' }, message: { type: 'bet.cashout_rejected', betId: 'b-1', requestId: 'req-3', code: 'BET_NOT_ACTIVE' } },
    ]);
    expect((await admin.xpending(REDIS_STREAMS.engineCommands, ENGINE_CONSUMER_GROUP))[0]).toBe(0);
  });

  it('an entry that is not a valid message never reaches the machine: logged, acknowledged, dropped', async () => {
    const engine = await startEngine({ engineEpoch: 1 });
    await admin.xadd(REDIS_STREAMS.betsEvents, '*', STREAM_PAYLOAD_FIELD, '{"type":"bets.bet_placed","crashPointCents":250}');
    await admin.xadd(REDIS_STREAMS.betsEvents, '*', STREAM_PAYLOAD_FIELD, 'not json');
    await admin.xadd(REDIS_STREAMS.engineCommands, '*', 'other-field', '{}');
    await writeBetsEvent(admin, betPlaced('r-000001', 'b-1'));
    await advance(engine, 500);
    expect((await readEngineEvents(admin)).map((event) => event.type)).toEqual(['engine.round_opened', 'engine.bet_registered']);
    expect((await admin.xpending(REDIS_STREAMS.betsEvents, ENGINE_CONSUMER_GROUP))[0]).toBe(0);
    expect((await admin.xpending(REDIS_STREAMS.engineCommands, ENGINE_CONSUMER_GROUP))[0]).toBe(0);
    expect(engine.runtime.stopReason).toBeNull();
  });

  it('a new configuration received through the stream applies to the next round, never to the current one (D-030)', async () => {
    const engine = await startEngine({ engineEpoch: 1 });
    const bets = new BetsStandIn(admin);
    await writeBetsEvent(admin, { type: 'bets.config_published', emittedAtMs: 1, snapshot: configSnapshot({ houseEdgeBps: 700 }, 2) });
    await driveRedisRounds({ runtime: engine.runtime, clock: engine.clock, bets, stepMs: 250, rounds: 1 });
    const openings = (await readEngineEvents(admin)).filter((event) => event.type === 'engine.round_opened');
    expect(openings.map((event) => [event.configVersion, event.config.houseEdgeBps])).toEqual([
      [1, 300],
      [2, 700],
    ]);
  });

  it('a consumer stopped then restarted receives every durable event it missed, once each after deduplication', async () => {
    const engine = await startEngine({ engineEpoch: 1 });
    const first = new BetsStandIn(admin, { consumer: 'bets-1' });
    await driveRedisRounds({ runtime: engine.runtime, clock: engine.clock, bets: first, stepMs: 250, rounds: 3 });
    // The consumer reads a batch, applies it, and stops before acknowledging it.
    await writeBetsEvent(admin, betPlaced(engine.runtime.status.roundId ?? '', 'b-1'));
    await engine.runtime.step();
    const unacknowledged = await first.pump({ acknowledge: false });
    expect(unacknowledged.length).toBeGreaterThan(0);
    const appliedBeforeStop = first.lastSeq;

    // While it is down the engine goes on: more bets, the start of the run, the crash.
    for (let i = 2; i <= 6; i += 1) {
      await writeBetsEvent(admin, betPlaced(engine.runtime.status.roundId ?? '', `b-${String(i)}`, { playerId: `p-${String(i)}` }));
    }
    for (let step = 0; step < 4_000 && engine.runtime.status.phase !== 'CRASHED'; step += 1) {
      engine.clock.advance(250);
      await engine.runtime.step();
    }
    expect(engine.runtime.status.phase).toBe('CRASHED');

    // Restarted with what its database knows: the last `seq` applied.
    const second = new BetsStandIn(admin, { consumer: 'bets-1', lastSeq: appliedBeforeStop });
    const caughtUp = await second.pump();
    const events = await readEngineEvents(admin);
    expect(second.deliveries).toBe(unacknowledged.length + caughtUp.length);
    expect(caughtUp.map((event) => event.seq)).toEqual(events.slice(appliedBeforeStop).map((event) => event.seq));
    expect([...first.applied, ...caughtUp]).toEqual(events);
    expect(caughtUp.at(-1)?.type).toBe('engine.round_crashed');
    expect((await admin.xpending(REDIS_STREAMS.engineEvents, BETS_CONSUMER_GROUP))[0]).toBe(0);
    expect(await second.pump()).toEqual([]);
  });
});

describe('engine on Redis — conditional write: two engines never write together (D-058, D-059, EC-32)', () => {
  it('after the epoch changes in Redis, every write of the old engine fails and nothing appears anywhere', async () => {
    const engine = await startEngine({ engineEpoch: 1, chain: chainWithFirstCrash((cents) => cents > 300) });
    const listener = await listen();
    await writeBetsEvent(admin, betPlaced('r-000001', 'b-1'));
    await advance(engine, 1_000);
    await listener.sync(admin);
    const before = await durableState(admin);
    const messagesBefore = listener.messages.length;
    expect(engine.runtime.stopReason).toBeNull();

    await admin.set(REDIS_KEYS.engineEpoch, '2');

    // The old engine does not know: it receives a bet and a cashout, starts the run, crashes...
    await writeBetsEvent(admin, betPlaced('r-000001', 'b-2', { playerId: 'player-2' }));
    await writeEngineCommand(admin, { type: 'gateway.cashout_requested', requestId: 'req-1', playerId: 'player-1', betId: 'b-1', gatewayReceivedAtMs: 1 });
    for (let t = 1_250; t <= 60_000; t += 250) await advance(engine, t);
    expect(await engine.runtime.abortRound()).toBe(false);

    expect(engine.runtime.stopReason).toBe('STALE_EPOCH');
    await expect(engine.runtime.stopped).resolves.toBe('STALE_EPOCH');
    await listener.sync(admin);
    expect(listener.messages).toHaveLength(messagesBefore);
    // Nothing moved, except the two inputs it read: delivered, NOT acknowledged, left to its successor.
    expect(await durableState(admin)).toEqual({ ...before, pendingBets: 1, pendingCommands: 1 });
  });

  it('a restarted engine needs a newer epoch, continues at lastSeq + 1 and takes the next seed; the inputs left pending come back to it', async () => {
    const chain = testChain(200, 'restart');
    const first = await startEngine({ engineEpoch: 1, chain });
    const bets = new BetsStandIn(admin);
    await driveRedisRounds({ runtime: first.runtime, clock: first.clock, bets, stepMs: 250, rounds: 2 });
    const lastSeq = (await readEngineEvents(admin)).length;

    // The same epoch, or a lower one, does not start an engine: an epoch is taken once.
    for (const engineEpoch of [1, 0, -1, 1.5]) {
      await expect(startEngine({ engineEpoch, chain })).rejects.toBeInstanceOf(EngineStartupError);
    }
    expect(await admin.get(REDIS_KEYS.engineEpoch)).toBe('1');

    await admin.set(REDIS_KEYS.engineEpoch, '5');
    // Deposed, the first engine reads an input and cannot acknowledge it.
    await writeBetsEvent(admin, betPlaced('r-000777', 'b-orphan'));
    first.clock.advance(250);
    expect(await first.runtime.step()).toBe(1);
    expect(first.runtime.stopReason).toBe('STALE_EPOCH');

    const second = await startEngine({ engineEpoch: 6, chain, firstRound: 100 });
    // The third round (chain index 2) was left in BETTING: the successor takes it over (J3-K1).
    expect(second.runtime.position).toMatchObject({ engineEpoch: 6, lastEventSeq: lastSeq, nextChainIndex: 3, interruptedRound: { left: 'BETTING', opened: { roundId: 'r-000003', chainIndex: 2 } } });
    await advance(second, 500);
    let events = await readEngineEvents(admin);
    expect(events.map((event) => event.seq)).toEqual(events.map((_, index) => index + 1));
    let written = events.slice(lastSeq);
    expect(written.map((event) => [event.type, event.engineEpoch])).toEqual([
      ['engine.round_voided', 6],
      ['engine.bet_refused', 6],
    ]);
    expect(written[0]).toMatchObject({ roundId: 'r-000003', reason: 'ENGINE_FAILOVER', voidedInState: 'BETTING', seed: chain.seedAt(2) });
    expect(written[1]).toMatchObject({ betId: 'b-orphan', code: 'ROUND_NOT_FOUND' });
    expect(JSON.parse((await admin.get(REDIS_KEYS.engineEventCursor)) ?? 'null')).toEqual({ engineEpoch: 6, lastSeq: lastSeq + 2 });

    // Closed by the bets service, the voided round is settled and the next seed is taken.
    await bets.pump();
    await advance(second, 750);
    events = await readEngineEvents(admin);
    written = events.slice(lastSeq + 2);
    expect(written.map((event) => [event.type, event.engineEpoch])).toEqual([
      ['engine.round_settled', 6],
      ['engine.round_opened', 6],
    ]);
    expect(written[0]).toMatchObject({ roundId: 'r-000003', voided: true });
    expect(written[1]).toMatchObject({ chainIndex: 3, roundId: 'r-000100' });
    expect(events.map((event) => event.seq)).toEqual(events.map((_, index) => index + 1));
  });

  it('old engine frozen during a takeover, then released: none of its writes lands; a decision written before stands', async () => {
    const chain = chainWithFirstCrash((cents) => cents > 400);
    const old = await startEngine({ engineEpoch: 1, chain });
    await writeBetsEvent(admin, betPlaced('r-000001', 'b-1', { autoCashoutCents: 120 }));
    await writeBetsEvent(admin, betPlaced('r-000001', 'b-2', { playerId: 'player-2', autoCashoutCents: 350 }));
    await advance(old, 1_000);
    await advance(old, BETTING_MS + elapsedMsToReach(120, K) + 1);
    const beforeTakeover = await readEngineEvents(admin);
    expect(beforeTakeover.at(-1)).toMatchObject({ type: 'engine.cashout_decided', betId: 'b-1', multiplierCents: 120, engineEpoch: 1 });

    // Takeover while the old engine is frozen (it is simply not stepped): the round it was
    // running is voided by the successor, closed by the bets service, and the next one opens.
    const successor = await startEngine({ engineEpoch: 2, chain, firstRound: 50 });
    await advance(successor, 500);
    await new BetsStandIn(admin).pump();
    await advance(successor, 750);

    // Released: it would decide b-2 at 3.50x, crash the round, open the next one...
    for (let t = BETTING_MS + elapsedMsToReach(120, K) + 250; t <= 120_000; t += 250) await advance(old, t);
    expect(old.runtime.stopReason).toBe('STALE_EPOCH');

    const events = await readEngineEvents(admin);
    expect(events.slice(0, beforeTakeover.length)).toEqual(beforeTakeover);
    expect(events.map((event) => event.seq)).toEqual(events.map((_, index) => index + 1));
    expect(events.slice(beforeTakeover.length).every((event) => event.engineEpoch === 2)).toBe(true);
    expect(events.some((event) => event.type === 'engine.cashout_decided' && event.betId === 'b-2')).toBe(false);
    expect(events.some((event) => event.type === 'engine.round_crashed')).toBe(false);
    // The first event of the successor voids the interrupted round; the decision written before stands.
    expect(events[beforeTakeover.length]).toMatchObject({ type: 'engine.round_voided', roundId: 'r-000001', reason: 'ENGINE_FAILOVER', voidedInState: 'RUNNING', seed: chain.seedAt(0) });
    expect(events.filter((event) => event.type === 'engine.cashout_decided')).toMatchObject([{ betId: 'b-1', multiplierCents: 120, engineEpoch: 1 }]);
    // Public state and chain cursor are the successor's.
    expect(JSON.parse((await admin.get(REDIS_KEYS.roundSnapshot)) ?? 'null')).toMatchObject({ roundId: 'r-000050', state: 'BETTING' });
    expect(JSON.parse((await admin.get(REDIS_KEYS.chainCursor)) ?? 'null')).toMatchObject({ roundId: 'r-000050', chainIndex: 1 });
  });

  it('a deposed writer hammering Redis while its successor writes: not one of its 2 000 attempts lands', async () => {
    await admin.set(REDIS_KEYS.engineEpoch, '1');
    const [oldRedis, newRedis] = [await connectTestEngineRedis(IDENTITY), await connectTestEngineRedis(IDENTITY)];
    opened.push(oldRedis, newRedis);
    expect(await runEngineWrite(oldRedis, 1, [eventOp(1, 1, 'old')])).toEqual({ ok: true, lastSeq: 1 });
    await admin.set(REDIS_KEYS.engineEpoch, '2');

    const snapshot: WriteOp = { kind: 'SNAPSHOT', json: '{"written-by":"old"}' };
    const broadcast: WriteOp = { kind: 'BROADCAST', json: '{"written-by":"old"}' };
    const cursor: WriteOp = { kind: 'CHAIN_CURSOR', chainIndex: 9, json: '{"chainIndex":9}' };
    const listener = await listen();
    const oldAttempts: Promise<unknown>[] = [];
    const newWrites: Promise<unknown>[] = [];
    for (let i = 0; i < 500; i += 1) {
      // Every kind of write, at the position the stream is really at, and one position ahead.
      oldAttempts.push(
        runEngineWrite(oldRedis, 1, [eventOp(1, i + 2, 'old')]),
        runEngineWrite(oldRedis, 1, [snapshot]),
        runEngineWrite(oldRedis, 1, [broadcast]),
        runEngineWrite(oldRedis, 1, [cursor, eventOp(1, i + 3, 'old'), { kind: 'ACK', stream: 'BETS', id: '0-1' }]),
      );
      newWrites.push(runEngineWrite(newRedis, 2, [eventOp(2, i + 2, 'new')]));
    }
    expect(await Promise.all(oldAttempts)).toEqual(Array.from({ length: 2_000 }, () => ({ ok: false, rejection: 'STALE_EPOCH' })));
    expect(await Promise.all(newWrites)).toEqual(Array.from({ length: 500 }, (_, i) => ({ ok: true, lastSeq: i + 2 })));

    const events = await readEngineEvents(admin);
    expect(events.map((event) => [event.seq, event.engineEpoch])).toEqual([[1, 1], ...Array.from({ length: 500 }, (_, i) => [i + 2, 2])]);
    expect(await admin.get(REDIS_KEYS.roundSnapshot)).toBeNull();
    expect(await admin.get(REDIS_KEYS.chainCursor)).toBeNull();
    await listener.sync(admin);
    expect(listener.messages).toEqual([]);
  });

  it('even under the same epoch, two writers cannot both append at a position: the cursor arbitrates, the stream stays contiguous', async () => {
    await admin.set(REDIS_KEYS.engineEpoch, '3');
    const writers = await Promise.all(['a', 'b', 'c'].map(async (marker) => ({ marker, redis: await connectTestEngineRedis(IDENTITY) })));
    opened.push(...writers.map((writer) => writer.redis));
    const TOTAL = 600;
    const won = new Map<string, number>();
    let refused = 0;
    await Promise.all(
      writers.map(async ({ marker, redis }) => {
        // A writer that re-reads the cursor after each refusal: the most hostile honest case.
        for (;;) {
          const raw = await redis.get(REDIS_KEYS.engineEventCursor);
          const parsed = raw === null ? null : validate(engineEventCursorSchema, JSON.parse(raw));
          const lastSeq = parsed?.ok === true ? parsed.value.lastSeq : 0;
          if (lastSeq >= TOTAL) return;
          const result = await runEngineWrite(redis, 3, [eventOp(3, lastSeq + 1, marker), eventOp(3, lastSeq + 2, marker)]);
          if (result.ok) won.set(marker, (won.get(marker) ?? 0) + 2);
          else {
            expect(result.rejection).toBe('SEQ_MISMATCH');
            refused += 1;
          }
        }
      }),
    );
    const events = await readEngineEvents(admin);
    expect(events.map((event) => event.seq)).toEqual(Array.from({ length: events.length }, (_, index) => index + 1));
    expect(events.length).toBeGreaterThanOrEqual(TOTAL);
    expect([...won.values()].reduce((sum, count) => sum + count, 0)).toBe(events.length);
    // The two events of a batch are neighbours: a batch is applied entirely or not at all.
    for (let i = 0; i < events.length; i += 2) {
      const [a, b] = [events[i], events[i + 1]];
      expect(a !== undefined && b !== undefined && 'betId' in a && 'betId' in b && a.betId.split('-')[0] === b.betId.split('-')[0]).toBe(true);
    }
    expect(refused).toBeGreaterThan(0);
  });

  it('a chain index is never written twice or backwards, whoever asks (D-030)', async () => {
    await admin.set(REDIS_KEYS.engineEpoch, '1');
    const redis = await connectTestEngineRedis(IDENTITY);
    opened.push(redis);
    const cursor = (chainIndex: number): WriteOp => ({ kind: 'CHAIN_CURSOR', chainIndex, json: JSON.stringify({ chainIndex, roundId: 'r-1', updatedAtMs: 1 }) });
    expect(await runEngineWrite(redis, 1, [cursor(0)])).toMatchObject({ ok: true });
    expect(await runEngineWrite(redis, 1, [cursor(4)])).toMatchObject({ ok: true });
    for (const index of [4, 3, 0]) {
      expect(await runEngineWrite(redis, 1, [cursor(index), eventOp(1, 1, 'x')])).toEqual({ ok: false, rejection: 'CHAIN_INDEX_NOT_INCREASING' });
    }
    expect(await runEngineWrite(redis, 1, [cursor(5), cursor(5)])).toEqual({ ok: false, rejection: 'CHAIN_INDEX_NOT_INCREASING' });
    expect(JSON.parse((await admin.get(REDIS_KEYS.chainCursor)) ?? 'null')).toMatchObject({ chainIndex: 4 });
    expect(await admin.xlen(REDIS_STREAMS.engineEvents)).toBe(0);
  });
});

describe('engine on Redis — start-up: rather stop than guess (D-030, D-058)', () => {
  async function expectRefusal(code: string, engineEpoch = 7): Promise<void> {
    const before = { snapshot: await admin.get(REDIS_KEYS.roundSnapshot), cursor: await admin.get(REDIS_KEYS.engineEventCursor), events: await admin.xlen(REDIS_STREAMS.engineEvents) };
    const attempt = startEngine({ engineEpoch });
    await expect(attempt).rejects.toBeInstanceOf(EngineStartupError);
    await expect(attempt).rejects.toMatchObject({ code });
    // An engine that does not start writes no event, no cursor, no public state.
    expect({ snapshot: await admin.get(REDIS_KEYS.roundSnapshot), cursor: await admin.get(REDIS_KEYS.engineEventCursor), events: await admin.xlen(REDIS_STREAMS.engineEvents) }).toEqual(before);
  }

  it('without a game configuration in Redis, or with an invalid one, the engine does not start', async () => {
    await admin.del(REDIS_KEYS.gameConfig);
    await expectRefusal('GAME_CONFIG_MISSING', 1);
    await admin.set(REDIS_KEYS.gameConfig, JSON.stringify({ ...configSnapshot(), configVersion: 0 }));
    await expectRefusal('GAME_CONFIG_INVALID', 2);
    expect(await admin.xlen(REDIS_STREAMS.engineEvents)).toBe(0);
  });

  it('cursor of the events absent while rounds exist: the engine does not start', async () => {
    await publishGameConfig(admin, { ...configSnapshot(), chainWatermark: 12 });
    await expectRefusal('EVENT_CURSOR_MISSING', 1);
    await publishGameConfig(admin, configSnapshot());
    await admin.xadd(REDIS_STREAMS.engineEvents, '*', STREAM_PAYLOAD_FIELD, eventOp(1, 1, 'x').json);
    await expectRefusal('EVENT_CURSOR_MISSING', 2);
    expect(await admin.xlen(REDIS_STREAMS.engineEvents)).toBe(1);
  });

  it('cursor and stream that disagree, chain cursor absent or behind the watermark, public state that contradicts the events: the engine does not start', async () => {
    // What a stopped engine leaves when its last round is archived and none was opened after it.
    const settled: EngineEvent = { type: 'engine.round_settled', eventId: 'engine.round_settled:r-1', roundId: 'r-1', emittedAtMs: 1_893_456_000_000, engineEpoch: 1, seq: 1, voided: false, settledAtMs: 1_893_456_000_000 };
    const archived = {
      state: 'SETTLED',
      roundId: 'r-1',
      seedHash: fictitiousSeed('start-up-hash'),
      openedAtMs: 1_893_456_000_000,
      closesAtMs: 1_893_456_005_000,
      configVersion: 1,
      houseEdgeBps: TEST_GAME_CONFIG.houseEdgeBps,
      maxMultiplierCents: TEST_GAME_CONFIG.maxMultiplierCents,
      publicConfig: toPublicGameConfig(TEST_GAME_CONFIG),
      startedAtMs: 1_893_456_005_000,
      voided: false,
      crashPointCents: 150,
      seed: fictitiousSeed('start-up-seed'),
      settledAtMs: 1_893_456_009_000,
    };
    await admin.xadd(REDIS_STREAMS.engineEvents, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(settled));
    await admin.set(REDIS_KEYS.roundSnapshot, JSON.stringify(archived));
    await admin.set(REDIS_KEYS.engineEventCursor, JSON.stringify({ engineEpoch: 1, lastSeq: 4 }));
    await expectRefusal('EVENT_CURSOR_STREAM_MISMATCH', 2);
    await admin.set(REDIS_KEYS.engineEventCursor, JSON.stringify({ engineEpoch: 1, lastSeq: 1 }));
    await expectRefusal('CHAIN_CURSOR_MISSING', 3);
    await admin.set(REDIS_KEYS.chainCursor, JSON.stringify({ chainIndex: 3, roundId: 'r-1', updatedAtMs: 1 }));
    await publishGameConfig(admin, { ...configSnapshot(), chainWatermark: 4 });
    await expectRefusal('CHAIN_CURSOR_BEHIND_WATERMARK', 4);
    await admin.set(REDIS_KEYS.engineEventCursor, JSON.stringify({ engineEpoch: 9, lastSeq: 1 }));
    await expectRefusal('EVENT_CURSOR_FROM_NEWER_EPOCH', 5);
    await admin.set(REDIS_KEYS.engineEventCursor, JSON.stringify({ engineEpoch: 1, lastSeq: 1 }));
    await publishGameConfig(admin, { ...configSnapshot(), chainWatermark: 3 });
    // The events say "archived", the public state says another round, or nothing (J3-K1, D-086 point 3).
    await admin.set(REDIS_KEYS.roundSnapshot, JSON.stringify({ ...archived, roundId: 'r-2' }));
    await expectRefusal('ROUND_STATE_MISMATCH', 6);
    await admin.del(REDIS_KEYS.roundSnapshot);
    await expectRefusal('ROUND_STATE_MISMATCH', 7);
    expect(await admin.xlen(REDIS_STREAMS.engineEvents)).toBe(1);

    // Consistent again, but the fingerprint of that last round is not the one this seed chain
    // gives at its index: the chain is not the one in use (J3-K2).
    await admin.set(REDIS_KEYS.roundSnapshot, JSON.stringify(archived));
    await expectRefusal('SEED_CHAIN_MISMATCH', 8);

    // The chain in use: it starts, at the next seed and the next number.
    await admin.set(REDIS_KEYS.roundSnapshot, JSON.stringify({ ...archived, seedHash: testChain(200).seedHashAt(3) }));
    const engine = await startEngine({ engineEpoch: 9 });
    expect(engine.runtime.position).toMatchObject({ lastEventSeq: 1, nextChainIndex: 4, interruptedRound: null });
    expect((await readEngineEvents(admin)).at(-1)).toMatchObject({ type: 'engine.round_opened', seq: 2, chainIndex: 4, engineEpoch: 9 });
  });
});

}); // engine on Redis / adapters
