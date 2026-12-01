import { createHash } from 'node:crypto';

import { buildSeedChain, computeCrashPoint } from '@shivala/fairness';
import type { SeedChain } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import { TEST_GAME_CONFIG } from '@shivala/protocol';
import type { BetsBetPlaced, BetsCancelRequested, GameConfig, GameConfigSnapshot } from '@shivala/protocol';

import { RoundMachine } from '../round-machine.js';
import type { RoundMachineOptions } from '../round-machine.js';
import { createSequentialRoundIdSource } from '../round-ids.js';
import type { RoundIdSource } from '../round-ids.js';
import { createChainSeedSource } from '../seed-source.js';
import type { RoundSeed, SeedSource } from '../seed-source.js';
import { ManualClock } from './manual-clock.js';
import { MemoryLogger, MemoryOutput } from './memory.js';

/**
 * Fixtures of the engine's own tests. Every seed here is FICTITIOUS: the SHA-256 of a label.
 * Not part of the public API of the workspace.
 */

export const TEST_PUBLIC_SALT = 'fictitious-test-salt-0001';

/** A fictitious 256-bit value: SHA-256 of a label. Never a real seed. */
export function fictitiousSeed(label: string): string {
  return createHash('sha256').update(`shivala-engine-test:${label}`).digest('hex');
}

export function sha256Hex(hex: string): string {
  return createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');
}

export function testChain(length: number, label = 'chain'): SeedChain {
  return buildSeedChain(fictitiousSeed(label), length, { hash: nodeHashProvider });
}

export function configSnapshot(overrides: Partial<GameConfig> = {}, configVersion = 1): GameConfigSnapshot {
  return {
    configVersion,
    config: { ...TEST_GAME_CONFIG, ...overrides },
    chainWatermark: null,
    publishedAtMs: 1_893_456_000_000,
  };
}

/** Seed source that hands out the given seeds, in order, with consecutive chain indices. */
export function scriptedSeedSource(seeds: readonly string[], firstIndex = 0): SeedSource {
  let position = 0;
  return {
    publicSalt: TEST_PUBLIC_SALT,
    next(): RoundSeed | null {
      const seed = seeds[position];
      if (seed === undefined) return null;
      const chainIndex = firstIndex + position;
      position += 1;
      return { chainIndex, seed, seedHash: sha256Hex(seed) };
    },
  };
}

/** Crash point of a fictitious seed under the test salt, computed outside the machine. */
export function crashPointOf(seed: string, config: GameConfig = TEST_GAME_CONFIG): number {
  return computeCrashPoint(seed, TEST_PUBLIC_SALT, config.houseEdgeBps, config.maxMultiplierCents, nodeHashProvider);
}

/**
 * Finds a fictitious seed whose crash point satisfies `accept`. Deterministic: the labels are
 * tried in order.
 */
export function findSeed(accept: (crashPointCents: number) => boolean, config: GameConfig = TEST_GAME_CONFIG, label = 'find'): string {
  for (let i = 0; i < 100_000; i += 1) {
    const seed = fictitiousSeed(`${label}-${String(i)}`);
    if (accept(crashPointOf(seed, config))) return seed;
  }
  throw new Error('findSeed: no fictitious seed matches');
}

export interface TestEngine {
  readonly machine: RoundMachine;
  readonly clock: ManualClock;
  readonly output: MemoryOutput;
  readonly logger: MemoryLogger;
}

export interface TestEngineOptions {
  readonly seedSource?: SeedSource;
  readonly chainLength?: number;
  readonly config?: Partial<GameConfig>;
  readonly initialConfig?: GameConfigSnapshot;
  readonly roundIds?: RoundIdSource;
  readonly machine?: Partial<Omit<RoundMachineOptions, 'initialConfig'>>;
  readonly clock?: ManualClock;
}

export function createTestEngine(options: TestEngineOptions = {}): TestEngine {
  const clock = options.clock ?? new ManualClock();
  const output = new MemoryOutput();
  const logger = new MemoryLogger();
  const seedSource =
    options.seedSource ??
    createChainSeedSource(testChain(options.chainLength ?? 64), { publicSalt: TEST_PUBLIC_SALT, nextIndex: 0 });
  const machine = new RoundMachine(
    { clock, seedSource, roundIds: options.roundIds ?? createSequentialRoundIdSource(), output, logger },
    {
      engineEpoch: options.machine?.engineEpoch ?? 1,
      lastEventSeq: options.machine?.lastEventSeq ?? 0,
      initialConfig: options.initialConfig ?? configSnapshot(options.config),
    },
  );
  return { machine, clock, output, logger };
}

export function betPlaced(roundId: string, betId: string, overrides: Partial<BetsBetPlaced> = {}): BetsBetPlaced {
  return {
    type: 'bets.bet_placed',
    eventId: `bets.bet_placed:${roundId}:${betId}`,
    roundId,
    emittedAtMs: 1_893_456_000_000,
    betId,
    playerId: 'player-1',
    slot: 1,
    amount: 1_000,
    autoCashoutCents: null,
    forcedCashoutCents: 500_000,
    ...overrides,
  };
}

export function cancelRequested(roundId: string, betId: string, playerId = 'player-1'): BetsCancelRequested {
  return {
    type: 'bets.cancel_requested',
    eventId: `bets.cancel_requested:${roundId}:${betId}`,
    roundId,
    emittedAtMs: 1_893_456_000_000,
    betId,
    playerId,
  };
}
