import { describe, expect, it } from 'vitest';

import { VERSION, fairnessCrashPointCents, houseEdgeToBasisPoints, referenceCrashPointCents } from './index.js';

describe('@shivala/tests public API', () => {
  it('exposes a version string and the reference oracle', () => {
    expect(VERSION).toBe('0.0.0');
    expect(referenceCrashPointCents('0'.repeat(64), 'shivala-test-salt-not-a-real-block-hash', '0.03', 100_000)).toBe(101);
  });

  it('exposes the adapter to @shivala/fairness, with an exact conversion of the house edge to basis points', () => {
    expect(houseEdgeToBasisPoints('0.03')).toBe(300);
    expect(houseEdgeToBasisPoints(0.035)).toBe(350);
    expect(houseEdgeToBasisPoints({ numerator: 1n, denominator: 2n })).toBe(5_000);
    expect(houseEdgeToBasisPoints('0')).toBe(0);
    expect(() => houseEdgeToBasisPoints('0.00001')).toThrow(/basis points/);
    expect(() => houseEdgeToBasisPoints({ numerator: 1n, denominator: 3n })).toThrow(/basis points/);
    expect(fairnessCrashPointCents('0'.repeat(64), 'shivala-test-salt-not-a-real-block-hash', '0.03', 100_000)).toBe(101);
  });
});
