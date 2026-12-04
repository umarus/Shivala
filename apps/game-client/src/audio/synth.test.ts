import { describe, expect, it } from 'vitest';

import { ART_SPEC, landingsOf } from '../scene/art.js';
import { GALLOP_REFERENCE_CADENCE, LOOP_NAMES, SOUND_NAMES, SOUNDS } from './catalogue.js';
import type { SynthName } from './catalogue.js';
import { GALLOP_BEATS, renderSound } from './synth.js';
import { encodeWav } from './wav.js';

const RATE = 22_050;

const SYNTH_NAMES = ['night', 'gallop', 'breath', 'tick', 'start', 'cashout', 'betAccepted', 'betRefused', 'caught', 'voided'] as const satisfies readonly SynthName[];

describe('the table of sounds', () => {
  it('names every sound once, each with a French description for whoever records or replaces it', () => {
    expect([...SOUND_NAMES].sort()).toEqual(Object.keys(SOUNDS).sort());
    expect(SOUND_NAMES).toHaveLength(20);
    for (const name of SOUND_NAMES) {
      const entry = SOUNDS[name];
      expect(entry.description.length).toBeGreaterThan(20);
      expect(entry.gain).toBeGreaterThan(0);
      expect(entry.gain).toBeLessThanOrEqual(1);
      expect(entry.seconds).toBeGreaterThan(0);
      // Every sound can be heard: a file, or a synthesized stand-in.
      expect(entry.file !== null || entry.synth !== null).toBe(true);
    }
    expect(SOUND_NAMES.filter((name) => SOUNDS[name].loop).sort()).toEqual([...LOOP_NAMES].sort());
  });

  it('every synthesized sound stands in for itself, as before the recordings', () => {
    for (const name of SYNTH_NAMES) expect(SOUNDS[name].synth).toBe(name);
  });
});

describe('stand-in sounds, synthesized in code', () => {
  for (const name of SYNTH_NAMES) {
    it(`${name}: as long as the table says, finite, never clipping, not silent`, () => {
      const samples = renderSound(name, RATE);
      expect(samples.length).toBe(Math.round(SOUNDS[name].seconds * RATE));
      let peak = 0;
      for (const sample of samples) {
        expect(Number.isFinite(sample)).toBe(true);
        peak = Math.max(peak, Math.abs(sample));
      }
      expect(peak).toBeGreaterThan(0.4);
      expect(peak).toBeLessThanOrEqual(0.95);
      // Deterministic: the same samples at every run.
      expect(renderSound(name, RATE)).toEqual(samples);
    });
  }

  it('the one-shots fade out to silence (no click at their end)', () => {
    for (const name of SYNTH_NAMES.filter((sound) => !SOUNDS[sound].loop)) {
      const samples = renderSound(name, RATE);
      const tail = samples.subarray(samples.length - 32);
      for (const sample of tail) expect(Math.abs(sample)).toBeLessThan(0.01);
      expect(Math.abs(samples[samples.length - 1] ?? 1)).toBe(0);
    }
  });

  it('the loops close on themselves (no click where they wrap)', () => {
    for (const name of ['night', 'gallop'] as const) {
      const samples = renderSound(name, RATE);
      const step = Math.abs((samples[0] ?? 0) - (samples[samples.length - 1] ?? 0));
      let typical = 0;
      for (let i = 1; i < samples.length; i += 1) typical += Math.abs((samples[i] ?? 0) - (samples[i - 1] ?? 0));
      typical /= samples.length - 1;
      expect(step).toBeLessThan(Math.max(0.02, typical * 4));
    }
  });

  it('the gallop: four hoof beats where the hooves land in the footage, then the suspension', () => {
    const phases = landingsOf(ART_SPEC.full.bison.run).map((landing) => landing.phase).sort((a, b) => a - b);
    expect(phases).toHaveLength(GALLOP_BEATS.length);
    phases.forEach((phase, index) => expect(Math.abs(phase - (GALLOP_BEATS[index] ?? 0))).toBeLessThan(0.03));
    const samples = renderSound('gallop', RATE);
    expect(samples.length / RATE).toBeCloseTo(1 / GALLOP_REFERENCE_CADENCE, 3);
    const energy = (from: number, to: number): number => {
      let sum = 0;
      for (let i = Math.floor(from * samples.length); i < Math.floor(to * samples.length); i += 1) sum += (samples[i] ?? 0) ** 2;
      return sum / Math.max(1, Math.floor(to * samples.length) - Math.floor(from * samples.length));
    };
    // Loud just after each beat, quiet in the suspension before the first one.
    for (const beat of GALLOP_BEATS) expect(energy(beat, beat + 0.05)).toBeGreaterThan(energy(0.05, 0.25) * 20);
  });
});

describe('WAV files', () => {
  it('writes a 16-bit mono PCM RIFF file', () => {
    const bytes = encodeWav(new Float32Array([0, 1, -1, 0.5]), 8_000);
    const view = new DataView(bytes);
    const text = (at: number, length: number): string => String.fromCharCode(...new Uint8Array(bytes, at, length));
    expect(text(0, 4)).toBe('RIFF');
    expect(text(8, 4)).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(8_000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(8);
    expect([view.getInt16(44, true), view.getInt16(46, true), view.getInt16(48, true), view.getInt16(50, true)]).toEqual([0, 32_767, -32_768, 16_384]);
  });
});
