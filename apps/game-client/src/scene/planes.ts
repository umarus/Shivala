import { HORIZON } from './art.js';
import type { Picture, SceneArt } from './art.js';
import { css } from './kit.js';
import type { Quality, Rgb } from './kit.js';

/**
 * What the scene derives ONCE from the loaded pictures for a size of canvas, so that a frame
 * only copies pixels: the sky and the bands of the ground resampled to the screen, the blurred
 * ground of the high speeds, the vignette and the soft sprites of the dust. Rebuilt when the
 * canvas changes size or mode, or when a picture arrives.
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
}

export type PuffKind = 'dust' | 'lit' | 'pale' | 'ember' | 'shadow';

export const PUFF_COLOURS: Readonly<Record<PuffKind, Rgb>> = {
  dust: [150, 122, 94],
  lit: [232, 168, 96],
  pale: [236, 226, 210],
  ember: [255, 150, 40],
  shadow: [0, 0, 0],
};

/** Overscan around the scene, in scene heights: room for the camera tremble. */
export const OVERSCAN = 0.014;
/** The sky drifts this share of the scroll of the ground: it is very far. */
export const SKY_PARALLAX = 0.012;

/**
 * Bands of the ground, top to bottom, as shares of its height: [top, end of the fade-in, bottom,
 * parallax]. The far ground slides slowly, the band the feet land on exactly at the speed of
 * the run, the nearest one faster: one flat picture reads as a plain seen in perspective.
 */
const BANDS_FULL = [
  [0, 0, 0.42, 0.42],
  [0.25, 0.42, 0.9, 1],
  [0.8, 0.9, 1, 1.4],
] as const;
const BANDS_LIGHT = [
  [0, 0, 0.42, 0.42],
  [0.25, 0.42, 1, 1],
] as const;

export class Planes {
  readonly sky: Strip | null;
  readonly ground: readonly Strip[];
  readonly vignette: Picture | null;
  readonly puffs: Readonly<Record<PuffKind, Picture>>;
  readonly #key: string;

  constructor(width: number, height: number, quality: Quality, ratio: number, art: SceneArt, version: number, createCanvas: CanvasFactory) {
    this.#key = Planes.key(width, height, quality, version);
    const full = quality === 'full';
    const margin = Math.ceil(height * OVERSCAN);
    const canvasOf = (cssWidth: number, cssHeight: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
      const canvas = createCanvas(Math.max(1, Math.round(cssWidth * ratio)), Math.max(1, Math.round(cssHeight * ratio)));
      const ctx = canvas.getContext('2d');
      if (ctx === null) throw new Error('scene: no 2D context');
      ctx.imageSmoothingQuality = 'high';
      return [canvas, ctx];
    };

    // --- Sky: its horizon row lands on the horizon of the scene.
    const skyPicture = art.pictures.sky;
    const horizonY = art.spec.sky.horizonY ?? art.spec.sky.h;
    if (skyPicture === null) {
      this.sky = null;
    } else {
      const scale = (height * HORIZON + margin) / horizonY;
      const stripWidth = Math.round(art.spec.sky.w * scale);
      const stripHeight = Math.ceil(art.spec.sky.h * scale);
      const [canvas, ctx] = canvasOf(stripWidth, stripHeight);
      ctx.drawImage(skyPicture, 0, 0, canvas.width, canvas.height);
      this.sky = { picture: canvas, blurred: null, y: -margin, width: stripWidth, height: stripHeight, parallax: SKY_PARALLAX };
    }

    // --- Ground: bands with their own speed, each fading in over the one behind.
    const groundPicture = art.pictures.ground;
    const strips: Strip[] = [];
    if (groundPicture !== null) {
      const top = height * HORIZON;
      const groundHeight = height - top + margin;
      const scale = groundHeight / art.spec.ground.h;
      const stripWidth = Math.round(art.spec.ground.w * scale);
      for (const [from, solid, to, parallax] of full ? BANDS_FULL : BANDS_LIGHT) {
        const bandTop = Math.floor(groundHeight * from);
        const bandHeight = Math.ceil(groundHeight * to) - bandTop;
        const [canvas, ctx] = canvasOf(stripWidth, bandHeight);
        const sourceTop = (bandTop / groundHeight) * groundPicture.height;
        const sourceHeight = (bandHeight / groundHeight) * groundPicture.height;
        ctx.drawImage(groundPicture, 0, sourceTop, groundPicture.width, sourceHeight, 0, 0, canvas.width, canvas.height);
        if (solid > from) {
          const fade = ctx.createLinearGradient(0, 0, 0, ((solid - from) / (to - from)) * canvas.height);
          fade.addColorStop(0, 'rgba(0,0,0,0)');
          fade.addColorStop(1, 'rgba(0,0,0,1)');
          ctx.globalCompositeOperation = 'destination-in';
          ctx.fillStyle = fade;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.globalCompositeOperation = 'source-over';
        }
        let blurred: Picture | null = null;
        if (full && parallax >= 1) {
          // Box blur along the run: the strip copied over itself, shifted, with wrap-around.
          const [soft, softCtx] = canvasOf(stripWidth, bandHeight);
          const taps = 14;
          const reach = canvas.height * 0.2 * parallax;
          softCtx.globalCompositeOperation = 'lighter';
          softCtx.globalAlpha = 1 / taps;
          for (let i = 0; i < taps; i += 1) {
            const dx = Math.round((i / (taps - 1) - 0.5) * reach);
            softCtx.drawImage(canvas, dx, 0);
            softCtx.drawImage(canvas, dx + (dx > 0 ? -canvas.width : canvas.width), 0);
          }
          blurred = soft;
        }
        strips.push({ picture: canvas, blurred, y: top + bandTop, width: stripWidth, height: bandHeight, parallax });
      }
    }
    this.ground = strips;

    // --- Vignette, painted small: the browser smooths it when it stretches it.
    if (full) {
      const cw = Math.ceil(width / 6);
      const ch = Math.ceil(height / 6);
      const canvas = createCanvas(cw, ch);
      const ctx = canvas.getContext('2d');
      if (ctx === null) throw new Error('scene: no 2D context');
      const gradient = ctx.createRadialGradient(cw / 2, ch * 0.52, Math.min(cw, ch) * 0.42, cw / 2, ch * 0.52, Math.hypot(cw, ch) * 0.56);
      gradient.addColorStop(0, 'rgba(4,3,3,0)');
      gradient.addColorStop(1, 'rgba(4,3,3,0.62)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, cw, ch);
      this.vignette = canvas;
    } else {
      this.vignette = null;
    }

    // --- Soft round sprites: dust, breath, embers, contact shadows.
    const puff = (color: Rgb, core: number): Picture => {
      const size = 48;
      const canvas = createCanvas(size, size);
      const ctx = canvas.getContext('2d');
      if (ctx === null) throw new Error('scene: no 2D context');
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
