import { formatMultiplier, formatSeconds, percentOf } from '../format/units.js';
import type { RoundView } from '../state/store.js';
import { ArtStore, browserFetcher } from './art.js';
import { nightGradeOf } from './grade.js';
import type { NightGrade } from './grade.js';
import { sceneModel, tierOf, tierProgress } from './model.js';
import type { SceneModel, ScenePhase } from './model.js';
import { Planes } from './planes.js';
import { drawFrame } from './renderer.js';
import type { Quality } from './renderer.js';

/**
 * Hosts the canvas and the texts laid over it (multiplier, countdown, banners). Every frame it
 * reads the round the server announced and the estimated server time; it holds no game rule.
 */

export interface SceneViewDeps {
  /** Round currently announced by the server. */
  readonly round: () => RoundView | null;
  /** Estimated server time (ms since the Unix epoch). */
  readonly serverNow: () => number;
}

const MAX_PIXEL_RATIO = 2;
const LIGHT_FRAME_MS = 1_000 / 30;

export class SceneView {
  readonly #deps: SceneViewDeps;
  readonly #canvas: HTMLCanvasElement;
  readonly #ctx: CanvasRenderingContext2D;
  readonly #multiplier: HTMLElement;
  readonly #caption: HTMLElement;
  readonly #countdown: HTMLElement;
  readonly #countdownBar: HTMLElement;
  readonly #countdownText: HTMLElement;
  readonly #banner: HTMLElement;
  readonly #stage: HTMLElement;
  #quality: Quality;
  #ratio = 1;
  /** The pictures of the scene, loaded in the background; the scene draws what has arrived. */
  readonly #art: ArtStore;
  /** What is derived from them once for the current size and mode (see `Planes`). */
  #planes: Planes | null = null;
  #planesAt = 0;
  #planesVersion = -1;
  #width = 0;
  #height = 0;
  #lastFrameAt = 0;
  #frame = 0;
  /** What the previous frame showed, to date the stop of a round on this screen. */
  #lastPhase: ScenePhase = 'IDLE';
  #lastRoundId: string | null = null;
  #stoppedAt: number | null = null;
  #lastRunElapsed = 0;
  #lastText = '';
  #bisonStride = 0;
  #caught = false;
  /** How dark the night is (`grade.ts`; `?nuit=` in the address to try a preset). */
  readonly #grade: NightGrade = nightGradeOf(window.location.search);

  constructor(stage: HTMLElement, deps: SceneViewDeps, quality: Quality, art = new ArtStore(browserFetcher(new URL('art/', document.baseURI).href))) {
    this.#deps = deps;
    this.#art = art;
    this.#stage = stage;
    this.#quality = quality;
    const find = <T extends HTMLElement>(selector: string): T => {
      const element = stage.querySelector<T>(selector);
      if (element === null) throw new Error(`scene: missing ${selector}`);
      return element;
    };
    this.#canvas = find<HTMLCanvasElement>('canvas');
    const ctx = this.#canvas.getContext('2d', { alpha: false });
    if (ctx === null) throw new Error('scene: no 2D context');
    this.#ctx = ctx;
    this.#multiplier = find('[data-role="multiplier"]');
    this.#caption = find('[data-role="caption"]');
    this.#countdown = find('[data-role="countdown"]');
    this.#countdownBar = find('[data-role="countdown-bar"]');
    this.#countdownText = find('[data-role="countdown-text"]');
    this.#banner = find('[data-role="banner"]');
    new ResizeObserver(() => this.#resize()).observe(this.#canvas);
    this.#resize();
  }

  get quality(): Quality {
    return this.#quality;
  }

  setQuality(quality: Quality): void {
    this.#quality = quality;
    this.#resize();
  }

  /** Strides of the gallop loop the last frame showed: the sound of the hooves follows it. */
  get bisonStride(): number {
    return this.#bisonStride;
  }

  /** Whether the last frame showed the bison reaching the runner: the sound of the catch waits for it. */
  get caught(): boolean {
    return this.#caught;
  }

  start(): void {
    const loop = (now: number): void => {
      this.#frame = requestAnimationFrame(loop);
      // The light mode draws thirty pictures a second at most.
      if (this.#quality === 'light' && now - this.#lastFrameAt < LIGHT_FRAME_MS - 1) return;
      this.#lastFrameAt = now;
      this.render(now);
    };
    this.#frame = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.#frame);
  }

  #resize(): void {
    const ratio = this.#quality === 'light' ? 1 : Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio || 1);
    const box = this.#canvas.getBoundingClientRect();
    this.#width = Math.max(1, Math.round(box.width));
    this.#height = Math.max(1, Math.round(box.height));
    this.#canvas.width = Math.round(this.#width * ratio);
    this.#canvas.height = Math.round(this.#height * ratio);
    this.#ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.#ratio = ratio;
  }

  /** Draws one frame. `localNow` is a monotonic local clock (animation only). */
  render(localNow: number): void {
    const model = sceneModel(this.#deps.round(), this.#deps.serverNow());
    const stoppedNow = model.phase === 'CRASHED' || model.phase === 'VOIDED';
    if (model.roundId !== this.#lastRoundId || !stoppedNow) this.#stoppedAt = null;
    if (stoppedNow && this.#stoppedAt === null) {
      // Arriving on a round already stopped (reconnection): the catch is already over. A round
      // seen open that stops at once (1,00x: never seen running) stops now, on this screen.
      const seen = (this.#lastPhase === 'RUNNING' || this.#lastPhase === 'BETTING') && model.roundId === this.#lastRoundId;
      this.#stoppedAt = seen ? localNow : localNow - 5_000;
    }
    if (model.phase === 'RUNNING') this.#lastRunElapsed = model.elapsedMs;
    const elapsedMs = model.phase === 'VOIDED' ? this.#lastRunElapsed : model.elapsedMs;
    this.#lastPhase = model.phase;
    this.#lastRoundId = model.roundId;

    const art = this.#art.art(this.#quality);
    // Preparing the planes takes a while: while the pictures are still arriving one by one,
    // it is done again twice a second at most, and at once when the last one is there.
    const stale = this.#planes === null || !this.#planes.fits(this.#width, this.#height, this.#quality, this.#art.version);
    const resized = this.#planes === null || !this.#planes.fits(this.#width, this.#height, this.#quality, this.#planesVersion);
    if (stale && (resized || this.#art.complete(this.#quality) || localNow - this.#planesAt > 500)) {
      this.#planesAt = localNow;
      this.#planesVersion = this.#art.version;
      this.#planes = new Planes(this.#width, this.#height, this.#quality, this.#ratio, art, this.#art.version, (width, height) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        return canvas;
      });
    }
    const report = drawFrame(
      this.#ctx,
      this.#width,
      this.#height,
      {
        phase: model.phase,
        elapsedMs,
        tierProgress: model.phase === 'BETTING' || model.phase === 'IDLE' ? 0 : tierProgress(elapsedMs, model.growthRatePerMs),
        growthRatePerMs: model.growthRatePerMs,
        idleMs: localNow,
        stoppedForMs: this.#stoppedAt === null ? null : localNow - this.#stoppedAt,
        quality: this.#quality,
        grade: this.#grade,
      },
      art,
      this.#planes ?? undefined,
    );
    this.#bisonStride = report.bisonStride;
    this.#caught = report.caught;
    this.#overlay(model);
  }

  #overlay(model: SceneModel): void {
    const text = model.multiplierCents === null ? '' : formatMultiplier(model.multiplierCents);
    const seconds = formatSeconds(model.countdownMs);
    // « Rattrapé ! » waits for the frame where the bison meets the runner on screen, not for the
    // stop itself: the stop comes first, then the take plays the catch (owner's remark, 2026-12-04).
    const caughtOnScreen = model.phase === 'CRASHED' && this.#caught;
    const key = `${model.phase}|${text}|${seconds}|${caughtOnScreen}`;
    if (key === this.#lastText) return;
    this.#lastText = key;
    this.#stage.dataset['phase'] = model.phase;
    this.#stage.dataset['tier'] = String(model.multiplierCents === null ? 0 : tierOf(model.multiplierCents));
    this.#multiplier.textContent = text;
    this.#multiplier.hidden = text === '';
    this.#countdown.hidden = model.phase !== 'BETTING';
    this.#banner.hidden = model.phase !== 'VOIDED' && model.phase !== 'IDLE';
    switch (model.phase) {
      case 'BETTING': {
        this.#countdownText.textContent = model.countdownMs > 0 ? `Départ dans ${seconds} s` : 'Départ…';
        this.#countdownBar.style.width = `${percentOf(model.countdownMs, model.bettingTotalMs)}%`;
        this.#caption.textContent = 'Placez vos mises';
        break;
      }
      case 'RUNNING':
        this.#caption.textContent = 'Encaissez avant qu’il soit rattrapé !';
        break;
      case 'CRASHED':
        this.#caption.textContent = caughtOnScreen ? 'Rattrapé !' : '';
        break;
      case 'VOIDED':
        this.#caption.textContent = '';
        this.#banner.textContent = 'Manche annulée — mises remboursées';
        break;
      case 'IDLE':
        this.#caption.textContent = '';
        this.#banner.textContent = 'En attente de la prochaine manche…';
        break;
    }
  }
}
