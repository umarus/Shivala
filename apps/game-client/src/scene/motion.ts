import { elapsedMsToReach } from '@shivala/fairness';

import { TIER_FADE_MS, TIER_THRESHOLDS_CENTS } from './model.js';

/**
 * Motion of the chase: speed of the scenery, cadence of the runner and of the bull, and how
 * threatening the bull is. Pure functions of the elapsed time of the round (and of its public
 * growth rate): two rounds move identically until the server stops one of them (SPEC §10).
 *
 * There is ONE pursuer in the whole game, a black bull. At 2x, 10x and 100x it does not turn
 * into another animal: it gets closer, faster, dustier, and the daylight sinks.
 */

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

// ---------------------------------------------------------------------------
// Speed of the scenery
// ---------------------------------------------------------------------------

/**
 * The trail runs at the speed the runner really covers with his legs: 1,2 scene height per
 * second at the start is already a fast run for a man 0,36 scene height tall, and 2,4 is a
 * sprint. Faster, and his feet could only skate.
 */
export const START_SPEED = 1.2; // scene heights per second
const ACCELERATION = 0.02; // scene heights per second, per second
export const TOP_SPEED = 2.4;

/** Speed of the scenery, in scene heights per second. */
export function speedAt(elapsedMs: number): number {
  return Math.min(TOP_SPEED, START_SPEED + (ACCELERATION * elapsedMs) / 1_000);
}

/** Distance run, in scene heights. */
export function distanceAt(elapsedMs: number): number {
  const t = elapsedMs / 1_000;
  const tTop = (TOP_SPEED - START_SPEED) / ACCELERATION;
  if (t <= tTop) return START_SPEED * t + 0.5 * ACCELERATION * t * t;
  return START_SPEED * tTop + 0.5 * ACCELERATION * tTop * tTop + TOP_SPEED * (t - tTop);
}

// ---------------------------------------------------------------------------
// Cadence: the stride covers the ground that passes under the feet
// ---------------------------------------------------------------------------

/**
 * Runner: ground covered by one full cycle (two steps), in scene heights, at the start and at
 * the top speed. Faster, he both lengthens his stride and quickens it; his cadence is the
 * speed divided by this length, so that a foot on the ground goes back with the ground.
 */
export const RUNNER_STRIDE_START = 0.782;
export const RUNNER_STRIDE_TOP = 0.979;

/** Ground covered by one running cycle at a speed, in scene heights. */
export function runnerStrideLength(speed: number): number {
  const k = clamp01((speed - START_SPEED) / (TOP_SPEED - START_SPEED));
  return RUNNER_STRIDE_START + (RUNNER_STRIDE_TOP - RUNNER_STRIDE_START) * k;
}

/** Bull: gallop strides per second at the start, gained per unit of speed, and at each tier. */
const BULL_BASE_CADENCE = 1.55;
const BULL_CADENCE_PER_SPEED = 0.8;
export const BULL_TIER_CADENCE_BOOST = [0.2, 0.25, 0.3] as const;

/** Running cycles per second of the runner. */
export function runnerCadenceAt(elapsedMs: number): number {
  const speed = speedAt(elapsedMs);
  return speed / runnerStrideLength(speed);
}

/**
 * Running cycles done by the runner since the start: the exact integral of his cadence (the
 * stride length is linear in the speed, and the speed linear in time until it tops out).
 */
export function runnerStrideAt(elapsedMs: number): number {
  const t = Math.max(0, elapsedMs / 1_000);
  const tTop = (TOP_SPEED - START_SPEED) / ACCELERATION;
  // Stride length = a + b * speed.
  const b = (RUNNER_STRIDE_TOP - RUNNER_STRIDE_START) / (TOP_SPEED - START_SPEED);
  const a = RUNNER_STRIDE_START - b * START_SPEED;
  const primitive = (speed: number): number => (speed / b - (a / (b * b)) * Math.log(a + b * speed)) / ACCELERATION;
  const rising = primitive(speedAt(Math.min(t, tTop) * 1_000)) - primitive(START_SPEED);
  return t <= tTop ? rising : rising + (TOP_SPEED / RUNNER_STRIDE_TOP) * (t - tTop);
}

/** Milliseconds elapsed since each threshold (2x, 10x, 100x) was passed; negative before. */
export function sinceTiersMs(elapsedMs: number, growthRatePerMs: number): readonly number[] {
  return TIER_THRESHOLDS_CENTS.map((threshold) => elapsedMs - elapsedMsToReach(threshold, growthRatePerMs));
}

/** Gallop strides per second of the bull: it rises with the speed, and again at each tier. */
export function bullCadenceAt(elapsedMs: number, growthRatePerMs: number): number {
  let cadence = BULL_BASE_CADENCE + BULL_CADENCE_PER_SPEED * (speedAt(elapsedMs) - START_SPEED);
  sinceTiersMs(elapsedMs, growthRatePerMs).forEach((since, index) => {
    cadence += (BULL_TIER_CADENCE_BOOST[index] ?? 0) * clamp01(since / TIER_FADE_MS);
  });
  return cadence;
}

/**
 * Gallop strides done by the bull since the start: the exact integral of its cadence, so the
 * legs never jump when a tier is passed.
 */
export function bullStrideAt(elapsedMs: number, growthRatePerMs: number): number {
  const t = elapsedMs / 1_000;
  let strides = BULL_BASE_CADENCE * t + BULL_CADENCE_PER_SPEED * (distanceAt(elapsedMs) - START_SPEED * t);
  sinceTiersMs(elapsedMs, growthRatePerMs).forEach((since, index) => {
    if (since <= 0) return;
    // Integral of a ramp from 0 to 1 over TIER_FADE_MS, then 1.
    const ramp = since < TIER_FADE_MS ? (since * since) / (2 * TIER_FADE_MS) : since - TIER_FADE_MS / 2;
    strides += ((BULL_TIER_CADENCE_BOOST[index] ?? 0) * ramp) / 1_000;
  });
  return strides;
}

// ---------------------------------------------------------------------------
// Menace: what the tiers change
// ---------------------------------------------------------------------------

export interface Menace {
  /** Position in the tiers as a real number: 0 at the start, 3 once the 100x tier is fully in. */
  readonly level: number;
  /** Resting distance between the muzzle of the bull and the runner, in scene heights. */
  readonly noseGap: number;
  /** Amount of dust raised by the hooves, 0 to 1. */
  readonly dust: number;
  /** Strength of the breath of the bull, 0 to 1. */
  readonly breath: number;
  /** How far the daylight has sunk towards a heavy late afternoon, 0 to 1. */
  readonly dusk: number;
  /** Camera tremble, 0 to 1: none before 10x. */
  readonly shake: number;
}

const NOSE_GAP = [0.5, 0.37, 0.25, 0.15] as const;
const DUST = [0.3, 0.55, 0.8, 1] as const;
const BREATH = [0.3, 0.55, 0.8, 1] as const;
const DUSK = [0, 0.3, 0.62, 1] as const;
const SHAKE = [0, 0, 0.55, 1] as const;

function along(keys: readonly number[], level: number): number {
  const clamped = Math.max(0, Math.min(keys.length - 1, level));
  const index = Math.min(keys.length - 2, Math.floor(clamped));
  const a = keys[index] ?? 0;
  const b = keys[index + 1] ?? a;
  return a + (b - a) * (clamped - index);
}

/** What a position in the tiers (see `tierProgress`) means for the chase. */
export function menaceAt(tierProgress: number): Menace {
  const level = Math.max(0, Math.min(3, tierProgress));
  return {
    level,
    noseGap: along(NOSE_GAP, level),
    dust: along(DUST, level),
    breath: along(BREATH, level),
    dusk: along(DUSK, level),
    shake: along(SHAKE, level),
  };
}

/**
 * Smallest distance of the muzzle at the very start of a race, before the bull settles in the
 * chase. A wide scene starts it farther (see the renderer): it waits at the far left.
 */
export const START_NOSE_GAP = 0.62;
const SETTLE_MS = 1_400;

/** 0 at the start of a race, 1 once the bull has settled in the chase. */
export function settleAt(elapsedMs: number): number {
  const u = clamp01(elapsedMs / SETTLE_MS);
  return u * u * (3 - 2 * u);
}

/**
 * Distance between the muzzle of the bull and the runner, in scene heights. It breathes and
 * the bull lunges every few seconds: a fixed rhythm, the same in every round. It never reaches
 * zero during a race: only `round.crashed` closes the gap.
 */
export function noseGapAt(elapsedMs: number, tierProgress: number, startGap = START_NOSE_GAP): number {
  const t = elapsedMs / 1_000;
  const rest = menaceAt(tierProgress).noseGap;
  const breathing = rest * (0.07 * Math.sin(t * 1.3) + 0.04 * Math.sin(t * 0.47 + 1));
  const cycle = (t + 2.2) % 5.6;
  const lunge = cycle < 1.1 ? Math.sin((cycle / 1.1) * Math.PI) : 0;
  const settled = settleAt(elapsedMs);
  return startGap + (rest - startGap) * settled + (breathing - rest * 0.28 * lunge) * settled;
}

/**
 * Camera tremble in scene heights, [x, y]: nothing before 10x, then a light shudder that beats
 * with the gallop. The multiplier is laid over the canvas and does not move.
 */
export function shakeAt(elapsedMs: number, tierProgress: number, bullStride: number): readonly [number, number] {
  const strength = menaceAt(tierProgress).shake;
  if (strength <= 0) return [0, 0];
  const t = elapsedMs / 1_000;
  const beat = Math.max(0, Math.sin(bullStride * Math.PI * 2)) ** 3;
  const amplitude = 0.0035 * strength;
  return [amplitude * (Math.sin(t * 37) * 0.6 + Math.sin(t * 23.3) * 0.4), amplitude * (Math.cos(t * 31) * 0.5 + beat)];
}
