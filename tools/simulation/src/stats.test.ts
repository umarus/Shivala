import { describe, expect, it } from 'vitest';

import { Z_99, chiSquareGoodnessOfFit, intervalContains, normalCdf, scaleInterval, wilsonInterval } from './stats.js';

describe('simulation statistics', () => {
  it('computes the Wilson interval (textbook value: 50/100 at 95 %)', () => {
    const interval = wilsonInterval(50, 100, 1.959964);
    expect(interval.low).toBeCloseTo(0.4038, 4);
    expect(interval.high).toBeCloseTo(0.5962, 4);
  });

  it('keeps the Wilson interval inside [0, 1] and non-degenerate for 0 successes', () => {
    const interval = wilsonInterval(0, 1_000);
    expect(interval.low).toBe(0);
    expect(interval.high).toBeGreaterThan(0);
    expect(interval.high).toBeLessThan(0.01);
    expect(wilsonInterval(1_000, 1_000).high).toBeCloseTo(1, 12);
    expect(() => wilsonInterval(2, 1)).toThrow(RangeError);
    expect(() => wilsonInterval(0, 0)).toThrow(RangeError);
  });

  it('gives the plan orders of magnitude at 1 000 000 rounds (PLAN J1-S3): 0.3, 0.8 and 2.5 points', () => {
    const halfWidth = (probability: number, multiplier: number): number => {
      const interval = scaleInterval(wilsonInterval(Math.round(probability * 1_000_000), 1_000_000), multiplier);
      return ((interval.high - interval.low) / 2) * 100;
    };
    expect(halfWidth(0.485, 2)).toBeCloseTo(0.257, 2);
    expect(halfWidth(0.097, 10)).toBeCloseTo(0.762, 2);
    expect(halfWidth(0.0097, 100)).toBeCloseTo(2.525, 2);
  });

  it('uses the two-sided 99 % normal quantile', () => {
    expect(normalCdf(Z_99)).toBeCloseTo(0.995, 6);
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(-1.959964)).toBeCloseTo(0.025, 6);
    expect(intervalContains({ low: 1, high: 2 }, 2)).toBe(true);
    expect(intervalContains({ low: 1, high: 2 }, 2.01)).toBe(false);
  });

  it('computes a chi-square goodness of fit (perfect fit, then a known case)', () => {
    expect(chiSquareGoodnessOfFit([50, 30, 20], [0.5, 0.3, 0.2])).toMatchObject({ statistic: 0, degreesOfFreedom: 2, reliable: true });
    // Fair die, counts 5,8,9,8,10,20: statistic 13.4 with 5 degrees of freedom, p = 0.0199.
    const die = chiSquareGoodnessOfFit([5, 8, 9, 8, 10, 20], new Array<number>(6).fill(1 / 6));
    expect(die.statistic).toBeCloseTo(13.4, 10);
    expect(die.degreesOfFreedom).toBe(5);
    expect(die.pValueApprox).toBeCloseTo(0.02, 2);
  });

  it('flags small expected counts and impossible observations', () => {
    expect(chiSquareGoodnessOfFit([1, 1], [0.5, 0.5]).reliable).toBe(false);
    expect(chiSquareGoodnessOfFit([10, 1], [1, 0]).pValueApprox).toBe(0);
    expect(() => chiSquareGoodnessOfFit([1], [1])).toThrow(RangeError);
  });
});
