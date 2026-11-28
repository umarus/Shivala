/**
 * @shivala/fairness — public API. Everything exported here is pure and runs unchanged in
 * Node and in a browser: no `node:` import, no file or network access.
 * The `node:crypto`-backed hash provider lives in the separate entry `@shivala/fairness/node`.
 * Documentation: README.md of this package and docs/FAIRNESS.md.
 */

/** Package version marker. */
export const VERSION = '0.0.0';

export { FairnessInputError } from './errors.js';

export type { HashProvider } from './hash.js';
export { bytesToHex, hexToBytes, SEED_BYTES, SEED_HEX_LENGTH } from './hash.js';
export { hmacSha256, pureHashProvider, sha256 } from './sha256.js';

export {
  BASIS_POINTS_SCALE,
  CENTS_PER_UNIT,
  computeCrashPoint,
  crashPointFromDraw,
  DRAW_BITS,
  DRAW_HEX_LENGTH,
  DRAW_RANGE,
  drawFromHmac,
  drawFromSeed,
  formatMultiplierCents,
  houseEdgeToBps,
  MIN_CRASH_POINT_CENTS,
  roundHmac,
  seedHash,
} from './crash-point.js';

export type { RoundVerdict, RoundVerification, RoundVerificationInput } from './verify-round.js';
export { ROUND_VERDICTS, verifyChainLink, verifyRound } from './verify-round.js';

export type { ChainSeed, SeedChainOptions, SeedChainPublicInfo } from './hash-chain.js';
export { buildSeedChain, generateOriginSeed, SeedChain } from './hash-chain.js';

export type { MultiplierRounding } from './multiplier-curve.js';
export {
  DEFAULT_MULTIPLIER_ROUNDING,
  elapsedMsToReach,
  multiplierAt,
  multiplierCentsAt,
} from './multiplier-curve.js';

export type { ChainRoundVector, ChainVector, CrashPointVector, DrawVector } from './vectors.js';
export { parseChainVector, parseCrashPointVectors, parseDrawVectors } from './vectors.js';
