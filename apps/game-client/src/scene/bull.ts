import { FIGURE_UNITS, DEG, TAU, clamp01, css, lerp, mix, rgb, smooth, swing, turn } from './kit.js';
import type { Ctx, Point, Rgb } from './kit.js';

/**
 * The only pursuer of the game: a black fighting bull, seen in profile and drawn like the
 * animal, not like a sign of it. Heavy hump of muscle over the neck and the withers, a back
 * that slopes down to a narrower croup, deep chest, dewlap, belly tucked up towards the flank;
 * legs with their real joints (elbow, knee, fetlock, cloven hoof in front; stifle, angular
 * hock, cannon, hoof behind); broad forehead, pale wet muzzle, small dark eye, lyre horns.
 *
 * It is black but never a blot: the light comes from the upper right and models the volume
 * with soft bluish sheens on the hump, the shoulder, the ribs and the croup.
 *
 * The legs are driven by their hooves: a pose says where each hoof is, and the joints follow
 * (inverse kinematics). A hoof on the ground is therefore exactly on the ground, and in the
 * gallop it travels backwards at the speed of the trail: it cannot slide.
 *
 * An original figure drawn with canvas primitives. Local space: withers 100 units above the
 * ground, y down, facing right, origin on the ground under the middle of the body.
 */

export interface BullPose {
  /**
   * Each hoof, [hind far, hind near, fore far, fore near]: how far forward of where it rests
   * when the bull stands square, and how high above the ground (0: on the ground).
   */
  readonly hoof: readonly Point[];
  /** How far the body is lowered from its standing height (gallop, braking). */
  readonly drop: number;
  /** Pitch of the body (positive: front down). */
  readonly pitch: number;
  /** Spine: positive rounds the back and tucks the croup under (gathered), negative hollows it. */
  readonly flex: number;
  /** Neck: positive lowers it. Head: positive tucks the muzzle in. */
  readonly neck: number;
  readonly head: number;
  /** Tail: 0 hanging, 1 raised in the charge; amplitude and phase of the wave that runs along it. */
  readonly tail: number;
  readonly sway: number;
  readonly whip: number;
  /** Ears: 0 at rest, 1 laid back. */
  readonly ear: number;
}

/** Order of the legs everywhere in this file. */
export const LEGS = ['hind-far', 'hind-near', 'fore-far', 'fore-near'] as const;

/** Moment of the stride when each hoof lands: hind, hind, fore, fore — four beats, then the flight. */
export const FOOTFALL = [0, 0.1, 0.38, 0.5] as const;
/** Share of the stride each hoof spends on the ground. */
export const BULL_STANCE = 0.25;
/** Distance a hoof travels on the ground during its stance, in body units: bounds and default. */
export const SWEEP_MIN = 52;
export const SWEEP_MAX = 84;
export const SWEEP_DEFAULT = 70;

const hermite = (p0: number, p1: number, m0: number, m1: number, u: number): number => {
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * m1;
};

/** Where a hoof lands, ahead of its resting place, as a share of the sweep: hind hooves reach under the body. */
const LANDING = [0.6, 0.6, 0.55, 0.55] as const;

/**
 * Gallop of a heavy animal. `stride` in strides; `drive` 0 to 1 lowers the neck and deepens
 * the rocking; `sweep` is the ground a hoof covers during its stance (body units): the caller
 * derives it from the speed of the trail, so that the hooves do not slide.
 */
export function gallopPose(stride: number, drive: number, sweep: number = SWEEP_DEFAULT): BullPose {
  const d = clamp01(drive);
  const reach = Math.max(SWEEP_MIN, Math.min(SWEEP_MAX, sweep));
  const p = stride - Math.floor(stride);
  const hoof: Point[] = FOOTFALL.map((offset, i): Point => {
    const q = stride - offset - Math.floor(stride - offset);
    const front = reach * (LANDING[i] ?? 0.5);
    const back = front - reach;
    if (q < BULL_STANCE) return [front - reach * (q / BULL_STANCE), 0];
    // Swing: the hoof trails a little, folds up, reaches forward and comes back down to land.
    const u = (q - BULL_STANCE) / (1 - BULL_STANCE);
    const x = hermite(back, front, -reach * 0.55, -reach * 0.75, u);
    const peak = i < 2 ? 10 + 3 * d : 16 + 5 * d;
    // Quick lift, slow descent.
    const y = peak * Math.sin(Math.PI * Math.pow(u, 0.82)) ** 1.15;
    return [x, y];
  });
  return {
    hoof,
    // The body rides low, sinks when the forehand takes the weight and rises in the gathered flight.
    drop: 10 + 1.5 * d - (2.2 + 0.6 * d) * Math.cos(TAU * (p - 0.97)),
    pitch: (2.6 + 1.6 * d) * DEG * Math.sin(TAU * (p - 0.2)),
    flex: (5 + 2 * d) * DEG * Math.cos(TAU * (p - 0.88)),
    neck: (5 + 9 * d + 3 * Math.sin(TAU * (p - 0.3))) * DEG,
    head: (4 + 6 * d + 3 * Math.sin(TAU * (p - 0.42))) * DEG,
    tail: 0.9,
    sway: 0.7,
    whip: TAU * p,
    ear: 1,
  };
}

/** Standing and blowing after the charge: square on its four hooves, head up, tail hanging. */
export function standPose(timeMs: number): BullPose {
  const breath = Math.sin(timeMs / 300);
  // The tail flicks now and then.
  const flick = Math.max(0, Math.sin(timeMs / 900)) ** 6;
  return {
    hoof: [[-5, 0], [3, 0], [4, 0], [-4, 0]],
    drop: 0.6 + 0.5 * breath,
    pitch: 0,
    flex: 0,
    neck: (-4 + 1.5 * breath) * DEG,
    head: (-4 + 1.5 * breath) * DEG,
    tail: 0.04 + 0.3 * flick,
    sway: 0.18 + 0.8 * flick,
    whip: timeMs / 260,
    ear: 0.2 + 0.5 * Math.max(0, Math.sin(timeMs / 1_300)) ** 8,
  };
}

/** Length of one loop of the scraping, and the share of it spent scraping (two scrapes, then a pause). */
export const PAW_LOOP_MS = 2_600;
export const PAW_ACTIVE = 0.62;

/** Waiting for the bets, far behind: head low, scraping the ground with a fore hoof. */
export function pawPose(timeMs: number): BullPose {
  const stand = standPose(timeMs);
  const cycle = (((timeMs % PAW_LOOP_MS) + PAW_LOOP_MS) % PAW_LOOP_MS) / PAW_LOOP_MS;
  let paw: Point = [-4, 0];
  let effort = 0;
  if (cycle < PAW_ACTIVE) {
    // One scrape: the hoof is lifted and carried forward, set down, then dragged back on the ground.
    const s = ((cycle / PAW_ACTIVE) * 2) % 1;
    if (s < 0.45) {
      const u = smooth(s / 0.45);
      paw = [lerp(-12, 17, u), 12 * Math.sin(Math.PI * Math.pow(s / 0.45, 0.8))];
    } else {
      const u = (s - 0.45) / 0.55;
      paw = [lerp(17, -12, u * u * (3 - 2 * u)), 0];
      effort = Math.sin(Math.PI * u);
    }
  }
  return {
    ...stand,
    hoof: [[-5, 0], [3, 0], [5, 0], paw],
    drop: 1.5 + effort,
    pitch: (3 + effort) * DEG,
    neck: (20 + 3 * effort) * DEG,
    head: (12 + 3 * effort) * DEG,
    tail: 0.5,
    sway: 0.6,
    whip: timeMs / 200,
    ear: 0.7,
  };
}

/** Braking: all four legs braced forward, haunches down. */
export function brakePose(): BullPose {
  return {
    hoof: [[26, 0], [18, 0], [24, 0], [17, 0]],
    drop: 9,
    pitch: -5 * DEG,
    flex: 4 * DEG,
    neck: -2 * DEG,
    head: -4 * DEG,
    tail: 0.75,
    sway: 0.3,
    whip: 1,
    ear: 1,
  };
}

export function blendBull(a: BullPose, b: BullPose, k: number): BullPose {
  return {
    hoof: a.hoof.map((value, i): Point => {
      const other = b.hoof[i] ?? value;
      return [lerp(value[0], other[0], k), lerp(value[1], other[1], k)];
    }),
    drop: lerp(a.drop, b.drop, k),
    pitch: lerp(a.pitch, b.pitch, k),
    flex: lerp(a.flex, b.flex, k),
    neck: lerp(a.neck, b.neck, k),
    head: lerp(a.head, b.head, k),
    tail: lerp(a.tail, b.tail, k),
    sway: lerp(a.sway, b.sway, k),
    whip: lerp(a.whip, b.whip, k),
    ear: lerp(a.ear, b.ear, k),
  };
}

/** Height of the lowest hoof above the ground: positive in the flight of the gallop. */
export function bullAir(pose: BullPose): number {
  return Math.min(...pose.hoof.map((hoof) => hoof[1]));
}

// ---------------------------------------------------------------------------
// Skeleton
// ---------------------------------------------------------------------------

/** Where the legs hang from, in body units: hips, then the middle of the shoulder blades. */
const ROOT: readonly Point[] = [[-45, -74], [-54, -74], [51, -74], [42, -74]];
/** Bones of a hind leg (thigh, gaskin, cannon, pastern and hoof) and of a fore leg (arm, forearm, cannon, pastern and hoof). */
const HIND_BONES = [25, 28.4, 21.2, 9.8] as const;
const FORE_BONES = [28.3, 21, 16, 9.8] as const;
/** Where each hoof rests under its root when the bull stands square. */
const HIND_REST_X = 0;
const FORE_REST_X = 1.2;
/** The body turns around this point when it pitches; the spine bends around the loin. */
const PIVOT: Point = [0, -66];
const LOIN: Point = [-12, -84];
/** The neck turns around its base; the poll (where the head hangs) is at its end. */
const NECK_BASE: Point = [58, -84];
const NECK_REACH: Point = [23, 5];
/** The head is drawn in its own units, this much larger. */
const HEAD_SCALE = 1.2;
/** ... and this much shorter along the face: a bull's head is broad and short. */
const HEAD_SQUAT = 0.9;
/** Slope of the face when the bull stands, from the horizontal. */
const HEAD_REST = 37 * DEG;
/** Nostril, in head units (face along x, poll at the origin). */
const NOSTRIL: Point = [35.2, -1.8];

/** Extent of the figure in body units: muzzle in front, rump behind. */
export const BULL_FRONT = 108;
export const BULL_REAR = 80;

/** Angles from the vertical (positive forward) of the four bones of a leg, for a swing and a fold. */
function boneAngles(hind: boolean, swingAngle: number, fold: number): readonly [number, number, number, number] {
  if (hind) {
    // The stifle goes forward and up, the hock folds back and up, the cannon comes forward.
    return [
      24 * DEG + 0.6 * swingAngle + 0.19 * fold,
      -34 * DEG + 0.5 * swingAngle - 0.4 * fold,
      6 * DEG + swingAngle + 0.3 * fold,
      Math.max(-70 * DEG, 24 * DEG + 0.4 * swingAngle - 0.6 * fold),
    ];
  }
  // The shoulder blade swings a little, the knee folds the cannon back under the forearm.
  return [
    -8 * DEG + 0.4 * swingAngle + 0.1 * fold,
    3 * DEG + swingAngle + 0.3 * fold,
    swingAngle - 0.7 * fold,
    Math.max(-80 * DEG, 24 * DEG + 0.4 * swingAngle - 0.55 * fold),
  ];
}

type Chain = readonly [Point, Point, Point, Point, Point];

function chain(hind: boolean, root: Point, swingAngle: number, fold: number): Chain {
  const angles = boneAngles(hind, swingAngle, fold);
  const bones = hind ? HIND_BONES : FORE_BONES;
  const a = swing(root, angles[0], bones[0]);
  const b = swing(a, angles[1], bones[1]);
  const c = swing(b, angles[2], bones[2]);
  return [root, a, b, c, swing(c, angles[3], bones[3])];
}

/**
 * Joints of a leg whose hoof is at `target`. Two unknowns: the fold, found by bisection (the
 * more a leg folds, the shorter it is), and for each fold the swing that points the leg at the
 * target. No branch to fall into: the joints move continuously with the hoof.
 */
function solveLeg(hind: boolean, root: Point, target: Point): Chain {
  const dx = target[0] - root[0];
  const dy = target[1] - root[1];
  const want = Math.hypot(dx, dy);
  const bearing = Math.atan2(dx, dy);
  let swingAngle = bearing * 0.9;
  let joints = chain(hind, root, swingAngle, 0);
  const aim = (fold: number): number => {
    for (let i = 0; i < 3; i += 1) {
      joints = chain(hind, root, swingAngle, fold);
      swingAngle += bearing - Math.atan2(joints[4][0] - root[0], joints[4][1] - root[1]);
    }
    joints = chain(hind, root, swingAngle, fold);
    return Math.hypot(joints[4][0] - root[0], joints[4][1] - root[1]);
  };
  let low = hind ? -0.7 : -0.1;
  let high = 2.5;
  // Near its full length a leg snaps straight at the slightest pull: keep a little bend in
  // reserve, and let the last two hundredths be stretch.
  const within = Math.min(want, aim(low) * 0.98);
  for (let i = 0; i < 12; i += 1) {
    const middle = (low + high) / 2;
    if (aim(middle) > within) low = middle;
    else high = middle;
  }
  aim((low + high) / 2);
  // What is left (a hoof just out of reach, the last of the bisection): turn and stretch the leg onto its target.
  const ex = joints[4][0] - root[0];
  const ey = joints[4][1] - root[1];
  const got = Math.hypot(ex, ey);
  if (got < 1e-6) return joints;
  const scale = want / got;
  const angle = Math.atan2(dy, dx) - Math.atan2(ey, ex);
  const fit = (p: Point): Point => {
    const moved = turn([0, 0], [p[0] - root[0], p[1] - root[1]], angle);
    return [root[0] + moved[0] * scale, root[1] + moved[1] * scale];
  };
  return [root, fit(joints[1]), fit(joints[2]), fit(joints[3]), [target[0], target[1]]];
}

export interface BullRig {
  /** Hip or shoulder, stifle or elbow, hock or knee, fetlock, and the sole of the hoof, per leg. */
  readonly root: readonly Point[];
  readonly upper: readonly Point[];
  readonly knee: readonly Point[];
  readonly fetlock: readonly Point[];
  readonly hoof: readonly Point[];
  /** Tilt of each hoof (0: sole flat on the ground). */
  readonly tilt: readonly number[];
  /** Where the head hangs, and how it is turned. */
  readonly poll: Point;
  readonly headAngle: number;
  readonly nostril: Point;
}

/** A point of the hindquarters follows the bend of the spine: `weight` 1 behind the loin, less on it. */
function bend(p: Point, flex: number, weight: number): Point {
  return weight === 0 || flex === 0 ? p : turn(LOIN, [p[0] - LOIN[0], p[1] - LOIN[1]], -flex * weight);
}

/** A point of the body (after the bend of the spine) as it stands in local units. */
function place(p: Point, pose: BullPose): Point {
  const pitched = turn(PIVOT, [p[0] - PIVOT[0], p[1] - PIVOT[1]], pose.pitch);
  return [pitched[0], pitched[1] + pose.drop];
}

/** The poll in body units, and the angle of the head, before pitch. */
function headPlace(pose: BullPose): { poll: Point; angle: number } {
  const poll = turn(NECK_BASE, NECK_REACH, pose.neck);
  return { poll, angle: HEAD_REST + pose.neck * 0.45 + pose.head };
}

/** Joints of a pose in local units (origin on the ground under the body, y down). */
export function bullRig(pose: BullPose): BullRig {
  const legs = [0, 1, 2, 3].map((i) => {
    const hind = i < 2;
    const anchor = ROOT[i] ?? [0, 0];
    const root = place(hind ? bend(anchor, pose.flex, 1) : anchor, pose);
    const hoof = pose.hoof[i] ?? [0, 0];
    const target: Point = [anchor[0] + (hind ? HIND_REST_X : FORE_REST_X) + hoof[0], -Math.max(0, hoof[1])];
    const joints = solveLeg(hind, root, target);
    // The sole lies flat when the hoof is down; in the air it follows the pastern.
    const pastern = Math.atan2(joints[4][0] - joints[3][0], joints[4][1] - joints[3][1]);
    const tilt = (24 * DEG - pastern) * 0.85 * clamp01(hoof[1] / 5);
    return { joints, tilt };
  });
  const head = headPlace(pose);
  const poll = place(head.poll, pose);
  const headAngle = head.angle + pose.pitch;
  return {
    root: legs.map((leg) => leg.joints[0]),
    upper: legs.map((leg) => leg.joints[1]),
    knee: legs.map((leg) => leg.joints[2]),
    fetlock: legs.map((leg) => leg.joints[3]),
    hoof: legs.map((leg) => leg.joints[4]),
    tilt: legs.map((leg) => leg.tilt),
    poll,
    headAngle,
    nostril: turn(poll, [NOSTRIL[0] * HEAD_SCALE * HEAD_SQUAT, NOSTRIL[1] * HEAD_SCALE], headAngle),
  };
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

const COAT = '#15151b';
const COAT_DEEP = '#08080b';
const COAT_LIT = '#262833';
const NEAR = { base: '#15151b' } as const;
const COAT_FAR = '#0b0b0f';
const HOOF_COLOR = '#2b251e';
const HOOF_LIGHT = '#6a5d4a';
const HOOF_FAR = '#16130f';
const HORN = '#efe6d0';
const HORN_SHADE = '#b3a586';
const HORN_TIP = '#3d342a';
const MUZZLE = '#3d3e49';
const RING = '#e0b23f';
const EYE_RED = '#ff4a2e';
const SHEEN_DAY: Rgb = rgb('#93a8cc');
const SHEEN_DUSK: Rgb = rgb('#e8a368');

export interface BullLook {
  /** Shading and small details; false in the light mode. */
  readonly detail: boolean;
  /** Daylight sunk towards the late afternoon, 0 to 1: the sheens on the coat warm up. */
  readonly dusk: number;
  /** 0 to 1: beyond the middle, a red glow comes into the eye. */
  readonly menace: number;
}

interface Sprite {
  width: number;
  height: number;
  getContext(kind: '2d'): Ctx | null;
}
const SPRITE = 48;
const sprites = new Map<string, Sprite>();

/** A fading disc of one colour, painted once and copied: much cheaper than a gradient per patch. */
function spriteOf(color: Rgb): Sprite | null {
  if (typeof document === 'undefined') return null;
  const key = css(color);
  const known = sprites.get(key);
  if (known !== undefined) return known;
  const made = document.createElement('canvas') as unknown as Sprite;
  made.width = SPRITE;
  made.height = SPRITE;
  const paint = made.getContext('2d');
  if (paint === null) return null;
  const fade = paint.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2);
  fade.addColorStop(0, css(color, 1));
  fade.addColorStop(0.55, css(color, 0.45));
  fade.addColorStop(1, css(color, 0));
  paint.fillStyle = fade;
  paint.fillRect(0, 0, SPRITE, SPRITE);
  if (sprites.size > 24) sprites.clear();
  sprites.set(key, made);
  return made;
}

/** A soft patch of light (or of shadow) fading to nothing: what models the black coat. */
function glow(ctx: Ctx, x: number, y: number, rx: number, ry: number, angle: number, color: Rgb, alpha: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const sprite = spriteOf(color);
  if (sprite !== null) {
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(sprite as unknown as CanvasImageSource, -rx, -ry, rx * 2, ry * 2);
  } else {
    ctx.scale(1, ry / rx);
    const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    fade.addColorStop(0, css(color, alpha));
    fade.addColorStop(0.55, css(color, alpha * 0.45));
    fade.addColorStop(1, css(color, 0));
    ctx.fillStyle = fade;
    ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
  }
  ctx.restore();
}

/** The sheen of the coat for a daylight: a few shades are enough, so that its sprite is reused. */
function sheenOf(dusk: number): Rgb {
  return mix(SHEEN_DAY, SHEEN_DUSK, Math.round(clamp01(dusk) * 8) / 8);
}

const SHADOW: Rgb = [3, 3, 6];

function hoofShape(ctx: Ctx, at: Point, tilt: number, far: boolean, hind: boolean, detail: boolean): void {
  ctx.save();
  ctx.translate(at[0], at[1]);
  ctx.rotate(tilt);
  // The hoof: steep wall in front, lower heel behind, wider at the sole.
  ctx.fillStyle = far ? HOOF_FAR : HOOF_COLOR;
  ctx.beginPath();
  ctx.moveTo(-3.7, -5.8);
  ctx.lineTo(3.9, -6.4);
  ctx.quadraticCurveTo(6.2, -3, 6.9, 0);
  ctx.lineTo(-4.8, 0);
  ctx.quadraticCurveTo(-5, -3.2, -3.7, -5.8);
  ctx.closePath();
  ctx.fill();
  if (detail && !far) {
    // Light on the wall, and the cleft between the two toes.
    ctx.strokeStyle = HOOF_LIGHT;
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(3.4, -5.2);
    ctx.quadraticCurveTo(5, -2.8, 5.5, -0.8);
    ctx.stroke();
    ctx.strokeStyle = COAT_DEEP;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(1.6, -5.4);
    ctx.quadraticCurveTo(2.6, -2.6, 2.4, 0);
    ctx.stroke();
    // Dewclaws behind the fetlock.
    ctx.fillStyle = HOOF_COLOR;
    ctx.beginPath();
    ctx.ellipse(-3.6, hind ? -7.6 : -7.2, 1.5, 1.1, 0.6, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/** Profile of a leg: [bone, place along it, width in front, width behind]. */
type Girth = readonly [number, number, number, number];
const HIND_GIRTH: readonly Girth[] = [
  [0, 0, 15, 17], [0, 0.55, 14, 15.5], [1, 0, 11.5, 11], [1, 0.35, 8.6, 9], [1, 0.75, 5.2, 6.4],
  [2, 0, 4.4, 7.6], [2, 0.2, 3.9, 4.8], [2, 0.6, 3.4, 3.7], [3, 0, 4.1, 4.8],
];
const FORE_GIRTH: readonly Girth[] = [
  [0, 0, 12, 12], [0, 0.6, 9, 11.5], [1, 0, 7.6, 10.6], [1, 0.3, 7.4, 6.8], [1, 0.75, 5, 4.5],
  [2, 0, 5.2, 4.3], [2, 0.25, 3.7, 3.6], [2, 0.7, 3.3, 3.4], [3, 0, 4, 4.6],
];

/** Front and back edges of a leg, from the body down to the coronet of the hoof. */
function legEdges(joints: readonly Point[], coronet: Point, hind: boolean, girth: number): { front: Point[]; back: Point[] } {
  const direction = (i: number): Point => {
    const a = joints[i] ?? [0, 0];
    const b = i === 3 ? coronet : (joints[i + 1] ?? a);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  };
  const front: Point[] = [];
  const back: Point[] = [];
  for (const [bone, along, wide, behind] of hind ? HIND_GIRTH : FORE_GIRTH) {
    const a = joints[bone] ?? [0, 0];
    const b = bone === 3 ? coronet : (joints[bone + 1] ?? a);
    let d = direction(bone);
    if (along === 0 && bone > 0) {
      // At a joint the edge follows the bisector of the two bones.
      const before = direction(bone - 1);
      const sum: Point = [d[0] + before[0], d[1] + before[1]];
      const length = Math.hypot(sum[0], sum[1]) || 1;
      d = [sum[0] / length, sum[1] / length];
    }
    const x = lerp(a[0], b[0], along);
    const y = lerp(a[1], b[1], along);
    front.push([x + d[1] * wide * girth, y - d[0] * wide * girth]);
    back.push([x - d[1] * behind * girth, y + d[0] * behind * girth]);
  }
  front.push([coronet[0] + 3.2 * girth, coronet[1]]);
  back.push([coronet[0] - 3.2 * girth, coronet[1]]);
  return { front, back };
}

/** A smooth open line through the middles of a run of points. */
function trace(ctx: Ctx, points: readonly Point[], from: number, to: number): void {
  const first = points[from] ?? [0, 0];
  ctx.moveTo(first[0], first[1]);
  for (let i = from + 1; i < to; i += 1) {
    const p = points[i] ?? first;
    const next = points[i + 1] ?? p;
    ctx.quadraticCurveTo(p[0], p[1], (p[0] + next[0]) / 2, (p[1] + next[1]) / 2);
  }
  const last = points[to] ?? first;
  ctx.lineTo(last[0], last[1]);
}

function legPath(ctx: Ctx, edges: { front: Point[]; back: Point[] }): void {
  const ring = [...edges.front, ...[...edges.back].reverse()];
  const n = ring.length;
  const middle = (i: number): Point => {
    const a = ring[((i % n) + n) % n] ?? [0, 0];
    const b = ring[(i + 1) % n] ?? a;
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  const start = middle(-1);
  ctx.beginPath();
  ctx.moveTo(start[0], start[1]);
  for (let i = 0; i < n; i += 1) {
    const p = ring[i] ?? start;
    const m = middle(i);
    ctx.quadraticCurveTo(p[0], p[1], m[0], m[1]);
  }
  ctx.closePath();
}

function legShape(ctx: Ctx, rig: BullRig, i: number, look: BullLook): void {
  const far = i % 2 === 0;
  const hind = i < 2;
  const root = rig.root[i] ?? [0, 0];
  const upper = rig.upper[i] ?? root;
  const knee = rig.knee[i] ?? upper;
  const fetlock = rig.fetlock[i] ?? knee;
  const hoof = rig.hoof[i] ?? fetlock;
  const tilt = rig.tilt[i] ?? 0;
  const coronet = turn(hoof, [0.4, -5.4], tilt);
  const edges = legEdges([root, upper, knee, fetlock], coronet, hind, far ? 0.92 : 1);
  ctx.fillStyle = far ? COAT_FAR : NEAR.base;
  legPath(ctx, edges);
  ctx.fill();
  if (look.detail && !far) {
    const sheen = sheenOf(look.dusk);
    // The back of the leg is in its own shadow; the front edge catches the light. Both lines
    // run just inside the outline.
    const inset = (edge: readonly Point[], other: readonly Point[], by: number): Point[] =>
      edge.map((p, k): Point => {
        const q = other[k] ?? p;
        const width = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const t = Math.min(0.4, by / width);
        return [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];
      });
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = css(SHADOW, 0.55);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    trace(ctx, inset(edges.back, edges.front, 1.5), 3, edges.back.length - 1);
    ctx.stroke();
    ctx.strokeStyle = css(sheen, 0.24);
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    trace(ctx, inset(edges.front, edges.back, 1.3), 3, edges.front.length - 1);
    ctx.stroke();
    // Muscle: the thigh, or the arm.
    if (hind) {
      glow(ctx, lerp(root[0], upper[0], 0.5) + 2, lerp(root[1], upper[1], 0.5) - 3, 14, 13, 0, sheen, 0.3);
    } else {
      glow(ctx, lerp(root[0], upper[0], 0.5) + 2, lerp(root[1], upper[1], 0.5) - 3, 11, 11, 0, sheen, 0.26);
    }
  }
  hoofShape(ctx, hoof, tilt, far, hind, look.detail);
}

/** Outline of the trunk, hump included. The hindquarters follow the bend of the spine. */
function bodyPath(ctx: Ctx, flex: number): void {
  const r = (x: number, y: number, weight: number): Point => bend([x, y], flex, weight);
  const curve = (a: Point, b: Point, c: Point): void => {
    ctx.bezierCurveTo(a[0], a[1], b[0], b[1], c[0], c[1]);
  };
  const start = r(-73, -87, 1);
  ctx.beginPath();
  ctx.moveTo(start[0], start[1]);
  curve(r(-64, -93, 1), r(-42, -92.5, 0.9), r(-22, -90, 0.5)); // croup, sloping, and loin
  curve([-8, -88.4], [2, -89.6], [13, -95]); // back, then the rise of the withers
  curve([23, -100.6], [31, -109], [44, -109.4]); // the hump of muscle
  curve([55, -109.6], [64, -104], [69, -95]); // down to the neck
  curve([73, -85], [71, -70], [65, -60]); // point of the shoulder
  curve([62, -52], [58, -43], [51, -39]); // brisket
  curve([43, -35.4], [32, -35.6], [22, -37.4]); // between the fore legs
  curve([6, -40.2], [-12, -41.6], r(-28, -49, 0.5)); // belly, rising
  curve(r(-36, -53.5, 0.8), r(-41, -56, 1), r(-48, -55, 1)); // flank
  curve(r(-60, -50, 1), r(-75, -53, 1), r(-78, -66, 1)); // back of the thigh
  curve(r(-80, -76, 1), r(-78, -83, 1), start);
  ctx.closePath();
}

/** The neck, from the hump to the poll and from the throat down the dewlap to the brisket. */
function neckPath(ctx: Ctx, poll: Point, angle: number): void {
  const at = (x: number, y: number): Point => turn(poll, [x * HEAD_SCALE * HEAD_SQUAT, y * HEAD_SCALE], angle);
  const top = at(-2, -10.4);
  const nape = at(-8, -2);
  const throat = at(3, 15);
  ctx.beginPath();
  ctx.moveTo(34, -104);
  // Crest: one thick line of muscle from the hump to the poll.
  ctx.bezierCurveTo(50, -113, lerp(66, top[0], 0.5), lerp(-106, top[1], 0.5) - 5, top[0], top[1]);
  ctx.lineTo(nape[0], nape[1]);
  ctx.lineTo(throat[0], throat[1]);
  // Dewlap: a fold of skin hanging under the throat, down to the brisket.
  ctx.bezierCurveTo(throat[0] - 3, throat[1] + 11, 76, -51, 67, -46.5);
  ctx.bezierCurveTo(62, -42.5, 57, -40, 51, -39);
  ctx.lineTo(30, -62);
  ctx.closePath();
}

function horn(ctx: Ctx, color: string, shade: string, detail: boolean): void {
  // Lyre: thick at the root, out of the poll, forward, the point turned up.
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-3.6, 1.5);
  ctx.bezierCurveTo(-4.2, -7, 2, -14, 12, -15.5);
  ctx.quadraticCurveTo(17.5, -16.4, 21.5, -21.5);
  ctx.quadraticCurveTo(20.6, -14.6, 14.2, -11.2);
  ctx.bezierCurveTo(8, -9, 5, -5, 4.6, 1.8);
  ctx.closePath();
  ctx.fill();
  if (!detail) return;
  // Underside in shade, dark point.
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.moveTo(4.6, 1.8);
  ctx.bezierCurveTo(5, -5, 8, -9, 14.2, -11.2);
  ctx.quadraticCurveTo(19.6, -13.6, 21, -19);
  ctx.quadraticCurveTo(18.4, -14.8, 13.4, -13.2);
  ctx.bezierCurveTo(7, -11.2, 2.6, -6, 1.6, 1.7);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = HORN_TIP;
  ctx.beginPath();
  ctx.moveTo(21.5, -21.5);
  ctx.quadraticCurveTo(20.6, -15.4, 15.4, -11.8);
  ctx.quadraticCurveTo(14.8, -13.8, 15.6, -16);
  ctx.quadraticCurveTo(19, -17.4, 21.5, -21.5);
  ctx.closePath();
  ctx.fill();
}

function ear(ctx: Ctx, laid: number, tone: string, inner: string | null): void {
  ctx.save();
  ctx.rotate(-0.25 + 0.75 * laid);
  ctx.fillStyle = tone;
  ctx.beginPath();
  ctx.moveTo(1.5, -2.2);
  ctx.bezierCurveTo(-5, -6.6, -12.5, -5.2, -15.5, -0.6);
  ctx.bezierCurveTo(-11, 3.6, -4, 3.4, 1.5, 1.8);
  ctx.closePath();
  ctx.fill();
  if (inner !== null) {
    ctx.fillStyle = inner;
    ctx.beginPath();
    ctx.moveTo(-1.5, -1);
    ctx.bezierCurveTo(-6, -3.4, -10.5, -2.6, -13, -0.4);
    ctx.bezierCurveTo(-9.5, 1.4, -5, 1.4, -1.5, 0.8);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function headPath(ctx: Ctx): void {
  ctx.beginPath();
  ctx.moveTo(-4, -9.5);
  ctx.bezierCurveTo(3, -12, 12, -11.6, 19, -10); // broad forehead
  ctx.bezierCurveTo(24, -8.8, 29, -8, 33, -7.4); // bridge of the nose
  ctx.bezierCurveTo(37, -6.8, 39.6, -4, 39.6, 0); // blunt muzzle
  ctx.bezierCurveTo(39.6, 3.6, 38.6, 6.6, 35.6, 8); // lips
  ctx.bezierCurveTo(31, 9.6, 27, 9.4, 22, 10); // chin and jaw
  ctx.bezierCurveTo(16, 10.8, 13, 15.6, 6, 15.6); // heavy cheek
  ctx.bezierCurveTo(-1, 15.6, -7, 10.6, -9.6, 2); // angle of the jaw, throat
  ctx.bezierCurveTo(-10.6, -3.6, -8, -8, -4, -9.5);
  ctx.closePath();
}

/** The head, in its own units: face along x, poll at the origin. */
function headShape(ctx: Ctx, pose: BullPose, angle: number, look: BullLook, timeMs: number): void {
  const sheen = sheenOf(look.dusk);
  // Horns and ears keep their own bearing: they are drawn upright, whatever the slope of the face.
  const upright = -HEAD_REST - (angle - HEAD_REST) * 0.25 + 0.22;
  // Far horn and far ear, behind the skull.
  ctx.save();
  ctx.translate(12, -10.4);
  ctx.rotate(upright + 0.14);
  ctx.scale(0.95, 0.95);
  horn(ctx, HORN_SHADE, HORN_SHADE, false);
  ctx.restore();
  ctx.save();
  ctx.translate(-2, -8.4);
  ctx.rotate(upright - 0.3);
  ear(ctx, pose.ear, COAT_DEEP, null);
  ctx.restore();

  if (look.detail) {
    // Lit from above: forehead and nose in the light, jaw in the shade.
    const skin = ctx.createLinearGradient(0, -12, 0, 16);
    skin.addColorStop(0, css(mix(rgb(COAT_LIT), sheen, 0.22)));
    skin.addColorStop(0.3, '#1b1c24');
    skin.addColorStop(0.62, COAT);
    skin.addColorStop(1, '#060608');
    ctx.fillStyle = skin;
  } else ctx.fillStyle = COAT;
  headPath(ctx);
  ctx.fill();
  if (look.detail) glow(ctx, 7, 3.4, 8, 5.5, 0, sheen, 0.2);
  // Muzzle: paler, wet.
  ctx.fillStyle = MUZZLE;
  ctx.beginPath();
  ctx.moveTo(32.6, -7.4);
  ctx.bezierCurveTo(37, -6.8, 39.6, -4, 39.6, 0);
  ctx.bezierCurveTo(39.6, 3.6, 38.6, 6.6, 35.6, 8);
  ctx.bezierCurveTo(33.4, 8.8, 31.4, 9.2, 29.4, 9.3);
  ctx.bezierCurveTo(31.4, 4, 31.4, -3, 32.6, -7.4);
  ctx.closePath();
  ctx.fill();
  if (look.detail) {
    ctx.strokeStyle = css(mix(sheen, [255, 255, 255], 0.4), 0.75);
    ctx.lineWidth = 1.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(34.4, -6.2);
    ctx.quadraticCurveTo(38, -5.4, 38.7, -1.8);
    ctx.stroke();
    // Mouth.
    ctx.strokeStyle = COAT_DEEP;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(38.8, 4.2);
    ctx.quadraticCurveTo(33, 6, 26.6, 5.6);
    ctx.stroke();
  }
  // Nostril.
  ctx.fillStyle = COAT_DEEP;
  ctx.beginPath();
  ctx.ellipse(NOSTRIL[0] + 1, NOSTRIL[1], 2.2, 1.4, 0.6, 0, TAU);
  ctx.fill();
  // Ring through the nose: it hangs.
  ctx.save();
  ctx.translate(37, 5);
  ctx.rotate(-angle);
  ctx.strokeStyle = RING;
  ctx.lineWidth = 1.7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 4.2, 4.2, -1.9, Math.PI + 1.2);
  ctx.stroke();
  if (look.detail) {
    ctx.strokeStyle = '#fbe7a0';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.arc(0, 4.2, 4.2, -0.3, 0.9);
    ctx.stroke();
  }
  ctx.restore();

  // Eye: small and dark under a heavy brow, with one point of light.
  const ex = 13.4;
  const ey = -4.4;
  const fury = clamp01((look.menace - 0.5) * 2);
  if (look.detail) {
    ctx.fillStyle = COAT_DEEP;
    ctx.beginPath();
    ctx.ellipse(ex, ey, 3.5, 2.5, 0.12, 0, TAU);
    ctx.fill();
    if (fury > 0.02) {
      // Only at the high tiers: a discreet red glow.
      const pulse = 0.75 + 0.25 * Math.sin(timeMs / 140);
      glow(ctx, ex, ey, 6.5, 5, 0, [255, 70, 40], 0.5 * fury * pulse);
    }
  }
  ctx.fillStyle = '#2a1a12';
  ctx.beginPath();
  ctx.ellipse(ex, ey, 2.1, 1.6, 0.12, 0, TAU);
  ctx.fill();
  if (fury > 0.02) {
    ctx.globalAlpha = 0.35 + 0.65 * fury;
    ctx.fillStyle = EYE_RED;
    ctx.beginPath();
    ctx.ellipse(ex, ey, 1.5, 1.2, 0.12, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = COAT_DEEP;
  ctx.beginPath();
  ctx.arc(ex + 0.2, ey, 0.85, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#f4f1e6';
  ctx.beginPath();
  ctx.arc(ex + 0.8, ey - 0.7, 0.55, 0, TAU);
  ctx.fill();
  // Brow: a dark ridge, lit from above.
  ctx.strokeStyle = COAT_DEEP;
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(ex - 4.2, ey - 1.8);
  ctx.quadraticCurveTo(ex, ey - 3.6, ex + 4.2, ey - 1.2);
  ctx.stroke();
  if (look.detail) {
    ctx.strokeStyle = css(sheen, 0.5);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(ex - 3.6, ey - 3.3);
    ctx.quadraticCurveTo(ex, ey - 5, ex + 4, ey - 2.7);
    ctx.stroke();
  }

  // Near ear, under the near horn.
  ctx.save();
  ctx.translate(-5, -4.6);
  ctx.rotate(upright - 0.2);
  ear(ctx, pose.ear, '#121217', look.detail ? '#2b2c36' : null);
  ctx.restore();
  // Near horn, rooted on the poll.
  ctx.save();
  ctx.translate(5, -10.6);
  ctx.rotate(upright);
  ctx.scale(1.08, 1.08);
  horn(ctx, HORN, HORN_SHADE, look.detail);
  ctx.restore();
  if (look.detail) {
    // Curled hair at the root of the horn.
    ctx.fillStyle = COAT;
    ctx.beginPath();
    ctx.ellipse(4, -10, 4.6, 2.4, 0.1, 0, TAU);
    ctx.fill();
  }
}

/** Jointed tail: it streams behind in the charge, hangs and flicks at rest; a tuft at its end. */
function tail(ctx: Ctx, pose: BullPose, detail: boolean): void {
  const root = bend([-74, -86], pose.flex, 1);
  const raised = clamp01(pose.tail);
  const lengths = [9, 9, 9, 8, 8, 7];
  let at: Point = root;
  // Direction: 0 straight behind, positive upwards.
  let direction = lerp(-62, 58, raised) * DEG;
  const turnPerJoint = lerp(-5.5, -24, raised) * DEG;
  const points: Point[] = [at];
  for (let i = 0; i < lengths.length; i += 1) {
    const wave = pose.sway * (4 + 4.5 * i) * DEG * Math.sin(pose.whip - i * 0.8);
    const angle = direction + wave;
    at = [at[0] - Math.cos(angle) * (lengths[i] ?? 0), at[1] - Math.sin(angle) * (lengths[i] ?? 0)];
    points.push(at);
    direction += turnPerJoint;
  }
  ctx.strokeStyle = COAT_DEEP;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Thick at the root, thin at the end: three strokes over one another.
  for (const [upTo, width] of [[6, 2.4], [4, 3.6], [2, 5]] as const) {
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(root[0], root[1]);
    for (let i = 1; i <= upTo; i += 1) {
      const b = points[i] ?? root;
      const next = points[i + 1] ?? b;
      if (i === upTo) ctx.lineTo(b[0], b[1]);
      else ctx.quadraticCurveTo(b[0], b[1], (b[0] + next[0]) / 2, (b[1] + next[1]) / 2);
    }
    ctx.stroke();
  }
  // Tuft: a brush of long hair.
  const end = points[points.length - 1] ?? root;
  const before = points[points.length - 2] ?? root;
  const along = Math.atan2(end[1] - before[1], end[0] - before[0]) + pose.sway * 0.3 * Math.sin(pose.whip - 5.2);
  ctx.save();
  ctx.translate(end[0], end[1]);
  ctx.rotate(along);
  ctx.fillStyle = COAT_DEEP;
  ctx.beginPath();
  ctx.moveTo(-2, -1.2);
  ctx.bezierCurveTo(4, -4.6, 11, -3.6, 16, 0.6);
  ctx.bezierCurveTo(10, 2.4, 4, 3.6, -2, 1.2);
  ctx.closePath();
  ctx.fill();
  if (detail) {
    ctx.strokeStyle = COAT_DEEP;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(8, -2);
    ctx.lineTo(17.5, -2.8);
    ctx.moveTo(9, 1.6);
    ctx.lineTo(17, 3.4);
    ctx.stroke();
  }
  ctx.restore();
}

/** Volume of the forehand and of the barrel: shadows first, then the sheens on the masses turned to the light. */
function paintFore(ctx: Ctx, sheen: Rgb): void {
  // Own shadow: under the belly, behind the elbow.
  glow(ctx, -4, -36, 62, 13, 0, SHADOW, 1);
  glow(ctx, 22, -58, 11, 20, 0.2, SHADOW, 0.8);
  // Hump of the neck and withers: the brightest mass.
  glow(ctx, 44, -101, 27, 11, 0, sheen, 0.62);
  glow(ctx, 50, -98, 12, 5, 0.3, mix(sheen, [255, 255, 255], 0.35), 0.4);
  // Shoulder, barrel of the ribs, loin.
  glow(ctx, 47, -76, 17, 21, 0.25, sheen, 0.3);
  glow(ctx, -2, -76, 27, 15, 0, sheen, 0.2);
  glow(ctx, -8, -87, 24, 5, 0, sheen, 0.34);
  // The edge of the shoulder blade.
  ctx.lineCap = 'round';
  ctx.strokeStyle = css(SHADOW, 0.22);
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(30, -100);
  ctx.bezierCurveTo(25, -84, 27, -66, 37, -52);
  ctx.stroke();
}

/** Volume of the hindquarters, which turn with the spine: flank, croup, haunch, hip bone. */
function paintHind(ctx: Ctx, sheen: Rgb): void {
  glow(ctx, -34, -62, 9, 15, -0.15, SHADOW, 0.6);
  glow(ctx, -50, -88, 24, 8, 0, sheen, 0.5);
  glow(ctx, -60, -72, 15, 17, -0.2, sheen, 0.26);
  ctx.lineCap = 'round';
  ctx.strokeStyle = css(sheen, 0.2);
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-42, -84);
  ctx.quadraticCurveTo(-37, -76, -38, -68);
  ctx.stroke();
}

/** Where the two pictures of the shading sit, in body units: [x, y, width, height]. */
const FORE_BOX = [-70, -118, 148, 96] as const;
const HIND_BOX = [-92, -106, 76, 62] as const;
const shades = new Map<string, Sprite>();

/**
 * The shading of one half of the trunk as a picture, painted once for a size and a daylight
 * and copied afterwards: a dozen soft patches per frame would cost more than the whole bull.
 */
function shadeOf(hind: boolean, sheen: Rgb, density: number): Sprite | null {
  if (typeof document === 'undefined') return null;
  const key = `${hind ? 'h' : 'f'}${css(sheen)}${density}`;
  const known = shades.get(key);
  if (known !== undefined) return known;
  const box = hind ? HIND_BOX : FORE_BOX;
  const made = document.createElement('canvas') as unknown as Sprite;
  made.width = Math.ceil(box[2] * density);
  made.height = Math.ceil(box[3] * density);
  const paint = made.getContext('2d');
  if (paint === null) return null;
  paint.scale(density, density);
  paint.translate(-box[0], -box[1]);
  if (hind) paintHind(paint, sheen);
  else paintFore(paint, sheen);
  if (shades.size > 16) shades.clear();
  shades.set(key, made);
  return made;
}

/** Volume of the trunk. The context is already clipped to its outline. */
function bodyShading(ctx: Ctx, pose: BullPose, look: BullLook): void {
  const sheen = sheenOf(look.dusk);
  // Pixels per body unit on this canvas, by steps: the picture is reused while the bull grows.
  const matrix = typeof document === 'undefined' ? null : ctx.getTransform();
  const density = matrix === null ? 1 : Math.max(0.25, Math.ceil(Math.hypot(matrix.a, matrix.b) * 4) / 4);
  const fore = shadeOf(false, sheen, density);
  const hind = shadeOf(true, sheen, density);
  if (fore !== null) ctx.drawImage(fore as unknown as CanvasImageSource, FORE_BOX[0], FORE_BOX[1], FORE_BOX[2], FORE_BOX[3]);
  else paintFore(ctx, sheen);
  ctx.save();
  ctx.translate(LOIN[0], LOIN[1]);
  ctx.rotate(-pose.flex);
  ctx.translate(-LOIN[0], -LOIN[1]);
  if (hind !== null) ctx.drawImage(hind as unknown as CanvasImageSource, HIND_BOX[0], HIND_BOX[1], HIND_BOX[2], HIND_BOX[3]);
  else paintHind(ctx, sheen);
  ctx.restore();
}

/**
 * Draws the bull, hooves on `groundY`. Returns the position of the nostril on screen, for the
 * breath, and of each hoof, for the dust.
 */
export function drawBull(ctx: Ctx, x: number, groundY: number, size: number, pose: BullPose, look: BullLook, timeMs: number): { nostril: Point; hoof: readonly Point[] } {
  const rig = bullRig(pose);
  const scale = size / FIGURE_UNITS;
  const sheen = sheenOf(look.dusk);
  ctx.save();
  ctx.translate(x, groundY);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';

  // Far legs behind the body.
  legShape(ctx, rig, 0, look);
  legShape(ctx, rig, 2, look);

  // Trunk, neck and head move with the pitch and the height of the body.
  ctx.save();
  ctx.translate(PIVOT[0], PIVOT[1] + pose.drop);
  ctx.rotate(pose.pitch);
  ctx.translate(-PIVOT[0], -PIVOT[1]);
  tail(ctx, pose, look.detail);

  const head = headPlace(pose);
  let coat: string | CanvasGradient = COAT;
  if (look.detail) {
    // Lit from above: the top of the coat is a shade of blue-black, the underside is deep black.
    coat = ctx.createLinearGradient(0, -110, 0, -38);
    coat.addColorStop(0, '#2a2c38');
    coat.addColorStop(0.3, '#1b1c24');
    coat.addColorStop(0.7, '#121217');
    coat.addColorStop(1, '#09090c');
  }
  ctx.fillStyle = coat;
  neckPath(ctx, head.poll, head.angle);
  ctx.fill();
  if (look.detail) {
    // Crest of the neck in the light, dewlap in the shade.
    glow(ctx, lerp(62, head.poll[0], 0.5), lerp(-92, head.poll[1], 0.5), 14, 7, 0, sheen, 0.5);
    glow(ctx, lerp(64, head.poll[0], 0.42), lerp(-62, head.poll[1], 0.42) + 2, 9, 6, 0, SHADOW, 0.8);
  }
  ctx.fillStyle = coat;
  bodyPath(ctx, pose.flex);
  ctx.fill();
  if (look.detail) {
    ctx.save();
    bodyPath(ctx, pose.flex);
    ctx.clip();
    bodyShading(ctx, pose, look);
    ctx.restore();
  } else {
    // Light mode: one sheen along the back keeps the body readable.
    const croup = bend([-66, -89.5], pose.flex, 1);
    const loin = bend([-42, -91], pose.flex, 0.9);
    ctx.strokeStyle = css(sheen, 0.6);
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(croup[0], croup[1]);
    ctx.bezierCurveTo(loin[0], loin[1], -8, -86, 13, -92.6);
    ctx.bezierCurveTo(23, -98, 31, -106.6, 44, -107);
    ctx.bezierCurveTo(54, -107, 61, -103, 66, -96);
    ctx.stroke();
  }

  // Head, hanging from the poll.
  ctx.save();
  ctx.translate(head.poll[0], head.poll[1]);
  ctx.rotate(head.angle);
  ctx.scale(HEAD_SCALE * HEAD_SQUAT, HEAD_SCALE);
  headShape(ctx, pose, head.angle, look, timeMs);
  ctx.restore();
  ctx.restore();

  // Near legs over the body.
  legShape(ctx, rig, 1, look);
  legShape(ctx, rig, 3, look);
  ctx.restore();

  const toScreen = (p: Point): Point => [x + p[0] * scale, groundY + p[1] * scale];
  return { nostril: toScreen(rig.nostril), hoof: rig.hoof.map(toScreen) };
}
