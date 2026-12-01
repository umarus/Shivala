import { elapsedMsToReach } from '@shivala/fairness';
import type { SeedChain } from '@shivala/fairness';
import { REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS, TEST_GAME_CONFIG } from '@shivala/protocol';
import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createEngineRuntime } from '../engine-runtime.js';
import type { EngineRuntime } from '../engine-runtime.js';
import { createSequentialRoundIdSource } from '../round-ids.js';
import { betPlaced, cancelRequested, configSnapshot, crashPointOf, TEST_PUBLIC_SALT, testChain } from '../testing/fixtures.js';
import { ManualClock } from '../testing/manual-clock.js';
import { MemoryLogger } from '../testing/memory.js';
import { BetsStandIn, connectTestEngineRedis, connectTestRedis, createTestEngineIdentity, driveRedisRounds, publishGameConfig, writeBetsEvent, writeEngineCommand } from '../testing/redis-harness.js';
import { KNOWN_REDIS_NAMES, RedisObserver } from '../testing/redis-observer.js';
import type { Capture } from '../testing/redis-observer.js';
import { runEngineWrite, STREAM_PAYLOAD_FIELD } from './scripts.js';

/**
 * PLAN J2-K3, validation: "un balayage de toutes les clés, de tous les flux et de tous les
 * messages Redis ne trouve ni le point d'arrêt ni la graine avant CRASHED" — and SPEC §3,
 * CONVENTIONS §11: nothing, not even a delay, lets the crash point be deduced.
 *
 * Two proofs, both against the real Redis, both from OUTSIDE the engine (`RedisObserver`:
 * `MONITOR`, `PSUBSCRIBE *` and a dump of the whole database after every step):
 *
 * 1. Scan. Over a large number of rounds, with traffic, invalidations and a configuration
 *    change, EVERY command the engine sends, every command its scripts run, every message
 *    published and every key, value, stream entry and time to live is looked at. The seeds
 *    of the chain are known to the test from outside: none appears before the event that
 *    reveals it; no field named like the outcome exists while a round is sealed; no key ever
 *    expires; no command other than the expected ones is ever sent.
 * 2. Non-interference. Two engines identical in everything but the seed chain leave in Redis
 *    transcripts that are identical character for character, instant by instant, until the
 *    earlier of the two crashes. A value, a field, the instant of a write, the order of two
 *    writes or a time to live that depended on the crash point would make them differ.
 */

const ROUNDS = Number(process.env['ENGINE_SECRECY_ROUNDS'] ?? 1_000);
const STEP_MS = 500;
const K = TEST_GAME_CONFIG.growthRatePerMs;
const BETTING_MS = TEST_GAME_CONFIG.bettingDurationMs;

const HEX_256 = /[0-9a-f]{64}/gi;
const OUTCOME_FIELD = /"(seed|crashPoint|crashPointCents|crashElapsedMs)"\s*:/;

/** What the engine may send to Redis from its connections, and what its scripts may run. */
const ENGINE_CLIENT_COMMANDS: ReadonlySet<string> = new Set(['evalsha', 'eval', 'xreadgroup', 'get', 'xlen', 'xrevrange', 'client', 'info', 'select']);
const ENGINE_SCRIPT_COMMANDS: ReadonlySet<string> = new Set(['get', 'set', 'xadd', 'publish', 'xack', 'xgroup']);

/** A top-level field of a JSON text, or `undefined`. */
function fieldOf(json: string | undefined, name: string): unknown {
  const value: unknown = JSON.parse(json ?? 'null');
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([key]) => key === name)?.[1];
}

interface Violation {
  readonly step: number;
  readonly rule: string;
  readonly detail: string;
}

/**
 * Looks at every capture of the observer, in order, knowing the seeds of the chain from
 * outside the engine. `revealed` holds the chain indices whose reveal event
 * (`engine.round_crashed`, `engine.round_voided`) has been appended to the stream.
 */
class LeakDetector {
  readonly violations: Violation[] = [];
  readonly #seedIndex: ReadonlyMap<string, number>;
  readonly #engineSources: ReadonlySet<string>;
  readonly #revealed = new Set<number>();
  #sealedRoundId: string | null = null;
  #step = 0;
  stats = { commands: 0, scriptCommands: 0, sealedCommands: 0, messages: 0, dumps: 0, seedOccurrences: 0, reveals: 0, entries: 0 };

  constructor(seeds: readonly string[], engineSources: ReadonlySet<string>) {
    this.#seedIndex = new Map(seeds.map((seed, index) => [seed, index] as const));
    this.#engineSources = engineSources;
  }

  check(capture: Capture): void {
    this.#step += 1;
    const { commands } = capture;
    const published: string[] = [];
    const appended: string[] = [];
    const lastSet = new Map<string, string>();

    for (let i = 0; i < commands.length; i += 1) {
      const command = commands[i];
      if (command === undefined) continue;
      const [name = '', ...args] = command.args;
      this.stats.commands += 1;

      if (command.source !== 'lua') {
        if (!this.#engineSources.has(command.source)) continue; // the test's own traffic
        if (!ENGINE_CLIENT_COMMANDS.has(name)) this.#violation('UNEXPECTED_ENGINE_COMMAND', name);
        if (name === 'evalsha' || name === 'eval') {
          // The arguments of a script call hold a whole batch. A seed in them must already be
          // public, or be made public by an append this very script performs (checked line by
          // line just below, in the order the server ran them).
          const body: string[][] = [];
          for (let j = i + 1; commands[j]?.source === 'lua'; j += 1) body.push([...(commands[j]?.args ?? [])]);
          const revealedByBody = new Set(body.flatMap((line) => this.#revealOf(line)));
          for (const index of this.#seedsIn(args.join('\u0000'))) {
            if (!this.#revealed.has(index) && !revealedByBody.has(index)) {
              this.#violation('SEED_IN_SCRIPT_ARGUMENTS', `chain index ${String(index)}`);
            }
          }
        } else {
          this.#scan(args.join('\u0000'), `engine command ${name}`);
        }
        continue;
      }

      // A command run by a script of the engine: the truth of what was written, in order.
      this.stats.scriptCommands += 1;
      if (!ENGINE_SCRIPT_COMMANDS.has(name)) this.#violation('UNEXPECTED_SCRIPT_COMMAND', name);
      if (name === 'set') {
        if (args.length !== 2) this.#violation('SET_WITH_OPTIONS', args.slice(2).join(' '));
        lastSet.set(args[0] ?? '', args[1] ?? '');
        if (args[0] === REDIS_KEYS.chainCursor) {
          // First write of a round: from here on, and until its reveal, the round is sealed.
          this.#sealedRoundId = String(fieldOf(args[1], 'roundId'));
        }
      }
      if (name === 'xadd') {
        if (args.length !== 4 || args[1] !== '*' || args[2] !== STREAM_PAYLOAD_FIELD) this.#violation('XADD_SHAPE', args.slice(1, 3).join(' '));
        appended.push(args[3] ?? '');
        for (const index of this.#revealOf(command.args)) {
          this.#revealed.add(index);
          this.#sealedRoundId = null;
          this.stats.reveals += 1;
        }
      }
      if (name === 'publish') {
        if (args[0] !== REDIS_PUBSUB_CHANNELS.broadcast) this.#violation('UNEXPECTED_CHANNEL', args[0] ?? '');
        published.push(args[1] ?? '');
      }
      this.#scan(args.join('\u0000'), `script command ${name}`);
      if (this.#sealedRoundId !== null) {
        this.stats.sealedCommands += 1;
        if (OUTCOME_FIELD.test(args.join('\u0000'))) this.#violation('OUTCOME_FIELD_WHILE_SEALED', `script command ${name}, round ${this.#sealedRoundId}`);
      }
    }

    // Pub/Sub: a subscriber received everything the scripts published, in order. (Channels are
    // shared by every database of the server: messages of other tests may be mixed in; they
    // are scanned all the same.)
    const received = capture.messages.map((entry) => entry.message);
    this.stats.messages += received.length;
    let matched = 0;
    for (const message of received) {
      if (matched < published.length && message === published[matched]) matched += 1;
      this.#scan(message, 'message');
    }
    if (matched !== published.length) this.#violation('PUBLISHED_NOT_RECEIVED', `${String(matched)} of ${String(published.length)}`);

    // The database as it stands after the step.
    this.stats.dumps += 1;
    for (const key of capture.keys) {
      if (!KNOWN_REDIS_NAMES.has(key.name)) this.#violation('UNEXPECTED_KEY', key.name);
      if (key.pttlMs !== -1) this.#violation('KEY_WITH_TIME_TO_LIVE', `${key.name}: ${String(key.pttlMs)} ms`);
      this.#scan(`${key.name}\u0000${key.value ?? ''}`, `key ${key.name}`);
      // Every value of a key the engine owns is one its scripts were seen writing.
      const written = lastSet.get(key.name);
      if (written !== undefined && written !== key.value) this.#violation('KEY_NOT_AS_WRITTEN', key.name);
    }
    const snapshot = capture.keys.find((key) => key.name === REDIS_KEYS.roundSnapshot)?.value ?? null;
    if (snapshot !== null && /"state":"(BETTING|RUNNING)"/.test(snapshot) && OUTCOME_FIELD.test(snapshot)) {
      this.#violation('OUTCOME_FIELD_WHILE_SEALED', 'public state of the round');
    }
    const engineEntries = capture.newEntries.filter((entry) => entry.stream === REDIS_STREAMS.engineEvents);
    this.stats.entries += capture.newEntries.length;
    if (JSON.stringify(engineEntries.map((entry) => entry.fields[1])) !== JSON.stringify(appended)) {
      this.#violation('STREAM_NOT_AS_WRITTEN', `${String(engineEntries.length)} entries, ${String(appended.length)} appends monitored`);
    }
    for (const entry of capture.newEntries) this.#scan(`${entry.id}\u0000${entry.fields.join('\u0000')}`, `entry of ${entry.stream}`);
  }

  /** Chain indices revealed by a script command: an append of the event that ends a round. */
  #revealOf(line: readonly string[]): number[] {
    if (line[0] !== 'xadd' || line[1] !== REDIS_STREAMS.engineEvents) return [];
    const type = fieldOf(line[4], 'type');
    if (type !== 'engine.round_crashed' && type !== 'engine.round_voided') return [];
    const index = this.#seedIndex.get(String(fieldOf(line[4], 'seed')));
    return index === undefined ? [] : [index];
  }

  #seedsIn(text: string): number[] {
    const found: number[] = [];
    for (const match of text.matchAll(HEX_256)) {
      const index = this.#seedIndex.get(match[0].toLowerCase());
      if (index !== undefined) found.push(index);
    }
    return found;
  }

  #scan(text: string, where: string): void {
    for (const index of this.#seedsIn(text)) {
      this.stats.seedOccurrences += 1;
      if (!this.#revealed.has(index)) this.#violation('SEED_BEFORE_REVEAL', `chain index ${String(index)} in ${where}`);
    }
  }

  #violation(rule: string, detail: string): void {
    if (this.violations.length < 50) this.violations.push({ step: this.#step, rule, detail });
  }
}

/**
 * Connection name of the engines of this suite (D-088). The broadcast channel is the REAL one:
 * the suite runs alone on the server, and it checks the channel the scripts publish on.
 */
const IDENTITY = createTestEngineIdentity();

let admin: Redis;
let observer: RedisObserver;
const opened: Redis[] = [];

// One outer block per suite: its hooks must not apply to the other suites of the file.
describe('engine on Redis / secrecy', () => {
beforeEach(async () => {
  admin = connectTestRedis();
  opened.push(admin);
  await admin.flushdb();
  await publishGameConfig(admin, configSnapshot());
  observer = await RedisObserver.open();
});

afterEach(async () => {
  await observer.close();
  for (const redis of opened.splice(0)) redis.disconnect();
});

async function startEngine(chain: SeedChain, clock: ManualClock, engineEpoch = 1): Promise<{ runtime: EngineRuntime; redis: Redis; logger: MemoryLogger }> {
  const redis = await connectTestEngineRedis(IDENTITY, { privateChannel: false });
  opened.push(redis);
  const logger = new MemoryLogger();
  const runtime = await createEngineRuntime({
    logger,
    redis,
    engineEpoch,
    seedChain: chain,
    publicSalt: TEST_PUBLIC_SALT,
    clock,
    roundIds: createSequentialRoundIdSource(),
  });
  await runtime.startManual();
  return { runtime, redis, logger };
}

describe(`engine on Redis — nothing of the outcome before the crash (SPEC §3, PLAN J2-K3)`, () => {
  it(`${String(ROUNDS)} rounds: every command, script command, message, key, value, stream entry and time to live is clean`, async () => {
    const chain = testChain(ROUNDS + 10, 'redis-secrecy');
    const seeds = Array.from(chain.seeds(), (entry) => entry.seed);
    const clock = new ManualClock();
    const bets = new BetsStandIn(admin);
    const { runtime, logger } = await startEngine(chain, clock);
    const detector = new LeakDetector(seeds, await observer.engineSources(IDENTITY.connectionName));
    detector.check(await observer.capture());

    let steps = 0;
    let betCount = 0;
    let settled = 0;
    let configVersion = 1;
    await driveRedisRounds({
      runtime,
      clock,
      bets,
      stepMs: STEP_MS,
      rounds: ROUNDS,
      onStep: async (fresh) => {
        steps += 1;
        settled += fresh.filter((event) => event.type === 'engine.round_settled').length;
        const { roundId } = runtime.status;
        // Traffic of the bets service and of the gateways, at a pace unrelated to the rounds.
        if (roundId !== null && steps % 3 === 0) {
          betCount += 1;
          const betId = `b-${String(betCount)}`;
          const playerId = `p-${String(betCount % 53)}`;
          await writeBetsEvent(
            admin,
            betPlaced(roundId, betId, {
              playerId,
              slot: betCount % 2 === 0 ? 1 : 2,
              autoCashoutCents: betCount % 3 === 0 ? 101 + ((betCount * 37) % 900) : null,
              forcedCashoutCents: betCount % 5 === 0 ? 150 + ((betCount * 11) % 700) : 500_000,
            }),
          );
          if (betCount % 6 === 0) await writeBetsEvent(admin, cancelRequested(roundId, betId, playerId));
          if (betCount % 4 === 0) {
            await writeEngineCommand(admin, { type: 'gateway.cashout_requested', requestId: `req-${String(betCount)}`, playerId: `p-${String((betCount - 5) % 53)}`, betId: `b-${String(betCount - 5)}`, gatewayReceivedAtMs: clock.wallClockMs() });
          }
        }
        // The engine gives a round up now and then: voided rounds reveal their seed too.
        if (steps % 257 === 0) await runtime.abortRound();
        if (settled === Math.floor(ROUNDS / 2) && configVersion === 1) {
          configVersion = 2;
          await writeBetsEvent(admin, { type: 'bets.config_published', emittedAtMs: clock.wallClockMs(), snapshot: configSnapshot({ houseEdgeBps: 500, maxMultiplierCents: 900 }, 2) });
        }
        detector.check(await observer.capture());
      },
    });

    expect(detector.violations).toEqual([]);
    // The journal of the engine and of its adapters: no seed at all, revealed or not, no outcome.
    const journal = JSON.stringify(logger.lines);
    expect(logger.lines.length).toBeGreaterThan(ROUNDS * 4);
    expect([...journal.matchAll(HEX_256)].filter((match) => seeds.includes(match[0].toLowerCase()))).toEqual([]);
    expect(journal).not.toMatch(/crashPoint|crashElapsed|"seed"/);
    // The scan saw what it claims to have looked at.
    expect(runtime.stopReason).toBeNull();
    expect(detector.stats.reveals).toBeGreaterThanOrEqual(ROUNDS);
    expect(detector.stats.dumps).toBe(steps + 1);
    expect(detector.stats.scriptCommands).toBeGreaterThan(ROUNDS * 20);
    expect(detector.stats.sealedCommands).toBeGreaterThan(ROUNDS * 10);
    expect(detector.stats.messages).toBeGreaterThan(ROUNDS * 10);
    // Seeds do appear, all after their reveal: the scan knows how to find one.
    expect(detector.stats.seedOccurrences).toBeGreaterThan(ROUNDS * 6);
    const types = new Set(bets.applied.map((event) => event.type));
    expect(types).toEqual(
      new Set([
        'engine.round_opened',
        'engine.bet_registered',
        'engine.bet_refused',
        'engine.bet_unregistered',
        'engine.cancel_refused',
        'engine.round_started',
        'engine.cashout_decided',
        'engine.round_crashed',
        'engine.round_voided',
        'engine.round_settled',
      ]),
    );
    expect(new Set(bets.applied.flatMap((event) => (event.type === 'engine.cashout_decided' ? [event.kind] : [])))).toEqual(new Set(['MANUAL', 'AUTO', 'MAX_PAYOUT', 'MAX_MULTIPLIER']));
    process.stdout.write(`[engine secrecy on Redis] ${String(ROUNDS)} rounds, ${String(steps)} steps: ${JSON.stringify(detector.stats)}\n`);
  }, 600_000);

  it('the scan is not blind: a seed, an outcome field, a time to live or a foreign key planted in Redis during a sealed round is found', async () => {
    const chain = testChain(20, 'redis-secrecy-planted');
    const seeds = Array.from(chain.seeds(), (entry) => entry.seed);
    const clock = new ManualClock();
    const { runtime, redis } = await startEngine(chain, clock);
    const detector = new LeakDetector(seeds, await observer.engineSources(IDENTITY.connectionName));
    clock.advance(1_000);
    await runtime.step();
    detector.check(await observer.capture());
    expect(detector.violations).toEqual([]);

    const rules = async (): Promise<string[]> => {
      detector.violations.length = 0;
      detector.check(await observer.capture());
      return [...new Set(detector.violations.map((violation) => violation.rule))].sort();
    };
    // The seed of the round in progress, through the engine's own write path.
    await runEngineWrite(redis, 1, [{ kind: 'BROADCAST', json: JSON.stringify({ hint: seeds[0] }) }]);
    expect(await rules()).toEqual(['SEED_BEFORE_REVEAL', 'SEED_IN_SCRIPT_ARGUMENTS']);
    // The fingerprint of the NEXT round is the seed of this one: seed 1 is no better.
    await runEngineWrite(redis, 1, [{ kind: 'SNAPSHOT', json: JSON.stringify({ state: 'RUNNING', next: seeds[1] }) }]);
    expect(await rules()).toEqual(['SEED_BEFORE_REVEAL', 'SEED_IN_SCRIPT_ARGUMENTS']);
    await runEngineWrite(redis, 1, [{ kind: 'SNAPSHOT', json: JSON.stringify({ state: 'RUNNING', crashPointCents: 250 }) }]);
    expect(await rules()).toEqual(['OUTCOME_FIELD_WHILE_SEALED']);
    // Written outside the scripts, by the engine's connection.
    await redis.set('shivala:round:next-crash', '12345');
    expect(await rules()).toEqual(['OUTCOME_FIELD_WHILE_SEALED', 'UNEXPECTED_ENGINE_COMMAND', 'UNEXPECTED_KEY']);
    await redis.del('shivala:round:next-crash');
    await runEngineWrite(redis, 1, [{ kind: 'SNAPSHOT', json: '{}' }]);
    await redis.pexpire(REDIS_KEYS.roundSnapshot, 17_000);
    expect(await rules()).toEqual(['KEY_WITH_TIME_TO_LIVE', 'UNEXPECTED_ENGINE_COMMAND']);
  });
});

// ---------------------------------------------------------------------------
// Non-interference
// ---------------------------------------------------------------------------

const NI_STEP_MS = 50;

/** A chain whose first seed gives a crash point accepted by `accept`. Deterministic. */
function chainWithFirstCrash(label: string, accept: (crashPointCents: number) => boolean): { chain: SeedChain; crashPointCents: number } {
  for (let i = 0; i < 50_000; i += 1) {
    const chain = testChain(8, `${label}-${String(i)}`);
    const crashPointCents = crashPointOf(chain.seedAt(0));
    if (accept(crashPointCents)) return { chain, crashPointCents };
  }
  throw new Error('no fictitious chain matches');
}

/** Traffic applied at fixed instants, identical in every run. */
async function traffic(redis: Redis, atMs: number): Promise<void> {
  const roundId = 'r-000001';
  const cashout = (requestId: string, playerId: string, betId: string) =>
    writeEngineCommand(redis, { type: 'gateway.cashout_requested', requestId, playerId, betId, gatewayReceivedAtMs: 1 });
  switch (atMs) {
    case 500:
      await writeBetsEvent(redis, betPlaced(roundId, 'b-1'));
      return;
    case 1_500:
      await writeBetsEvent(redis, betPlaced(roundId, 'b-2', { playerId: 'player-2', autoCashoutCents: 103, slot: 2 }));
      await writeBetsEvent(redis, betPlaced(roundId, 'b-3', { playerId: 'player-3', autoCashoutCents: 5_000 }));
      return;
    case 2_500:
      await writeBetsEvent(redis, cancelRequested(roundId, 'b-1'));
      await writeBetsEvent(redis, betPlaced(roundId, 'b-4', { playerId: 'player-4', forcedCashoutCents: 104 }));
      await writeBetsEvent(redis, betPlaced(roundId, 'b-5', { playerId: 'player-5', forcedCashoutCents: 9_000 }));
      return;
    case 3_000:
      await writeBetsEvent(redis, { type: 'bets.config_published', emittedAtMs: 1, snapshot: configSnapshot({ houseEdgeBps: 700, maxMultiplierCents: 900 }, 2) });
      return;
    case 4_000:
      await cashout('req-early', 'player-5', 'b-5');
      return;
    case BETTING_MS + 50:
      await writeBetsEvent(redis, betPlaced(roundId, 'b-late'));
      await writeBetsEvent(redis, cancelRequested(roundId, 'b-2', 'player-2'));
      return;
    case BETTING_MS + 200:
      await cashout('req-1', 'player-5', 'b-5');
      await cashout('req-2', 'player-9', 'b-unknown');
      return;
    case BETTING_MS + 450:
      await cashout('req-1', 'player-5', 'b-5');
      await writeBetsEvent(redis, betPlaced('r-000002', 'b-next'));
      return;
    default:
  }
}

/** Stream entry identifiers are the server time of the append: the same fact, another instant. */
const STREAM_ID = /\b\d{13}-\d+\b/g;

/**
 * One observed run on a flushed database: everything Redis saw and holds, step by step, with
 * the commitment to the seed masked (it is public, and by construction differs with the seed).
 */
async function observedRun(chain: SeedChain, untilMs: number): Promise<{ steps: string[]; commands: number }> {
  await admin.flushdb();
  observer.reset();
  await publishGameConfig(admin, configSnapshot());
  await observer.capture();
  const clock = new ManualClock();
  const { runtime, redis } = await startEngine(chain, clock);
  const engineSources = await observer.engineSources(IDENTITY.connectionName);
  const seedHash = chain.seedHashAt(0);
  const steps: string[] = [];
  let commands = 0;
  const record = async (): Promise<void> => {
    const capture = await observer.capture();
    const relevant = capture.commands
      .filter((command) => command.source === 'lua' || engineSources.has(command.source))
      // The name of the client connection is set once, at connection; its address is not compared.
      .map((command) => [command.source === 'lua' ? 'lua' : 'engine', ...command.args]);
    commands += relevant.length;
    const text = JSON.stringify({ at: clock.monotonicMs(), status: runtime.status, commands: relevant, keys: capture.keys, entries: capture.newEntries });
    steps.push(text.replaceAll(seedHash, '<seedHash>').replace(STREAM_ID, '<id>'));
  };
  await record();
  for (let at = NI_STEP_MS; at <= untilMs; at += NI_STEP_MS) {
    await traffic(admin, at);
    clock.advanceTo(at);
    await runtime.step();
    await record();
  }
  await runtime.stop();
  redis.disconnect();
  return { steps, commands };
}

describe('engine on Redis — non-interference: nothing in Redis depends on the outcome before the crash (SPEC §3)', () => {
  // Pairs of crash points: far apart, close, one hundredth apart, and around the thresholds of the traffic.
  const PAIRS: readonly (readonly [number, number])[] = [
    [110, 5_000],
    [150, 151],
    [200, 201],
    [104, 105],
    [300, 900],
    [103, 104],
    [250, 99_999],
    [120, 121],
  ];

  it.each(PAIRS)('two engines that differ only by the seed (crash near %i and %i hundredths) leave identical transcripts until the earlier crash', async (lowCents, highCents) => {
    const low = chainWithFirstCrash(`ni-low-${String(lowCents)}`, (cents) => cents === lowCents);
    const high = chainWithFirstCrash(`ni-high-${String(highCents)}`, (cents) => (highCents > 1_000 ? cents >= highCents : cents === highCents));
    const crashAtMs = BETTING_MS + elapsedMsToReach(low.crashPointCents, K);
    // Last step strictly before the crash instant of the shorter round, then a few steps beyond it.
    const lastSealedStep = Math.ceil(crashAtMs / NI_STEP_MS) - 1;
    const untilMs = (lastSealedStep + 4) * NI_STEP_MS;

    const a = await observedRun(low.chain, untilMs);
    const b = await observedRun(high.chain, untilMs);

    expect(a.steps.length).toBe(b.steps.length);
    for (let step = 0; step <= lastSealedStep; step += 1) {
      expect(a.steps[step], `step ${String(step)} (${String(step * NI_STEP_MS)} ms)`).toBe(b.steps[step]);
    }
    // The comparison is not vacuous: commands were compared, and once the shorter round has
    // crashed the two transcripts do differ.
    expect(a.commands).toBeGreaterThan(40);
    expect(a.steps.slice(lastSealedStep + 1)).not.toEqual(b.steps.slice(lastSealedStep + 1));
    expect(a.steps.slice(lastSealedStep + 1).join('')).toContain('engine.round_crashed');
  });
});

}); // engine on Redis / secrecy
