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

// J1-S2: tools to check the contracts from the outside, reused by the integration tests of the
// next milestones (run-time secrecy oracle, schema walker).
export { auditServerMessages } from './contracts/secrecy-monitor.js';
export type {
  ObservedMessage,
  SecrecyAuditOptions,
  SecrecyRule,
  SecrecyViolation,
} from './contracts/secrecy-monitor.js';
export { OUTCOME_WORDS, describeLeaves, outcomeWordsIn, walkSchema, wordsOf } from './contracts/schema-walk.js';
export type { LeafType, SchemaFinding, SchemaLeaf, SchemaWalk } from './contracts/schema-walk.js';
