import { GALLOP_REFERENCE_CADENCE, SOUNDS } from './catalogue.js';
import type { SynthName } from './catalogue.js';

/**
 * Stand-in sounds, synthesized in code (the first, provisional set; they still play where no
 * recording exists, and when a file fails): oscillators, filtered noise and envelopes, rendered
 * sample by sample into plain arrays. Pure and deterministic (a seeded generator): the same
 * sound comes out at every run, so the essays can check it and the WAV files of `docs/sons/`
 * are reproducible. Nothing here touches the Web Audio API: the backend wraps the samples in
 * an `AudioBuffer`, and a real recording from the owner replaces any of them (`catalogue.ts`).
 *
 * Hoof beats of the gallop fall where the pipeline saw the hooves land in the footage
 * (`landingsOf` in `art.ts`, copied here as shares of the stride), so the sound keeps the
 * rhythm of the picture: three close beats, a fourth, then the suspension.
 */

const TAU = Math.PI * 2;

/** Shares of the stride at which a hoof comes down in the gallop footage (hind, hind, front, front). */
export const GALLOP_BEATS: readonly number[] = [0.316, 0.474, 0.632, 0.895];

type Rng = () => number;

/** A small deterministic generator (mulberry32), uniform in [0, 1). */
function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** One-pole low-pass: `y += a (x - y)`, cut-off in Hz. */
class LowPass {
  #y = 0;
  #a: number;
  constructor(hz: number, rate: number) {
    this.#a = coefficient(hz, rate);
  }
  set(hz: number, rate: number): void {
    this.#a = coefficient(hz, rate);
  }
  next(x: number): number {
    this.#y += this.#a * (x - this.#y);
    return this.#y;
  }
}

function coefficient(hz: number, rate: number): number {
  return 1 - Math.exp((-TAU * hz) / rate);
}

/** A resonant band-pass (biquad, constant peak gain), centre in Hz and quality factor. */
class BandPass {
  #x1 = 0;
  #x2 = 0;
  #y1 = 0;
  #y2 = 0;
  #b0 = 0;
  #a1 = 0;
  #a2 = 0;
  constructor(hz: number, q: number, rate: number) {
    this.set(hz, q, rate);
  }
  set(hz: number, q: number, rate: number): void {
    const w = (TAU * hz) / rate;
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    this.#b0 = alpha / a0;
    this.#a1 = (-2 * Math.cos(w)) / a0;
    this.#a2 = (1 - alpha) / a0;
  }
  next(x: number): number {
    const y = this.#b0 * (x - this.#x2) - this.#a1 * this.#y1 - this.#a2 * this.#y2;
    this.#x2 = this.#x1;
    this.#x1 = x;
    this.#y2 = this.#y1;
    this.#y1 = y;
    return y;
  }
}

/** Attack then exponential decay: 1 at `attack`, `exp(-(t - attack) / tau)` after. */
function strike(t: number, attack: number, tau: number): number {
  if (t < 0) return 0;
  if (t < attack) return t / attack;
  return Math.exp(-(t - attack) / tau);
}

/** A tone with a few harmonics, pitch sliding from `from` to `to` Hz over `slide` seconds. */
function tone(out: Float32Array, rate: number, start: number, seconds: number, from: number, to: number, slide: number, harmonics: readonly number[], level: number, attack: number, tau: number): void {
  const first = Math.max(0, Math.floor(start * rate));
  const last = Math.min(out.length, Math.ceil((start + seconds) * rate));
  let phase = 0;
  for (let i = first; i < last; i += 1) {
    const t = (i - first) / rate;
    const hz = slide <= 0 ? to : from + (to - from) * Math.min(1, t / slide);
    phase += (TAU * hz) / rate;
    let sample = 0;
    harmonics.forEach((weight, k) => {
      sample += weight * Math.sin(phase * (k + 1));
    });
    // A short release where the tone is cut: no click when a note stops under the next one.
    const release = Math.min(1, (last - i) / (RELEASE_SECONDS * rate));
    out[i] = (out[i] ?? 0) + sample * level * strike(t, attack, tau) * (0.5 - 0.5 * Math.cos(Math.PI * release));
  }
}

/** Seconds over which a tone fades where it is cut. */
const RELEASE_SECONDS = 0.025;

/** Brings the loudest sample to `peak` (a silent buffer is left alone). */
function normalize(out: Float32Array, peak: number): Float32Array {
  let loudest = 0;
  for (const sample of out) loudest = Math.max(loudest, Math.abs(sample));
  if (loudest > 0) {
    const k = peak / loudest;
    for (let i = 0; i < out.length; i += 1) out[i] = (out[i] ?? 0) * k;
  }
  return out;
}

/** Folds a rendering of `length + overlap` samples into a loop of `length`: its end is cross-faded into its start. */
function fold(long: Float32Array, length: number): Float32Array {
  const out = new Float32Array(length);
  const overlap = long.length - length;
  for (let i = 0; i < length; i += 1) {
    const sample = long[i] ?? 0;
    if (i < overlap) {
      const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / overlap);
      out[i] = sample * w + (long[length + i] ?? 0) * (1 - w);
    } else {
      out[i] = sample;
    }
  }
  return out;
}

/** The wind of the night, with far crickets: a loop of `seconds`. */
function night(rate: number, seconds: number): Float32Array {
  const length = Math.round(seconds * rate);
  const overlap = Math.round(0.3 * rate);
  const long = new Float32Array(length + overlap);
  const rng = seeded(11);
  const body1 = new LowPass(280, rate);
  const body2 = new LowPass(420, rate);
  const whistle = new BandPass(900, 6, rate);
  const whistleSmooth = new LowPass(3, rate);
  for (let i = 0; i < long.length; i += 1) {
    const t = i / rate;
    const u = (TAU * t) / seconds;
    // Gusts: whole numbers of cycles over the loop, so the loop closes on itself.
    const gust = 0.55 + 0.25 * Math.sin(u + 0.4) + 0.14 * Math.sin(3 * u + 1.7) + 0.06 * Math.sin(7 * u + 0.9);
    const white = rng() * 2 - 1;
    const wind = body2.next(body1.next(white)) * 4.5;
    const thin = whistle.next(white) * 0.9 * whistleSmooth.next(Math.max(0, gust - 0.6) * 4);
    // Crickets, far away: a thin pulsed tone in short trains.
    const train = Math.sin(1.5 * u + 2.3) > 0.55 ? 1 : 0;
    const cricket = train * Math.max(0, Math.sin(TAU * 27 * t)) * (Math.sin(TAU * 4_300 * t) + 0.3 * Math.sin(TAU * 8_600 * t)) * 0.022;
    long[i] = wind * gust + thin + cricket;
  }
  return normalize(fold(long, length), 0.5);
}

/** One stride of the gallop at the reference cadence: four hoof beats where the footage lands them. */
function gallop(rate: number): Float32Array {
  const seconds = 1 / GALLOP_REFERENCE_CADENCE;
  const length = Math.round(seconds * rate);
  const out = new Float32Array(length);
  const rng = seeded(23);
  const click = new BandPass(1_100, 2, rate);
  GALLOP_BEATS.forEach((share, index) => {
    const hind = index < 2;
    const at = Math.round(share * length);
    const pitch = hind ? 92 : 108;
    // The thud: a low tone that drops as it decays, with a short gritty click on top.
    for (let k = 0; k < Math.round(0.16 * rate); k += 1) {
      const t = k / rate;
      const hz = pitch * (1 - 0.55 * Math.min(1, t / 0.07)) ;
      const thud = Math.sin(TAU * hz * t) * strike(t, 0.004, 0.045) * (hind ? 1 : 0.8);
      const noise = click.next(rng() * 2 - 1) * strike(t, 0.001, 0.009) * 0.5;
      out[(at + k) % length] = (out[(at + k) % length] ?? 0) + thud + noise;
    }
  });
  return normalize(out, 0.8);
}

/** The bison blows: two puffs of breathy noise, the second weaker. */
function breath(rate: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  const rng = seeded(37);
  const nose = new BandPass(650, 1.2, rate);
  const chest = new LowPass(220, rate);
  // Two gentle low-passes: a blow from a big chest, not a hiss.
  const soft = new LowPass(1_400, rate);
  const soft2 = new LowPass(1_800, rate);
  for (let i = 0; i < out.length; i += 1) {
    const t = i / rate;
    nose.set(650 - 270 * Math.min(1, t / 0.4), 1.2, rate);
    const white = rng() * 2 - 1;
    const puffs = strike(t, 0.02, 0.13) + 0.55 * strike(t - 0.24, 0.02, 0.12);
    out[i] = soft2.next(soft.next((nose.next(white) * 1.6 + chest.next(white) * 1.4) * puffs));
  }
  return normalize(out, 0.7);
}

/** A short wooden tick. */
function tick(rate: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  tone(out, rate, 0, seconds, 1_500, 1_500, 0, [1], 1, 0.001, 0.009);
  tone(out, rate, 0, seconds, 2_800, 2_800, 0, [1], 0.4, 0.001, 0.004);
  return normalize(out, 0.6);
}

/** The start: two clear notes going up. */
function start(rate: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  tone(out, rate, 0, 0.2, 587, 587, 0, [1, 0.3, 0.1], 1, 0.003, 0.07);
  tone(out, rate, 0.12, seconds - 0.12, 880, 880, 0, [1, 0.3, 0.1], 1, 0.003, 0.14);
  return normalize(out, 0.75);
}

/** A cashout: a bright major arpeggio that lands on its octave. */
function cashout(rate: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  const bell = [1, 0.35, 0.15, 0.05];
  tone(out, rate, 0, 0.5, 523.25, 523.25, 0, bell, 0.8, 0.003, 0.16);
  tone(out, rate, 0.07, 0.5, 659.25, 659.25, 0, bell, 0.85, 0.003, 0.16);
  tone(out, rate, 0.14, 0.5, 783.99, 783.99, 0, bell, 0.9, 0.003, 0.18);
  tone(out, rate, 0.21, seconds - 0.21, 1_046.5, 1_046.5, 0, bell, 1, 0.003, 0.3);
  tone(out, rate, 0.21, seconds - 0.21, 2_093, 2_093, 0, [1], 0.12, 0.003, 0.18);
  return normalize(out, 0.8);
}

/** A bet accepted: a small pop. */
function betAccepted(rate: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  tone(out, rate, 0, seconds, 520, 660, 0.05, [1, 0.2], 1, 0.002, 0.045);
  return normalize(out, 0.55);
}

/** A bet refused: two low notes going down, rounded. */
function betRefused(rate: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  tone(out, rate, 0, 0.16, 240, 240, 0, [1, 0, 0.2], 1, 0.004, 0.06);
  tone(out, rate, 0.15, seconds - 0.15, 190, 190, 0, [1, 0, 0.2], 1, 0.004, 0.08);
  return normalize(out, 0.6);
}

/** Caught: a dull impact, a crack, and the dust that settles. */
function caught(rate: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  const rng = seeded(53);
  tone(out, rate, 0, 0.5, 110, 38, 0.12, [1, 0.25], 1.1, 0.004, 0.14);
  const crack = new BandPass(2_000, 1.5, rate);
  const dust = new LowPass(800, rate);
  const muffle = new LowPass(2_400, rate);
  for (let i = 0; i < out.length; i += 1) {
    const t = i / rate;
    const white = rng() * 2 - 1;
    dust.set(800 - 550 * Math.min(1, t / 0.6), rate);
    const grit = crack.next(white) * strike(t, 0.002, 0.012) * 0.6;
    const settle = dust.next(white) * strike(t - 0.02, 0.03, 0.28) * 0.5;
    out[i] = (out[i] ?? 0) + muffle.next(grit + settle);
  }
  return normalize(out, 0.9);
}

/** A voided round: two equal notes, neutral. */
function voided(rate: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  tone(out, rate, 0, 0.3, 392, 392, 0, [1, 0.15], 1, 0.004, 0.11);
  tone(out, rate, 0.22, seconds - 0.22, 392, 392, 0, [1, 0.15], 1, 0.004, 0.11);
  return normalize(out, 0.5);
}

/** Brings the last `seconds` of a one-shot down to silence (half a cosine): no click where it is cut. */
function fadeTail(out: Float32Array, rate: number, seconds: number): Float32Array {
  const length = Math.min(out.length, Math.round(seconds * rate));
  for (let k = 0; k < length; k += 1) {
    const i = out.length - length + k;
    out[i] = (out[i] ?? 0) * (0.5 + 0.5 * Math.cos((Math.PI * (k + 1)) / length));
  }
  return out;
}

/** Renders one sound at `rate` samples per second: mono samples in [-1, 1]. */
export function renderSound(name: SynthName, rate: number): Float32Array {
  const samples = render(name, rate);
  return SOUNDS[name].loop ? samples : fadeTail(samples, rate, 0.03);
}

function render(name: SynthName, rate: number): Float32Array {
  const seconds = SOUNDS[name].seconds;
  switch (name) {
    case 'night':
      return night(rate, seconds);
    case 'gallop':
      return gallop(rate);
    case 'breath':
      return breath(rate, seconds);
    case 'tick':
      return tick(rate, seconds);
    case 'start':
      return start(rate, seconds);
    case 'cashout':
      return cashout(rate, seconds);
    case 'betAccepted':
      return betAccepted(rate, seconds);
    case 'betRefused':
      return betRefused(rate, seconds);
    case 'caught':
      return caught(rate, seconds);
    case 'voided':
      return voided(rate, seconds);
  }
}
