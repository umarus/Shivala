/** Public API of @shivala/simulation: RTP simulation over an injectable crash point source. */
export const VERSION = '0.0.0';

export { DEFAULT_MAX_MULTIPLIER, DEFAULT_PUBLIC_SALT, USAGE, parseCliOptions } from './cli-options.js';
export type { CliOptions } from './cli-options.js';
export { formatJsonReport, formatTextReport } from './report.js';
export type { RunMetadata } from './report.js';
export { createTerminalSeed, ephemeralSeedChain } from './seed-chain.js';
export { FORMERLY_ANNOUNCED_FLOOR_SHARE, distributionBounds, runSimulation } from './simulate.js';
export type {
  DistributionBucket,
  FloorShareResult,
  SimulationParameters,
  SimulationResult,
  TargetResult,
  TieRule,
} from './simulate.js';
export { SOURCE_NAMES, createCrossCheckedSource, createFairnessSource, createReferenceSource, createSource } from './sources.js';
export type {
  CrashPointSource,
  CrossCheckMismatch,
  CrossCheckSummary,
  CrossCheckedSource,
  DrawParameters,
  SourceName,
} from './sources.js';
export { Z_99, chiSquareGoodnessOfFit, intervalContains, normalCdf, scaleInterval, wilsonInterval } from './stats.js';
export type { ChiSquareResult, Interval } from './stats.js';
