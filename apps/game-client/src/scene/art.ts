import { ART } from './art.generated.js';
import type { Quality } from './kit.js';

/**
 * The pictures of the scene: what `scripts/art-pipeline.py` produced from the owner's footage
 * (a runner, a bison, a plain at night), and how the client loads them.
 *
 * Loading never blocks the game: each file is fetched and decoded off the animation thread
 * (`createImageBitmap`), and the scene draws whatever has arrived. A file that never arrives
 * stays `null`: the renderer then falls back on a plain shape, and the round is still playable.
 */

/** A place where a figure touches the ground in a frame: [centre, half width], frame pixels. */
export type Contact = readonly [number, number];

export interface LoopSpec {
  readonly file: string;
  readonly frames: number;
  readonly columns: number;
  /** Size of a cell of the sheet, margin included, and that margin. */
  readonly cellW: number;
  readonly cellH: number;
  readonly pad: number;
  /** Size of a frame. */
  readonly w: number;
  readonly h: number;
  /** Seconds of the loop at the cadence of the footage. */
  readonly duration: number;
  /** Column of the body (runner: his helmet; bison: its trunk) and row of the ground. */
  readonly anchorX: number;
  readonly groundY: number;
  /** Ground a foot covers while the loop plays once, in frame pixels. */
  readonly groundPerLoop: number;
  readonly contacts: readonly (readonly Contact[])[];
  /** Bison: where its breath comes out in each frame, [x, y] in frame pixels. */
  readonly muzzle?: readonly (readonly [number, number])[];
}

export interface StillSpec {
  readonly file: string;
  readonly w: number;
  readonly h: number;
  readonly anchorX: number;
  readonly groundY: number;
  readonly contacts: readonly Contact[];
}

/**
 * A filmed transition of one figure (the bison springs from a standstill): frames on a sheet,
 * shot by a camera that follows the figure, and how the pipeline laid it on the loop of the figure.
 */
export interface ClipSpec {
  readonly file: string;
  readonly frames: number;
  readonly columns: number;
  readonly cellW: number;
  readonly cellH: number;
  readonly pad: number;
  readonly w: number;
  readonly h: number;
  /** Pixels of the loop's sheet for one pixel of this one. */
  readonly zoom: number;
  /** Frame by frame: row of the ground, front and back of the figure (pixels of the frame). */
  readonly ground: readonly number[];
  readonly front: readonly number[];
  readonly back: readonly number[];
  readonly contacts: readonly (readonly Contact[])[];
  /** The frame where the figure has stopped moving over the ground. */
  readonly rest: number;
  /** Seconds of the footage at which each frame was shot, from the first one. */
  readonly at: readonly number[];
  readonly muzzle?: readonly (readonly [number, number])[];
  /**
   * For each frame of the loop: the frame of the clip that may follow it (-1: none), and where
   * the left edge of the clip then lies from the left edge of the loop, in loop pixels.
   */
  readonly entry?: readonly (readonly [number, number])[];
  /** The frame of the loop that follows the last frame of the clip, and the same offset. */
  readonly exit?: readonly [number, number];
}

/**
 * How the take of the end may follow the two loops on one of its first frames (the figures are
 * still apart): for each frame of each loop, how badly the figure of the take lies on it (mean
 * squared difference of the silhouettes, laid on the ground line) and where the left edge of the
 * take then is from the left edge of the frame of the loop, in loop pixels.
 */
export interface ImpactEntry {
  /** The frame of the take. */
  readonly frame: number;
  readonly runner: readonly (readonly [number, number])[];
  readonly bison: readonly (readonly [number, number])[];
}

/**
 * The end of a round in ONE take (third delivery): the bison catches the runner up, butts him
 * and lifts him with its head; he goes over, lands, rolls and ends up sitting, unhurt, the bison
 * standing behind him. Both figures on one sheet, at the scale of the loops.
 */
export interface ImpactSpec {
  readonly file: string;
  readonly frames: number;
  readonly columns: number;
  readonly cellW: number;
  readonly cellH: number;
  readonly pad: number;
  readonly w: number;
  readonly h: number;
  /** Pixels of the loops' sheets for one pixel of this one. */
  readonly zoom: number;
  /** Row of the ground (pixels of the frame): the same in every frame. */
  readonly ground: number;
  readonly contacts: readonly (readonly Contact[])[];
  /** Seconds of the footage at which each frame was shot, from the first one. */
  readonly at: readonly number[];
  /** Ground the camera of the take has passed over since its first frame, loop pixels: the game moves its ground by as much. */
  readonly track: readonly number[];
  /** The frame where the head of the bison meets him (the sound of the catch). */
  readonly contact: number;
  /** The frame from which the ground no longer moves. */
  readonly rest: number;
  /** Where the bison breathes in the last frame, [x, y] in frame pixels. */
  readonly muzzle: readonly [number, number];
  readonly entries: readonly ImpactEntry[];
}

/** The objects shot on green, on one sheet: [x, y, width, height] of each, standing on the bottom of its box. */
export interface PropsSpec extends PlaneSpec {
  readonly items: Readonly<Record<string, readonly [number, number, number, number]>>;
}

export interface PlaneSpec {
  readonly file: string;
  readonly w: number;
  readonly h: number;
}

/**
 * The ground. Either a strip that tiles sideways (the game cuts it in bands that run faster
 * towards the camera), or, when `track` and `period` are given, the plain already seen in true
 * perspective (its top row is the horizon, its bottom the bottom of the scene plus the
 * overscan), which the game moves with a shear: `track` is the row of the feet, `period` the
 * width of one tile of the texture on that row, both in picture pixels.
 */
export interface GroundSpec extends PlaneSpec {
  readonly track?: number;
  readonly period?: number;
}

/**
 * A plane of the sky. The pipeline cut the one backdrop into planes that move apart; `top` and
 * `bottom` say where a plane lies, as shares of the height of the horizon (0: top of the sky,
 * 1: the horizon).
 */
export interface SkyPlaneSpec extends PlaneSpec {
  readonly top: number;
  readonly bottom: number;
}

export interface ArtSpec {
  /** Sheet pixels of one height of the scene: every figure is drawn with this one factor. */
  readonly unit: number;
  readonly runner: { readonly run: LoopSpec; readonly halt: StillSpec; readonly down: StillSpec };
  readonly bison: { readonly run: LoopSpec; readonly halt: StillSpec; readonly start?: ClipSpec };
  /** The end of a round, both figures in one take. */
  readonly impact?: ImpactSpec;
  readonly props?: PropsSpec;
  /** The open sky. In the light quality the horizon and the far bank of clouds are painted in it. */
  readonly sky: SkyPlaneSpec;
  /** The band of the horizon with its glow, and the two banks of clouds: far (low) and near (high). */
  readonly horizon?: SkyPlaneSpec;
  readonly cloudsFar?: SkyPlaneSpec;
  readonly cloudsNear?: SkyPlaneSpec;
  readonly ground: GroundSpec;
}

export interface ArtManifest {
  /** Frames per second of the footage. */
  readonly fps: number;
  readonly full: ArtSpec;
  readonly light: ArtSpec;
}

export const ART_SPEC: Readonly<Record<Quality, ArtSpec>> = { full: ART.full, light: ART.light };

// ---------------------------------------------------------------------------
// Layout of the scene, as shares of its height
// ---------------------------------------------------------------------------

/** Row of the horizon, and row where the feet land. */
export const HORIZON = 0.6;
export const TRACK = 0.865;
/** Height of the runner, helmet to sole (for the plain shape drawn when his pictures are missing). */
export const RUNNER_SIZE = 0.37;

/**
 * Every figure of a quality is drawn with ONE factor: the pipeline fixed the scale between the
 * man and the bison (hump about as high as the helmet), and the size of both in the scene.
 */
export function figureScale(spec: ArtSpec, sceneHeight: number): number {
  return sceneHeight / spec.unit;
}

/** Ground one loop of the runner (one step) covers, in scene heights: his feet do not skate at this stride. */
export const RUNNER_STRIDE = ART.full.runner.run.groundPerLoop / ART.full.unit;
/** The same for the bison: the length of one stride of its gallop, measured on the footage. */
export const BISON_STRIDE = ART.full.bison.run.groundPerLoop / ART.full.unit;

/** A hoof coming down: when in the loop (0 to 1) and where in the frame (pixels). */
export interface Landing {
  readonly phase: number;
  readonly x: number;
}

const landings = new WeakMap<LoopSpec, readonly Landing[]>();

/**
 * The moments of a loop when a foot lands: a contact that was not there one frame earlier
 * (a planted foot goes back by one frame's worth of ground between two frames).
 */
export function landingsOf(loop: LoopSpec): readonly Landing[] {
  const known = landings.get(loop);
  if (known !== undefined) return known;
  const step = loop.groundPerLoop / loop.frames;
  const found: Landing[] = [];
  loop.contacts.forEach((contacts, frame) => {
    const before = loop.contacts[(frame + loop.frames - 1) % loop.frames] ?? [];
    for (const [centre] of contacts) {
      if (!before.some(([earlier]) => Math.abs(earlier - step - centre) < step * 0.6)) found.push({ phase: frame / loop.frames, x: centre });
    }
  });
  landings.set(loop, found);
  return found;
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

/** Anything `drawImage` takes and that has a size. */
export type Picture = ImageBitmap | HTMLImageElement | HTMLCanvasElement;

export interface ScenePictures {
  sky: Picture | null;
  horizon: Picture | null;
  cloudsFar: Picture | null;
  cloudsNear: Picture | null;
  ground: Picture | null;
  runnerRun: Picture | null;
  runnerHalt: Picture | null;
  runnerDown: Picture | null;
  bisonRun: Picture | null;
  bisonHalt: Picture | null;
  /** The filmed transitions, and the objects of the scenery: the scene does without them until they arrive. */
  bisonStart: Picture | null;
  impact: Picture | null;
  props: Picture | null;
}

export type PictureName = keyof ScenePictures;

export interface SceneArt {
  readonly quality: Quality;
  readonly spec: ArtSpec;
  readonly pictures: Readonly<ScenePictures>;
}

export const PICTURE_NAMES: readonly PictureName[] = ['sky', 'ground', 'horizon', 'cloudsFar', 'cloudsNear', 'runnerHalt', 'bisonHalt', 'runnerRun', 'bisonRun', 'runnerDown', 'bisonStart', 'props', 'impact'];

/** The file of a picture, or `null` when this quality does without it. */
export function fileOf(spec: ArtSpec, name: PictureName): string | null {
  switch (name) {
    case 'sky':
      return spec.sky.file;
    case 'horizon':
      return spec.horizon?.file ?? null;
    case 'cloudsFar':
      return spec.cloudsFar?.file ?? null;
    case 'cloudsNear':
      return spec.cloudsNear?.file ?? null;
    case 'ground':
      return spec.ground.file;
    case 'runnerRun':
      return spec.runner.run.file;
    case 'runnerHalt':
      return spec.runner.halt.file;
    case 'runnerDown':
      return spec.runner.down.file;
    case 'bisonRun':
      return spec.bison.run.file;
    case 'bisonHalt':
      return spec.bison.halt.file;
    case 'bisonStart':
      return spec.bison.start?.file ?? null;
    case 'impact':
      return spec.impact?.file ?? null;
    case 'props':
      return spec.props?.file ?? null;
  }
}

/** A scene with no picture yet (or none at all): everything falls back on plain shapes. */
export function emptyArt(quality: Quality): SceneArt {
  return {
    quality,
    spec: ART_SPEC[quality],
    pictures: { sky: null, horizon: null, cloudsFar: null, cloudsNear: null, ground: null, runnerRun: null, runnerHalt: null, runnerDown: null, bisonRun: null, bisonHalt: null, bisonStart: null, impact: null, props: null },
  };
}

/** Fetches and decodes one picture; `null` when it cannot be had. Never throws. */
export type PictureFetcher = (file: string) => Promise<Picture | null>;

/** Browser fetcher: files of `public/art/`, decoded off the animation thread. */
export function browserFetcher(base: string): PictureFetcher {
  return async (file) => {
    try {
      const response = await fetch(new URL(file, base));
      if (!response.ok) return null;
      return await createImageBitmap(await response.blob());
    } catch {
      return null;
    }
  };
}

/**
 * The pictures of each quality, loaded on first use. `version` grows each time one arrives, so
 * that the view knows when to rebuild what it derived from them.
 */
export class ArtStore {
  readonly #fetcher: PictureFetcher;
  readonly #sets = new Map<Quality, { art: SceneArt; pictures: ScenePictures }>();
  #version = 0;

  constructor(fetcher: PictureFetcher) {
    this.#fetcher = fetcher;
  }

  get version(): number {
    return this.#version;
  }

  /** Whether every picture of a quality has arrived (the check sheets wait for this). */
  complete(quality: Quality): boolean {
    const set = this.#sets.get(quality);
    return set !== undefined && PICTURE_NAMES.every((name) => fileOf(set.art.spec, name) === null || set.pictures[name] !== null);
  }

  /** The pictures of a quality as they stand now; starts loading them the first time. */
  art(quality: Quality): SceneArt {
    const known = this.#sets.get(quality);
    if (known !== undefined) return known.art;
    const empty = emptyArt(quality);
    const pictures: ScenePictures = { ...empty.pictures };
    const set = { art: { ...empty, pictures }, pictures };
    this.#sets.set(quality, set);
    for (const name of PICTURE_NAMES) {
      const file = fileOf(empty.spec, name);
      if (file === null) continue;
      void this.#fetcher(file).then((picture) => {
        if (picture === null) return;
        pictures[name] = picture;
        this.#version += 1;
      });
    }
    return set.art;
  }
}
