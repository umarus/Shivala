import { drawAdventurer, drawBeast, BEASTS } from './characters.js';
import type { AdventurerPose } from './characters.js';
import type { ScenePhase } from './model.js';

/**
 * The jungle chase, drawn entirely in code on a 2D canvas (J4-I3): gradients, parallax
 * foliage and stylised silhouettes. No image, no font, no third-party asset; every shape is
 * original to this game.
 *
 * `drawFrame` is a pure function of its input: during the race the input is the elapsed time
 * of the round, so two rounds give the same pictures until one of them is stopped by the
 * server (SPEC §10: nothing in the animation can betray the crash point).
 */

export type Quality = 'full' | 'light';

export interface FrameInput {
  readonly phase: ScenePhase;
  /** Milliseconds of race shown (0 before the start). */
  readonly elapsedMs: number;
  /** Position in the sequence of sceneries (0 to 3, real). */
  readonly tierProgress: number;
  /** Local animation clock, for idle motion only (breathing, blinking eyes). */
  readonly idleMs: number;
  /** Milliseconds since the round stopped on this screen, or `null` while it has not. */
  readonly stoppedForMs: number | null;
  readonly quality: Quality;
}

/** The part of `CanvasRenderingContext2D` the scene uses. */
export type Ctx = CanvasRenderingContext2D;

type Rgb = readonly [number, number, number];

interface Palette {
  readonly skyTop: Rgb;
  readonly skyBottom: Rgb;
  readonly glow: Rgb;
  readonly far: Rgb;
  readonly mid: Rgb;
  readonly near: Rgb;
  readonly ground: Rgb;
  readonly path: Rgb;
  readonly front: Rgb;
}

const rgb = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/** Four sceneries: forest edge by day, deep undergrowth, dusk, night of the fireflies. */
const PALETTES: readonly Palette[] = [
  {
    skyTop: rgb('#7fd0c4'),
    skyBottom: rgb('#fbe9b0'),
    glow: rgb('#fff6d0'),
    far: rgb('#7cc08f'),
    mid: rgb('#2f8a5f'),
    near: rgb('#1b5e41'),
    ground: rgb('#8a6238'),
    path: rgb('#b08a55'),
    front: rgb('#0f3d2a'),
  },
  {
    skyTop: rgb('#1f7f6d'),
    skyBottom: rgb('#c9ea8c'),
    glow: rgb('#f2ffb8'),
    far: rgb('#3f9a6c'),
    mid: rgb('#1e6a4b'),
    near: rgb('#0f432f'),
    ground: rgb('#5f4526'),
    path: rgb('#86683c'),
    front: rgb('#082a1d'),
  },
  {
    skyTop: rgb('#3b2a66'),
    skyBottom: rgb('#f59a52'),
    glow: rgb('#ffd08a'),
    far: rgb('#7a3f67'),
    mid: rgb('#48245a'),
    near: rgb('#27143a'),
    ground: rgb('#4a2c3a'),
    path: rgb('#74485a'),
    front: rgb('#170a24'),
  },
  {
    skyTop: rgb('#050d24'),
    skyBottom: rgb('#1c3f6b'),
    glow: rgb('#dfe9ff'),
    far: rgb('#143457'),
    mid: rgb('#0c2441'),
    near: rgb('#07162b'),
    ground: rgb('#0e2230'),
    path: rgb('#1d3c4c'),
    front: rgb('#030a16'),
  },
];

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const css = (color: Rgb, alpha = 1): string =>
  `rgba(${Math.round(color[0])},${Math.round(color[1])},${Math.round(color[2])},${alpha})`;
const shade = (color: Rgb, factor: number): Rgb => [color[0] * factor, color[1] * factor, color[2] * factor];

/** Deterministic pseudo-random number in [0, 1) for a cell of the scenery. Decoration only. */
function hash(cell: number, salt: number): number {
  let h = (Math.imul(cell | 0, 374_761_393) + Math.imul(salt | 0, 668_265_263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
}

function paletteAt(progress: number): Palette {
  const index = Math.max(0, Math.min(PALETTES.length - 1, Math.floor(progress)));
  const next = Math.min(PALETTES.length - 1, index + 1);
  const t = clamp01(progress - index);
  const a = PALETTES[index] ?? PALETTES[0];
  const b = PALETTES[next] ?? a;
  if (a === undefined || b === undefined) throw new Error('scene: no palette');
  return {
    skyTop: mix(a.skyTop, b.skyTop, t),
    skyBottom: mix(a.skyBottom, b.skyBottom, t),
    glow: mix(a.glow, b.glow, t),
    far: mix(a.far, b.far, t),
    mid: mix(a.mid, b.mid, t),
    near: mix(a.near, b.near, t),
    ground: mix(a.ground, b.ground, t),
    path: mix(a.path, b.path, t),
    front: mix(a.front, b.front, t),
  };
}

// ---------------------------------------------------------------------------
// Motion of the race: functions of the elapsed time only
// ---------------------------------------------------------------------------

const START_SPEED = 1.15; // scene heights per second
const ACCELERATION = 0.085; // scene heights per second, per second
const TOP_SPEED = 6.5;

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

/**
 * Gap between the beast and the adventurer, as a share of the scene width. It breathes and
 * the beast lunges every few seconds: a fixed rhythm, the same in every round.
 */
export function chaseGapAt(elapsedMs: number): number {
  const t = elapsedMs / 1_000;
  const breathing = 0.035 * Math.sin(t * 1.3) + 0.02 * Math.sin(t * 0.47 + 1);
  const cycle = (t + 2.2) % 5.6;
  const lunge = cycle < 1.1 ? Math.sin((cycle / 1.1) * Math.PI) : 0;
  const settle = clamp01(t / 1.2);
  return lerp(0.46, 0.3, settle) + breathing - 0.13 * lunge;
}

// ---------------------------------------------------------------------------
// Layers
// ---------------------------------------------------------------------------

function drawSky(ctx: Ctx, w: number, h: number, palette: Palette, input: FrameInput): void {
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.82);
  sky.addColorStop(0, css(palette.skyTop));
  sky.addColorStop(1, css(palette.skyBottom));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  // Sun by day, moon by night: it sinks as the sceneries go by.
  const cx = w * 0.76;
  const cy = h * (0.2 + 0.07 * Math.min(2, input.tierProgress)) - (input.tierProgress > 2 ? (input.tierProgress - 2) * h * 0.1 : 0);
  const radius = h * 0.075;
  if (input.quality === 'full') {
    const halo = ctx.createRadialGradient(cx, cy, radius * 0.5, cx, cy, radius * 4);
    halo.addColorStop(0, css(palette.glow, 0.55));
    halo.addColorStop(1, css(palette.glow, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(cx - radius * 4, cy - radius * 4, radius * 8, radius * 8);
  }
  ctx.fillStyle = css(palette.glow, 0.95);
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawHills(ctx: Ctx, w: number, h: number, offset: number, color: Rgb, base: number, amplitude: number, salt: number): void {
  ctx.fillStyle = css(color);
  ctx.beginPath();
  ctx.moveTo(0, h);
  const step = Math.max(12, w / 48);
  for (let x = 0; x <= w + step; x += step) {
    const u = (x + offset) / h;
    const y = base + amplitude * (Math.sin(u * 2.1 + salt) * 0.6 + Math.sin(u * 5.3 + salt * 2.7) * 0.28 + Math.sin(u * 11.9 + salt) * 0.12);
    ctx.lineTo(x, h * y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
}

function drawTrees(ctx: Ctx, w: number, h: number, offset: number, palette: Palette, quality: Quality): void {
  const cell = h * 0.46;
  const first = Math.floor(offset / cell) - 1;
  const count = Math.ceil(w / cell) + 3;
  const groundY = h * 0.8;
  for (let i = first; i < first + count; i += 1) {
    const r1 = hash(i, 11);
    const r2 = hash(i, 23);
    const r3 = hash(i, 37);
    const x = i * cell - offset + r1 * cell * 0.6;
    const trunk = h * (0.03 + r2 * 0.03);
    const top = h * (0.1 + r3 * 0.22);
    ctx.fillStyle = css(shade(palette.mid, 0.78));
    // Trunk, slightly flared at the root.
    ctx.beginPath();
    ctx.moveTo(x - trunk * 0.5, top);
    ctx.lineTo(x + trunk * 0.5, top);
    ctx.lineTo(x + trunk * 0.95, groundY);
    ctx.lineTo(x - trunk * 0.95, groundY);
    ctx.closePath();
    ctx.fill();
    // Canopy: a few overlapping discs.
    ctx.fillStyle = css(palette.mid);
    const crown = h * (0.13 + r1 * 0.07);
    for (let k = 0; k < 4; k += 1) {
      const kx = x + (hash(i, 50 + k) - 0.5) * crown * 2.2;
      const ky = top + (hash(i, 70 + k) - 0.6) * crown * 0.9;
      ctx.beginPath();
      ctx.arc(kx, ky, crown * (0.65 + hash(i, 90 + k) * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    if (quality === 'full' && r2 > 0.35) {
      // A liana hanging to the next tree.
      const nx = x + cell * (0.7 + r3 * 0.5);
      ctx.strokeStyle = css(shade(palette.mid, 0.7));
      ctx.lineWidth = Math.max(1.5, h * 0.006);
      ctx.beginPath();
      ctx.moveTo(x, top + crown * 0.5);
      ctx.quadraticCurveTo((x + nx) / 2, top + crown * (1.6 + r1), nx, top + crown * 0.4);
      ctx.stroke();
    }
  }
}

function drawBushes(ctx: Ctx, w: number, h: number, offset: number, color: Rgb, baseline: number, size: number, salt: number): void {
  const cell = h * size * 1.5;
  const first = Math.floor(offset / cell) - 1;
  const count = Math.ceil(w / cell) + 3;
  ctx.fillStyle = css(color);
  for (let i = first; i < first + count; i += 1) {
    const x = i * cell - offset + hash(i, salt) * cell * 0.5;
    const r = h * size * (0.7 + hash(i, salt + 1) * 0.6);
    ctx.beginPath();
    ctx.ellipse(x, h * baseline, r * 1.25, r, 0, Math.PI, 0);
    ctx.ellipse(x + r * 0.9, h * baseline, r * 0.9, r * 0.7, 0, Math.PI, 0);
    ctx.fill();
  }
}

function drawGround(ctx: Ctx, w: number, h: number, offset: number, palette: Palette, quality: Quality): void {
  const groundY = h * 0.8;
  ctx.fillStyle = css(palette.ground);
  ctx.fillRect(0, groundY, w, h - groundY);
  // The trail the adventurer runs on.
  ctx.fillStyle = css(palette.path);
  ctx.fillRect(0, groundY, w, h * 0.055);
  ctx.fillStyle = css(shade(palette.ground, 0.8));
  ctx.fillRect(0, groundY + h * 0.055, w, h * 0.012);
  const cell = h * 0.33;
  const first = Math.floor(offset / cell) - 1;
  const count = Math.ceil(w / cell) + 3;
  for (let i = first; i < first + count; i += 1) {
    const x = i * cell - offset + hash(i, 5) * cell;
    // Pebbles on the trail.
    ctx.fillStyle = css(shade(palette.path, 0.82));
    ctx.beginPath();
    ctx.ellipse(x, groundY + h * (0.02 + hash(i, 6) * 0.025), h * 0.012, h * 0.006, 0, 0, Math.PI * 2);
    ctx.fill();
    if (quality === 'full') {
      // Grass tufts at the edge of the trail.
      ctx.strokeStyle = css(palette.near);
      ctx.lineWidth = Math.max(1.5, h * 0.007);
      const gx = x + cell * 0.4;
      ctx.beginPath();
      for (let k = -1; k <= 1; k += 1) {
        ctx.moveTo(gx, groundY + 1);
        ctx.lineTo(gx + k * h * 0.012, groundY - h * (0.018 + hash(i, 8 + k) * 0.014));
      }
      ctx.stroke();
    }
  }
}

function drawLeaf(ctx: Ctx, x: number, y: number, length: number, angle: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(length * 0.5, -length * 0.26, length, 0);
  ctx.quadraticCurveTo(length * 0.5, length * 0.26, 0, 0);
  ctx.fill();
  ctx.restore();
}

function drawForeground(ctx: Ctx, w: number, h: number, offset: number, palette: Palette): void {
  const cell = h * 1.25;
  const first = Math.floor(offset / cell) - 1;
  const count = Math.ceil(w / cell) + 3;
  ctx.fillStyle = css(palette.front);
  for (let i = first; i < first + count; i += 1) {
    const x = i * cell - offset + hash(i, 301) * cell * 0.5;
    const blades = 5;
    for (let k = 0; k < blades; k += 1) {
      const angle = -Math.PI / 2 + (k - (blades - 1) / 2) * 0.42 + (hash(i, 310 + k) - 0.5) * 0.2;
      drawLeaf(ctx, x, h * 1.03, h * (0.13 + hash(i, 320 + k) * 0.09), angle);
    }
  }
}

function drawFireflies(ctx: Ctx, w: number, h: number, idleMs: number, strength: number, glow: Rgb): void {
  for (let i = 0; i < 16; i += 1) {
    const phase = idleMs / 1_000 + i * 1.7;
    const x = (hash(i, 401) * w + Math.sin(phase * 0.7) * h * 0.05 + w) % w;
    const y = h * (0.3 + hash(i, 402) * 0.45) + Math.cos(phase * 0.9) * h * 0.03;
    const alpha = strength * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(phase * 2.3)));
    ctx.fillStyle = css(glow, alpha * 0.25);
    ctx.beginPath();
    ctx.arc(x, y, h * 0.014, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(255,244,170,${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, h * 0.0045, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawSpeedLines(ctx: Ctx, w: number, h: number, distance: number, speed: number): void {
  const strength = clamp01((speed - 2.2) / 3);
  if (strength <= 0) return;
  ctx.strokeStyle = `rgba(255,255,255,${0.22 * strength})`;
  ctx.lineWidth = Math.max(1, h * 0.004);
  ctx.beginPath();
  for (let i = 0; i < 9; i += 1) {
    const y = h * (0.18 + hash(i, 501) * 0.56);
    const span = w * (0.06 + 0.1 * strength);
    const x = w - ((distance * h * (2.2 + hash(i, 502)) + hash(i, 503) * w * 2) % (w + span * 2)) + span;
    ctx.moveTo(x, y);
    ctx.lineTo(x + span, y);
  }
  ctx.stroke();
}

function drawDust(ctx: Ctx, x: number, y: number, h: number, age: number): void {
  const t = clamp01(age / 900);
  for (let i = 0; i < 7; i += 1) {
    const angle = Math.PI + (i / 6) * Math.PI;
    const reach = h * (0.03 + 0.12 * t) * (0.6 + hash(i, 601) * 0.7);
    ctx.fillStyle = `rgba(236,214,170,${0.55 * (1 - t)})`;
    ctx.beginPath();
    ctx.arc(x + Math.cos(angle) * reach * 1.6, y + Math.sin(angle) * reach * 0.6 - h * 0.01, h * (0.025 + 0.04 * t), 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------
// Frame
// ---------------------------------------------------------------------------

/**
 * Which beast chases at a given position in the sequence of sceneries, and how far it is
 * pushed back: during a change of scenery the old beast drops back, then the new one bursts in.
 */
function beastAt(progress: number): { index: number; slide: number } {
  const fraction = progress - Math.floor(progress);
  const index = Math.min(BEASTS.length - 1, Math.floor(progress + 0.5));
  if (fraction === 0 || progress >= BEASTS.length - 1) return { index, slide: 0 };
  return { index, slide: fraction < 0.5 ? fraction * 2 : 2 - fraction * 2 };
}

export function drawFrame(ctx: Ctx, w: number, h: number, input: FrameInput): void {
  const palette = paletteAt(input.tierProgress);
  const racing = input.phase === 'RUNNING' || input.phase === 'CRASHED' || input.phase === 'VOIDED';
  const stopped = input.stoppedForMs;
  // After the stop the scenery coasts a little, then rests.
  const coast = stopped === null ? 0 : speedAt(input.elapsedMs) * 0.22 * (1 - Math.exp(-stopped / 260));
  const distance = racing ? distanceAt(input.elapsedMs) + coast : 0;
  const speed = input.phase === 'RUNNING' ? speedAt(input.elapsedMs) : 0;
  const scroll = distance * h;
  const full = input.quality === 'full';

  ctx.save();
  if (full && input.phase === 'CRASHED' && stopped !== null && stopped < 420) {
    const shake = (1 - stopped / 420) * h * 0.012;
    ctx.translate(Math.sin(stopped * 0.09) * shake, Math.cos(stopped * 0.13) * shake);
  }

  drawSky(ctx, w, h, palette, input);
  drawHills(ctx, w, h, scroll * 0.06, mix(palette.far, palette.skyBottom, 0.45), 0.5, 0.07, 1.3);
  drawHills(ctx, w, h, scroll * 0.14, palette.far, 0.6, 0.06, 4.1);
  drawTrees(ctx, w, h, scroll * 0.4, palette, input.quality);
  drawBushes(ctx, w, h, scroll * 0.7, palette.near, 0.805, 0.06, 101);
  drawGround(ctx, w, h, scroll, palette, input.quality);

  const groundY = h * 0.835;
  const heroX = w * 0.62;
  const heroSize = h * 0.3;
  const stride = distance * 5.2;

  if (input.phase === 'BETTING' || input.phase === 'IDLE') {
    // The edge of the forest: the adventurer waits; something watches from the bushes.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w * 0.3, h);
    ctx.clip();
    drawBushes(ctx, w, h, -w * 0.02, shade(palette.near, 0.85), 0.87, 0.13, 211);
    ctx.restore();
    const blink = (input.idleMs % 3_400) < 160 ? 0.1 : 1;
    ctx.fillStyle = `rgba(255,214,90,${0.9 * blink})`;
    for (const dx of [0, h * 0.045]) {
      ctx.beginPath();
      ctx.ellipse(w * 0.09 + dx, h * 0.76, h * 0.011, h * 0.007 * blink, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    drawAdventurer(ctx, heroX, groundY, heroSize, { pose: 'idle', cycle: 0, timeMs: input.idleMs, speed: 0 });
  } else {
    const gap = chaseGapAt(input.elapsedMs);
    const beast = beastAt(input.tierProgress);
    const kind = BEASTS[beast.index] ?? BEASTS[0];
    if (kind === undefined) throw new Error('scene: no beast');
    let pose: AdventurerPose = 'run';
    let beastX = heroX - w * (gap + beast.slide * 0.6);
    let beastLift = 0;
    if (input.phase === 'CRASHED' && stopped !== null) {
      // The beast catches up: a leap, then the adventurer is down. Decided by `round.crashed` only.
      const leap = clamp01(stopped / 340);
      beastX = lerp(beastX, heroX - heroSize * 0.78, leap);
      beastLift = Math.sin(leap * Math.PI) * h * 0.09;
      pose = leap >= 1 ? 'caught' : 'stumble';
      if (leap >= 1) drawDust(ctx, heroX, groundY, h, stopped - 340);
    } else if (input.phase === 'VOIDED') {
      pose = 'halt';
    }
    const beastCycle = input.phase === 'RUNNING' ? stride * 0.9 : stride * 0.9 + (stopped !== null && stopped < 340 ? stopped / 60 : 0);
    drawBeast(ctx, beastX, groundY - beastLift, h * kind.size, kind, beastCycle, input.phase !== 'RUNNING' && pose !== 'stumble');
    drawAdventurer(ctx, heroX, groundY, heroSize, { pose, cycle: stride, timeMs: stopped ?? input.idleMs, speed });
  }

  if (full) {
    drawForeground(ctx, w, h, scroll * 1.7, palette);
    if (input.phase === 'RUNNING') drawSpeedLines(ctx, w, h, distance, speed);
    const night = clamp01(input.tierProgress - 2);
    if (night > 0) drawFireflies(ctx, w, h, input.idleMs, night, palette.glow);
    const vignette = ctx.createRadialGradient(w / 2, h * 0.5, h * 0.45, w / 2, h * 0.5, Math.max(w, h) * 0.8);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
  }
  if (input.phase === 'VOIDED') {
    ctx.fillStyle = 'rgba(20,28,34,0.55)';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}
