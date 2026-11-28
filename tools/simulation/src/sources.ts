/**
 * Injectable crash point sources. The simulator never computes a crash point itself: it asks a
 * source, so the same statistics can be run on the reference oracle and on @shivala/fairness.
 */
import { loadFairnessApi, referenceCrashPointCents, toHouseEdge } from '@shivala/tests';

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

/** Source backed by @shivala/fairness `computeCrashPoint`; fails clearly while it is not exported. */
export async function createFairnessSource(parameters: DrawParameters): Promise<CrashPointSource> {
  const { computeCrashPoint } = await loadFairnessApi();
  if (computeCrashPoint === undefined) {
    throw new Error(
      '@shivala/fairness does not export computeCrashPoint(seed, publicSalt, houseEdge, maxMultiplierCents) yet; use --source reference',
    );
  }
  const houseEdge = Number(parameters.houseEdge);
  return {
    name: 'fairness',
    crashPointCents: (seed) => {
      const result = computeCrashPoint(seed, parameters.publicSalt, houseEdge, parameters.maxMultiplierCents);
      if (typeof result !== 'number' || !Number.isSafeInteger(result)) {
        throw new TypeError(`@shivala/fairness computeCrashPoint returned a non-integer value: ${String(result)}`);
      }
      return result;
    },
  };
}

export async function createSource(name: SourceName, parameters: DrawParameters): Promise<CrashPointSource> {
  return name === 'reference' ? createReferenceSource(parameters) : createFairnessSource(parameters);
}
