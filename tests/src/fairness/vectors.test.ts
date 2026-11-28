import { describe, expect, it } from 'vitest';

import { loadFairnessVectors, parseForeignVectorFile } from './vectors.js';

const SEED = 'ab'.repeat(32);

describe('frozen vector files of another implementation', () => {
  it('accepts an array of vectors in integer cents', () => {
    expect(
      parseForeignVectorFile(
        [{ seed: SEED, publicSalt: 's', houseEdge: 0.03, maxMultiplierCents: 100_000, crashPointCents: 237 }],
        'a.json',
      ),
    ).toEqual([
      { origin: 'a.json#0', seed: SEED, publicSalt: 's', houseEdge: 0.03, maxMultiplierCents: 100_000, crashPointCents: 237 },
    ]);
  });

  it('accepts { defaults, vectors } and multipliers written as decimals', () => {
    const [vector] = parseForeignVectorFile(
      { defaults: { salt: 's', houseEdge: '0.03', maxMultiplier: 1000 }, vectors: [{ seedHex: SEED.toUpperCase(), crashPoint: 2.37 }] },
      'b.json',
    );
    expect(vector).toMatchObject({ seed: SEED, publicSalt: 's', houseEdge: '0.03', maxMultiplierCents: 100_000, crashPointCents: 237 });
  });

  it('refuses a vector it cannot interpret instead of skipping it', () => {
    expect(() => parseForeignVectorFile([], 'c.json')).toThrow(TypeError);
    expect(() => parseForeignVectorFile({ vectors: 'x' }, 'c.json')).toThrow(TypeError);
    expect(() => parseForeignVectorFile([{ seed: SEED }], 'c.json')).toThrow(/publicSalt/);
    expect(() => parseForeignVectorFile([{ seed: SEED, publicSalt: 's', houseEdge: 0.03, maxMultiplierCents: 1 }], 'c.json')).toThrow(
      /crashPointCents/,
    );
  });

  it('returns undefined when the vector directory does not exist', () => {
    expect(loadFairnessVectors('/nonexistent-shivala-vectors-directory')).toBeUndefined();
  });
});
