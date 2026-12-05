import { describe, expect, it } from 'vitest';

import { betExposure, forcedCashoutCents } from './money.js';
import type { DecisionContext } from './payout.js';
import { DECISION_REJECTION_REASONS, cashoutPayout, crossCheckCashoutDecision } from './payout.js';

// The single place a payout is computed (D-021, D-032) and the cross-check of D-060. Pure.

describe('cashoutPayout: floor(amount x multiplier / 100), capped by the maximum payout per bet', () => {
  it('rounds down to the franc (R-3, D-021)', () => {
    expect(cashoutPayout(1_000, 137, 5_000_000)).toBe(1_370);
    expect(cashoutPayout(500, 237, 5_000_000)).toBe(1_185);
    // 333 x 1.01 = 336.33 -> 336; 150 x 1.99 = 298.5 -> 298; 101 x 1.01 = 102.01 -> 102.
    expect(cashoutPayout(333, 101, 5_000_000)).toBe(336);
    expect(cashoutPayout(150, 199, 5_000_000)).toBe(298);
    expect(cashoutPayout(101, 101, 5_000_000)).toBe(102);
    // 1.00x gives the stake back, never more.
    expect(cashoutPayout(777, 100, 5_000_000)).toBe(777);
  });

  it('pays exactly the cap at the forced cashout threshold, not a franc more (Q-11, D-032)', () => {
    const cap = 5_000_000;
    for (const amount of [100, 333, 1_000, 7_777, 99_999, 100_000]) {
      const threshold = forcedCashoutCents(amount, cap);
      // The threshold is the first hundredth that reaches the cap: one hundredth below pays less.
      expect(cashoutPayout(amount, threshold, cap), `amount ${String(amount)}`).toBe(cap);
      expect(cashoutPayout(amount, threshold - 1, cap)).toBeLessThan(cap);
      expect(cashoutPayout(amount, threshold + 5_000, cap)).toBe(cap);
    }
  });

  it('pays the stake times the maximum multiplier at the maximum multiplier (R-1, D-019), capped as well', () => {
    expect(cashoutPayout(1_000, 100_000, 5_000_000)).toBe(1_000_000);
    expect(cashoutPayout(100_000, 100_000, 5_000_000)).toBe(5_000_000);
  });

  it('does not lose a franc on products beyond the safe integers (BigInt before the division)', () => {
    const amount = 9_007_199_254_740; // close to MAX_SAFE_INTEGER / 1000
    expect(cashoutPayout(amount, 123_457, Number.MAX_SAFE_INTEGER)).toBe(Number((BigInt(amount) * 123_457n) / 100n > BigInt(Number.MAX_SAFE_INTEGER) ? BigInt(Number.MAX_SAFE_INTEGER) : (BigInt(amount) * 123_457n) / 100n));
    expect(cashoutPayout(Number.MAX_SAFE_INTEGER, 100, Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('refuses anything that is not a positive integer stake, a multiplier of at least 1.00x and a positive cap', () => {
    for (const [amount, multiplier, cap] of [[0, 150, 10], [-5, 150, 10], [1.5, 150, 10], [100, 99, 10], [100, 150.5, 10], [100, 150, 0], [Number.NaN, 150, 10]] as const) {
      expect(() => cashoutPayout(amount, multiplier, cap)).toThrow(RangeError);
    }
  });

  it('PROPERTY — no payout ever exceeds amount x multiplier, the cap, or the exposure counted for the bet; none is below the stake', () => {
    let state = 0x2f6e2b1;
    const next = (bound: number): number => {
      // Deterministic generator (xorshift32): the same 200 000 cases at every run.
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) % bound;
    };
    const broken: Record<string, number | null>[] = [];
    for (let i = 0; i < 200_000; i += 1) {
      const amount = 100 + next(99_901);
      const maxMultiplierCents = 101 + next(100_000);
      const maxPayoutPerBet = Math.max(amount, 1_000 + next(5_000_000));
      const target = next(3) === 0 ? null : 101 + next(maxMultiplierCents);
      const limit = Math.min(maxMultiplierCents, target ?? maxMultiplierCents, forcedCashoutCents(amount, maxPayoutPerBet));
      const multiplierCents = 100 + next(limit - 99);
      const payout = cashoutPayout(amount, multiplierCents, maxPayoutPerBet);
      // Plain comparisons, and ONE assertion after the loop: a million calls to `expect` took
      // longer than the timeout of a test on a loaded machine (the test then failed on its
      // duration, not on a payout). The first case that breaks a property is reported in full.
      const holds =
        Number.isSafeInteger(payout) &&
        // amount x multiplier, compared without any division: payout x 100 <= amount x multiplierCents.
        BigInt(payout) * 100n <= BigInt(amount) * BigInt(multiplierCents) &&
        payout <= maxPayoutPerBet &&
        payout >= amount &&
        payout <= betExposure(amount, target, { maxPayoutPerBet, maxMultiplierCents });
      if (!holds) broken.push({ amount, multiplierCents, maxPayoutPerBet, maxMultiplierCents, target, payout });
      if (broken.length > 0) break;
    }
    expect(broken).toEqual([]);
  });
});

describe('crossCheckCashoutDecision: what is checked before any money moves (D-060)', () => {
  const context: DecisionContext = {
    bet: { roundId: 'r-1', playerId: 'player-1', autoCashoutCents: 250, forcedCashoutCents: 500_000 },
    round: { id: 'r-1', running: true, maxMultiplierCents: 100_000 },
  };
  const manual = { roundId: 'r-1', playerId: 'player-1', kind: 'MANUAL', multiplierCents: 180, requestId: 'req-1' } as const;

  it('lets a consistent decision of each kind through', () => {
    expect(crossCheckCashoutDecision(manual, context)).toBeNull();
    expect(crossCheckCashoutDecision({ ...manual, multiplierCents: 250 }, context)).toBeNull();
    expect(crossCheckCashoutDecision({ ...manual, kind: 'AUTO', multiplierCents: 250, requestId: null }, context)).toBeNull();
    expect(crossCheckCashoutDecision({ ...manual, kind: 'MAX_PAYOUT', multiplierCents: 500_000, requestId: null }, { ...context, round: { ...context.round, maxMultiplierCents: 1_000_000 } })).toBeNull();
    expect(crossCheckCashoutDecision({ ...manual, kind: 'MAX_MULTIPLIER', multiplierCents: 100_000, requestId: null }, context)).toBeNull();
    // Room mode: the same operator passes; a decision that names no operator is the single-operator contract.
    expect(crossCheckCashoutDecision({ ...manual, operatorId: 'demo-xof' }, { ...context, bet: { ...context.bet, operatorId: 'demo-xof' } })).toBeNull();
  });

  it.each([
    ['another player', { ...manual, playerId: 'player-2' }, context, 'PLAYER_MISMATCH'],
    ['another round', { ...manual, roundId: 'r-2' }, context, 'ROUND_MISMATCH'],
    ['a round that has not started, has crashed or was voided', manual, { ...context, round: { ...context.round, running: false } }, 'ROUND_NOT_RUNNING'],
    ['a multiplier above the maximum of the round', { ...manual, multiplierCents: 100_001 }, { ...context, bet: { ...context.bet, autoCashoutCents: null, forcedCashoutCents: 900_000 } }, 'ABOVE_MAX_MULTIPLIER'],
    ['AUTO at a multiplier that is not the target', { ...manual, kind: 'AUTO', multiplierCents: 249, requestId: null }, context, 'AUTO_NOT_AT_TARGET'],
    ['AUTO above the target', { ...manual, kind: 'AUTO', multiplierCents: 251, requestId: null }, context, 'AUTO_NOT_AT_TARGET'],
    ['AUTO for a bet without target', { ...manual, kind: 'AUTO', multiplierCents: 250, requestId: null }, { ...context, bet: { ...context.bet, autoCashoutCents: null } }, 'AUTO_NOT_AT_TARGET'],
    ['MAX_PAYOUT away from the threshold of the bet', { ...manual, kind: 'MAX_PAYOUT', multiplierCents: 90_000, requestId: null }, context, 'MAX_PAYOUT_NOT_AT_THRESHOLD'],
    ['MAX_MULTIPLIER below the maximum', { ...manual, kind: 'MAX_MULTIPLIER', multiplierCents: 99_999, requestId: null }, context, 'MAX_MULTIPLIER_NOT_AT_MAXIMUM'],
    ['MANUAL without requestId', { ...manual, requestId: null }, context, 'MANUAL_WITHOUT_REQUEST_ID'],
    ['MANUAL above the target of the bet', { ...manual, multiplierCents: 251 }, context, 'MANUAL_ABOVE_TARGET'],
    ['MANUAL above the forced cashout threshold', { ...manual, multiplierCents: 600 }, { ...context, bet: { ...context.bet, autoCashoutCents: null, forcedCashoutCents: 500 } }, 'MANUAL_ABOVE_FORCED_THRESHOLD'],
    ['a requestId on a decision nobody asked for', { ...manual, kind: 'AUTO', multiplierCents: 250 }, context, 'UNEXPECTED_REQUEST_ID'],
    ['another operator (engine of a room, J6-M3)', { ...manual, operatorId: 'demo-eur' }, { ...context, bet: { ...context.bet, operatorId: 'demo-xof' } }, 'OPERATOR_MISMATCH'],
  ] as const)('rejects %s', (_label, decision, decisionContext, reason) => {
    expect(crossCheckCashoutDecision(decision, decisionContext)).toBe(reason);
  });

  it('has a test for every rejection reason', () => {
    expect([...DECISION_REJECTION_REASONS].sort()).toEqual(
      ['ABOVE_MAX_MULTIPLIER', 'AUTO_NOT_AT_TARGET', 'MANUAL_ABOVE_FORCED_THRESHOLD', 'MANUAL_ABOVE_TARGET', 'MANUAL_WITHOUT_REQUEST_ID', 'MAX_MULTIPLIER_NOT_AT_MAXIMUM', 'MAX_PAYOUT_NOT_AT_THRESHOLD', 'OPERATOR_MISMATCH', 'PLAYER_MISMATCH', 'ROUND_MISMATCH', 'ROUND_NOT_RUNNING', 'UNEXPECTED_REQUEST_ID'],
    );
  });
});
