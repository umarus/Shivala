import { describe, expect, it } from 'vitest';

import { BULL_STANCE, FOOTFALL, LEGS, brakePose, bullRig, gallopPose, pawPose, standPose as bullStandPose } from './bull.js';
import { IMPACT_MS, STANCE, TUMBLE_MS, haltPose, runPose, runnerRig, sitPose, tumbleAt, warmupPose } from './runner.js';
import type { RunnerPose } from './runner.js';

const lowestFoot = (pose: RunnerPose): number => {
  const rig = runnerRig(pose);
  return Math.max(rig.heel[0][1], rig.toe[0][1], rig.heel[1][1], rig.toe[1][1]);
};

describe('the runner (realistic adult, design decision of 2026-12-02)', () => {
  it('has adult proportions: about seven and a half heads, legs half the height', () => {
    const rig = runnerRig({ ...haltPose(0), lean: 0, thigh: [0, 0], knee: [0, 0] });
    const top = -rig.head[1] + 100 / 7.5 / 2;
    expect(top).toBeGreaterThan(96);
    expect(top).toBeLessThan(104);
    expect(-rig.hip[1] / top).toBeGreaterThan(0.48);
    expect(-rig.hip[1] / top).toBeLessThan(0.54);
  });

  it('runs a credible cycle: one foot on the ground in support, both off in flight, never under the ground', () => {
    for (let phase = 0; phase < 2; phase += 0.01) {
      const pose = runPose(phase, 0.5);
      const rig = runnerRig(pose);
      const half = ((phase % 0.5) + 0.5) % 0.5;
      const lowest = lowestFoot(pose);
      expect(lowest).toBeLessThanOrEqual(1e-9);
      if (half < STANCE - 0.01) {
        // Support: the lowest foot is on the ground, the other one is well off it.
        expect(lowest).toBeCloseTo(0, 6);
        const feet = [Math.max(rig.heel[0][1], rig.toe[0][1]), Math.max(rig.heel[1][1], rig.toe[1][1])].sort((a, b) => a - b);
        expect(feet[0]).toBeLessThan(-6);
      } else if (half > STANCE + 0.04 && half < 0.46) {
        expect(lowest).toBeLessThan(-0.3);
      }
      // The knee only folds one way, and the head stays above the hips.
      expect(pose.knee[0]).toBeGreaterThan(0);
      expect(pose.knee[1]).toBeGreaterThan(0);
      expect(rig.head[1]).toBeLessThan(rig.hip[1] - 30);
    }
  });

  it('swings each arm against the leg of the same side', () => {
    let against = 0;
    const steps = 200;
    for (let i = 0; i < steps; i += 1) {
      const pose = runPose(i / steps, 0.5);
      // Near leg forward (thigh above its mean) while the near arm is back, and the reverse.
      if ((pose.thigh[0] - 0.21) * (pose.shoulder[0] + 0.14) < 0) against += 1;
      if ((pose.thigh[1] - 0.21) * (pose.shoulder[1] + 0.14) < 0) against += 1;
    }
    expect(against / (steps * 2)).toBeGreaterThan(0.8);
  });

  it('moves without a jump from one frame to the next, over the loop too', () => {
    for (let phase = 0; phase < 1; phase += 0.004) {
      const a = runnerRig(runPose(phase, 0.7));
      const b = runnerRig(runPose(phase + 0.004, 0.7));
      for (const joint of ['hip', 'shoulder', 'head'] as const) expect(Math.hypot(a[joint][0] - b[joint][0], a[joint][1] - b[joint][1])).toBeLessThan(1);
      for (const i of [0, 1] as const) {
        expect(Math.hypot(a.ankle[i][0] - b.ankle[i][0], a.ankle[i][1] - b.ankle[i][1])).toBeLessThan(3.2);
        expect(Math.hypot(a.hand[i][0] - b.hand[i][0], a.hand[i][1] - b.hand[i][1])).toBeLessThan(2);
      }
    }
  });

  it('opens the stride with the effort', () => {
    const span = (effort: number): number => {
      let widest = 0;
      for (let phase = 0; phase < 1; phase += 0.01) {
        const rig = runnerRig(runPose(phase, effort));
        widest = Math.max(widest, Math.abs(rig.ankle[0][0] - rig.ankle[1][0]));
      }
      return widest;
    };
    expect(span(1)).toBeGreaterThan(span(0));
  });

  it('warms up on the spot while the bets are open, and looks behind him now and then', () => {
    let looked = 0;
    for (let t = 0; t < 9_000; t += 50) {
      const pose = warmupPose(t);
      expect(lowestFoot(pose)).toBeLessThanOrEqual(1e-9);
      if (pose.lookBack > 0.5) looked += 1;
    }
    expect(looked).toBeGreaterThan(20);
    expect(looked).toBeLessThan(90);
    expect(warmupPose(1_000).lookBack).toBe(0);
  });

  it('ends a lost round by a tumble, then sits on the trail, feet and seat on the ground', () => {
    expect(tumbleAt(IMPACT_MS - 1, 3.2, 0.5)).toMatchObject({ roll: 0, travel: 0, done: 0 });
    const middle = tumbleAt(IMPACT_MS + TUMBLE_MS / 2, 3.2, 0.5);
    expect(middle.roll).toBeGreaterThan(Math.PI);
    expect(middle.travel).toBeGreaterThan(0);
    const end = tumbleAt(IMPACT_MS + TUMBLE_MS + 2_000, 3.2, 0.5);
    expect(end.done).toBe(1);
    expect(end.roll).toBeCloseTo(Math.PI * 2, 9);
    expect(end.pose.lookBack).toBe(1);
    // Sitting: the feet rest on the ground, within a sole's thickness.
    expect(Math.abs(lowestFoot(sitPose(0)))).toBeLessThan(2.5);
    // The travel only grows: he is pushed forward once, never dragged back.
    let previous = 0;
    for (let t = 0; t < 3_000; t += 20) {
      const travel = tumbleAt(t, 3.2, 0.5).travel;
      expect(travel).toBeGreaterThanOrEqual(previous);
      previous = travel;
    }
  });
});

describe('the bull, only pursuer of the game', () => {
  it('gallops in four beats: hind, hind, fore, fore, then a flight', () => {
    expect(LEGS).toEqual(['hind-far', 'hind-near', 'fore-far', 'fore-near']);
    const order = [...FOOTFALL];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(new Set(order).size).toBe(4);
    // Everything has left the ground before the stride ends.
    expect(Math.max(...order) + BULL_STANCE).toBeLessThan(0.9);
    let flying = 0;
    for (let p = 0; p < 1; p += 0.01) {
      const pose = gallopPose(p, 0.5);
      const rig = bullRig(pose);
      const lowest = Math.max(...rig.hoof.map((hoof) => hoof[1]));
      expect(lowest).toBeLessThanOrEqual(1e-9);
      if (lowest < -0.5) flying += 1;
    }
    expect(flying).toBeGreaterThan(10);
    expect(flying).toBeLessThan(35);
  });

  it('lands each hoof ahead of where it leaves the ground', () => {
    FOOTFALL.forEach((offset, leg) => {
      const landing = bullRig(gallopPose(offset + 0.01, 0.5)).hoof[leg];
      const leaving = bullRig(gallopPose(offset + BULL_STANCE - 0.01, 0.5)).hoof[leg];
      if (landing === undefined || leaving === undefined) throw new Error('missing hoof');
      expect(landing[0]).toBeGreaterThan(leaving[0] + 15);
    });
  });

  it('gallops without a jump from one frame to the next, over the loop too', () => {
    for (let p = 0; p < 1; p += 0.004) {
      const a = bullRig(gallopPose(p, 0.8));
      const b = bullRig(gallopPose(p + 0.004, 0.8));
      expect(Math.abs(a.bodyY - b.bodyY)).toBeLessThan(1.5);
      for (let leg = 0; leg < 4; leg += 1) {
        const ha = a.hoof[leg];
        const hb = b.hoof[leg];
        if (ha === undefined || hb === undefined) throw new Error('missing hoof');
        expect(Math.hypot(ha[0] - hb[0], ha[1] - hb[1])).toBeLessThan(4);
      }
    }
  });

  it('stands on its four hooves when it stops, brakes or scrapes the ground', () => {
    for (const pose of [bullStandPose(0), bullStandPose(700), brakePose()]) {
      const rig = bullRig(pose);
      for (const hoof of rig.hoof) expect(hoof[1]).toBeGreaterThan(-4.5);
    }
    // Scraping: three hooves stay down, the near fore hoof moves.
    let lifted = 0;
    const xs = new Set<number>();
    for (let t = 0; t < 2_600; t += 50) {
      const rig = bullRig(pawPose(t));
      for (const leg of [0, 1, 2]) expect(rig.hoof[leg]?.[1] ?? -99).toBeGreaterThan(-4);
      const paw = rig.hoof[3];
      if (paw === undefined) throw new Error('missing hoof');
      xs.add(Math.round(paw[0]));
      if (paw[1] < -1.5) lifted += 1;
    }
    expect(xs.size).toBeGreaterThan(5);
    expect(lifted).toBeGreaterThan(3);
  });

  it('carries its muzzle low in the charge, lower than its withers', () => {
    for (let p = 0; p < 1; p += 0.05) {
      const rig = bullRig(gallopPose(p, 1));
      // Withers 100 units up; the nostril stays below 70.
      expect(rig.nostril[1]).toBeGreaterThan(-72);
      expect(rig.nostril[0]).toBeGreaterThan(85);
    }
  });
});
