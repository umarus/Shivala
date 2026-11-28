import { describe, expect, it } from 'vitest';

import { FairnessInputError } from './errors.js';
import {
  DEFAULT_MULTIPLIER_ROUNDING,
  elapsedMsToReach,
  multiplierAt,
  multiplierCentsAt,
} from './multiplier-curve.js';
import { SeededPrng } from './test-support/seeded-prng.js';

const GROWTH_RATE_PER_MS = 0.00006; // SPEC §3 default

describe('multiplier curve m(t) = exp(growthRatePerMs × t) (SPEC §3)', () => {
  it('starts at exactly 1.00x', () => {
    expect(multiplierAt(0, GROWTH_RATE_PER_MS)).toBe(1);
    expect(multiplierCentsAt(0, GROWTH_RATE_PER_MS)).toBe(100);
    expect(multiplierCentsAt(0, GROWTH_RATE_PER_MS, 'nearest')).toBe(100);
    expect(multiplierCentsAt(0, GROWTH_RATE_PER_MS, 'ceil')).toBe(100);
  });

  it.each([
    { cents: 200, expectedMs: 11_552 },
    { cents: 1_000, expectedMs: 38_376 },
    { cents: 10_000, expectedMs: 76_753 },
  ])('reaches $cents hundredths at $expectedMs ms, within 1 ms (SPEC §3 landmarks)', ({ cents, expectedMs }) => {
    const elapsedMs = elapsedMsToReach(cents, GROWTH_RATE_PER_MS);
    expect(Math.abs(elapsedMs - expectedMs)).toBeLessThanOrEqual(1);
    expect(Math.abs(multiplierAt(expectedMs, GROWTH_RATE_PER_MS) - cents / 100)).toBeLessThan(0.0001 * (cents / 100));
  });

  it('is strictly increasing millisecond after millisecond, and non-decreasing once rounded', () => {
    let previous = multiplierAt(0, GROWTH_RATE_PER_MS);
    let previousCents = multiplierCentsAt(0, GROWTH_RATE_PER_MS);
    for (let elapsedMs = 1; elapsedMs <= 120_000; elapsedMs += 1) {
      const current = multiplierAt(elapsedMs, GROWTH_RATE_PER_MS);
      const currentCents = multiplierCentsAt(elapsedMs, GROWTH_RATE_PER_MS);
      if (!(current > previous) || currentCents < previousCents) {
        throw new Error(`curve not increasing at ${elapsedMs} ms`);
      }
      previous = current;
      previousCents = currentCents;
    }
  });

  it('round-trips exactly for every hundredth from 1.00x to 1000.00x: multiplierCentsAt(elapsedMsToReach(c)) = c', () => {
    for (let cents = 100; cents <= 100_000; cents += 1) {
      const elapsedMs = elapsedMsToReach(cents, GROWTH_RATE_PER_MS);
      if (multiplierCentsAt(elapsedMs, GROWTH_RATE_PER_MS, 'floor') !== cents) {
        throw new Error(`round trip lost a hundredth at ${cents}`);
      }
      if (cents > 100 && multiplierCentsAt(Math.max(0, elapsedMs - 1), GROWTH_RATE_PER_MS, 'floor') >= cents) {
        throw new Error(`${cents} reached more than 1 ms before elapsedMsToReach`);
      }
    }
  });

  it('round-trips for other growth rates and very high multipliers', () => {
    const prng = new SeededPrng(42);
    for (let i = 0; i < 20_000; i += 1) {
      const growthRatePerMs = 0.00001 + prng.nextInt(1_000) / 1_000_000;
      const cents = 100 + prng.nextInt(50_000_000);
      const elapsedMs = elapsedMsToReach(cents, growthRatePerMs);
      if (multiplierCentsAt(elapsedMs, growthRatePerMs, 'floor') !== cents) {
        throw new Error(`round trip failed for ${cents} at rate ${growthRatePerMs}`);
      }
    }
  });

  it('never credits more than the target to an instant before elapsedMsToReach(target)', () => {
    const prng = new SeededPrng(43);
    for (let i = 0; i < 20_000; i += 1) {
      const cents = 101 + prng.nextInt(99_900);
      const limitMs = elapsedMsToReach(cents, GROWTH_RATE_PER_MS);
      const earlierMs = limitMs * (1 - (1 + prng.nextInt(1_000)) * 1e-12);
      if (multiplierCentsAt(earlierMs, GROWTH_RATE_PER_MS, 'floor') > cents) {
        throw new Error(`multiplier above ${cents} before its instant`);
      }
    }
  });

  it('rounds down by default (decision R-3) and keeps the rule a parameter', () => {
    expect(DEFAULT_MULTIPLIER_ROUNDING).toBe('floor');
    // exp(0.00006 × 5000) = 1.349858...
    expect(multiplierCentsAt(5_000, GROWTH_RATE_PER_MS)).toBe(134);
    expect(multiplierCentsAt(5_000, GROWTH_RATE_PER_MS, 'floor')).toBe(134);
    expect(multiplierCentsAt(5_000, GROWTH_RATE_PER_MS, 'nearest')).toBe(135);
    expect(multiplierCentsAt(5_000, GROWTH_RATE_PER_MS, 'ceil')).toBe(135);
    // exp(0.00006 × 4000) = 1.271249...
    expect(multiplierCentsAt(4_000, GROWTH_RATE_PER_MS, 'floor')).toBe(127);
    expect(multiplierCentsAt(4_000, GROWTH_RATE_PER_MS, 'nearest')).toBe(127);
    expect(multiplierCentsAt(4_000, GROWTH_RATE_PER_MS, 'ceil')).toBe(128);
  });

  it('accepts fractional milliseconds (monotonic clock readings)', () => {
    expect(multiplierAt(11_552.453, GROWTH_RATE_PER_MS)).toBeCloseTo(2, 6);
  });

  it('rejects invalid arguments', () => {
    expect(() => multiplierAt(-1, GROWTH_RATE_PER_MS)).toThrow(FairnessInputError);
    expect(() => multiplierAt(Number.NaN, GROWTH_RATE_PER_MS)).toThrow(FairnessInputError);
    expect(() => multiplierAt(1, 0)).toThrow(FairnessInputError);
    expect(() => multiplierAt(1, -0.1)).toThrow(FairnessInputError);
    expect(() => multiplierCentsAt(1e9, GROWTH_RATE_PER_MS)).toThrow(FairnessInputError);
    expect(() => elapsedMsToReach(99, GROWTH_RATE_PER_MS)).toThrow(FairnessInputError);
    expect(() => elapsedMsToReach(150.5, GROWTH_RATE_PER_MS)).toThrow(FairnessInputError);
    expect(() => elapsedMsToReach(200, 0)).toThrow(FairnessInputError);
  });
});
