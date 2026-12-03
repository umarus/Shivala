import { elapsedMsToReach } from '@shivala/fairness';

import { BISON_STRIDE, RUNNER_STRIDE } from './art.js';
import { TIER_FADE_MS, TIER_THRESHOLDS_CENTS } from './model.js';

/**
 * Motion of the chase: speed of the scenery, cadence of the runner and of the bison, and how
 * threatening the bison is. Pure functions of the elapsed time of the round (and of its public
 * growth rate): two rounds move identically until the server stops one of them (SPEC §10).
 *
 * There is ONE pursuer in the whole game, a bison. At 2x, 10x and 100x it does not turn into
 * another animal: it gets closer, faster, dustier, and the embers fly thicker.
 */

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

// ---------------------------------------------------------------------------
// Speed of the scenery
// ---------------------------------------------------------------------------

/**
 * The ground runs at the speed the filmed runner really covers with his legs: one loop of his
 * footage covers `RUNNER_STRIDE` scene heights, and more than about three loops a second would
 * no longer read as a man running.
 */
export const START_SPEED = 1.15; // scene heights per second
const ACCELERATION = 0.02; // scene heights per second, per second
export const TOP_SPEED = 1.8;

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

/** Loops of his footage the runner plays per second: his speed over the ground one loop covers. */
export function runnerCadenceAt(elapsedMs: number): number {
  return speedAt(elapsedMs) / RUNNER_STRIDE;
}

/**
 * Loops played by the runner since the start: the distance run over the ground one loop
 * covers. Exact, so a foot on the ground goes back with the ground at every speed.
 */
export function runnerStrideAt(elapsedMs: number): number {
  return distanceAt(Math.max(0, elapsedMs)) / RUNNER_STRIDE;
}

/**
 * Bison: loops of its footage per second. At the start its hooves cover the ground exactly
 * (speed over `BISON_STRIDE`); the footage is a slow gait, and played fast enough to keep up
 * with the top speed it would only blur: the cadence rises less than the speed, and a little
 * more at each tier.
 */
const BISON_BASE_CADENCE = START_SPEED / BISON_STRIDE;
const BISON_CADENCE_PER_SPEED = 0.75;
export const BISON_TIER_CADENCE_BOOST = [0.1, 0.12, 0.15] as const;

/** Milliseconds elapsed since each threshold (2x, 10x, 100x) was passed; negative before. */
export function sinceTiersMs(elapsedMs: number, growthRatePerMs: number): readonly number[] {
  return TIER_THRESHOLDS_CENTS.map((threshold) => elapsedMs - elapsedMsToReach(threshold, growthRatePerMs));
}

/** Loops per second of the bison: it rises with the speed, and again at each tier. */
export function bisonCadenceAt(elapsedMs: number, growthRatePerMs: number): number {
  let cadence = BISON_BASE_CADENCE + BISON_CADENCE_PER_SPEED * (speedAt(elapsedMs) - START_SPEED);
  sinceTiersMs(elapsedMs, growthRatePerMs).forEach((since, index) => {
    cadence += (BISON_TIER_CADENCE_BOOST[index] ?? 0) * clamp01(since / TIER_FADE_MS);
  });
  return cadence;
}

/**
 * Loops played by the bison since the start: the exact integral of its cadence, so the
 * legs never jump when a tier is passed.
 */
export function bisonStrideAt(elapsedMs: number, growthRatePerMs: number): number {
  const t = elapsedMs / 1_000;
  let strides = BISON_BASE_CADENCE * t + BISON_CADENCE_PER_SPEED * (distanceAt(elapsedMs) - START_SPEED * t);
  sinceTiersMs(elapsedMs, growthRatePerMs).forEach((since, index) => {
    if (since <= 0) return;
    // Integral of a ramp from 0 to 1 over TIER_FADE_MS, then 1.
    const ramp = since < TIER_FADE_MS ? (since * since) / (2 * TIER_FADE_MS) : since - TIER_FADE_MS / 2;
    strides += ((BISON_TIER_CADENCE_BOOST[index] ?? 0) * ramp) / 1_000;
  });
  return strides;
}

// ---------------------------------------------------------------------------
// Menace: what the tiers change
// ---------------------------------------------------------------------------

export interface Menace {
  /** Position in the tiers as a real number: 0 at the start, 3 once the 100x tier is fully in. */
  readonly level: number;
  /** Resting distance between the muzzle of the bison and the back of the runner, in scene heights. */
  readonly noseGap: number;
  /** Amount of dust raised by the hooves, 0 to 1. */
  readonly dust: number;
  /** Strength of the breath of the bison, 0 to 1. */
  readonly breath: number;
  /** How bright the amber light is (horizon, rim of the bison, trail on the ground), 0 to 1. */
  readonly glow: number;
  /** How thick the embers fly, 0 to 1. */
  readonly embers: number;
  /** Speed blur of the ground, 0 to 1: discreet. */
  readonly blur: number;
  /** Camera tremble, 0 to 1: none before 10x. */
  readonly shake: number;
}

const NOSE_GAP = [0.38, 0.27, 0.18, 0.11] as const;
const DUST = [0.3, 0.55, 0.8, 1] as const;
const BREATH = [0.3, 0.55, 0.8, 1] as const;
const GLOW = [0, 0.3, 0.62, 1] as const;
const EMBERS = [0.2, 0.45, 0.75, 1] as const;
const BLUR = [0, 0.2, 0.45, 0.7] as const;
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
    glow: along(GLOW, level),
    embers: along(EMBERS, level),
    blur: along(BLUR, level),
    shake: along(SHAKE, level),
  };
}

/**
 * Smallest distance of the muzzle at the very start of a race, before the bison settles in the
 * chase. A wide scene starts it farther (see the renderer): it waits at the far left.
 */
export const START_NOSE_GAP = 0.55;
const SETTLE_MS = 1_400;

/** 0 at the start of a race, 1 once the bison has settled in the chase. */
export function settleAt(elapsedMs: number): number {
  const u = clamp01(elapsedMs / SETTLE_MS);
  return u * u * (3 - 2 * u);
}

/**
 * Distance between the muzzle of the bison and the back of the runner, in scene heights. It breathes and
 * the bison lunges every few seconds: a fixed rhythm, the same in every round. It never reaches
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
export function shakeAt(elapsedMs: number, tierProgress: number, bisonStride: number): readonly [number, number] {
  const strength = menaceAt(tierProgress).shake;
  if (strength <= 0) return [0, 0];
  const t = elapsedMs / 1_000;
  const beat = Math.max(0, Math.sin(bisonStride * Math.PI * 2)) ** 3;
  const amplitude = 0.0035 * strength;
  return [amplitude * (Math.sin(t * 37) * 0.6 + Math.sin(t * 23.3) * 0.4), amplitude * (Math.cos(t * 31) * 0.5 + beat)];
}
