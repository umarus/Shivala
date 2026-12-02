import { TAU, css, hash } from './kit.js';
import type { Ctx, Quality, Rgb } from './kit.js';

/**
 * The jungle of direction A (« réalisme illustré, plein jour »): a clear, deep forest so that
 * the black bull stays readable on a phone. Several planes move at different speeds: a pale,
 * soft distance, middle trunks and canopy, ferns along the trail, the earth of the trail and
 * dark foliage in front.
 *
 * Nothing is blurred while the game runs. Each plane is painted ONCE into an off-screen canvas
 * (the soft ones at a low resolution, which the browser smooths when it stretches them), then
 * copied every frame. Original shapes drawn in code: no image, no third-party asset.
 */

export type LayerId = 'sky' | 'far' | 'haze' | 'rays' | 'mid' | 'near' | 'ground' | 'dusk' | 'front' | 'frame';

interface LayerSpec {
  /** Width of the repeating tile, in scene heights; `null`: a fixed picture stretched over the scene. */
  readonly tile: number | null;
  /** Share of the scroll of the trail this plane follows. */
  readonly parallax: number;
  /** Resolution the plane is first painted at, as a share of the screen resolution: low = soft. 0: painted directly every frame. */
  readonly resolution: number;
  /** Planes of the full scene only. */
  readonly fullOnly: boolean;
  readonly paint: (ctx: Ctx, width: number, h: number, quality: Quality) => void;
}

/** Top of the earth of the trail, as a share of the scene height. */
export const GROUND_TOP = 0.79;
/** Where the feet land. */
export const TRACK = 0.865;

function blob(ctx: Ctx, x: number, y: number, rx: number, ry: number): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.fill();
}

function trunk(ctx: Ctx, x: number, top: number, bottom: number, width: number, lean: number): void {
  ctx.beginPath();
  ctx.moveTo(x - width * 0.42 + lean, top);
  ctx.lineTo(x + width * 0.42 + lean, top);
  ctx.bezierCurveTo(x + width * 0.5, top + (bottom - top) * 0.6, x + width * 0.55, bottom - width, x + width * 1.15, bottom);
  ctx.lineTo(x - width * 1.15, bottom);
  ctx.bezierCurveTo(x - width * 0.55, bottom - width, x - width * 0.5, top + (bottom - top) * 0.6, x - width * 0.42 + lean, top);
  ctx.closePath();
  ctx.fill();
}

/** A fern: a fan of tapering fronds from one foot. */
function fern(ctx: Ctx, x: number, y: number, height: number, fronds: number, seed: number, color: string, width: number): void {
  ctx.fillStyle = color;
  for (let k = 0; k < fronds; k += 1) {
    const spread = fronds === 1 ? 0 : (k / (fronds - 1)) * 2 - 1;
    const reach = height * (0.74 + hash(seed, 40 + k) * 0.36) * (1 - Math.abs(spread) * 0.3);
    const tipX = x + spread * height * (0.62 + hash(seed, 60 + k) * 0.2);
    const tipY = y - reach * (1 - Math.abs(spread) * 0.22);
    const bendX = x + spread * height * 0.2;
    const bendY = y - reach * 0.98;
    const half = width * (1.15 - Math.abs(spread) * 0.3);
    ctx.beginPath();
    ctx.moveTo(x - half, y);
    ctx.quadraticCurveTo(bendX - half * 0.9, bendY, tipX, tipY);
    ctx.quadraticCurveTo(bendX + half * 1.3, bendY + half * 1.6, x + half, y);
    ctx.closePath();
    ctx.fill();
  }
}

/** A broad leaf, pointed. */
function leaf(ctx: Ctx, x: number, y: number, length: number, angle: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(length * 0.45, -length * 0.3, length, 0);
  ctx.quadraticCurveTo(length * 0.45, length * 0.3, 0, 0);
  ctx.fill();
  ctx.restore();
}

function paintSky(ctx: Ctx, w: number, h: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.85);
  sky.addColorStop(0, '#bfe3d6');
  sky.addColorStop(0.6, '#d9ecc8');
  sky.addColorStop(1, '#eef2c4');
  ctx.fillStyle = sky;
  ctx.fillRect(-h * 0.02, -h * 0.02, w + h * 0.04, h * 1.04);
}

/** Farthest plane: pale crowns and thin pale trunks. */
function paintFar(ctx: Ctx, w: number, h: number): void {
  ctx.fillStyle = 'rgba(127,181,150,0.78)';
  const crowns = 9;
  for (let i = 0; i < crowns; i += 1) {
    const x = ((i + hash(i, 1) * 0.6) / crowns) * w;
    blob(ctx, x, h * (0.2 + hash(i, 2) * 0.12), h * (0.3 + hash(i, 3) * 0.12), h * (0.2 + hash(i, 4) * 0.07));
  }
  const trunks = 11;
  for (let i = 0; i < trunks; i += 1) {
    const x = ((i + 0.2 + hash(i, 5) * 0.6) / trunks) * w;
    trunk(ctx, x, h * 0.18, h * 0.83, h * (0.022 + hash(i, 6) * 0.022), (hash(i, 7) - 0.5) * h * 0.03);
  }
}

/** Between the distance and the middle: a greener veil of crowns and trunks, and the haze low down. */
function paintHaze(ctx: Ctx, w: number, h: number): void {
  ctx.fillStyle = 'rgba(88,152,116,0.82)';
  const crowns = 7;
  for (let i = 0; i < crowns; i += 1) {
    const x = ((i + hash(i, 11) * 0.7) / crowns) * w;
    blob(ctx, x, h * (0.12 + hash(i, 12) * 0.1), h * (0.28 + hash(i, 13) * 0.14), h * (0.17 + hash(i, 14) * 0.07));
  }
  const trunks = 6;
  for (let i = 0; i < trunks; i += 1) {
    const x = ((i + 0.15 + hash(i, 15) * 0.7) / trunks) * w;
    trunk(ctx, x, h * 0.1, h * 0.83, h * (0.034 + hash(i, 16) * 0.02), (hash(i, 17) - 0.5) * h * 0.04);
  }
  // Undergrowth in the distance.
  ctx.fillStyle = 'rgba(104,166,122,0.8)';
  for (let i = 0; i < 12; i += 1) {
    const x = ((i + hash(i, 18)) / 12) * w;
    blob(ctx, x, h * 0.81, h * (0.12 + hash(i, 19) * 0.08), h * (0.06 + hash(i, 20) * 0.05));
  }
  const haze = ctx.createLinearGradient(0, h * 0.52, 0, h * 0.82);
  haze.addColorStop(0, 'rgba(236,244,206,0)');
  haze.addColorStop(1, 'rgba(236,244,206,0.6)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, h * 0.52, w, h * 0.3);
}

/** The glow of the sun and shafts of light slanting down from the upper right. A fixed picture. */
function paintRays(ctx: Ctx, w: number, h: number): void {
  // The sun behind the canopy, upper right.
  const cx = w * 0.79;
  const cy = h * 0.17;
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, h * 0.55);
  glow.addColorStop(0, 'rgba(255,248,206,0.85)');
  glow.addColorStop(0.35, 'rgba(255,246,200,0.4)');
  glow.addColorStop(1, 'rgba(255,246,200,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,247,194,0.2)';
  for (let i = 0; i < 5; i += 1) {
    const top = w * (0.28 + i * 0.19 + hash(i, 31) * 0.05);
    const width = w * (0.045 + hash(i, 32) * 0.05);
    const slant = h * 0.46;
    ctx.beginPath();
    ctx.moveTo(top, -h * 0.04);
    ctx.lineTo(top + width, -h * 0.04);
    ctx.lineTo(top + width * 1.7 - slant, h * 0.88);
    ctx.lineTo(top - width * 0.6 - slant, h * 0.88);
    ctx.closePath();
    ctx.fill();
  }
}

/** Middle plane: dark trunks with a lit edge, the canopy and its sunlit tops, hanging lianas. */
function paintMid(ctx: Ctx, w: number, h: number, quality: Quality): void {
  const trunks = 7;
  for (let i = 0; i < trunks; i += 1) {
    const x = ((i + 0.2 + hash(i, 51) * 0.6) / trunks) * w;
    const width = h * (0.034 + hash(i, 52) * 0.046);
    const lean = (hash(i, 53) - 0.5) * h * 0.04;
    ctx.fillStyle = '#3a4a35';
    trunk(ctx, x, -h * 0.02, h * 0.815, width, lean);
    // Light from the right along the trunk.
    ctx.fillStyle = 'rgba(126,150,104,0.6)';
    ctx.beginPath();
    ctx.moveTo(x + width * 0.2 + lean, 0);
    ctx.lineTo(x + width * 0.42 + lean, 0);
    ctx.bezierCurveTo(x + width * 0.5, h * 0.5, x + width * 0.55, h * 0.815 - width, x + width * 1.1, h * 0.815);
    ctx.lineTo(x + width * 0.6, h * 0.815);
    ctx.bezierCurveTo(x + width * 0.3, h * 0.7, x + width * 0.26, h * 0.4, x + width * 0.2 + lean, 0);
    ctx.closePath();
    ctx.fill();
    if (quality === 'full') {
      // A liana drooping from this trunk.
      ctx.strokeStyle = 'rgba(47,96,66,0.9)';
      ctx.lineWidth = Math.max(1, h * 0.007);
      ctx.beginPath();
      ctx.moveTo(x + lean, h * 0.16);
      ctx.quadraticCurveTo(x + w * 0.05, h * (0.44 + hash(i, 54) * 0.12), x + w * (0.09 + hash(i, 55) * 0.04), h * 0.1);
      ctx.stroke();
    }
  }
  // Canopy: deep green masses along the top, lighter where the sun catches them.
  const crowns = 8;
  for (let i = 0; i < crowns; i += 1) {
    const x = ((i + hash(i, 56) * 0.5) / crowns) * w;
    const y = h * (0.04 + hash(i, 57) * 0.1);
    const rx = h * (0.3 + hash(i, 58) * 0.12);
    const ry = h * (0.15 + hash(i, 59) * 0.07);
    ctx.fillStyle = '#2f7a52';
    blob(ctx, x, y, rx, ry);
    // Clumps of leaves break the lower edge of each crown; the underside is in shade.
    const clumps = quality === 'full' ? 7 : 4;
    for (let k = 0; k < clumps; k += 1) {
      const a = Math.PI * (0.12 + (0.76 * k) / (clumps - 1));
      const r = h * (0.035 + hash(i * 9 + k, 67) * 0.03);
      ctx.fillStyle = k % 2 === 0 ? '#2a6f4a' : '#2f7a52';
      blob(ctx, x + Math.cos(a) * rx * 0.96, y + Math.sin(a) * ry * 0.96, r * 1.5, r);
    }
  }
  ctx.fillStyle = 'rgba(87,165,108,0.85)';
  for (let i = 0; i < 6; i += 1) {
    const x = ((i + 0.3 + hash(i, 60) * 0.5) / 6) * w;
    blob(ctx, x, h * (0.02 + hash(i, 61) * 0.05), h * (0.2 + hash(i, 62) * 0.08), h * (0.07 + hash(i, 63) * 0.03));
  }
  // Bushes at the foot of the trunks.
  ctx.fillStyle = '#3b8759';
  for (let i = 0; i < 9; i += 1) {
    const x = ((i + hash(i, 64)) / 9) * w;
    blob(ctx, x, h * 0.815, h * (0.1 + hash(i, 65) * 0.08), h * (0.05 + hash(i, 66) * 0.05));
  }
}

/** Ferns and broad leaves along the far edge of the trail. Sharp. */
function paintNear(ctx: Ctx, w: number, h: number, quality: Quality): void {
  const count = quality === 'full' ? 12 : 7;
  for (let i = 0; i < count; i += 1) {
    const x = ((i + 0.1 + hash(i, 71) * 0.8) / count) * w;
    const height = h * (0.1 + hash(i, 72) * 0.17);
    const foot = h * (GROUND_TOP + 0.022);
    if (hash(i, 73) > 0.72) {
      // A broad-leaved plant.
      for (let k = 0; k < 5; k += 1) {
        leaf(ctx, x, foot, height * (0.8 + hash(i, 80 + k) * 0.3), -Math.PI / 2 + (k - 2) * 0.48, k % 2 === 0 ? '#2c6b45' : '#377d51');
      }
    } else {
      fern(ctx, x, foot, height, 5, i, '#2c6b45', Math.max(2, h * 0.014));
      if (quality === 'full') fern(ctx, x + h * 0.012, foot, height * 0.7, 3, i + 100, '#4a9763', Math.max(1.5, h * 0.008));
    }
  }
}

/** The earth of the trail: lighter where it is trodden, dappled with light, stones, grass at the edges. */
function paintGround(ctx: Ctx, w: number, h: number, quality: Quality): void {
  const top = h * GROUND_TOP;
  const earth = ctx.createLinearGradient(0, top, 0, h);
  earth.addColorStop(0, '#a27e4d');
  earth.addColorStop(0.45, '#8a6a40');
  earth.addColorStop(1, '#644a2b');
  ctx.fillStyle = earth;
  ctx.fillRect(0, top, w, h - top);
  // The trodden strip, where the chase runs.
  ctx.fillStyle = 'rgba(206,174,120,0.6)';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.82);
  ctx.bezierCurveTo(w * 0.25, h * 0.808, w * 0.45, h * 0.83, w * 0.7, h * 0.815);
  ctx.bezierCurveTo(w * 0.85, h * 0.808, w * 0.93, h * 0.822, w, h * 0.82);
  ctx.lineTo(w, h * 0.9);
  ctx.bezierCurveTo(w * 0.8, h * 0.912, w * 0.5, h * 0.893, w * 0.3, h * 0.905);
  ctx.bezierCurveTo(w * 0.15, h * 0.912, w * 0.06, h * 0.898, 0, h * 0.9);
  ctx.closePath();
  ctx.fill();
  // Dark line where the earth meets the undergrowth.
  ctx.fillStyle = 'rgba(52,40,20,0.35)';
  ctx.fillRect(0, top, w, h * 0.012);
  const spots = quality === 'full' ? 18 : 8;
  for (let i = 0; i < spots; i += 1) {
    const x = ((i + hash(i, 91)) / spots) * w;
    const y = h * (0.825 + hash(i, 92) * 0.15);
    if (i % 3 === 0) {
      // A patch of sun.
      ctx.fillStyle = 'rgba(240,214,150,0.3)';
      blob(ctx, x, y, h * (0.05 + hash(i, 93) * 0.05), h * 0.012);
    } else {
      // A stone, lit from the right.
      const r = h * (0.006 + hash(i, 94) * 0.007);
      ctx.fillStyle = '#6a5235';
      blob(ctx, x, y, r * 1.5, r);
      ctx.fillStyle = '#b79a6a';
      blob(ctx, x + r * 0.3, y - r * 0.3, r * 0.9, r * 0.5);
    }
  }
  if (quality === 'full') {
    // Tufts of grass on both edges of the trail.
    for (let i = 0; i < 16; i += 1) {
      const x = ((i + hash(i, 95)) / 16) * w;
      fern(ctx, x, top + h * 0.012, h * (0.022 + hash(i, 96) * 0.02), 3, i + 300, '#3a7a4c', Math.max(1.2, h * 0.005));
    }
  }
}

/** Dark foliage in front of the trail: it frames the chase without hiding it. */
function paintFront(ctx: Ctx, w: number, h: number): void {
  const count = 5;
  for (let i = 0; i < count; i += 1) {
    const x = ((i + 0.15 + hash(i, 111) * 0.7) / count) * w;
    const height = h * (0.1 + hash(i, 112) * 0.07);
    fern(ctx, x, h * 1.035, height, 5, i + 500, '#123a26', Math.max(2.5, h * 0.017));
    fern(ctx, x + h * 0.02, h * 1.04, height * 0.7, 3, i + 600, '#1c4d33', Math.max(2, h * 0.011));
  }
}

/** Fixed frame: overhanging leaves in the top corners and a soft darkening of the edges. */
function paintFrame(ctx: Ctx, w: number, h: number): void {
  const vignette = ctx.createRadialGradient(w / 2, h * 0.52, h * 0.5, w / 2, h * 0.52, Math.max(w, h) * 0.78);
  vignette.addColorStop(0, 'rgba(10,26,18,0)');
  vignette.addColorStop(1, 'rgba(10,26,18,0.4)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1e4a33';
  blob(ctx, w * 0.02, -h * 0.02, h * 0.3, h * 0.12);
  blob(ctx, w * 0.99, -h * 0.01, h * 0.36, h * 0.15);
  for (let k = 0; k < 4; k += 1) {
    leaf(ctx, w * 0.02 + k * h * 0.07, h * 0.06, h * 0.13, 0.5 + k * 0.22, '#1e4a33');
    leaf(ctx, w * 0.98 - k * h * 0.08, h * 0.09, h * 0.14, Math.PI - 0.5 - k * 0.2, '#1e4a33');
  }
}

/**
 * The daylight sunk to a heavy late afternoon, at full strength: a dark, warm veil laid over
 * the scenery, more or less opaque as the tiers go by. A fixed picture.
 */
function paintDusk(ctx: Ctx, w: number, h: number): void {
  const veil = ctx.createLinearGradient(0, 0, 0, h);
  veil.addColorStop(0, 'rgba(30,20,34,0.7)');
  veil.addColorStop(0.42, 'rgba(104,48,22,0.5)');
  veil.addColorStop(0.76, 'rgba(226,128,44,0.4)');
  veil.addColorStop(0.82, 'rgba(120,62,26,0.42)');
  veil.addColorStop(1, 'rgba(40,20,12,0.62)');
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, w, h);
}

const LAYERS: Readonly<Record<LayerId, LayerSpec>> = {
  sky: { tile: null, parallax: 0, resolution: 0, fullOnly: false, paint: paintSky },
  far: { tile: 3.1, parallax: 0.06, resolution: 0.09, fullOnly: false, paint: paintFar },
  haze: { tile: 3.7, parallax: 0.15, resolution: 0.16, fullOnly: true, paint: paintHaze },
  rays: { tile: null, parallax: 0, resolution: 0.12, fullOnly: true, paint: paintRays },
  mid: { tile: 4.3, parallax: 0.34, resolution: 0.45, fullOnly: false, paint: paintMid },
  near: { tile: 3.3, parallax: 0.72, resolution: 1, fullOnly: false, paint: paintNear },
  ground: { tile: 3.9, parallax: 1, resolution: 1, fullOnly: false, paint: paintGround },
  dusk: { tile: null, parallax: 0, resolution: 0.25, fullOnly: false, paint: paintDusk },
  front: { tile: 4.7, parallax: 1.65, resolution: 1, fullOnly: true, paint: paintFront },
  frame: { tile: null, parallax: 0, resolution: 0.3, fullOnly: true, paint: paintFrame },
};

/** Planes of each mode, back to front. */
export function layersOf(quality: Quality): readonly LayerId[] {
  return (Object.keys(LAYERS) as LayerId[]).filter((id) => quality === 'full' || !LAYERS[id].fullOnly);
}

/** A canvas the scenery can paint into and copy from. */
export interface LayerCanvas {
  width: number;
  height: number;
  getContext(kind: '2d'): Ctx | null;
}

interface Picture {
  readonly canvas: LayerCanvas;
  /** Width of the tile on screen, in CSS pixels. */
  readonly span: number;
}

/**
 * The planes of the scenery for one size of scene. With a canvas factory (the browser), each
 * plane is painted once off screen, at the resolution of the screen, and copied pixel for pixel
 * every frame: the cheapest thing a canvas can do. A soft plane is painted small, then
 * stretched ONCE into its picture — that is all its blur costs. Without a factory (essais),
 * each plane is painted directly: the same shapes, slowly, and sharp.
 */
export class Backdrop {
  readonly #pictures = new Map<LayerId, Picture>();
  readonly #w: number;
  readonly #h: number;
  readonly #ratio: number;
  readonly #quality: Quality;

  constructor(w: number, h: number, quality: Quality, ratio = 1, createCanvas: ((width: number, height: number) => LayerCanvas) | null = null) {
    this.#w = w;
    this.#h = h;
    this.#ratio = ratio;
    this.#quality = quality;
    this.#createCanvas = createCanvas;
    if (createCanvas === null) return;
    for (const id of layersOf(quality)) {
      const spec = LAYERS[id];
      // The sky is one gradient: filling it directly is cheaper than copying a picture.
      if (spec.resolution <= 0) continue;
      // A whole number of screen pixels, so that tiles are copied without resampling.
      const pixels = spec.tile === null ? Math.round(w * ratio) : Math.round(spec.tile * h * ratio);
      const span = pixels / ratio;
      const canvas = createCanvas(pixels, Math.max(2, Math.round(h * ratio)));
      const ctx = canvas.getContext('2d');
      if (ctx === null) continue;
      const paintInto = (target: Ctx, scaleX: number, scaleY: number): void => {
        target.scale(scaleX, scaleY);
        // A tile repeats: paint its neighbours too, so that what overhangs an edge comes back on the other.
        for (const copy of spec.tile === null ? [0] : [-1, 0, 1]) {
          target.save();
          target.translate(copy * span, 0);
          spec.paint(target, span, h, quality);
          target.restore();
        }
      };
      if (spec.resolution >= 1) {
        paintInto(ctx, canvas.width / span, canvas.height / h);
      } else {
        const small = createCanvas(Math.max(2, Math.round(canvas.width * spec.resolution)), Math.max(2, Math.round(canvas.height * spec.resolution)));
        const smallCtx = small.getContext('2d');
        if (smallCtx === null) continue;
        paintInto(smallCtx, small.width / span, small.height / h);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(small as unknown as CanvasImageSource, 0, 0, canvas.width, canvas.height);
      }
      this.#pictures.set(id, { canvas, span });
    }
  }

  readonly #createCanvas: ((width: number, height: number) => LayerCanvas) | null;
  readonly #sprites = new Map<string, LayerCanvas>();

  /**
   * A soft round puff (dust, breath). In the browser: a small picture of a fading disc, made
   * once per colour and copied; otherwise two flat discs.
   */
  puff(ctx: Ctx, x: number, y: number, radius: number, color: Rgb, alpha: number): void {
    if (alpha <= 0.01 || radius <= 0) return;
    // A few shades are enough: the colour drifts slowly with the daylight.
    const key = css([Math.round(color[0] / 8) * 8, Math.round(color[1] / 8) * 8, Math.round(color[2] / 8) * 8]);
    let sprite = this.#sprites.get(key);
    if (sprite === undefined && this.#createCanvas !== null && this.#quality === 'full') {
      const size = 64;
      const made = this.#createCanvas(size, size);
      const paint = made.getContext('2d');
      if (paint !== null) {
        const fade = paint.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        fade.addColorStop(0, css(color, 1));
        fade.addColorStop(0.45, css(color, 0.6));
        fade.addColorStop(1, css(color, 0));
        paint.fillStyle = fade;
        paint.fillRect(0, 0, size, size);
        this.#sprites.set(key, made);
        sprite = made;
      }
    }
    if (sprite !== undefined) {
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.drawImage(sprite as unknown as CanvasImageSource, x - radius, y - radius, radius * 2, radius * 2);
      ctx.globalAlpha = 1;
      return;
    }
    ctx.fillStyle = css(color, Math.min(1, alpha) * 0.3);
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.72, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.44, 0, TAU);
    ctx.fill();
  }

  /** Size of one screen pixel, in CSS pixels: what the camera tremble is rounded to. */
  get pixel(): number {
    return 1 / this.#ratio;
  }

  /** True when this backdrop was built for this size and mode. */
  fits(w: number, h: number, quality: Quality): boolean {
    return this.#w === w && this.#h === h && this.#quality === quality;
  }

  /**
   * Draws one plane, scrolled by `scroll` CSS pixels of trail. `margin`: extra cover around
   * the scene when the camera trembles; `shift`: the tremble itself, which a fixed picture
   * (light, veil, frame) does not follow.
   */
  draw(ctx: Ctx, id: LayerId, scroll: number, margin = 0, shift: readonly [number, number] = [0, 0]): void {
    const spec = LAYERS[id];
    if (spec.fullOnly && this.#quality !== 'full') return;
    const w = this.#w;
    const h = this.#h;
    const picture = this.#pictures.get(id);
    if (spec.tile === null) {
      if (picture !== undefined) ctx.drawImage(picture.canvas as unknown as CanvasImageSource, -shift[0], -shift[1], w, h);
      else spec.paint(ctx, w, h, this.#quality);
      return;
    }
    const span = picture?.span ?? Math.round(spec.tile * h);
    const offset = (((scroll * spec.parallax) % span) + span) % span;
    for (let x = offset < margin ? -offset - span : -offset; x < w + margin; x += span) {
      // On a whole screen pixel: a straight copy.
      const left = Math.round(x * this.#ratio) / this.#ratio;
      if (picture !== undefined) {
        ctx.drawImage(picture.canvas as unknown as CanvasImageSource, left, 0, span, h);
      } else {
        ctx.save();
        ctx.translate(left, 0);
        spec.paint(ctx, span, h, this.#quality);
        ctx.restore();
      }
    }
  }
}
