/**
 * Alternative, equally "honest" readings of docs/SPEC.md §4 that differ from the reference oracle.
 *
 * They are NOT the oracle. They exist for two reasons:
 *  1. to prove with concrete inputs that the specification is under-specified
 *     (see docs/TEST-REPORT.md, "Écarts");
 *  2. to turn a comparison failure against @shivala/fairness into a diagnosis
 *     ("the other implementation hashes the hex text of the seed", "it uses floating point", ...).
 */
import { createHmac } from 'node:crypto';

import {
  DRAW_HEX_CHARS,
  MIN_CRASH_POINT_CENTS,
  crashPointCentsFromDraw,
  type HouseEdgeInput,
} from './reference.js';

/** How the seed is turned into the HMAC key. */
export type SeedKeyEncoding = 'raw-bytes' | 'hex-text';
/** How the public salt is turned into the HMAC message. */
export type SaltEncoding = 'utf8-text' | 'hex-decoded';
/**
 * Arithmetic after the draw:
 *  - exact: the oracle;
 *  - float-ratio-times-100: floor(((1 - edge) / (1 - U)) * 100) in IEEE-754 doubles;
 *  - float-100-times-ratio: floor((100 * (1 - edge)) / (1 - U)) in IEEE-754 doubles.
 */
export type Arithmetic = 'exact' | 'float-ratio-times-100' | 'float-100-times-ratio';
/** Unit in which the other implementation reads its cap argument. */
export type CapUnit = 'cents' | 'multiplier';

export interface Interpretation {
  readonly seedKey: SeedKeyEncoding;
  readonly salt: SaltEncoding;
  readonly arithmetic: Arithmetic;
  readonly capUnit: CapUnit;
}

export const ORACLE_INTERPRETATION: Interpretation = {
  seedKey: 'raw-bytes',
  salt: 'utf8-text',
  arithmetic: 'exact',
  capUnit: 'cents',
};

const SEED_KEY_ENCODINGS: readonly SeedKeyEncoding[] = ['raw-bytes', 'hex-text'];
const SALT_ENCODINGS: readonly SaltEncoding[] = ['utf8-text', 'hex-decoded'];
const ARITHMETICS: readonly Arithmetic[] = ['exact', 'float-ratio-times-100', 'float-100-times-ratio'];
const CAP_UNITS: readonly CapUnit[] = ['cents', 'multiplier'];

export const ALL_INTERPRETATIONS: readonly Interpretation[] = SEED_KEY_ENCODINGS.flatMap((seedKey) =>
  SALT_ENCODINGS.flatMap((salt) =>
    ARITHMETICS.flatMap((arithmetic) =>
      CAP_UNITS.map((capUnit) => ({ seedKey, salt, arithmetic, capUnit })),
    ),
  ),
);

/** Crash point in cents for a draw, in doubles; undefined when the float path is not finite. */
export function floatCrashPointCentsFromDraw(
  draw: bigint,
  houseEdge: number,
  maxMultiplierCents: number,
  arithmetic: Exclude<Arithmetic, 'exact'>,
): number {
  const u = Number(draw) / 2 ** 52;
  const cents =
    arithmetic === 'float-ratio-times-100'
      ? Math.floor(((1 - houseEdge) / (1 - u)) * 100)
      : Math.floor((100 * (1 - houseEdge)) / (1 - u));
  return Math.min(Math.max(MIN_CRASH_POINT_CENTS, cents), maxMultiplierCents);
}

/**
 * Crash point in cents under a given reading of the specification.
 * Returns undefined when the reading cannot apply to the input (e.g. a salt that is not hex).
 */
export function crashPointCentsUnder(
  interpretation: Interpretation,
  seed: string,
  publicSalt: string,
  houseEdge: number,
  maxMultiplierCents: number,
): number | undefined {
  const key = interpretation.seedKey === 'raw-bytes' ? Buffer.from(seed, 'hex') : Buffer.from(seed, 'utf8');
  let message: Buffer;
  if (interpretation.salt === 'utf8-text') {
    message = Buffer.from(publicSalt, 'utf8');
  } else {
    if (!/^(?:[0-9a-fA-F]{2})+$/.test(publicSalt)) {
      return undefined;
    }
    message = Buffer.from(publicSalt, 'hex');
  }
  const digest = createHmac('sha256', key).update(message).digest('hex');
  const draw = BigInt(`0x${digest.slice(0, DRAW_HEX_CHARS)}`);
  const cap = interpretation.capUnit === 'cents' ? maxMultiplierCents : maxMultiplierCents * 100;
  if (interpretation.arithmetic === 'exact') {
    const exactEdge: HouseEdgeInput = houseEdge;
    return crashPointCentsFromDraw(draw, exactEdge, cap);
  }
  return floatCrashPointCentsFromDraw(draw, houseEdge, cap, interpretation.arithmetic);
}

export interface ObservedResult {
  readonly seed: string;
  readonly publicSalt: string;
  readonly houseEdge: number;
  readonly maxMultiplierCents: number;
  /** What the implementation under test returned. */
  readonly actual: unknown;
}

function describeMatching(matching: readonly Interpretation[]): string {
  const values = <K extends keyof Interpretation>(key: K): string =>
    [...new Set(matching.map((interpretation) => interpretation[key]))].join('|');
  return `seedKey=${values('seedKey')}; salt=${values('salt')}; arithmetic=${values('arithmetic')}; capUnit=${values('capUnit')}`;
}

/**
 * Names the readings of the specification (if any) that reproduce every observed result.
 * Used to make a comparison failure actionable; the verdict of the comparison is unaffected.
 */
export function diagnoseObservedResults(observations: readonly ObservedResult[]): string {
  if (observations.length === 0) {
    return 'no observation to diagnose';
  }
  const matching = ALL_INTERPRETATIONS.filter((interpretation) =>
    observations.every((observation) => {
      const expected = crashPointCentsUnder(
        interpretation,
        observation.seed,
        observation.publicSalt,
        observation.houseEdge,
        observation.maxMultiplierCents,
      );
      return (
        expected !== undefined &&
        (observation.actual === expected ||
          // The other implementation may return a multiplier (2.37) instead of cents (237).
          (typeof observation.actual === 'number' && Math.round(observation.actual * 100) === expected))
      );
    }),
  );
  if (matching.length === 0) {
    return 'no known alternative reading of SPEC §4 reproduces these results';
  }
  return `readings of SPEC §4 that reproduce these results (several values = not discriminated by these samples): ${describeMatching(matching)}`;
}
