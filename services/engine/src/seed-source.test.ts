import { inspect } from 'node:util';

import { describe, expect, it } from 'vitest';

import { createChainSeedSource, EngineStartupError } from './seed-source.js';
import { sha256Hex, TEST_PUBLIC_SALT, testChain } from './testing/fixtures.js';

describe('chain seed source (SPEC §4, D-030, D-041)', () => {
  it('hands the seeds out in play order, each once, each with the fingerprint published for it', () => {
    const chain = testChain(50);
    const source = createChainSeedSource(chain, { publicSalt: TEST_PUBLIC_SALT, nextIndex: 0 });
    let previousSeed = chain.commitment;
    for (let index = 0; index < 50; index += 1) {
      const seed = source.next();
      expect(seed).toEqual({ chainIndex: index, seed: chain.seedAt(index), seedHash: chain.seedHashAt(index) });
      expect(sha256Hex(seed?.seed ?? '')).toBe(previousSeed);
      previousSeed = seed?.seed ?? '';
    }
    expect(source.next()).toBeNull();
    expect(source.next()).toBeNull();
  });

  it('resumes after the chain cursor without reusing or skipping a seed', () => {
    const chain = testChain(30);
    const source = createChainSeedSource(chain, { publicSalt: TEST_PUBLIC_SALT, nextIndex: 17 });
    expect(source.next()).toEqual({ chainIndex: 17, seed: chain.seedAt(17), seedHash: chain.seedAt(16) });
    expect(source.next()?.chainIndex).toBe(18);
    expect(createChainSeedSource(chain, { publicSalt: TEST_PUBLIC_SALT, nextIndex: 30 }).next()).toBeNull();
  });

  it('refuses at load a public salt that does not match publicSaltSchema (D-041)', () => {
    const chain = testChain(4);
    for (const publicSalt of ['', 'with space', 'tab\there', 'é-accent', ' leading', 'x'.repeat(257)]) {
      expect(() => createChainSeedSource(chain, { publicSalt, nextIndex: 0 })).toThrow(EngineStartupError);
    }
    expect(createChainSeedSource(chain, { publicSalt: 'x'.repeat(256), nextIndex: 0 }).publicSalt).toHaveLength(256);
  });

  it('refuses a start index outside the chain', () => {
    const chain = testChain(4);
    for (const nextIndex of [-1, 5, 1.5, Number.NaN]) {
      expect(() => createChainSeedSource(chain, { publicSalt: TEST_PUBLIC_SALT, nextIndex })).toThrow(/INVALID_CHAIN_INDEX/);
    }
  });

  it('never shows a seed when it is serialised or inspected', () => {
    const chain = testChain(20);
    const source = createChainSeedSource(chain, { publicSalt: TEST_PUBLIC_SALT, nextIndex: 0 });
    source.next();
    const text = `${JSON.stringify(source)}\n${inspect(source, { depth: null, showHidden: true })}`;
    for (let index = 0; index < 20; index += 1) {
      expect(text).not.toContain(chain.seedAt(index));
    }
    expect(JSON.parse(JSON.stringify(source))).toEqual({ publicSalt: TEST_PUBLIC_SALT, nextIndex: 1 });
  });
});
