import { Backdrop, TRACK } from './backdrop.js';
import { BULL_FRONT, BULL_REAR, BULL_STANCE, FOOTFALL, PAW_ACTIVE, PAW_LOOP_MS, blendBull, brakePose, bullAir, drawBull, gallopPose, pawPose, standPose as bullStandPose } from './bull.js';
import type { BullPose } from './bull.js';
import { FIGURE_UNITS, clamp01, css, frac, groundShadow, hash, lerp, mix, rgb, smooth } from './kit.js';
import type { Ctx, Point, Quality, Rgb } from './kit.js';
import type { ScenePhase } from './model.js';
import {
  START_NOSE_GAP,
  START_SPEED,
  TOP_SPEED,
  bullCadenceAt,
  bullStrideAt,
  distanceAt,
  menaceAt,
  noseGapAt,
  runnerCadenceAt,
  runnerStrideAt,
  settleAt,
  shakeAt,
  speedAt,
} from './motion.js';
import { IMPACT_MS, blendPose, drawFallenCap, drawRunner, haltPose, runPose, tumbleAt, warmupPose } from './runner.js';
import type { RunnerPose } from './runner.js';

/**
 * The chase, drawn entirely in code on a 2D canvas: a runner and ONE pursuer, a black bull, in
 * a jungle in full daylight (direction A, design decision of 2026-12-02). No image, no font,
 * no third-party asset; every shape is original to this game.
 *
 * `drawFrame` is a pure function of its input: during the race the input is the elapsed time
 * of the round, so two rounds give the same pictures until one of them is stopped by the
 * server (SPEC §10: nothing in the animation can betray the crash point). The tiers at 2x, 10x
 * and 100x do not change the animal: the bull gets closer, faster and dustier, its breath
 * shows more, the daylight sinks, and beyond 10x the camera trembles a little.
 */

export type { Ctx, Quality } from './kit.js';

export interface FrameInput {
  readonly phase: ScenePhase;
  /** Milliseconds of race shown (0 before the start). */
  readonly elapsedMs: number;
  /** Position in the tiers of menace (0 to 3, real). */
  readonly tierProgress: number;
  /** Growth rate published with the round: it dates the tiers for the cadence of the gallop. */
  readonly growthRatePerMs: number;
  /** Local animation clock, for idle motion only (warm-up, breathing). */
  readonly idleMs: number;
  /** Milliseconds since the round stopped on this screen, or `null` while it has not. */
  readonly stoppedForMs: number | null;
  readonly quality: Quality;
}

/** Height of the runner and of the withers of the bull, as shares of the scene height. */
const RUNNER_SIZE = 0.36;
const BULL_SIZE = 0.27;
/** The bull waits, and starts, a little farther up the trail and smaller: it is far behind. */
const FAR_SCALE = 0.8;
const FAR_RISE = 0.028;
/** The gap is measured from the heel of the runner, this far behind his hip (scene heights). */
const HEEL_ROOM = 0.05;

const DUST_DAY: Rgb = rgb('#f6ead0');
const DUST_DUSK: Rgb = rgb('#f0c08a');
const BREATH_DAY: Rgb = rgb('#ffffff');
const BREATH_DUSK: Rgb = rgb('#ffe9c8');
const BREATH_SHADE: Rgb = rgb('#5c7480');

/** Dust raised where each hoof lands, left behind by the bull as the trail runs under it. */
function drawHoofDust(scenery: Backdrop, ctx: Ctx, bullX: number, groundY: number, unit: number, h: number, stride: number, cadence: number, speed: number, amount: number, color: Rgb, full: boolean): void {
  const strides = full ? 3 : 1;
  const life = full ? 1.9 : 0.9;
  for (let leg = 0; leg < 4; leg += 1) {
    const sinceLanding = frac(stride - (FOOTFALL[leg] ?? 0));
    const landed = Math.floor(stride - (FOOTFALL[leg] ?? 0));
    for (let back = 0; back < strides; back += 1) {
      const age = sinceLanding + back;
      if (age > life) break;
      const a = age / life;
      const seed = landed - back;
      const seconds = age / Math.max(0.5, cadence);
      const localX = leg < 2 ? -24 : 62;
      const x = bullX + localX * unit - seconds * speed * h * 0.55 + (hash(seed, 700 + leg) - 0.5) * h * 0.02;
      const y = groundY - h * (0.015 + 0.11 * a * (0.5 + hash(seed, 710 + leg)));
      const radius = h * (0.02 + 0.07 * a) * (0.6 + 0.8 * amount);
      scenery.puff(ctx, x, y, radius * 1.5, color, Math.min(1, 0.35 + amount) * (1 - a) ** 1.2);
    }
  }
}

const CLOD = '#4c3922';
const CLOD_LIGHT = '#7a5f3c';

/**
 * Clods of earth thrown up and back by a hoof: `age` 0 as they leave the ground, 1 as they
 * fall back on it. `amount` below zero: the few crumbs of a hoof scraping the ground.
 */
function drawClods(ctx: Ctx, x: number, groundY: number, h: number, age: number, seed: number, amount: number): void {
  const count = amount < 0 ? 2 : 2 + Math.round(2 * amount);
  for (let i = 0; i < count; i += 1) {
    const reach = 0.03 + 0.07 * hash(seed, 900 + i);
    const height = 0.03 + 0.07 * hash(seed, 910 + i);
    const px = x - h * reach * age;
    const py = groundY - h * (0.004 + height * 4 * age * (1 - age));
    const size = h * (0.0045 + 0.005 * hash(seed, 920 + i));
    const spin = (hash(seed, 930 + i) - 0.5) * 9 * age;
    ctx.fillStyle = i % 2 === 0 ? CLOD : CLOD_LIGHT;
    ctx.beginPath();
    ctx.ellipse(px, py, size, size * 0.7, spin, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The breath of the bull: bursts from the nostril, in time with the gallop or with its blowing. */
function drawBreath(scenery: Backdrop, ctx: Ctx, nostril: Point, h: number, beat: number, strength: number, drift: number, color: Rgb, full: boolean): void {
  for (let k = 0; k < 3; k += 1) {
    const age = frac(beat - 0.5 - k * 0.09) / 0.72;
    if (age >= 1) continue;
    const x = nostril[0] + h * (0.018 + 0.034 * age) - h * drift * age * age;
    const y = nostril[1] + h * (0.006 - 0.03 * age * age + 0.012 * age);
    const radius = h * (0.012 + 0.045 * age) * (0.6 + 0.8 * strength);
    const alpha = (0.5 + 0.5 * strength) * (1 - age) ** 1.2;
    // A cool shade under the white keeps the breath visible against the pale forest.
    if (full) scenery.puff(ctx, x, y + radius * 0.25, radius * 1.1, BREATH_SHADE, alpha * 0.5);
    scenery.puff(ctx, x, y, radius, color, alpha);
  }
}

/** The cloud of the tumble: it hides the roll, then thins out. */
function drawTumbleDust(scenery: Backdrop, ctx: Ctx, x: number, groundY: number, h: number, sinceImpactMs: number, travel: number, color: Rgb, full: boolean): void {
  const t = clamp01(sinceImpactMs / 1_500);
  if (t >= 1) return;
  const count = full ? 11 : 6;
  for (let i = 0; i < count; i += 1) {
    const along = i / (count - 1);
    const born = along * 0.32;
    if (t < born) continue;
    const a = clamp01((t - born) / (1 - born));
    const px = x + travel * along * 1.05 + (hash(i, 801) - 0.5) * h * 0.05;
    const py = groundY - h * (0.03 + 0.11 * a * (0.4 + hash(i, 802)));
    scenery.puff(ctx, px, py, h * (0.05 + 0.12 * a) * (0.7 + 0.5 * hash(i, 803)), color, (1 - a) ** 1.3);
  }
}

export function drawFrame(ctx: Ctx, w: number, h: number, input: FrameInput, backdrop?: Backdrop): void {
  const full = input.quality === 'full';
  const scenery = backdrop !== undefined && backdrop.fits(w, h, input.quality) ? backdrop : new Backdrop(w, h, input.quality);
  const racing = input.phase === 'RUNNING' || input.phase === 'CRASHED' || input.phase === 'VOIDED';
  const stopped = input.stoppedForMs;
  const elapsed = racing ? input.elapsedMs : 0;
  const level = racing ? input.tierProgress : 0;
  const menace = menaceAt(level);
  const speedNow = speedAt(elapsed);
  const effort = clamp01((speedNow - START_SPEED) / (TOP_SPEED - START_SPEED));
  // After the stop the scenery coasts a little, then rests.
  const coast = stopped === null || !racing ? 0 : speedNow * 0.2 * (1 - Math.exp(-stopped / 240));
  const scroll = (racing ? distanceAt(elapsed) + coast : 0) * h;
  const bullCadence = bullCadenceAt(elapsed, input.growthRatePerMs);
  // The legs keep going for the instant between the stop and the contact.
  const carry = Math.min(stopped ?? 0, IMPACT_MS) / 1_000;
  const bullStride = bullStrideAt(elapsed, input.growthRatePerMs) + (racing ? bullCadence * carry : 0);
  const runnerStride = runnerStrideAt(elapsed) + (racing ? runnerCadenceAt(elapsed) * carry : 0);

  const groundY = h * TRACK;
  const runnerSize = h * RUNNER_SIZE;
  // The runner stands right of the middle, with room ahead of him for the tumble on a narrow phone.
  const heroX = Math.min(w * 0.68, w - h * 0.47);
  // Before the start the bull waits near the left edge, however wide the scene is.
  const unit = (h * BULL_SIZE) / FIGURE_UNITS;
  const startGap = Math.max(START_NOSE_GAP, (heroX - w * 0.13) / h - HEEL_ROOM - (BULL_FRONT * unit * FAR_SCALE) / h);
  const dustColor = mix(DUST_DAY, DUST_DUSK, menace.dusk);
  const breathColor = mix(BREATH_DAY, BREATH_DUSK, menace.dusk);

  ctx.save();
  let margin = 0;
  let shift: readonly [number, number] = [0, 0];
  if (full && input.phase === 'RUNNING' && menace.shake > 0) {
    const [sx, sy] = shakeAt(elapsed, level, bullStride);
    shift = [sx * h, sy * h];
  } else if (full && input.phase === 'CRASHED' && stopped !== null && stopped >= IMPACT_MS && stopped < IMPACT_MS + 380) {
    // One thud when the bull reaches him.
    const k = 1 - (stopped - IMPACT_MS) / 380;
    shift = [Math.sin(stopped * 0.09) * k * h * 0.008, Math.cos(stopped * 0.13) * k * h * 0.008];
  }
  if (shift[0] !== 0 || shift[1] !== 0) {
    // Whole screen pixels: the planes of the scenery are still copied without resampling.
    const pixel = scenery.pixel;
    shift = [Math.round(shift[0] / pixel) * pixel, Math.round(shift[1] / pixel) * pixel];
    margin = Math.ceil(h * 0.012);
    ctx.translate(shift[0], shift[1]);
  }

  // --- Scenery behind the chase.
  scenery.draw(ctx, 'sky', 0, margin);
  scenery.draw(ctx, 'far', scroll, margin);
  scenery.draw(ctx, 'haze', scroll, margin);
  if (full) {
    ctx.globalAlpha = 1 - 0.75 * menace.dusk;
    scenery.draw(ctx, 'rays', 0, margin, shift);
    ctx.globalAlpha = 1;
  }
  scenery.draw(ctx, 'mid', scroll, margin);
  scenery.draw(ctx, 'near', scroll, margin);
  scenery.draw(ctx, 'ground', scroll, margin);
  if (margin > 0) {
    ctx.fillStyle = '#644a2b';
    ctx.fillRect(-margin, h - 1, w + margin * 2, margin + 1);
  }
  if (menace.dusk > 0.002) {
    // The daylight sinks: the veil of the late afternoon, more opaque at each tier.
    ctx.globalAlpha = menace.dusk;
    scenery.draw(ctx, 'dusk', 0, margin, shift);
    ctx.globalAlpha = 1;
  }

  // --- The bull: where it is and what it does.
  let settle = racing ? settleAt(elapsed) : 0;
  let noseGap = racing ? noseGapAt(elapsed, level, startGap) : startGap;
  let bullPose: BullPose;
  let breathBeat = bullStride;
  let breathDrift = 0.05 + 0.03 * effort;
  let hoofDust = 0;
  let sinceImpact = -1;
  // Ground a hoof covers while it is down, in body units: what the trail runs in that time.
  const sweep = (speedNow * h * BULL_STANCE) / Math.max(0.5, bullCadence) / (unit * lerp(FAR_SCALE, 1, settle));
  if (input.phase === 'RUNNING') {
    bullPose = gallopPose(bullStride, 0.35 + 0.65 * (level / 3), sweep);
    hoofDust = menace.dust * settle;
  } else if (input.phase === 'CRASHED' && stopped !== null) {
    // The bull closes the gap, shoves the runner, brakes short of him, then stands and blows.
    const lunge = smooth(stopped / IMPACT_MS);
    noseGap = lerp(noseGap, 0.025, lunge) - 0.02 * smooth((stopped - IMPACT_MS) / 520);
    settle = Math.max(settle, lunge);
    sinceImpact = stopped - IMPACT_MS;
    const braking = smooth(sinceImpact / 140);
    const standing = smooth((sinceImpact - 520) / 420);
    bullPose = blendBull(blendBull(gallopPose(bullStride, 1, sweep), brakePose(), braking), bullStandPose(stopped), standing);
    hoofDust = menace.dust * (1 - braking);
    if (standing > 0) {
      breathBeat = stopped / 1_250;
      breathDrift = -0.02;
    }
  } else if (input.phase === 'VOIDED' && stopped !== null) {
    // A voided round: nobody is caught. The bull pulls up where it is and stands.
    const braking = smooth(stopped / 200);
    const standing = smooth((stopped - 420) / 420);
    bullPose = blendBull(blendBull(gallopPose(bullStride, 0.5, sweep), brakePose(), braking), bullStandPose(stopped), standing);
    breathBeat = standing > 0 ? stopped / 1_600 : bullStride;
    breathDrift = standing > 0 ? -0.02 : breathDrift;
  } else {
    // Waiting for the bets: far behind, scraping the ground.
    bullPose = pawPose(input.idleMs);
    breathBeat = input.idleMs / 2_600 + 0.2;
    breathDrift = -0.015;
  }
  const bullScale = lerp(FAR_SCALE, 1, settle);
  const bullGround = groundY - h * FAR_RISE * (1 - settle);
  const bullUnit = unit * bullScale;
  const bullX = heroX - h * (HEEL_ROOM + noseGap) - BULL_FRONT * bullUnit;

  // --- The runner.
  let runnerPose: RunnerPose;
  let runnerX = heroX;
  let roll = 0;
  let hop = 0;
  let capOn = true;
  let tumbled = 0;
  if (input.phase === 'RUNNING') {
    runnerPose = runPose(runnerStride, effort);
  } else if (input.phase === 'CRASHED' && stopped !== null) {
    const tumble = tumbleAt(stopped, runnerStride, effort);
    runnerPose = tumble.pose;
    roll = tumble.done >= 1 ? 0 : tumble.roll;
    hop = tumble.hop;
    tumbled = tumble.travel * (runnerSize / FIGURE_UNITS);
    runnerX = heroX + tumbled;
    capOn = stopped < IMPACT_MS;
  } else if (input.phase === 'VOIDED' && stopped !== null) {
    runnerPose = blendPose(runPose(runnerStride, effort), haltPose(stopped), smooth(stopped / 450));
  } else {
    runnerPose = warmupPose(input.idleMs);
  }

  // --- Shadows on the trail, then the two figures.
  const bullAirborne = clamp01(bullAir(bullPose) / 5);
  groundShadow(ctx, bullX + 8 * bullUnit, bullGround + h * 0.006, (BULL_FRONT + BULL_REAR) * 0.46 * bullUnit * (1 - 0.12 * bullAirborne), h * 0.017 * bullScale, 0.36 - 0.08 * bullAirborne);
  const runnerAir = clamp01(runnerPose.lift / 3.8);
  groundShadow(ctx, runnerX + runnerSize * 0.02, groundY + h * 0.005, runnerSize * (runnerPose.hip === null ? 0.21 : 0.3) * (1 - 0.2 * runnerAir), h * 0.012, 0.32 - 0.1 * runnerAir);

  if (hoofDust > 0.01 && full) {
    // Clods of earth torn off by each hoof as it pushes off.
    for (let leg = 0; leg < 4; leg += 1) {
      const sincePush = frac(bullStride - (FOOTFALL[leg] ?? 0) - BULL_STANCE) / 0.42;
      if (sincePush >= 1) continue;
      const pushedAt = bullX + ((leg < 2 ? -66 : 40) - sweep * 0.2) * bullUnit;
      drawClods(ctx, pushedAt - sincePush * 0.42 * (speedNow / Math.max(0.5, bullCadence)) * h * 0.5, bullGround, h * bullScale, sincePush, Math.floor(bullStride - (FOOTFALL[leg] ?? 0)) * 4 + leg, hoofDust);
    }
  }
  if (hoofDust > 0.01) drawHoofDust(scenery, ctx, bullX, bullGround, bullUnit, h, bullStride, bullCadence, speedNow, hoofDust, dustColor, full);
  const bull = drawBull(ctx, bullX, bullGround, h * BULL_SIZE * bullScale, bullPose, { detail: full, dusk: menace.dusk, menace: level / 3 }, racing ? elapsed + (stopped ?? 0) : input.idleMs);
  const breathStrength = racing ? menace.breath : 0.35;
  drawBreath(scenery, ctx, bull.nostril, h * bullScale, breathBeat, breathStrength, breathDrift, breathColor, full);
  if (!racing) {
    // The scraping hoof throws a little earth behind it while it drags back.
    const scrape = (((input.idleMs % PAW_LOOP_MS) / PAW_LOOP_MS / PAW_ACTIVE) * 2) % 1;
    const hoof = bull.hoof[3];
    if (input.idleMs % PAW_LOOP_MS < PAW_LOOP_MS * PAW_ACTIVE && scrape > 0.45 && hoof !== undefined) {
      const drag = (scrape - 0.45) / 0.55;
      scenery.puff(ctx, hoof[0] - h * 0.02 * (1 + drag), bullGround - h * (0.01 + 0.02 * drag), h * (0.018 + 0.03 * drag), dustColor, 0.75 * (1 - drag));
      if (full) drawClods(ctx, hoof[0], bullGround, h * bullScale, drag, Math.floor(input.idleMs / (PAW_LOOP_MS * PAW_ACTIVE * 0.5)), -1);
    }
  }

  if (!capOn) drawFallenCap(ctx, heroX + runnerSize * 0.2, groundY, runnerSize, sinceImpact / 420, full);
  if (input.phase === 'RUNNING') {
    // A little dust under each landing foot.
    for (const offset of [0, 0.5]) {
      const age = frac(runnerStride + offset) / 0.5;
      if (age < 1) scenery.puff(ctx, heroX + runnerSize * (0.14 - 0.3 * age) - age * speedNow * h * 0.08, groundY - h * 0.01 * (1 + age), h * (0.012 + 0.03 * age), dustColor, 0.55 * (1 - age));
    }
  }
  drawRunner(ctx, runnerX, groundY, runnerSize, runnerPose, { detail: full, cap: capOn }, roll, hop);
  if (sinceImpact >= 0) drawTumbleDust(scenery, ctx, heroX - h * 0.04, groundY, h, sinceImpact, tumbled + h * 0.04, dustColor, full);

  // --- In front of the chase.
  scenery.draw(ctx, 'front', scroll, margin);
  scenery.draw(ctx, 'frame', 0, margin, shift);
  if (input.phase === 'VOIDED') {
    ctx.fillStyle = css([20, 28, 34], 0.55);
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}
