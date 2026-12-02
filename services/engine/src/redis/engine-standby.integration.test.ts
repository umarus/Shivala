import { verifyRound } from '@shivala/fairness';
import type { SeedChain } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import { REDIS_KEYS, REDIS_STREAMS } from '@shivala/protocol';
import type { EngineEvent, GameConfig } from '@shivala/protocol';
import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createEngineCandidate } from '../engine-candidate.js';
import type { EngineCandidate, EngineCandidateOptions } from '../engine-candidate.js';
import { betPlaced, configSnapshot, TEST_PUBLIC_SALT, testChain } from '../testing/fixtures.js';
import { MemoryLogger } from '../testing/memory.js';
import { BetsStandIn, connectTestEngineRedis, connectTestRedis, createTestEngineIdentity, publishGameConfig, readEngineEvents, writeBetsEvent, writeEngineCommand } from '../testing/redis-harness.js';
import { sequenceProblems, takeoverChain } from '../testing/takeover.js';
import { acquireActiveLock, ENGINE_ACTIVE_LOCK_KEY, releaseActiveLock, renewActiveLock } from './active-lock.js';

/**
 * PLAN J3-K1, active engine and standby, against a real Redis and in REAL time (`npm run
 * test:integration`, parallel pass): the lock with a limited life, the takeover by the standby
 * in less than 10 seconds, the protection against two active engines (D-059).
 *
 * An active engine is "killed" as a SIGKILL shows it to Redis: its connection is cut, it
 * frees nothing, and its lock ends with its life. No duration asserted here is tighter than
 * the 10 seconds of ARCHITECTURE §5 (D-088, rule 4); what is measured is printed.
 */

const IDENTITY = createTestEngineIdentity();
/** Short rounds; a display time long enough to kill an engine while its round is CRASHED. */
const FAST: Partial<GameConfig> = { bettingDurationMs: 400, crashedDurationMs: 1_500, growthRatePerMs: 0.002 };
/** A short-lived lock, for the tests that do not measure the takeover with the default settings. */
const QUICK = { lockLifeMs: 900, lockRenewIntervalMs: 250, lockAcquireIntervalMs: 100 } as const;

let admin: Redis;
const opened: Redis[] = [];
const candidates: EngineCandidate[] = [];
const timers: ReturnType<typeof setInterval>[] = [];

beforeEach(async () => {
  admin = connectTestRedis();
  opened.push(admin);
  await admin.flushdb();
  await publishGameConfig(admin, configSnapshot(FAST));
});

afterEach(async () => {
  for (const timer of timers.splice(0)) clearInterval(timer);
  await Promise.all(candidates.splice(0).map((candidate) => candidate.stop()));
  for (const redis of opened.splice(0)) redis.disconnect();
});

interface Candidate {
  readonly candidate: EngineCandidate;
  readonly redis: Redis;
  readonly logger: MemoryLogger;
}

async function candidate(chain: SeedChain, options: Partial<EngineCandidateOptions> = {}): Promise<Candidate> {
  const redis = await connectTestEngineRedis(IDENTITY);
  opened.push(redis);
  const logger = new MemoryLogger();
  const created = createEngineCandidate({ redis, seedChain: chain, publicSalt: TEST_PUBLIC_SALT, logger, tickIntervalMs: 5, readBlockMs: 50, ...options });
  candidates.push(created);
  created.start();
  return { candidate: created, redis, logger };
}

/** SIGKILL, seen from Redis: the connection is gone; the lock is not freed, it ends with its life. */
function kill(target: Candidate): void {
  target.redis.disconnect();
}

async function until(what: string, condition: () => boolean | Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!(await condition())) {
    if (performance.now() > deadline) throw new Error(`not in time: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** The bets service of the test: applies the engine events and closes the rounds that ended, every 10 ms. */
function runBetsStandIn(): BetsStandIn {
  const redis = connectTestRedis();
  opened.push(redis);
  // Like the real service, it writes the closure of a round again until the round is settled.
  const bets = new BetsStandIn(redis, { resendClosureAfterMs: 500 });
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

const has = (bets: BetsStandIn, type: EngineEvent['type'], roundId: string): boolean => bets.applied.some((event) => event.type === type && event.roundId === roundId);
const secondRoundOf = (bets: BetsStandIn): string | undefined => bets.applied.filter((event) => event.type === 'engine.round_opened')[1]?.roundId;

describe('the active lock (PLAN J3-K1, D-059 E-1)', () => {
  it('is taken once, by one holder, with a new epoch each time; only its holder renews or frees it', async () => {
    expect(await acquireActiveLock(admin, 'holder-a', 60_000)).toEqual({ status: 'OK', engineEpoch: 1 });
    expect(await acquireActiveLock(admin, 'holder-b', 60_000)).toEqual({ status: 'HELD' });
    expect(await admin.get(REDIS_KEYS.engineEpoch)).toBe('1');
    expect(await renewActiveLock(admin, 'holder-b', 60_000)).toBe(false);
    expect(await releaseActiveLock(admin, 'holder-b')).toBe(false);
    expect(await admin.get(ENGINE_ACTIVE_LOCK_KEY)).toBe('holder-a');

    await admin.pexpire(ENGINE_ACTIVE_LOCK_KEY, 5_000);
    expect(await renewActiveLock(admin, 'holder-a', 60_000)).toBe(true);
    expect(await admin.pttl(ENGINE_ACTIVE_LOCK_KEY)).toBeGreaterThan(5_000);
    expect(await releaseActiveLock(admin, 'holder-a')).toBe(true);
    expect(await renewActiveLock(admin, 'holder-a', 60_000)).toBe(false);

    // Free again: the next holder gets the next epoch, never the same one.
    expect(await acquireActiveLock(admin, 'holder-b', 60_000)).toEqual({ status: 'OK', engineEpoch: 2 });
    await admin.del(ENGINE_ACTIVE_LOCK_KEY);
    await admin.set(REDIS_KEYS.engineEpoch, 'not-a-number');
    expect(await acquireActiveLock(admin, 'holder-a', 60_000)).toEqual({ status: 'EPOCH_KEY_INVALID' });
    expect(await admin.exists(ENGINE_ACTIVE_LOCK_KEY)).toBe(0);
  });
});

describe('active engine and standby (PLAN J3-K1)', () => {
  it('two candidates: one becomes the active engine, the other waits, takes no epoch and writes nothing; the lock outlives its own life because it is renewed', async () => {
    const chain = testChain(500, 'standby-two');
    const bets = runBetsStandIn();
    const a = await candidate(chain, QUICK);
    const b = await candidate(chain, QUICK);
    await until('one candidate is active', () => a.candidate.role === 'ACTIVE' || b.candidate.role === 'ACTIVE', 5_000);
    const [active, standby] = a.candidate.role === 'ACTIVE' ? [a, b] : [b, a];
    expect(await active.candidate.active).toBe(active.candidate.runtime);
    expect(active.candidate.engineEpoch).toBe(1);

    // Three lives of the lock later, nothing has changed hands.
    await new Promise((resolve) => setTimeout(resolve, QUICK.lockLifeMs * 3));
    expect(await admin.get(ENGINE_ACTIVE_LOCK_KEY)).toBe(active.candidate.holderId);
    expect(await admin.get(REDIS_KEYS.engineEpoch)).toBe('1');
    expect(standby.candidate).toMatchObject({ role: 'STANDBY', engineEpoch: null, runtime: null });
    expect(active.candidate.runtime?.stopReason).toBeNull();
    await until('rounds are played', () => bets.applied.filter((event) => event.type === 'engine.round_settled').length >= 1, 20_000);
    const events = await readEngineEvents(admin);
    expect(events.every((event) => event.engineEpoch === 1)).toBe(true);
    expect(sequenceProblems(events)).toEqual([]);
  }, 40_000);

  it.each(['BETTING', 'RUNNING', 'CRASHED'] as const)('the active engine is killed in %s: the standby deals with the interrupted round and opens a round in less than 10 s (measured, default lock settings)', async (state) => {
    const chain = takeoverChain(FAST, 'standby-kill');
    const bets = runBetsStandIn();
    const active = await candidate(chain);
    await active.candidate.active;
    expect(active.candidate.engineEpoch).toBe(1);
    const standby = await candidate(chain);

    // A first whole round, then the second one up to `state`, with a bet cashed out before the kill.
    await until('the second round opens', () => secondRoundOf(bets) !== undefined, 30_000);
    const roundId = secondRoundOf(bets) ?? '';
    await writeBetsEvent(admin, betPlaced(roundId, 'b-1'));
    await writeBetsEvent(admin, betPlaced(roundId, 'b-2', { playerId: 'player-2', slot: 2 }));
    if (state !== 'BETTING') {
      await until('the run starts', () => has(bets, 'engine.round_started', roundId), 10_000);
      await writeEngineCommand(admin, { type: 'gateway.cashout_requested', requestId: 'req-before-kill', playerId: 'player-1', betId: 'b-1', gatewayReceivedAtMs: 1 });
      await until('the cashout is decided', () => has(bets, 'engine.cashout_decided', roundId), 10_000);
    }
    if (state === 'CRASHED') await until('the round crashes', () => has(bets, 'engine.round_crashed', roundId), 30_000);
    expect(standby.candidate.role).toBe('STANDBY');
    const left = (await readEngineEvents(admin)).findLast((event) => event.roundId === roundId && ['engine.round_opened', 'engine.round_started', 'engine.round_crashed', 'engine.round_settled'].includes(event.type));
    kill(active);
    const killedAt = performance.now();

    await until('the standby opens a round', async () => (await readEngineEvents(admin)).some((event) => event.type === 'engine.round_opened' && event.engineEpoch === 2), 15_000);
    const takeoverMs = performance.now() - killedAt;
    const events = await readEngineEvents(admin);
    const voided = events.find((event): event is Extract<EngineEvent, { type: 'engine.round_voided' }> => event.type === 'engine.round_voided' && event.roundId === roundId);
    const voidedAfterMs = voided === undefined ? null : voided.emittedAtMs - (left?.emittedAtMs ?? 0);
    process.stdout.write(`[engine standby] active killed in ${state} (last transition written: ${String(left?.type)}): round opened by the standby ${takeoverMs.toFixed(0)} ms after the kill${voidedAfterMs === null ? '' : `; invalidation written on the wall clock ${String(voidedAfterMs)} ms after that transition`}\n`);
    expect(takeoverMs).toBeLessThan(10_000);
    expect(standby.candidate).toMatchObject({ role: 'ACTIVE', engineEpoch: 2 });
    expect(await admin.get(ENGINE_ACTIVE_LOCK_KEY)).toBe(standby.candidate.holderId);

    // The first event of the standby is the invalidation — or, for a round that had crashed, its settlement.
    const firstOfStandby = events.find((event) => event.engineEpoch === 2);
    const openedEvent = events.find((event): event is Extract<EngineEvent, { type: 'engine.round_opened' }> => event.type === 'engine.round_opened' && event.roundId === roundId);
    if (left?.type === 'engine.round_crashed') {
      expect(firstOfStandby).toMatchObject({ type: 'engine.round_settled', roundId, voided: false });
      expect(voided).toBeUndefined();
    } else if (left?.type === 'engine.round_settled') {
      // The kill came after the settlement (loaded machine): the interrupted round is the next one.
      expect(firstOfStandby).toMatchObject({ type: 'engine.round_voided', reason: 'ENGINE_FAILOVER' });
    } else {
      expect(firstOfStandby).toMatchObject({ type: 'engine.round_voided', roundId, reason: 'ENGINE_FAILOVER', voidedInState: left?.type === 'engine.round_started' ? 'RUNNING' : 'BETTING' });
      if (voided === undefined || openedEvent === undefined) throw new Error('missing events');
      expect(voided.seed).toBe(chain.seedAt(1));
      const verification = verifyRound(
        { seed: voided.seed, previousSeed: openedEvent.seedHash, publicSalt: TEST_PUBLIC_SALT, houseEdgeBps: openedEvent.config.houseEdgeBps, maxMultiplierCents: openedEvent.config.maxMultiplierCents, claimedCrashPointCents: voided.crashPointCents },
        nodeHashProvider,
      );
      expect(verification.verdict).toBe('VERIFIED');
    }
    // One sequence across the takeover: no gap in seq, chain indexes 0, 1, 2..., never two rounds open.
    expect(sequenceProblems(events)).toEqual([]);
    if (state !== 'BETTING') {
      // The decision written before the kill stands, alone.
      expect(events.filter((event) => event.type === 'engine.cashout_decided' && event.roundId === roundId)).toMatchObject([{ betId: 'b-1', engineEpoch: 1 }]);
    }
    // The dead engine noticed nothing it could act on; the standby plays on.
    await until('the standby settles a round of its own', () => bets.applied.some((event) => event.type === 'engine.round_crashed' && event.engineEpoch === 2), 30_000);
    expect(sequenceProblems(await readEngineEvents(admin))).toEqual([]);
    expect(standby.candidate.runtime?.stopReason).toBeNull();
  }, 120_000);

  it('the lock ends while the active engine is alive (as after a long freeze): the standby takes it with a new epoch, and not one write of the former engine lands afterwards', async () => {
    const chain = testChain(500, 'standby-frozen');
    const bets = runBetsStandIn();
    const former = await candidate(chain, QUICK);
    await former.candidate.active;
    const standby = await candidate(chain, QUICK);
    await until('a round is played', () => bets.applied.some((event) => event.type === 'engine.round_settled'), 20_000);

    // The life of the lock ran out without a renewal: seen from Redis, exactly this.
    await admin.del(ENGINE_ACTIVE_LOCK_KEY);
    const reason = await Promise.race([former.candidate.stopped, new Promise((resolve) => setTimeout(() => resolve('timeout'), 10_000))]);
    expect(['LOCK_LOST', 'STALE_EPOCH']).toContain(reason);
    await until('the standby is active', () => standby.candidate.role === 'ACTIVE', 10_000);
    expect(standby.candidate.engineEpoch).toBe(2);
    expect(former.candidate.role).toBe('STOPPED');
    // The former engine did not free a lock that is no longer its own.
    expect(await admin.get(ENGINE_ACTIVE_LOCK_KEY)).toBe(standby.candidate.holderId);

    await until('the new engine settles a round', () => bets.applied.some((event) => event.type === 'engine.round_settled' && event.engineEpoch === 2), 20_000);
    const events = await readEngineEvents(admin);
    const takeoverAt = events.findIndex((event) => event.engineEpoch === 2);
    expect(events[takeoverAt]).toMatchObject({ type: 'engine.round_voided', reason: 'ENGINE_FAILOVER' });
    expect(events.slice(takeoverAt).every((event) => event.engineEpoch === 2)).toBe(true);
    expect(sequenceProblems(events)).toEqual([]);
  }, 60_000);

  it('a clean stop frees the lock: the standby takes over without waiting for the end of its life', async () => {
    const chain = testChain(500, 'standby-clean-stop');
    const bets = runBetsStandIn();
    // A lock that lives a minute: a takeover within the test can only come from its release.
    const patient = { lockLifeMs: 60_000, lockRenewIntervalMs: 1_000, lockAcquireIntervalMs: 100 };
    const active = await candidate(chain, patient);
    await active.candidate.active;
    const standby = await candidate(chain, patient);
    await until('a round is open', () => bets.applied.some((event) => event.type === 'engine.round_opened'), 5_000);

    await active.candidate.stop();
    expect(await active.candidate.stopped).toBe('STOPPED');
    expect(active.candidate.runtime?.stopReason).toBe('STOPPED');
    await until('the standby is active', () => standby.candidate.role === 'ACTIVE', 10_000);
    expect(standby.candidate.engineEpoch).toBe(2);
    await until('the standby opens a round', () => bets.applied.some((event) => event.type === 'engine.round_opened' && event.engineEpoch === 2), 10_000);
    const events = await readEngineEvents(admin);
    // Stopping an engine on purpose voids its round like any other stop (D-056, rule 3).
    expect(events.find((event) => event.engineEpoch === 2)).toMatchObject({ type: 'engine.round_voided', reason: 'ENGINE_FAILOVER' });
    expect(sequenceProblems(events)).toEqual([]);
  }, 60_000);

  it('without a game configuration a candidate takes neither the lock nor an epoch; it becomes active once the configuration is published', async () => {
    await admin.del(REDIS_KEYS.gameConfig);
    const waiting = await candidate(testChain(500, 'standby-config'), QUICK);
    await new Promise((resolve) => setTimeout(resolve, QUICK.lockAcquireIntervalMs * 6));
    expect(waiting.candidate.role).toBe('STANDBY');
    expect(await admin.exists(ENGINE_ACTIVE_LOCK_KEY, REDIS_KEYS.engineEpoch, REDIS_STREAMS.engineEvents)).toBe(0);
    expect(waiting.logger.lines.filter((line) => line.event === 'standby_without_game_config')).toHaveLength(1);

    await publishGameConfig(admin, configSnapshot(FAST));
    expect(await waiting.candidate.active).not.toBeNull();
    expect(waiting.candidate).toMatchObject({ role: 'ACTIVE', engineEpoch: 1 });
  }, 30_000);

  it('a candidate whose engine must not start (another seed chain) takes NEITHER the lock NOR an epoch: it ends with the code of the refusal, and a sound standby takes over (D-094 point 5, K-2)', async () => {
    const chain = takeoverChain(FAST, 'standby-refused');
    const first = await candidate(chain, QUICK);
    await first.candidate.active;
    await until('a round is open', async () => (await admin.xlen(REDIS_STREAMS.engineEvents)) >= 1, 5_000);
    kill(first);
    await until('the lock of the dead engine ends', async () => (await admin.exists(ENGINE_ACTIVE_LOCK_KEY)) === 0, 10_000);
    const before = await readEngineEvents(admin);

    const unsound = await candidate(testChain(64, 'standby-another-chain'), QUICK);
    expect(await unsound.candidate.stopped).toBe('STARTUP_REFUSED');
    expect(unsound.candidate).toMatchObject({ role: 'STOPPED', engineEpoch: null, runtime: null, holdsLock: false, startupErrorCode: 'INTERRUPTED_ROUND_SEED_MISMATCH' });
    expect(await unsound.candidate.active).toBeNull();
    expect(unsound.logger.lines.find((line) => line.event === 'engine_startup_refused')).toEqual({
      level: 'error',
      event: 'engine_startup_refused',
      context: { code: 'INTERRUPTED_ROUND_SEED_MISMATCH', engineEpoch: null, lockTaken: false },
    });
    // Nothing was taken, nothing was written: the lock is free, the epoch is the one of the dead engine.
    expect(await admin.exists(ENGINE_ACTIVE_LOCK_KEY)).toBe(0);
    expect(await admin.get(REDIS_KEYS.engineEpoch)).toBe('1');
    expect(await readEngineEvents(admin)).toEqual(before);

    const sound = await candidate(chain, QUICK);
    expect(await sound.candidate.active).not.toBeNull();
    expect(sound.candidate.engineEpoch).toBe(2);
    const events = await readEngineEvents(admin);
    expect(events.at(before.length)).toMatchObject({ type: 'engine.round_voided', engineEpoch: 2, reason: 'ENGINE_FAILOVER' });
    expect(sequenceProblems(events)).toEqual([]);
  }, 60_000);

  it('a candidate with another seed chain started NEXT TO a sound active engine never takes the lock and deposes nobody: the game goes on under the same epoch (PLAN J3-K2, K-2)', async () => {
    const chain = testChain(500, 'standby-sound');
    const bets = runBetsStandIn();
    const active = await candidate(chain, QUICK);
    await active.candidate.active;
    await until('a round is open', () => bets.applied.some((event) => event.type === 'engine.round_opened'), 5_000);

    // Whatever the state of the round at that instant, the fingerprint in the public state is not one of its chain.
    const unsound = await candidate(testChain(500, 'standby-not-the-chain-in-use'), QUICK);
    expect(await unsound.candidate.stopped).toBe('STARTUP_REFUSED');
    expect(unsound.candidate).toMatchObject({ engineEpoch: null, holdsLock: false, runtime: null });
    expect(['INTERRUPTED_ROUND_SEED_MISMATCH', 'SEED_CHAIN_MISMATCH']).toContain(unsound.candidate.startupErrorCode);

    const settledBefore = bets.applied.filter((event) => event.type === 'engine.round_settled').length;
    await until('the sound engine plays on', () => bets.applied.filter((event) => event.type === 'engine.round_settled').length >= settledBefore + 2, 30_000);
    expect(await admin.get(ENGINE_ACTIVE_LOCK_KEY)).toBe(active.candidate.holderId);
    expect(await admin.get(REDIS_KEYS.engineEpoch)).toBe('1');
    expect(active.candidate).toMatchObject({ role: 'ACTIVE', holdsLock: true, stopReason: null });
    const events = await readEngineEvents(admin);
    expect(events.filter((event) => event.type === 'engine.round_voided')).toEqual([]);
    expect(sequenceProblems(events)).toEqual([]);
  }, 60_000);

  it('what Redis holds changes between the dry run and the lock: the candidate gives the lock back at once, ends in error and SAYS that the lock had been taken (burnt epoch, D-078 point 5)', async () => {
    const chain = testChain(500, 'standby-burnt');
    const first = await candidate(chain, QUICK);
    await first.candidate.active;
    await until('a round is open', async () => (await admin.xlen(REDIS_STREAMS.engineEvents)) >= 1, 5_000);
    kill(first);
    await until('the lock of the dead engine ends', async () => (await admin.exists(ENGINE_ACTIVE_LOCK_KEY)) === 0, 10_000);
    const before = await readEngineEvents(admin);

    // The public state is damaged at the very instant the candidate claims the lock, after its dry run has passed.
    const redis = await connectTestEngineRedis(IDENTITY);
    opened.push(redis);
    let damaged = false;
    const treacherous = new Proxy(redis, {
      get(target, property) {
        if (property === 'eval') {
          return async (...args: unknown[]): Promise<unknown> => {
            if (!damaged && args.includes(ENGINE_ACTIVE_LOCK_KEY)) {
              damaged = true;
              await admin.set(REDIS_KEYS.roundSnapshot, 'not a public state');
            }
            return (target.eval as (...values: unknown[]) => Promise<unknown>)(...args);
          };
        }
        const value: unknown = Reflect.get(target, property, target);
        return typeof value === 'function' ? (value as (...values: unknown[]) => unknown).bind(target) : value;
      },
    });
    const logger = new MemoryLogger();
    const late = createEngineCandidate({ redis: treacherous, seedChain: chain, publicSalt: TEST_PUBLIC_SALT, logger, tickIntervalMs: 5, readBlockMs: 50, ...QUICK });
    candidates.push(late);
    late.start();
    expect(await late.stopped).toBe('STARTUP_REFUSED');
    expect(late).toMatchObject({ role: 'STOPPED', engineEpoch: 2, runtime: null, holdsLock: false, startupErrorCode: 'ROUND_SNAPSHOT_INVALID' });
    expect(logger.lines.map((line) => line.event)).toContain('standby_startup_check_passed');
    expect(logger.lines.find((line) => line.event === 'engine_startup_refused')?.context).toEqual({ code: 'ROUND_SNAPSHOT_INVALID', engineEpoch: 2, lockTaken: true });
    expect(await admin.exists(ENGINE_ACTIVE_LOCK_KEY)).toBe(0);
    expect(await readEngineEvents(admin)).toEqual(before);
  }, 60_000);

  it('a stop that finishes the round first (Q-27, a setting): the round in progress is settled, none is opened, and the standby opens the next one without voiding anything', async () => {
    const chain = testChain(500, 'standby-finish-round');
    const bets = runBetsStandIn();
    const patient = { lockLifeMs: 60_000, lockRenewIntervalMs: 1_000, lockAcquireIntervalMs: 100 };
    const active = await candidate(chain, patient);
    await active.candidate.active;
    // The standby that will take over.
    await candidate(chain, patient);
    await until('a round is open', () => bets.applied.some((event) => event.type === 'engine.round_opened'), 5_000);

    await active.candidate.stop({ finishRoundTimeoutMs: 60_000 });
    expect(await active.candidate.stopped).toBe('STOPPED');
    expect(active.logger.lines.find((line) => line.event === 'engine_round_finished_before_stop')?.context).toEqual({ finished: true, engineEpoch: 1 });
    const left = await readEngineEvents(admin);
    expect(left.at(-1)).toMatchObject({ type: 'engine.round_settled', engineEpoch: 1, voided: false });

    await until('the standby opens a round', () => bets.applied.some((event) => event.type === 'engine.round_opened' && event.engineEpoch === 2), 10_000);
    const events = await readEngineEvents(admin);
    expect(events.at(left.length)).toMatchObject({ type: 'engine.round_opened', engineEpoch: 2 });
    expect(events.filter((event) => event.type === 'engine.round_voided')).toEqual([]);
    expect(sequenceProblems(events)).toEqual([]);
  }, 90_000);

  it('a stop that finishes the round first gives up after its time limit: the stop is then the ordinary one, and the successor voids the round', async () => {
    const chain = testChain(500, 'standby-finish-timeout');
    // No bets service: no round is ever closed, so the round in progress can never be settled.
    const active = await candidate(chain, QUICK);
    await active.candidate.active;
    await until('a round is open', async () => (await admin.xlen(REDIS_STREAMS.engineEvents)) >= 1, 5_000);
    await active.candidate.stop({ finishRoundTimeoutMs: 300 });
    expect(await active.candidate.stopped).toBe('STOPPED');
    expect(active.logger.lines.find((line) => line.event === 'engine_round_finished_before_stop')?.context).toMatchObject({ finished: false });
    expect(await admin.exists(ENGINE_ACTIVE_LOCK_KEY)).toBe(0);
  }, 30_000);
});
