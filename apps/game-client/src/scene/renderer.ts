import { BISON_STRIDE, HORIZON, RUNNER_SIZE, TRACK, emptyArt, figureScale, landingsOf } from './art.js';
import type { Contact, LoopSpec, Picture, SceneArt, StillSpec } from './art.js';
import { TAU, clamp01, css, frac, hash, lerp, smooth } from './kit.js';
import type { Ctx, Quality } from './kit.js';
import { tierSeconds } from './model.js';
import type { ScenePhase } from './model.js';
import {
  START_NOSE_GAP,
  START_SPEED,
  TOP_SPEED,
  bisonCadenceAt,
  bisonStrideAt,
  distanceAt,
  menaceAt,
  noseGapAt,
  runnerCadenceAt,
  runnerStrideAt,
  settleAt,
  shakeAt,
  speedAt,
} from './motion.js';
import { OVERSCAN, PUFF_COLOURS } from './planes.js';
import type { FigureName, Planes, PuffKind, Strip } from './planes.js';

/**
 * The chase at night on the plain: a runner and ONE pursuer, a bison, seen in profile on the
 * ground (design decision of 2026-12-03). The figures and the backdrop are pictures made from
 * the owner's footage (`art.ts`); everything that ties them to the ground and to the speed is
 * drawn in code over them: contact shadows, dust, embers, the amber trail along the ground,
 * streaks of speed, the vignette.
 *
 * The backdrop is ONE picture of the owner, made into a place with depth (`planes.ts`): the
 * open sky and its stars, the band of the horizon, two banks of clouds that drift apart, far
 * silhouettes, low mist, the ground in bands that run faster towards the camera, grass and
 * stones that pass close to it. The glow of the horizon lights the figures (amber rim, shadow
 * cast towards the camera) and answers the tiers: it rises and warms, the clouds quicken, the
 * mist thickens, and beyond 100x heat lightning flickers far away, discreetly.
 *
 * `drawFrame` is a pure function of its input: during the race the input is the elapsed time
 * of the round, so two rounds give the same pictures until one of them is stopped by the
 * server (SPEC §10: nothing in the animation can betray the crash point). The tiers at 2x, 10x
 * and 100x do not change the animal: the bison gets closer, faster and dustier, its breath
 * shows more, the amber light sharpens, and beyond 10x the camera trembles a little.
 *
 * Nothing here needs a picture to be loaded: a missing one is replaced by a plain dark shape.
 */

export type { Ctx, Quality } from './kit.js';

export interface FrameInput {
  readonly phase: ScenePhase;
  /** Milliseconds of race shown (0 before the start). */
  readonly elapsedMs: number;
  /** Position in the tiers of menace (0 to 3, real). */
  readonly tierProgress: number;
  /** Growth rate published with the round: it dates the tiers for the cadence of the bison. */
  readonly growthRatePerMs: number;
  /**
   * Local animation clock: idle motion (breathing, drifting embers) and the wind, which does
   * not know about rounds (drift of the clouds and of the mist, twinkling of the stars).
   */
  readonly idleMs: number;
  /** Milliseconds since the round stopped on this screen, or `null` while it has not. */
  readonly stoppedForMs: number | null;
  readonly quality: Quality;
}

/** Time the bison takes to reach the runner once the round has stopped. */
export const IMPACT_MS = 320;
/** The bison waits, and starts, farther back: smaller, and higher on the ground as the perspective asks. */
const FAR_SCALE = 0.8;
/** The gap is measured from the back of the runner, this far behind his helmet (scene heights). */
const BACK_ROOM = 0.16;
/** Where the runner ends up sitting, ahead of where he ran (scene heights). */
const FALL_AHEAD = 0.08;
/** Seconds the dust and the clods of one hoof strike stay in the air. */
const STRIKE_S = 0.5;
/** Time the dust of its start hangs around the bison. */
const START_BURST_MS = 1_000;

/** Nostril of the bison in its pictures, as shares of the frame (placed by hand; the gallop has its own, frame by frame). */
const NOSTRIL_RUN = [0.91, 0.8] as const;
const NOSTRIL_HALT = [0.9, 0.8] as const;
/** The shadow a figure casts towards the camera: its height, as a share of the figure's. */
const CAST_LENGTH = 0.3;
/** Wind: scene heights per second the banks of clouds and the mist drift, and what each tier passed adds. */
const WIND_FAR = 0.0035;
const WIND_NEAR = 0.009;
const WIND_MIST = 0.014;
const TIER_WIND_FAR = 0.003;
const TIER_WIND_NEAR = 0.008;
/** Heat lightning beyond 100x: one may flicker in each period of this many seconds. */
const LIGHTNING_PERIOD_S = 1.9;

const AMBER = [255, 176, 64] as const;
/** Deeper, for the light that is ADDED to the picture: it stays amber where it piles up. */
const GLOW = [255, 150, 40] as const;
const NIGHT = [9, 8, 9] as const;
const EARTH = [26, 19, 14] as const;
const STAR = [226, 230, 255] as const;
const STAR_WARM = [255, 228, 196] as const;
const CLOD = [34, 25, 18] as const;
const CLOD_LIT = [120, 82, 46] as const;

// ---------------------------------------------------------------------------
// Small drawing tools
// ---------------------------------------------------------------------------

/** A soft round mark: the prepared sprite when there is one, a plain disc otherwise. */
function puff(ctx: Ctx, planes: Planes | undefined, kind: PuffKind, x: number, y: number, rx: number, ry: number, alpha: number): void {
  if (alpha <= 0.004) return;
  if (planes !== undefined) {
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(planes.puffs[kind], x - rx, y - ry, rx * 2, ry * 2);
    ctx.globalAlpha = 1;
    return;
  }
  ctx.fillStyle = css(PUFF_COLOURS[kind], Math.min(1, alpha) * 0.6);
  ctx.beginPath();
  ctx.ellipse(x, y, rx * 0.7, ry * 0.7, 0, 0, TAU);
  ctx.fill();
}

/** Copies a strip across the scene, shifted by `offset`, wrapping around. */
function tile(ctx: Ctx, picture: Picture, strip: Strip, offset: number, w: number, margin: number): void {
  const step = strip.width;
  // On whole device pixels: copied without resampling.
  const start = Math.round((-(((offset % step) + step) % step) - margin) * strip.snap) / strip.snap;
  for (let x = start; x < w + margin; x += step) ctx.drawImage(picture, x, strip.y, step, strip.height);
}

interface Placed {
  /** Left edge and top of the frame on screen, and the factor from frame pixels to screen. */
  readonly left: number;
  readonly top: number;
  readonly scale: number;
  readonly width: number;
  readonly height: number;
  readonly contacts: readonly Contact[];
  readonly flipped: boolean;
  /** Where the frame is in its picture: [x, y, width, height]. */
  readonly source: readonly [number, number, number, number];
}

/** One frame of a running loop, its body column on `x` and its ground row on `groundY`. */
function drawLoop(ctx: Ctx, picture: Picture | null, spec: LoopSpec, phase: number, x: number, groundY: number, scale: number, alpha: number): Placed {
  const frame = Math.min(spec.frames - 1, Math.floor(frac(phase) * spec.frames));
  const left = x - spec.anchorX * scale;
  const top = groundY - spec.groundY * scale;
  const source = [(frame % spec.columns) * spec.cellW + spec.pad, Math.floor(frame / spec.columns) * spec.cellH + spec.pad, spec.w, spec.h] as const;
  if (picture !== null && alpha > 0.004) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(picture, source[0], source[1], spec.w, spec.h, left, top, spec.w * scale, spec.h * scale);
    ctx.globalAlpha = 1;
  }
  return { left, top, scale, width: spec.w * scale, height: spec.h * scale, contacts: spec.contacts[frame] ?? [], flipped: false, source };
}

/**
 * A still pose, its centre column on `x`. `breath` swells it a little from the ground up;
 * `flipped` mirrors it (the fallen runner turns to face the bison).
 */
function drawStill(ctx: Ctx, picture: Picture | null, spec: StillSpec, x: number, groundY: number, scale: number, alpha: number, breath = 0, flipped = false): Placed {
  const width = spec.w * scale;
  const height = spec.h * scale;
  const left = flipped ? x - (spec.w - spec.anchorX) * scale : x - spec.anchorX * scale;
  const top = groundY - spec.groundY * scale;
  if (picture !== null && alpha > 0.004) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, groundY);
    ctx.scale(flipped ? -1 : 1, 1 + breath);
    ctx.drawImage(picture, -spec.anchorX * scale, -spec.groundY * scale, width, height);
    ctx.restore();
  }
  return { left, top, scale, width, height, contacts: spec.contacts, flipped, source: [0, 0, spec.w, spec.h] };
}

/** Shadows where the figure touches the ground, and a wide soft one under its body. */
function drawShadows(ctx: Ctx, planes: Planes | undefined, placed: Placed, groundY: number, h: number, bodyCentre: number, bodyHalf: number, alpha: number): void {
  if (alpha <= 0.01) return;
  puff(ctx, planes, 'shadow', bodyCentre, groundY + h * 0.012, bodyHalf, h * 0.028, 0.7 * alpha);
  for (const [centre, half] of placed.contacts) {
    const x = placed.flipped ? placed.left + placed.width - centre * placed.scale : placed.left + centre * placed.scale;
    puff(ctx, planes, 'shadow', x, groundY + h * 0.004, half * placed.scale * 1.5 + h * 0.014, h * 0.016, 0.95 * alpha);
  }
}

/**
 * The light of the horizon on a figure, from what `Planes` prepared: the shadow it casts
 * towards the camera (its dark copy laid on the ground, upside down and short), or its amber
 * rim (added over it).
 */
function drawLight(ctx: Ctx, planes: Planes | undefined, kind: 'cast' | 'rim', name: FigureName, placed: Placed, groundY: number, alpha: number): void {
  const picture = kind === 'cast' ? planes?.shadows[name] : planes?.rims[name];
  if (planes === undefined || picture === undefined || alpha <= 0.01) return;
  const k = kind === 'cast' ? planes.shadowScale : 1;
  const [sx, sy, sw, sh] = placed.source;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.translate(placed.flipped ? placed.left + placed.width : placed.left, groundY);
  ctx.scale(placed.flipped ? -1 : 1, kind === 'cast' ? -CAST_LENGTH : 1);
  if (kind === 'rim') ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(picture, sx * k, sy * k, sw * k, sh * k, 0, placed.top - groundY, placed.width, placed.height);
  ctx.restore();
}

/** A figure whose picture has not arrived (or never will): a dark shape with an amber rim. */
function drawGhost(ctx: Ctx, x: number, groundY: number, halfWidth: number, height: number, alpha: number): void {
  if (alpha <= 0.01) return;
  ctx.fillStyle = css([16, 13, 12], alpha);
  ctx.strokeStyle = css(AMBER, 0.55 * alpha);
  ctx.lineWidth = Math.max(1, height * 0.012);
  ctx.beginPath();
  ctx.ellipse(x, groundY - height / 2, halfWidth, height / 2, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// The frame
// ---------------------------------------------------------------------------

export function drawFrame(ctx: Ctx, w: number, h: number, input: FrameInput, art: SceneArt = emptyArt(input.quality), planes?: Planes): void {
  const full = input.quality === 'full';
  const { spec, pictures } = art;
  const racing = input.phase === 'RUNNING' || input.phase === 'CRASHED' || input.phase === 'VOIDED';
  const running = input.phase === 'RUNNING';
  const stopped = input.stoppedForMs;
  const elapsed = racing ? input.elapsedMs : 0;
  const level = racing ? input.tierProgress : 0;
  const menace = menaceAt(level);
  const speedNow = speedAt(elapsed);
  const effort = clamp01((speedNow - START_SPEED) / (TOP_SPEED - START_SPEED));
  // After the stop the scenery coasts a little, then rests.
  const coast = stopped === null || !racing ? 0 : speedNow * 0.2 * (1 - Math.exp(-stopped / 240));
  const scroll = (racing ? distanceAt(elapsed) + coast : 0) * h;
  /** Speed the ground still has on screen, in scene heights per second. */
  const drift = running ? speedNow : stopped !== null && racing ? speedNow * Math.exp(-stopped / 240) : 0;
  // The legs keep going for the instant between the stop and the contact.
  const carry = Math.min(stopped ?? 0, IMPACT_MS) / 1_000;
  const runnerStride = runnerStrideAt(elapsed) + (racing ? runnerCadenceAt(elapsed) * carry : 0);
  /** Clock of the decoration: the race time while racing, the local clock otherwise. */
  const seconds = racing ? (elapsed + (stopped ?? 0)) / 1_000 : input.idleMs / 1_000;

  const groundY = h * TRACK;
  const horizonY = h * HORIZON;
  const scale = figureScale(spec, h);
  // The runner stands right of the middle, with room ahead of him to fall on a narrow phone.
  const heroX = Math.min(w * 0.68, w - h * 0.47);
  const backX = heroX - h * BACK_ROOM;
  // Before the start the bison waits near the left edge, however wide the scene is.
  const bisonFront = (spec.bison.run.w - spec.bison.run.anchorX) * scale;
  const startGap = Math.max(START_NOSE_GAP, (backX - w * 0.1 - (bisonFront + spec.bison.run.anchorX * scale) * FAR_SCALE) / h);
  // Its strides are the ground it covers: what runs under the chase plus what it gains.
  const bisonCadence = bisonCadenceAt(elapsed, input.growthRatePerMs, startGap);
  const bisonStride = bisonStrideAt(elapsed, level, startGap) + (racing ? bisonCadence * carry : 0);

  ctx.save();
  let margin = 0;
  let shift: readonly [number, number] = [0, 0];
  if (full && running && menace.shake > 0) {
    const [sx, sy] = shakeAt(elapsed, level, bisonStride);
    shift = [sx * h, sy * h];
  } else if (full && input.phase === 'CRASHED' && stopped !== null && stopped >= IMPACT_MS && stopped < IMPACT_MS + 380) {
    // One thud when the bison reaches him.
    const k = 1 - (stopped - IMPACT_MS) / 380;
    shift = [Math.sin(stopped * 0.09) * k * h * 0.007, Math.cos(stopped * 0.13) * k * h * 0.007];
  }
  if (shift[0] !== 0 || shift[1] !== 0) {
    const snap = planes?.ratio ?? 2;
    shift = [Math.round(shift[0] * snap) / snap, Math.round(shift[1] * snap) / snap];
    margin = Math.ceil(h * OVERSCAN);
    ctx.translate(shift[0], shift[1]);
  }

  // --- The plain at night, far to near: open sky and stars, the horizon and its glow, the
  // banks of clouds, silhouettes on the horizon, the ground in perspective, haze and mist.
  const wind = input.idleMs / 1_000;
  /** What the tiers passed have added to the drift of the clouds: it never jumps. */
  const gusts = racing ? tierSeconds(elapsed, input.growthRatePerMs) : 0;
  const glowNow = racing ? menace.glow : 0;
  const across = w + margin * 2;
  const skyStrip = planes?.sky ?? null;
  if (planes !== undefined && skyStrip !== null) {
    tile(ctx, skyStrip.picture, skyStrip, scroll * skyStrip.parallax, w, margin);
    // Stars, fine, in the top of the sky: a few dozen points that twinkle; the clouds pass in front.
    const stars = Math.round(((full ? 1 : 0.5) * (w * h)) / 6_500);
    const dot = Math.max(1, h * 0.0022);
    for (let i = 0; i < stars; i += 1) {
      const depth = hash(i, 301) ** 1.7;
      const shine = (0.3 + 0.6 * hash(i, 304)) * (1 - depth) ** 0.7 * (full ? 0.72 + 0.28 * Math.sin(wind * (1.1 + 2.3 * hash(i, 306)) + i) : 0.85);
      const size = dot * (0.6 + 0.8 * hash(i, 302) ** 3);
      ctx.fillStyle = css(hash(i, 303) < 0.25 ? STAR_WARM : STAR, Math.round(shine * 50) / 50);
      ctx.fillRect(hash(i, 305) * w, depth * horizonY * 0.6, size, size);
    }
  } else {
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, css(NIGHT));
    sky.addColorStop(0.72, 'rgb(30,26,30)');
    sky.addColorStop(1, 'rgb(122,78,44)');
    ctx.fillStyle = sky;
    ctx.fillRect(-margin, -margin, across, horizonY + margin);
  }
  if (planes === undefined) {
    if (full && glowNow > 0.01) {
      // No plane prepared: the amber of the horizon still sharpens with the tiers.
      const glow = ctx.createLinearGradient(0, horizonY - h * 0.2, 0, horizonY + h * 0.03);
      glow.addColorStop(0, css(AMBER, 0));
      glow.addColorStop(0.82, css(AMBER, 0.2 * glowNow));
      glow.addColorStop(1, css(AMBER, 0));
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = glow;
      ctx.fillRect(-margin, horizonY - h * 0.2, across, h * 0.23);
      ctx.globalCompositeOperation = 'source-over';
    }
  } else {
    ctx.globalCompositeOperation = 'lighter';
    if (glowNow > 0.01) {
      // The glow of the horizon rises and warms with the tiers: its own light added to itself,
      // and a wash of deeper amber above it.
      if (full && planes.horizon !== null) {
        ctx.globalAlpha = 0.42 * glowNow;
        tile(ctx, planes.horizon.picture, planes.horizon, scroll * planes.horizon.parallax, w, margin);
      }
    }
    if (full && running && level > 2) {
      // Heat lightning, far behind the clouds: a soft flicker low in the sky, never a ray.
      const t = elapsed / 1_000 / LIGHTNING_PERIOD_S;
      const cell = Math.floor(t);
      const age = (t - cell - 0.1 - 0.5 * hash(cell, 902)) * LIGHTNING_PERIOD_S;
      if (hash(cell, 901) < 0.6 && age >= 0 && age < 0.5) {
        const flicker = Math.exp(-age / 0.13) * (0.62 + 0.38 * Math.cos(age * 48));
        puff(ctx, planes, 'lit', w * (0.08 + 0.84 * hash(cell, 903)), horizonY - h * (0.05 + 0.09 * hash(cell, 904)), h * 0.5, h * 0.13, 0.5 * clamp01(level - 2) * flicker);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // The banks of clouds: the far one slow, the near one faster, both pushed by the wind,
    // by the run, and harder at each tier.
    if (planes.cloudsFar !== null) {
      const offset = scroll * planes.cloudsFar.parallax + h * (wind * WIND_FAR + gusts * TIER_WIND_FAR);
      tile(ctx, planes.cloudsFar.picture, planes.cloudsFar, offset, w, margin);
    }
    if (planes.cloudsNear !== null) tile(ctx, planes.cloudsNear.picture, planes.cloudsNear, scroll * planes.cloudsNear.parallax + h * (wind * WIND_NEAR + gusts * TIER_WIND_NEAR), w, margin);
    for (const strip of planes.distance) tile(ctx, strip.picture, strip, scroll * strip.parallax, w, margin);
  }
  if (planes !== undefined && planes.ground.length > 0) {
    // The blur of the speed on the bands that run fast: what one exposure of a camera smears.
    // At full speed the smeared copy alone is drawn; the two only meet while the run starts or stops.
    const blur = full && racing ? smooth(drift / START_SPEED) : 0;
    for (const strip of planes.ground) {
      const smear = strip.blurred === null ? 0 : blur;
      if (smear < 0.98) tile(ctx, strip.picture, strip, scroll * strip.parallax, w, margin);
      if (smear > 0.02 && strip.blurred !== null) {
        ctx.globalAlpha = smear < 0.98 ? smear : 1;
        tile(ctx, strip.blurred, strip, scroll * strip.parallax, w, margin);
        ctx.globalAlpha = 1;
      }
    }
  } else {
    ctx.fillStyle = css(EARTH);
    ctx.fillRect(-margin, horizonY, across, h - horizonY + margin);
  }
  if (planes !== undefined) {
    // Haze on the horizon and low mist lit by it, thicker at each tier; its light on the far ground.
    const thick = racing ? 0.55 + 0.15 * level : 0.55;
    ctx.globalAlpha = thick;
    ctx.drawImage(planes.haze.picture, planes.haze.x, planes.haze.y, planes.haze.width, planes.haze.height);
    if (planes.mist !== null) tile(ctx, planes.mist.picture, planes.mist, scroll * planes.mist.parallax + h * wind * WIND_MIST, w, margin);
    if (glowNow > 0.01) {
      // The glow rises over the horizon and spreads on the far ground: deeper amber, added.
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.8 * glowNow;
      ctx.drawImage(planes.glow.picture, planes.glow.x, planes.glow.y, planes.glow.width, planes.glow.height);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1;
  }

  // --- The amber trail along the ground: a track of light, flat, under the feet.
  {
    // Stronger than the lit ground it lies on: a ribbon of light with a bright core.
    const strength = racing ? 0.62 + 0.38 * menace.glow : 0.34;
    const y = groundY + h * 0.012;
    const trail = ctx.createLinearGradient(0, 0, w, 0);
    const at = clamp01(heroX / w);
    trail.addColorStop(0, css(GLOW, 0.05 * strength));
    trail.addColorStop(Math.max(0, at - 0.22), css(GLOW, 0.22 * strength));
    trail.addColorStop(at, css(GLOW, (running ? 0.7 : 0.35) * strength));
    trail.addColorStop(Math.min(1, at + 0.07), css(GLOW, 0.16 * strength));
    trail.addColorStop(1, css(GLOW, 0.1 * strength));
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = trail;
    if (full) {
      ctx.globalAlpha = 0.38;
      ctx.fillRect(-margin, y - h * 0.013, w + margin * 2, h * 0.026);
      ctx.globalAlpha = 1;
    }
    ctx.fillRect(-margin, y - h * 0.0034, w + margin * 2, h * 0.0068);
    if (full) {
      // The light pools on the ground where he runs: his dark legs stand out against it.
      puff(ctx, planes, 'ember', heroX - h * 0.1, y - h * 0.006, h * 0.34, h * 0.036, (running ? 0.34 : 0.2) * strength);
    }
    if (planes !== undefined) {
      // Marks of light lying on the track: they pass with the ground and give its speed.
      ctx.globalAlpha = Math.min(1, 0.55 * strength);
      tile(ctx, planes.marks.picture, planes.marks, scroll, w, margin);
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // --- Streaks of speed: dust caught by the light, passing fast behind the chase and, lower,
  // in front of it. Full scene only.
  const drawStreaks = (from: number, to: number, salt: number, count: number): void => {
    ctx.lineWidth = Math.max(1, h * 0.002);
    for (let i = 0; i < count; i += 1) {
      const period = 0.42 + 0.5 * hash(i, salt);
      const u = seconds / period + hash(i, salt + 1);
      const age = frac(u);
      const cell = Math.floor(u) * 71 + i;
      const length = h * (0.1 + 0.22 * hash(cell, salt + 2)) * (drift / START_SPEED);
      const x = w + length - age * (w + length * 2);
      const y = h * lerp(from, to, hash(cell, salt + 3));
      const streak = ctx.createLinearGradient(x, 0, x + length, 0);
      const alpha = (0.05 + 0.07 * hash(cell, salt + 4)) * clamp01(drift / START_SPEED);
      streak.addColorStop(0, css([255, 220, 170], 0));
      streak.addColorStop(0.3, css([255, 220, 170], alpha));
      streak.addColorStop(1, css([255, 220, 170], 0));
      ctx.strokeStyle = streak;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + length, y);
      ctx.stroke();
    }
  };
  if (full && drift > 0.05) drawStreaks(HORIZON + 0.02, TRACK - 0.01, 31, Math.round(3 + 6 * effort + 2 * level));

  // --- The bison: where it is and which picture it shows.
  const farRise = (TRACK - HORIZON) * (1 - FAR_SCALE);
  let settle = racing ? settleAt(elapsed) : 0;
  let noseX = backX - h * (racing ? noseGapAt(elapsed, level, startGap) : startGap);
  /** 0: the running loop; 1: the standing pose. */
  let bisonHalt = 1;
  let bisonBreath = 0.35;
  let breathBeat = seconds / 2.6 + 0.2;
  let hoofDust = 0;
  /** Where the fallen runner sits, and how far the change of picture has gone. */
  const downX = heroX + h * FALL_AHEAD;
  let sinceImpact = Number.NEGATIVE_INFINITY;
  if (running) {
    bisonHalt = 1 - smooth(elapsed / 260);
    bisonBreath = menace.breath;
    breathBeat = bisonStride;
    hoofDust = menace.dust * settle;
  } else if (input.phase === 'CRASHED' && stopped !== null) {
    // The bison closes the gap, reaches the runner, pulls up before him and stands.
    sinceImpact = stopped - IMPACT_MS;
    const lunge = smooth(stopped / IMPACT_MS);
    const feetX = downX - (spec.runner.down.w - spec.runner.down.anchorX) * scale;
    noseX = lerp(lerp(noseX, backX - h * 0.02, lunge), feetX - h * 0.03, smooth(sinceImpact / 420));
    settle = Math.max(settle, lunge);
    bisonHalt = smooth((sinceImpact - 40) / 150);
    bisonBreath = Math.max(0.6, menace.breath);
    breathBeat = bisonHalt > 0.5 ? stopped / 1_250 : bisonStride;
    hoofDust = menace.dust * (1 - smooth(sinceImpact / 200));
  } else if (input.phase === 'VOIDED' && stopped !== null) {
    // A voided round: nobody is caught. The bison pulls up where it is and stands.
    bisonHalt = smooth((stopped - 80) / 400);
    bisonBreath = 0.45;
    breathBeat = bisonHalt > 0.5 ? stopped / 1_600 : bisonStride;
    hoofDust = menace.dust * (1 - smooth(stopped / 300));
  }
  const bisonScale = scale * lerp(FAR_SCALE, 1, settle);
  const bisonGround = groundY - h * farRise * (1 - settle);
  const sizeRatio = bisonScale / scale;
  const bisonRunX = noseX - bisonFront * sizeRatio;
  // The standing pose takes the place of the galloping one brow on brow (the gallop stretches
  // the animal out behind, its head stays where it was): the change does not jump.
  const bisonHaltX = noseX - (spec.bison.halt.w - spec.bison.halt.anchorX) * bisonScale;
  const bisonBodyX = lerp(bisonRunX, bisonHaltX, bisonHalt);
  const bisonLength = spec.bison.run.w * bisonScale;

  // --- The runner: which picture he shows.
  /** 0: the running loop; 1: bent over, catching his breath. */
  let runnerHalt = 1;
  /** 0: still on his feet; 1: sitting on the ground. */
  let runnerDown = 0;
  if (running) {
    runnerHalt = 1 - smooth(elapsed / 200);
  } else if (input.phase === 'CRASHED' && stopped !== null) {
    runnerHalt = 0;
    runnerDown = smooth((sinceImpact - 20) / 170);
  } else if (input.phase === 'VOIDED' && stopped !== null) {
    runnerHalt = smooth(stopped / 380);
  }
  const runnerX = lerp(heroX, downX, runnerDown);

  // --- Shadows on the ground first, then the dust behind the figures.
  const bisonLoop = drawLoop(ctx, null, spec.bison.run, bisonStride, bisonRunX, bisonGround, bisonScale, 0);
  const bisonStill = drawStill(ctx, null, spec.bison.halt, bisonHaltX, bisonGround, bisonScale, 0);
  /** Strength of the light of the horizon on the figures: their rim, and the shadow they cast. */
  const lit = full ? 0.5 + 0.4 * glowNow : 0;
  const cast = planes === undefined ? 0 : full ? 0.42 : 0.3;
  drawShadows(ctx, planes, bisonHalt > 0.5 ? bisonStill : bisonLoop, bisonGround, h * sizeRatio, bisonBodyX, bisonLength * 0.43, 1);
  drawLight(ctx, planes, 'cast', bisonHalt > 0.5 ? 'bisonHalt' : 'bisonRun', bisonHalt > 0.5 ? bisonStill : bisonLoop, bisonGround, cast);
  const runnerLoop = drawLoop(ctx, null, spec.runner.run, runnerStride, heroX, groundY, scale, 0);
  const runnerStanding = drawStill(ctx, null, spec.runner.halt, heroX - h * 0.045, groundY, scale, 0);
  const runnerSitting = drawStill(ctx, null, spec.runner.down, downX, groundY, scale, 0, 0, true);
  if (runnerDown > 0.5) {
    puff(ctx, planes, 'shadow', runnerSitting.left + runnerSitting.width * 0.5, groundY + h * 0.006, runnerSitting.width * 0.56, h * 0.024, 0.85);
    drawLight(ctx, planes, 'cast', 'runnerDown', runnerSitting, groundY, cast);
  } else if (runnerHalt > 0.5) {
    drawShadows(ctx, planes, runnerStanding, groundY, h, heroX - h * 0.045, h * 0.075, 1);
    drawLight(ctx, planes, 'cast', 'runnerHalt', runnerStanding, groundY, cast);
  } else {
    drawShadows(ctx, planes, runnerLoop, groundY, h, heroX - h * 0.07, h * 0.085, 1);
    drawLight(ctx, planes, 'cast', 'runnerRun', runnerLoop, groundY, cast);
  }

  if (hoofDust > 0.01) {
    // A haze of dust left behind as the ground runs under the bison.
    const count = full ? Math.round(3 + 5 * hoofDust) : Math.round(2 + 2 * hoofDust);
    for (let i = 0; i < count; i += 1) {
      const u = seconds * 1.7 + i * 0.618;
      const age = frac(u);
      const cell = Math.floor(u) * 37 + i;
      const origin = bisonBodyX + bisonLength * (i % 2 === 0 ? -0.3 : 0.1) + (hash(cell, 11) - 0.5) * h * 0.05;
      const x = origin - age * (0.2 + drift * 0.34) * h;
      const y = bisonGround - h * (0.012 + 0.1 * age * (0.4 + hash(cell, 12)));
      const radius = h * (0.03 + 0.11 * age) * (0.6 + 0.7 * hoofDust);
      puff(ctx, planes, 'dust', x, y, radius * 1.5, radius, (0.25 + 0.4 * hoofDust) * Math.min(1, age * 6) * (1 - age) ** 1.2);
    }
  }
  /** Each hoof that came down lately: where it struck, carried back with the ground since. */
  const strikes: { x: number; age: number; seed: number }[] = [];
  if (hoofDust > 0.01 && bisonCadence > 0) {
    const strideOnScreen = BISON_STRIDE * h * sizeRatio;
    landingsOf(spec.bison.run).forEach((landing, index) => {
      for (let back = 0; back < 2; back += 1) {
        const stride = Math.floor(bisonStride - landing.phase) - back;
        const since = bisonStride - landing.phase - stride;
        const age = since / bisonCadence / STRIKE_S;
        if (stride < 0 || age >= 1) continue;
        strikes.push({ x: bisonLoop.left + landing.x * bisonScale - since * strideOnScreen, age, seed: stride * 7 + index });
      }
    });
    for (const strike of strikes) {
      // The burst of dust of the strike: it swells and rises where the hoof hit.
      const radius = h * sizeRatio * (0.028 + 0.1 * strike.age) * (0.7 + 0.5 * hoofDust);
      const alpha = (0.6 + 0.4 * hoofDust) * Math.min(1, strike.age * 9) * (1 - strike.age) ** 1.1;
      puff(ctx, planes, strike.seed % 3 === 0 ? 'lit' : 'dust', strike.x - radius * 0.3, bisonGround - radius * (0.55 + 0.5 * strike.age), radius * 1.5, radius, alpha);
    }
  }

  // --- The bison.
  if (pictures.bisonRun === null && pictures.bisonHalt === null) {
    drawGhost(ctx, bisonBodyX, bisonGround, bisonLength * 0.42, spec.bison.run.h * bisonScale * 0.9, 1);
  } else {
    // A picture still on its way is replaced by the one that has arrived.
    const runPicture = pictures.bisonRun;
    const haltPicture = pictures.bisonHalt;
    const showHalt = runPicture === null ? 1 : haltPicture === null ? 0 : bisonHalt;
    const breathing = racing ? 0 : 0.008 * Math.sin(seconds * 1.9);
    if (showHalt < 0.996) drawLoop(ctx, runPicture, spec.bison.run, bisonStride, bisonRunX, bisonGround, bisonScale, 1);
    if (showHalt > 0.004) drawStill(ctx, haltPicture, spec.bison.halt, bisonHaltX, bisonGround, bisonScale, showHalt, breathing);
    if (full && running && runPicture !== null && menace.glow > 0.01) {
      // Its rim of amber light, brighter at each tier: the picture added to itself.
      ctx.globalCompositeOperation = 'lighter';
      drawLoop(ctx, runPicture, spec.bison.run, bisonStride, bisonRunX, bisonGround, bisonScale, 0.42 * menace.glow * (1 - showHalt));
      ctx.globalCompositeOperation = 'source-over';
    }
    // The horizon behind it draws its back in amber.
    drawLight(ctx, planes, 'rim', 'bisonRun', bisonLoop, bisonGround, lit * (1 - showHalt));
    drawLight(ctx, planes, 'rim', 'bisonHalt', bisonStill, bisonGround, lit * showHalt);
  }
  if (running && elapsed < START_BURST_MS) {
    // It springs from a standstill: the dust it kicks up hides the change of picture.
    const a = elapsed / START_BURST_MS;
    const size = h * sizeRatio;
    const count = full ? 7 : 4;
    for (let i = 0; i < count; i += 1) {
      const x = bisonBodyX + (i / (count - 1) - 0.55) * bisonLength * 0.8 - a * size * 0.12;
      const y = bisonGround - size * (0.03 + 0.1 * hash(i, 601) + 0.07 * a);
      const radius = size * (0.05 + 0.04 * hash(i, 602) + 0.1 * a);
      puff(ctx, planes, i % 3 === 1 ? 'lit' : 'dust', x, y, radius * 1.4, radius, 0.8 * Math.min(1, a * 7) * (1 - a) ** 1.2);
    }
  }
  if (stopped !== null && (input.phase === 'CRASHED' || input.phase === 'VOIDED')) {
    // It pulls up: its hooves plough the ground, and that dust hides the change of picture
    // along its whole length (the cloud of the fall only covers its head).
    const since = input.phase === 'CRASHED' ? sinceImpact + 30 : stopped - 130;
    if (since > -90 && since < 1_000) {
      const size = h * sizeRatio;
      const rise = clamp01((since + 90) / 110);
      const fade = 1 - smooth((since - 140) / 860);
      const a = clamp01((since + 90) / 1_090);
      const count = full ? 8 : 5;
      for (let i = 0; i < count; i += 1) {
        const x = bisonBodyX + (i / (count - 1) - 0.5) * bisonLength * 0.95 + (hash(i, 701) - 0.5) * size * 0.04 + a * size * 0.05;
        const y = bisonGround - size * (0.04 + 0.12 * hash(i, 702) + 0.07 * a);
        const radius = size * (0.07 + 0.05 * hash(i, 703) + 0.08 * a);
        puff(ctx, planes, i % 4 === 2 ? 'lit' : 'dust', x, y, radius * 1.35, radius, 0.9 * rise * fade);
      }
    }
  }
  if (strikes.length > 0) {
    // Clods of earth thrown up and back by each strike: more of them, and higher, at each tier.
    const perStrike = full ? Math.round(2 + 3 * hoofDust) : 2;
    const size = h * sizeRatio;
    for (const strike of strikes) {
      const t = strike.age * STRIKE_S;
      for (let k = 0; k < perStrike; k += 1) {
        const up = (0.3 + 0.5 * hash(strike.seed, 61 + k)) * (0.7 + 0.5 * hoofDust);
        const y = bisonGround - size * (up * t - 1.5 * t * t);
        if (y > bisonGround) continue;
        const x = strike.x - size * (0.08 + 0.3 * hash(strike.seed, 71 + k)) * t;
        const radius = size * (0.002 + 0.003 * hash(strike.seed, 81 + k));
        ctx.fillStyle = css(k % 3 === 0 ? CLOD_LIT : CLOD, Math.min(1, 1.6 * (1 - strike.age)));
        ctx.beginPath();
        ctx.ellipse(x, y, radius * 1.5, radius * 0.8, hash(strike.seed, 91 + k) * 3 + t * 9, 0, TAU);
        ctx.fill();
      }
    }
  }
  {
    // Its breath: bursts from the nostril, in time with the stride or with its blowing.
    const frame = bisonHalt > 0.5 ? bisonStill : bisonLoop;
    const run = spec.bison.run;
    const muzzle = run.muzzle?.[Math.min(run.frames - 1, Math.floor(frac(bisonStride) * run.frames))];
    const nostril = bisonHalt > 0.5 ? NOSTRIL_HALT : muzzle === undefined ? NOSTRIL_RUN : ([muzzle[0] / run.w, muzzle[1] / run.h] as const);
    const nx = frame.left + frame.width * nostril[0];
    const ny = frame.top + frame.height * nostril[1];
    const size = h * sizeRatio;
    for (let k = 0; k < 3; k += 1) {
      const age = frac(breathBeat - 0.5 - k * 0.09) / 0.72;
      if (age >= 1) continue;
      const x = nx + size * (0.014 + 0.05 * age) - drift * h * 0.05 * age * age;
      const y = ny + size * (0.008 + 0.022 * age - 0.03 * age * age);
      const radius = size * (0.012 + 0.04 * age) * (0.6 + 0.7 * bisonBreath);
      puff(ctx, planes, 'pale', x, y, radius * 1.5, radius * 0.9, (0.16 + 0.3 * bisonBreath) * (1 - age) ** 1.2);
    }
  }

  // --- The runner.
  if (running) {
    // A little dust under each landing foot.
    for (const offset of [0, 0.5]) {
      const age = frac(runnerStride + offset + 0.12) / 0.5;
      if (age < 1) puff(ctx, planes, 'dust', heroX - h * (0.03 + 0.16 * age) - age * drift * h * 0.05, groundY - h * 0.012 * (1 + age), h * (0.016 + 0.04 * age), h * (0.012 + 0.03 * age), 0.5 * (1 - age));
    }
  }
  if (pictures.runnerRun === null && pictures.runnerHalt === null && pictures.runnerDown === null) {
    const sitting = runnerDown > 0.5;
    drawGhost(ctx, runnerX - (sitting ? 0 : h * 0.05), groundY, h * (sitting ? 0.11 : 0.05), h * RUNNER_SIZE * (sitting ? 0.5 : 0.95), 1);
  } else {
    const runPicture = pictures.runnerRun;
    const haltPicture = pictures.runnerHalt;
    const downPicture = pictures.runnerDown;
    const showDown = downPicture === null ? 0 : runnerDown;
    const showHalt = (runPicture === null ? 1 : haltPicture === null ? 0 : runnerHalt) * (1 - showDown);
    const showRun = (1 - showDown) * (1 - showHalt);
    const breathing = racing ? 0 : 0.011 * Math.sin(seconds * 3.1);
    if (showRun > 0.004) drawLoop(ctx, runPicture, spec.runner.run, runnerStride, heroX, groundY, scale, showRun);
    if (showHalt > 0.004) drawStill(ctx, haltPicture, spec.runner.halt, heroX - h * 0.045, groundY, scale, showHalt, breathing);
    if (showDown > 0.004) drawStill(ctx, downPicture, spec.runner.down, downX, groundY, scale, showDown, 0, true);
    drawLight(ctx, planes, 'rim', 'runnerRun', runnerLoop, groundY, lit * showRun);
    drawLight(ctx, planes, 'rim', 'runnerHalt', runnerStanding, groundY, lit * showHalt);
    drawLight(ctx, planes, 'rim', 'runnerDown', runnerSitting, groundY, lit * showDown);
  }

  if (sinceImpact >= -120 && sinceImpact < 1_700) {
    // The cloud of the fall: it hides the change of picture, then thins out.
    const count = full ? 12 : 7;
    const rise = clamp01((sinceImpact + 120) / 190);
    const fade = 1 - smooth((sinceImpact - 240) / 1_400);
    for (let i = 0; i < count; i += 1) {
      const along = i / (count - 1);
      const a = clamp01((sinceImpact + 120) / 1_800);
      const x = lerp(backX - h * 0.2, downX + h * 0.16, along) + (hash(i, 801) - 0.5) * h * 0.06;
      const y = groundY - h * (0.05 + 0.2 * hash(i, 802) + 0.1 * a);
      const radius = h * (0.09 + 0.1 * hash(i, 803) + 0.1 * a) * rise;
      puff(ctx, planes, i % 4 === 1 ? 'lit' : 'dust', x, y, radius * 1.25, radius, 0.95 * fade * rise);
    }
  }
  if (input.phase === 'VOIDED' && stopped !== null && stopped < 900) {
    // He pulls up: a breath of dust at his feet, nothing more.
    const a = stopped / 900;
    puff(ctx, planes, 'dust', heroX - h * 0.02 + a * h * 0.04, groundY - h * 0.02, h * (0.05 + 0.08 * a), h * (0.03 + 0.04 * a), 0.5 * (1 - a));
  }

  // --- Embers: sparks carried off behind the chase, thicker at each tier.
  {
    const amount = racing ? menace.embers * (running ? 1 : Math.max(0.25, 1 - (stopped ?? 0) / 2_500)) : 0.14;
    const count = Math.round((full ? 8 + 34 * amount : 3 + 9 * amount) * Math.min(1.4, w / (h * 1.6)));
    const wind = (0.1 + drift * 0.55) * h;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i += 1) {
      const period = 1.3 + 1.9 * hash(i, 21);
      const u = seconds / period + hash(i, 22);
      const age = frac(u);
      const cell = Math.floor(u) * 53 + i;
      const born = lerp(-0.08 * w, heroX + h * 0.25, hash(cell, 23));
      const x = born - age * period * wind * (0.5 + 0.9 * hash(cell, 24));
      const y = groundY + h * 0.02 - h * (0.03 + 0.34 * hash(cell, 25)) * age ** 0.8 + Math.sin(seconds * 3 + i) * h * 0.006;
      const size = h * (0.003 + 0.004 * hash(cell, 26)) * (1 - 0.4 * age);
      const alpha = Math.min(1, 4 * age) * (1 - age) ** 1.4 * (0.6 + 0.4 * Math.sin(seconds * 17 + i * 2.4));
      if (alpha <= 0.02) continue;
      if (full) puff(ctx, planes, 'ember', x, y, size * 4.5, size * 4.5, alpha * 0.8);
      // Its bright core, a little drawn out by the speed.
      puff(ctx, planes, 'pale', x, y, size * (1.1 + 0.6 * drift), size * 1.1, alpha);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  if (full && drift > 0.05) drawStreaks(TRACK + 0.035, 1, 41, Math.round(2 + 3 * effort + level));

  // --- Close to the camera: dry grass, stones, a post, dark and out of focus. They pass
  // faster than the ground and are smeared by the speed; from 2x on a nearer row joins in.
  if (planes !== undefined) {
    const moving = clamp01(drift / START_SPEED);
    planes.near.forEach((strip, index) => {
      const presence = index === 0 ? 1 : racing ? smooth((level - 0.4) / 1.4) : 0;
      if (presence <= 0.01) return;
      const offset = scroll * strip.parallax;
      const smear = strip.blurred === null ? 0 : moving;
      if (smear < 0.98) {
        ctx.globalAlpha = presence * (1 - smear);
        tile(ctx, strip.picture, strip, offset, w, margin);
      }
      if (smear > 0.02 && strip.blurred !== null) {
        ctx.globalAlpha = presence * smear;
        tile(ctx, strip.blurred, strip, offset, w, margin);
      }
      ctx.globalAlpha = 1;
    });
  }

  // --- In front of everything.
  const vignette = planes?.vignette ?? null;
  if (vignette !== null) ctx.drawImage(vignette.picture, vignette.x, vignette.y, vignette.width, vignette.height);
  if (input.phase === 'VOIDED') {
    ctx.fillStyle = css(NIGHT, 0.5);
    ctx.fillRect(-margin, -margin, w + margin * 2, h + margin * 2);
  }
  ctx.restore();
}
