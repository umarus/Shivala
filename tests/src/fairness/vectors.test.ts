import { describe, expect, it } from 'vitest';

import {
  KNOWN_FAIRNESS_VECTOR_FILES,
  listFairnessVectorFiles,
  loadFairnessChainVector,
  loadFairnessDrawVectors,
  loadFairnessSeedVectors,
  loadReferenceVectors,
  parseFairnessChainVector,
  parseFairnessDrawVectors,
  parseFairnessSeedVectors,
} from './vectors.js';

const SEED = 'ab'.repeat(32);

describe('frozen vector files', () => {
  it('loads the 62 reference vectors of the oracle', () => {
    const vectors = loadReferenceVectors();
    expect(vectors.seedVectors).toHaveLength(32);
    expect(vectors.drawVectors).toHaveLength(26);
    expect(vectors.chainVectors).toHaveLength(4);
  });

  it('knows every vector file frozen by @shivala/fairness: none is left unread', () => {
    expect(listFairnessVectorFiles()).toEqual([...KNOWN_FAIRNESS_VECTOR_FILES].sort());
  });

  it('loads the three files of @shivala/fairness with the documented number of cases', () => {
    expect(loadFairnessSeedVectors()).toHaveLength(42);
    expect(loadFairnessDrawVectors()).toHaveLength(34);
    const chain = loadFairnessChainVector();
    expect(chain.length).toBe(12);
    expect(chain.rounds).toHaveLength(12);
  });

  it('refuses a file it cannot interpret instead of skipping cases', () => {
    expect(() => parseFairnessSeedVectors({}, 'a.json')).toThrow(/cases/);
    expect(() => parseFairnessSeedVectors({ cases: [] }, 'a.json')).toThrow(/must not be empty/);
    expect(() => parseFairnessSeedVectors({ cases: [{ name: 'x', seed: SEED }] }, 'a.json')).toThrow(/publicSalt/);
    expect(() =>
      parseFairnessDrawVectors({ cases: [{ name: 'x', drawHex: '0'.repeat(13), draw: 0.5, houseEdgeBps: 300 }] }, 'b.json'),
    ).toThrow(/"draw" must be a safe integer/);
    expect(() => parseFairnessDrawVectors({ cases: 'x' }, 'b.json')).toThrow(TypeError);
    expect(() => parseFairnessChainVector({ originSeed: SEED, length: 1 }, 'c.json')).toThrow(/commitment/);
  });
});
