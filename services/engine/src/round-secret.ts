import { elapsedMsToReach, multiplierCentsAt } from '@shivala/fairness';

/**
 * The outcome of a round, sealed until the round crashes or is voided (SPEC §3).
 *
 * The seed, the crash point and the crash instant live in private fields: they are invisible
 * to `JSON.stringify`, `util.inspect`, `Object.keys`, spreading and `structuredClone`
 * (CONVENTIONS §6: "les objets qui le portent ne sont pas sérialisables par défaut"). Before
 * the reveal, the only thing the rest of the engine can learn is the answer to one question,
 * asked with the real elapsed time of the run: "has the round crashed by now?".
 *
 * The cashout arbitration (J2-K2) adds two questions, both asked with the real elapsed time as
 * well, and both answered with what any player watching the run already sees at that instant:
 * `cashoutCentsAt` (the multiplier of the curve now, while the round is still running) and
 * `reachesThreshold` (the curve has passed this multiplier and the round was still running
 * when it did). Neither can be used to learn anything about an instant that has not come.
 *
 * Every cashout decision of the engine takes its multiplier from one of these two methods:
 * THE SEAL ITSELF never answers with a multiplier above the crash point. That is the
 * structural half of "a cashout never exceeds the crash point"; the other half is the
 * property test of `cashout-arbitration.property.test.ts`.
 */

/** Crash point of a round in which every bet is lost: 1.00x (R-4, D-022). */
const INSTANT_CRASH_CENTS = 100;

/** What a round reveals when it ends. */
export interface RevealedOutcome {
  /** Seed of the round, 64 lowercase hexadecimal characters. */
  readonly seed: string;
  /** Crash point in integer hundredths (100 = 1.00x). */
  readonly crashPointCents: number;
  /**
   * Duration of the run up to the crash instant, in milliseconds on the engine's monotonic
   * clock: the inverse of the curve at the crash point (`elapsedMsToReach`).
   */
  readonly crashElapsedMs: number;
}

const SEALED_LABEL = '[RoundSecret sealed]';
const INSPECT_CUSTOM = Symbol.for('nodejs.util.inspect.custom');

export class RoundSecret {
  readonly #outcome: RevealedOutcome;
  readonly #growthRatePerMs: number;
  #revealed = false;

  /**
   * @param growthRatePerMs growth rate of the curve of this round (public: `publicConfig`),
   *   the one `outcome.crashElapsedMs` was computed with.
   */
  constructor(outcome: RevealedOutcome, growthRatePerMs: number) {
    this.#outcome = Object.freeze({ ...outcome });
    this.#growthRatePerMs = growthRatePerMs;
    Object.freeze(this);
  }

  /** `true` once `reveal()` has been called: the outcome is public from then on. */
  get revealed(): boolean {
    return this.#revealed;
  }

  /**
   * Whether the crash instant is reached `elapsedMs` after the start of the run. The crash
   * instant itself belongs to the crash: a cashout received exactly then is too late (SPEC §8).
   */
  hasCrashedBy(elapsedMs: number): boolean {
    return elapsedMs >= this.#outcome.crashElapsedMs;
  }

  /**
   * Multiplier of a MANUAL cashout received `elapsedMs` after the start of the run, in integer
   * hundredths rounded down (R-3, D-021), or `null` when the crash instant is reached: the
   * request is too late (SPEC §8).
   *
   * The value is the curve at `elapsedMs`, which is public while the round runs. It is bounded
   * by the crash point: the curve is computed in floating point (FAIRNESS §7), and whatever a
   * rounding could do just before the crash instant, the answer is never above the crash
   * point. (In practice the bound never binds: `round-secret.test.ts` checks it.)
   */
  cashoutCentsAt(elapsedMs: number): number | null {
    if (this.hasCrashedBy(elapsedMs)) {
      return null;
    }
    return Math.min(multiplierCentsAt(elapsedMs, this.#growthRatePerMs), this.#outcome.crashPointCents);
  }

  /**
   * Whether a cashout at the threshold `thresholdCents` (auto-cashout target, forced cashout)
   * is won, asked `elapsedMs` after the start of the run: the curve has reached the threshold
   * by now AND the crash point is at least the threshold (R-2, D-020: a target equal to the
   * crash point is won). In a round at 1.00x nothing is won (R-4, D-022).
   *
   * Asked before the curve reaches the threshold, the answer is `false` whatever the crash
   * point: the question cannot be used to look ahead. Once the curve has reached it, `true`
   * says "the round was still running at that multiplier", which every player sees; `false`
   * says the round crashed below it, and by then the crash instant is in the past.
   */
  reachesThreshold(thresholdCents: number, elapsedMs: number): boolean {
    const { crashPointCents } = this.#outcome;
    if (crashPointCents <= INSTANT_CRASH_CENTS || thresholdCents > crashPointCents) {
      return false;
    }
    return elapsedMs >= elapsedMsToReach(thresholdCents, this.#growthRatePerMs);
  }

  /**
   * Opens the seal. Called by the state machine at the crash instant or when the round is
   * voided, and at no other moment: whatever is built from the result is public.
   */
  reveal(): RevealedOutcome {
    this.#revealed = true;
    return this.#outcome;
  }

  toJSON(): string {
    return SEALED_LABEL;
  }

  toString(): string {
    return SEALED_LABEL;
  }

  [INSPECT_CUSTOM](): string {
    return SEALED_LABEL;
  }
}
