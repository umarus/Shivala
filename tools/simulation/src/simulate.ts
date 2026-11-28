/** RTP simulation over a stream of seeds (PLAN J1-S3; SPEC §9). Pure: no I/O, no clock. */
import { reachProbability } from '@shivala/tests';

import type { CrashPointSource } from './sources.js';
import { chiSquareGoodnessOfFit, intervalContains, scaleInterval, wilsonInterval, type ChiSquareResult, type Interval } from './stats.js';

/**
 * What happens when the crash point equals the auto-cashout target exactly.
 * 'win' is the product rule (GAME-RULES R-2, decision D-020 of 2026-11-28) and the hypothesis behind
 * SPEC §4 "P(reach x) = (1 − edge) / x"; 'lose' stays available as a counter-hypothesis.
 */
export type TieRule = 'win' | 'lose';

/** Share of rounds at 1.00x announced by the first version of SPEC §4 ("about 3 %"), see R-5. */
export const FORMERLY_ANNOUNCED_FLOOR_SHARE = 0.03;

const DISTRIBUTION_EDGES_CENTS: readonly number[] = [100, 101, 120, 150, 200, 300, 500, 1_000, 2_000, 5_000, 10_000];

export interface SimulationParameters {
  readonly houseEdge: string;
  readonly maxMultiplierCents: number;
  readonly targetsCents: readonly number[];
  readonly tieRule: TieRule;
}

export interface TargetResult {
  readonly targetCents: number;
  readonly wins: number;
  readonly winProbability: { readonly observed: number; readonly expected: number; readonly ci99: Interval };
  /** Return to player of "bet 1, auto-cashout at target": target × win probability. */
  readonly rtp: { readonly observed: number; readonly expected: number; readonly ci99: Interval; readonly ci99HalfWidth: number };
  readonly expectedInsideCi99: boolean;
}

export interface FloorShareResult {
  readonly count: number;
  readonly observed: number;
  readonly ci99: Interval;
  /** Exact share from the formula of SPEC §4 (4/101 = 3.96 % for a 3 % edge). */
  readonly expected: number;
  readonly expectedInsideCi99: boolean;
  readonly formerlyAnnounced: number;
  readonly formerlyAnnouncedInsideCi99: boolean;
}

export interface DistributionBucket {
  readonly label: string;
  readonly fromCents: number;
  /** Exclusive upper bound; null for the last bucket (rounds stopped at the cap). */
  readonly toCentsExclusive: number | null;
  readonly count: number;
  readonly observed: number;
  readonly expected: number;
}

export interface SimulationResult {
  readonly source: string;
  readonly rounds: number;
  readonly parameters: SimulationParameters;
  readonly targets: readonly TargetResult[];
  readonly floorShare: FloorShareResult;
  readonly distribution: {
    readonly buckets: readonly DistributionBucket[];
    readonly chiSquare: ChiSquareResult;
    readonly minObservedCents: number;
    readonly maxObservedCents: number;
  };
}

function formatCents(cents: number): string {
  return `${(cents / 100).toFixed(2)}x`;
}

interface BucketBounds {
  readonly fromCents: number;
  readonly toCentsExclusive: number | null;
}

/** Buckets [edge_i, edge_i+1) below the cap, plus a final bucket for rounds stopped at the cap. */
export function distributionBounds(maxMultiplierCents: number): BucketBounds[] {
  const edges = DISTRIBUTION_EDGES_CENTS.filter((edge) => edge < maxMultiplierCents);
  const bounds: BucketBounds[] = edges.map((fromCents, index) => ({
    fromCents,
    toCentsExclusive: edges[index + 1] ?? maxMultiplierCents,
  }));
  bounds.push({ fromCents: maxMultiplierCents, toCentsExclusive: null });
  return bounds;
}

function validate(parameters: SimulationParameters): void {
  if (parameters.targetsCents.length === 0) {
    throw new RangeError('at least one auto-cashout target is required');
  }
  for (const target of parameters.targetsCents) {
    if (!Number.isSafeInteger(target) || target <= 100 || target > parameters.maxMultiplierCents) {
      throw new RangeError(`auto-cashout target ${target} must satisfy 1.00x < target <= maximum multiplier`);
    }
  }
}

/** Plays one round per seed with the given source and aggregates the statistics. */
export function runSimulation(seeds: Iterable<string>, source: CrashPointSource, parameters: SimulationParameters): SimulationResult {
  validate(parameters);
  const { houseEdge, maxMultiplierCents, targetsCents, tieRule } = parameters;
  const bounds = distributionBounds(maxMultiplierCents);
  const bucketCounts = new Array<number>(bounds.length).fill(0);
  const wins = new Array<number>(targetsCents.length).fill(0);
  // With 'lose', a round wins only if it goes strictly beyond the target, i.e. reaches target + 0.01.
  const winThresholds = targetsCents.map((target) => (tieRule === 'win' ? target : target + 1));
  let rounds = 0;
  let floorCount = 0;
  let minObservedCents = Number.POSITIVE_INFINITY;
  let maxObservedCents = 0;

  for (const seed of seeds) {
    const cents = source.crashPointCents(seed);
    if (!Number.isSafeInteger(cents) || cents < 100 || cents > maxMultiplierCents) {
      throw new RangeError(`source "${source.name}" returned an out-of-range crash point: ${cents} cents (round index ${rounds})`);
    }
    rounds += 1;
    if (cents === 100) {
      floorCount += 1;
    }
    if (cents < minObservedCents) {
      minObservedCents = cents;
    }
    if (cents > maxObservedCents) {
      maxObservedCents = cents;
    }
    for (let index = 0; index < winThresholds.length; index += 1) {
      if (cents >= (winThresholds[index] ?? Number.POSITIVE_INFINITY)) {
        wins[index] = (wins[index] ?? 0) + 1;
      }
    }
    let bucket = bounds.length - 1;
    while (bucket > 0 && cents < (bounds[bucket]?.fromCents ?? 0)) {
      bucket -= 1;
    }
    bucketCounts[bucket] = (bucketCounts[bucket] ?? 0) + 1;
  }
  if (rounds === 0) {
    throw new RangeError('the simulation needs at least one round');
  }

  const reach = (cents: number): number => reachProbability(cents, houseEdge, maxMultiplierCents);

  const targets = targetsCents.map((targetCents, index): TargetResult => {
    const winCount = wins[index] ?? 0;
    const multiplier = targetCents / 100;
    const probabilityInterval = wilsonInterval(winCount, rounds);
    const expectedProbability = reach(winThresholds[index] ?? targetCents);
    const rtpInterval = scaleInterval(probabilityInterval, multiplier);
    const expectedRtp = multiplier * expectedProbability;
    return {
      targetCents,
      wins: winCount,
      winProbability: { observed: winCount / rounds, expected: expectedProbability, ci99: probabilityInterval },
      rtp: {
        observed: (multiplier * winCount) / rounds,
        expected: expectedRtp,
        ci99: rtpInterval,
        ci99HalfWidth: (rtpInterval.high - rtpInterval.low) / 2,
      },
      expectedInsideCi99: intervalContains(rtpInterval, expectedRtp),
    };
  });

  const floorInterval = wilsonInterval(floorCount, rounds);
  const expectedFloorShare = 1 - reach(101);
  const buckets = bounds.map((bound, index): DistributionBucket => {
    const count = bucketCounts[index] ?? 0;
    const expected = bound.toCentsExclusive === null ? reach(bound.fromCents) : reach(bound.fromCents) - reach(bound.toCentsExclusive);
    const label =
      bound.toCentsExclusive === null
        ? `= ${formatCents(bound.fromCents)} (cap)`
        : bound.toCentsExclusive === bound.fromCents + 1
          ? `= ${formatCents(bound.fromCents)}`
          : `${formatCents(bound.fromCents)} to ${formatCents(bound.toCentsExclusive - 1)}`;
    return { label, fromCents: bound.fromCents, toCentsExclusive: bound.toCentsExclusive, count, observed: count / rounds, expected };
  });

  return {
    source: source.name,
    rounds,
    parameters,
    targets,
    floorShare: {
      count: floorCount,
      observed: floorCount / rounds,
      ci99: floorInterval,
      expected: expectedFloorShare,
      expectedInsideCi99: intervalContains(floorInterval, expectedFloorShare),
      formerlyAnnounced: FORMERLY_ANNOUNCED_FLOOR_SHARE,
      formerlyAnnouncedInsideCi99: intervalContains(floorInterval, FORMERLY_ANNOUNCED_FLOOR_SHARE),
    },
    distribution: {
      buckets,
      chiSquare: chiSquareGoodnessOfFit(bucketCounts, buckets.map((bucket) => bucket.expected)),
      minObservedCents,
      maxObservedCents,
    },
  };
}
