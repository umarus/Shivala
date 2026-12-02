/**
 * The single clock module of the engine (docs/CONVENTIONS.md §5).
 *
 * - `monotonicMs` measures the run: durations, multipliers, comparison with the crash instant.
 *   It never goes back and is not affected by a change of the system time.
 * - `wallClockMs` is for display and archive only (`startedAtMs`, `emittedAtMs`...). No
 *   decision of the engine ever reads it.
 *
 * The clock is injected everywhere: tests and simulations use `ManualClock` (`testing/`).
 */
export interface Clock {
  /** Milliseconds on a monotonic clock, fractions included. Only differences are meaningful. */
  monotonicMs(): number;
  /** Wall-clock time, whole milliseconds since the Unix epoch. Display and archive only. */
  wallClockMs(): number;
}

/** The real clock of the process: `performance.now()` for the run, system time for display. */
export function createSystemClock(): Clock {
  return Object.freeze({
    monotonicMs: (): number => performance.now(),
    // The ONLY wall-clock read of the engine (CONVENTIONS §5): display and archive timestamps.
    // eslint-disable-next-line no-restricted-properties -- wall clock for display only, never a duration
    wallClockMs: (): number => Date.now(),
  });
}

/**
 * ISO 8601 text of a wall-clock time (log lines, file headers). Formatting only: the time
 * itself was read from a `Clock`. Kept here so that this file stays the only one of the
 * engine that touches `Date` (CONVENTIONS §5).
 */
export function isoTimestamp(wallClockMs: number): string {
  return new Date(wallClockMs).toISOString();
}
