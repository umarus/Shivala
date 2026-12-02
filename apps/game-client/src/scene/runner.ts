import { FIGURE_UNITS, DEG, LIGHT, TAU, clamp01, lerp, limb, loop, smooth, swing, turn } from './kit.js';
import type { Ctx, Point, Tones } from './kit.js';

/**
 * The runner: an adult with real proportions (about seven and a half heads), jointed at the
 * shoulder, elbow, hip, knee and ankle, drawn with canvas primitives only. An original figure
 * made for this game. Local space: 100 units tall, feet on y = 0, y down, facing right.
 *
 * `runPose` is a running cycle with its four moments: contact, support, push-off, flight.
 * The arms swing against the legs; the chest and the pack rock a little.
 */

// Lengths, in hundredths of the height of the figure.
const THIGH = 24.5;
const SHIN = 23.5;
const ANKLE = 3.5; // ankle above the sole
const HEEL = 3.6;
const TOE = 9.8;
const TORSO = 30.5; // hip to shoulder
const UPPER_ARM = 16.5;
const FOREARM = 14.5;
const HEAD = FIGURE_UNITS / 7.5; // height of the head

export interface RunnerPose {
  /** Chest, radians from the vertical, positive leaning forward. */
  readonly lean: number;
  /** [near, far] thigh angle from the vertical, positive forward. */
  readonly thigh: Point;
  /** [near, far] knee flexion, positive folds the shin back. */
  readonly knee: Point;
  /** [near, far] pitch of the sole, positive toe down. */
  readonly foot: Point;
  /** [near, far] upper arm relative to the chest, positive forward. */
  readonly shoulder: Point;
  /** [near, far] elbow flexion, positive brings the hand forward. */
  readonly elbow: Point;
  /** Height of the lowest foot above the ground (flight). */
  readonly lift: number;
  /** Height of the hip when it is not the feet that carry it (sitting); `null` otherwise. */
  readonly hip: number | null;
  /** Head: nod (positive looks down) and how far it is turned back, 0 to 1. */
  readonly nod: number;
  readonly lookBack: number;
  /** Rocking of the pack on the back. */
  readonly pack: number;
}

const pair = (a: Point, b: Point, k: number): Point => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];

export function blendPose(a: RunnerPose, b: RunnerPose, k: number): RunnerPose {
  return {
    lean: lerp(a.lean, b.lean, k),
    thigh: pair(a.thigh, b.thigh, k),
    knee: pair(a.knee, b.knee, k),
    foot: pair(a.foot, b.foot, k),
    shoulder: pair(a.shoulder, b.shoulder, k),
    elbow: pair(a.elbow, b.elbow, k),
    lift: lerp(a.lift, b.lift, k),
    hip: a.hip === null && b.hip === null ? null : lerp(a.hip ?? b.hip ?? 0, b.hip ?? a.hip ?? 0, k),
    nod: lerp(a.nod, b.nod, k),
    lookBack: lerp(a.lookBack, b.lookBack, k),
    pack: lerp(a.pack, b.pack, k),
  };
}

// One leg over a cycle, phase 0 = this foot lands. Degrees.
const THIGH_KEYS: readonly Point[] = [[0, 28], [0.1, 6], [0.22, -24], [0.34, -20], [0.5, 18], [0.66, 56], [0.84, 48]];
const KNEE_KEYS: readonly Point[] = [[0, 14], [0.1, 34], [0.22, 14], [0.36, 84], [0.5, 112], [0.66, 84], [0.84, 30], [0.94, 14]];
const FOOT_KEYS: readonly Point[] = [[0, -6], [0.08, 0], [0.16, 8], [0.22, 48], [0.34, 62], [0.5, 40], [0.7, 10], [0.9, -8]];
/** Share of the cycle each foot spends on the ground. */
export const STANCE = 0.22;

/** Running cycle. `phase` in cycles (two steps each); `effort` 0 to 1 opens the stride. */
export function runPose(phase: number, effort: number): RunnerPose {
  const reach = 1 + 0.33 * clamp01(effort);
  const leg = (p: number): readonly [number, number, number] => [
    (12 + (loop(THIGH_KEYS, p) - 12) * reach) * DEG,
    loop(KNEE_KEYS, p) * DEG,
    loop(FOOT_KEYS, p) * DEG,
  ];
  const near = leg(phase);
  const far = leg(phase + 0.5);
  const arm = (p: number): Point => [(-8 + 42 * reach * Math.sin(TAU * (p + 0.02))) * DEG, (88 + 18 * Math.sin(TAU * p)) * DEG];
  const nearArm = arm(phase);
  const farArm = arm(phase + 0.5);
  // Flight: between the push-off of one foot and the landing of the other.
  const half = ((phase % 0.5) + 0.5) % 0.5;
  const flight = half > STANCE ? Math.sin(((half - STANCE) / (0.5 - STANCE)) * Math.PI) : 0;
  return {
    lean: (11 + 6 * clamp01(effort) + 1.5 * Math.sin(TAU * 2 * phase + 0.6)) * DEG,
    thigh: [near[0], far[0]],
    knee: [near[1], far[1]],
    foot: [near[2], far[2]],
    shoulder: [nearArm[0], farArm[0]],
    elbow: [nearArm[1], farArm[1]],
    lift: flight * (2.6 + 1.2 * clamp01(effort)),
    hip: null,
    nod: 0,
    lookBack: 0,
    pack: Math.sin(TAU * 2 * phase - 0.9),
  };
}

/** Standing, breathing. */
export function standPose(timeMs: number): RunnerPose {
  const breath = Math.sin(timeMs / 520);
  return {
    lean: (1.5 + 0.6 * breath) * DEG,
    thigh: [4 * DEG, -5 * DEG],
    knee: [5 * DEG, 4 * DEG],
    foot: [0, 0],
    shoulder: [(3 + breath) * DEG, (-6 - breath) * DEG],
    elbow: [14 * DEG, 12 * DEG],
    lift: 0,
    hip: null,
    nod: 0,
    lookBack: 0,
    pack: breath * 0.2,
  };
}

const WARMUP_LOOP_MS = 9_000;

/**
 * Waiting for the bets: he warms up, jogging on the spot, then stops and looks behind him,
 * where the bull is scraping the ground.
 */
export function warmupPose(timeMs: number): RunnerPose {
  const t = ((timeMs % WARMUP_LOOP_MS) + WARMUP_LOOP_MS) % WARMUP_LOOP_MS;
  const stand = standPose(timeMs);
  const jog = runPose((timeMs / 1_000) * 1.45, 0);
  // Jogging from 0 to 5 s, standing from 5.4 s to 8.6 s, looking back from 5.8 s to 8 s.
  const jogging = 1 - smooth((t - 5_000) / 400) + smooth((t - 8_600) / 400);
  const looking = smooth((t - 5_700) / 260) - smooth((t - 7_900) / 260);
  const pose = blendPose(stand, { ...jog, lean: 4 * DEG, lift: jog.lift * 0.5 }, 0.44 * jogging);
  return {
    ...pose,
    lean: pose.lean - 5 * DEG * looking,
    shoulder: [pose.shoulder[0] - 10 * DEG * looking, pose.shoulder[1] + 14 * DEG * looking],
    lookBack: looking,
  };
}

/** A voided round: he has stopped, hands low, calm. */
export function haltPose(timeMs: number): RunnerPose {
  const stand = standPose(timeMs);
  return { ...stand, lean: stand.lean + 3 * DEG, elbow: [22 * DEG, 18 * DEG], lookBack: 0 };
}

/** Rolled up in the tumble. */
const TUCK: RunnerPose = {
  lean: 38 * DEG,
  thigh: [112 * DEG, 96 * DEG],
  knee: [118 * DEG, 104 * DEG],
  foot: [20 * DEG, 24 * DEG],
  shoulder: [44 * DEG, 30 * DEG],
  elbow: [96 * DEG, 84 * DEG],
  lift: 0,
  hip: 15,
  nod: 0.5,
  lookBack: 0,
  pack: 0,
};

/** Sitting on the trail after the tumble, unhurt, catching his breath and looking back at the bull. */
export function sitPose(timeMs: number): RunnerPose {
  const breath = Math.sin(timeMs / 380);
  return {
    lean: (-13 + 1.6 * breath) * DEG,
    thigh: [115 * DEG, 101 * DEG],
    knee: [61 * DEG, 29 * DEG],
    foot: [-4 * DEG, 0],
    shoulder: [(64 + breath) * DEG, (52 + breath) * DEG],
    elbow: [26 * DEG, 30 * DEG],
    lift: 0,
    hip: 7,
    nod: 0.05,
    lookBack: 1,
    pack: 0,
  };
}

/** Where the tumble starts and ends, in milliseconds after the round stopped on this screen. */
export const IMPACT_MS = 300;
export const TUMBLE_MS = 820;

export interface Tumble {
  readonly pose: RunnerPose;
  /** Whole-body rotation (radians, forward), forward travel and hop (local units). */
  readonly roll: number;
  readonly travel: number;
  readonly hop: number;
  /** 0 before the bull reaches him, 1 once he sits. */
  readonly done: number;
}

/** Distance (local units) the runner is pushed forward by the tumble. */
export const TUMBLE_TRAVEL = 74;

/**
 * End of the round: the bull reaches him, he is shoved, rolls once in the dust and ends up
 * sitting on the trail. No blood, no wound: a tumble.
 */
export function tumbleAt(stoppedForMs: number, runPhase: number, effort: number): Tumble {
  if (stoppedForMs < IMPACT_MS) {
    return { pose: runPose(runPhase, effort), roll: 0, travel: 0, hop: 0, done: 0 };
  }
  const u = clamp01((stoppedForMs - IMPACT_MS) / TUMBLE_MS);
  const eased = 1 - (1 - u) * (1 - u);
  const tucked = blendPose(runPose(runPhase, effort), TUCK, smooth(u * 5));
  const sitting = smooth((u - 0.78) / 0.22);
  return {
    pose: blendPose(tucked, sitPose(stoppedForMs), sitting),
    roll: TAU * eased,
    travel: TUMBLE_TRAVEL * eased,
    hop: Math.sin(Math.min(1, u * 1.6) * Math.PI) * 9,
    done: u,
  };
}

// ---------------------------------------------------------------------------
// Skeleton
// ---------------------------------------------------------------------------

export interface RunnerRig {
  readonly hip: Point;
  readonly shoulder: Point;
  readonly head: Point;
  readonly knee: readonly [Point, Point];
  readonly ankle: readonly [Point, Point];
  readonly heel: readonly [Point, Point];
  readonly toe: readonly [Point, Point];
  readonly elbow: readonly [Point, Point];
  readonly hand: readonly [Point, Point];
}

/** Joints of a pose, in local units (origin on the ground under the hip, y down). */
export function runnerRig(pose: RunnerPose): RunnerRig {
  const leg = (i: 0 | 1): { knee: Point; ankle: Point; heel: Point; toe: Point } => {
    const knee = swing([0, 0], pose.thigh[i], THIGH);
    const ankle = swing(knee, pose.thigh[i] - pose.knee[i], SHIN);
    return { knee, ankle, heel: turn(ankle, [-HEEL, ANKLE], pose.foot[i]), toe: turn(ankle, [TOE, ANKLE], pose.foot[i]) };
  };
  const legs = [leg(0), leg(1)] as const;
  const lowest = Math.max(legs[0].heel[1], legs[0].toe[1], legs[1].heel[1], legs[1].toe[1]);
  const hipY = pose.hip === null ? -(lowest + pose.lift) : -pose.hip;
  const at = (p: Point): Point => [p[0], p[1] + hipY];
  const hip: Point = [0, hipY];
  const shoulder: Point = [hip[0] + Math.sin(pose.lean) * TORSO, hip[1] - Math.cos(pose.lean) * TORSO];
  const neck = pose.lean * 0.55;
  const head: Point = [shoulder[0] + Math.sin(neck) * (HEAD * 0.86) + 1.2, shoulder[1] - Math.cos(neck) * (HEAD * 0.86)];
  const arm = (i: 0 | 1): { elbow: Point; hand: Point } => {
    const angle = pose.shoulder[i] + pose.lean * 0.5;
    const elbow = swing(shoulder, angle, UPPER_ARM);
    return { elbow, hand: swing(elbow, angle + pose.elbow[i], FOREARM) };
  };
  const arms = [arm(0), arm(1)] as const;
  return {
    hip,
    shoulder,
    head,
    knee: [at(legs[0].knee), at(legs[1].knee)],
    ankle: [at(legs[0].ankle), at(legs[1].ankle)],
    heel: [at(legs[0].heel), at(legs[1].heel)],
    toe: [at(legs[0].toe), at(legs[1].toe)],
    elbow: [arms[0].elbow, arms[1].elbow],
    hand: [arms[0].hand, arms[1].hand],
  };
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

const SKIN: Tones = { dark: '#63391f', base: '#8a5a3c', light: '#b07a54' };
const SKIN_FAR: Tones = { dark: '#4f2d19', base: '#6b422a', light: '#6b422a' };
const SHIRT: Tones = { dark: '#bfb39a', base: '#ece4d0', light: '#fffdf4' };
const SHIRT_FAR: Tones = { dark: '#a39880', base: '#b9ae96', light: '#b9ae96' };
const SHORTS: Tones = { dark: '#57532f', base: '#7d7848', light: '#9c9663' };
const SHORTS_FAR: Tones = { dark: '#45421f', base: '#5c5833', light: '#5c5833' };
const PACK: Tones = { dark: '#84301d', base: '#b5482f', light: '#d4694a' };
/** Sports helmet: a vivid yellow-green, the accent of the interface, readable on the forest. */
const HELMET: Tones = { dark: '#93a81c', base: '#cde03a', light: '#f3f9a4' };
const HELMET_VENT = '#39420f';
const STRAP = '#23262b';
const SHOE = '#26262c';
const SHOE_FAR = '#19191d';
const SOLE = '#d9d2c2';
const HAIR = '#1d1410';

export interface RunnerLook {
  /** Shading and small details; false in the light mode. */
  readonly detail: boolean;
}

function shoe(ctx: Ctx, ankle: Point, pitch: number, color: string, detail: boolean): void {
  ctx.save();
  ctx.translate(ankle[0], ankle[1]);
  ctx.rotate(pitch);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-HEEL - 0.4, ANKLE - 0.6);
  ctx.quadraticCurveTo(-HEEL - 0.8, -2.4, -1.6, -2.6);
  ctx.lineTo(2.4, -2.2);
  ctx.quadraticCurveTo(6, 0.2, TOE - 1, 0.6);
  ctx.quadraticCurveTo(TOE + 1.2, 1.6, TOE, ANKLE - 0.6);
  ctx.closePath();
  ctx.fill();
  if (detail) {
    ctx.fillStyle = SOLE;
    ctx.fillRect(-HEEL - 0.4, ANKLE - 1.3, HEEL + TOE + 0.4, 1.3);
  }
  ctx.restore();
}

function leg(ctx: Ctx, rig: RunnerRig, pose: RunnerPose, i: 0 | 1, detail: boolean): void {
  const far = i === 1;
  const skin = far ? SKIN_FAR : SKIN;
  const shorts = far ? SHORTS_FAR : SHORTS;
  const hip = rig.hip;
  const knee = rig.knee[i];
  const ankle = rig.ankle[i];
  // Calf, then thigh, then the leg of the shorts over two thirds of the thigh.
  limb(ctx, knee, 3.6, ankle, 2.2, skin, detail && !far);
  if (detail && !far) {
    // Calf muscle: a bulge behind the upper shin.
    const cx = lerp(knee[0], ankle[0], 0.32);
    const cy = lerp(knee[1], ankle[1], 0.32);
    const back = Math.atan2(ankle[1] - knee[1], ankle[0] - knee[0]) + Math.PI / 2;
    ctx.fillStyle = skin.dark;
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(back) * 1.5, cy + Math.sin(back) * 1.5, 5.2, 2.6, back - Math.PI / 2, 0, TAU);
    ctx.fill();
  }
  limb(ctx, hip, 5.6, knee, 3.9, skin, detail && !far);
  const hem: Point = [lerp(hip[0], knee[0], 0.62), lerp(hip[1], knee[1], 0.62)];
  limb(ctx, hip, 6.6, hem, 5.6, shorts, detail && !far);
  shoe(ctx, ankle, pose.foot[i], far ? SHOE_FAR : SHOE, detail && !far);
}

function arm(ctx: Ctx, rig: RunnerRig, i: 0 | 1, detail: boolean): void {
  const far = i === 1;
  const skin = far ? SKIN_FAR : SKIN;
  const shoulder: Point = far ? [rig.shoulder[0] + 1.2, rig.shoulder[1] + 0.6] : [rig.shoulder[0] - 0.6, rig.shoulder[1] + 1.4];
  const elbow = rig.elbow[i];
  const hand = rig.hand[i];
  limb(ctx, elbow, 2.7, hand, 2, skin, detail && !far);
  limb(ctx, shoulder, 3.6, elbow, 2.8, skin, detail && !far);
  // Short sleeve.
  const cuff: Point = [lerp(shoulder[0], elbow[0], 0.56), lerp(shoulder[1], elbow[1], 0.56)];
  limb(ctx, shoulder, 4.3, cuff, 3.7, far ? SHIRT_FAR : SHIRT, detail && !far);
  // Loose fist.
  ctx.fillStyle = far ? skin.base : SKIN.base;
  ctx.beginPath();
  ctx.arc(hand[0], hand[1], 2.5, 0, TAU);
  ctx.fill();
}

function torso(ctx: Ctx, rig: RunnerRig, pose: RunnerPose, detail: boolean): void {
  ctx.save();
  ctx.translate(rig.hip[0], rig.hip[1]);
  ctx.rotate(pose.lean);

  // Pack on the back: it rocks a beat behind the chest.
  ctx.save();
  ctx.translate(-7, -27);
  ctx.rotate(-0.1 - pose.pack * 0.045);
  ctx.translate(0, pose.pack * 0.8);
  const packShape = (inset: number): void => {
    ctx.beginPath();
    ctx.moveTo(-9 + inset, 2);
    ctx.quadraticCurveTo(-10.5 + inset, 12, -8.5 + inset, 21 - inset);
    ctx.quadraticCurveTo(-4, 23.5 - inset, 1.5, 21 - inset);
    ctx.lineTo(2, 1 + inset);
    ctx.quadraticCurveTo(-3, -2.5 + inset, -9 + inset, 2);
    ctx.closePath();
    ctx.fill();
  };
  ctx.fillStyle = detail ? PACK.dark : PACK.base;
  packShape(0);
  if (detail) {
    ctx.fillStyle = PACK.base;
    ctx.save();
    ctx.translate(LIGHT[0] * 1.6, LIGHT[1] * 1.6);
    packShape(1.3);
    ctx.restore();
    // Front pocket and its flap.
    ctx.fillStyle = PACK.dark;
    ctx.beginPath();
    ctx.moveTo(-8.2, 11);
    ctx.quadraticCurveTo(-9, 16, -7.4, 19.4);
    ctx.lineTo(-3, 19.8);
    ctx.lineTo(-3, 10.6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PACK.light;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-7, 1.6);
    ctx.quadraticCurveTo(-3, -0.8, 1.2, 1.6);
    ctx.stroke();
  }
  ctx.restore();

  // Hips: the shorts.
  ctx.fillStyle = SHORTS.base;
  ctx.beginPath();
  ctx.moveTo(-6.4, -9);
  ctx.lineTo(6.6, -9);
  ctx.quadraticCurveTo(8, -2, 6, 4.5);
  ctx.lineTo(-5.6, 4.5);
  ctx.quadraticCurveTo(-8, -2, -6.4, -9);
  ctx.closePath();
  ctx.fill();

  // Chest: back on the left, chest on the right.
  const chest = (): void => {
    ctx.beginPath();
    ctx.moveTo(-6.6, -6.4);
    ctx.bezierCurveTo(-7.6, -14, -9.4, -22, -7.2, -28.6);
    ctx.quadraticCurveTo(-5.4, -32.4, -1.6, -33);
    ctx.lineTo(3, -32.4);
    ctx.bezierCurveTo(7.4, -30, 8.8, -24, 8, -19);
    ctx.bezierCurveTo(7.4, -14, 6.6, -10, 6.9, -6);
    ctx.quadraticCurveTo(0, -4.4, -6.6, -6.4);
    ctx.closePath();
  };
  ctx.fillStyle = detail ? SHIRT.dark : SHIRT.base;
  chest();
  ctx.fill();
  if (detail) {
    ctx.save();
    chest();
    ctx.clip();
    ctx.fillStyle = SHIRT.base;
    ctx.beginPath();
    ctx.ellipse(3.2, -21, 7.6, 17, 0.08, 0, TAU);
    ctx.fill();
    ctx.fillStyle = SHIRT.light;
    ctx.beginPath();
    ctx.ellipse(5.6, -24.5, 2.6, 7.5, 0.1, 0, TAU);
    ctx.fill();
    ctx.restore();
    // Strap of the pack over the shoulder and under the arm.
    ctx.strokeStyle = PACK.dark;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-5.6, -31.6);
    ctx.quadraticCurveTo(3.6, -31, 2.6, -22);
    ctx.quadraticCurveTo(1.6, -15, -6.4, -12.4);
    ctx.stroke();
    // Belt line.
    ctx.strokeStyle = SHORTS.dark;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-6.4, -7.6);
    ctx.quadraticCurveTo(0, -5.8, 6.7, -7.4);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * A modern sports helmet (cycling or trail): a ribbed shell with vents, drawn out towards the
 * back, and a strap under the chin. No logo, no brand. In head units, centred on the skull.
 */
function helmet(ctx: Ctx, detail: boolean): void {
  const shell = (): void => {
    ctx.beginPath();
    ctx.moveTo(6.5, -3.1);
    ctx.bezierCurveTo(6.8, -7.8, 3, -10.8, -1.8, -10.8); // brow to crown
    ctx.bezierCurveTo(-6.4, -10.8, -9.8, -8.2, -11.4, -4.2); // crown to the tail
    ctx.quadraticCurveTo(-11.9, -2.2, -10.2, -1.5);
    ctx.bezierCurveTo(-8.2, -1.2, -6.8, -1.9, -5.6, -2.6); // under the tail, to the nape
    ctx.quadraticCurveTo(0.2, -3.9, 6.5, -3.1); // rim, over the ear
    ctx.closePath();
  };
  // Straps: a Y around the ear, then under the chin.
  ctx.strokeStyle = STRAP;
  ctx.lineWidth = 0.75;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(2.4, -3.4);
  ctx.lineTo(0.9, 2.9);
  ctx.lineTo(-3.4, -3);
  ctx.moveTo(0.9, 2.9);
  ctx.quadraticCurveTo(1.6, 5.6, 3.4, 7.3);
  ctx.stroke();
  ctx.fillStyle = detail ? HELMET.dark : HELMET.base;
  shell();
  ctx.fill();
  if (detail) {
    // The lit side of the shell, shifted towards the light; the rim stays in shade.
    ctx.fillStyle = HELMET.base;
    ctx.beginPath();
    ctx.moveTo(6.2, -4.1);
    ctx.bezierCurveTo(6.4, -7.8, 2.9, -10.5, -1.8, -10.5);
    ctx.bezierCurveTo(-6.2, -10.5, -9.4, -8.1, -10.9, -4.6);
    ctx.bezierCurveTo(-6, -4.2, 0, -5.2, 6.2, -4.1);
    ctx.closePath();
    ctx.fill();
  }
  // Vents: three long openings raked towards the back, between the ribs.
  ctx.fillStyle = HELMET_VENT;
  ctx.beginPath();
  for (const dx of [0, -4.1, -8]) {
    ctx.moveTo(3.5 + dx, -8.3);
    ctx.quadraticCurveTo(1.3 + dx, -9.1, -1.7 + dx, -5.5);
    ctx.quadraticCurveTo(1.7 + dx, -6.3, 3.5 + dx, -8.3);
  }
  ctx.fill();
  if (detail) {
    // A gleam on the crown and on the front rib; the buckle of the strap.
    ctx.strokeStyle = HELMET.light;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(4.9, -7.6);
    ctx.quadraticCurveTo(3.4, -9.7, 0.4, -10.1);
    ctx.moveTo(-3, -10.2);
    ctx.quadraticCurveTo(-5.4, -10, -7.2, -8.8);
    ctx.stroke();
    ctx.fillStyle = '#c9ccd2';
    ctx.fillRect(0.4, 3.2, 1.3, 1);
  }
}

function head(ctx: Ctx, rig: RunnerRig, pose: RunnerPose, look: RunnerLook): void {
  // Neck first, from the shoulders.
  limb(ctx, [rig.shoulder[0] + 0.6, rig.shoulder[1] - 1], 2.7, [rig.head[0] - 0.8, rig.head[1] + 3.5], 2.6, SKIN, false);
  ctx.save();
  ctx.translate(rig.head[0], rig.head[1]);
  ctx.rotate(pose.lean * 0.35 + pose.nod * 0.5);
  // Turned back: the profile flips once the head is half-way round.
  const turnBack = pose.lookBack > 0.5;
  if (turnBack) ctx.scale(-1, 1);
  const squeeze = Math.abs(1 - 2 * pose.lookBack);
  ctx.scale(0.45 + 0.55 * squeeze, 1);

  // Skull and face, in profile.
  ctx.fillStyle = SKIN.base;
  ctx.beginPath();
  ctx.ellipse(-0.4, -0.6, 5.7, 6.3, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(1.5, -5.4);
  ctx.quadraticCurveTo(5.2, -4.4, 5.6, -1.2); // brow
  ctx.lineTo(7.4, 1.5); // nose
  ctx.lineTo(5.5, 2.3);
  ctx.lineTo(5.9, 4.2); // lips
  ctx.quadraticCurveTo(5.4, 6.6, 3, 7); // chin
  ctx.quadraticCurveTo(-0.6, 6.4, -2.2, 3.4);
  ctx.closePath();
  ctx.fill();
  if (look.detail) {
    // Shadow under the rim of the helmet and on the nape.
    ctx.fillStyle = 'rgba(60,32,16,0.35)';
    ctx.beginPath();
    ctx.ellipse(-3.2, 1.4, 2.6, 4.8, 0.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = SKIN.light;
    ctx.beginPath();
    ctx.ellipse(4.3, 1.5, 1.2, 1.7, 0, 0, TAU);
    ctx.fill();
  }
  // Short beard along the jaw, and the hair on the nape.
  ctx.fillStyle = HAIR;
  ctx.beginPath();
  ctx.moveTo(-1.6, 0.6);
  ctx.quadraticCurveTo(-1.4, 5.2, 2.4, 7.5);
  ctx.quadraticCurveTo(5.2, 7.9, 6, 5.2);
  ctx.lineTo(5.2, 4.3);
  ctx.quadraticCurveTo(3, 4.6, 1.6, 2.6);
  ctx.quadraticCurveTo(0.6, 0.6, -0.2, 0);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-6, -0.4);
  ctx.quadraticCurveTo(-6, 3.4, -3.2, 4.2);
  ctx.quadraticCurveTo(-2.4, 1.2, -1.6, -0.6);
  ctx.closePath();
  ctx.fill();
  // Ear, eye and brow.
  ctx.fillStyle = SKIN.dark;
  ctx.beginPath();
  ctx.ellipse(-0.9, 0.2, 1.2, 1.9, 0.15, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#140d09';
  ctx.beginPath();
  ctx.ellipse(3.9, -0.6, 0.75, 0.6, 0, 0, TAU);
  ctx.fill();
  if (look.detail) {
    ctx.strokeStyle = HAIR;
    ctx.lineWidth = 0.7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(2.9, -1.9);
    ctx.lineTo(5, -1.7);
    ctx.stroke();
  }
  helmet(ctx, look.detail);
  ctx.restore();
}

/** Draws the runner: far limbs first, then pack and chest, head, near limbs. */
export function drawRunner(ctx: Ctx, x: number, groundY: number, size: number, pose: RunnerPose, look: RunnerLook, roll = 0, hop = 0): RunnerRig {
  const rig = runnerRig(pose);
  const scale = size / FIGURE_UNITS;
  ctx.save();
  ctx.translate(x, groundY);
  ctx.scale(scale, scale);
  if (roll !== 0 || hop !== 0) {
    // The tumble turns the whole body around its middle, and never through the ground.
    const pivot: Point = [0, rig.hip[1] - 6];
    const joints: readonly Point[] = [rig.head, rig.shoulder, rig.hip, ...rig.knee, ...rig.toe, ...rig.heel, ...rig.elbow, ...rig.hand];
    let lowest = -Infinity;
    for (const joint of joints) lowest = Math.max(lowest, turn(pivot, [joint[0] - pivot[0], joint[1] - pivot[1]], roll)[1]);
    // Joints are centres: leave the thickness of a limb, except at the very start and end, on his feet.
    const margin = 6 * Math.min(1, roll, Math.max(0, TAU - roll));
    ctx.translate(0, pivot[1] - hop - Math.max(0, lowest + margin));
    ctx.rotate(roll);
    ctx.translate(0, -pivot[1]);
  }
  ctx.lineJoin = 'round';
  arm(ctx, rig, 1, look.detail);
  leg(ctx, rig, pose, 1, look.detail);
  torso(ctx, rig, pose, look.detail);
  head(ctx, rig, pose, look);
  leg(ctx, rig, pose, 0, look.detail);
  arm(ctx, rig, 0, look.detail);
  ctx.restore();
  return rig;
}
