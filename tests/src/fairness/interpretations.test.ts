import { describe, expect, it } from 'vitest';

import {
  ALL_INTERPRETATIONS,
  ORACLE_INTERPRETATION,
  crashPointCentsUnder,
  diagnoseObservedResults,
  floatCrashPointCentsFromDraw,
  type Interpretation,
} from './interpretations.js';
import { crashPointCentsFromDraw, referenceCrashPointCents } from './reference.js';
import { loadReferenceVectors } from './vectors.js';

const CAP = 100_000;
const vectors = loadReferenceVectors();
const HEX_SALT = `${'0'.repeat(19)}${'a'.repeat(45)}`;

describe('alternative readings of SPEC §4 (evidence for docs/TEST-REPORT.md, "Écarts")', () => {
  it('reproduces the oracle under the oracle reading', () => {
    for (const vector of vectors.seedVectors) {
      expect(
        crashPointCentsUnder(ORACLE_INTERPRETATION, vector.seed, vector.publicSalt, Number(vector.houseEdge), vector.maxMultiplierCents),
      ).toBe(vector.crashPointCents);
    }
  });

  it('shows that floating-point arithmetic gives another crash point on some draws', () => {
    // exact 1.02x, both float evaluation orders give 1.03x
    expect(crashPointCentsFromDraw(262_345_609_361_388n, '0.03', CAP)).toBe(102);
    expect(floatCrashPointCentsFromDraw(262_345_609_361_388n, 0.03, CAP, 'float-ratio-times-100')).toBe(103);
    expect(floatCrashPointCentsFromDraw(262_345_609_361_388n, 0.03, CAP, 'float-100-times-ratio')).toBe(103);
    // exact 1.14x, one float evaluation order gives 1.13x: the error goes in both directions
    expect(crashPointCentsFromDraw(671_589_418_116_653n, '0.03', CAP)).toBe(114);
    expect(floatCrashPointCentsFromDraw(671_589_418_116_653n, 0.03, CAP, 'float-ratio-times-100')).toBe(113);
  });

  it('shows that two floating-point evaluation orders disagree with each other', () => {
    const draw = 343_131_400_180_609n;
    expect(crashPointCentsFromDraw(draw, '0.03', CAP)).toBe(104);
    expect(floatCrashPointCentsFromDraw(draw, 0.03, CAP, 'float-ratio-times-100')).toBe(104);
    expect(floatCrashPointCentsFromDraw(draw, 0.03, CAP, 'float-100-times-ratio')).toBe(105);
  });

  it('shows that the HMAC key encoding of the seed changes the result', () => {
    const differing = vectors.seedVectors.filter(
      (vector) =>
        crashPointCentsUnder({ ...ORACLE_INTERPRETATION, seedKey: 'hex-text' }, vector.seed, vector.publicSalt, Number(vector.houseEdge), vector.maxMultiplierCents) !==
        vector.crashPointCents,
    );
    expect(differing.length).toBeGreaterThan(vectors.seedVectors.length / 2);
  });

  it('shows that a hex-looking salt gives another result when decoded to bytes', () => {
    const vector = vectors.seedVectors.find((candidate) => candidate.name === 'hex-looking-salt-read-as-utf8-text');
    if (vector === undefined) {
      throw new Error('vector missing');
    }
    expect(vector.publicSalt).toBe(HEX_SALT);
    const decoded = crashPointCentsUnder({ ...ORACLE_INTERPRETATION, salt: 'hex-decoded' }, vector.seed, HEX_SALT, 0.03, CAP);
    expect(decoded).toBeDefined();
    expect(decoded).not.toBe(vector.crashPointCents);
  });

  it('cannot decode a salt that is not hexadecimal', () => {
    expect(crashPointCentsUnder({ ...ORACLE_INTERPRETATION, salt: 'hex-decoded' }, '0'.repeat(64), 'not-hex', 0.03, CAP)).toBeUndefined();
  });

  it('names the reading followed by a diverging implementation', () => {
    const other: Interpretation = { seedKey: 'hex-text', salt: 'utf8-text', arithmetic: 'exact', capUnit: 'cents' };
    const observations = vectors.seedVectors.slice(0, 8).map((vector) => ({
      seed: vector.seed,
      publicSalt: vector.publicSalt,
      houseEdge: Number(vector.houseEdge),
      maxMultiplierCents: vector.maxMultiplierCents,
      actual: crashPointCentsUnder(other, vector.seed, vector.publicSalt, Number(vector.houseEdge), vector.maxMultiplierCents),
    }));
    const diagnosis = diagnoseObservedResults(observations);
    expect(diagnosis).toContain('seedKey=hex-text');
    expect(diagnosis).not.toContain('seedKey=raw-bytes');
  });

  it('recognises an implementation that returns a multiplier instead of cents', () => {
    const vector = vectors.seedVectors[1];
    if (vector === undefined) {
      throw new Error('vector missing');
    }
    const cents = referenceCrashPointCents(vector.seed, vector.publicSalt, vector.houseEdge, vector.maxMultiplierCents);
    const diagnosis = diagnoseObservedResults([
      { seed: vector.seed, publicSalt: vector.publicSalt, houseEdge: 0.03, maxMultiplierCents: vector.maxMultiplierCents, actual: cents / 100 },
    ]);
    expect(diagnosis).toContain('seedKey=raw-bytes');
  });

  it('reports when no known reading explains the results', () => {
    expect(
      diagnoseObservedResults([{ seed: '0'.repeat(64), publicSalt: 'x', houseEdge: 0.03, maxMultiplierCents: CAP, actual: -1 }]),
    ).toContain('no known alternative reading');
    expect(ALL_INTERPRETATIONS).toHaveLength(24);
  });
});
