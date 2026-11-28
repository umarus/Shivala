import { describe, expect, it } from 'vitest';

import { FairnessInputError } from './errors.js';
import { loadVectorJson } from './test-support/load-vectors.js';
import { parseChainVector } from './vectors.js';
import { verifyChainLink, verifyRound } from './verify-round.js';

const chain = parseChainVector(loadVectorJson('chain.json'));
const params = {
  publicSalt: chain.publicSalt,
  houseEdgeBps: chain.houseEdgeBps,
  maxMultiplierCents: chain.maxMultiplierCents,
};

function round(index: number): (typeof chain.rounds)[number] {
  const value = chain.rounds[index];
  if (value === undefined) {
    throw new Error(`missing round ${index} in chain vector`);
  }
  return value;
}

/** Flips the last hexadecimal character: a minimal alteration. */
function alter(hex: string): string {
  return hex.slice(0, -1) + (hex.endsWith('0') ? '1' : '0');
}

describe('verifyRound (SPEC §4, player verification)', () => {
  it.each(chain.rounds)('verifies round $index of the frozen chain', (r) => {
    const previousSeed = r.index === 0 ? chain.commitment : round(r.index - 1).seed;
    expect(
      verifyRound({ seed: r.seed, previousSeed, ...params, claimedCrashPointCents: r.crashPointCents }),
    ).toEqual({
      valid: true,
      chainValid: true,
      seedHash: r.seedHash,
      crashPointCents: r.crashPointCents,
      crashPointMatches: true,
    });
  });

  it('recomputes the crash point when none is claimed', () => {
    const r = round(3);
    const result = verifyRound({ seed: r.seed, previousSeed: round(2).seed, ...params });
    expect(result.valid).toBe(true);
    expect(result.crashPointMatches).toBeNull();
    expect(result.crashPointCents).toBe(r.crashPointCents);
  });

  it('fails when the revealed seed is altered: the chain link breaks', () => {
    const r = round(3);
    const result = verifyRound({
      seed: alter(r.seed),
      previousSeed: round(2).seed,
      ...params,
      claimedCrashPointCents: r.crashPointCents,
    });
    expect(result.valid).toBe(false);
    expect(result.chainValid).toBe(false);
  });

  it('fails when the seed does not follow the previous one, even if it is a genuine seed of the chain', () => {
    const r = round(5);
    const result = verifyRound({ seed: r.seed, previousSeed: round(3).seed, ...params });
    expect(result.valid).toBe(false);
    expect(result.chainValid).toBe(false);
    expect(result.crashPointCents).toBe(r.crashPointCents);
  });

  it('fails when the announced crash point is not the recomputed one, even by one hundredth', () => {
    const r = round(3);
    const result = verifyRound({
      seed: r.seed,
      previousSeed: round(2).seed,
      ...params,
      claimedCrashPointCents: r.crashPointCents + 1,
    });
    expect(result).toMatchObject({ valid: false, chainValid: true, crashPointMatches: false });
  });

  it('fails when the salt or the parameters differ from the published ones', () => {
    const r = round(8);
    const base = { seed: r.seed, previousSeed: round(7).seed, claimedCrashPointCents: r.crashPointCents };
    expect(verifyRound({ ...base, ...params, publicSalt: `${chain.publicSalt} ` }).valid).toBe(false);
    expect(verifyRound({ ...base, ...params, houseEdgeBps: chain.houseEdgeBps + 100 }).valid).toBe(false);
    expect(verifyRound({ ...base, ...params, maxMultiplierCents: 200 }).valid).toBe(false);
  });

  it('accepts hexadecimal input in either case', () => {
    const r = round(1);
    expect(
      verifyRound({ seed: r.seed.toUpperCase(), previousSeed: round(0).seed.toUpperCase(), ...params }).valid,
    ).toBe(true);
  });

  it('throws on malformed arguments instead of reporting a failed verification', () => {
    const r = round(1);
    expect(() => verifyRound({ seed: 'not-hex', previousSeed: round(0).seed, ...params })).toThrow(FairnessInputError);
    expect(() => verifyRound({ seed: r.seed, previousSeed: 'abcd', ...params })).toThrow(FairnessInputError);
    expect(() =>
      verifyRound({ seed: r.seed, previousSeed: round(0).seed, ...params, claimedCrashPointCents: 1.5 }),
    ).toThrow(FairnessInputError);
  });
});

describe('verifyChainLink', () => {
  it('holds between consecutive seeds only', () => {
    expect(verifyChainLink(round(0).seed, chain.commitment)).toBe(true);
    expect(verifyChainLink(round(4).seed, round(3).seed)).toBe(true);
    expect(verifyChainLink(round(3).seed, round(4).seed)).toBe(false);
    expect(verifyChainLink(alter(round(4).seed), round(3).seed)).toBe(false);
  });
});
