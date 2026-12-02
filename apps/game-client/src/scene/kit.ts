/**
 * Small drawing and geometry helpers shared by the runner, the bull and the scenery. Canvas
 * primitives only: no image, no font, no third-party asset.
 */

export type Ctx = CanvasRenderingContext2D;
export type Quality = 'full' | 'light';
export type Point = readonly [number, number];
export type Rgb = readonly [number, number, number];

/** A figure (runner, bull) is drawn in a local space this many units tall. */
export const FIGURE_UNITS = 100;

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};
/** Fractional part, always in [0, 1). */
export const frac = (value: number): number => value - Math.floor(value);

export const rgb = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const css = (color: Rgb, alpha = 1): string =>
  `rgba(${Math.round(color[0])},${Math.round(color[1])},${Math.round(color[2])},${alpha})`;

/** Deterministic pseudo-random number in [0, 1) for a cell of the scenery. Decoration only. */
export function hash(cell: number, salt: number): number {
  let h = (Math.imul(cell | 0, 374_761_393) + Math.imul(salt | 0, 668_265_263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
}

/** A periodic curve through keys `[phase in [0, 1), value]`, smooth (Catmull-Rom) and looping. */
export function loop(keys: readonly Point[], phase: number): number {
  const p = frac(phase);
  const n = keys.length;
  const key = (i: number): Point => {
    const wrapped = ((i % n) + n) % n;
    const k = keys[wrapped] ?? [0, 0];
    return [k[0] + Math.floor(i / n), k[1]];
  };
  let i = n - 1;
  for (let k = 0; k < n; k += 1) {
    if ((keys[k]?.[0] ?? 0) > p) {
      i = k - 1;
      break;
    }
  }
  const [t0, v0] = key(i - 1);
  const [t1, v1] = key(i);
  const [t2, v2] = key(i + 1);
  const [t3, v3] = key(i + 2);
  const span = t2 - t1;
  const u = span <= 0 ? 0 : (p - t1) / span;
  // Tangents by finite differences over the neighbouring keys (non-uniform spacing).
  const m1 = ((v2 - v0) / (t2 - t0)) * span;
  const m2 = ((v3 - v1) / (t3 - t1)) * span;
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * v2 + (u3 - u2) * m2;
}

/** End of a segment of length `length` hanging from `from`, `angle` from the vertical, positive forward. */
export function swing(from: Point, angle: number, length: number): Point {
  return [from[0] + Math.sin(angle) * length, from[1] + Math.cos(angle) * length];
}

/** `point` (relative to `origin`) turned by `angle` (clockwise on screen) around `origin`. */
export function turn(origin: Point, point: Point, angle: number): Point {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [origin[0] + point[0] * c - point[1] * s, origin[1] + point[0] * s + point[1] * c];
}

/** A limb segment: a tapered capsule from `a` (radius `ra`) to `b` (radius `rb`). */
export function capsule(ctx: Ctx, a: Point, ra: number, b: Point, rb: number): void {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  ctx.beginPath();
  ctx.arc(a[0], a[1], ra, angle + Math.PI / 2, angle - Math.PI / 2);
  ctx.arc(b[0], b[1], rb, angle - Math.PI / 2, angle + Math.PI / 2);
  ctx.closePath();
  ctx.fill();
}

export interface Tones {
  readonly dark: string;
  readonly base: string;
  readonly light: string;
}

/** Direction the light comes from (upper right), as a unit vector on screen. */
export const LIGHT: Point = [0.53, -0.85];

/**
 * A limb segment with volume: its shadow side first, then the lit side shifted towards the
 * light, then a thin highlight. `detail` false: one flat fill (far limbs, light mode).
 */
export function limb(ctx: Ctx, a: Point, ra: number, b: Point, rb: number, tones: Tones, detail: boolean): void {
  if (!detail) {
    ctx.fillStyle = tones.base;
    capsule(ctx, a, ra, b, rb);
    return;
  }
  ctx.fillStyle = tones.dark;
  capsule(ctx, a, ra, b, rb);
  ctx.fillStyle = tones.base;
  const k = 0.24;
  capsule(ctx, [a[0] + LIGHT[0] * ra * k, a[1] + LIGHT[1] * ra * k], ra * (1 - k), [b[0] + LIGHT[0] * rb * k, b[1] + LIGHT[1] * rb * k], rb * (1 - k));
  ctx.strokeStyle = tones.light;
  ctx.lineWidth = Math.min(ra, rb) * 0.42;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(a[0] + LIGHT[0] * ra * 0.5, a[1] + LIGHT[1] * ra * 0.5);
  ctx.lineTo(b[0] + LIGHT[0] * rb * 0.5, b[1] + LIGHT[1] * rb * 0.5);
  ctx.stroke();
}

/** Shadow cast on the ground. */
export function groundShadow(ctx: Ctx, x: number, y: number, halfWidth: number, halfHeight: number, alpha: number): void {
  ctx.fillStyle = `rgba(38,26,12,${alpha})`;
  ctx.beginPath();
  ctx.ellipse(x, y, halfWidth, halfHeight, 0, 0, TAU);
  ctx.fill();
}
