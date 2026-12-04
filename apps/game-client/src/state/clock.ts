/**
 * Estimate of the server's wall clock (PROTOCOL §2.2). Each `serverTime` received gives one
 * sample `serverTime - local time at reception`, which is the true offset MINUS the network
 * delay of that message. The delay is never negative, so the best estimate is the LARGEST
 * recent sample. A short window lets the estimate follow a drifting local clock.
 *
 * Display only: no money decision ever depends on this clock.
 *
 * `displayNow()` is the time the screen draws (EC-65). A page whose JavaScript was suspended
 * (a phone putting a tab to sleep, a frozen tab, a very long task) wakes up with messages still
 * waiting to be read: a `round.crashed` among them. Extrapolating the curve to the local clock
 * at that moment would show a multiplier the server may never have reached. So after such a
 * silence the displayed time HOLDS where the screen left it, until a message proves that the
 * waiting ones have been read: one sent after the wake (its `serverTime` is not behind the
 * estimate taken at the wake). A round stopped meanwhile shows its crash point at once: the
 * scene does not need the clock for that. And with no message at all for `STALE_MS` (an evicted
 * page, a dead link), the displayed time stops there.
 */

/** Silence of the page (no frame, no message) beyond which it may have been suspended. */
export const VISIBLE_SILENCE_MS = 300;
/** The same while the page is hidden: no frame is drawn, only messages arrive (one a second). */
export const HIDDEN_SILENCE_MS = 1_500;
/** A message sent at most this long before the wake counts as sent after it. */
export const FRESH_MS = 150;
/** Without any message, the display goes this far beyond the last server time, no further. */
export const STALE_MS = 3_000;
/** A sample this far below the estimate is a late delivery, not a new offset: never kept. */
export const LATE_SAMPLE_MS = 1_000;

export class ServerClock {
  readonly #localNow: () => number;
  readonly #windowSize: number;
  readonly #hidden: () => boolean;
  #samples: number[] = [];
  #offsetMs = 0;
  /** Local time and visibility of the last sign of life of the page (a frame or a message). */
  #lastActivity: number | null = null;
  #hiddenAtLastActivity = false;
  /** Server time estimated at the wake, while the display holds; `null` when it does not. */
  #holdFrom: number | null = null;
  /** The last time `displayNow` gave to the reader that draws the multiplier. */
  #lastShown: number | null = null;
  #everSynced = false;
  /** Latest `serverTime` received. */
  #lastServerTime: number | null = null;

  constructor(localNow: () => number, windowSize = 8, hidden: () => boolean = () => false) {
    this.#localNow = localNow;
    this.#windowSize = Math.max(1, windowSize);
    this.#hidden = hidden;
  }

  /** Records the `serverTime` of a message at the instant it is received. */
  observe(serverTime: number): void {
    const local = this.#localNow();
    this.#activity(local);
    const sample = serverTime - local;
    // The first time of a connection is its `state.sync`: sent after any wake.
    const first = this.#samples.length === 0;
    // A message read late (the page was asleep) says nothing about the offset; kept, it would
    // push the good samples out of the window and pull the clock back.
    if (first || sample >= this.#offsetMs - LATE_SAMPLE_MS) {
      this.#samples.push(sample);
      if (this.#samples.length > this.#windowSize) this.#samples.shift();
      this.#offsetMs = Math.max(...this.#samples);
    }
    if (this.#holdFrom !== null && (first || serverTime >= this.#holdFrom - FRESH_MS)) this.#holdFrom = null;
    this.#everSynced = true;
    this.#lastServerTime = Math.max(this.#lastServerTime ?? serverTime, serverTime);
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

  /** True while the display waits for a message sent after a wake. */
  get holding(): boolean {
    return this.#holdFrom !== null;
  }

  /** Estimated server time now, in milliseconds since the Unix epoch. */
  now(): number {
    return this.#localNow() + this.#offsetMs;
  }

  /**
   * The server time the screen shows, read at every frame: `now()`, except after a silence of
   * the page, where it stays where the screen was until a fresh message arrives. `drawn` is set
   * by the reader that writes the multiplier: the hold keeps exactly what it last drew (the
   * light mode draws one frame in two; another reader may be a frame ahead of the text).
   */
  displayNow(drawn = false): number {
    this.#activity(this.#localNow());
    // A link gone silent (evicted page, dead socket): the curve stops a little after the last news.
    const now = Math.min(this.now(), this.#lastServerTime === null ? Infinity : this.#lastServerTime + STALE_MS);
    if (this.#holdFrom === null) {
      if (drawn) this.#lastShown = now;
      return now;
    }
    return Math.min(now, this.#lastShown ?? this.#holdFrom);
  }

  #activity(local: number): void {
    const hidden = this.#hidden();
    if (this.#lastActivity !== null) {
      const limit = hidden || this.#hiddenAtLastActivity ? HIDDEN_SILENCE_MS : VISIBLE_SILENCE_MS;
      if (local - this.#lastActivity > limit && this.#holdFrom === null && this.#everSynced) this.#holdFrom = local + this.#offsetMs;
    }
    this.#lastActivity = local;
    this.#hiddenAtLastActivity = hidden;
  }
}
