import { BISON_STRIDE, RUNNER_STRIDE } from './art.js';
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

export interface Handover {
  /** Milliseconds the loop keeps playing before the clip takes over. */
  readonly waitMs: number;
  /** The frame of the clip that takes over, and where it lies on the loop (loop pixels). */
  readonly clipFrame: number;
  readonly shift: number;
}

/**
 * The next moment a loop may hand over to a clip: the pipeline says, for each frame of the
 * loop, which frame of the clip looks like it (`entry`, -1 for none). The loop is at `phase`
 * (loops played, real) and goes on at `cadence` loops per second until then. `null` when no
 * frame of the loop hands over.
 */
export function handoverOf(entry: readonly (readonly [number, number])[] | undefined, phase: number, cadence: number): Handover | null {
  if (entry === undefined || entry.length === 0 || !(cadence > 0)) return null;
  const frames = entry.length;
  const within = (phase - Math.floor(phase)) * frames;
  const now = Math.min(frames - 1, Math.floor(within));
  for (let ahead = 0; ahead < frames; ahead += 1) {
    const [clipFrame, shift] = entry[(now + ahead) % frames] ?? [-1, 0];
    if (clipFrame < 0) continue;
    return { waitMs: ahead === 0 ? 0 : ((now + ahead - within) / frames / cadence) * 1_000, clipFrame, shift };
  }
  return null;
}

/**
 * Seconds of footage shown `ms` after a clip took over, when it is first played `rate` times
 * faster than it was shot (the loops are: the footage is slow) and eases to its own speed.
 */
export function filmAt(ms: number, rate: number, easeS: number): number {
  const t = Math.max(0, ms) / 1_000;
  return t + (rate - 1) * easeS * (1 - Math.exp(-t / easeS));
}

/** The inverse: milliseconds after which `film` seconds of footage have been shown. */
export function msToFilm(film: number, rate: number, easeS: number): number {
  if (film <= 0) return 0;
  let low = 0;
  let high = film * 1_000;
  for (let i = 0; i < 30; i += 1) {
    const middle = (low + high) / 2;
    if (filmAt(middle, rate, easeS) < film) low = middle;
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
