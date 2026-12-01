import type { Clock } from '../clock.js';

/**
 * A clock moved by hand, for tests and simulations: no real waiting, fully deterministic.
 * The wall clock follows the monotonic one from a fixed, fictitious origin.
 */
export class ManualClock implements Clock {
  #monotonicMs: number;
  readonly #wallOriginMs: number;

  constructor(options: { readonly startMs?: number; readonly wallOriginMs?: number } = {}) {
    this.#monotonicMs = options.startMs ?? 0;
    // 2030-01-01T00:00:00Z, fictitious.
    this.#wallOriginMs = options.wallOriginMs ?? 1_893_456_000_000;
  }

  monotonicMs(): number {
    return this.#monotonicMs;
  }

  wallClockMs(): number {
    return this.#wallOriginMs + Math.round(this.#monotonicMs);
  }

  /** Moves the clock forward by `deltaMs` (fractions allowed). */
  advance(deltaMs: number): void {
    if (!Number.isFinite(deltaMs) || deltaMs < 0) {
      throw new Error('ManualClock.advance: deltaMs must be a finite number >= 0');
    }
    this.#monotonicMs += deltaMs;
  }

  /** Moves the clock forward to `instantMs`. */
  advanceTo(instantMs: number): void {
    this.advance(instantMs - this.#monotonicMs);
  }
}
