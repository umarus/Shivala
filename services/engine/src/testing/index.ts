/**
 * @shivala/engine/testing — deterministic doubles for the tests and simulations of the other
 * workspaces (D-074, D-086 point 5): a manual clock, in-memory output and logger, and the
 * stand-in that closes the rounds as the bets service does. No real time, no Redis.
 *
 * The main entry (`@shivala/engine`) still exports the same names for the workspaces that
 * import them from there; those exports are deprecated and go once the imports have moved.
 */
export { ManualClock } from './manual-clock.js';
export type { LogLine } from './memory.js';
export { MemoryLogger, MemoryOutput, RoomMemoryOutput } from './memory.js';
export type { DriveOptions } from './round-driver.js';
export { driveRounds, RoundCloser } from './round-driver.js';
