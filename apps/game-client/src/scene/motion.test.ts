import { elapsedMsToReach } from '@shivala/fairness';
import { TEST_GAME_CONFIG } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { ART_SPEC, BISON_STRIDE, RUNNER_STRIDE, landingsOf } from './art.js';
import { tierProgress } from './model.js';
import {
  bisonAdvanceAt,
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
      expect(shakeAt(t, tierProgress(t, GROWTH), bisonStrideAt(t, tierProgress(t, GROWTH)))).toEqual([0, 0]);
    }
    let moved = false;
    for (let t = AT_10X + 2_000; t < AT_100X + 20_000; t += 137) {
      const [x, y] = shakeAt(t, tierProgress(t, GROWTH), bisonStrideAt(t, tierProgress(t, GROWTH)));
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

  it('gallops the bison faster as the round speeds up, and faster still while each tier brings it closer, without ever making the legs jump', () => {
    const ground = (t: number): number => speedAt(t) / BISON_STRIDE;
    // With the speed of the ground.
    expect(bisonCadenceAt(31_000, GROWTH)).toBeGreaterThan(bisonCadenceAt(5_000, GROWTH) + 0.4);
    // While a tier closes the gap, the legs turn faster than the ground alone asks.
    const surge = (from: number): number => {
      let sum = 0;
      for (let t = from; t < from + 1_600; t += 50) sum += bisonCadenceAt(t, GROWTH) - ground(t);
      return sum / 32;
    };
    const lull = (surge(AT_2X - 5_600) + surge(AT_2X - 3_600) + surge(AT_2X - 1_600)) / 3;
    expect(surge(AT_2X)).toBeGreaterThan(lull + 0.05);
    for (let t = 0; t < AT_100X + 10_000; t += 16) {
      const done = bisonStrideAt(t + 16, tierProgress(t + 16, GROWTH)) - bisonStrideAt(t, tierProgress(t, GROWTH));
      expect(done).toBeGreaterThan(0);
      // One frame never moves the legs by more than a small fraction of a stride.
      expect(done).toBeLessThan(0.07);
      expect(done).toBeCloseTo(bisonCadenceAt(t + 8, GROWTH) * 0.016, 3);
    }
    // A gallop, never a blur of legs: under three and a half strides a second, wide scene included.
    for (let t = 0; t < AT_100X + 10_000; t += 50) {
      expect(bisonCadenceAt(t, GROWTH, 1.4)).toBeLessThan(3.5);
      expect(bisonCadenceAt(t, GROWTH)).toBeGreaterThan(1);
    }
  });

  it('follows the growth rate published with the round for the tiers of the bison', () => {
    const fast = GROWTH * 2;
    const at2xFast = elapsedMsToReach(200, fast);
    const t = at2xFast + 2_000;
    expect(bisonAdvanceAt(t, tierProgress(t, fast))).toBeGreaterThan(bisonAdvanceAt(t, tierProgress(t, GROWTH)));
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

  it('plays the gallop of the bison with the ground: its planted hooves do not slide, at any speed of the round', () => {
    // One loop of the footage is one stride of a real gallop: 19 frames, about 0,8 s, and a
    // stride some two body lengths long (measured on the footage by the art pipeline).
    const run = ART_SPEC.full.bison.run;
    expect(run.frames).toBe(Math.round(run.duration * 24));
    expect(run.duration).toBeGreaterThan(0.5);
    expect(run.duration).toBeLessThan(1.1);
    expect(BISON_STRIDE).toBeGreaterThan(0.5);
    expect(BISON_STRIDE).toBeLessThan(0.9);
    // Ground the bison covers = ground that ran under the chase + what it gained on the runner.
    // Ground its hooves cover = strides played x length of a stride. The two are the same at
    // every instant: before, between and after the tiers, in a lunge, on a wide scene.
    let worst = 0;
    for (const startGap of [undefined, 1.4]) {
      for (let t = 0; t <= AT_100X + 30_000; t += 97) {
        const progress = (at: number): number => tierProgress(at, GROWTH);
        const body = distanceAt(t + 16) - distanceAt(t) + bisonAdvanceAt(t + 16, progress(t + 16), startGap) - bisonAdvanceAt(t, progress(t), startGap);
        const hooves = (bisonStrideAt(t + 16, progress(t + 16), startGap) - bisonStrideAt(t, progress(t), startGap)) * BISON_STRIDE;
        worst = Math.max(worst, Math.abs(hooves - body) / (speedAt(t) * 0.016));
      }
    }
    expect(worst).toBeLessThan(1e-9);
    expect(bisonStrideAt(0, 0)).toBe(0);
    // Away from the tiers and the lunges, the cadence is the speed over the stride.
    expect(bisonCadenceAt(600_000, GROWTH) * BISON_STRIDE).toBeGreaterThan(TOP_SPEED * 0.97);
    expect(bisonCadenceAt(600_000, GROWTH) * BISON_STRIDE).toBeLessThan(TOP_SPEED * 1.03);
  });

  it('knows when each hoof of the gallop comes down: four strikes a stride, in both qualities', () => {
    for (const quality of ['full', 'light'] as const) {
      const run = ART_SPEC[quality].bison.run;
      const landings = landingsOf(run);
      expect(landings).toHaveLength(4);
      for (const landing of landings) {
        expect(landing.phase).toBeGreaterThanOrEqual(0);
        expect(landing.phase).toBeLessThan(1);
        expect(landing.x).toBeGreaterThan(0);
        expect(landing.x).toBeLessThan(run.w);
      }
      // A phase of suspension: at least one frame with no hoof on the ground.
      expect(run.contacts.some((contacts) => contacts.length === 0)).toBe(true);
      // The breath has a place in every frame, inside the picture.
      expect(run.muzzle).toHaveLength(run.frames);
    }
    expect(landingsOf(ART_SPEC.full.bison.run)).toBe(landingsOf(ART_SPEC.full.bison.run));
  });
});
