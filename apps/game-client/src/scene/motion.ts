import { BISON_STRIDE, RUNNER_STRIDE } from './art.js';
import type { ImpactEntry } from './art.js';
import { tierProgress } from './model.js';

/**
 * Motion of the chase: speed of the scenery, cadence of the runner and of the bison, and how
 * threatening the bison is. Pure functions of the elapsed time of the round (and of its public
 * growth rate): two rounds move identically until the server stops one of them (SPEC §10).
 *
 * There is ONE pursuer in the whole game, a bison at a full gallop. At 2x, 10x and 100x it does
 * not turn into another animal: it gets closer, faster, dustier, and the embers fly thicker.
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
 * Ground the bison has gained on the runner since the start, in scene heights: how much the
 * gap between them has closed. It grows at each tier, and comes and goes with its lunges.
 */
export function bisonAdvanceAt(elapsedMs: number, tierProgress: number, startGap = START_NOSE_GAP): number {
  return startGap - noseGapAt(elapsedMs, tierProgress, startGap);
}

/**
 * Strides galloped by the bison since the start. Its footage is a real gallop, one stride per
 * loop, and one stride covers `BISON_STRIDE` of ground: the strides played are exactly the
 * ground it has covered — the ground that ran under the chase, plus what it gained on the
 * runner — over that length. A planted hoof therefore goes back with the ground at every
 * speed of the round, and when the bison closes in (at 2x, 10x, 100x, or in a lunge) its legs
 * quicken by exactly what the extra ground asks. Continuous: the legs never jump.
 */
export function bisonStrideAt(elapsedMs: number, tierProgress: number, startGap = START_NOSE_GAP): number {
  const t = Math.max(0, elapsedMs);
  return (distanceAt(t) + bisonAdvanceAt(t, tierProgress, startGap)) / BISON_STRIDE;
}

/**
 * Strides per second of the bison: the speed of the ground plus the speed at which it closes
 * in, over the length of its stride. It rises with the speed of the round, and surges while
 * each tier brings it closer.
 */
export function bisonCadenceAt(elapsedMs: number, growthRatePerMs: number, startGap = START_NOSE_GAP): number {
  const at = (t: number): number => bisonAdvanceAt(t, tierProgress(t, growthRatePerMs), startGap);
  const half = 8;
  const from = Math.max(0, elapsedMs - half);
  const closing = ((at(from + 2 * half) - at(from)) / (2 * half)) * 1_000;
  return (speedAt(elapsedMs) + closing) / BISON_STRIDE;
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

// ---------------------------------------------------------------------------
// Filmed transitions: when a loop hands over to a clip, and how fast the clip is played
// ---------------------------------------------------------------------------

/**
 * Distance covered while slowing smoothly to rest, as a share of (speed at first × time taken):
 * the integral of `1 - smoothstep` up to `u` (0 to 1). One half once at rest.
 */
export function slowing(u: number): number {
  const c = clamp01(u);
  return c - c * c * c + (c * c * c * c) / 2;
}

/** Speed left at `u` of the way to rest, as a share of the speed at first. */
export function slowed(u: number): number {
  const c = clamp01(u);
  return 1 - c * c * (3 - 2 * c);
}

// ---------------------------------------------------------------------------
// The end of a round in one take: when and how the loops hand over to it
// ---------------------------------------------------------------------------

/** On average the bison closes in on the runner at this speed before the take (scene heights per second), or faster from far. */
export const CATCH_SPEED = 1.1;
/** It never takes less than this to close in, however close it already is; from far (a round stopped at once) it charges, never longer than the other. */
export const MIN_APPROACH_MS = 90;
export const MAX_APPROACH_MS = 400;
/** Cost of waiting for a better match, per second (silhouette errors are about 0.1): the round shows its end in 3 s. */
const WAIT_COST = 0.3;

/** What the take of the end needs to know of the chase as it is when the round stops. */
export interface ImpactChase {
  /** Milliseconds before the bison gallops in its loop (it is still springing from its standstill), or 0. */
  readonly leadMs: number;
  /** Loops of the runner played when the round stops, and loops per second since. */
  readonly runnerPhase: number;
  readonly runnerCadence: number;
  /** Strides of the gallop played once `leadMs` has passed. */
  readonly bisonPhase: number;
  /** Speed of the ground, and length of one stride of the gallop, in scene heights (per second). */
  readonly speed: number;
  readonly stride: number;
  /**
   * Ground the bison must gain on the runner (scene heights) for the take to lie on both loops:
   * `base + (runner shift - bison shift) * perPixel`, the shifts being those of `ImpactEntry`.
   */
  readonly base: number;
  readonly perPixel: number;
}

export interface ImpactPlan {
  /** Which of the first frames of the take follows the loops (index in `entries`). */
  readonly entry: number;
  /** Milliseconds the bison closes in (after `leadMs`), and the ground it gains meanwhile (scene heights). */
  readonly approachMs: number;
  readonly gain: number;
  /** The frames of the loops on screen when the take follows them, and where the take lies (loop pixels). */
  readonly runnerFrame: number;
  readonly bisonFrame: number;
  readonly runnerShift: number;
  readonly bisonShift: number;
}

const fractional = (value: number): number => value - Math.floor(value);

/**
 * When the take follows the loops, and on which of its first frames. The bison closes in (in
 * `approachMs`, at `CATCH_SPEED` on average or slower) until the figure of the take lies on
 * its loop; it arrives on the frame of its gallop that looks most like the take, and the moment
 * is chosen so that the runner's loop is also on a frame that looks like it: the least
 * mismatch of both silhouettes, a little wait costing a little. Deterministic: a function of
 * the chase at the stop. `null` without an entry.
 */
export function planImpact(entries: readonly ImpactEntry[], chase: ImpactChase): ImpactPlan | null {
  let best: ImpactPlan | null = null;
  let lowest = Number.POSITIVE_INFINITY;
  for (const [index, entry] of entries.entries()) {
    const runners = entry.runner.length;
    const bisons = entry.bison.length;
    if (runners === 0 || bisons === 0 || !(chase.speed > 0) || !(chase.stride > 0)) continue;
    const shifts = entry.runner.map(([, shift]) => shift).sort((a, b) => a - b);
    for (let bisonFrame = 0; bisonFrame < bisons; bisonFrame += 1) {
      const [bisonError = 1, bisonShift = 0] = entry.bison[bisonFrame] ?? [];
      let runnerShift = shifts[Math.floor(runners / 2)] ?? 0;
      let approachMs = 0;
      let gain = 0;
      let runnerFrame = 0;
      // The place of the take depends on the runner's frame, which depends on the moment: a few
      // passes. The take is laid with the shift the bison's gain was worked out with (if the
      // runner's frame still differs, it is the neighbouring frame's: the bison lands exactly).
      for (let pass = 0; pass < 3; pass += 1) {
        gain = chase.base + (runnerShift - bisonShift) * chase.perPixel;
        const shortest = Math.max(MIN_APPROACH_MS, Math.min(MAX_APPROACH_MS, (Math.abs(gain) / CATCH_SPEED) * 1_000));
        // The middle of `bisonFrame` in its stride, the first time after `shortest`.
        const centre = (bisonFrame + 0.5) / bisons;
        const turns = Math.ceil(((shortest / 1_000) * chase.speed + gain) / chase.stride + chase.bisonPhase - centre);
        approachMs = (((turns + centre - chase.bisonPhase) * chase.stride - gain) / chase.speed) * 1_000;
        runnerFrame = Math.min(runners - 1, Math.floor(fractional(chase.runnerPhase + (chase.runnerCadence * (chase.leadMs + approachMs)) / 1_000) * runners));
        const next = entry.runner[runnerFrame]?.[1] ?? runnerShift;
        if (next === runnerShift || pass === 2) break;
        runnerShift = next;
      }
      const cost = bisonError + (entry.runner[runnerFrame]?.[0] ?? 1) + (WAIT_COST * approachMs) / 1_000;
      if (cost < lowest) {
        lowest = cost;
        best = { entry: index, approachMs, gain, runnerFrame, bisonFrame, runnerShift, bisonShift };
      }
    }
  }
  return best;
}

/** Share of the ground gained `u` of the way through the approach: from a standstill, arriving at its mean speed. */
export function approached(u: number): number {
  const c = clamp01(u);
  return c * c * (2 - c);
}

/**
 * Seconds of footage shown `ms` after a clip took over, when it is first played `rate` times
 * faster than it was shot (the loops are: the footage is slow) and eases to `endRate` times
 * (its own speed by default).
 */
export function filmAt(ms: number, rate: number, easeS: number, endRate = 1): number {
  const t = Math.max(0, ms) / 1_000;
  return endRate * t + (rate - endRate) * easeS * (1 - Math.exp(-t / easeS));
}

/** The inverse: milliseconds after which `film` seconds of footage have been shown. */
export function msToFilm(film: number, rate: number, easeS: number, endRate = 1): number {
  if (film <= 0) return 0;
  let low = 0;
  let high = (film / Math.min(1, endRate, rate)) * 1_000;
  for (let i = 0; i < 30; i += 1) {
    const middle = (low + high) / 2;
    if (filmAt(middle, rate, easeS, endRate) < film) low = middle;
    else high = middle;
  }
  return high;
}

/** The frame of a clip on screen once `film` seconds of it have been shown (`at`: when each was shot). */
export function frameAtFilm(at: readonly number[], film: number): number {
  let frame = 0;
  while (frame + 1 < at.length && (at[frame + 1] ?? Infinity) <= film) frame += 1;
  return frame;
}

/** How many times faster than it was shot a film plays `ms` after it took over (see `filmAt`). */
export function filmRateAt(ms: number, rate: number, easeS: number, endRate = 1): number {
  return endRate + (rate - endRate) * Math.exp(-Math.max(0, ms) / 1_000 / easeS);
}

/** A value given frame by frame (`values`, shot at `at`), at `film` seconds: interpolated, held at both ends. */
export function alongFilm(at: readonly number[], values: readonly number[], film: number): number {
  const frame = frameAtFilm(at, film);
  const from = at[frame] ?? 0;
  const to = at[frame + 1];
  const a = values[frame] ?? 0;
  if (to === undefined || !(to > from)) return a;
  return a + ((values[frame + 1] ?? a) - a) * clamp01((film - from) / (to - from));
}

/** Its slope at `film` (per second of footage): that of the stretch between the two frames around it. */
export function slopeAlongFilm(at: readonly number[], values: readonly number[], film: number): number {
  const frame = Math.min(frameAtFilm(at, film), at.length - 2);
  const from = at[frame] ?? 0;
  const to = at[frame + 1] ?? from;
  return to > from ? ((values[frame + 1] ?? 0) - (values[frame] ?? 0)) / (to - from) : 0;
}
