/**
 * @shivala/engine — public API. Round state machine (J2-K1); the cashout arbitration (J2-K2)
 * and the Redis adapters (J2-K3) come next. Documentation: README.md of this workspace.
 *
 * The objects that hold the outcome of a round (`Round`, `RoundSecret`, `drawRound`) are NOT
 * exported: nothing outside this workspace can hold one, let alone question it (SPEC §3).
 */

/** Package version marker. */
export const VERSION = '0.0.0';

export type { Clock } from './clock.js';
export { createSystemClock } from './clock.js';

export type { EngineLogger, LogContext } from './logger.js';
export { silentLogger } from './logger.js';

export type { RoundIdSource } from './round-ids.js';
export { createRandomRoundIdSource, createSequentialRoundIdSource } from './round-ids.js';

export type { ChainSeedSourceOptions, RoundSeed, SeedSource } from './seed-source.js';
export { createChainSeedSource, EngineStartupError } from './seed-source.js';

export type { EngineInput, EngineOutput, OutputSink } from './output.js';
export { assertValidOutput, EngineInvariantError } from './output.js';

export type { HaltCode, MachinePhase, MachineStatus, RoundMachineDeps, RoundMachineOptions } from './round-machine.js';
export { RoundMachine } from './round-machine.js';

// Test support: deterministic doubles for tests and simulations (J2-S1, J2-S2). No real time.
export { ManualClock } from './testing/manual-clock.js';
export type { LogLine } from './testing/memory.js';
export { MemoryLogger, MemoryOutput } from './testing/memory.js';
export type { DriveOptions } from './testing/round-driver.js';
export { driveRounds, RoundCloser } from './testing/round-driver.js';
