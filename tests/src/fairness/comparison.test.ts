/**
 * Comparison of @shivala/fairness with the independent reference oracle (SPEC §9: "second
 * independent implementation of the draw, identical results"; PLAN J1-S1).
 *
 * Rule of this file: a difference between the two computations is never hidden. Every test
 * collects the exact inputs on which the two sides disagree and fails with them in its message.
 * The only bridge between the two APIs is fairness-adapter.ts (units: see its header).
 */
import { describe, expect, it } from 'vitest';

import {
  basisPointsToHouseEdge,
  fairness,
  fairnessCrashPointCents,
  fairnessCrashPointCentsFromDraw,
  houseEdgeToBasisPoints,
} from './fairness-adapter.js';
import { diagnoseObservedResults, floatCrashPointCentsFromDraw, type ObservedResult } from './interpretations.js';
import { createTestPrng } from './prng.js';
import {
  DRAW_SPACE,
  countDrawsReaching,
  crashPointCentsFromDraw,
  drawFromDigest,
  isChainLinkValid,
  referenceCrashPointCents,
  referenceVerifyRound,
  roundDigest,
  seedHash,
  type HouseEdgeInput,
} from './reference.js';
import { loadFairnessChainVector, loadFairnessDrawVectors, loadFairnessSeedVectors, loadReferenceVectors } from './vectors.js';

const referenceVectors = loadReferenceVectors();

const TEST_SALT = 'shivala-test-salt-not-a-real-block-hash';
const DEFAULT_EDGE = '0.03';
const DEFAULT_CAP_CENTS = 100_000;
const LARGEST_CAP_CENTS = Number.MAX_SAFE_INTEGER;
const RANDOM_SEEDS = 1_000_000;
const PRNG_SEED = 20_261_128;
const MAX_REPORTED_MISMATCHES = 20;
const LONG_TEST_TIMEOUT_MS = 300_000;
const MAX_DRAW = DRAW_SPACE - 1n;

interface SeedCase {
  readonly seed: string;
  readonly publicSalt: string;
  /** House edge as an exact decimal string. */
  readonly houseEdge: string;
  readonly maxMultiplierCents: number;
}

/** Collects every disagreement of a test, with the exact input, and keeps the first ones for the message. */
class MismatchLog {
  count = 0;
  compared = 0;
  readonly lines: string[] = [];
  readonly observations: ObservedResult[] = [];

  private add(line: string): void {
    this.count += 1;
    if (this.lines.length < MAX_REPORTED_MISMATCHES) {
      this.lines.push(line);
    }
  }

  /** Records one comparison of plain values; `input` is only evaluated on a mismatch. */
  check(input: () => string, expected: unknown, actual: unknown): void {
    this.compared += 1;
    if (actual !== expected) {
      this.add(`${input()} oracle=${String(expected)} fairness=${String(actual)}`);
    }
  }

  checkSeedCase(testCase: SeedCase, expected: number, actual: unknown): void {
    this.compared += 1;
    if (actual !== expected) {
      this.add(
        `seed=${testCase.seed} salt=${JSON.stringify(testCase.publicSalt)} edge=${testCase.houseEdge} capCents=${testCase.maxMultiplierCents} oracle=${expected} fairness=${String(actual)}`,
      );
      if (this.observations.length < MAX_REPORTED_MISMATCHES) {
        this.observations.push({ ...testCase, houseEdge: Number(testCase.houseEdge), actual });
      }
    }
  }

  describe(): string {
    if (this.count === 0) {
      return 'no mismatch';
    }
    const diagnosis = this.observations.length > 0 ? [diagnoseObservedResults(this.observations)] : [];
    return [`${this.count} mismatch(es) out of ${this.compared} comparisons; first ${this.lines.length}:`, ...this.lines, ...diagnosis].join('\n');
  }
}

/** Calls the implementation under test; an exception is a result to report, not a crash of the comparison. */
function attempt<T>(call: () => T): T | string {
  try {
    return call();
  } catch (error) {
    return `threw ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`;
  }
}

function compareDraw(log: MismatchLog, draw: bigint, houseEdge: HouseEdgeInput, edgeLabel: string, capCents: number): number {
  const expected = crashPointCentsFromDraw(draw, houseEdge, capCents);
  const actual = attempt(() => fairnessCrashPointCentsFromDraw(draw, houseEdge, capCents));
  log.check(() => `draw=${draw} edge=${edgeLabel} capCents=${capCents}`, expected, actual);
  return expected;
}

function flipLastHexCharacter(hex: string): string {
  const last = hex.slice(-1);
  return `${hex.slice(0, -1)}${last === '0' ? '1' : '0'}`;
}

describe('@shivala/fairness against the oracle: frozen vectors of both sides (SPEC §4, §9)', () => {
  it('computeCrashPoint, roundHmac, drawFromSeed and drawFromHmac reproduce the 32 reference seed vectors', () => {
    const log = new MismatchLog();
    for (const vector of referenceVectors.seedVectors) {
      const testCase: SeedCase = { seed: vector.seed, publicSalt: vector.publicSalt, houseEdge: vector.houseEdge, maxMultiplierCents: vector.maxMultiplierCents };
      log.checkSeedCase(
        testCase,
        vector.crashPointCents,
        attempt(() => fairnessCrashPointCents(vector.seed, vector.publicSalt, vector.houseEdge, vector.maxMultiplierCents)),
      );
      log.check(() => `${vector.name}: roundHmac`, vector.digest, attempt(() => fairness.roundHmac(vector.seed, vector.publicSalt)));
      log.check(() => `${vector.name}: drawFromSeed`, vector.draw, attempt(() => String(fairness.drawFromSeed(vector.seed, vector.publicSalt))));
      log.check(() => `${vector.name}: drawFromHmac`, vector.draw, attempt(() => String(fairness.drawFromHmac(vector.digest))));
    }
    expect(log.count, log.describe()).toBe(0);
    expect(log.compared).toBe(32 * 4);
  });

  it('crashPointFromDraw reproduces the 26 reference draw vectors (U = 0, U max, cent boundaries, float traps)', () => {
    const log = new MismatchLog();
    for (const vector of referenceVectors.drawVectors) {
      log.check(
        () => `${vector.name}: draw=${vector.draw} edge=${vector.houseEdge} capCents=${vector.maxMultiplierCents}`,
        vector.crashPointCents,
        attempt(() => fairnessCrashPointCentsFromDraw(BigInt(vector.draw), vector.houseEdge, vector.maxMultiplierCents)),
      );
    }
    expect(log.count, log.describe()).toBe(0);
    expect(log.compared).toBe(26);
  });

  it('seedHash and verifyChainLink reproduce the 4 reference chain links, and refuse a broken link', () => {
    const log = new MismatchLog();
    for (const link of referenceVectors.chainVectors) {
      log.check(() => `seedHash(${link.seed})`, link.seedHash, attempt(() => fairness.seedHash(link.seed)));
      log.check(() => `verifyChainLink(${link.seed}, its hash)`, true, attempt(() => fairness.verifyChainLink(link.seed, link.seedHash)));
      log.check(
        () => `verifyChainLink(${link.seed}, altered hash)`,
        false,
        attempt(() => fairness.verifyChainLink(link.seed, flipLastHexCharacter(link.seedHash))),
      );
    }
    expect(log.count, log.describe()).toBe(0);
    expect(log.compared).toBe(4 * 3);
  });

  it('the oracle reproduces the 42 frozen seed vectors of @shivala/fairness (HMAC, draw, crash point)', () => {
    const log = new MismatchLog();
    for (const vector of loadFairnessSeedVectors()) {
      const edge = basisPointsToHouseEdge(vector.houseEdgeBps);
      const digest = roundDigest(vector.seed, vector.publicSalt);
      log.check(() => `${vector.origin} (${vector.name}): hmac, oracle first`, digest, vector.hmac);
      log.check(() => `${vector.origin} (${vector.name}): drawHex, oracle first`, digest.slice(0, 13), vector.drawHex);
      log.check(() => `${vector.origin} (${vector.name}): draw, oracle first`, drawFromDigest(digest), BigInt(vector.draw));
      log.check(
        () => `${vector.origin} (${vector.name}): seed=${vector.seed} salt=${JSON.stringify(vector.publicSalt)} bps=${vector.houseEdgeBps} capCents=${vector.maxMultiplierCents}, oracle first then frozen value`,
        referenceCrashPointCents(vector.seed, vector.publicSalt, edge, vector.maxMultiplierCents),
        vector.crashPointCents,
      );
    }
    expect(log.count, log.describe()).toBe(0);
    expect(log.compared).toBe(42 * 4);
  });

  it('the oracle reproduces the 34 frozen draw vectors of @shivala/fairness', () => {
    const log = new MismatchLog();
    for (const vector of loadFairnessDrawVectors()) {
      log.check(() => `${vector.origin} (${vector.name}): drawHex`, BigInt(vector.draw), BigInt(`0x${vector.drawHex}`));
      log.check(
        () => `${vector.origin} (${vector.name}): draw=${vector.draw} bps=${vector.houseEdgeBps} capCents=${vector.maxMultiplierCents}, oracle first then frozen value`,
        crashPointCentsFromDraw(BigInt(vector.draw), basisPointsToHouseEdge(vector.houseEdgeBps), vector.maxMultiplierCents),
        vector.crashPointCents,
      );
    }
    expect(log.count, log.describe()).toBe(0);
    expect(log.compared).toBe(34 * 2);
  });

  it('the oracle verifies the frozen 12-seed chain of @shivala/fairness: order, links, commitment, crash points', () => {
    const chain = loadFairnessChainVector();
    const edge = basisPointsToHouseEdge(chain.houseEdgeBps);
    const log = new MismatchLog();
    expect(chain.rounds).toHaveLength(chain.length);
    log.check(() => 'origin seed is the seed of the last round', chain.rounds.at(-1)?.seed, chain.originSeed);
    chain.rounds.forEach((round, position) => {
      const published = position === 0 ? chain.commitment : (chain.rounds[position - 1]?.seed ?? '');
      log.check(() => `round ${position}: index`, position, round.index);
      log.check(() => `round ${position}: seedHash field, oracle first`, seedHash(round.seed), round.seedHash);
      log.check(() => `round ${position}: published fingerprint is the previous seed (or the commitment)`, published, round.seedHash);
      log.check(() => `round ${position}: oracle chain link`, true, isChainLinkValid(round.seed, published));
      log.check(
        () => `round ${position}: seed=${round.seed} crash point, oracle first then frozen value`,
        referenceCrashPointCents(round.seed, chain.publicSalt, edge, chain.maxMultiplierCents),
        round.crashPointCents,
      );
      const verification = attempt(() =>
        fairness.verifyRound({
          seed: round.seed,
          previousSeed: published,
          publicSalt: chain.publicSalt,
          houseEdgeBps: chain.houseEdgeBps,
          maxMultiplierCents: chain.maxMultiplierCents,
          claimedCrashPointCents: round.crashPointCents,
        }),
      );
      log.check(() => `round ${position}: verifyRound.valid`, true, typeof verification === 'string' ? verification : verification.valid);
    });
    expect(log.count, log.describe()).toBe(0);
    expect(log.compared).toBe(1 + 12 * 6);
  });

  it('the oracle reproduces the worked example of docs/FAIRNESS.md §6.4 (round 8 of the frozen chain)', () => {
    const seed = 'f6ea929d0f76a7fb37e903238084b1842b08e48752f07705febe5ee841f199b7';
    const digest = roundDigest(seed, 'shivala-test-public-salt-v1');
    expect(digest).toBe('f5def34e2487eac36bb6a3832df476fddf5c530244518ca0e7c0d6fa4792888e');
    expect(drawFromDigest(digest)).toBe(4_325_406_616_471_678n);
    expect(crashPointCentsFromDraw(drawFromDigest(digest), DEFAULT_EDGE, DEFAULT_CAP_CENTS)).toBe(2_451);
    expect(seedHash(seed)).toBe('286ece49446d1212bde699f9575a308496d77384150f4386de75c5f5e2bfffc8');
  });
});

describe('@shivala/fairness computeCrashPoint against the oracle on pseudo-random seeds (SPEC §9)', () => {
  it(
    `returns the oracle crash point on ${RANDOM_SEEDS} pseudo-random seeds (fixed PRNG seed ${PRNG_SEED})`,
    () => {
      const prng = createTestPrng(PRNG_SEED);
      const log = new MismatchLog();
      let malformed = 0;
      for (let i = 0; i < RANDOM_SEEDS; i += 1) {
        const testCase: SeedCase = { seed: prng.nextSeedHex(), publicSalt: TEST_SALT, houseEdge: DEFAULT_EDGE, maxMultiplierCents: DEFAULT_CAP_CENTS };
        const expected = referenceCrashPointCents(testCase.seed, TEST_SALT, DEFAULT_EDGE, DEFAULT_CAP_CENTS);
        const actual = attempt(() => fairnessCrashPointCents(testCase.seed, TEST_SALT, DEFAULT_EDGE, DEFAULT_CAP_CENTS));
        if (typeof actual !== 'number' || !Number.isSafeInteger(actual) || actual < 100 || actual > DEFAULT_CAP_CENTS) {
          malformed += 1;
        }
        log.checkSeedCase(testCase, expected, actual);
      }
      expect(log.count, log.describe()).toBe(0);
      expect(malformed).toBe(0);
      expect(log.compared).toBe(RANDOM_SEEDS);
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
              const testCase: SeedCase = { seed: prng.nextSeedHex(), publicSalt: salt, houseEdge: edge, maxMultiplierCents: cap };
              const expected = referenceCrashPointCents(testCase.seed, salt, edge, cap);
              log.checkSeedCase(testCase, expected, attempt(() => fairnessCrashPointCents(testCase.seed, salt, edge, cap)));
            }
          }
        }
      }
      expect(log.count, log.describe()).toBe(0);
      expect(log.compared).toBe(120_000);
    },
    LONG_TEST_TIMEOUT_MS,
  );
});

/**
 * Draws next to a 3 % cent boundary on which a double-precision computation gives another cent than the
 * exact one, per floating-point reading, and number of distinct such draws compared. Measured on
 * 2026-11-28 and frozen (deterministic); see docs/TEST-REPORT.md §2.4.
 */
const FLOAT_TRAP_COUNTS = { 'float-ratio-times-100': 310, 'float-100-times-ratio': 403, compared: 435 };

describe('@shivala/fairness crashPointFromDraw against the oracle on limit draws (what no random seed reaches)', () => {
  const SCAN_EDGES_BPS = [0, 1, 100, 300, 350, 500, 5_000, 9_999];

  it(
    'agrees on both sides of every cent boundary from 1.01x to 1000.00x, for 8 house edges',
    () => {
      const log = new MismatchLog();
      let boundaries = 0;
      let misplacedBoundaries = 0;
      for (const bps of SCAN_EDGES_BPS) {
        const edge = basisPointsToHouseEdge(bps);
        for (let target = 101; target <= DEFAULT_CAP_CENTS; target += 1) {
          // Smallest draw whose crash point reaches `target`, from the oracle's exact count.
          const first = DRAW_SPACE - countDrawsReaching(target, edge, DEFAULT_CAP_CENTS);
          boundaries += 1;
          const atBoundary = compareDraw(log, first, edge, `${bps}bp`, DEFAULT_CAP_CENTS);
          let justBelow = 0;
          if (first > 0n) {
            justBelow = compareDraw(log, first - 1n, edge, `${bps}bp`, DEFAULT_CAP_CENTS);
          }
          if (first < MAX_DRAW) {
            compareDraw(log, first + 1n, edge, `${bps}bp`, DEFAULT_CAP_CENTS);
          }
          if (atBoundary < target || justBelow >= target) {
            misplacedBoundaries += 1;
          }
        }
      }
      expect(log.count, log.describe()).toBe(0);
      expect(misplacedBoundaries).toBe(0);
      expect(boundaries).toBe(8 * 99_900);
      expect(log.compared).toBe(8 * 99_900 * 3);
    },
    LONG_TEST_TIMEOUT_MS,
  );

  it(
    'agrees on every draw of the 3 % boundaries where a floating-point computation gives another cent',
    () => {
      const log = new MismatchLog();
      const trapsByArithmetic = { 'float-ratio-times-100': 0, 'float-100-times-ratio': 0 };
      let examined = 0;
      for (let target = 101; target <= DEFAULT_CAP_CENTS; target += 1) {
        const first = DRAW_SPACE - countDrawsReaching(target, DEFAULT_EDGE, DEFAULT_CAP_CENTS);
        for (const draw of [first - 1n, first]) {
          examined += 1;
          const exact = crashPointCentsFromDraw(draw, DEFAULT_EDGE, DEFAULT_CAP_CENTS);
          const viaRatio = floatCrashPointCentsFromDraw(draw, 0.03, DEFAULT_CAP_CENTS, 'float-ratio-times-100');
          const viaHundred = floatCrashPointCentsFromDraw(draw, 0.03, DEFAULT_CAP_CENTS, 'float-100-times-ratio');
          if (viaRatio !== exact) {
            trapsByArithmetic['float-ratio-times-100'] += 1;
          }
          if (viaHundred !== exact) {
            trapsByArithmetic['float-100-times-ratio'] += 1;
          }
          if (viaRatio !== exact || viaHundred !== exact) {
            compareDraw(log, draw, DEFAULT_EDGE, DEFAULT_EDGE, DEFAULT_CAP_CENTS);
          }
        }
      }
      expect(log.count, log.describe()).toBe(0);
      expect(examined).toBe(199_800);
      // Frozen counts (deterministic): they prove that the scan really crosses floating-point traps.
      expect({ ...trapsByArithmetic, compared: log.compared }).toEqual(FLOAT_TRAP_COUNTS);
    },
    LONG_TEST_TIMEOUT_MS,
  );

  it('agrees on the extreme draws for every house edge from 0 to 9999 basis points, with the default and the largest cap', () => {
    const log = new MismatchLog();
    const draws = [0n, 1n, DRAW_SPACE / 2n - 1n, DRAW_SPACE / 2n, DRAW_SPACE / 2n + 1n, MAX_DRAW - 1n, MAX_DRAW];
    for (let bps = 0; bps <= 9_999; bps += 1) {
      const edge = basisPointsToHouseEdge(bps);
      for (const draw of draws) {
        for (const cap of [DEFAULT_CAP_CENTS, LARGEST_CAP_CENTS]) {
          compareDraw(log, draw, edge, `${bps}bp`, cap);
        }
      }
    }
    expect(log.count, log.describe()).toBe(0);
    expect(log.compared).toBe(10_000 * 7 * 2);
  });

  it('agrees on the 20 000 largest draws, where the raw value exceeds 2^53 cents, and on the 20 000 smallest', () => {
    const log = new MismatchLog();
    for (const bps of [0, 300, 9_999]) {
      const edge = basisPointsToHouseEdge(bps);
      for (let offset = 0n; offset < 20_000n; offset += 1n) {
        for (const cap of [100, DEFAULT_CAP_CENTS, LARGEST_CAP_CENTS]) {
          compareDraw(log, MAX_DRAW - offset, edge, `${bps}bp`, cap);
          compareDraw(log, offset, edge, `${bps}bp`, cap);
        }
      }
    }
    expect(log.count, log.describe()).toBe(0);
    expect(log.compared).toBe(3 * 20_000 * 3 * 2);
  });

  it(
    'agrees on 1 000 000 pseudo-random draws at 3 %, and on 240 000 draws across house edges and caps',
    () => {
      const prng = createTestPrng(PRNG_SEED + 3);
      const log = new MismatchLog();
      for (let i = 0; i < 1_000_000; i += 1) {
        compareDraw(log, prng.nextDraw(), DEFAULT_EDGE, DEFAULT_EDGE, DEFAULT_CAP_CENTS);
      }
      for (const bps of SCAN_EDGES_BPS) {
        const edge = basisPointsToHouseEdge(bps);
        for (const cap of [100, 150, DEFAULT_CAP_CENTS, 10_000_000, 1_000_000_000_000, LARGEST_CAP_CENTS]) {
          for (let i = 0; i < 5_000; i += 1) {
            compareDraw(log, prng.nextDraw(), edge, `${bps}bp`, cap);
          }
        }
      }
      expect(log.count, log.describe()).toBe(0);
      expect(log.compared).toBe(1_000_000 + 8 * 6 * 5_000);
    },
    LONG_TEST_TIMEOUT_MS,
  );
});

describe('@shivala/fairness chain and round verification against the oracle (SPEC §4)', () => {
  it('seedHash and verifyChainLink agree with the oracle on 10 000 pseudo-random seeds (valid, altered and unrelated links)', () => {
    const prng = createTestPrng(PRNG_SEED + 2);
    const log = new MismatchLog();
    for (let i = 0; i < 10_000; i += 1) {
      const seed = prng.nextSeedHex();
      const hash = seedHash(seed);
      log.check(() => `seedHash(${seed})`, hash, attempt(() => fairness.seedHash(seed)));
      for (const previous of [hash, flipLastHexCharacter(hash), prng.nextSeedHex(), seed]) {
        log.check(
          () => `verifyChainLink(seed=${seed}, previousSeed=${previous})`,
          isChainLinkValid(seed, previous),
          attempt(() => fairness.verifyChainLink(seed, previous)),
        );
      }
    }
    expect(log.count, log.describe()).toBe(0);
    expect(log.compared).toBe(10_000 * 5);
  });

  it('verifyRound agrees with the oracle on 30 000 rounds: honest, wrong crash point, broken link, both', () => {
    const prng = createTestPrng(PRNG_SEED + 4);
    const log = new MismatchLog();
    const edges = ['0', '0.03', '0.05'];
    const caps = [200, DEFAULT_CAP_CENTS];
    let rounds = 0;
    for (const edge of edges) {
      const houseEdgeBps = houseEdgeToBasisPoints(edge);
      for (const cap of caps) {
        for (let i = 0; i < 5_000; i += 1) {
          rounds += 1;
          const seed = prng.nextSeedHex();
          const trueCrashPoint = referenceCrashPointCents(seed, TEST_SALT, edge, cap);
          const previousSeed = [seedHash(seed), flipLastHexCharacter(seedHash(seed)), prng.nextSeedHex()][i % 3] ?? '';
          const claimedCrashPointCents = [trueCrashPoint, trueCrashPoint + 1, trueCrashPoint - 1, 100, cap][i % 5] ?? 0;
          const expected = referenceVerifyRound({ seed, previousSeed, publicSalt: TEST_SALT, houseEdge: edge, maxMultiplierCents: cap, claimedCrashPointCents });
          const input = { seed, previousSeed, publicSalt: TEST_SALT, houseEdgeBps, maxMultiplierCents: cap };
          const where = (): string => `verifyRound(seed=${seed}, previousSeed=${previousSeed}, bps=${houseEdgeBps}, capCents=${cap}, claimed=${claimedCrashPointCents})`;
          const actual = attempt(() => fairness.verifyRound({ ...input, claimedCrashPointCents }));
          if (typeof actual === 'string') {
            log.check(where, 'a result', actual);
            continue;
          }
          log.check(() => `${where()}.chainValid`, expected.chainValid, actual.chainValid);
          log.check(() => `${where()}.crashPointCents`, expected.crashPointCents, actual.crashPointCents);
          log.check(() => `${where()}.crashPointMatches`, expected.crashPointMatches, actual.crashPointMatches);
          log.check(() => `${where()}.valid`, expected.valid, actual.valid);
          log.check(() => `${where()}.seedHash`, seedHash(seed), actual.seedHash);
          // Without a claimed crash point: only the chain link decides, and the crash point is recomputed.
          const unclaimed = attempt(() => fairness.verifyRound(input));
          if (typeof unclaimed === 'string') {
            log.check(where, 'a result', unclaimed);
            continue;
          }
          log.check(() => `${where()} without claim: valid`, expected.chainValid, unclaimed.valid);
          log.check(() => `${where()} without claim: crashPointMatches`, null, unclaimed.crashPointMatches);
          log.check(() => `${where()} without claim: crashPointCents`, expected.crashPointCents, unclaimed.crashPointCents);
        }
      }
    }
    expect(log.count, log.describe()).toBe(0);
    expect(rounds).toBe(30_000);
    expect(log.compared).toBe(30_000 * 8);
  });

  it('buildSeedChain gives the chain the oracle rebuilds with its own SHA-256 (5 000 seeds, test origin)', () => {
    const length = 5_000;
    // Throwaway test origin, derived from a public text: not a secret.
    const origin = seedHash('00'.repeat(32));
    const expectedSeeds = new Array<string>(length);
    expectedSeeds[length - 1] = origin;
    for (let index = length - 1; index >= 1; index -= 1) {
      expectedSeeds[index - 1] = seedHash(expectedSeeds[index] ?? '');
    }
    const chain = fairness.buildSeedChain(origin, length);
    const log = new MismatchLog();
    log.check(() => 'commitment', seedHash(expectedSeeds[0] ?? ''), chain.commitment);
    log.check(() => 'length', length, chain.length);
    for (let index = 0; index < length; index += 1) {
      log.check(() => `seedAt(${index})`, expectedSeeds[index], attempt(() => chain.seedAt(index)));
      log.check(() => `seedHashAt(${index})`, seedHash(expectedSeeds[index] ?? ''), attempt(() => chain.seedHashAt(index)));
    }
    let position = 0;
    for (const played of chain.seeds()) {
      log.check(() => `seeds() item ${position}: index`, position, played.index);
      log.check(() => `seeds() item ${position}: seed`, expectedSeeds[position], played.seed);
      position += 1;
    }
    expect(log.count, log.describe()).toBe(0);
    expect(position).toBe(length);
    expect(log.compared).toBe(2 + 4 * length);
  });
});

describe('input domains: where the two implementations accept different inputs (no result differs)', () => {
  const seed = 'ab'.repeat(32);

  it('seed in uppercase: accepted by @shivala/fairness (FAIRNESS.md §6.1) with the lowercase result, refused by the oracle (EC-09)', () => {
    const upper = seed.toUpperCase();
    expect(fairness.computeCrashPoint(upper, TEST_SALT, 300, DEFAULT_CAP_CENTS)).toBe(referenceCrashPointCents(seed, TEST_SALT, DEFAULT_EDGE, DEFAULT_CAP_CENTS));
    expect(fairness.seedHash(upper)).toBe(seedHash(seed));
    expect(fairness.verifyChainLink(upper, seedHash(seed).toUpperCase())).toBe(true);
    expect(() => referenceCrashPointCents(upper, TEST_SALT, DEFAULT_EDGE, DEFAULT_CAP_CENTS)).toThrow(RangeError);
  });

  it('empty public salt: refused by @shivala/fairness (FAIRNESS.md §6.1), accepted by the oracle (EC-04)', () => {
    expect(() => fairness.computeCrashPoint(seed, '', 300, DEFAULT_CAP_CENTS)).toThrow(/publicSalt/);
    expect(referenceCrashPointCents(seed, '', DEFAULT_EDGE, DEFAULT_CAP_CENTS)).toBeGreaterThanOrEqual(100);
  });

  it('house edge that is not a whole number of basis points: not expressible in @shivala/fairness (EC-05)', () => {
    expect(() => houseEdgeToBasisPoints('0.00005')).toThrow(/basis points/);
    expect(() => fairness.houseEdgeToBps(0.00005)).toThrow(/basis points/);
    expect(() => fairness.computeCrashPoint(seed, TEST_SALT, 0.03, DEFAULT_CAP_CENTS)).toThrow(/houseEdgeBps/);
    expect(() => fairness.computeCrashPoint(seed, TEST_SALT, 10_000, DEFAULT_CAP_CENTS)).toThrow(/houseEdgeBps/);
    expect(() => fairness.computeCrashPoint(seed, TEST_SALT, 300, 99)).toThrow(/maxMultiplierCents/);
  });

  it('houseEdgeToBps converts every fraction k / 10 000 to k, like the exact conversion of the adapter', () => {
    const failures: string[] = [];
    for (let bps = 0; bps <= 9_999; bps += 1) {
      const fraction = bps / 10_000;
      const actual = attempt(() => fairness.houseEdgeToBps(fraction));
      if (actual !== bps || houseEdgeToBasisPoints(fraction) !== bps) {
        failures.push(`houseEdge=${fraction} expected=${bps} fairness=${String(actual)} adapter=${houseEdgeToBasisPoints(fraction)}`);
      }
    }
    expect(failures, failures.slice(0, MAX_REPORTED_MISMATCHES).join('\n')).toHaveLength(0);
  });
});
