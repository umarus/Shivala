import type { SeedChain } from '@shivala/fairness';
import { describe, expect, it } from 'vitest';

import { checkStartup, createEngineRuntime } from './engine-runtime.js';
import { resolveStartupPosition } from './redis/startup.js';
import type { StartupPosition } from './redis/startup.js';
import { EngineStartupError } from './seed-source.js';
import { configSnapshot, TEST_PUBLIC_SALT, testChain } from './testing/fixtures.js';
import { driveRounds } from './testing/round-driver.js';
import { leaveRoundIn, startStation, tailOf, writtenBy } from './testing/takeover.js';
import type { LeftState, Station } from './testing/takeover.js';

/**
 * PLAN J3-K2, D-094 point 5 (K-2): the DRY RUN of the start-up. `checkStartup` must refuse
 * exactly what the real start refuses, from what a previous engine wrote, without writing or
 * logging anything — so that a candidate that would refuse to start never takes the lock.
 */

/** The position an engine of the next epoch would start from, read the way `startup.ts` reads Redis. */
function positionAfter(stations: readonly Station[]): StartupPosition {
  const written = writtenBy(stations);
  const last = written.events.at(-1);
  return resolveStartupPosition(stations.length + 1, {
    gameConfig: JSON.stringify(configSnapshot()),
    eventCursor: last === undefined ? null : JSON.stringify({ engineEpoch: last.engineEpoch, lastSeq: last.seq }),
    chainCursor: written.chainCursor === null ? null : JSON.stringify(written.chainCursor),
    eventStreamLength: written.events.length,
    lastEventPayload: last === undefined ? null : JSON.stringify(last),
    roundSnapshot: written.snapshot,
    lastRoundTail: tailOf(written.events),
  });
}

function codeOf(call: () => void): string | null {
  try {
    call();
    return null;
  } catch (error) {
    if (error instanceof EngineStartupError) return error.code;
    throw error;
  }
}

const OTHER_CHAIN: SeedChain = testChain(64, 'not-the-chain-in-use');

describe('checkStartup — the dry run of the start-up (D-094 point 5)', () => {
  it('a new Redis: any chain passes, and nothing is known of a last round', () => {
    const position = positionAfter([]);
    expect(position).toMatchObject({ nextChainIndex: 0, interruptedRound: null, lastRoundSeedHash: null });
    expect(codeOf(() => checkStartup({ seedChain: OTHER_CHAIN, publicSalt: TEST_PUBLIC_SALT }, position))).toBeNull();
  });

  it.each(['BETTING', 'RUNNING', 'CRASHED', 'VOIDED'] as const)('round left in %s: the chain in use passes, another chain is refused', (left: LeftState) => {
    const { chain, first } = leaveRoundIn(left);
    const position = positionAfter([first]);
    expect(position.lastRoundSeedHash).toBe(chain.seedHashAt(1));
    expect(codeOf(() => checkStartup({ seedChain: chain, publicSalt: TEST_PUBLIC_SALT }, position))).toBeNull();
    expect(codeOf(() => checkStartup({ seedChain: OTHER_CHAIN, publicSalt: TEST_PUBLIC_SALT }, position))).toBe('INTERRUPTED_ROUND_SEED_MISMATCH');
  });

  it.each(['CRASHED', 'VOIDED'] as const)('round left in %s: another public salt is refused (the outcome written is not the one of the seed under that salt)', (left: LeftState) => {
    const { chain, first } = leaveRoundIn(left);
    expect(codeOf(() => checkStartup({ seedChain: chain, publicSalt: 'another-fictitious-salt' }, positionAfter([first])))).toBe('INTERRUPTED_ROUND_OUTCOME_MISMATCH');
  });

  it('last round settled, none in progress: another chain is refused all the same (SEED_CHAIN_MISMATCH), a chain too short as well', () => {
    const chain = testChain(64, 'settled');
    const first = startStation(chain, []);
    driveRounds({ machine: first.machine, clock: first.clock, output: first.output, stepMs: 100, rounds: 2 });
    first.machine.requestStopAfterRound();
    // `driveRounds` counts the settlements from the first output: the third one is the round that was in progress.
    driveRounds({ machine: first.machine, clock: first.clock, output: first.output, stepMs: 100, rounds: 3 });
    const position = positionAfter([first]);
    expect(position).toMatchObject({ nextChainIndex: 3, interruptedRound: null, lastRoundSeedHash: chain.seedHashAt(2) });
    expect(codeOf(() => checkStartup({ seedChain: chain, publicSalt: TEST_PUBLIC_SALT }, position))).toBeNull();
    expect(codeOf(() => checkStartup({ seedChain: OTHER_CHAIN, publicSalt: TEST_PUBLIC_SALT }, position))).toBe('SEED_CHAIN_MISMATCH');
    expect(codeOf(() => checkStartup({ seedChain: testChain(2, 'settled'), publicSalt: TEST_PUBLIC_SALT }, position))).toBe('SEED_CHAIN_MISMATCH');
  });

  it('is repeatable and leaves the chain untouched: the same check twice, then the real start, reveal the same seed', () => {
    const { chain, first } = leaveRoundIn('RUNNING');
    const position = positionAfter([first]);
    checkStartup({ seedChain: chain, publicSalt: TEST_PUBLIC_SALT }, position);
    checkStartup({ seedChain: chain, publicSalt: TEST_PUBLIC_SALT }, position);
    const second = startStation(chain, [first]);
    expect(second.output.events[0]).toMatchObject({ type: 'engine.round_voided', seed: chain.seedAt(1) });
  });

  it('an invalid public salt is refused', () => {
    expect(codeOf(() => checkStartup({ seedChain: OTHER_CHAIN, publicSalt: 'with a space' }, positionAfter([])))).toBe('INVALID_PUBLIC_SALT');
  });
});

describe('createEngineRuntime — a supplied epoch is for tests (D-094 point 4, K-1)', () => {
  it.each([{}, { NODE_ENV: 'production' }, { NODE_ENV: 'staging' }, { NODE_ENV: '' }])('refuses to run with the environment %j, before it touches Redis', async (environment) => {
    // No connection at all: reaching Redis would throw another error.
    const options = { redis: undefined as never, engineEpoch: 1, seedChain: OTHER_CHAIN, publicSalt: TEST_PUBLIC_SALT };
    await expect(createEngineRuntime(options, environment)).rejects.toMatchObject({ name: 'EngineStartupError', code: 'SUPPLIED_EPOCH_FORBIDDEN_OUTSIDE_DEVELOPMENT' });
  });

  it.each(['development', 'test'])('goes on to Redis with NODE_ENV=%s', async (nodeEnv) => {
    const options = { redis: undefined as never, engineEpoch: 1, seedChain: OTHER_CHAIN, publicSalt: TEST_PUBLIC_SALT };
    await expect(createEngineRuntime(options, { NODE_ENV: nodeEnv })).rejects.toBeInstanceOf(TypeError);
  });
});
