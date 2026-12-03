import { SOUNDS, SOUND_NAMES } from './catalogue.js';
import type { LoopName, SoundName } from './catalogue.js';
import type { LoopTarget, OneShot } from './cues.js';
import type { AudioBackend } from './engine.js';
import { renderSound } from './synth.js';

/**
 * The Web Audio backend: one `AudioContext` (created on `unlock`, after a gesture), a master
 * gain, one `AudioBuffer` per sound of the table — decoded from its file when the table names
 * one, synthesized otherwise — and, for the loops, one looping source each whose gain and
 * playback rate follow their targets smoothly. Also runs on an `OfflineAudioContext`: that is
 * how the WAV files of `docs/sons/` are rendered.
 */

/** Seconds the level of a loop takes to settle on a new target (a time constant). */
const LOOP_GAIN_TAU = 0.14;
const LOOP_RATE_TAU = 0.1;
const FADE_OUT_TAU = 0.1;

export type FileFetcher = (file: string) => Promise<ArrayBuffer | null>;

export class WebAudioBackend implements AudioBackend {
  readonly #createContext: () => BaseAudioContext;
  readonly #fetchFile: FileFetcher;
  #context: BaseAudioContext | null = null;
  #master: GainNode | null = null;
  #volume = 0.8;
  readonly #buffers = new Map<SoundName, AudioBuffer>();
  readonly #loops = new Map<LoopName, { source: AudioBufferSourceNode; gain: GainNode; target: LoopTarget }>();
  #loading: Promise<void> | null = null;

  constructor(createContext: () => BaseAudioContext, fetchFile: FileFetcher) {
    this.#createContext = createContext;
    this.#fetchFile = fetchFile;
  }

  /** The context, once unlocked (the check scripts render it offline). */
  get context(): BaseAudioContext | null {
    return this.#context;
  }

  async unlock(): Promise<boolean> {
    if (this.#context === null) {
      const context = this.#createContext();
      this.#context = context;
      const master = context.createGain();
      master.gain.value = this.#volume * this.#volume;
      master.connect(context.destination);
      this.#master = master;
      this.#loading = this.#load(context);
    }
    const context = this.#context;
    const offline = typeof OfflineAudioContext !== 'undefined' && context instanceof OfflineAudioContext;
    if (!offline && context.state !== 'running') {
      try {
        await (context as AudioContext).resume();
      } catch {
        return false;
      }
    }
    await this.#loading;
    return offline || context.state === 'running';
  }

  /** Every sound of the table, from its file or from the synthesizer; a failure falls back on the synthesizer. */
  async #load(context: BaseAudioContext): Promise<void> {
    await Promise.all(
      SOUND_NAMES.map(async (name) => {
        const file = SOUNDS[name].file;
        if (file !== null) {
          try {
            const bytes = await this.#fetchFile(file);
            if (bytes !== null) {
              this.#buffers.set(name, await context.decodeAudioData(bytes));
              return;
            }
          } catch {
            // Fall through: the synthesized sound stands in.
          }
        }
        const samples = renderSound(name, context.sampleRate);
        const buffer = context.createBuffer(1, samples.length, context.sampleRate);
        buffer.getChannelData(0).set(samples);
        this.#buffers.set(name, buffer);
      }),
    );
    // Loops asked for while the sounds were loading start now.
    for (const [name, loop] of this.#loops) if (loop.source.buffer === null) this.#start(name, loop.target);
  }

  setMasterVolume(volume: number): void {
    this.#volume = volume;
    if (this.#master !== null && this.#context !== null) this.#master.gain.setTargetAtTime(volume * volume, this.#context.currentTime, 0.05);
  }

  play(name: OneShot): void {
    const context = this.#context;
    const master = this.#master;
    const buffer = this.#buffers.get(name);
    if (context === null || master === null || buffer === undefined) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    const gain = context.createGain();
    gain.gain.value = SOUNDS[name].gain;
    source.connect(gain);
    gain.connect(master);
    source.start();
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
  }

  loop(name: LoopName, target: LoopTarget): void {
    const context = this.#context;
    if (context === null) return;
    const running = this.#loops.get(name);
    if (target.gain <= 0.001) {
      if (running !== undefined) this.#stop(name);
      return;
    }
    if (running === undefined) {
      this.#start(name, target);
      return;
    }
    const now = context.currentTime;
    const level = target.gain * SOUNDS[name].gain;
    // Automation events are only written when the target has moved: not sixty times a second for nothing.
    if (Math.abs(running.target.gain - target.gain) > 0.004) running.gain.gain.setTargetAtTime(level, now, LOOP_GAIN_TAU);
    if (Math.abs(running.target.rate - target.rate) > 0.004) running.source.playbackRate.setTargetAtTime(target.rate, now, LOOP_RATE_TAU);
    running.target = target;
  }

  #start(name: LoopName, target: LoopTarget): void {
    const context = this.#context;
    const master = this.#master;
    if (context === null || master === null) return;
    const known = this.#loops.get(name);
    const source = known?.source ?? context.createBufferSource();
    const gain = known?.gain ?? context.createGain();
    const buffer = this.#buffers.get(name);
    if (known === undefined) {
      gain.gain.value = 0;
      source.loop = true;
      source.connect(gain);
      gain.connect(master);
      this.#loops.set(name, { source, gain, target });
    }
    if (buffer === undefined) return; // still loading: starts once the sounds are there
    const now = context.currentTime;
    source.buffer = buffer;
    source.playbackRate.value = target.rate;
    // A loop starts where it should be: the gallop on the stride the bison is drawn in.
    source.start(now, Math.max(0, Math.min(0.999, target.phase)) * buffer.duration);
    gain.gain.setTargetAtTime(target.gain * SOUNDS[name].gain, now, LOOP_GAIN_TAU);
  }

  #stop(name: LoopName): void {
    const context = this.#context;
    const loop = this.#loops.get(name);
    if (context === null || loop === undefined) return;
    this.#loops.delete(name);
    const now = context.currentTime;
    loop.gain.gain.cancelScheduledValues(now);
    loop.gain.gain.setTargetAtTime(0, now, FADE_OUT_TAU);
    if (loop.source.buffer !== null) loop.source.stop(now + FADE_OUT_TAU * 6);
    const { source, gain } = loop;
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
  }

  silence(): void {
    for (const name of [...this.#loops.keys()]) this.#stop(name);
  }
}

/** The files of the table, fetched from where the page is served (`public/sounds/`). */
export function browserFileFetcher(base: string): FileFetcher {
  return async (file) => {
    const response = await fetch(new URL(file, base));
    if (!response.ok) return null;
    return response.arrayBuffer();
  };
}
