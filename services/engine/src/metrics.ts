/**
 * Measures of the engine (PLAN J3-K2; D-086 point 1, D-080). Counters and durations only:
 * nothing here ever holds an identifier, a seed or a multiplier. The process reports them at a
 * constant pace (`process/engine-process.ts`); nothing is reported at an instant of a round.
 */

/** Summary of a set of durations, in milliseconds. `null` fields when nothing was measured. */
export interface DurationSummary {
  readonly count: number;
  readonly p50Ms: number | null;
  readonly p99Ms: number | null;
  readonly maxMs: number | null;
}

const DEFAULT_SAMPLE_CAPACITY = 4_096;

/**
 * Durations of one kind since the last `drain()`. Count and maximum are exact; the centiles
 * are those of the most recent `capacity` samples (a ring: bounded memory whatever the load).
 */
export class DurationStats {
  readonly #samples: Float64Array;
  #written = 0;
  #count = 0;
  #max = 0;

  constructor(capacity: number = DEFAULT_SAMPLE_CAPACITY) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) {
      throw new Error('the capacity of DurationStats must be an integer >= 1');
    }
    this.#samples = new Float64Array(capacity);
  }

  record(durationMs: number): void {
    if (!Number.isFinite(durationMs)) {
      return;
    }
    const value = Math.max(0, durationMs);
    this.#samples[this.#written % this.#samples.length] = value;
    this.#written += 1;
    this.#count += 1;
    if (value > this.#max) {
      this.#max = value;
    }
  }

  /** The summary since the last call, and a fresh start. */
  drain(): DurationSummary {
    const kept = Math.min(this.#written, this.#samples.length);
    const sorted = Array.from(this.#samples.subarray(0, kept)).sort((a, b) => a - b);
    const centile = (fraction: number): number | null => {
      if (sorted.length === 0) return null;
      const value = sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)];
      return value === undefined ? null : round3(value);
    };
    const summary: DurationSummary = { count: this.#count, p50Ms: centile(0.5), p99Ms: centile(0.99), maxMs: this.#count === 0 ? null : round3(this.#max) };
    this.#written = 0;
    this.#count = 0;
    this.#max = 0;
    return summary;
  }
}

function round3(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

/**
 * What the assembled engine measures about itself, since the last call (D-086 point 1):
 *
 * - `tick`: duration of one polling turn of the machine (criterion: 99th centile <= 5 ms);
 * - `cashoutDecision`: time between the arrival in this process of the reply of Redis that
 *   carries a cashout request and the end of its arbitration (criterion: never above 50 ms);
 * - `rejectedEntries`: stream entries that are not a valid message of their stream, by stream,
 *   acknowledged and dropped (D-080). Cumulative since the start of the engine.
 */
export interface RuntimeMetrics {
  readonly tick: DurationSummary;
  readonly cashoutDecision: DurationSummary;
  readonly rejectedEntries: { readonly BETS: number; readonly COMMANDS: number };
}
