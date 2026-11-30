/**
 * The single module of the engine that arms real timers (docs/CONVENTIONS.md §5: time is
 * injected, never read in the logic). The state machine has no timer at all; the assembled
 * engine (`engine-runtime.ts`) needs two, and takes them from here:
 *
 * - a periodic call, to poll the machine at a pace that is a constant of the process;
 * - a pause, between two attempts to read from a connection that failed.
 *
 * Neither is ever armed with a duration that depends on a round (SPEC §3): a timer set for
 * the crash instant would be the crash point, readable from outside.
 */
export interface Scheduler {
  /** Calls `task` every `intervalMs`. Returns the function that stops it. */
  every(intervalMs: number, task: () => void): () => void;
  /** Resolves after `durationMs`. */
  sleep(durationMs: number): Promise<void>;
}

/** The real timers of the process. */
export function createSystemScheduler(): Scheduler {
  return Object.freeze({
    every(intervalMs: number, task: () => void): () => void {
      const timer = setInterval(task, intervalMs);
      return (): void => {
        clearInterval(timer);
      };
    },
    sleep(durationMs: number): Promise<void> {
      return new Promise((resolve) => {
        setTimeout(resolve, durationMs);
      });
    },
  });
}
