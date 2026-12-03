import type { Quality } from '../scene/kit.js';
import type { LoopName, SoundName } from './catalogue.js';
import { cuesBetween } from './cues.js';
import type { AudioSnapshot, LoopTarget, OneShot } from './cues.js';

/**
 * The sound of the game, and the rules it obeys (nothing here touches the Web Audio API):
 *
 * - OFF by default; the player turns it on with the « Son » button, and the choice is kept
 *   in local storage — one choice per quality: the light mode (« Allégé ») stays silent until
 *   the player turns the sound on while in it;
 * - nothing plays before a gesture of the player (the browsers' rule): the backend is unlocked
 *   on the first pointer or key event once the sound is on, and the loops start then;
 * - a general volume, kept too.
 *
 * Every frame the game hands a snapshot of what it shows (`AudioSnapshot`); `cues.ts` turns
 * the change into sounds. While the sound is off the snapshot is still followed, so that
 * turning it on replays nothing that has already happened.
 */

/** What plays the sounds: the Web Audio backend in the browser, a fake in the essays. */
export interface AudioBackend {
  /** Creates or resumes the audio context (after a gesture); `true` once it runs. */
  unlock(): Promise<boolean>;
  setMasterVolume(volume: number): void;
  play(name: OneShot): void;
  /** Sets a loop's level and pace; a gain of 0 stops it. */
  loop(name: LoopName, target: LoopTarget): void;
  /** Stops every loop at once (sound turned off, page hidden). */
  silence(): void;
}

export interface AudioPrefs {
  readonly full: boolean;
  readonly light: boolean;
  /** 0 to 1. */
  readonly volume: number;
}

export const DEFAULT_PREFS: AudioPrefs = { full: false, light: false, volume: 0.8 };

export interface PrefsStorage {
  get(): string | null;
  set(value: string): void;
}

/** The browser's local storage under `key`; storage refused (private mode, quota, policy) is no error: the choice is just not kept. */
export function localPrefsStorage(key: string, storage: () => Storage | null): PrefsStorage {
  return {
    get: () => {
      try {
        return storage()?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    set: (value) => {
      try {
        storage()?.setItem(key, value);
      } catch {
        // Not kept: the sound still follows the choice for this visit.
      }
    },
  };
}

export function parsePrefs(text: string | null): AudioPrefs {
  if (text === null) return DEFAULT_PREFS;
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== 'object' || raw === null) return DEFAULT_PREFS;
    const record = raw as Record<string, unknown>;
    const volume = typeof record['volume'] === 'number' && Number.isFinite(record['volume']) ? Math.max(0, Math.min(1, record['volume'])) : DEFAULT_PREFS.volume;
    return { full: record['full'] === true, light: record['light'] === true, volume };
  } catch {
    return DEFAULT_PREFS;
  }
}

export class GameAudio {
  readonly #backend: AudioBackend;
  readonly #storage: PrefsStorage;
  #prefs: AudioPrefs;
  #quality: Quality;
  #unlocked = false;
  #unlocking: Promise<boolean> | null = null;
  #hidden = false;
  #before: AudioSnapshot | null = null;
  #loops: Record<LoopName, LoopTarget> = { night: { gain: 0, rate: 1, phase: 0 }, gallop: { gain: 0, rate: 1, phase: 0 } };
  readonly #listeners = new Set<() => void>();

  constructor(backend: AudioBackend, storage: PrefsStorage, quality: Quality) {
    this.#backend = backend;
    this.#storage = storage;
    this.#quality = quality;
    this.#prefs = parsePrefs(storage.get());
    backend.setMasterVolume(this.#prefs.volume);
  }

  get prefs(): AudioPrefs {
    return this.#prefs;
  }

  /** The player wants sound in the current quality. */
  get on(): boolean {
    return this.#prefs[this.#quality];
  }

  /** The backend runs: a gesture has been seen while the sound was on. */
  get unlocked(): boolean {
    return this.#unlocked;
  }

  /** Sound actually plays: wanted, unlocked, and the page is visible. */
  get active(): boolean {
    return this.on && this.#unlocked && !this.#hidden;
  }

  get volume(): number {
    return this.#prefs.volume;
  }

  /** Called when the button or the volume changes state. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #save(prefs: AudioPrefs): void {
    this.#prefs = prefs;
    this.#storage.set(JSON.stringify(prefs));
    for (const listener of this.#listeners) listener();
  }

  /**
   * The « Son » button (a click: a gesture). Sound wanted but still waiting for a gesture (a
   * choice kept from an earlier visit): the click starts it rather than turning it off.
   */
  toggle(): void {
    if (this.on && !this.#unlocked) this.gesture();
    else this.setOn(!this.on);
  }

  setOn(on: boolean): void {
    this.#save({ ...this.#prefs, [this.#quality]: on });
    if (on) this.gesture();
    else this.#apply();
  }

  setVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    this.#save({ ...this.#prefs, volume: clamped });
    this.#backend.setMasterVolume(clamped);
  }

  /** The scene changed quality: the sound follows the choice made for that quality. */
  setQuality(quality: Quality): void {
    this.#quality = quality;
    this.#apply();
    for (const listener of this.#listeners) listener();
  }

  /** The page is hidden or shown again (`visibilitychange`). */
  setHidden(hidden: boolean): void {
    this.#hidden = hidden;
    this.#apply();
  }

  /** A gesture of the player (pointer, key): the backend may start now, if the sound is wanted. */
  gesture(): void {
    if (!this.on || this.#unlocked || this.#unlocking !== null) return;
    this.#unlocking = this.#backend.unlock().then(
      (running) => {
        this.#unlocking = null;
        this.#unlocked = running;
        this.#apply();
        for (const listener of this.#listeners) listener();
        return running;
      },
      () => {
        this.#unlocking = null;
        return false;
      },
    );
  }

  /** Pushes the loops to the backend as the rules allow, or silences it. */
  #apply(): void {
    if (!this.active) {
      if (this.#unlocked) this.#backend.silence();
      return;
    }
    for (const name of ['night', 'gallop'] as const) this.#backend.loop(name, this.#loops[name]);
  }

  /** One frame: the sounds the change asks for, and the loops as they should sound now. */
  frame(now: AudioSnapshot): void {
    const cues = cuesBetween(this.#before, now);
    this.#before = now;
    this.#loops = { night: cues.night, gallop: cues.gallop };
    if (!this.active) return;
    for (const name of cues.oneShots) this.#backend.play(name);
    this.#backend.loop('night', cues.night);
    this.#backend.loop('gallop', cues.gallop);
  }

  /** Plays one sound by hand (used by the essays and the check scripts). */
  play(name: Exclude<SoundName, LoopName>): void {
    if (this.active) this.#backend.play(name);
  }
}
