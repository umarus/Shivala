import { ACTIVE_SOUNDS, SOUNDS, SOUND_NAMES } from './catalogue.js';
import type { Bus, LoopName, SoundName } from './catalogue.js';
import type { LoopTarget, OneShot } from './cues.js';
import type { AudioBackend } from './engine.js';
import { REFERENCE_LUFS, SOUND_FILES } from './sounds.generated.js';
import { renderSound } from './synth.js';

/**
 * The Web Audio backend: one `AudioContext` (created on `unlock`, after a gesture), and this
 * graph: each sound -> its own gain -> the bus of its line (« music » or « effects », the two
 * sub-levels) -> the master gain (general volume) -> a gentle limiter -> the speakers.
 *
 * One `AudioBuffer` per sound of the table — decoded from its file when the table names one,
 * synthesized otherwise or when the file fails — and, for the loops, one looping source each
 * whose gain and playback rate follow their targets smoothly. The files are fetched only on
 * `unlock` (the sound is on, a gesture was seen). Also runs on an `OfflineAudioContext`: that
 * is how the WAV files of `docs/sons/` are rendered.
 */

/** Seconds the level of a loop takes to settle on a new target (a time constant). */
const LOOP_GAIN_TAU = 0.14;
const LOOP_RATE_TAU = 0.1;
const FADE_OUT_TAU = 0.1;
/** A file quieter than the reference (its peak capped its gain in the pipeline) is raised at most this much. */
const MAX_LOUDNESS_TRIM_DB = 6;
/** Leading near-silence an MP3 decoder may leave (encoder delay): skipped by the loop points, at most this long. */
const MAX_DECODER_DELAY_S = 0.08;

export type FileFetcher = (file: string) => Promise<ArrayBuffer | null>;

interface Loaded {
  readonly buffer: AudioBuffer;
  /** Level that brings the file to the reference loudness (1 for a synthesized sound). */
  readonly trim: number;
  /** Loop points, in seconds of the buffer. */
  readonly loopStart: number;
  readonly loopEnd: number;
  readonly fromFile: boolean;
}

interface RunningLoop {
  source: AudioBufferSourceNode;
  gain: GainNode;
  target: LoopTarget;
}

/** Where the sound really starts in a decoded loop: past the run of near-zero samples a decoder may put first. */
export function leadingSilence(samples: Float32Array, sampleRate: number): number {
  const limit = Math.min(samples.length, Math.round(MAX_DECODER_DELAY_S * sampleRate));
  let index = 0;
  while (index < limit && Math.abs(samples[index] ?? 0) < 1e-4) index += 1;
  return index >= limit ? 0 : index / sampleRate;
}

/** Linear level that raises a file measured at `lufs` to the reference loudness (never lowers it). */
export function loudnessTrim(lufs: number): number {
  const db = Math.max(0, Math.min(MAX_LOUDNESS_TRIM_DB, REFERENCE_LUFS - lufs));
  return 10 ** (db / 20);
}

export class WebAudioBackend implements AudioBackend {
  readonly #createContext: () => BaseAudioContext;
  readonly #fetchFile: FileFetcher;
  #context: BaseAudioContext | null = null;
  #master: GainNode | null = null;
  #buses: Record<Bus, GainNode> | null = null;
  #volume = 0.9;
  readonly #busVolumes: Record<Bus, number> = { music: 1, effects: 1 };
  readonly #loaded = new Map<SoundName, Loaded>();
  readonly #loops = new Map<LoopName, RunningLoop>();
  /** One-shots placed a moment ahead (`after`): stopped if the sound goes off before they start. */
  readonly #scheduled = new Set<{ source: AudioBufferSourceNode; at: number }>();
  #loading: Promise<void> | null = null;

  readonly #active: ReadonlySet<SoundName>;

  /** `active`: the sounds fetched and played (by default `ACTIVE_SOUNDS`; the essays pass them all). */
  constructor(createContext: () => BaseAudioContext, fetchFile: FileFetcher, active: ReadonlySet<SoundName> = ACTIVE_SOUNDS) {
    this.#active = active;
    this.#createContext = createContext;
    this.#fetchFile = fetchFile;
  }

  /** The context, once unlocked (the check scripts render it offline). */
  get context(): BaseAudioContext | null {
    return this.#context;
  }

  /** Whether a sound plays its file (`true`), its synthesized stand-in (`false`), or nothing yet / at all (`null`). */
  source(name: SoundName): boolean | null {
    const loaded = this.#loaded.get(name);
    return loaded === undefined ? null : loaded.fromFile;
  }

  async unlock(): Promise<boolean> {
    if (this.#context === null) {
      const context = this.#createContext();
      this.#context = context;
      // A limiter for the rare moments when many sounds add up: it leaves the usual mix alone
      // (its peaks stay under -4 dBFS at the default levels) and never lets it clip.
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 3;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.25;
      limiter.connect(context.destination);
      const master = context.createGain();
      master.gain.value = this.#volume * this.#volume;
      master.connect(limiter);
      this.#master = master;
      const bus = (name: Bus): GainNode => {
        const node = context.createGain();
        node.gain.value = this.#busVolumes[name] * this.#busVolumes[name];
        node.connect(master);
        return node;
      };
      this.#buses = { music: bus('music'), effects: bus('effects') };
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
        // A sound the game does not play for now is not even fetched.
        if (!this.#active.has(name)) return;
        const entry = SOUNDS[name];
        if (entry.file !== null) {
          try {
            const bytes = await this.#fetchFile(entry.file);
            if (bytes !== null) {
              const buffer = await context.decodeAudioData(bytes);
              const spec = SOUND_FILES[entry.file];
              const loopStart = entry.loop ? leadingSilence(buffer.getChannelData(0), buffer.sampleRate) : 0;
              const period = spec?.seconds ?? buffer.duration - loopStart;
              const loopEnd = Math.min(buffer.duration, loopStart + period);
              this.#loaded.set(name, { buffer, trim: spec === undefined ? 1 : loudnessTrim(spec.lufs), loopStart, loopEnd, fromFile: true });
              return;
            }
          } catch {
            // Fall through: the synthesized sound stands in.
          }
        }
        if (entry.synth === null) return;
        const samples = renderSound(entry.synth, context.sampleRate);
        const buffer = context.createBuffer(1, samples.length, context.sampleRate);
        buffer.getChannelData(0).set(samples);
        this.#loaded.set(name, { buffer, trim: 1, loopStart: 0, loopEnd: buffer.duration, fromFile: false });
      }),
    );
    // Loops asked for while the sounds were loading start now.
    for (const [name, loop] of this.#loops) if (loop.source.buffer === null) this.#start(name, loop.target);
  }

  setMasterVolume(volume: number): void {
    this.#volume = volume;
    if (this.#master !== null && this.#context !== null) this.#master.gain.setTargetAtTime(volume * volume, this.#context.currentTime, 0.05);
  }

  setBusVolume(bus: Bus, volume: number): void {
    this.#busVolumes[bus] = volume;
    if (this.#buses !== null && this.#context !== null) this.#buses[bus].gain.setTargetAtTime(volume * volume, this.#context.currentTime, 0.05);
  }

  play(name: OneShot): void {
    const context = this.#context;
    const buses = this.#buses;
    const loaded = this.#loaded.get(name);
    if (context === null || buses === null || loaded === undefined) return;
    const entry = SOUNDS[name];
    const source = context.createBufferSource();
    source.buffer = loaded.buffer;
    const gain = context.createGain();
    gain.gain.value = entry.gain * loaded.trim;
    source.connect(gain);
    gain.connect(buses[entry.bus]);
    const at = context.currentTime + (entry.after ?? 0);
    source.start(at);
    const scheduled = { source, at };
    if (at > context.currentTime) this.#scheduled.add(scheduled);
    source.onended = () => {
      this.#scheduled.delete(scheduled);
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
    const level = target.gain * SOUNDS[name].gain * (this.#loaded.get(name)?.trim ?? 1);
    // Automation events are only written when the target has moved: not sixty times a second for nothing.
    if (Math.abs(running.target.gain - target.gain) > 0.004) running.gain.gain.setTargetAtTime(level, now, LOOP_GAIN_TAU);
    if (Math.abs(running.target.rate - target.rate) > 0.004) running.source.playbackRate.setTargetAtTime(target.rate, now, LOOP_RATE_TAU);
    running.target = target;
  }

  #start(name: LoopName, target: LoopTarget): void {
    const context = this.#context;
    const buses = this.#buses;
    if (context === null || buses === null) return;
    const entry = SOUNDS[name];
    const known = this.#loops.get(name);
    const source = known?.source ?? context.createBufferSource();
    const gain = known?.gain ?? context.createGain();
    const loaded = this.#loaded.get(name);
    if (known === undefined) {
      gain.gain.value = 0;
      source.loop = true;
      source.connect(gain);
      gain.connect(buses[entry.bus]);
      this.#loops.set(name, { source, gain, target });
    }
    if (loaded === undefined) return; // still loading (or no sound at all): starts once the sounds are there
    const now = context.currentTime;
    source.buffer = loaded.buffer;
    source.loopStart = loaded.loopStart;
    source.loopEnd = loaded.loopEnd;
    source.playbackRate.value = target.rate;
    // A loop starts where it should be: the gallop on the stride the bison is drawn in.
    const period = loaded.loopEnd - loaded.loopStart;
    source.start(now, loaded.loopStart + Math.max(0, Math.min(0.999, target.phase)) * period);
    // It comes in over its `fadeIn` (the music: a slow fade when the sound is turned on).
    const tau = (entry.fadeIn ?? LOOP_GAIN_TAU * 3) / 3;
    gain.gain.setTargetAtTime(target.gain * entry.gain * loaded.trim, now, tau);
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
    // Sounds placed ahead that have not started yet are dropped.
    const now = this.#context?.currentTime ?? 0;
    for (const scheduled of [...this.#scheduled]) {
      if (scheduled.at > now) {
        scheduled.source.stop();
        this.#scheduled.delete(scheduled);
      }
    }
  }
}

/** The files of the table, fetched from where the page is served (`public/sounds/`), once `ready` has settled (the first playable frame). */
export function browserFileFetcher(base: string, ready: Promise<void> = Promise.resolve()): FileFetcher {
  return async (file) => {
    await ready;
    const response = await fetch(new URL(file, base));
    if (!response.ok) return null;
    return response.arrayBuffer();
  };
}
