import { HORIZON, TRACK } from './art.js';
import type { Picture, PictureName, SceneArt, SkyPlaneSpec } from './art.js';
import { TAU, css, hash, lerp } from './kit.js';
import type { Ctx, Quality, Rgb } from './kit.js';

/**
 * What the scene derives ONCE from the loaded pictures for a size of canvas, so that a frame
 * only copies pixels (`drawImage`), never computes them:
 *
 * - the planes the pipeline cut out of the owner's backdrop, resampled to the screen: open
 *   sky, band of the horizon, two banks of clouds;
 * - the ground cut in bands that run faster and faster from the horizon to the camera — the
 *   one flat picture becomes a plain seen in perspective — each with a copy blurred along the
 *   run for the high speeds;
 * - planes drawn here, in keeping with a plain at night under a low amber light: stars, a far
 *   relief and a few dead trees and rocks on the horizon, low mist, marks of light on the
 *   track, dry grass, stones and posts that pass close to the camera;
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

export type PuffKind = 'dust' | 'lit' | 'pale' | 'ember' | 'shadow';

export const PUFF_COLOURS: Readonly<Record<PuffKind, Rgb>> = {
  dust: [150, 122, 94],
  lit: [232, 168, 96],
  pale: [236, 226, 210],
  ember: [255, 150, 40],
  shadow: [0, 0, 0],
};

/** The figures the light is prepared for. */
export type FigureName = Extract<PictureName, 'runnerRun' | 'runnerHalt' | 'runnerDown' | 'bisonRun' | 'bisonHalt'>;
const FIGURES: readonly FigureName[] = ['runnerRun', 'runnerHalt', 'runnerDown', 'bisonRun', 'bisonHalt'];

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
  /** Silhouettes on the horizon, back to front: a far relief, then dead trees and rocks. */
  readonly distance: readonly Strip[];
  /** The haze that lies on the horizon and on the far ground. */
  readonly haze: Wash;
  /** The glow that rises over the horizon and spreads on the far ground with the tiers. */
  readonly glow: Wash;
  /** Wisps of mist that drift over the far ground; `null` in the light mode. */
  readonly mist: Strip | null;
  readonly ground: readonly Strip[];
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

    // --- Far silhouettes on the horizon, very discreet: a low relief, then trees and rocks.
    {
      const strips: Strip[] = [];
      const reliefHeight = Math.ceil(height * 0.05);
      const reliefWidth = Math.round(height * 2.9);
      {
        const [canvas, ctx] = drawing(reliefWidth, reliefHeight);
        // Sums of whole numbers of waves: the line closes on itself.
        const crest = (x: number): number => {
          const u = (x / reliefWidth) * TAU;
          const mesa = Math.max(0, Math.sin(u * 2 + 0.6)) ** 6 + 0.7 * Math.max(0, Math.sin(u * 3 + 3.9)) ** 10;
          return height * (0.003 + 0.0035 * (1 + Math.sin(u + 1.3)) + 0.002 * Math.sin(u * 5 + 0.4) + 0.0012 * Math.sin(u * 13 + 2) + 0.0007 * Math.sin(u * 31 + 4) + 0.009 * mesa);
        };
        ctx.fillStyle = css([58, 40, 33], 0.85);
        ctx.beginPath();
        ctx.moveTo(0, reliefHeight);
        for (let x = 0; x <= reliefWidth; x += 2) ctx.lineTo(x, reliefHeight - crest(x));
        ctx.lineTo(reliefWidth, reliefHeight);
        ctx.fill();
        strips.push(stripOf(canvas, null, horizonY - reliefHeight + 1, RELIEF_PARALLAX));
      }
      {
        const marksHeight = Math.ceil(height * 0.075);
        const marksWidth = Math.round(height * 3.7);
        const [canvas, ctx] = drawing(marksWidth, marksHeight);
        const colour = css([30, 21, 17], 0.92);
        ctx.fillStyle = colour;
        ctx.strokeStyle = colour;
        ctx.lineCap = 'round';
        const branch = (x: number, y: number, angle: number, length: number, thick: number, depth: number, seed: number): void => {
          const x2 = x + Math.sin(angle) * length;
          const y2 = y - Math.cos(angle) * length;
          ctx.lineWidth = thick;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          if (depth === 0) return;
          const twigs = 2 + (hash(seed, 411) < 0.4 ? 1 : 0);
          for (let k = 0; k < twigs; k += 1) {
            const along = 0.45 + 0.55 * (k / Math.max(1, twigs - 1));
            const side = k % 2 === 0 ? 1 : -1;
            branch(lerp(x, x2, along), lerp(y, y2, along), angle + side * (0.45 + 0.5 * hash(seed + k, 412)), length * (0.42 + 0.25 * hash(seed + k, 413)), Math.max(0.6, thick * 0.6), depth - 1, seed * 7 + k + 1);
          }
        };
        const things = 13;
        for (let i = 0; i < things; i += 1) {
          const x = ((i + 0.15 + 0.7 * hash(i, 401)) / things) * marksWidth;
          const kind = hash(i, 402);
          if (kind < 0.32) {
            // A dead tree.
            const tall = height * (0.026 + 0.03 * hash(i, 403));
            around(marksWidth, x, tall, (at) => branch(at, marksHeight, (hash(i, 404) - 0.5) * 0.35, tall * 0.55, Math.max(0.9, height * 0.0022), 2, i * 31 + 5));
          } else if (kind < 0.7) {
            // A rock, flat on the ground.
            const rx = height * (0.008 + 0.02 * hash(i, 405));
            const ry = height * (0.004 + 0.008 * hash(i, 406));
            around(marksWidth, x, rx, (at) => {
              ctx.beginPath();
              ctx.ellipse(at, marksHeight, rx, ry, 0, Math.PI, TAU);
              ctx.fill();
            });
          } else {
            // A dry bush.
            const size = height * (0.005 + 0.006 * hash(i, 407));
            around(marksWidth, x, size * 3, (at) => {
              for (let k = 0; k < 4; k += 1) {
                ctx.beginPath();
                ctx.arc(at + (k - 1.5) * size * 0.9, marksHeight - size * (0.5 + 0.6 * hash(i * 9 + k, 408)), size * (0.7 + 0.4 * hash(i * 9 + k, 409)), 0, TAU);
                ctx.fill();
              }
            });
          }
        }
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

    // --- Ground: bands with their own speed, each fading in over the one behind.
    const groundPicture = art.pictures.ground;
    const strips: Strip[] = [];
    const groundTop = horizonY;
    const groundHeight = height - groundTop + margin;
    if (groundPicture !== null) {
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

    // --- Close to the camera: dry grass, stones, a post now and then. Dark, out of focus, low
    // in the picture: they give the speed and never stand before the figures.
    {
      const near: Strip[] = [];
      const plant = (ctx: Ctx, x: number, base: number, tall: number, seed: number): void => {
        // A tuft of dry grass: blades of every length that droop to both sides, some caught by the light.
        const blades = 16 + Math.floor(12 * hash(seed, 601));
        const lean = (hash(seed, 602) - 0.4) * 0.5;
        for (let k = 0; k < blades; k += 1) {
          const angle = (hash(seed + k, 606) - 0.5) * 1.7 + lean;
          const reach = tall * (0.35 + 0.65 * hash(seed + k, 603) ** 0.7) * (1 - 0.25 * Math.abs(angle));
          const from = x + (hash(seed + k, 607) - 0.5) * tall * 0.3;
          ctx.strokeStyle = hash(seed + k, 604) < 0.28 ? css([104, 68, 36], 0.8) : css(SILHOUETTE, 0.94);
          ctx.lineWidth = Math.max(0.8, tall * (0.016 + 0.02 * hash(seed + k, 605)));
          ctx.beginPath();
          ctx.moveTo(from, base);
          ctx.quadraticCurveTo(from + Math.sin(angle * 0.25) * reach * 0.6, base - reach * 0.62, from + Math.sin(angle) * reach, base - Math.cos(angle) * reach);
          ctx.stroke();
        }
      };
      const stone = (ctx: Ctx, x: number, base: number, rx: number, ry: number, seed: number): void => {
        // A stone: a rough back, never a clean arc; the horizon lights its top.
        const corners = 9;
        const outline = (grow: number, from: number, to: number): void => {
          ctx.beginPath();
          for (let k = from; k <= to; k += 1) {
            const angle = Math.PI + (k / corners) * Math.PI;
            const radius = (0.78 + 0.34 * hash(seed + k, 608)) * grow;
            const px = x + Math.cos(angle) * rx * radius;
            const py = base + Math.sin(angle) * ry * radius;
            if (k === from) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
        };
        ctx.fillStyle = css(SILHOUETTE, 0.96);
        outline(1, 0, corners);
        ctx.fill();
        ctx.strokeStyle = css([112, 74, 40], 0.6);
        ctx.lineWidth = Math.max(0.8, ry * 0.1);
        ctx.lineJoin = 'round';
        outline(0.94, 2, 6);
        ctx.stroke();
      };
      const post = (ctx: Ctx, x: number, base: number, tall: number, seed: number): void => {
        // An old post, leaning, thick and out of focus: it stays under the feet of the figures.
        const lean = (hash(seed, 611) - 0.5) * 0.3;
        const thick = tall * 0.16;
        ctx.save();
        ctx.translate(x, base);
        ctx.rotate(lean);
        ctx.fillStyle = css(SILHOUETTE, 0.96);
        ctx.fillRect(-thick / 2, -tall, thick, tall);
        ctx.fillStyle = css([112, 74, 40], 0.5);
        ctx.fillRect(thick / 2 - thick * 0.16, -tall, thick * 0.16, tall);
        ctx.restore();
      };
      const layer = (span: number, tall: number, bottom: number, shrink: number, parallax: number, salt: number, things: number, posts: boolean, size: number): void => {
        const layerWidth = Math.round(height * span);
        const layerHeight = Math.ceil(height * tall);
        const [canvas, ctx] = drawing(layerWidth, layerHeight, shrink);
        ctx.lineCap = 'round';
        for (let i = 0; i < things; i += 1) {
          const x = ((i + 0.1 + 0.8 * hash(i, salt)) / things) * layerWidth;
          const kind = hash(i, salt + 1);
          const reach = height * 0.14 * size;
          if (posts && kind > 0.88) {
            around(layerWidth, x, reach, (at) => post(ctx, at, layerHeight, layerHeight * (0.62 + 0.12 * hash(i, salt + 2)), i + salt));
          } else if (kind < 0.42) {
            const rx = height * (0.04 + 0.05 * hash(i, salt + 3)) * size;
            around(layerWidth, x, reach, (at) => stone(ctx, at, layerHeight, rx, Math.min(height * 0.07, rx * (0.5 + 0.3 * hash(i, salt + 4))), i * 13 + salt));
          } else {
            const blades = height * (0.085 + 0.04 * hash(i, salt + 5)) * Math.min(size, 1.15);
            around(layerWidth, x, reach, (at) => {
              plant(ctx, at, layerHeight, blades, i * 17 + salt);
              if (hash(i, salt + 6) < 0.5) plant(ctx, at + blades * 0.5, layerHeight, blades * 0.7, i * 23 + salt);
            });
          }
        }
        const soft = grown(canvas, layerWidth, layerHeight);
        near.push(stripOf(soft, full ? smeared(soft, (height * ratio * 0.022 * parallax) / 2.3, 8) : null, height * bottom - layerHeight, parallax));
      };
      layer(5.3, 0.17, 1.005, 3, NEAR_PARALLAX, 620, 12, true, 1);
      if (full) layer(7.1, 0.16, 1.03, 5, NEAREST_PARALLAX, 660, 7, false, 1.35);
      this.near = near;
    }

    // --- The light on the figures. The glow of the horizon is behind them: it draws an amber
    // rim on their upper edges and throws their shadow towards the camera.
    {
      const rims: Partial<Record<FigureName, Picture>> = {};
      const shadows: Partial<Record<FigureName, Picture>> = {};
      this.shadowScale = 0.5;
      // Thickness of the rim in pixels of the sheets: about one hundredth of the runner.
      const edge = Math.max(1, Math.round(art.spec.runner.run.h / 190));
      for (const name of FIGURES) {
        const picture = art.pictures[name];
        if (picture === null) continue;
        const [shadow, shadowCtx] = raw(picture.width * this.shadowScale, picture.height * this.shadowScale);
        shadowCtx.drawImage(picture, 0, 0, shadow.width, shadow.height);
        shadowCtx.globalCompositeOperation = 'source-in';
        shadowCtx.fillStyle = 'rgb(0,0,0)';
        shadowCtx.fillRect(0, 0, shadow.width, shadow.height);
        shadows[name] = shadow;
        if (!full) continue;
        // An edge is what is in the figure and not in the figure moved away from it: its top
        // edges above all, its sides a little. Each frame has a clear margin wider than the move.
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
        rims[name] = rim;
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
