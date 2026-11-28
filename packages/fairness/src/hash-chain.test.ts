import { inspect } from 'node:util';

import { describe, expect, it } from 'vitest';

import { computeCrashPoint, seedHash } from './crash-point.js';
import { FairnessInputError } from './errors.js';
import { buildSeedChain, generateOriginSeed, SeedChain } from './hash-chain.js';
import { nodeHashProvider } from './node.js';
import { loadVectorJson } from './test-support/load-vectors.js';
import { SeededPrng } from './test-support/seeded-prng.js';
import { parseChainVector } from './vectors.js';

const vector = parseChainVector(loadVectorJson('chain.json'));

/** A throwaway TEST origin seed from the fixed-seed PRNG: never written to disk. */
function testOriginSeed(prngSeed: number): string {
  return new SeededPrng(prngSeed).nextSeed();
}

describe('seed chain (SPEC §4)', () => {
  it('reproduces the frozen chain vector', () => {
    const chain = buildSeedChain(vector.originSeed, vector.length);
    expect(chain.commitment).toBe(vector.commitment);
    expect(chain.seedAt(vector.length - 1)).toBe(vector.originSeed);
    for (const round of vector.rounds) {
      expect(chain.seedAt(round.index)).toBe(round.seed);
      expect(chain.seedHashAt(round.index)).toBe(round.seedHash);
      expect(
        computeCrashPoint(round.seed, vector.publicSalt, vector.houseEdgeBps, vector.maxMultiplierCents),
      ).toBe(round.crashPointCents);
    }
  });

  it('links 10 000 seeds: sha256(seed[i]) = seed[i-1] for every i, and index access equals the walk', () => {
    const length = 10_000;
    const origin = testOriginSeed(1);
    const chain = buildSeedChain(origin, length);
    const walked: string[] = [];
    for (const { index, seed } of chain.seeds()) {
      expect(index).toBe(walked.length);
      walked.push(seed);
    }
    expect(walked).toHaveLength(length);
    expect(walked[length - 1]).toBe(origin);
    expect(seedHash(walked[0] ?? '')).toBe(chain.commitment);
    for (let i = 1; i < length; i += 1) {
      if (seedHash(walked[i] ?? '', nodeHashProvider) !== walked[i - 1]) {
        throw new Error(`broken link at index ${i}`);
      }
    }
    for (let i = 0; i < length; i += 1) {
      if (chain.seedAt(i) !== walked[i]) {
        throw new Error(`seedAt(${i}) differs from the walk`);
      }
    }
    expect(chain.seedHashAt(0)).toBe(chain.commitment);
    expect(chain.seedHashAt(4321)).toBe(walked[4320]);
  }, 60_000);

  it('gives the same chain whatever the checkpoint interval and the hash provider', () => {
    const length = 1_000;
    const origin = testOriginSeed(2);
    const reference = [...buildSeedChain(origin, length, { checkpointInterval: length }).seeds()];
    for (const checkpointInterval of [1, 2, 7, 33, 999, 1_000, 5_000]) {
      const chain = buildSeedChain(origin, length, { checkpointInterval, hash: nodeHashProvider });
      expect(chain.checkpointInterval).toBe(checkpointInterval);
      expect([...chain.seeds()]).toEqual(reference);
      for (const index of [0, 1, 6, 7, 32, 33, 500, 998, 999]) {
        expect(chain.seedAt(index)).toBe(reference[index]?.seed);
      }
    }
  });

  it('keeps ceil(sqrt(length)) as the default checkpoint interval', () => {
    expect(buildSeedChain(testOriginSeed(3), 10_000).checkpointInterval).toBe(100);
    expect(buildSeedChain(testOriginSeed(3), 10).checkpointInterval).toBe(4);
    expect(buildSeedChain(testOriginSeed(3), 1).checkpointInterval).toBe(1);
  });

  it('walks any sub-range in play order', () => {
    const chain = buildSeedChain(testOriginSeed(4), 250, { checkpointInterval: 16 });
    const all = [...chain.seeds()];
    expect([...chain.seeds(37, 101)]).toEqual(all.slice(37, 101));
    expect([...chain.seeds(249)]).toEqual(all.slice(249));
    expect([...chain.seeds(16, 32)]).toEqual(all.slice(16, 32));
    expect([...chain.seeds(40, 40)]).toEqual([]);
    expect(() => [...chain.seeds(0, 251)]).toThrow(FairnessInputError);
    expect(() => [...chain.seeds(-1)]).toThrow(FairnessInputError);
  });

  it('handles a chain of a single seed', () => {
    const origin = testOriginSeed(5);
    const chain = buildSeedChain(origin, 1);
    expect(chain.seedAt(0)).toBe(origin);
    expect(chain.commitment).toBe(seedHash(origin));
    expect([...chain.seeds()]).toEqual([{ index: 0, seed: origin }]);
  });

  it('rejects malformed arguments', () => {
    const origin = testOriginSeed(6);
    expect(() => buildSeedChain('abcd', 10)).toThrow(FairnessInputError);
    expect(() => buildSeedChain(origin, 0)).toThrow(FairnessInputError);
    expect(() => buildSeedChain(origin, 2.5)).toThrow(FairnessInputError);
    expect(() => buildSeedChain(origin, 10, { checkpointInterval: 0 })).toThrow(FairnessInputError);
    const chain = buildSeedChain(origin, 10);
    expect(() => chain.seedAt(10)).toThrow(FairnessInputError);
    expect(() => chain.seedAt(-1)).toThrow(FairnessInputError);
    expect(() => chain.seedHashAt(10)).toThrow(FairnessInputError);
  });

  it('never leaks a seed through JSON or inspection (CONVENTIONS §6, §7)', () => {
    const origin = testOriginSeed(7);
    const chain = new SeedChain(origin, 50, { checkpointInterval: 50 });
    const json = JSON.stringify({ chain });
    expect(JSON.parse(json)).toEqual({
      chain: { length: 50, checkpointInterval: 50, commitment: chain.commitment },
    });
    const dumps = [json, inspect(chain, { depth: 5, showHidden: true }), String(chain), Object.keys(chain).join()];
    for (const dump of dumps) {
      expect(dump).not.toContain(origin);
      expect(dump).not.toContain(chain.seedAt(0));
    }
  });
});

describe('generateOriginSeed', () => {
  it('returns 256 fresh bits as 64 lowercase hexadecimal characters', () => {
    const first = generateOriginSeed();
    const second = generateOriginSeed();
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(second);
  });
});
