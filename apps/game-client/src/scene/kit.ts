/** Small drawing and arithmetic helpers shared by the scene. */

export type Ctx = CanvasRenderingContext2D;
export type Quality = 'full' | 'light';
export type Point = readonly [number, number];
export type Rgb = readonly [number, number, number];

export const TAU = Math.PI * 2;

export const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};
/** Fractional part, always in [0, 1). */
export const frac = (value: number): number => value - Math.floor(value);

export const css = (color: Rgb, alpha = 1): string =>
  `rgba(${Math.round(color[0])},${Math.round(color[1])},${Math.round(color[2])},${alpha})`;

/** Deterministic pseudo-random number in [0, 1) for a cell of the scenery. Decoration only. */
export function hash(cell: number, salt: number): number {
  let h = (Math.imul(cell | 0, 374_761_393) + Math.imul(salt | 0, 668_265_263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
}
