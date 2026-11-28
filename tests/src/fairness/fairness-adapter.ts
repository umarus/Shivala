/**
 * Single place where the tests (and the simulator) touch the public API of @shivala/fairness.
 *
 * The package is imported statically: if one of the functions used here is renamed or removed,
 * the type check and every comparison test fail loudly. Nothing is skipped.
 *
 * Unit bridge between the two implementations (docs/FAIRNESS.md §6.1):
 *
 *   oracle (tests/src/fairness/reference.ts)        @shivala/fairness
 *   --------------------------------------------    ------------------------------------------
 *   house edge: exact rational ("0.03" = 3/100)     houseEdgeBps: integer basis points (300)
 *   draw: bigint in [0, 2^52)                       draw: number (safe integer) in [0, 2^52)
 *   cap and result: integer cents                   maxMultiplierCents and result: integer cents
 *
 * The conversion of the house edge is done HERE, in exact integer arithmetic, and deliberately
 * does not call `houseEdgeToBps` of @shivala/fairness: that function is itself under test.
 */
import {
  buildSeedChain,
  computeCrashPoint,
  crashPointFromDraw,
  drawFromHmac,
  drawFromSeed,
  houseEdgeToBps,
  roundHmac,
  seedHash,
  verifyChainLink,
  verifyRound,
  type RoundVerification,
  type RoundVerificationInput,
} from '@shivala/fairness';

import { DRAW_SPACE, toHouseEdge, type HouseEdgeInput } from './reference.js';

/** Number of basis points in 1 (FAIRNESS.md §6.1: 1 bp = 1/10 000). */
export const BASIS_POINTS_PER_UNIT = 10_000n;

/**
 * Exact conversion of a house edge to integer basis points.
 * Throws when the edge is not a whole number of basis points: such an edge cannot be expressed
 * in the API of @shivala/fairness at all, so no comparison is possible for it.
 */
export function houseEdgeToBasisPoints(houseEdge: HouseEdgeInput): number {
  const edge = toHouseEdge(houseEdge);
  const scaled = edge.numerator * BASIS_POINTS_PER_UNIT;
  if (scaled % edge.denominator !== 0n) {
    throw new RangeError(
      `house edge ${edge.numerator}/${edge.denominator} is not a whole number of basis points: not expressible in @shivala/fairness`,
    );
  }
  return Number(scaled / edge.denominator);
}

/** The house edge of the oracle for a given number of basis points, as an exact rational. */
export function basisPointsToHouseEdge(houseEdgeBps: number): HouseEdgeInput {
  if (!Number.isSafeInteger(houseEdgeBps)) {
    throw new RangeError('houseEdgeBps must be a safe integer');
  }
  return { numerator: BigInt(houseEdgeBps), denominator: BASIS_POINTS_PER_UNIT };
}

/** `computeCrashPoint` of @shivala/fairness, called with the oracle's units. Result in integer cents. */
export function fairnessCrashPointCents(
  seed: string,
  publicSalt: string,
  houseEdge: HouseEdgeInput,
  maxMultiplierCents: number,
): number {
  return computeCrashPoint(seed, publicSalt, houseEdgeToBasisPoints(houseEdge), maxMultiplierCents);
}

/** `crashPointFromDraw` of @shivala/fairness, called with the oracle's units. Result in integer cents. */
export function fairnessCrashPointCentsFromDraw(draw: bigint, houseEdge: HouseEdgeInput, maxMultiplierCents: number): number {
  if (draw < 0n || draw >= DRAW_SPACE) {
    throw new RangeError('draw must satisfy 0 <= draw < 2^52');
  }
  // Every draw is below 2^52 < 2^53: the conversion to a JS number is exact.
  return crashPointFromDraw(Number(draw), houseEdgeToBasisPoints(houseEdge), maxMultiplierCents);
}

/** The functions of @shivala/fairness that are compared as they are, under an explicit name. */
export const fairness = {
  buildSeedChain,
  computeCrashPoint,
  crashPointFromDraw,
  drawFromHmac,
  drawFromSeed,
  houseEdgeToBps,
  roundHmac,
  seedHash,
  verifyChainLink,
  verifyRound,
} as const;

export type FairnessRoundVerification = RoundVerification;
export type FairnessRoundVerificationInput = RoundVerificationInput;
