import { TEST_GAME_CONFIG } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { ACTIVE_SOUNDS, SOUND_NAMES } from './catalogue.js';
import type { Bus, LoopName } from './catalogue.js';
import type { AudioSnapshot, LoopTarget, OneShot } from './cues.js';
import { DEFAULT_PREFS, GameAudio, localPrefsStorage, parsePrefs } from './engine.js';
import type { AudioBackend, PrefsStorage } from './engine.js';

class FakeBackend implements AudioBackend {
  readonly played: OneShot[] = [];
  readonly loops: { name: LoopName; target: LoopTarget }[] = [];
  unlocks = 0;
  silenced = 0;
  volume = -1;
  #release: ((running: boolean) => void) | null = null;
  unlock(): Promise<boolean> {
    this.unlocks += 1;
    return new Promise((resolve) => {
      this.#release = resolve;
    });
  }
  /** The browser lets the context run (or not). */
  async grant(running = true): Promise<void> {
    this.#release?.(running);
    await Promise.resolve();
    await Promise.resolve();
  }
  setMasterVolume(volume: number): void {
    this.volume = volume;
  }
  readonly buses: Partial<Record<Bus, number>> = {};
  setBusVolume(bus: Bus, volume: number): void {
    this.buses[bus] = volume;
  }
  play(name: OneShot): void {
    this.played.push(name);
  }
  loop(name: LoopName, target: LoopTarget): void {
    this.loops.push({ name, target });
  }
  silence(): void {
    this.silenced += 1;
  }
}

function memory(initial: string | null = null): PrefsStorage & { value: string | null } {
  const store = {
    value: initial,
    get: () => store.value,
    set: (value: string) => {
      store.value = value;
    },
  };
  return store;
}

const base: AudioSnapshot = {
  phase: 'BETTING',
  roundId: 'r-1',
  countdownMs: 900,
  multiplierCents: null,
  elapsedMs: 0,
  tierProgress: 0,
  growthRatePerMs: TEST_GAME_CONFIG.growthRatePerMs,
  gallopPhase: 0,
  slots: [
    { betId: null, status: null, error: null },
    { betId: null, status: null, error: null },
  ],
};
const runningFrame: AudioSnapshot = { ...base, phase: 'RUNNING', countdownMs: 0, elapsedMs: 0, multiplierCents: 100 };
const caughtFrame: AudioSnapshot = { ...base, phase: 'CRASHED', countdownMs: 0, multiplierCents: 100 };

/** The essays below check the whole wiring: every sound plays. The game itself plays `ACTIVE_SOUNDS` only. */
const EVERY_SOUND = new Set(SOUND_NAMES);

describe('game audio: the rules of the sound', () => {
  it('is on by default (owner, 2026-12-04), yet nothing plays before a gesture of the player', async () => {
    const backend = new FakeBackend();
    const audio = new GameAudio(backend, memory(), 'full', EVERY_SOUND);
    expect(audio.on).toBe(true);
    audio.frame(base);
    audio.frame(runningFrame);
    expect(backend.unlocks).toBe(0);
    expect(backend.played).toEqual([]);
    expect(backend.loops).toEqual([]);
    audio.gesture();
    await backend.grant();
    expect(backend.unlocks).toBe(1);
    expect(audio.active).toBe(true);
  });

  it('turned off by the player: no gesture unlocks it, no game event plays', async () => {
    const backend = new FakeBackend();
    const audio = new GameAudio(backend, memory(), 'full', EVERY_SOUND);
    audio.setOn(false);
    audio.gesture();
    audio.frame(base);
    audio.frame(runningFrame);
    audio.frame(caughtFrame);
    await backend.grant();
    expect(backend.unlocks).toBe(0);
    expect(backend.played).toEqual([]);
    expect(backend.loops).toEqual([]);
  });

  it('turned on: nothing plays before the browser runs the context after the gesture', async () => {
    const backend = new FakeBackend();
    const storage = memory();
    const audio = new GameAudio(backend, storage, 'full', EVERY_SOUND);
    audio.frame(base);
    audio.toggle();
    expect(audio.on).toBe(true);
    expect(backend.unlocks).toBe(1);
    audio.frame(runningFrame);
    expect(backend.played).toEqual([]);
    await backend.grant();
    expect(audio.active).toBe(true);
    // The loops start once it runs; the « top » it missed is not replayed late.
    expect(backend.loops.map((entry) => entry.name)).toEqual(['music', 'night', 'tension', 'gallop', 'steps']);
    audio.frame(caughtFrame);
    expect(backend.played).toEqual(['caught', 'fall']);
    expect(parsePrefs(storage.value)).toEqual({ ...DEFAULT_PREFS, full: true });
  });

  it('a choice kept from an earlier visit still waits for a gesture', async () => {
    const backend = new FakeBackend();
    const audio = new GameAudio(backend, memory(JSON.stringify({ full: true, light: false, volume: 0.5 })), 'full', EVERY_SOUND);
    expect(audio.on).toBe(true);
    expect(backend.volume).toBe(0.5);
    audio.frame(base);
    audio.frame(runningFrame);
    expect(backend.unlocks).toBe(0);
    expect(backend.played).toEqual([]);
    audio.gesture();
    await backend.grant();
    audio.frame(caughtFrame);
    expect(backend.played).toEqual(['caught', 'fall']);
  });

  it('a click on the button while waiting for a gesture starts the sound instead of cutting it', async () => {
    const backend = new FakeBackend();
    const audio = new GameAudio(backend, memory(JSON.stringify({ full: true, light: false, volume: 0.8 })), 'full', EVERY_SOUND);
    audio.toggle();
    await backend.grant();
    expect(audio.on).toBe(true);
    expect(audio.active).toBe(true);
    audio.toggle();
    expect(audio.on).toBe(false);
    expect(backend.silenced).toBe(1);
  });

  it('the light mode keeps its own choice: turned off there, it stays silent; full quality keeps its own', async () => {
    const backend = new FakeBackend();
    const audio = new GameAudio(backend, memory(), 'full', EVERY_SOUND);
    audio.gesture();
    await backend.grant();
    expect(audio.active).toBe(true);
    audio.setQuality('light');
    expect(audio.on).toBe(true);
    audio.setOn(false);
    expect(audio.active).toBe(false);
    audio.frame(base);
    audio.frame(runningFrame);
    audio.frame(caughtFrame);
    expect(backend.played).toEqual([]);
    audio.setQuality('full');
    expect(audio.on).toBe(true);
  });

  it('a light mode first visit: a gesture does nothing', async () => {
    const backend = new FakeBackend();
    const audio = new GameAudio(backend, memory(JSON.stringify({ full: true, light: false, volume: 0.8 })), 'light', EVERY_SOUND);
    audio.gesture();
    await backend.grant();
    expect(backend.unlocks).toBe(0);
  });

  it('a hidden page is silent, and the browser refusing to run keeps it silent', async () => {
    const backend = new FakeBackend();
    const audio = new GameAudio(backend, memory(), 'full', EVERY_SOUND);
    audio.toggle();
    await backend.grant();
    audio.setHidden(true);
    audio.frame(base);
    audio.frame(runningFrame);
    expect(backend.played).toEqual([]);
    audio.setHidden(false);

    const refused = new FakeBackend();
    const other = new GameAudio(refused, memory(), 'full', EVERY_SOUND);
    other.toggle();
    await refused.grant(false);
    expect(other.active).toBe(false);
    other.frame(base);
    other.frame(runningFrame);
    expect(refused.played).toEqual([]);
  });

  it('the general volume is clamped, kept and passed on', () => {
    const backend = new FakeBackend();
    const storage = memory();
    const audio = new GameAudio(backend, storage, 'full', EVERY_SOUND);
    audio.setVolume(1.7);
    expect(backend.volume).toBe(1);
    audio.setVolume(0.3);
    expect(parsePrefs(storage.value).volume).toBe(0.3);
    expect(new GameAudio(new FakeBackend(), storage, 'full', EVERY_SOUND).volume).toBe(0.3);
  });

  it('the two sub-levels (music, effects) are clamped, kept and passed on; an older choice without them reads the defaults', () => {
    const backend = new FakeBackend();
    const storage = memory(JSON.stringify({ full: true, light: false, volume: 0.5 }));
    const audio = new GameAudio(backend, storage, 'full', EVERY_SOUND);
    expect(backend.buses).toEqual({ music: DEFAULT_PREFS.music, effects: DEFAULT_PREFS.effects });
    audio.setMix('music', -2);
    audio.setMix('effects', 0.35);
    expect(backend.buses).toEqual({ music: 0, effects: 0.35 });
    expect(parsePrefs(storage.value)).toEqual({ full: true, light: false, volume: 0.5, music: 0, effects: 0.35 });
    const again = new GameAudio(new FakeBackend(), storage, 'full', EVERY_SOUND);
    expect(again.mix('music')).toBe(0);
    expect(again.mix('effects')).toBe(0.35);
  });

  it('a click on a button plays « click » only once the sound runs, never before the gesture', async () => {
    const backend = new FakeBackend();
    const audio = new GameAudio(backend, memory(JSON.stringify({ full: true, light: false, volume: 0.8 })), 'full', EVERY_SOUND);
    audio.click();
    expect(backend.played).toEqual([]);
    audio.gesture();
    audio.click();
    expect(backend.played).toEqual([]);
    await backend.grant();
    audio.click();
    expect(backend.played).toEqual(['click']);
    audio.setOn(false);
    audio.click();
    expect(backend.played).toEqual(['click']);
  });

  it('reads damaged preferences as the defaults', () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{')).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('42')).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{"full":"yes","volume":"loud"}')).toEqual(DEFAULT_PREFS);
  });

  it('a storage that throws (private mode, policy) is no error', () => {
    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    } as unknown as Storage;
    const storage = localPrefsStorage('k', () => throwing);
    expect(storage.get()).toBeNull();
    expect(() => storage.set('x')).not.toThrow();
    const audio = new GameAudio(new FakeBackend(), storage, 'full', EVERY_SOUND);
    expect(() => audio.toggle()).not.toThrow();
    expect(audio.on).toBe(true);
    expect(localPrefsStorage('k', () => null).get()).toBeNull();
  });
});

describe('game audio: for now, the music only (owner, 2026-12-04)', () => {
  it('plays only « musique-ambiance », the start and the impact by default: no other effect, no other loop, no click', async () => {
    expect([...ACTIVE_SOUNDS]).toEqual(['music', 'caught', 'start']);
    const backend = new FakeBackend();
    const audio = new GameAudio(backend, memory(), 'full');
    audio.gesture();
    await backend.grant();
    audio.frame(base);
    audio.frame(runningFrame);
    audio.frame(caughtFrame);
    audio.click();
    expect(backend.played).toEqual(['start', 'caught']);
    const sounding = new Set(backend.loops.filter((entry) => entry.target.gain > 0).map((entry) => entry.name));
    expect([...sounding]).toEqual(['music']);
  });
});

