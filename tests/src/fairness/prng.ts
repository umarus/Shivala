/**
 * Small deterministic pseudo-random generator (mulberry32) for reproducible tests.
 * NOT cryptographic: it only produces throwaway test seeds from a fixed integer seed.
 */
export interface TestPrng {
  /** Next unsigned 32-bit integer. */
  nextUint32(): number;
  /** Next 256-bit value as 64 lowercase hex characters. */
  nextSeedHex(): string;
  /** Next integer in [0, 2^52). */
  nextDraw(): bigint;
}

export function createTestPrng(seed: number): TestPrng {
  let state = seed >>> 0;
  const nextUint32 = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  return {
    nextUint32,
    nextSeedHex: () => {
      let hex = '';
      for (let word = 0; word < 8; word += 1) {
        hex += nextUint32().toString(16).padStart(8, '0');
      }
      return hex;
    },
    nextDraw: () => (BigInt(nextUint32() >>> 12) << 32n) | BigInt(nextUint32()),
  };
}
