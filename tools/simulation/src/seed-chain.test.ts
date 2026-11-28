import { describe, expect, it } from 'vitest';

import { isChainLinkValid } from '@shivala/tests';

import { createTerminalSeed, ephemeralSeedChain } from './seed-chain.js';

describe('throwaway seed chain (SPEC §4)', () => {
  it('chains every seed to the next one by SHA-256', () => {
    const seeds = [...ephemeralSeedChain(500, createTerminalSeed('unit-test'))];
    expect(seeds).toHaveLength(500);
    expect(new Set(seeds).size).toBe(500);
    for (let index = 0; index + 1 < seeds.length; index += 1) {
      // The seed generated later is the one revealed earlier: it is the hash of the one before it.
      expect(isChainLinkValid(seeds[index] ?? '', seeds[index + 1] ?? '')).toBe(true);
    }
  });

  it('is reproducible from a public label and random otherwise', () => {
    expect(createTerminalSeed('a').equals(createTerminalSeed('a'))).toBe(true);
    expect(createTerminalSeed('a').equals(createTerminalSeed('b'))).toBe(false);
    expect(createTerminalSeed().equals(createTerminalSeed())).toBe(false);
    expect(createTerminalSeed()).toHaveLength(32);
  });

  it('rejects an invalid length or terminal seed', () => {
    expect(() => [...ephemeralSeedChain(-1, createTerminalSeed('a'))]).toThrow(RangeError);
    expect(() => [...ephemeralSeedChain(1, Buffer.alloc(16))]).toThrow(RangeError);
    expect([...ephemeralSeedChain(0, createTerminalSeed('a'))]).toEqual([]);
  });
});
