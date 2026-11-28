/** Statistics used by the simulator: confidence intervals and a goodness-of-fit statistic. */

/** Two-sided 99 % quantile of the standard normal distribution. */
export const Z_99 = 2.5758293035489004;

export interface Interval {
  readonly low: number;
  readonly high: number;
}

/**
 * Wilson score interval for a binomial proportion (successes out of trials).
 * Preferred to the plain normal interval because it stays valid for rare events (e.g. 100x).
 */
export function wilsonInterval(successes: number, trials: number, z: number = Z_99): Interval {
  if (!Number.isSafeInteger(trials) || trials <= 0 || !Number.isSafeInteger(successes) || successes < 0 || successes > trials) {
    throw new RangeError('wilsonInterval expects 0 <= successes <= trials, trials > 0');
  }
  const p = successes / trials;
  const z2 = z * z;
  const denominator = 1 + z2 / trials;
  const centre = (p + z2 / (2 * trials)) / denominator;
  const halfWidth = (z * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials))) / denominator;
  return { low: Math.max(0, centre - halfWidth), high: Math.min(1, centre + halfWidth) };
}

export function scaleInterval(interval: Interval, factor: number): Interval {
  return { low: interval.low * factor, high: interval.high * factor };
}

export function intervalContains(interval: Interval, value: number): boolean {
  return interval.low <= value && value <= interval.high;
}

/** Standard normal cumulative distribution (Abramowitz & Stegun 7.1.26, absolute error < 1.5e-7). */
export function normalCdf(x: number): number {
  const t = 1 / (1 + (0.3275911 * Math.abs(x)) / Math.SQRT2);
  const polynomial = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - polynomial * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

export interface ChiSquareResult {
  readonly statistic: number;
  readonly degreesOfFreedom: number;
  /** Approximate upper-tail probability (Wilson–Hilferty); small values mean a poor fit. */
  readonly pValueApprox: number;
  /** False when some expected count is below 5: the approximation is then unreliable. */
  readonly reliable: boolean;
}

/** Pearson chi-square goodness of fit of observed counts against expected probabilities. */
export function chiSquareGoodnessOfFit(observed: readonly number[], expectedProbabilities: readonly number[]): ChiSquareResult {
  if (observed.length !== expectedProbabilities.length || observed.length < 2) {
    throw new RangeError('chiSquareGoodnessOfFit expects two arrays of the same length >= 2');
  }
  const total = observed.reduce((sum, count) => sum + count, 0);
  let statistic = 0;
  let reliable = true;
  let cells = 0;
  observed.forEach((count, index) => {
    const expected = total * (expectedProbabilities[index] ?? 0);
    if (expected === 0) {
      if (count > 0) {
        statistic = Number.POSITIVE_INFINITY;
      }
      return;
    }
    cells += 1;
    if (expected < 5) {
      reliable = false;
    }
    statistic += (count - expected) ** 2 / expected;
  });
  const degreesOfFreedom = Math.max(1, cells - 1);
  const k = degreesOfFreedom;
  const z = (Math.cbrt(statistic / k) - (1 - 2 / (9 * k))) / Math.sqrt(2 / (9 * k));
  const pValueApprox = Number.isFinite(statistic) ? 1 - normalCdf(z) : 0;
  return { statistic, degreesOfFreedom, pValueApprox, reliable };
}
