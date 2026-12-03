import { HORIZON, TRACK } from './art.js';
import type { Picture, PictureName, SceneArt, SkyPlaneSpec } from './art.js';
import { TAU, css, hash } from './kit.js';
import type { Ctx, Quality, Rgb } from './kit.js';

/**
 * What the scene derives ONCE from the loaded pictures for a size of canvas, so that a frame
 * only copies pixels (`drawImage`), never computes them:
 *
 * - the planes the pipeline cut out of the owner's backdrop, resampled to the screen: open
 *   sky, band of the horizon, two banks of clouds;
 * - the ground: the plain the pipeline projected in true perspective from the owner's
 *   top-down texture, laid at the size of the screen with room for one period of its bottom
 *   row (a frame moves it with a shear, never resamples it), or, from a ground that tiles, bands
 *   that run faster and faster from the horizon to the camera; each with a copy blurred along
 *   the run for the high speeds;
 * - planes made here, in keeping with a plain at night under a low amber light: stars, a far
 *   relief, low mist, marks of light on the track; and, from the objects the owner had shot on
 *   green (`props`), mesas, dead trees and rocks on the horizon, dry grass, rocks and posts that
 *   pass close to the camera;
 * - the light on the figures: their amber rim and the shadow they cast towards the camera;
 * - the vignette and the soft sprites of the dust.
 *
 * Rebuilt when the canvas changes size or mode, or when a picture arrives.
 */

export type CanvasFactory = (width: number, height: number) => HTMLCanvasElement;

/** A horizontal strip that tiles: where it goes (CSS pixels) and how fast it follows the ground. */
export interface Strip {
  readonly picture: Picture;
  /** Blurred along the run, for the high speeds; `null` when there is none. */
  readonly blurred: Picture | null;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Share of the scroll of the ground this strip follows. */
  readonly parallax: number;
  /** Device pixels per CSS pixel: the strip is copied on whole device pixels, without resampling. */
  readonly snap: number;
}

/** A picture laid once across the scene (a gradient): where it goes, in CSS pixels. */
export interface Wash {
  readonly picture: Picture;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The plain in true perspective, one picture at the size of the screen. A frame draws it with
 * a shear: its row `j` (from its top, the horizon) slides by `(scroll mod period) * j / track`,
 * so the row of the feet runs with the ground and every row comes back where it was after one
 * period at the feet. It is wider than the scene by the period of its bottom row (on the
 * right) and by `pad` on each side (the blur runs off the edges there). Nothing in it tiles.
 */
export interface Plain {
  readonly picture: Picture;
  /** Blurred along the run, more so towards the camera; `null` when there is none. */
  readonly blurred: Picture | null;
  /** Left edge and top on screen, CSS pixels: `x` is `-pad`, less the overscan. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Rows under the top where the feet are, and the width of one tile of the ground there (CSS pixels). */
  readonly track: number;
  readonly period: number;
}

/**
 * Patches of the plain: wide, soft areas of darker (damp, in shadow) and paler (dusty) earth,
 * pre-rendered once and moved with the same shear as the plain but on a longer period
 * (`PATCH_PERIOD_RATIO` times the period of the stones, a number that shares no small
 * multiple with 1): the stones come back every period, never under the same patches.
 */
export const PATCH_PERIOD_RATIO = 1.618;
/** How much the patches show (alpha of their darkest and palest places). */
export const PATCH_STRENGTH = 0.3;
/** The patches are computed this many times smaller than the scene, and stretched back. */
const PATCH_SHRINK = 2;
const PATCH_DUST: Rgb = [150, 122, 94];
const PATCH_DARK: Rgb = [6, 5, 4];
/** Cells of the noise across one period of a row, and per unit of depth (1: the row of the feet). */
const PATCH_CELLS: readonly (readonly [number, number, number])[] = [
  [3, 1.6, 0.7],
  [7, 3.4, 0.3],
];

/**
 * The patches as RGBA pixels, `width` × `height`, the horizon on the top row. Row `j` repeats
 * every `period * (j + 0.5) / track` pixels — exactly what the shear needs to bring it back
 * where it was after one period at the feet — and shows the noise at its depth (`track / row`).
 * Absent near the horizon, where the plain fades into the panorama. Pure and deterministic.
 */
export function groundPatches(width: number, height: number, track: number, period: number, strength = PATCH_STRENGTH): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const smoothstep = (t: number): number => {
    const u = Math.max(0, Math.min(1, t));
    return u * u * (3 - 2 * u);
  };
  for (let j = 0; j < height; j += 1) {
    const row = j + 0.5;
    const fade = smoothstep((row / track - 0.18) / 0.3);
    if (fade <= 0) continue;
    const rowPeriod = (period * row) / track;
    const depth = track / row;
    for (let x = 0; x < width; x += 1) {
      const turns = (x + 0.5) / rowPeriod;
      let n = 0;
      for (let octave = 0; octave < PATCH_CELLS.length; octave += 1) {
        const [across, deep, weight] = PATCH_CELLS[octave] ?? [1, 1, 0];
        const u = (turns - Math.floor(turns)) * across;
        const v = depth * deep;
        const i0 = Math.floor(u);
        const k0 = Math.floor(v);
        const fu = smoothstep(u - i0);
        const fv = smoothstep(v - k0);
        const i1 = (i0 + 1) % across;
        const a = hash(i0 + across * k0, 71 + octave);
        const b = hash(i1 + across * k0, 71 + octave);
        const c = hash(i0 + across * (k0 + 1), 71 + octave);
        const d = hash(i1 + across * (k0 + 1), 71 + octave);
        const top = a + (b - a) * fu;
        const bottom = c + (d - c) * fu;
        n += weight * ((top + (bottom - top) * fv) * 2 - 1);
      }
      // Distinct patches with soft edges, plain earth between them.
      const shaped = Math.sign(n) * smoothstep((Math.abs(n) - 0.12) / 0.4);
      const colour = shaped < 0 ? PATCH_DARK : PATCH_DUST;
      const alpha = Math.abs(shaped) * strength * fade * (shaped < 0 ? 1 : 0.55);
      const o = (j * width + x) * 4;
      out[o] = colour[0];
      out[o + 1] = colour[1];
      out[o + 2] = colour[2];
      out[o + 3] = Math.round(alpha * 255);
    }
  }
  return out;
}

export type PuffKind = 'dust' | 'lit' | 'pale' | 'ember' | 'shadow';

export const PUFF_COLOURS: Readonly<Record<PuffKind, Rgb>> = {
  dust: [150, 122, 94],
  lit: [232, 168, 96],
  pale: [236, 226, 210],
  ember: [255, 150, 40],
  shadow: [0, 0, 0],
};

/** The figures the light is prepared for. */
export type FigureName = Extract<PictureName, 'runnerRun' | 'runnerHalt' | 'runnerDown' | 'runnerFall' | 'bisonRun' | 'bisonHalt' | 'bisonStart' | 'bisonBrake'>;
const FIGURES: readonly FigureName[] = ['runnerRun', 'runnerHalt', 'runnerDown', 'runnerFall', 'bisonRun', 'bisonHalt', 'bisonStart', 'bisonBrake'];
/** The sheets of the filmed transitions are stored smaller than the loops: their rim is thinner by as much. */
const zoomOf = (art: SceneArt, name: FigureName): number => (name === 'runnerFall' ? art.spec.runner.fall?.zoom : name === 'bisonStart' ? art.spec.bison.start?.zoom : name === 'bisonBrake' ? art.spec.bison.brake?.zoom : 1) ?? 1;

/** The shadows are kept at this share of the size of the sheets. */
const SHADOW_SCALE = 0.5;
/** What was worked out for a sheet of a figure: its dark copy and, in the full scene, its amber rim. */
const lights = new WeakMap<Picture, { shadow: Picture; rim: Picture | null }>();

/** Overscan around the scene, in scene heights: room for the camera tremble. */
export const OVERSCAN = 0.014;

/** Share of the scroll of the ground each far plane follows: the farther, the slower. */
export const SKY_PARALLAX = 0.004;
export const CLOUDS_FAR_PARALLAX = 0.01;
export const CLOUDS_NEAR_PARALLAX = 0.022;
const RELIEF_PARALLAX = 0.02;
const LANDMARKS_PARALLAX = 0.045;
export const MIST_PARALLAX = 0.06;
/** What passes between the chase and the camera goes faster than the ground under the feet. */
const NEAR_PARALLAX = 2.3;
const NEAREST_PARALLAX = 3.4;

const RIM: Rgb = [255, 140, 44];
const HAZE: Rgb = [206, 142, 92];
const HOT: Rgb = [255, 146, 48];
const SILHOUETTE: Rgb = [13, 10, 9];

// ---------------------------------------------------------------------------
// The ground in perspective
// ---------------------------------------------------------------------------

export interface Band {
  /** Top and bottom of the band, as shares of the height of the ground (0: the horizon). */
  readonly top: number;
  readonly bottom: number;
  /** Where the band has finished fading in over the one behind it. */
  readonly solid: number;
  readonly parallax: number;
}

/**
 * Cuts the ground in bands, from the horizon (0) to the bottom of the scene (1). Seen from a
 * camera that runs along it, a point of a plain slides on the screen in proportion to its
 * distance under the horizon: the speed of a band is that of its middle row, and the band
 * whose middle is the row of the feet (`track`) runs exactly with the ground. `above` is the
 * number of bands between the horizon and that one: the more, the smoother the perspective.
 */
export function groundBands(above: number, track: number, overlap = 0.22): readonly Band[] {
  const step = track / (above + 0.5);
  const bands: Band[] = [];
  for (let j = 0; j * step < 1; j += 1) {
    const top = j === 0 ? 0 : j * step - overlap * step;
    bands.push({ top, solid: j === 0 ? 0 : j * step + overlap * step, bottom: Math.min(1, (j + 1) * step + overlap * step), parallax: (j + 0.5) / (above + 0.5) });
  }
  return bands;
}

/** Share of the height of the ground where the feet land. */
export const TRACK_ON_GROUND = (TRACK - HORIZON) / (1 - HORIZON);
const BANDS_ABOVE: Readonly<Record<Quality, number>> = { full: 8, light: 2 };

// ---------------------------------------------------------------------------

export class Planes {
  /** The open sky with the band of the horizon laid on it: they are both too far to move apart. */
  readonly sky: Strip | null;
  /** The band of the horizon alone: its light is added to the sky when the glow rises. */
  readonly horizon: Strip | null;
  readonly cloudsFar: Strip | null;
  readonly cloudsNear: Strip | null;
  /** On the horizon, back to front: a far relief with its mesas, then dead trees and rocks. */
  readonly distance: readonly Strip[];
  /** The haze that lies on the horizon and on the far ground. */
  readonly haze: Wash;
  /** The glow that rises over the horizon and spreads on the far ground with the tiers. */
  readonly glow: Wash;
  /** Wisps of mist that drift over the far ground; `null` in the light mode. */
  readonly mist: Strip | null;
  /** The ground in bands, when it is a strip that tiles; empty when `plain` is set. */
  readonly ground: readonly Strip[];
  /** The ground in true perspective, when the pipeline projected it; `null` otherwise. */
  readonly plain: Plain | null;
  /** Patches of darker and paler earth over the plain, on their own period (`groundPatches`); `null` without the plain. */
  readonly patches: Plain | null;
  /** Marks of light lying on the track: they pass with the ground. */
  readonly marks: Strip;
  /** What passes close to the camera, back to front. */
  readonly near: readonly Strip[];
  readonly rims: Readonly<Partial<Record<FigureName, Picture>>>;
  /** Dark, soft copies of the figures, for the shadow they cast; `shadowScale` times their size. */
  readonly shadows: Readonly<Partial<Record<FigureName, Picture>>>;
  readonly shadowScale: number;
  readonly vignette: Wash | null;
  readonly puffs: Readonly<Record<PuffKind, Picture>>;
  /** Device pixels per CSS pixel. */
  readonly ratio: number;
  readonly #key: string;

  constructor(width: number, height: number, quality: Quality, ratio: number, art: SceneArt, version: number, createCanvas: CanvasFactory) {
    this.#key = Planes.key(width, height, quality, version);
    this.ratio = ratio;
    const full = quality === 'full';
    const margin = Math.ceil(height * OVERSCAN);
    const contextOf = (canvas: HTMLCanvasElement): Ctx => {
      const ctx = canvas.getContext('2d');
      if (ctx === null) throw new Error('scene: no 2D context');
      ctx.imageSmoothingQuality = 'high';
      return ctx;
    };
    /** A canvas of device pixels. */
    const raw = (w: number, h: number): [HTMLCanvasElement, Ctx] => {
      const canvas = createCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
      return [canvas, contextOf(canvas)];
    };
    const canvasOf = (cssWidth: number, cssHeight: number): [HTMLCanvasElement, Ctx] => raw(cssWidth * ratio, cssHeight * ratio);
    /** A canvas to draw on in CSS pixels; `shrink` paints it smaller: stretched back, it is soft. */
    const drawing = (cssWidth: number, cssHeight: number, shrink = 1): [HTMLCanvasElement, Ctx] => {
      const [canvas, ctx] = raw((cssWidth * ratio) / shrink, (cssHeight * ratio) / shrink);
      ctx.scale(canvas.width / cssWidth, canvas.height / cssHeight);
      return [canvas, ctx];
    };
    /** The canvas smeared along the run, going around its ends: a box blur made of shifted copies. */
    const smeared = (canvas: HTMLCanvasElement, reach: number, taps = 14): HTMLCanvasElement => {
      const [soft, ctx] = raw(canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 1 / taps;
      for (let i = 0; i < taps; i += 1) {
        const dx = Math.round((i / (taps - 1) - 0.5) * reach);
        ctx.drawImage(canvas, dx, 0);
        if (dx !== 0) ctx.drawImage(canvas, dx + (dx > 0 ? -canvas.width : canvas.width), 0);
      }
      return soft;
    };
    /** The canvas smeared along the run by slices of rows, each by `reachAt` its middle row (0: left sharp); no wrap. */
    const smearedRows = (canvas: HTMLCanvasElement, reachAt: (row: number) => number, slices: number, taps: number): HTMLCanvasElement => {
      const [soft, ctx] = raw(canvas.width, canvas.height);
      ctx.drawImage(canvas, 0, 0);
      const sliceHeight = Math.ceil(canvas.height / slices);
      for (let r0 = 0; r0 < canvas.height; r0 += sliceHeight) {
        const r1 = Math.min(canvas.height, r0 + sliceHeight);
        const reach = reachAt((r0 + r1) / 2);
        if (reach < 1) continue;
        ctx.clearRect(0, r0, canvas.width, r1 - r0);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 1 / taps;
        for (let i = 0; i < taps; i += 1) ctx.drawImage(canvas, 0, r0, canvas.width, r1 - r0, Math.round((i / (taps - 1) - 0.5) * reach), r0, canvas.width, r1 - r0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
      return soft;
    };
    /**
     * A strip from its canvas. Everything is prepared at the size of the screen and placed on
     * whole device pixels: a frame copies it as it is, which costs far less than resampling it.
     */
    const stripOf = (canvas: HTMLCanvasElement, blurred: Picture | null, y: number, parallax: number): Strip => ({
      picture: canvas,
      blurred,
      y: Math.round(y * ratio) / ratio,
      width: canvas.width / ratio,
      height: canvas.height / ratio,
      parallax,
      snap: ratio,
    });
    /** A canvas painted small (soft), stretched once to its size on screen. */
    const grown = (canvas: HTMLCanvasElement, cssWidth: number, cssHeight: number): HTMLCanvasElement => {
      const [big, ctx] = canvasOf(cssWidth, cssHeight);
      ctx.drawImage(canvas, 0, 0, big.width, big.height);
      return big;
    };
    /** A vertical gradient across the whole scene, overscan included. */
    const wash = (y: number, h: number, stops: readonly (readonly [number, Rgb, number])[]): Wash => {
      const [canvas, ctx] = canvasOf(width + margin * 2, h);
      const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
      for (const [at, colour, alpha] of stops) gradient.addColorStop(at, css(colour, alpha));
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return { picture: canvas, x: -margin, y: Math.round(y * ratio) / ratio, width: canvas.width / ratio, height: canvas.height / ratio };
    };
    /** Draws something that may straddle the end of a strip `span` wide: again at the other end. */
    const around = (span: number, x: number, reach: number, draw: (x: number) => void): void => {
      draw(x);
      if (x - reach < 0) draw(x + span);
      if (x + reach > span) draw(x - span);
    };

    const horizonY = height * HORIZON;
    const skyTop = -margin;
    const skyHeight = horizonY + margin;

    // --- The planes of the sky: each lands where the pipeline cut it from the backdrop.
    const skyPlane = (picture: Picture | null, spec: SkyPlaneSpec | undefined, parallax: number): Strip | null => {
      if (picture === null || spec === undefined) return null;
      const planeHeight = Math.ceil((spec.bottom - spec.top) * skyHeight);
      const planeWidth = Math.round((planeHeight * spec.w) / spec.h);
      const [canvas, ctx] = canvasOf(planeWidth, planeHeight);
      ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
      return stripOf(canvas, null, skyTop + spec.top * skyHeight, parallax);
    };
    this.sky = skyPlane(art.pictures.sky, art.spec.sky, SKY_PARALLAX);
    this.horizon = skyPlane(art.pictures.horizon, art.spec.horizon, SKY_PARALLAX);
    if (this.sky !== null && this.horizon !== null) {
      // One copy per frame instead of two: the band is painted into the sky, along its whole width.
      const ctx = contextOf(this.sky.picture as HTMLCanvasElement);
      const top = Math.round((this.horizon.y - this.sky.y) * ratio);
      for (let x = 0; x < this.sky.picture.width; x += this.horizon.picture.width) ctx.drawImage(this.horizon.picture, x, top);
    }
    this.cloudsFar = skyPlane(art.pictures.cloudsFar, art.spec.cloudsFar, CLOUDS_FAR_PARALLAX);
    this.cloudsNear = skyPlane(art.pictures.cloudsNear, art.spec.cloudsNear, CLOUDS_NEAR_PARALLAX);

    // --- The objects shot on green: one of them painted on a plane, standing on `base`,
    // `tall` high, mirrored or not. Nothing is drawn while their sheet has not arrived.
    const props = art.pictures.props;
    const items = art.spec.props?.items ?? {};
    const prop = (ctx: Ctx, name: string, x: number, base: number, tall: number, mirrored = false, stretch = 1): number => {
      const box = items[name];
      if (props === null || box === undefined) return 0;
      const wide = (tall * box[2] * stretch) / box[3];
      ctx.save();
      ctx.translate(x, base);
      if (mirrored) ctx.scale(-1, 1);
      ctx.drawImage(props, box[0], box[1], box[2], box[3], -wide / 2, -tall, wide, tall);
      ctx.restore();
      return wide;
    };
    /** Lays a veil of one colour over what is painted on a plane: distance and backlight eat the detail. */
    const veil = (ctx: Ctx, canvas: HTMLCanvasElement, colour: Rgb, alpha: number): void => {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = css(colour, alpha);
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    };

    // --- On the horizon, very discreet: a low relief and its mesas, then dead trees and rocks.
    {
      const strips: Strip[] = [];
      const reliefHeight = Math.ceil(height * 0.07);
      const reliefWidth = Math.round(height * 2.9);
      {
        const [canvas, ctx] = drawing(reliefWidth, reliefHeight);
        // Mesas far away, lost in the haze of the horizon.
        const mesas = 2;
        for (let i = 0; i < mesas; i += 1) {
          const x = ((i + 0.25 + 0.5 * hash(i, 421)) / mesas) * reliefWidth;
          const tall = height * (0.016 + 0.014 * i);
          around(reliefWidth, x, tall * 4, (at) => prop(ctx, 'mesa', at, reliefHeight, tall, i === 1, 0.75 + 0.7 * hash(i, 424)));
        }
        veil(ctx, canvas, [86, 58, 44], 0.85);
        // Sums of whole numbers of waves: the line of the relief closes on itself.
        const crest = (x: number): number => {
          const u = (x / reliefWidth) * TAU;
          return height * (0.003 + 0.0035 * (1 + Math.sin(u + 1.3)) + 0.002 * Math.sin(u * 5 + 0.4) + 0.0012 * Math.sin(u * 13 + 2) + 0.0007 * Math.sin(u * 31 + 4));
        };
        ctx.fillStyle = css([58, 40, 33], 0.85);
        ctx.beginPath();
        ctx.moveTo(0, reliefHeight);
        for (let x = 0; x <= reliefWidth; x += 2) ctx.lineTo(x, reliefHeight - crest(x));
        ctx.lineTo(reliefWidth, reliefHeight);
        ctx.fill();
        strips.push(stripOf(canvas, null, horizonY - reliefHeight + 1, RELIEF_PARALLAX));
      }
      if (props !== null) {
        const marksHeight = Math.ceil(height * 0.09);
        const marksWidth = Math.round(height * 3.7);
        const [canvas, ctx] = drawing(marksWidth, marksHeight);
        const things = 11;
        for (let i = 0; i < things; i += 1) {
          const x = ((i + 0.15 + 0.7 * hash(i, 401)) / things) * marksWidth;
          const mirrored = hash(i, 404) < 0.5;
          const kind = hash(i, 402);
          if (kind < 0.4) {
            const tall = height * (0.04 + 0.04 * hash(i, 403));
            around(marksWidth, x, tall, (at) => prop(ctx, 'tree', at, marksHeight, tall, mirrored));
          } else if (kind < 0.7) {
            // A heap of rocks, low: from this far it is a dark bump, never a wall.
            const tall = height * (0.006 + 0.006 * hash(i, 405));
            around(marksWidth, x, tall * 4, (at) => prop(ctx, 'rocks', at, marksHeight, tall, mirrored, 0.6));
          }
        }
        veil(ctx, canvas, [26, 18, 15], 0.72);
        strips.push(stripOf(canvas, null, horizonY - marksHeight + 1.5, LANDMARKS_PARALLAX));
      }
      this.distance = strips;
    }

    // --- Haze on the horizon, the glow that rises with the tiers, the light on the far ground.
    this.haze = wash(horizonY - height * 0.05, height * 0.2, [
      [0, HAZE, 0],
      [0.22, HAZE, 0.22],
      [0.27, HAZE, 0.42],
      [0.55, HAZE, 0.16],
      [1, HAZE, 0],
    ]);
    this.glow = wash(horizonY - height * 0.3, height * 0.48, [
      [0, HOT, 0],
      [0.38, HOT, 0.12],
      [0.6, HOT, 0.46],
      [0.625, HOT, 0.46],
      [0.64, HOT, 0.3],
      [0.78, HOT, 0.1],
      [1, HOT, 0],
    ]);

    // --- Low mist: wisps lit by the horizon, on a strip that closes on itself.
    if (full) {
      const mistHeight = Math.ceil(height * 0.15);
      const mistWidth = Math.round(height * 3.1);
      const [canvas, ctx] = drawing(mistWidth, mistHeight, 3);
      const wisps = 22;
      for (let i = 0; i < wisps; i += 1) {
        const rx = height * (0.16 + 0.3 * hash(i, 501));
        const ry = height * (0.01 + 0.022 * hash(i, 502));
        const y = mistHeight * (0.3 + 0.45 * hash(i, 503));
        around(mistWidth, hash(i, 504) * mistWidth, rx, (x) => {
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(rx, ry);
          const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
          gradient.addColorStop(0, css(HAZE, 0.2 + 0.2 * hash(i, 505)));
          gradient.addColorStop(1, css(HAZE, 0));
          ctx.fillStyle = gradient;
          ctx.fillRect(-1, -1, 2, 2);
          ctx.restore();
        });
      }
      this.mist = stripOf(grown(canvas, mistWidth, mistHeight), null, horizonY - mistHeight * 0.42, MIST_PARALLAX);
    } else {
      this.mist = null;
    }

    // --- Ground. The projected plain, at the size of the screen, with room on the right for
    // the period of its bottom row (the shear of a frame never shows more than that); the
    // widest scenes get a second copy (a seam, on very wide windows only). Its blurred copy
    // is smeared by slices, more towards the camera, like the bands.
    const groundPicture = art.pictures.ground;
    const groundSpec = art.spec.ground;
    const strips: Strip[] = [];
    const groundTop = horizonY;
    const groundHeight = height - groundTop + margin;
    let plain: Plain | null = null;
    let patches: Plain | null = null;
    if (groundPicture !== null && groundSpec.track !== undefined && groundSpec.period !== undefined) {
      const scale = groundHeight / groundSpec.h;
      const track = groundSpec.track * scale;
      const period = groundSpec.period * scale;
      const reachAt = (row: number): number => (row / ratio / track >= 0.4 ? height * ratio * 0.024 * (row / ratio / track) : 0);
      const pad = Math.ceil(reachAt(groundHeight * ratio) / ratio) + 1;
      const plainWidth = width + 2 * margin + 2 * pad + (period * groundHeight) / track;
      const [canvas, ctx] = canvasOf(plainWidth, groundHeight);
      const copyWidth = Math.round(groundSpec.w * scale * ratio);
      for (let at = 0; at < canvas.width; at += copyWidth) ctx.drawImage(groundPicture, at, 0, copyWidth, canvas.height);
      const blurred = full ? smearedRows(canvas, reachAt, 16, 10) : null;
      plain = { picture: canvas, blurred, x: -margin - pad, y: Math.round(groundTop * ratio) / ratio, width: canvas.width / ratio, height: canvas.height / ratio, track, period };
      // The patches: soft, so one pixel for two CSS pixels is enough (a quarter of the work).
      const patchPeriod = period * PATCH_PERIOD_RATIO;
      const patchWidth = Math.ceil((width + 2 * margin + 2 * pad + (patchPeriod * groundHeight) / track) / PATCH_SHRINK);
      const patchHeight = Math.ceil(groundHeight / PATCH_SHRINK);
      const [patchCanvas, patchCtx] = raw(patchWidth, patchHeight);
      const pixels = patchCtx.createImageData(patchWidth, patchHeight);
      pixels.data.set(groundPatches(patchWidth, patchHeight, track / PATCH_SHRINK, patchPeriod / PATCH_SHRINK));
      patchCtx.putImageData(pixels, 0, 0);
      patches = { picture: patchCanvas, blurred: null, x: -margin - pad, y: plain.y, width: patchWidth * PATCH_SHRINK, height: patchHeight * PATCH_SHRINK, track, period: patchPeriod };
    } else if (groundPicture !== null) {
      const scale = groundHeight / art.spec.ground.h;
      const stripWidth = Math.round(art.spec.ground.w * scale);
      // The bands are laid out on the ground of the scene itself: the overscan only lengthens the last one.
      const onScene = (height - groundTop) / groundHeight;
      for (const band of groundBands(BANDS_ABOVE[quality], TRACK_ON_GROUND)) {
        const bandTop = Math.floor(groundHeight * band.top * onScene);
        const bandHeight = (band.bottom >= 1 ? Math.ceil(groundHeight) : Math.ceil(groundHeight * band.bottom * onScene)) - bandTop;
        const [canvas, ctx] = canvasOf(stripWidth, bandHeight);
        const sourceTop = (bandTop / groundHeight) * groundPicture.height;
        const sourceHeight = (bandHeight / groundHeight) * groundPicture.height;
        ctx.drawImage(groundPicture, 0, sourceTop, groundPicture.width, sourceHeight, 0, 0, canvas.width, canvas.height);
        if (band.solid > band.top) {
          const fade = ctx.createLinearGradient(0, 0, 0, ((groundHeight * band.solid * onScene - bandTop) / bandHeight) * canvas.height);
          fade.addColorStop(0, 'rgba(0,0,0,0)');
          fade.addColorStop(1, 'rgba(0,0,0,1)');
          ctx.globalCompositeOperation = 'destination-in';
          ctx.fillStyle = fade;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.globalCompositeOperation = 'source-over';
        }
        // What a camera would smear in one exposure, at the speed of the band.
        const blurred = full && band.parallax >= 0.4 ? smeared(canvas, height * ratio * 0.024 * band.parallax, 10) : null;
        strips.push(stripOf(canvas, blurred, groundTop + bandTop, band.parallax));
      }
    }
    this.ground = strips;
    this.plain = plain;
    this.patches = patches;

    // --- Marks of light on the track: scuffs that glow, of every length, never evenly spaced.
    {
      const marksWidth = Math.round(height * 4.3);
      const marksHeight = Math.max(2, height * 0.012);
      const [canvas, ctx] = drawing(marksWidth, marksHeight);
      const count = 9;
      for (let i = 0; i < count; i += 1) {
        const length = height * (0.05 + 0.2 * hash(i, 551) ** 2);
        const x = ((i + 0.8 * hash(i, 552)) / count) * marksWidth;
        const thick = marksHeight * (0.35 + 0.5 * hash(i, 553));
        around(marksWidth, x, length, (at) => {
          const gradient = ctx.createLinearGradient(at - length / 2, 0, at + length / 2, 0);
          gradient.addColorStop(0, css(HOT, 0));
          gradient.addColorStop(0.5, css(HOT, 0.5 + 0.4 * hash(i, 554)));
          gradient.addColorStop(1, css(HOT, 0));
          ctx.fillStyle = gradient;
          ctx.fillRect(at - length / 2, (marksHeight - thick) / 2, length, thick);
        });
      }
      this.marks = stripOf(canvas, null, height * TRACK + height * 0.012 - marksHeight / 2, 1);
    }

    // --- Close to the camera: tufts of dry grass, rocks, a post now and then (the owner's
    // objects). Dark against the light, out of focus, low in the picture: they give the speed
    // and never stand before the figures.
    {
      const near: Strip[] = [];
      const layer = (span: number, tall: number, bottom: number, shrink: number, parallax: number, salt: number, things: number, posts: boolean, size: number): void => {
        const layerWidth = Math.round(height * span);
        const layerHeight = Math.ceil(height * tall);
        const [canvas, ctx] = drawing(layerWidth, layerHeight, shrink);
        for (let i = 0; i < things; i += 1) {
          const x = ((i + 0.1 + 0.8 * hash(i, salt)) / things) * layerWidth;
          const kind = hash(i, salt + 1);
          const reach = height * 0.2 * size;
          const mirrored = hash(i, salt + 7) < 0.5;
          if (posts && kind > 0.86) {
            const high = layerHeight * (0.66 + 0.14 * hash(i, salt + 2));
            around(layerWidth, x, reach, (at) => {
              ctx.save();
              ctx.translate(at, layerHeight);
              ctx.rotate((hash(i, salt + 8) - 0.5) * 0.24);
              prop(ctx, 'post', 0, high * 0.06, high, mirrored);
              ctx.restore();
            });
          } else if (kind < 0.38) {
            const high = height * (0.035 + 0.03 * hash(i, salt + 3)) * size;
            around(layerWidth, x, reach * 1.6, (at) => prop(ctx, 'rocks', at, layerHeight + high * 0.12, high, mirrored, 0.6 + 0.3 * hash(i, salt + 4)));
          } else {
            // A clump: a few sheaves of dry grass of different heights, leaning apart.
            const high = height * (0.085 + 0.05 * hash(i, salt + 5)) * Math.min(size, 1.15);
            const blades = 3 + Math.floor(3 * hash(i, salt + 6));
            around(layerWidth, x, reach, (at) => {
              for (let k = 0; k < blades; k += 1) {
                ctx.save();
                ctx.translate(at + (k - (blades - 1) / 2) * high * 0.16, layerHeight);
                ctx.rotate((k - (blades - 1) / 2) * 0.2 + (hash(i * 7 + k, salt + 9) - 0.5) * 0.2);
                prop(ctx, 'tuft', 0, high * 0.05, high * (0.55 + 0.45 * hash(i * 7 + k, salt + 10)), (k + (mirrored ? 1 : 0)) % 2 === 0, 1.5);
                ctx.restore();
              }
            });
          }
        }
        veil(ctx, canvas, SILHOUETTE, 0.62);
        const soft = grown(canvas, layerWidth, layerHeight);
        near.push(stripOf(soft, full ? smeared(soft, (height * ratio * 0.022 * parallax) / 2.3, 8) : null, height * bottom - layerHeight, parallax));
      };
      if (props !== null) {
        layer(5.3, 0.17, 1.005, 3, NEAR_PARALLAX, 620, 12, true, 1);
        if (full) layer(7.1, 0.16, 1.03, 5, NEAREST_PARALLAX, 660, 7, false, 1.35);
      }
      this.near = near;
    }

    // --- The light on the figures. The glow of the horizon is behind them: it draws an amber
    // rim on their upper edges and throws their shadow towards the camera.
    {
      const rims: Partial<Record<FigureName, Picture>> = {};
      const shadows: Partial<Record<FigureName, Picture>> = {};
      this.shadowScale = SHADOW_SCALE;
      // Thickness of the rim in pixels of the sheets: about one hundredth of the runner.
      const thick = art.spec.unit / 528;
      for (const name of FIGURES) {
        const picture = art.pictures[name];
        if (picture === null) continue;
        // The light of a figure depends on its sheet alone, not on the size of the scene: it is
        // worked out once per sheet (the sheets of the films are large), then kept.
        let known = lights.get(picture);
        if (known === undefined) {
          const [shadow, shadowCtx] = raw(picture.width * SHADOW_SCALE, picture.height * SHADOW_SCALE);
          shadowCtx.drawImage(picture, 0, 0, shadow.width, shadow.height);
          shadowCtx.globalCompositeOperation = 'source-in';
          shadowCtx.fillStyle = 'rgb(0,0,0)';
          shadowCtx.fillRect(0, 0, shadow.width, shadow.height);
          known = { shadow, rim: null };
          lights.set(picture, known);
        }
        shadows[name] = known.shadow;
        if (!full) continue;
        if (known.rim === null) {
          // An edge is what is in the figure and not in the figure moved away from it: its top
          // edges above all, its sides a little. Each frame has a clear margin wider than the move.
          const edge = Math.max(1, Math.round(thick / zoomOf(art, name)));
          const [rim, rimCtx] = raw(picture.width, picture.height);
          const [edgeCanvas, edgeCtx] = raw(picture.width, picture.height);
          for (const [dx, dy, weight] of [[0, edge, 0.85], [0, edge * 2, 0.3], [edge, 0, 0.3], [-edge, 0, 0.3]] as const) {
            edgeCtx.globalCompositeOperation = 'copy';
            edgeCtx.drawImage(picture, 0, 0);
            edgeCtx.globalCompositeOperation = 'destination-out';
            edgeCtx.drawImage(picture, dx, dy);
            rimCtx.globalAlpha = weight;
            rimCtx.drawImage(edgeCanvas, 0, 0);
          }
          rimCtx.globalAlpha = 1;
          rimCtx.globalCompositeOperation = 'source-in';
          rimCtx.fillStyle = css(RIM);
          rimCtx.fillRect(0, 0, rim.width, rim.height);
          known.rim = rim;
        }
        rims[name] = known.rim;
      }
      this.rims = rims;
      this.shadows = shadows;
    }

    // --- Vignette, soft, painted small: the browser smooths it when it stretches it.
    if (full) {
      const cw = Math.ceil(width / 6);
      const ch = Math.ceil(height / 6);
      const [canvas, ctx] = raw(cw, ch);
      const gradient = ctx.createRadialGradient(cw / 2, ch * 0.6, Math.min(cw, ch) * 0.48, cw / 2, ch * 0.6, Math.hypot(cw, ch) * 0.6);
      gradient.addColorStop(0, 'rgba(5,4,6,0)');
      gradient.addColorStop(0.6, 'rgba(5,4,6,0.22)');
      gradient.addColorStop(1, 'rgba(5,4,6,0.58)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, cw, ch);
      const big = grown(canvas, width + margin * 2, height + margin * 2);
      this.vignette = { picture: big, x: -margin, y: -margin, width: big.width / ratio, height: big.height / ratio };
    } else {
      this.vignette = null;
    }

    // --- Soft round sprites: dust, breath, embers, contact shadows.
    const puff = (color: Rgb, core: number): Picture => {
      const size = 48;
      const [canvas, ctx] = raw(size, size);
      const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      gradient.addColorStop(0, css(color, 1));
      gradient.addColorStop(core, css(color, 0.55));
      gradient.addColorStop(1, css(color, 0));
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
      return canvas;
    };
    this.puffs = {
      dust: puff(PUFF_COLOURS.dust, 0.45),
      lit: puff(PUFF_COLOURS.lit, 0.4),
      pale: puff(PUFF_COLOURS.pale, 0.4),
      ember: puff(PUFF_COLOURS.ember, 0.18),
      shadow: puff(PUFF_COLOURS.shadow, 0.55),
    };
  }

  static key(width: number, height: number, quality: Quality, version: number): string {
    return `${width}x${height}|${quality}|${version}`;
  }

  fits(width: number, height: number, quality: Quality, version: number): boolean {
    return this.#key === Planes.key(width, height, quality, version);
  }
}
