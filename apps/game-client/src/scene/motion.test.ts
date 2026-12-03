import { elapsedMsToReach } from '@shivala/fairness';
import { TEST_GAME_CONFIG } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { BISON_STRIDE, RUNNER_STRIDE } from './art.js';
import { tierProgress } from './model.js';
import {
  bisonCadenceAt,
  bisonStrideAt,
  distanceAt,
  menaceAt,
  noseGapAt,
  runnerCadenceAt,
  runnerStrideAt,
  shakeAt,
  speedAt,
  START_SPEED,
  TOP_SPEED,
} from './motion.js';

const GROWTH = TEST_GAME_CONFIG.growthRatePerMs;
const AT_2X = elapsedMsToReach(200, GROWTH);
const AT_10X = elapsedMsToReach(1_000, GROWTH);
const AT_100X = elapsedMsToReach(10_000, GROWTH);

describe('motion of the chase (one pursuer, the bison, more menacing at each tier)', () => {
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

  it('makes the bison closer, dustier, louder and the amber light brighter at each tier, never the reverse', () => {
    const tiers = [0, 1, 2, 3].map(menaceAt);
    for (let i = 1; i < tiers.length; i += 1) {
      const before = tiers[i - 1];
      const after = tiers[i];
      if (before === undefined || after === undefined) throw new Error('missing tier');
      expect(after.noseGap).toBeLessThan(before.noseGap);
      expect(after.dust).toBeGreaterThan(before.dust);
      expect(after.breath).toBeGreaterThan(before.breath);
      expect(after.glow).toBeGreaterThan(before.glow);
      expect(after.embers).toBeGreaterThan(before.embers);
      expect(after.blur).toBeGreaterThan(before.blur);
    }
    expect(menaceAt(0).glow).toBe(0);
    expect(menaceAt(3).glow).toBe(1);
    // The blur of speed stays discreet.
    expect(menaceAt(3).blur).toBeLessThan(0.8);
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
      expect(shakeAt(t, tierProgress(t, GROWTH), bisonStrideAt(t, GROWTH))).toEqual([0, 0]);
    }
    let moved = false;
    for (let t = AT_10X + 2_000; t < AT_100X + 20_000; t += 137) {
      const [x, y] = shakeAt(t, tierProgress(t, GROWTH), bisonStrideAt(t, GROWTH));
      // Never more than one percent of the scene height.
      expect(Math.hypot(x, y)).toBeLessThan(0.01);
      if (x !== 0 || y !== 0) moved = true;
    }
    expect(moved).toBe(true);
  });

  it('keeps the bison behind the runner for the whole race, at every tier: only round.crashed closes the gap', () => {
    for (let t = 0; t <= AT_100X + 60_000; t += 50) {
      const gap = noseGapAt(t, tierProgress(t, GROWTH));
      expect(gap).toBeGreaterThan(0.07);
      expect(gap).toBeLessThan(0.7);
    }
  });

  it('brings the bison closer after each tier than before it', () => {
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
    // Still a man running: never more than about three loops of his footage a second.
    expect(runnerCadenceAt(600_000)).toBeLessThan(3.2);
    // The stride count is the integral of the cadence: no jump, no step backwards.
    for (let t = 0; t < 120_000; t += 100) {
      const done = runnerStrideAt(t + 100) - runnerStrideAt(t);
      expect(done).toBeGreaterThan(0);
      expect(done).toBeCloseTo(runnerCadenceAt(t + 50) * 0.1, 6);
    }
  });

  it('speeds the bison up at 2x, 10x and 100x without ever making the legs jump', () => {
    const settled = 2_000;
    expect(bisonCadenceAt(AT_2X + settled, GROWTH) - bisonCadenceAt(AT_2X - 1, GROWTH)).toBeGreaterThan(0.09);
    expect(bisonCadenceAt(AT_10X + settled, GROWTH) - bisonCadenceAt(AT_10X - 1, GROWTH)).toBeGreaterThan(0.11);
    expect(bisonCadenceAt(AT_100X + settled, GROWTH) - bisonCadenceAt(AT_100X - 1, GROWTH)).toBeGreaterThan(0.14);
    for (let t = 0; t < AT_100X + 10_000; t += 16) {
      const done = bisonStrideAt(t + 16, GROWTH) - bisonStrideAt(t, GROWTH);
      expect(done).toBeGreaterThan(0);
      // One frame never moves the legs by more than a small fraction of a loop.
      expect(done).toBeLessThan(0.07);
      expect(done).toBeCloseTo(bisonCadenceAt(t + 8, GROWTH) * 0.016, 4);
    }
  });

  it('follows the growth rate published with the round for the tiers of the bison', () => {
    const fast = GROWTH * 2;
    const at2xFast = elapsedMsToReach(200, fast);
    expect(bisonCadenceAt(at2xFast + 2_000, fast)).toBeGreaterThan(bisonCadenceAt(at2xFast + 2_000, GROWTH));
  });

  it('gives the runner the cadence his speed asks for: his feet do not skate on the ground', () => {
    for (const t of [0, 5_000, 20_000, 31_000, 34_000, 90_000]) {
      // Ground covered by his loops = ground that ran under him, at every speed.
      expect(runnerCadenceAt(t) * RUNNER_STRIDE).toBeCloseTo(speedAt(t), 12);
      expect(runnerStrideAt(t) * RUNNER_STRIDE).toBeCloseTo(distanceAt(t), 9);
      const slope = (runnerStrideAt(t + 1) - runnerStrideAt(t)) * 1_000;
      expect(slope).toBeCloseTo(runnerCadenceAt(t + 0.5), 4);
    }
    expect(runnerStrideAt(0)).toBe(0);
    expect(runnerCadenceAt(0)).toBeGreaterThan(1.5);
    expect(TOP_SPEED).toBeGreaterThan(START_SPEED);
  });

  it('starts the bison with hooves that cover the ground, then lets them slide a little rather than blur', () => {
    // At the start: no slide at all.
    expect(bisonCadenceAt(0, GROWTH) * BISON_STRIDE).toBeCloseTo(speedAt(0), 9);
    for (const t of [AT_2X + 3_000, AT_10X + 3_000, AT_100X + 3_000, 600_000]) {
      const covered = bisonCadenceAt(t, GROWTH) * BISON_STRIDE;
      // Never faster than the ground, never less than three quarters of it, never a blur of legs.
      expect(covered).toBeLessThanOrEqual(speedAt(t) * 1.02);
      expect(covered).toBeGreaterThan(speedAt(t) * 0.75);
      expect(bisonCadenceAt(t, GROWTH)).toBeLessThan(3.6);
    }
  });
});
