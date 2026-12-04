import { existsSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { LOOP_NAMES, SOUND_NAMES, SOUNDS } from './catalogue.js';
import type { SoundName } from './catalogue.js';
import { SOUND_FILES } from './sounds.generated.js';
import { leadingSilence, loudnessTrim, WebAudioBackend } from './web-backend.js';

/**
 * A fake of the few Web Audio objects the backend uses: enough to see which buffer each sound
 * plays, through which bus, and when. The decoded « file » carries its name.
 */

class FakeParam {
  value = 0;
  readonly targets: { value: number; at: number; tau: number }[] = [];
  setTargetAtTime(value: number, at: number, tau: number): void {
    this.targets.push({ value, at, tau });
  }
  cancelScheduledValues(): void {}
}

class FakeNode {
  readonly outputs: FakeNode[] = [];
  connect(node: FakeNode): void {
    this.outputs.push(node);
  }
  disconnect(): void {}
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam();
}

class FakeBuffer {
  readonly channels: Float32Array[];
  constructor(
    readonly label: string,
    readonly length: number,
    readonly sampleRate: number,
    lead = 0,
  ) {
    const data = new Float32Array(length).fill(0.3);
    data.fill(0, 0, lead);
    this.channels = [data];
  }
  get duration(): number {
    return this.length / this.sampleRate;
  }
  getChannelData(index: number): Float32Array {
    return this.channels[index] ?? new Float32Array(0);
  }
}

class FakeSource extends FakeNode {
  buffer: FakeBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  readonly playbackRate = new FakeParam();
  startedAt: number | null = null;
  offset = 0;
  stopped = false;
  onended: (() => void) | null = null;
  start(at = 0, offset = 0): void {
    this.startedAt = at;
    this.offset = offset;
  }
  stop(): void {
    this.stopped = true;
  }
}

class FakeContext {
  readonly sampleRate = 48_000;
  currentTime = 10;
  state = 'running';
  readonly destination = new FakeNode();
  readonly sources: FakeSource[] = [];
  readonly gains: FakeGain[] = [];
  /** Files whose decoding fails. */
  readonly broken = new Set<string>();
  /** Leading silence the « decoder » puts before a file, in samples. */
  lead = 0;
  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }
  createDynamicsCompressor(): FakeNode & Record<'threshold' | 'knee' | 'ratio' | 'attack' | 'release', FakeParam> {
    return Object.assign(new FakeNode(), { threshold: new FakeParam(), knee: new FakeParam(), ratio: new FakeParam(), attack: new FakeParam(), release: new FakeParam() });
  }
  createBufferSource(): FakeSource {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
  createBuffer(_channels: number, length: number, sampleRate: number): FakeBuffer {
    return new FakeBuffer('synth', length, sampleRate);
  }
  decodeAudioData(bytes: ArrayBuffer): Promise<FakeBuffer> {
    const file = new TextDecoder().decode(bytes);
    if (this.broken.has(file)) return Promise.reject(new Error('cannot decode'));
    const seconds = SOUND_FILES[file]?.seconds ?? 1;
    return Promise.resolve(new FakeBuffer(file, Math.round(seconds * this.sampleRate) + this.lead + 500, this.sampleRate, this.lead));
  }
  resume(): Promise<void> {
    return Promise.resolve();
  }
}

/** Bytes of a fake file: its name. */
const bytesOf = (file: string): ArrayBuffer => new TextEncoder().encode(file).buffer as ArrayBuffer;

function setup(options: { missing?: readonly string[]; throwing?: readonly string[]; broken?: readonly string[]; lead?: number } = {}) {
  const context = new FakeContext();
  for (const file of options.broken ?? []) context.broken.add(file);
  context.lead = options.lead ?? 0;
  const fetched: string[] = [];
  const backend = new WebAudioBackend(
    () => context as unknown as BaseAudioContext,
    (file) => {
      fetched.push(file);
      if (options.throwing?.includes(file) === true) return Promise.reject(new Error('network'));
      return Promise.resolve(options.missing?.includes(file) === true ? null : bytesOf(file));
    },
    new Set(SOUND_NAMES),
  );
  /** The bus a gain node feeds (the gain nodes of the buses are created right after the master's). */
  const busOf = (node: FakeNode): 'music' | 'effects' | 'other' => {
    const [master, music, effects] = context.gains;
    void master;
    if (node.outputs.includes(music as FakeNode)) return 'music';
    if (node.outputs.includes(effects as FakeNode)) return 'effects';
    return 'other';
  };
  /** What the last source started for a sound plays, through which bus, and when. */
  const lastPlayed = () => {
    const source = context.sources.at(-1);
    const gain = source?.outputs[0];
    return { label: source?.buffer?.label ?? null, bus: gain === undefined ? null : busOf(gain), at: source?.startedAt ?? null, source };
  };
  return { context, backend, fetched, lastPlayed };
}

const ONE_SHOTS = SOUND_NAMES.filter((name) => !SOUNDS[name].loop) as Exclude<SoundName, (typeof LOOP_NAMES)[number]>[];

describe('the files of the table', () => {
  it('each processed file is used by ONE sound only (a duplicate in the delivery plays once), and exists in public/sounds', () => {
    const files = SOUND_NAMES.map((name) => SOUNDS[name].file).filter((file): file is string => file !== null);
    expect(new Set(files).size).toBe(files.length);
    expect([...files].sort()).toEqual(Object.keys(SOUND_FILES).sort());
    for (const file of files) expect(existsSync(path.join(import.meta.dirname, '..', '..', 'public', 'sounds', file))).toBe(true);
  });

  it('a loop of the table is a loop file, a one-shot a one-shot file', () => {
    for (const name of SOUND_NAMES) {
      const file = SOUNDS[name].file;
      if (file !== null) expect(SOUND_FILES[file]?.loop).toBe(SOUNDS[name].loop);
    }
  });

  it('the music is on the music bus with the tension; everything else on the effects bus', () => {
    expect(SOUND_NAMES.filter((name) => SOUNDS[name].bus === 'music').sort()).toEqual(['music', 'tension']);
  });

  it('the sounds that follow another one are placed after it: the fall after the blow, « lost » after the fall has begun', () => {
    expect(SOUNDS.caught.after ?? 0).toBe(0);
    expect(SOUNDS.fall.after ?? 0).toBeGreaterThan(0.2);
    expect(SOUNDS.lost.after ?? 0).toBeGreaterThan(SOUNDS.fall.after ?? 0);
    expect(SOUNDS.breath.after ?? 0).toBeGreaterThan(0);
  });
});

describe('web audio backend', () => {
  it('fetches nothing before it is unlocked (the sound is on and a gesture was seen)', async () => {
    const { backend, fetched } = setup();
    backend.play('caught');
    backend.loop('music', { gain: 1, rate: 1, phase: 0 });
    await Promise.resolve();
    expect(fetched).toEqual([]);
    expect(await backend.unlock()).toBe(true);
    expect([...fetched].sort()).toEqual(Object.keys(SOUND_FILES).sort());
  });

  it('each one-shot plays its own file, through its bus, at its moment (`after`)', async () => {
    const { backend, context, lastPlayed } = setup();
    await backend.unlock();
    for (const name of ONE_SHOTS) {
      backend.play(name);
      const played = lastPlayed();
      expect(played.label, name).toBe(SOUNDS[name].file ?? 'synth');
      expect(played.bus, name).toBe(SOUNDS[name].bus);
      expect(played.at, name).toBeCloseTo(context.currentTime + (SOUNDS[name].after ?? 0), 9);
      expect(backend.source(name), name).toBe(SOUNDS[name].file !== null);
    }
  });

  it('each loop plays its own file, looping on the exact period of the file whatever the decoder put first', async () => {
    const { backend, context } = setup({ lead: 1_105 });
    await backend.unlock();
    for (const name of LOOP_NAMES) {
      backend.loop(name, { gain: 1, rate: 1, phase: 0 });
      const source = context.sources.at(-1);
      const file = SOUNDS[name].file ?? '';
      expect(source?.buffer?.label).toBe(file);
      expect(source?.loop).toBe(true);
      expect(source?.loopStart).toBeCloseTo(1_105 / context.sampleRate, 9);
      expect((source?.loopEnd ?? 0) - (source?.loopStart ?? 0)).toBeCloseTo(SOUND_FILES[file]?.seconds ?? -1, 9);
    }
  });

  it('the music comes in with a slow fade when it starts', async () => {
    const { backend, context } = setup();
    await backend.unlock();
    backend.loop('music', { gain: 1, rate: 1, phase: 0 });
    const gain = context.sources.at(-1)?.outputs[0] as FakeGain;
    expect(gain.gain.value).toBe(0);
    const target = gain.gain.targets.at(-1);
    expect(target?.tau ?? 0).toBeCloseTo((SOUNDS.music.fadeIn ?? 0) / 3, 9);
    expect(target?.value ?? 0).toBeCloseTo(SOUNDS.music.gain * loudnessTrim(SOUND_FILES['musique.mp3']?.lufs ?? -16), 9);
  });

  it('a file that is missing, unreachable or undecodable falls back on the synthesized sound (or stays silent with none)', async () => {
    const { backend, lastPlayed } = setup({ missing: ['impact.mp3', 'musique.mp3'], throwing: ['galop.mp3'], broken: ['gros-gain.mp3', 'clic.mp3'] });
    await backend.unlock();
    backend.play('caught');
    expect(lastPlayed().label).toBe('synth');
    expect(backend.source('caught')).toBe(false);
    backend.play('bigCashout');
    expect(lastPlayed().label).toBe('synth');
    expect(backend.source('gallop')).toBe(false);
    // No synthesized stand-in: nothing plays, nothing breaks.
    expect(backend.source('click')).toBeNull();
    expect(backend.source('music')).toBeNull();
    const before = lastPlayed().source;
    backend.play('click');
    expect(lastPlayed().source).toBe(before);
    expect(() => backend.loop('music', { gain: 1, rate: 1, phase: 0 })).not.toThrow();
    // The others still play their files.
    backend.play('cashout');
    expect(lastPlayed().label).toBe('encaisse.mp3');
  });

  it('a sound placed ahead that has not started when the sound goes off is dropped', async () => {
    const { backend, lastPlayed } = setup();
    await backend.unlock();
    backend.play('caught');
    const now = lastPlayed().source;
    backend.play('lost');
    const later = lastPlayed().source;
    backend.silence();
    expect(now?.stopped).toBe(false);
    expect(later?.stopped).toBe(true);
  });
});

describe('helpers of the backend', () => {
  it('finds the leading near-silence of a decoded loop, never more than an encoder delay', () => {
    const samples = new Float32Array(48_000).fill(0.2);
    expect(leadingSilence(samples, 48_000)).toBe(0);
    samples.fill(0, 0, 1_105);
    expect(leadingSilence(samples, 48_000)).toBeCloseTo(1_105 / 48_000, 9);
    expect(leadingSilence(new Float32Array(48_000), 48_000)).toBe(0);
  });

  it('raises a file quieter than the reference, never lowers one, at most 6 dB', () => {
    expect(loudnessTrim(-16)).toBe(1);
    expect(loudnessTrim(-12)).toBe(1);
    expect(loudnessTrim(-19.6)).toBeCloseTo(10 ** (3.6 / 20), 9);
    expect(loudnessTrim(-40)).toBeCloseTo(10 ** (6 / 20), 9);
  });
});
