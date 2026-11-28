import { describe, expect, it } from 'vitest';

import { FairnessInputError } from './errors.js';
import { loadVectorJson } from './test-support/load-vectors.js';
import { parseChainVector } from './vectors.js';
import { ROUND_VERDICTS, verifyChainLink, verifyRound } from './verify-round.js';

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
      verdict: 'VERIFIED',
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

describe('verifyRound verdict (D-052, J2-K4)', () => {
  const r = round(8);
  const link = { seed: r.seed, previousSeed: round(7).seed };

  it('is VERIFIED only when the chain link holds AND a claimed crash point was compared and matches', () => {
    const result = verifyRound({ ...link, ...params, claimedCrashPointCents: r.crashPointCents });
    expect(result).toMatchObject({ verdict: 'VERIFIED', valid: true, chainValid: true, crashPointMatches: true });
  });

  it('is CHAIN_ONLY, never VERIFIED, when no crash point is claimed; `valid` keeps its earlier meaning', () => {
    const result = verifyRound({ ...link, ...params });
    expect(result).toMatchObject({ verdict: 'CHAIN_ONLY', valid: true, chainValid: true, crashPointMatches: null });
  });

  it('EC-20: wrong parameters without a claimed crash point are not reported as verified', () => {
    const result = verifyRound({ ...link, ...params, houseEdgeBps: 500 });
    expect(result.crashPointCents).toBe(2401);
    expect(result.crashPointCents).not.toBe(r.crashPointCents);
    expect(result.verdict).toBe('CHAIN_ONLY');
    // The same wrong edge is caught as soon as the published crash point is compared.
    const compared = verifyRound({ ...link, ...params, houseEdgeBps: 500, claimedCrashPointCents: r.crashPointCents });
    expect(compared).toMatchObject({ verdict: 'FAILED', valid: false, chainValid: true, crashPointMatches: false });
  });

  it('is FAILED when the chain link breaks, with or without a claimed crash point', () => {
    const broken = { seed: r.seed, previousSeed: round(5).seed };
    expect(verifyRound({ ...broken, ...params })).toMatchObject({ verdict: 'FAILED', valid: false });
    expect(verifyRound({ ...broken, ...params, claimedCrashPointCents: r.crashPointCents })).toMatchObject({
      verdict: 'FAILED',
      valid: false,
      crashPointMatches: true,
    });
  });

  it('is FAILED when the claimed crash point differs, even with a valid chain link', () => {
    const result = verifyRound({ ...link, ...params, claimedCrashPointCents: r.crashPointCents - 1 });
    expect(result).toMatchObject({ verdict: 'FAILED', valid: false, chainValid: true });
  });

  it('stays consistent with the earlier fields on every round and every case', () => {
    const seen = new Set<string>();
    for (const current of chain.rounds) {
      const previous = current.index === 0 ? chain.commitment : round(current.index - 1).seed;
      for (const previousSeed of [previous, alter(previous)]) {
        for (const claimedCrashPointCents of [undefined, current.crashPointCents, current.crashPointCents + 1]) {
          const base = { seed: current.seed, previousSeed, ...params };
          const result = verifyRound(claimedCrashPointCents === undefined ? base : { ...base, claimedCrashPointCents });
          expect(result.valid).toBe(result.chainValid && result.crashPointMatches !== false);
          expect(result.verdict === 'VERIFIED').toBe(result.chainValid && result.crashPointMatches === true);
          expect(result.verdict === 'FAILED').toBe(!result.valid);
          seen.add(result.verdict);
        }
      }
    }
    expect([...seen].sort()).toEqual([...ROUND_VERDICTS].sort());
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
