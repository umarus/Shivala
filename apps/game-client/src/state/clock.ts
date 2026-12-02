/**
 * Estimate of the server's wall clock (PROTOCOL §2.2). Each `serverTime` received gives one
 * sample `serverTime - local time at reception`, which is the true offset MINUS the network
 * delay of that message. The delay is never negative, so the best estimate is the LARGEST
 * recent sample. A short window lets the estimate follow a drifting local clock.
 *
 * Display only: no money decision ever depends on this clock.
 */
export class ServerClock {
  readonly #localNow: () => number;
  readonly #windowSize: number;
  #samples: number[] = [];
  #offsetMs = 0;

  constructor(localNow: () => number, windowSize = 8) {
    this.#localNow = localNow;
    this.#windowSize = Math.max(1, windowSize);
  }

  /** Records the `serverTime` of a message at the instant it is received. */
  observe(serverTime: number): void {
    this.#samples.push(serverTime - this.#localNow());
    if (this.#samples.length > this.#windowSize) this.#samples.shift();
    this.#offsetMs = Math.max(...this.#samples);
  }

  /** Forgets every sample: a new connection may come with another delay. */
  reset(): void {
    this.#samples = [];
  }

  get synced(): boolean {
    return this.#samples.length > 0;
  }

  get offsetMs(): number {
    return this.#offsetMs;
  }

  /** Estimated server time now, in milliseconds since the Unix epoch. */
  now(): number {
    return this.#localNow() + this.#offsetMs;
  }
}
