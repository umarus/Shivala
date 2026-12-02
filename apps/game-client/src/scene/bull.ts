import { FIGURE_UNITS, DEG, TAU, clamp01, css, lerp, limb, loop, mix, rgb, swing, turn } from './kit.js';
import type { Ctx, Point, Rgb, Tones } from './kit.js';

/**
 * The only pursuer of the game: a strong black bull. High withers, thick neck, head low in the
 * charge, a four-beat gallop. Black, but never a blot: lit from the upper right, with a sheen
 * along the back, modelled shoulder and haunch, pale horns, a red eye and a ring at the muzzle.
 * An original figure drawn with canvas primitives. Local space: withers 100 units above the
 * ground, y down, facing right, origin on the ground under the middle of the body.
 */

export interface BullPose {
  /** Upper-leg angle and fold of [hind far, hind near, fore far, fore near], radians. */
  readonly upper: readonly number[];
  readonly fold: readonly number[];
  /** How firmly each hoof is planted, 0 (gallop) to 1 (standing: the leg reaches the ground). */
  readonly plant: readonly number[];
  /** Pitch of the body (positive: front down), height of the lowest hoof above the ground. */
  readonly pitch: number;
  readonly lift: number;
  /** Head: positive lowers the muzzle. */
  readonly head: number;
  /** Tail: 0 hanging, 1 raised in the charge; and its sway. */
  readonly tail: number;
  readonly sway: number;
}

/** Order of the legs everywhere in this file. */
export const LEGS = ['hind-far', 'hind-near', 'fore-far', 'fore-near'] as const;

/** Moment of the stride when each hoof lands: hind, hind, fore, fore — four beats, then the flight. */
export const FOOTFALL = [0, 0.1, 0.38, 0.5] as const;
/** Share of the stride each hoof spends on the ground. */
export const BULL_STANCE = 0.25;

const UPPER_KEYS: readonly Point[] = [[0, 30], [0.25, -30], [0.45, -22], [0.7, 20], [0.9, 36]];
const FOLD_KEYS: readonly Point[] = [[0, 8], [0.12, 4], [0.25, 12], [0.5, 80], [0.75, 55], [0.92, 14]];

/** Gallop. `stride` in strides; `drive` 0 to 1 lengthens it and deepens the rocking. */
export function gallopPose(stride: number, drive: number): BullPose {
  const reach = 0.85 + 0.15 * clamp01(drive);
  const upper: number[] = [];
  const fold: number[] = [];
  FOOTFALL.forEach((offset) => {
    const q = stride - offset;
    upper.push(loop(UPPER_KEYS, q) * reach * DEG);
    fold.push(loop(FOLD_KEYS, q) * DEG);
  });
  const p = stride - Math.floor(stride);
  // Flight once the last fore hoof has left the ground.
  const lastOff = FOOTFALL[3] + BULL_STANCE;
  const flight = p > lastOff ? Math.sin(((p - lastOff) / (1 - lastOff)) * Math.PI) : 0;
  return {
    upper,
    fold,
    plant: [0, 0, 0, 0],
    pitch: (4 + 2 * clamp01(drive)) * DEG * Math.sin(TAU * (p - 0.3)),
    lift: flight * (4 + 3 * clamp01(drive)),
    head: (4 * Math.sin(TAU * (p - 0.42)) + 4 * clamp01(drive)) * DEG,
    tail: 1,
    sway: Math.sin(TAU * p + 1),
  };
}

/** Standing and blowing after the charge. */
export function standPose(timeMs: number): BullPose {
  const breath = Math.sin(timeMs / 300);
  return {
    upper: [-4 * DEG, 3 * DEG, 5 * DEG, -3 * DEG],
    fold: [3 * DEG, 3 * DEG, 3 * DEG, 3 * DEG],
    plant: [1, 1, 1, 1],
    pitch: 0,
    lift: 0,
    head: (-7 + 2.5 * breath) * DEG,
    tail: 0.15,
    sway: Math.sin(timeMs / 700) * 0.6,
  };
}

/** Waiting for the bets, far behind: head low, scraping the ground with a fore hoof. */
export function pawPose(timeMs: number): BullPose {
  const stand = standPose(timeMs);
  const cycle = (timeMs % 2_600) / 2_600;
  // Two scrapes, then a pause.
  const scraping = cycle < 0.62 ? Math.sin((cycle / 0.62) * TAU * 2 - Math.PI / 2) * 0.5 + 0.5 : 0;
  return {
    ...stand,
    upper: [-4 * DEG, 3 * DEG, 5 * DEG, (-6 + 34 * scraping) * DEG],
    fold: [3 * DEG, 3 * DEG, 3 * DEG, (6 + 40 * Math.sin(scraping * Math.PI)) * DEG],
    plant: [1, 1, 1, 0],
    pitch: 2.5 * DEG,
    head: (10 + 3 * scraping) * DEG,
    tail: 0.55,
    sway: Math.sin(timeMs / 420),
  };
}

/** Braking: all four legs braced forward, haunches down. */
export function brakePose(): BullPose {
  return {
    upper: [34 * DEG, 28 * DEG, 30 * DEG, 24 * DEG],
    fold: [10 * DEG, 14 * DEG, 4 * DEG, 4 * DEG],
    plant: [1, 1, 1, 1],
    pitch: -5 * DEG,
    lift: 0,
    head: -4 * DEG,
    tail: 0.8,
    sway: 0,
  };
}

export function blendBull(a: BullPose, b: BullPose, k: number): BullPose {
  return {
    upper: a.upper.map((value, i) => lerp(value, b.upper[i] ?? value, k)),
    fold: a.fold.map((value, i) => lerp(value, b.fold[i] ?? value, k)),
    plant: a.plant.map((value, i) => lerp(value, b.plant[i] ?? value, k)),
    pitch: lerp(a.pitch, b.pitch, k),
    lift: lerp(a.lift, b.lift, k),
    head: lerp(a.head, b.head, k),
    tail: lerp(a.tail, b.tail, k),
    sway: lerp(a.sway, b.sway, k),
  };
}

// ---------------------------------------------------------------------------
// Skeleton
// ---------------------------------------------------------------------------

/** Where the legs hang from, in body units: [hind far, hind near, fore far, fore near]. */
const ATTACH: readonly Point[] = [[-50, -55], [-59, -54], [53, -47], [44, -46]];
const UPPER_LENGTH = [27, 27, 23, 23] as const;
const LOWER_LENGTH = [24, 24, 20, 20] as const;
const HOOF = 5.5;
/** The body turns around this point when it pitches. */
const PIVOT: Point = [0, -66];
/** The head hangs from here. */
const NECK: Point = [63, -79];
/** Nostril, in head units. */
const NOSTRIL: Point = [40, 30];

/** Extent of the figure in body units: muzzle in front, rump behind. */
export const BULL_FRONT = 106;
export const BULL_REAR = 82;

export interface BullRig {
  /** Vertical shift of the body so that the lowest hoof rests on the ground (or flies above it). */
  readonly bodyY: number;
  readonly knee: readonly Point[];
  readonly fetlock: readonly Point[];
  readonly hoof: readonly Point[];
  /** Angle of the lower leg, for the hoof. */
  readonly lowerAngle: readonly number[];
  readonly nostril: Point;
}

/** Joints of a pose in local units (origin on the ground under the body, y down). */
export function bullRig(pose: BullPose): BullRig {
  const leg = (i: number, stretch: number): { knee: Point; fetlock: Point; hoof: Point; lower: number; attach: Point } => {
    const hind = i < 2;
    const attach = turn(PIVOT, [(ATTACH[i]?.[0] ?? 0) - PIVOT[0], (ATTACH[i]?.[1] ?? 0) - PIVOT[1]], pose.pitch);
    const upper = pose.upper[i] ?? 0;
    const fold = pose.fold[i] ?? 0;
    // Hind leg: the thigh slopes back and the hock folds the cannon forward under the body.
    // Fore leg: the knee folds the cannon back.
    const upperAngle = hind ? upper - 22 * DEG - fold * 0.45 : upper;
    const lower = hind ? upper + 14 * DEG + fold * 0.75 : upper - fold;
    const knee = swing(attach, upperAngle, (UPPER_LENGTH[i] ?? 0) * stretch);
    const fetlock = swing(knee, lower, (LOWER_LENGTH[i] ?? 0) * stretch);
    return { knee, fetlock, hoof: swing(fetlock, lower * 0.5, HOOF), lower, attach };
  };
  const legs = [0, 1, 2, 3].map((i) => leg(i, 1));
  const lowest = Math.max(...legs.map((one) => one.hoof[1]));
  const bodyY = -(lowest + pose.lift);
  // A planted hoof reaches the ground: its leg straightens by what it lacks.
  const planted = legs.map((one, i) => {
    const plant = pose.plant[i] ?? 0;
    const lacking = lowest - one.hoof[1];
    const height = one.hoof[1] - one.attach[1];
    if (plant <= 0 || lacking <= 0 || height <= 1) return one;
    return leg(i, 1 + (plant * lacking) / height);
  });
  const shift = (p: Point): Point => [p[0], p[1] + bodyY];
  const neck = turn(PIVOT, [NECK[0] - PIVOT[0], NECK[1] - PIVOT[1]], pose.pitch);
  return {
    bodyY,
    knee: planted.map((one) => shift(one.knee)),
    fetlock: planted.map((one) => shift(one.fetlock)),
    hoof: planted.map((one) => shift(one.hoof)),
    lowerAngle: planted.map((one) => one.lower),
    nostril: shift(turn(neck, NOSTRIL, pose.pitch + pose.head)),
  };
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

const COAT = '#17171c';
const COAT_DEEP = '#0b0b0f';
const COAT_LIT = '#262630';
const COAT_FAR: Tones = { dark: '#08080b', base: '#0d0d11', light: '#0d0d11' };
const HOOF_COLOR = '#2e2820';
const HORN = '#efe6d0';
const HORN_SHADE = '#b3a586';
const SHEEN_DAY: Rgb = rgb('#8fa4c9');
const SHEEN_DUSK: Rgb = rgb('#e8a368');

export interface BullLook {
  /** Shading and small details; false in the light mode. */
  readonly detail: boolean;
  /** Daylight sunk towards the late afternoon, 0 to 1: the sheen on the back warms up. */
  readonly dusk: number;
  /** 0 to 1: how fiercely the eye glows. */
  readonly menace: number;
}

function legShape(ctx: Ctx, rig: BullRig, pose: BullPose, i: number, look: BullLook): void {
  const far = i % 2 === 0;
  const hind = i < 2;
  const attachBody = ATTACH[i] ?? [0, 0];
  const attach = turn(PIVOT, [attachBody[0] - PIVOT[0], attachBody[1] - PIVOT[1]], pose.pitch);
  const from: Point = [attach[0], attach[1] + rig.bodyY];
  const knee = rig.knee[i] ?? from;
  const fetlock = rig.fetlock[i] ?? knee;
  const tones: Tones = far ? COAT_FAR : { dark: COAT_DEEP, base: COAT, light: '#24242d' };
  const detail = look.detail && !far;
  limb(ctx, knee, hind ? 5.4 : 5, fetlock, 3.6, tones, detail);
  limb(ctx, from, hind ? 13 : 10.5, knee, hind ? 6 : 5.6, tones, detail);
  // Hoof: a short wedge in line with the cannon.
  ctx.save();
  ctx.translate(fetlock[0], fetlock[1]);
  ctx.rotate(-(rig.lowerAngle[i] ?? 0) * 0.5);
  ctx.fillStyle = far ? '#1c1813' : HOOF_COLOR;
  ctx.beginPath();
  ctx.moveTo(-3.6, -1.5);
  ctx.lineTo(3.8, -1.5);
  ctx.lineTo(5.4, HOOF + 0.5);
  ctx.lineTo(-4.2, HOOF + 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function bodyPath(ctx: Ctx): void {
  ctx.beginPath();
  ctx.moveTo(-74, -84);
  ctx.bezierCurveTo(-60, -94, -30, -90, -8, -90); // croup and back
  ctx.bezierCurveTo(8, -90, 14, -108, 34, -108); // rise of the withers
  ctx.bezierCurveTo(52, -108, 66, -100, 74, -86); // crest of the neck
  ctx.bezierCurveTo(80, -72, 74, -52, 63, -44); // chest
  ctx.bezierCurveTo(54, -33, 40, -31, 26, -33); // brisket
  ctx.bezierCurveTo(6, -37, -22, -40, -40, -46); // belly, rising to the flank
  ctx.bezierCurveTo(-52, -38, -70, -40, -78, -56); // haunch
  ctx.bezierCurveTo(-83, -68, -81, -78, -74, -84);
  ctx.closePath();
}

function horn(ctx: Ctx, color: string, shade: string, detail: boolean): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-3, -9);
  ctx.bezierCurveTo(2, -24, 20, -32, 37, -23);
  ctx.bezierCurveTo(24, -24, 13, -19, 8, -5);
  ctx.closePath();
  ctx.fill();
  if (detail) {
    ctx.strokeStyle = shade;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(8, -6);
    ctx.bezierCurveTo(13, -19, 23, -23.4, 33, -23.2);
    ctx.stroke();
    ctx.fillStyle = '#4a4034';
    ctx.beginPath();
    ctx.moveTo(37, -23);
    ctx.lineTo(29.6, -25.6);
    ctx.lineTo(30.6, -22.8);
    ctx.closePath();
    ctx.fill();
  }
}

function headShape(ctx: Ctx, look: BullLook, timeMs: number): void {
  // Far horn and far ear, behind the skull.
  ctx.save();
  ctx.translate(5, -2.5);
  horn(ctx, HORN_SHADE, HORN_SHADE, false);
  ctx.restore();

  // Skull: forehead sloping down to the muzzle, heavy jaw.
  ctx.fillStyle = COAT;
  ctx.beginPath();
  ctx.moveTo(-10, -4);
  ctx.quadraticCurveTo(-2, -15, 9, -11); // poll
  ctx.quadraticCurveTo(24, 2, 39, 19); // forehead and bridge of the nose
  ctx.quadraticCurveTo(46, 25, 43.5, 32); // muzzle
  ctx.quadraticCurveTo(40, 37, 33, 35.5); // chin
  ctx.quadraticCurveTo(20, 31, 11, 27); // jaw
  ctx.quadraticCurveTo(0, 22, -8, 14); // throat
  ctx.closePath();
  ctx.fill();
  if (look.detail) {
    // Light on the forehead and the bridge of the nose; shadow under the jaw.
    ctx.strokeStyle = COAT_LIT;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(8, -6.5);
    ctx.quadraticCurveTo(22, 5, 35, 19);
    ctx.stroke();
    ctx.strokeStyle = css(mix(SHEEN_DAY, SHEEN_DUSK, look.dusk), 0.6);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(10, -8.6);
    ctx.quadraticCurveTo(24, 3.2, 37.4, 18.4);
    ctx.stroke();
    ctx.fillStyle = COAT_DEEP;
    ctx.beginPath();
    ctx.moveTo(-6, 13);
    ctx.quadraticCurveTo(8, 21, 30, 31.5);
    ctx.quadraticCurveTo(14, 30, 2, 23.5);
    ctx.closePath();
    ctx.fill();
  }
  // Muzzle, nostril, ring.
  ctx.fillStyle = '#2f2f39';
  ctx.beginPath();
  ctx.ellipse(38.6, 28.6, 6.6, 5.6, 0.7, 0, TAU);
  ctx.fill();
  ctx.fillStyle = COAT_DEEP;
  ctx.beginPath();
  ctx.ellipse(41, 27.6, 1.5, 2.2, 0.5, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#e0b23f';
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(40.4, 35.2, 4.3, -0.5, Math.PI + 0.3);
  ctx.stroke();
  if (look.detail) {
    ctx.strokeStyle = '#fbe7a0';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.arc(40.4, 35.2, 4.3, 0.1, 1.1);
    ctx.stroke();
  }
  // Ear, behind the near horn.
  ctx.fillStyle = '#101014';
  ctx.beginPath();
  ctx.moveTo(-5, -4);
  ctx.quadraticCurveTo(-17, -6, -20, 2);
  ctx.quadraticCurveTo(-12, 5, -4, 2);
  ctx.closePath();
  ctx.fill();
  // Eye: red, under a heavy brow. It glows more as the chase gets worse.
  const pulse = 0.75 + 0.25 * Math.sin(timeMs / 140);
  if (look.detail && look.menace > 0.05) {
    ctx.fillStyle = `rgba(255,70,40,${0.28 * look.menace * pulse})`;
    ctx.beginPath();
    ctx.arc(14.4, 6.6, 6.5, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = '#ff4a2e';
  ctx.beginPath();
  ctx.ellipse(14.4, 6.6, 2.9, 2.1, 0.75, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ffd9a0';
  ctx.beginPath();
  ctx.arc(15.2, 6, 0.8, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = COAT_DEEP;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(9.4, 2.2);
  ctx.lineTo(18.6, 5.8);
  ctx.stroke();
  // Near horn.
  horn(ctx, HORN, HORN_SHADE, look.detail);
}

function tail(ctx: Ctx, pose: BullPose, detail: boolean): void {
  const raised = pose.tail;
  const sway = pose.sway * 5;
  const base: Point = [-75, -80];
  const mid: Point = [lerp(-86, -92, raised) + sway * 0.4, lerp(-62, -96, raised)];
  const tip: Point = [lerp(-84, -98, raised) + sway, lerp(-30, -122, raised) + Math.abs(sway) * 0.4];
  ctx.strokeStyle = COAT_DEEP;
  ctx.lineCap = 'round';
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(base[0], base[1]);
  ctx.quadraticCurveTo(mid[0], mid[1], tip[0], tip[1]);
  ctx.stroke();
  // Tuft.
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  const flare = detail ? [-0.5, 0, 0.5] : [0];
  for (const f of flare) {
    ctx.moveTo(tip[0], tip[1]);
    ctx.lineTo(tip[0] + (tip[0] - mid[0]) * 0.35 + f * 6, tip[1] + (tip[1] - mid[1]) * 0.35 + Math.abs(f) * 2);
  }
  ctx.stroke();
}

/**
 * Draws the bull, feet on `groundY`. Returns the position of the nostril on screen, for the
 * breath, and of each hoof, for the dust.
 */
export function drawBull(ctx: Ctx, x: number, groundY: number, size: number, pose: BullPose, look: BullLook, timeMs: number): { nostril: Point; hoof: readonly Point[] } {
  const rig = bullRig(pose);
  const scale = size / FIGURE_UNITS;
  ctx.save();
  ctx.translate(x, groundY);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';

  // Far legs behind the body.
  legShape(ctx, rig, pose, 0, look);
  legShape(ctx, rig, pose, 2, look);

  ctx.save();
  ctx.translate(PIVOT[0], PIVOT[1] + rig.bodyY);
  ctx.rotate(pose.pitch);
  ctx.translate(-PIVOT[0], -PIVOT[1]);
  tail(ctx, pose, look.detail);

  ctx.fillStyle = COAT;
  bodyPath(ctx);
  ctx.fill();
  if (look.detail) {
    ctx.save();
    bodyPath(ctx);
    ctx.clip();
    // Shadow under the belly and behind the shoulder.
    ctx.fillStyle = COAT_DEEP;
    ctx.beginPath();
    ctx.ellipse(-6, -34, 62, 13, -0.05, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(8, -62, 13, 26, 0.25, 0, TAU);
    ctx.fill();
    // Lit masses: the shoulder, the haunch, the hump of the withers.
    ctx.fillStyle = COAT_LIT;
    ctx.beginPath();
    ctx.ellipse(42, -72, 21, 27, 0.2, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-54, -66, 19, 21, -0.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#30303c';
    ctx.beginPath();
    ctx.ellipse(40, -98, 26, 9, 0.12, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-44, -86, 26, 5, 0.06, 0, TAU);
    ctx.fill();
    // Sheen along the back: what makes the black body stand out from the forest.
    const sheen = mix(SHEEN_DAY, SHEEN_DUSK, look.dusk);
    ctx.lineCap = 'round';
    ctx.strokeStyle = css(sheen, 0.3);
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(-70, -86);
    ctx.bezierCurveTo(-56, -93, -30, -89, -8, -89);
    ctx.bezierCurveTo(8, -89, 14, -106, 34, -106.5);
    ctx.bezierCurveTo(50, -106.5, 62, -100, 70, -89);
    ctx.stroke();
    ctx.strokeStyle = css(sheen, 0.9);
    ctx.lineWidth = 3.4;
    ctx.stroke();
    ctx.restore();
    // Muscle lines: shoulder blade, haunch, ribs.
    ctx.strokeStyle = 'rgba(70,70,88,0.7)';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(24, -96);
    ctx.quadraticCurveTo(22, -70, 40, -48);
    ctx.moveTo(-40, -84);
    ctx.quadraticCurveTo(-34, -64, -44, -48);
    ctx.moveTo(60, -92);
    ctx.quadraticCurveTo(54, -74, 60, -56);
    ctx.stroke();
  } else {
    // Light mode: one sheen stroke is enough to keep the body readable.
    ctx.strokeStyle = css(mix(SHEEN_DAY, SHEEN_DUSK, look.dusk), 0.85);
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-68, -87);
    ctx.bezierCurveTo(-56, -92, -30, -88, -8, -88);
    ctx.bezierCurveTo(8, -88, 14, -105, 34, -105.5);
    ctx.bezierCurveTo(50, -105.5, 60, -100, 68, -90);
    ctx.stroke();
  }

  // Head, hanging from the neck.
  ctx.save();
  ctx.translate(NECK[0], NECK[1]);
  ctx.rotate(pose.head);
  headShape(ctx, look, timeMs);
  ctx.restore();
  ctx.restore();

  // Near legs over the body.
  legShape(ctx, rig, pose, 1, look);
  legShape(ctx, rig, pose, 3, look);
  ctx.restore();

  const toScreen = (p: Point): Point => [x + p[0] * scale, groundY + p[1] * scale];
  return { nostril: toScreen(rig.nostril), hoof: rig.hoof.map(toScreen) };
}
