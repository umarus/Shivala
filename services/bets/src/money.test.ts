import { TEST_GAME_CONFIG } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { betExposure, forcedCashoutCents } from './money.js';

const limits = { maxPayoutPerBet: 5_000_000, maxMultiplierCents: 100_000 };

describe('betExposure: exposure of a bet for the per-round cap (D-031, Q-10)', () => {
  it('is the smallest of the maximum payout, amount x maximum multiplier and amount x target', () => {
    // amount x maximum multiplier is the smallest: 1 000 x 1000.00 = 1 000 000.
    expect(betExposure(1_000, null, limits)).toBe(1_000_000);
    // the maximum payout per bet is the smallest.
    expect(betExposure(100_000, null, limits)).toBe(5_000_000);
    // amount x target is the smallest: 1 000 x 2.00.
    expect(betExposure(1_000, 200, limits)).toBe(2_000);
    // a target beyond the cap changes nothing.
    expect(betExposure(100_000, 99_999, limits)).toBe(5_000_000);
  });

  it('rounds down to the franc and never goes below the stake', () => {
    expect(betExposure(333, 101, limits)).toBe(336); // floor(336.33)
    expect(betExposure(99, 101, limits)).toBe(99); // floor(99.99) = 99: the stake itself
    expect(betExposure(1, 101, limits)).toBe(1);
  });

  it('stays exact where a float product would not: integers only (CONVENTIONS §4)', () => {
    const huge = { maxPayoutPerBet: Number.MAX_SAFE_INTEGER, maxMultiplierCents: 9_007_199_254_740_991 };
    expect(betExposure(9_007_199_254_740, 1_000, huge)).toBe(90_071_992_547_400);
    expect(betExposure(Number.MAX_SAFE_INTEGER, null, huge)).toBe(Number.MAX_SAFE_INTEGER);
    expect(Number.isSafeInteger(betExposure(123_456_789, 987_654, huge))).toBe(true);
    expect(betExposure(123_456_789, 987_654, huge)).toBe(Number((123_456_789n * 987_654n) / 100n));
  });

  it('accepts the limits of a whole configuration', () => {
    expect(betExposure(TEST_GAME_CONFIG.maxBet, null, TEST_GAME_CONFIG)).toBe(TEST_GAME_CONFIG.maxPayoutPerBet);
  });
});

describe('forcedCashoutCents: multiplier at which the maximum payout per bet is reached (D-060, R-3)', () => {
  const payoutAt = (amount: number, cents: number): bigint => (BigInt(amount) * BigInt(cents)) / 100n;

  it.each([
    [2_500, 5_000_000, 200_000],
    [100_000, 5_000_000, 5_000],
    [3, 10, 334],
    [7, 1_000, 14_286],
  ])('amount %i, cap %i -> %i', (amount, cap, expected) => {
    expect(forcedCashoutCents(amount, cap)).toBe(expected);
  });

  it('is the SMALLEST multiplier whose payout, rounded down, reaches the cap', () => {
    for (const [amount, cap] of [[3, 10], [7, 1_000], [999, 5_000_000], [100, 100], [12_345, 67_890]] as const) {
      const cents = forcedCashoutCents(amount, cap);
      expect(payoutAt(amount, cents) >= BigInt(cap), `${String(amount)}/${String(cap)}`).toBe(true);
      if (cents > 100) expect(payoutAt(amount, cents - 1) < BigInt(cap), `${String(amount)}/${String(cap)}`).toBe(true);
    }
  });

  it('never goes below 1.00x nor beyond the safe integers', () => {
    expect(forcedCashoutCents(1_000, 500)).toBe(100);
    expect(forcedCashoutCents(1, Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
  });
});
