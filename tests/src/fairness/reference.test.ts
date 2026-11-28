import { describe, expect, it } from 'vitest';

import { createTestPrng } from './prng.js';
import {
  DRAW_SPACE,
  countDrawsReaching,
  crashPointCentsFromDraw,
  drawFromDigest,
  hmacSha256Hex,
  isChainLinkValid,
  parseDecimal,
  parseMultiplierToCents,
  rawCentsFromDraw,
  reachProbability,
  referenceCrashPointCents,
  referenceVerifyRound,
  roundDigest,
  seedHash,
  toHouseEdge,
} from './reference.js';
import { loadReferenceVectors } from './vectors.js';

const EDGE = '0.03';
const CAP = 100_000;
const TEST_SALT = 'shivala-test-salt-not-a-real-block-hash';
const vectors = loadReferenceVectors();

describe('reference oracle: hashing primitives (SPEC §4)', () => {
  it('computes HMAC-SHA256 with the key and the message in the right roles (RFC 4231 cases 1 and 2)', () => {
    expect(hmacSha256Hex(Buffer.alloc(20, 0x0b), Buffer.from('Hi There', 'utf8'))).toBe(
      'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7',
    );
    expect(hmacSha256Hex(Buffer.from('Jefe', 'utf8'), Buffer.from('what do ya want for nothing?', 'utf8'))).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
  });

  it('hashes the 32 raw bytes of a seed with SHA-256 (known digest of 32 zero bytes)', () => {
    expect(seedHash('0'.repeat(64))).toBe('66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925');
  });

  it('uses the seed bytes as HMAC key and the UTF-8 salt as message', () => {
    const seed = '0b'.repeat(32);
    expect(roundDigest(seed, 'Hi There')).toBe(hmacSha256Hex(Buffer.alloc(32, 0x0b), Buffer.from('Hi There')));
    expect(roundDigest(seed, 'é')).toBe(hmacSha256Hex(Buffer.alloc(32, 0x0b), Uint8Array.from([0xc3, 0xa9])));
  });

  it('reads the draw from the first 13 hex characters only, big-endian (52 bits)', () => {
    expect(drawFromDigest('0'.repeat(64))).toBe(0n);
    expect(drawFromDigest(`${'f'.repeat(13)}${'0'.repeat(51)}`)).toBe(DRAW_SPACE - 1n);
    expect(drawFromDigest(`${'0'.repeat(12)}1${'f'.repeat(51)}`)).toBe(1n);
    expect(drawFromDigest(`8${'0'.repeat(63)}`)).toBe(2n ** 51n);
    expect(drawFromDigest(`${'0'.repeat(13)}${'f'.repeat(51)}`)).toBe(0n);
  });

  it('rejects malformed seeds and digests instead of guessing', () => {
    expect(() => seedHash('abc')).toThrow(RangeError);
    expect(() => seedHash('A'.repeat(64))).toThrow(RangeError);
    expect(() => roundDigest('g'.repeat(64), TEST_SALT)).toThrow(RangeError);
    expect(() => drawFromDigest('0'.repeat(63))).toThrow(RangeError);
  });
});

describe('reference oracle: exact arithmetic (SPEC §4)', () => {
  it('floors a raw draw below 1.00 up to 1.00x (U = 0 gives raw 0.97)', () => {
    expect(rawCentsFromDraw(0n, EDGE)).toBe(97n);
    expect(crashPointCentsFromDraw(0n, EDGE, CAP)).toBe(100);
  });

  it('caps the largest draw at the maximum multiplier (U maximal gives raw 0.97 × 2^52)', () => {
    expect(rawCentsFromDraw(DRAW_SPACE - 1n, EDGE)).toBe(97n * 2n ** 52n);
    expect(crashPointCentsFromDraw(DRAW_SPACE - 1n, EDGE, CAP)).toBe(CAP);
  });

  it('rounds down to two decimals, never to nearest', () => {
    // U = 1/2 - 2^-52: raw = 1.9399999999999995..., floor gives 1.93.
    expect(crashPointCentsFromDraw(2n ** 51n - 1n, EDGE, CAP)).toBe(193);
    // U = 1/2: raw = 1.94 exactly, the boundary value itself is kept.
    expect(crashPointCentsFromDraw(2n ** 51n, EDGE, CAP)).toBe(194);
  });

  it('applies the 1.00 floor before the cap, and the cap last', () => {
    expect(crashPointCentsFromDraw(0n, EDGE, 100)).toBe(100);
    expect(crashPointCentsFromDraw(DRAW_SPACE - 1n, EDGE, 100)).toBe(100);
    expect(crashPointCentsFromDraw(2n ** 51n, EDGE, 150)).toBe(150);
  });

  it('accepts the house edge as decimal string, number or rational with identical results', () => {
    const prng = createTestPrng(11);
    for (let i = 0; i < 2_000; i += 1) {
      const draw = prng.nextDraw();
      const expected = crashPointCentsFromDraw(draw, '0.03', CAP);
      expect(crashPointCentsFromDraw(draw, 0.03, CAP)).toBe(expected);
      expect(crashPointCentsFromDraw(draw, { numerator: 3n, denominator: 100n }, CAP)).toBe(expected);
      expect(crashPointCentsFromDraw(draw, { numerator: 300n, denominator: 10_000n }, CAP)).toBe(expected);
    }
  });

  it('returns the unique integer c with c <= 100 × raw < c + 1 (20 000 pseudo-random draws)', () => {
    const prng = createTestPrng(20261128);
    for (const edgeText of ['0.03', '0', '0.01', '0.5']) {
      const edge = toHouseEdge(edgeText);
      for (let i = 0; i < 5_000; i += 1) {
        const draw = prng.nextDraw();
        const cents = rawCentsFromDraw(draw, edge);
        const numerator = 100n * (edge.denominator - edge.numerator) * DRAW_SPACE;
        const denominator = edge.denominator * (DRAW_SPACE - draw);
        expect(cents * denominator <= numerator).toBe(true);
        expect((cents + 1n) * denominator > numerator).toBe(true);
      }
    }
  });

  it('agrees with a plain floating-point evaluation away from cent boundaries (100 000 draws)', () => {
    const prng = createTestPrng(424242);
    let compared = 0;
    for (let i = 0; i < 100_000; i += 1) {
      const draw = prng.nextDraw();
      const approx = 97 / (1 - Number(draw) / 2 ** 52);
      if (approx < 1e9 && Math.abs(approx - Math.round(approx)) > 1e-6) {
        compared += 1;
        expect(rawCentsFromDraw(draw, EDGE)).toBe(BigInt(Math.floor(approx)));
      }
    }
    expect(compared).toBeGreaterThan(99_000);
  });

  it('is non-decreasing in the draw', () => {
    const prng = createTestPrng(7);
    const draws = Array.from({ length: 5_000 }, () => prng.nextDraw()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    let previous = 0;
    for (const draw of draws) {
      const cents = crashPointCentsFromDraw(draw, EDGE, CAP);
      expect(cents).toBeGreaterThanOrEqual(previous);
      previous = cents;
    }
  });

  it('rejects invalid parameters', () => {
    expect(() => crashPointCentsFromDraw(-1n, EDGE, CAP)).toThrow(RangeError);
    expect(() => crashPointCentsFromDraw(DRAW_SPACE, EDGE, CAP)).toThrow(RangeError);
    expect(() => crashPointCentsFromDraw(0n, '1', CAP)).toThrow(RangeError);
    expect(() => crashPointCentsFromDraw(0n, '-0.03', CAP)).toThrow(RangeError);
    expect(() => crashPointCentsFromDraw(0n, Number.NaN, CAP)).toThrow(RangeError);
    expect(() => crashPointCentsFromDraw(0n, EDGE, 99)).toThrow(RangeError);
    expect(() => crashPointCentsFromDraw(0n, EDGE, 100.5)).toThrow(RangeError);
  });

  it('parses decimals and multipliers exactly', () => {
    expect(parseDecimal('0.03')).toEqual({ numerator: 3n, denominator: 100n });
    expect(parseDecimal('12')).toEqual({ numerator: 12n, denominator: 1n });
    expect(() => parseDecimal('3e-2')).toThrow(RangeError);
    expect(parseMultiplierToCents('1.01')).toBe(101);
    expect(parseMultiplierToCents('2')).toBe(200);
    expect(parseMultiplierToCents('2.5')).toBe(250);
    expect(parseMultiplierToCents('1000.00')).toBe(100_000);
    expect(() => parseMultiplierToCents('1.001')).toThrow(RangeError);
  });
});

describe('reference oracle: frozen vectors (tests/vectors/reference-vectors.json)', () => {
  it('covers the required edge cases', () => {
    const names = [...vectors.seedVectors, ...vectors.drawVectors].map((vector) => vector.name);
    for (const required of [
      'u-zero',
      'u-max',
      'raw-below-1.00',
      'raw-in-[1.00,1.01)',
      'cap-reached-1000x',
      'exact-frontier-1.94-u-half',
      'first-draw-at-1.01x',
    ]) {
      expect(names).toContain(required);
    }
  });

  it.each(vectors.seedVectors)('reproduces seed vector $name', (vector) => {
    const digest = roundDigest(vector.seed, vector.publicSalt);
    expect(digest).toBe(vector.digest);
    const draw = drawFromDigest(digest);
    expect(draw.toString()).toBe(vector.draw);
    expect(rawCentsFromDraw(draw, vector.houseEdge).toString()).toBe(vector.rawCents);
    expect(
      referenceCrashPointCents(vector.seed, vector.publicSalt, vector.houseEdge, vector.maxMultiplierCents),
    ).toBe(vector.crashPointCents);
  });

  it.each(vectors.drawVectors)('reproduces draw vector $name', (vector) => {
    const draw = BigInt(vector.draw);
    expect(rawCentsFromDraw(draw, vector.houseEdge).toString()).toBe(vector.rawCents);
    expect(crashPointCentsFromDraw(draw, vector.houseEdge, vector.maxMultiplierCents)).toBe(vector.crashPointCents);
  });

  it('keeps every vector consistent: result = min(max(100, rawCents), cap)', () => {
    for (const vector of [...vectors.seedVectors, ...vectors.drawVectors]) {
      const raw = BigInt(vector.rawCents);
      const floored = raw < 100n ? 100n : raw;
      const cap = BigInt(vector.maxMultiplierCents);
      expect(BigInt(vector.crashPointCents)).toBe(floored > cap ? cap : floored);
    }
  });
});

describe('reference oracle: chain verification (SPEC §4)', () => {
  it('accepts a revealed seed whose SHA-256 is the seed of the previous round', () => {
    for (const link of vectors.chainVectors) {
      expect(seedHash(link.seed)).toBe(link.seedHash);
      expect(isChainLinkValid(link.seed, link.seedHash)).toBe(true);
    }
  });

  it('rejects a revealed seed that does not hash to the previous seed', () => {
    const [first, second] = vectors.chainVectors;
    if (first === undefined || second === undefined) {
      throw new Error('chain vectors missing');
    }
    expect(isChainLinkValid(first.seed, second.seedHash)).toBe(false);
    const tampered = `${first.seed.slice(0, 63)}${first.seed.endsWith('0') ? '1' : '0'}`;
    expect(isChainLinkValid(tampered, first.seedHash)).toBe(false);
  });

  it('verifies a round: chain link and recomputed crash point must both match', () => {
    const link = vectors.chainVectors[0];
    if (link === undefined) {
      throw new Error('chain vectors missing');
    }
    const base = { seed: link.seed, previousSeed: link.seedHash, publicSalt: TEST_SALT, houseEdge: EDGE, maxMultiplierCents: CAP };
    const crashPointCents = referenceCrashPointCents(link.seed, TEST_SALT, EDGE, CAP);
    expect(referenceVerifyRound({ ...base, claimedCrashPointCents: crashPointCents })).toEqual({
      chainValid: true,
      crashPointCents,
      crashPointMatches: true,
      valid: true,
    });
    expect(referenceVerifyRound({ ...base, claimedCrashPointCents: crashPointCents + 1 }).valid).toBe(false);
    expect(referenceVerifyRound({ ...base, previousSeed: '0'.repeat(64), claimedCrashPointCents: crashPointCents })).toMatchObject({
      chainValid: false,
      crashPointMatches: true,
      valid: false,
    });
  });
});

describe('reference oracle: exact probabilities (SPEC §4)', () => {
  it('counts reaching draws exactly, checked exhaustively on a reduced 12-bit draw space', () => {
    const space = 2n ** 12n;
    const cap = 5_000;
    for (const edge of ['0.03', '0', '0.5', '0.035']) {
      const histogram = new Map<number, number>();
      for (let draw = 0n; draw < space; draw += 1n) {
        const cents = crashPointCentsFromDraw(draw, edge, cap, space);
        histogram.set(cents, (histogram.get(cents) ?? 0) + 1);
      }
      for (let target = 99; target <= cap + 1; target += 1) {
        let bruteForce = 0;
        for (const [cents, count] of histogram) {
          if (cents >= target) {
            bruteForce += count;
          }
        }
        expect(countDrawsReaching(target, edge, cap, space)).toBe(BigInt(bruteForce));
      }
    }
  });

  it('gives P(reach x) = (1 − edge) / x on the cent grid, up to 2^-52', () => {
    for (const [targetCents, expected] of [[101, 0.97 / 1.01], [200, 0.485], [1_000, 0.097], [10_000, 0.0097]] as const) {
      expect(Math.abs(reachProbability(targetCents, EDGE, CAP) - expected)).toBeLessThan(1e-15);
    }
    expect(reachProbability(100, EDGE, CAP)).toBe(1);
    expect(reachProbability(CAP, EDGE, CAP)).toBeCloseTo(0.00097, 12);
    expect(reachProbability(CAP + 1, EDGE, CAP)).toBe(0);
  });

  it('gives 4/101 = 3.96 % of rounds at 1.00x for a 3 % edge, not 3 % (GAME-RULES R-5)', () => {
    const shareAtFloor = 1 - reachProbability(101, EDGE, CAP);
    expect(Math.abs(shareAtFloor - 4 / 101)).toBeLessThan(1e-15);
    // Exact count: draws below ceil(2^52 × 4 / 101).
    expect(DRAW_SPACE - countDrawsReaching(101, EDGE, CAP)).toBe(178_360_381_282_000n);
  });

  it('matches the theory through the full HMAC path on 200 000 pseudo-random seeds', () => {
    const prng = createTestPrng(97);
    const rounds = 200_000;
    let reachingTwo = 0;
    let atFloor = 0;
    for (let i = 0; i < rounds; i += 1) {
      const cents = referenceCrashPointCents(prng.nextSeedHex(), TEST_SALT, EDGE, CAP);
      if (cents >= 200) {
        reachingTwo += 1;
      }
      if (cents === 100) {
        atFloor += 1;
      }
    }
    // 99.9 % tolerance: 3.29 × sqrt(p (1 − p) / n).
    expect(Math.abs(reachingTwo / rounds - 0.485)).toBeLessThan(0.0037);
    expect(Math.abs(atFloor / rounds - 4 / 101)).toBeLessThan(0.0015);
  });
});
