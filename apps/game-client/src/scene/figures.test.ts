import { describe, expect, it } from 'vitest';

import { BULL_STANCE, FOOTFALL, LEGS, PAW_ACTIVE, PAW_LOOP_MS, SWEEP_DEFAULT, SWEEP_MAX, SWEEP_MIN, blendBull, brakePose, bullAir, bullRig, gallopPose, pawPose, standPose as bullStandPose } from './bull.js';
import { IMPACT_MS, STANCE, TUMBLE_MS, haltPose, runPose, runnerRig, sitPose, tumbleAt, warmupPose } from './runner.js';
import type { RunnerPose } from './runner.js';
import { START_SPEED, TOP_SPEED, runnerStrideLength } from './motion.js';
import { RUNNER_SIZE } from './renderer.js';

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

  it('covers with each stride the ground that runs under him: his feet do not skate', () => {
    // Ground that passes under the hip while one foot is planted (heel first, then toe), in his own units.
    const planted = (effort: number): number => {
      const samples = 44;
      let total = 0;
      let previous = runnerRig(runPose(0, effort));
      for (let k = 1; k <= samples; k += 1) {
        const rig = runnerRig(runPose((STANCE * k) / samples, effort));
        const onHeel = previous.heel[0][1] >= previous.toe[0][1];
        total += onHeel ? previous.heel[0][0] - rig.heel[0][0] : previous.toe[0][0] - rig.toe[0][0];
        previous = rig;
      }
      return total;
    };
    for (const effort of [0, 0.25, 0.5, 0.75, 1]) {
      const speed = START_SPEED + (TOP_SPEED - START_SPEED) * effort;
      // What the trail runs during one stance, in scene heights: speed x time on the ground.
      const ground = STANCE * runnerStrideLength(speed);
      expect((planted(effort) * RUNNER_SIZE) / 100 / ground).toBeGreaterThan(0.96);
      expect((planted(effort) * RUNNER_SIZE) / 100 / ground).toBeLessThan(1.04);
    }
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
  const xOf = (p: readonly [number, number] | undefined): number => {
    if (p === undefined) throw new Error('missing joint');
    return p[0];
  };
  const yOf = (p: readonly [number, number] | undefined): number => {
    if (p === undefined) throw new Error('missing joint');
    return p[1];
  };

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
      // No hoof ever goes under the ground.
      for (const hoof of rig.hoof) expect(hoof[1]).toBeLessThanOrEqual(1e-9);
      if (bullAir(pose) > 0.5) flying += 1;
    }
    expect(flying).toBeGreaterThan(10);
    expect(flying).toBeLessThan(35);
  });

  it('keeps a hoof on the ground exactly on the ground, going back with the trail: it cannot slide', () => {
    for (const sweep of [SWEEP_MIN, SWEEP_DEFAULT, SWEEP_MAX]) {
      FOOTFALL.forEach((offset, leg) => {
        const xs: number[] = [];
        for (let k = 0; k <= 10; k += 1) {
          const rig = bullRig(gallopPose(offset + (BULL_STANCE * k) / 10 - (k === 10 ? 1e-9 : 0), 0.5, sweep));
          expect(yOf(rig.hoof[leg])).toBeCloseTo(0, 9);
          xs.push(xOf(rig.hoof[leg]));
        }
        // Equal steps backwards, a whole sweep in all: the speed of the ground.
        for (let k = 1; k <= 10; k += 1) expect((xs[k - 1] ?? 0) - (xs[k] ?? 0)).toBeCloseTo(sweep / 10, 4);
      });
    }
    // Outside its bounds the sweep is held: a leg cannot reach any distance.
    expect(gallopPose(0.3, 0.5, 500)).toEqual(gallopPose(0.3, 0.5, SWEEP_MAX));
  });

  it('gallops without a jump from one frame to the next, over the loop too', () => {
    for (let p = 0; p < 1; p += 0.004) {
      const a = bullRig(gallopPose(p, 0.8));
      const b = bullRig(gallopPose(p + 0.004, 0.8));
      for (let leg = 0; leg < 4; leg += 1) {
        for (const joint of ['root', 'upper', 'knee', 'fetlock', 'hoof'] as const) {
          expect(Math.hypot(xOf(a[joint][leg]) - xOf(b[joint][leg]), yOf(a[joint][leg]) - yOf(b[joint][leg]))).toBeLessThan(4.5);
        }
      }
      expect(Math.hypot(a.nostril[0] - b.nostril[0], a.nostril[1] - b.nostril[1])).toBeLessThan(1.5);
    }
  });

  it('has legs that fold like legs: knee forward, hock backward, bones of constant length', () => {
    const length = (a: readonly [number, number] | undefined, b: readonly [number, number] | undefined): number => Math.hypot(xOf(a) - xOf(b), yOf(a) - yOf(b));
    const square = bullRig(bullStandPose(0));
    const poses = [bullStandPose(0), brakePose(), pawPose(260), pawPose(700)];
    for (let p = 0; p < 1; p += 0.02) poses.push(gallopPose(p, 0), gallopPose(p, 1, SWEEP_MAX), gallopPose(p, 0.5, SWEEP_MIN));
    for (const pose of poses) {
      const rig = bullRig(pose);
      for (let leg = 0; leg < 4; leg += 1) {
        // The bones keep their length, within the little a hoof at the end of its reach asks for.
        for (const [from, to] of [['root', 'upper'], ['upper', 'knee'], ['knee', 'fetlock']] as const) {
          const ratio = length(rig[from][leg], rig[to][leg]) / length(square[from][leg], square[to][leg]);
          expect(ratio).toBeGreaterThan(0.9);
          expect(ratio).toBeLessThan(1.1);
        }
        // Which side of the line from the upper joint to the fetlock the middle joint is on.
        const ux = xOf(rig.fetlock[leg]) - xOf(rig.upper[leg]);
        const uy = yOf(rig.fetlock[leg]) - yOf(rig.upper[leg]);
        const side = (ux * (yOf(rig.knee[leg]) - yOf(rig.upper[leg])) - uy * (xOf(rig.knee[leg]) - xOf(rig.upper[leg]))) / Math.hypot(ux, uy);
        // Fore leg: the knee is in front (or on the line when the leg is straight). Hind leg: the hock is behind.
        if (leg >= 2) expect(side).toBeLessThan(1.5);
        else expect(side).toBeGreaterThan(2);
      }
    }
  });

  it('stands on its four hooves when it stops, brakes or scrapes the ground', () => {
    for (const pose of [bullStandPose(0), bullStandPose(700), brakePose()]) {
      const rig = bullRig(pose);
      for (const hoof of rig.hoof) expect(hoof[1]).toBeCloseTo(0, 9);
      // Fore hooves in front of hind hooves, a body length apart.
      expect(xOf(rig.hoof[3]) - xOf(rig.hoof[1])).toBeGreaterThan(70);
    }
    // Scraping: three hooves stay down, the near fore hoof is lifted, carried forward, and dragged back on the ground.
    let lifted = 0;
    let dragged = 0;
    const xs = new Set<number>();
    for (let t = 0; t < PAW_LOOP_MS; t += 25) {
      const rig = bullRig(pawPose(t));
      for (const leg of [0, 1, 2]) expect(yOf(rig.hoof[leg])).toBeCloseTo(0, 9);
      xs.add(Math.round(xOf(rig.hoof[3])));
      if (yOf(rig.hoof[3]) < -1.5) lifted += 1;
      else if (xOf(rig.hoof[3]) < xOf(bullRig(pawPose(t - 25)).hoof[3]) - 0.5) dragged += 1;
    }
    expect(xs.size).toBeGreaterThan(8);
    expect(lifted).toBeGreaterThan(8);
    expect(dragged).toBeGreaterThan(8);
    // Then a pause, standing square.
    expect(yOf(bullRig(pawPose(PAW_LOOP_MS * (PAW_ACTIVE + 0.1))).hoof[3])).toBeCloseTo(0, 9);
  });

  it('carries its muzzle low in the charge, lower than its withers', () => {
    for (let p = 0; p < 1; p += 0.05) {
      const rig = bullRig(gallopPose(p, 1));
      // Withers 100 units up; the nostril stays below 72.
      expect(rig.nostril[1]).toBeGreaterThan(-72);
      expect(rig.nostril[0]).toBeGreaterThan(85);
      // And the body rides lower than when it stands.
      expect(gallopPose(p, 1).drop).toBeGreaterThan(5);
    }
    // Standing, the head is carried higher than in the charge.
    expect(bullRig(bullStandPose(0)).nostril[1]).toBeLessThan(bullRig(gallopPose(0.5, 1)).nostril[1]);
  });

  it('blends two poses joint by joint, for the braking and the halt', () => {
    const half = blendBull(gallopPose(0.3, 1), brakePose(), 0.5);
    expect(half.drop).toBeCloseTo((gallopPose(0.3, 1).drop + brakePose().drop) / 2, 9);
    expect(blendBull(gallopPose(0.3, 1), brakePose(), 1).hoof).toEqual(brakePose().hoof);
    for (const hoof of bullRig(half).hoof) expect(hoof[1]).toBeLessThanOrEqual(1e-9);
  });
});
