/**
 * Injectable crash point sources. The simulator never computes a crash point itself: it asks a
 * source, so the same statistics can be run on the reference oracle and on @shivala/fairness.
 */
import { fairness, houseEdgeToBasisPoints, referenceCrashPointCents, toHouseEdge } from '@shivala/tests';

export interface DrawParameters {
  /** House edge as an exact decimal string, e.g. "0.03". */
  readonly houseEdge: string;
  readonly maxMultiplierCents: number;
  readonly publicSalt: string;
}

export interface CrashPointSource {
  readonly name: string;
  /** Crash point of the round played with this seed, in integer cents. */
  crashPointCents(seed: string): number;
}

export type SourceName = 'reference' | 'fairness';
export const SOURCE_NAMES: readonly SourceName[] = ['reference', 'fairness'];

/** Default source: Seydou's independent reference oracle (@shivala/tests). */
export function createReferenceSource(parameters: DrawParameters): CrashPointSource {
  const houseEdge = toHouseEdge(parameters.houseEdge);
  return {
    name: 'reference',
    crashPointCents: (seed) => referenceCrashPointCents(seed, parameters.publicSalt, houseEdge, parameters.maxMultiplierCents),
  };
}

/**
 * Source backed by `computeCrashPoint` of @shivala/fairness. The house edge is converted once, exactly,
 * to integer basis points; an edge that is not a whole number of basis points is refused.
 */
export function createFairnessSource(parameters: DrawParameters): CrashPointSource {
  const houseEdgeBps = houseEdgeToBasisPoints(parameters.houseEdge);
  return {
    name: 'fairness',
    crashPointCents: (seed) => fairness.computeCrashPoint(seed, parameters.publicSalt, houseEdgeBps, parameters.maxMultiplierCents),
  };
}

export function createSource(name: SourceName, parameters: DrawParameters): CrashPointSource {
  return name === 'reference' ? createReferenceSource(parameters) : createFairnessSource(parameters);
}

/** One round on which two sources disagree. */
export interface CrossCheckMismatch {
  readonly roundIndex: number;
  /** Seed of the round. Simulation seeds are throwaway values, never real ones. */
  readonly seed: string;
  readonly primaryCents: number;
  readonly otherCents: number;
}

export interface CrossCheckSummary {
  readonly primary: string;
  readonly other: string;
  readonly rounds: number;
  readonly mismatches: number;
  readonly firstMismatches: readonly CrossCheckMismatch[];
}

export interface CrossCheckedSource extends CrashPointSource {
  summary(): CrossCheckSummary;
}

const MAX_REPORTED_MISMATCHES = 20;

/**
 * Wraps a source so that every round is also computed by another source. The statistics use the
 * primary source; every disagreement is counted and the first ones are kept with their exact seed.
 */
export function createCrossCheckedSource(primary: CrashPointSource, other: CrashPointSource): CrossCheckedSource {
  let rounds = 0;
  let mismatches = 0;
  const firstMismatches: CrossCheckMismatch[] = [];
  return {
    name: primary.name,
    crashPointCents: (seed) => {
      const primaryCents = primary.crashPointCents(seed);
      const otherCents = other.crashPointCents(seed);
      if (primaryCents !== otherCents) {
        mismatches += 1;
        if (firstMismatches.length < MAX_REPORTED_MISMATCHES) {
          firstMismatches.push({ roundIndex: rounds, seed, primaryCents, otherCents });
        }
      }
      rounds += 1;
      return primaryCents;
    },
    summary: () => ({ primary: primary.name, other: other.name, rounds, mismatches, firstMismatches: [...firstMismatches] }),
  };
}
