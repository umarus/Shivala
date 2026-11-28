import { CENTS_PER_UNIT, MIN_CRASH_POINT_CENTS } from './crash-point.js';
import { FairnessInputError } from './errors.js';

/**
 * Multiplier curve, SPEC §3: m(t) = exp(growthRatePerMs * t), t in milliseconds since the
 * start of the climb. Shared by the engine (authoritative) and the client (animation only).
 *
 * Unlike the crash point, the curve needs floating-point numbers (IEEE 754 doubles).
 * `Math.exp` is not guaranteed to be correctly rounded, so two JavaScript engines may differ
 * by one unit in the last place: only the value computed by the server counts (SPEC §3).
 */

/**
 * How a real multiplier becomes integer hundredths.
 * Decision R-3 (2026-11-28): the multiplier of a manual cashout is rounded DOWN ('floor').
 * The rule stays a parameter so that a later product decision does not require new code.
 */
export type MultiplierRounding = 'floor' | 'nearest' | 'ceil';

/** Rounding applied when none is given: decision R-3 of 2026-11-28 (GAME-RULES §6.2). */
export const DEFAULT_MULTIPLIER_ROUNDING: MultiplierRounding = 'floor';

const MAX_NUDGES = 64;

function assertGrowthRate(growthRatePerMs: number): void {
  if (typeof growthRatePerMs !== 'number' || !Number.isFinite(growthRatePerMs) || growthRatePerMs <= 0) {
    throw new FairnessInputError('growthRatePerMs must be a finite number > 0');
  }
}

function assertElapsed(elapsedMs: number): void {
  if (typeof elapsedMs !== 'number' || !Number.isFinite(elapsedMs) || elapsedMs < 0) {
    throw new FairnessInputError('elapsedMs must be a finite number >= 0');
  }
}

function roundCents(value: number, rounding: MultiplierRounding): number {
  switch (rounding) {
    case 'floor':
      return Math.floor(value);
    case 'nearest':
      return Math.round(value);
    case 'ceil':
      return Math.ceil(value);
    default: {
      const unreachable: never = rounding;
      throw new FairnessInputError(`unknown rounding rule: ${String(unreachable)}`);
    }
  }
}

/**
 * Real-valued multiplier after `elapsedMs` of climb: Math.exp(growthRatePerMs * elapsedMs).
 * 1 at t = 0, strictly increasing. For display and animation; money uses `multiplierCentsAt`.
 */
export function multiplierAt(elapsedMs: number, growthRatePerMs: number): number {
  assertElapsed(elapsedMs);
  assertGrowthRate(growthRatePerMs);
  return Math.exp(growthRatePerMs * elapsedMs);
}

/**
 * Multiplier after `elapsedMs`, in integer hundredths:
 * round(Math.exp(growthRatePerMs * elapsedMs) * 100) with the given rule, 'floor' by default (R-3).
 * This is the multiplier of a manual cashout received `elapsedMs` after the start.
 */
export function multiplierCentsAt(
  elapsedMs: number,
  growthRatePerMs: number,
  rounding: MultiplierRounding = DEFAULT_MULTIPLIER_ROUNDING,
): number {
  const cents = roundCents(multiplierAt(elapsedMs, growthRatePerMs) * CENTS_PER_UNIT, rounding);
  if (!Number.isSafeInteger(cents)) {
    throw new FairnessInputError('elapsedMs is too large: the multiplier exceeds the safe integer range');
  }
  return cents;
}

/**
 * Inverse of the curve: the elapsed time, in (fractional) milliseconds, at which the multiplier
 * reaches `multiplierCents`: ln(multiplierCents / 100) / growthRatePerMs.
 *
 * The analytic value is then nudged up by a few units in the last place, if needed, so that
 * it is consistent with the forward function under the 'floor' rule:
 *   multiplierCentsAt(elapsedMsToReach(c, g), g, 'floor') === c
 * and any earlier instant (by 1 ms or more) gives strictly less than c. Without the nudge,
 * exp(ln(x)) can land just under x and the hundredth would be lost.
 */
export function elapsedMsToReach(multiplierCents: number, growthRatePerMs: number): number {
  if (!Number.isSafeInteger(multiplierCents) || multiplierCents < MIN_CRASH_POINT_CENTS) {
    throw new FairnessInputError(`multiplierCents must be a safe integer >= ${MIN_CRASH_POINT_CENTS}`);
  }
  assertGrowthRate(growthRatePerMs);
  if (multiplierCents === MIN_CRASH_POINT_CENTS) {
    return 0;
  }
  let elapsedMs = Math.log(multiplierCents / CENTS_PER_UNIT) / growthRatePerMs;
  for (let i = 0; i < MAX_NUDGES; i += 1) {
    if (Math.floor(Math.exp(growthRatePerMs * elapsedMs) * CENTS_PER_UNIT) >= multiplierCents) {
      return elapsedMs;
    }
    elapsedMs += elapsedMs * Number.EPSILON;
  }
  throw new FairnessInputError('could not invert the multiplier curve for these arguments');
}
