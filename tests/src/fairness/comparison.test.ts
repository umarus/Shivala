/**
 * Comparison of @shivala/fairness with the independent reference oracle (SPEC §9: "second
 * independent implementation of the draw, identical results"; PLAN J1-S1).
 *
 * The whole file is skipped while @shivala/fairness does not export `computeCrashPoint`, and
 * switches on by itself when it does (expected signature: see fairness-adapter.ts).
 */
import { describe, expect, it } from 'vitest';

import { loadFairnessApi } from './fairness-adapter.js';
import { diagnoseObservedResults, type ObservedResult } from './interpretations.js';
import { createTestPrng } from './prng.js';
import { referenceCrashPointCents, seedHash } from './reference.js';
import { FAIRNESS_VECTORS_DIRECTORY, loadFairnessVectors, loadReferenceVectors } from './vectors.js';

const api = await loadFairnessApi();
const referenceVectors = loadReferenceVectors();

const TEST_SALT = 'shivala-test-salt-not-a-real-block-hash';
const DEFAULT_EDGE = 0.03;
const DEFAULT_CAP_CENTS = 100_000;
const RANDOM_SEEDS = 1_000_000;
const PRNG_SEED = 20_261_128;
const MAX_REPORTED_MISMATCHES = 20;
const LONG_TEST_TIMEOUT_MS = 300_000;

interface Case {
  readonly seed: string;
  readonly publicSalt: string;
  readonly houseEdge: number;
  readonly maxMultiplierCents: number;
}

class MismatchLog {
  count = 0;
  readonly samples: (ObservedResult & { readonly expected: number })[] = [];

  record(testCase: Case, expected: number, actual: unknown): void {
    this.count += 1;
    if (this.samples.length < MAX_REPORTED_MISMATCHES) {
      this.samples.push({ ...testCase, expected, actual });
    }
  }

  describe(): string {
    if (this.count === 0) {
      return 'no mismatch';
    }
    const lines = this.samples.map(
      (sample) =>
        `seed=${sample.seed} salt=${JSON.stringify(sample.publicSalt)} edge=${sample.houseEdge} capCents=${sample.maxMultiplierCents} oracle=${sample.expected} fairness=${String(sample.actual)}`,
    );
    return [`${this.count} mismatch(es); first ${this.samples.length}:`, ...lines, diagnoseObservedResults(this.samples)].join('\n');
  }
}

function compute(testCase: Case): unknown {
  if (api.computeCrashPoint === undefined) {
    throw new Error('@shivala/fairness does not export computeCrashPoint');
  }
  return api.computeCrashPoint(testCase.seed, testCase.publicSalt, testCase.houseEdge, testCase.maxMultiplierCents);
}

function digestFromDraw(draw: string): string {
  return `${BigInt(draw).toString(16).padStart(13, '0')}${'0'.repeat(51)}`;
}

describe.skipIf(api.computeCrashPoint === undefined)(
  '@shivala/fairness computeCrashPoint against the independent oracle (SPEC §4, §9)',
  () => {
    it('returns the oracle crash point for every reference seed vector', () => {
      const log = new MismatchLog();
      for (const vector of referenceVectors.seedVectors) {
        const testCase = { seed: vector.seed, publicSalt: vector.publicSalt, houseEdge: Number(vector.houseEdge), maxMultiplierCents: vector.maxMultiplierCents };
        const actual = compute(testCase);
        if (actual !== vector.crashPointCents) {
          log.record(testCase, vector.crashPointCents, actual);
        }
      }
      expect(log.count, log.describe()).toBe(0);
    });

    it('has frozen vectors that the oracle reproduces (packages/fairness/vectors/*.json)', () => {
      const foreignVectors = loadFairnessVectors();
      expect(foreignVectors, `no vector directory at ${FAIRNESS_VECTORS_DIRECTORY} (PLAN J1-K1)`).toBeDefined();
      expect(foreignVectors?.length ?? 0).toBeGreaterThan(0);
      const failures: string[] = [];
      for (const vector of foreignVectors ?? []) {
        const expected = referenceCrashPointCents(vector.seed, vector.publicSalt, vector.houseEdge, vector.maxMultiplierCents);
        if (expected !== vector.crashPointCents) {
          failures.push(`${vector.origin}: seed=${vector.seed} frozen=${vector.crashPointCents} oracle=${expected}`);
        }
      }
      expect(failures, failures.join('\n')).toHaveLength(0);
    });

    it(
      `returns the oracle crash point on ${RANDOM_SEEDS} pseudo-random seeds (fixed PRNG seed ${PRNG_SEED})`,
      () => {
        const prng = createTestPrng(PRNG_SEED);
        const log = new MismatchLog();
        let malformed = 0;
        for (let i = 0; i < RANDOM_SEEDS; i += 1) {
          const testCase = { seed: prng.nextSeedHex(), publicSalt: TEST_SALT, houseEdge: DEFAULT_EDGE, maxMultiplierCents: DEFAULT_CAP_CENTS };
          const expected = referenceCrashPointCents(testCase.seed, TEST_SALT, '0.03', DEFAULT_CAP_CENTS);
          const actual = compute(testCase);
          if (typeof actual !== 'number' || !Number.isSafeInteger(actual) || actual < 100 || actual > DEFAULT_CAP_CENTS) {
            malformed += 1;
          }
          if (actual !== expected) {
            log.record(testCase, expected, actual);
          }
        }
        expect(log.count, log.describe()).toBe(0);
        expect(malformed).toBe(0);
      },
      LONG_TEST_TIMEOUT_MS,
    );

    it(
      'returns the oracle crash point across house edges, caps and salts (120 000 pseudo-random cases)',
      () => {
        const prng = createTestPrng(PRNG_SEED + 1);
        const log = new MismatchLog();
        const edges = ['0', '0.01', '0.03', '0.05', '0.1'];
        const caps = [100, 101, 200, 10_000, 100_000, 10_000_000];
        const salts = [TEST_SALT, `${'0'.repeat(19)}${'a'.repeat(45)}`, 'sel-éphémère-✓', 'x'];
        for (const edge of edges) {
          for (const cap of caps) {
            for (const salt of salts) {
              for (let i = 0; i < 1_000; i += 1) {
                const testCase = { seed: prng.nextSeedHex(), publicSalt: salt, houseEdge: Number(edge), maxMultiplierCents: cap };
                const expected = referenceCrashPointCents(testCase.seed, salt, edge, cap);
                const actual = compute(testCase);
                if (actual !== expected) {
                  log.record(testCase, expected, actual);
                }
              }
            }
          }
        }
        expect(log.count, log.describe()).toBe(0);
      },
      LONG_TEST_TIMEOUT_MS,
    );
  },
);

describe.skipIf(api.computeCrashPointFromHash === undefined)(
  '@shivala/fairness computeCrashPointFromHash against the oracle on boundary draws (SPEC §4)',
  () => {
    it('returns the oracle crash point for every reference draw vector (U = 0, U max, cent boundaries)', () => {
      const failures: string[] = [];
      for (const vector of referenceVectors.drawVectors) {
        const actual = api.computeCrashPointFromHash?.(digestFromDraw(vector.draw), Number(vector.houseEdge), vector.maxMultiplierCents);
        if (actual !== vector.crashPointCents) {
          failures.push(`${vector.name}: draw=${vector.draw} edge=${vector.houseEdge} oracle=${vector.crashPointCents} fairness=${String(actual)}`);
        }
      }
      expect(failures, failures.join('\n')).toHaveLength(0);
    });
  },
);

describe.skipIf(api.hashSeed === undefined)('@shivala/fairness hashSeed against the oracle (SPEC §4 chain)', () => {
  it('hashes a seed like the oracle on the reference chain and 10 000 pseudo-random seeds', () => {
    const prng = createTestPrng(PRNG_SEED + 2);
    const seeds = [...referenceVectors.chainVectors.map((link) => link.seed), ...Array.from({ length: 10_000 }, () => prng.nextSeedHex())];
    const failures = seeds.filter((seed) => api.hashSeed?.(seed) !== seedHash(seed));
    expect(failures.length, `first diverging seed: ${failures[0] ?? ''}`).toBe(0);
  });
});
