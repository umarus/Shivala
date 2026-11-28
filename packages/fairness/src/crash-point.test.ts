import { describe, expect, it } from 'vitest';

import {
  computeCrashPoint,
  crashPointFromDraw,
  DRAW_RANGE,
  drawFromHmac,
  drawFromSeed,
  formatMultiplierCents,
  houseEdgeToBps,
  roundHmac,
  seedHash,
} from './crash-point.js';
import { FairnessInputError } from './errors.js';
import { nodeHashProvider } from './node.js';
import { loadVectorJson } from './test-support/load-vectors.js';
import { SeededPrng } from './test-support/seeded-prng.js';
import { parseCrashPointVectors, parseDrawVectors } from './vectors.js';

const HOUSE_EDGE_BPS = 300; // SPEC §4 default: 3 %
const TEST_MAX_MULTIPLIER_CENTS = 100_000; // GAME-RULES §5.2 test value: 1000.00x
const TEST_SALT = 'shivala-test-public-salt-v1';

const drawVectors = parseDrawVectors(loadVectorJson('crash-point-from-draw.json'));
const crashPointVectors = parseCrashPointVectors(loadVectorJson('crash-point.json'));

describe('crashPointFromDraw — frozen vectors (SPEC §4)', () => {
  it.each(drawVectors)('$name', (vector) => {
    expect(Number.parseInt(vector.drawHex, 16)).toBe(vector.draw);
    expect(crashPointFromDraw(vector.draw, vector.houseEdgeBps, vector.maxMultiplierCents)).toBe(
      vector.crashPointCents,
    );
  });

  it('covers the limit cases required by J1-K1', () => {
    const at = (draw: number): number => crashPointFromDraw(draw, HOUSE_EDGE_BPS, TEST_MAX_MULTIPLIER_CENTS);
    expect(drawVectors.some((v) => v.draw === 0)).toBe(true);
    expect(drawVectors.some((v) => v.draw === DRAW_RANGE - 1)).toBe(true);
    expect(at(0)).toBe(100); // U = 0: raw 0.97 < 1.00
    expect(at(DRAW_RANGE - 1)).toBe(TEST_MAX_MULTIPLIER_CENTS); // U maximal: cap
    // raw < 1.00 exactly when U < 0.03, raw in [1.00, 1.01) up to U < 1 - 0.97/1.01
    expect(at(Math.floor(0.0299 * DRAW_RANGE))).toBe(100);
    expect(at(Math.floor(0.035 * DRAW_RANGE))).toBe(100);
    expect(at(Math.floor(0.04 * DRAW_RANGE))).toBe(101);
  });

  it('is non-decreasing in the draw', () => {
    const prng = new SeededPrng(7);
    for (let i = 0; i < 20_000; i += 1) {
      const draw = prng.nextInt(2 ** 32) * 2 ** 20 + prng.nextInt(2 ** 20 - 1);
      expect(crashPointFromDraw(draw + 1, HOUSE_EDGE_BPS, TEST_MAX_MULTIPLIER_CENTS)).toBeGreaterThanOrEqual(
        crashPointFromDraw(draw, HOUSE_EDGE_BPS, TEST_MAX_MULTIPLIER_CENTS),
      );
    }
  });

  it('rejects out-of-range arguments', () => {
    expect(() => crashPointFromDraw(-1, 300, 100_000)).toThrow(FairnessInputError);
    expect(() => crashPointFromDraw(DRAW_RANGE, 300, 100_000)).toThrow(FairnessInputError);
    expect(() => crashPointFromDraw(0.5, 300, 100_000)).toThrow(FairnessInputError);
    expect(() => crashPointFromDraw(0, 10_000, 100_000)).toThrow(FairnessInputError);
    expect(() => crashPointFromDraw(0, -1, 100_000)).toThrow(FairnessInputError);
    expect(() => crashPointFromDraw(0, 3.5, 100_000)).toThrow(FairnessInputError);
    expect(() => crashPointFromDraw(0, 300, 99)).toThrow(FairnessInputError);
    expect(() => crashPointFromDraw(0, 300, 1000.5)).toThrow(FairnessInputError);
  });
});

describe('computeCrashPoint — frozen vectors (SPEC §4)', () => {
  it.each(crashPointVectors)('$name', (vector) => {
    const hmac = roundHmac(vector.seed, vector.publicSalt);
    expect(hmac).toBe(vector.hmac);
    expect(hmac.slice(0, 13)).toBe(vector.drawHex);
    expect(drawFromHmac(hmac)).toBe(vector.draw);
    expect(drawFromSeed(vector.seed, vector.publicSalt)).toBe(vector.draw);
    expect(
      computeCrashPoint(vector.seed, vector.publicSalt, vector.houseEdgeBps, vector.maxMultiplierCents),
    ).toBe(vector.crashPointCents);
    expect(
      computeCrashPoint(
        vector.seed,
        vector.publicSalt,
        vector.houseEdgeBps,
        vector.maxMultiplierCents,
        nodeHashProvider,
      ),
    ).toBe(vector.crashPointCents);
  });

  it('includes seeds for raw < 1.00, raw in [1.00, 1.01) and the cap', () => {
    const names = crashPointVectors.map((v) => v.name);
    expect(names.some((n) => n.startsWith('raw < 1.00'))).toBe(true);
    expect(names.some((n) => n.startsWith('raw in [1.00, 1.01)'))).toBe(true);
    expect(names.some((n) => n.startsWith('cap reached'))).toBe(true);
  });

  it('accepts a seed in upper case and gives the same result', () => {
    const vector = crashPointVectors[0];
    if (vector === undefined) {
      throw new Error('missing vector');
    }
    expect(
      computeCrashPoint(vector.seed.toUpperCase(), vector.publicSalt, vector.houseEdgeBps, vector.maxMultiplierCents),
    ).toBe(vector.crashPointCents);
    expect(seedHash(vector.seed.toUpperCase())).toBe(seedHash(vector.seed));
  });

  it('rejects malformed seeds and salts without echoing the seed', () => {
    expect(() => computeCrashPoint('abcd', TEST_SALT, 300, 100_000)).toThrow(FairnessInputError);
    expect(() => computeCrashPoint('g'.repeat(64), TEST_SALT, 300, 100_000)).toThrow(FairnessInputError);
    expect(() => computeCrashPoint('ab'.repeat(32), '', 300, 100_000)).toThrow(FairnessInputError);
    const secret = 'z'.repeat(64);
    let message = '';
    try {
      computeCrashPoint(secret, TEST_SALT, 300, 100_000);
    } catch (error: unknown) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).not.toBe('');
    expect(message).not.toContain(secret);
  });
});

// Measured on 2026-11-28: 48.5864 % at or above 2.00x, 3.9483 % at 1.00x, 0.0921 % at the cap.
const FROZEN_COUNTS = { atLeastTwo: 485_864, atOne: 39_483, atCap: 921 };

describe('computeCrashPoint — properties on pseudo-random seeds (fixed PRNG seed)', () => {
  it('always returns an integer between 100 and the cap, on 100 000 seeds, identically with both hash providers', () => {
    const prng = new SeededPrng(20261128);
    for (let i = 0; i < 100_000; i += 1) {
      const seed = prng.nextSeed();
      const cents = computeCrashPoint(seed, TEST_SALT, HOUSE_EDGE_BPS, TEST_MAX_MULTIPLIER_CENTS);
      if (!Number.isInteger(cents) || cents < 100 || cents > TEST_MAX_MULTIPLIER_CENTS) {
        throw new Error(`out of range crash point ${cents} at iteration ${i}`);
      }
      if (cents !== computeCrashPoint(seed, TEST_SALT, HOUSE_EDGE_BPS, TEST_MAX_MULTIPLIER_CENTS, nodeHashProvider)) {
        throw new Error(`providers disagree at iteration ${i}`);
      }
    }
  }, 60_000);

  it('reaches 2.00x with frequency 0.485 ± 0.002 and stops at 1.00x with frequency 0.0396 ± 0.001, on 1 000 000 draws (SPEC §4, R-5)', () => {
    const rounds = 1_000_000;
    const prng = new SeededPrng(360);
    let atLeastTwo = 0;
    let atOne = 0;
    let atCap = 0;
    for (let i = 0; i < rounds; i += 1) {
      const cents = computeCrashPoint(prng.nextSeed(), TEST_SALT, HOUSE_EDGE_BPS, TEST_MAX_MULTIPLIER_CENTS);
      if (cents >= 200) {
        atLeastTwo += 1;
      }
      if (cents === 100) {
        atOne += 1;
      }
      if (cents === TEST_MAX_MULTIPLIER_CENTS) {
        atCap += 1;
      }
    }
    expect(Math.abs(atLeastTwo / rounds - 0.485)).toBeLessThanOrEqual(0.002);
    expect(Math.abs(atOne / rounds - (1 - 0.97 / 1.01))).toBeLessThanOrEqual(0.001);
    expect(Math.abs(atCap / rounds - 0.97 / 1000)).toBeLessThanOrEqual(0.0002);
    // The run is deterministic: the measured counts are frozen so that any change of behaviour shows.
    expect({ atLeastTwo, atOne, atCap }).toEqual(FROZEN_COUNTS);
  }, 120_000);
});

describe('houseEdgeToBps', () => {
  it('converts a fraction into integer basis points', () => {
    expect(houseEdgeToBps(0.03)).toBe(300);
    expect(houseEdgeToBps(0)).toBe(0);
    expect(houseEdgeToBps(0.0001)).toBe(1);
    expect(houseEdgeToBps(0.035)).toBe(350);
    expect(houseEdgeToBps(0.07)).toBe(700);
    expect(houseEdgeToBps(0.9999)).toBe(9999);
  });

  it('rejects a fraction that is not a whole number of basis points or is out of range', () => {
    expect(() => houseEdgeToBps(0.03005)).toThrow(FairnessInputError);
    expect(() => houseEdgeToBps(1)).toThrow(FairnessInputError);
    expect(() => houseEdgeToBps(-0.01)).toThrow(FairnessInputError);
    expect(() => houseEdgeToBps(Number.NaN)).toThrow(FairnessInputError);
  });
});

describe('drawFromHmac and formatting', () => {
  it('reads the first 13 hexadecimal characters as a 52-bit integer', () => {
    expect(drawFromHmac('0'.repeat(64))).toBe(0);
    expect(drawFromHmac('f'.repeat(64))).toBe(DRAW_RANGE - 1);
    expect(drawFromHmac(`0000000000001${'f'.repeat(51)}`)).toBe(1);
    expect(drawFromHmac(`8${'0'.repeat(63)}`)).toBe(2 ** 51);
    expect(() => drawFromHmac('abc')).toThrow(FairnessInputError);
  });

  it('formats hundredths as a decimal multiplier', () => {
    expect(formatMultiplierCents(100)).toBe('1.00');
    expect(formatMultiplierCents(237)).toBe('2.37');
    expect(formatMultiplierCents(100_005)).toBe('1000.05');
    expect(() => formatMultiplierCents(1.5)).toThrow(FairnessInputError);
  });
});
