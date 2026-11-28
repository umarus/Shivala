import { bytesToHex, SEED_BYTES } from '../hash.js';

/**
 * Test helper only (excluded from the build): deterministic pseudo-random generator
 * (mulberry32) with a fixed seed, so that property tests replay identically (CONVENTIONS §8).
 * Not cryptographic; never use it to produce a real seed.
 */
export class SeededPrng {
  #state: number;

  constructor(seed: number) {
    this.#state = seed >>> 0;
  }

  /** Next unsigned 32-bit integer. */
  nextUint32(): number {
    this.#state = (this.#state + 0x6d2b79f5) >>> 0;
    let t = this.#state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  /** Uniform integer in [0, bound). `bound` <= 2^32. */
  nextInt(bound: number): number {
    return Math.floor((this.nextUint32() / 0x100000000) * bound);
  }

  nextBytes(length: number): Uint8Array {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i += 1) {
      out[i] = this.nextUint32() & 0xff;
    }
    return out;
  }

  /** A pseudo-random TEST seed, 64 hexadecimal characters. */
  nextSeed(): string {
    const out = new Uint8Array(SEED_BYTES);
    const view = new DataView(out.buffer);
    for (let i = 0; i < SEED_BYTES; i += 4) {
      view.setUint32(i, this.nextUint32(), false);
    }
    return bytesToHex(out);
  }
}
