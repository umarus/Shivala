/** Deterministic clock and timers for tests: time moves only when `advance` is called. */
export class FakeTime {
  #now: number;
  #sequence = 0;
  #timers: { at: number; order: number; callback: () => void; handle: number }[] = [];

  constructor(startAt = 1_796_200_000_000) {
    this.#now = startAt;
  }

  readonly now = (): number => this.#now;

  readonly setTimeout = (callback: () => void, ms: number): unknown => {
    this.#sequence += 1;
    this.#timers.push({ at: this.#now + Math.max(0, ms), order: this.#sequence, callback, handle: this.#sequence });
    return this.#sequence;
  };

  readonly clearTimeout = (handle: unknown): void => {
    this.#timers = this.#timers.filter((timer) => timer.handle !== handle);
  };

  /** Runs every timer due within `ms`, in time order (ties: first armed first), then stops there. */
  advance(ms: number): void {
    const target = this.#now + ms;
    for (;;) {
      const due = this.#timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at || a.order - b.order)[0];
      if (due === undefined) break;
      this.#timers = this.#timers.filter((timer) => timer !== due);
      this.#now = Math.max(this.#now, due.at);
      due.callback();
    }
    this.#now = target;
  }

  get pending(): number {
    return this.#timers.length;
  }
}
