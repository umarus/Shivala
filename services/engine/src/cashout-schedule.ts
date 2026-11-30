import { elapsedMsToReach } from '@shivala/fairness';

import type { RegisteredBet } from './bet-registry.js';

/**
 * Cashouts the engine decides without a request (ARCHITECTURE §8.4, point 5): the player's
 * auto-cashout target (`AUTO`, at the exact multiplier asked: SPEC §8) and the forced cashout
 * at the maximum payout per bet (`MAX_PAYOUT`, at the threshold `forcedCashoutCents` computed
 * by the bets service: D-032). The forced cashout at the maximum multiplier (`MAX_MULTIPLIER`,
 * D-019) is not a threshold of a bet: it is applied to whatever is still active when a round
 * crashes at its maximum.
 *
 * Everything here is computed from PUBLIC data: the bet and the growth rate of the curve. The
 * schedule says when the curve reaches each threshold if the round lives that long; whether it
 * does is asked to the sealed round, at that instant and not before (`RoundSecret`).
 */
export type ThresholdCashoutKind = 'AUTO' | 'MAX_PAYOUT';

export interface BetThreshold {
  readonly kind: ThresholdCashoutKind;
  /** Multiplier of the decision, in integer hundredths. */
  readonly multiplierCents: number;
}

export interface ScheduledCashout extends BetThreshold {
  readonly bet: RegisteredBet;
  /** Instant, since the start of the run, at which the curve reaches the threshold. */
  readonly reachElapsedMs: number;
}

/**
 * The one threshold at which a bet is cashed out without a request: the lower of its
 * auto-cashout target and of its forced cashout. When the maximum payout is reached BEFORE
 * the target, the forced cashout wins (GAME-RULES, "Cible automatique et gain maximal"); at the same multiplier the player's
 * own target is the one that is applied (`AUTO`).
 */
export function thresholdOf(bet: RegisteredBet): BetThreshold {
  if (bet.autoCashoutCents !== null && bet.autoCashoutCents <= bet.forcedCashoutCents) {
    return { kind: 'AUTO', multiplierCents: bet.autoCashoutCents };
  }
  return { kind: 'MAX_PAYOUT', multiplierCents: bet.forcedCashoutCents };
}

/**
 * The thresholds of the bets of a run, in the order the curve reaches them (registration
 * order at the same instant). Built once, when the run starts: betting is closed, no bet joins
 * or leaves any more (D-035).
 */
export function buildCashoutSchedule(bets: readonly RegisteredBet[], growthRatePerMs: number): ScheduledCashout[] {
  const schedule = bets.map((bet): ScheduledCashout => {
    const threshold = thresholdOf(bet);
    return { ...threshold, bet, reachElapsedMs: elapsedMsToReach(threshold.multiplierCents, growthRatePerMs) };
  });
  // `sort` is stable: bets that reach their threshold at the same instant keep registration order.
  return schedule.sort((a, b) => a.reachElapsedMs - b.reachElapsedMs);
}
