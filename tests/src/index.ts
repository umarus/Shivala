/**
 * Public API of @shivala/tests: the independent reference implementation of the draw (SPEC §4),
 * and the adapter that calls @shivala/fairness with the same units.
 */
export const VERSION = '0.0.0';

export {
  DRAW_BITS,
  DRAW_HEX_CHARS,
  DRAW_SPACE,
  MIN_CRASH_POINT_CENTS,
  countDrawsReaching,
  crashPointCentsFromDraw,
  drawFromDigest,
  hmacSha256Hex,
  isChainLinkValid,
  parseDecimal,
  parseMultiplierToCents,
  rawCentsFromDraw,
  reachProbability,
  referenceCrashPointCents,
  referenceVerifyRound,
  roundDigest,
  seedHash,
  toHouseEdge,
} from './fairness/reference.js';
export type {
  HouseEdgeInput,
  Rational,
  RoundVerification,
  RoundVerificationInput,
} from './fairness/reference.js';
export {
  BASIS_POINTS_PER_UNIT,
  basisPointsToHouseEdge,
  fairness,
  fairnessCrashPointCents,
  fairnessCrashPointCentsFromDraw,
  houseEdgeToBasisPoints,
} from './fairness/fairness-adapter.js';
export type { FairnessRoundVerification, FairnessRoundVerificationInput } from './fairness/fairness-adapter.js';
export { createTestPrng } from './fairness/prng.js';
export type { TestPrng } from './fairness/prng.js';
