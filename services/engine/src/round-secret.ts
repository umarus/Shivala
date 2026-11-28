/**
 * The outcome of a round, sealed until the round crashes or is voided (SPEC §3).
 *
 * The seed, the crash point and the crash instant live in private fields: they are invisible
 * to `JSON.stringify`, `util.inspect`, `Object.keys`, spreading and `structuredClone`
 * (CONVENTIONS §6: "les objets qui le portent ne sont pas sérialisables par défaut"). Before
 * the reveal, the only thing the rest of the engine can learn is the answer to one question,
 * asked with the real elapsed time of the run: "has the round crashed by now?".
 */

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
  #revealed = false;

  constructor(outcome: RevealedOutcome) {
    this.#outcome = Object.freeze({ ...outcome });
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
