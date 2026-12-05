/**
 * @shivala/engine — public API. Round state machine (J2-K1), cashout arbitration (J2-K2),
 * Redis adapters (J2-K3), active engine and standby (J3-K1), process and measures (J3-K2). Documentation: README.md of this workspace.
 *
 * The objects that hold the outcome of a round (`Round`, `RoundSecret`, `drawRound`) are NOT
 * exported: nothing outside this workspace can hold one, let alone question it (SPEC §3).
 */

/** Package version marker. */
export const VERSION = '0.2.0';

export type { Clock } from './clock.js';
export { createSystemClock } from './clock.js';

export type { Scheduler } from './scheduler.js';
export { createSystemScheduler } from './scheduler.js';

export type { EngineLogger, LogContext } from './logger.js';
export { silentLogger } from './logger.js';

export type { RoundIdSource } from './round-ids.js';
export { createRandomRoundIdSource, createSequentialRoundIdSource } from './round-ids.js';

export type { ChainSeedSourceOptions, RoundSeed, SeedSource } from './seed-source.js';
export { createChainSeedSource, EngineStartupError } from './seed-source.js';

export type { AnyEngineInput, AnyEngineOutput, EngineInput, EngineOutput, OutputSink, RoomEngineInput, RoomEngineOutput } from './output.js';

// The room of the engine and its contract (J6-K1).
export type { EngineContractMode, EngineRedisNames, EngineRoom, RoomEngineServerMessage, RoomPlayState } from './room.js';
export { engineRoom, SINGLE_OPERATOR_ROOM } from './room.js';
export { assertValidOutput, EngineInvariantError } from './output.js';

export type { HaltCode, MachinePhase, MachineStatus, RoundMachineDeps, RoundMachineOptions } from './round-machine.js';
export { RoundMachine } from './round-machine.js';

// Redis adapters and assembled engine (J2-K3).
export type { EngineRuntimeOptions, RuntimeStopReason } from './engine-runtime.js';
export { createEngineRuntime, EngineRuntime } from './engine-runtime.js';
// Active engine and standby (J3-K1).
export type { CandidateRole, CandidateStopReason, EngineCandidateOptions } from './engine-candidate.js';
export { createEngineCandidate, EngineCandidate } from './engine-candidate.js';
export { ENGINE_ACTIVE_LOCK_KEY } from './redis/active-lock.js';
export { connectEngineRedis, ENGINE_CONNECTION_NAME } from './redis/connection.js';
export type { WriterFailure } from './redis/engine-writer.js';
export type { StartupPosition } from './redis/startup.js';
export type { InterruptedRound } from './interrupted-round.js';
export { ENGINE_CONSUMER_GROUP, ENGINE_CONSUMER_NAME, STREAM_PAYLOAD_FIELD } from './redis/scripts.js';

// Measures and process (J3-K2). The executable is `process/main.ts` (`npm run start`).
export type { DurationSummary, RuntimeMetrics } from './metrics.js';
export type { ConfigRefusal, EngineProcessConfig, StopMode } from './process/config.js';
export { ENGINE_ENV_VARIABLES, readEngineProcessConfig } from './process/config.js';
export type { EngineProcess, EngineProcessDeps } from './process/engine-process.js';
export { EXIT_CODES, runEngineProcess } from './process/engine-process.js';
export type { SeedVault } from './process/seed-chain-store.js';

/**
 * Test support: deterministic doubles for tests and simulations (J2-S1, J2-S2). No real time.
 *
 * @deprecated Import them from `@shivala/engine/testing` (D-074, D-086 point 5). These five
 * exports stay here until the bets service, the tests and the simulation have moved theirs.
 */
export { ManualClock } from './testing/manual-clock.js';
export type { LogLine } from './testing/memory.js';
export { MemoryLogger, MemoryOutput } from './testing/memory.js';
export type { DriveOptions } from './testing/round-driver.js';
export { driveRounds, RoundCloser } from './testing/round-driver.js';
