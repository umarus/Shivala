import { elapsedMsToReach } from '@shivala/fairness';
import { TEST_GAME_CONFIG } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { tierProgress } from './model.js';
import {
  bullCadenceAt,
  bullStrideAt,
  distanceAt,
  menaceAt,
  noseGapAt,
  runnerCadenceAt,
  runnerStrideAt,
  shakeAt,
  speedAt,
  START_SPEED,
  TOP_SPEED,
  runnerStrideLength,
} from './motion.js';

const GROWTH = TEST_GAME_CONFIG.growthRatePerMs;
const AT_2X = elapsedMsToReach(200, GROWTH);
const AT_10X = elapsedMsToReach(1_000, GROWTH);
const AT_100X = elapsedMsToReach(10_000, GROWTH);

describe('motion of the chase (design decision of 2026-12-02: one black bull, more menacing at each tier)', () => {
  it('scrolls faster and faster, up to a top speed', () => {
    expect(speedAt(10_000)).toBeGreaterThan(speedAt(0));
    expect(speedAt(50_000)).toBeGreaterThan(speedAt(10_000));
    expect(speedAt(600_000)).toBe(speedAt(300_000));
    let previous = -1;
    for (let t = 0; t <= 200_000; t += 1_000) {
      expect(distanceAt(t)).toBeGreaterThan(previous);
      previous = distanceAt(t);
    }
  });

  it('makes the bull closer, dustier, louder and the light lower at each tier, never the reverse', () => {
    const tiers = [0, 1, 2, 3].map(menaceAt);
    for (let i = 1; i < tiers.length; i += 1) {
      const before = tiers[i - 1];
      const after = tiers[i];
      if (before === undefined || after === undefined) throw new Error('missing tier');
      expect(after.noseGap).toBeLessThan(before.noseGap);
      expect(after.dust).toBeGreaterThan(before.dust);
      expect(after.breath).toBeGreaterThan(before.breath);
      expect(after.dusk).toBeGreaterThan(before.dusk);
    }
    expect(menaceAt(0).dusk).toBe(0);
    expect(menaceAt(3).dusk).toBe(1);
    // Between two tiers everything moves gradually.
    expect(menaceAt(0.5).noseGap).toBeCloseTo((menaceAt(0).noseGap + menaceAt(1).noseGap) / 2, 9);
    // Outside the range, the ends.
    expect(menaceAt(-1)).toEqual(menaceAt(0));
    expect(menaceAt(7)).toEqual(menaceAt(3));
  });

  it('trembles the camera beyond 10x only, and lightly', () => {
    expect(menaceAt(0).shake).toBe(0);
    expect(menaceAt(1).shake).toBe(0);
    expect(menaceAt(1.5).shake).toBeGreaterThan(0);
    expect(menaceAt(3).shake).toBeGreaterThan(menaceAt(2).shake);
    for (let t = 0; t < AT_10X; t += 137) {
      expect(shakeAt(t, tierProgress(t, GROWTH), bullStrideAt(t, GROWTH))).toEqual([0, 0]);
    }
    let moved = false;
    for (let t = AT_10X + 2_000; t < AT_100X + 20_000; t += 137) {
      const [x, y] = shakeAt(t, tierProgress(t, GROWTH), bullStrideAt(t, GROWTH));
      // Never more than one percent of the scene height.
      expect(Math.hypot(x, y)).toBeLessThan(0.01);
      if (x !== 0 || y !== 0) moved = true;
    }
    expect(moved).toBe(true);
  });

  it('keeps the bull behind the runner for the whole race, at every tier: only round.crashed closes the gap', () => {
    for (let t = 0; t <= AT_100X + 60_000; t += 50) {
      const gap = noseGapAt(t, tierProgress(t, GROWTH));
      expect(gap).toBeGreaterThan(0.07);
      expect(gap).toBeLessThan(0.7);
    }
  });

  it('brings the bull closer after each tier than before it', () => {
    const average = (from: number): number => {
      let sum = 0;
      for (let t = from; t < from + 5_600; t += 50) sum += noseGapAt(t, tierProgress(t, GROWTH));
      return sum / 112;
    };
    const a = average(3_000);
    const b = average(AT_2X + 2_000);
    const c = average(AT_10X + 2_000);
    const d = average(AT_100X + 2_000);
    expect(b).toBeLessThan(a);
    expect(c).toBeLessThan(b);
    expect(d).toBeLessThan(c);
  });

  it('ties the cadence of the runner to the speed of the round', () => {
    expect(runnerCadenceAt(0)).toBeGreaterThan(1);
    expect(runnerCadenceAt(30_000)).toBeGreaterThan(runnerCadenceAt(0));
    expect(runnerCadenceAt(600_000)).toBe(runnerCadenceAt(300_000));
    // A human sprint at most: fewer than five steps a second.
    expect(runnerCadenceAt(600_000) * 2).toBeLessThan(5);
    // The stride count is the integral of the cadence: no jump, no step backwards.
    for (let t = 0; t < 120_000; t += 100) {
      const done = runnerStrideAt(t + 100) - runnerStrideAt(t);
      expect(done).toBeGreaterThan(0);
      expect(done).toBeCloseTo(runnerCadenceAt(t + 50) * 0.1, 6);
    }
  });

  it('speeds the gallop up at 2x, 10x and 100x without ever making the legs jump', () => {
    const settled = 2_000;
    expect(bullCadenceAt(AT_2X + settled, GROWTH) - bullCadenceAt(AT_2X - 1, GROWTH)).toBeGreaterThan(0.15);
    expect(bullCadenceAt(AT_10X + settled, GROWTH) - bullCadenceAt(AT_10X - 1, GROWTH)).toBeGreaterThan(0.2);
    expect(bullCadenceAt(AT_100X + settled, GROWTH) - bullCadenceAt(AT_100X - 1, GROWTH)).toBeGreaterThan(0.25);
    for (let t = 0; t < AT_100X + 10_000; t += 16) {
      const done = bullStrideAt(t + 16, GROWTH) - bullStrideAt(t, GROWTH);
      expect(done).toBeGreaterThan(0);
      // One frame never moves the gallop by more than a small fraction of a stride.
      expect(done).toBeLessThan(0.06);
      expect(done).toBeCloseTo(bullCadenceAt(t + 8, GROWTH) * 0.016, 4);
    }
  });

  it('follows the growth rate published with the round for the tiers of the gallop', () => {
    const fast = GROWTH * 2;
    const at2xFast = elapsedMsToReach(200, fast);
    expect(bullCadenceAt(at2xFast + 2_000, fast)).toBeGreaterThan(bullCadenceAt(at2xFast + 2_000, GROWTH));
  });

  it('gives the runner the cadence his speed asks for: speed over stride length, and its exact integral', () => {
    for (const t of [0, 5_000, 20_000, 59_000, 61_000, 90_000]) {
      expect(runnerCadenceAt(t)).toBeCloseTo(speedAt(t) / runnerStrideLength(speedAt(t)), 12);
      // The strides done are the integral of the cadence: no jump, no drift, before and after the top speed.
      const slope = (runnerStrideAt(t + 1) - runnerStrideAt(t)) * 1_000;
      expect(slope).toBeCloseTo(runnerCadenceAt(t + 0.5), 4);
    }
    expect(runnerStrideAt(0)).toBe(0);
    // He lengthens his stride and quickens it: a sprint, not a blur of legs.
    expect(runnerStrideLength(TOP_SPEED)).toBeGreaterThan(runnerStrideLength(START_SPEED));
    expect(runnerCadenceAt(0)).toBeGreaterThan(1.3);
    expect(runnerCadenceAt(600_000)).toBeLessThan(2.6);
  });

  it('keeps the gallop of the bull within what its legs can cover, tier after tier', () => {
    // Ground one hoof must cover during its stance, in body units (withers 100 units = 0,27 scene height).
    for (const t of [0, AT_2X + 3_000, AT_10X + 3_000, AT_100X + 3_000]) {
      const sweep = (speedAt(t) * 0.25) / bullCadenceAt(t, GROWTH) / 0.0027;
      expect(sweep).toBeGreaterThan(52);
      expect(sweep).toBeLessThan(84);
    }
  });
});
