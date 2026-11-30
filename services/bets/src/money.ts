import type { GameConfig } from '@shivala/protocol';
import { MIN_MULTIPLIER_CENTS } from '@shivala/protocol';

/**
 * Integer arithmetic of a bet at placement time (CONVENTIONS §4): no float, and BigInt for the
 * products, which may exceed `Number.MAX_SAFE_INTEGER` before the division.
 *
 * The payout of a cashout is NOT computed here: it has one place of its own (J2-M4, D-021).
 */

const HUNDREDTHS = 100n;

/** `floor(amount x multiplierCents / 100)`: what `amount` is worth at a multiplier, in XOF. */
function amountAtMultiplier(amount: number, multiplierCents: number): bigint {
  return (BigInt(amount) * BigInt(multiplierCents)) / HUNDREDTHS;
}

/** The limits of a round that bound a bet. */
export type BetLimits = Pick<GameConfig, 'maxPayoutPerBet' | 'maxMultiplierCents'>;

/**
 * Exposure of a bet for the per-round cap (product decision D-031, Q-10): the SMALLEST of the
 * maximum payout per bet, `amount x maximum multiplier` and, when a target is set,
 * `amount x target`. Integer of XOF, never below the stake.
 */
export function betExposure(amount: number, autoCashoutCents: number | null, limits: BetLimits): number {
  let exposure = BigInt(limits.maxPayoutPerBet);
  const atMaximum = amountAtMultiplier(amount, limits.maxMultiplierCents);
  if (atMaximum < exposure) exposure = atMaximum;
  if (autoCashoutCents !== null) {
    const atTarget = amountAtMultiplier(amount, autoCashoutCents);
    if (atTarget < exposure) exposure = atTarget;
  }
  // `maxBet <= maxPayoutPerBet` (gameConfigSchema) and a multiplier >= 1.00x keep it above the stake.
  const floor = BigInt(amount);
  return Number(exposure < floor ? floor : exposure);
}

/**
 * Multiplier, in hundredths, at which `amount x multiplier` reaches the maximum payout per bet:
 * the engine forces the cashout there (`MAX_PAYOUT`, `bets.bet_placed.forcedCashoutCents`), so
 * that it does no money arithmetic itself. It is the smallest multiplier whose payout, rounded
 * down (R-3), is at least the cap: `ceil(maxPayoutPerBet x 100 / amount)`, never below 1.00x.
 */
export function forcedCashoutCents(amount: number, maxPayoutPerBet: number): number {
  const numerator = BigInt(maxPayoutPerBet) * HUNDREDTHS;
  const stake = BigInt(amount);
  const threshold = (numerator + stake - 1n) / stake;
  const floor = BigInt(MIN_MULTIPLIER_CENTS);
  // A threshold beyond the safe integers can never be reached by a round: it is capped there.
  const ceiling = BigInt(Number.MAX_SAFE_INTEGER);
  return Number(threshold < floor ? floor : threshold > ceiling ? ceiling : threshold);
}
