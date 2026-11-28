/**
 * Single place where the tests (and the simulator) touch the public API of @shivala/fairness.
 *
 * The package is loaded dynamically and inspected at run time, so that everything depending on it
 * is skipped cleanly while the package is still a skeleton, and switches on by itself, without
 * any rewrite, as soon as the functions below are exported from its src/index.ts.
 *
 * Expected exports (PLAN J1-K1):
 *
 *   computeCrashPoint(seed: string, publicSalt: string, houseEdge: number, maxMultiplierCents: number): number
 *     - seed: 64 lowercase hex characters (256 bits);
 *     - publicSalt: the public salt as a string;
 *     - houseEdge: fraction, e.g. 0.03;
 *     - maxMultiplierCents: integer cents, e.g. 100000 for 1000.00x;
 *     - returns the crash point in integer cents (237 for 2.37x).
 *
 * Optional exports, compared when present:
 *
 *   hashSeed(seed: string): string
 *     - the published hash of a seed, 64 lowercase hex characters.
 *   computeCrashPointFromHash(hashHex: string, houseEdge: number, maxMultiplierCents: number): number
 *     - the same computation starting from the HMAC digest (64 hex characters); it is the only way
 *       to test U = 0, U maximal and draws lying exactly on a cent boundary.
 */
export type FairnessComputeCrashPoint = (
  seed: string,
  publicSalt: string,
  houseEdge: number,
  maxMultiplierCents: number,
) => unknown;
export type FairnessHashSeed = (seed: string) => unknown;
export type FairnessComputeCrashPointFromHash = (
  hashHex: string,
  houseEdge: number,
  maxMultiplierCents: number,
) => unknown;

export interface FairnessApi {
  readonly computeCrashPoint: FairnessComputeCrashPoint | undefined;
  readonly hashSeed: FairnessHashSeed | undefined;
  readonly computeCrashPointFromHash: FairnessComputeCrashPointFromHash | undefined;
}

function isFunction<T extends (...args: never[]) => unknown>(value: unknown): value is T {
  return typeof value === 'function';
}

function pickFunction<T extends (...args: never[]) => unknown>(
  exportsByName: Readonly<Record<string, unknown>>,
  name: string,
): T | undefined {
  const candidate = exportsByName[name];
  return isFunction<T>(candidate) ? candidate : undefined;
}

/** Inspects a module namespace (already loaded) for the expected functions. */
export function readFairnessApi(exportsByName: Readonly<Record<string, unknown>>): FairnessApi {
  return {
    computeCrashPoint: pickFunction<FairnessComputeCrashPoint>(exportsByName, 'computeCrashPoint'),
    hashSeed: pickFunction<FairnessHashSeed>(exportsByName, 'hashSeed'),
    computeCrashPointFromHash: pickFunction<FairnessComputeCrashPointFromHash>(
      exportsByName,
      'computeCrashPointFromHash',
    ),
  };
}

/** Loads @shivala/fairness and returns whichever expected functions it exports today. */
export async function loadFairnessApi(): Promise<FairnessApi> {
  const namespace: Readonly<Record<string, unknown>> = { ...(await import('@shivala/fairness')) };
  return readFairnessApi(namespace);
}
