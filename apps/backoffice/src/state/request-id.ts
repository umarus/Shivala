/**
 * `requestId` of a writing request (BACKOFFICE.md §7.3): the API applies a request once per
 * identifier, and answers a replay with the first answer. So the SAME identifier is sent again
 * when the person retries the same thing (a lost answer, a code to type again), and a NEW one as
 * soon as what is sent changes (another reason, another value): otherwise the API would answer
 * `409 REQUEST_ID_CONFLICT`. Identifiers are random UUIDs (122 bits, D-062).
 */
export class RequestIdKeeper {
  #key: string | null = null;
  #id = '';
  readonly #generate: () => string;

  constructor(generate: () => string = () => crypto.randomUUID()) {
    this.#generate = generate;
  }

  /** The identifier for this content (`key`: any stable text of what is sent, without the identifier). */
  idFor(key: string): string {
    if (key !== this.#key) {
      this.#key = key;
      this.#id = this.#generate();
    }
    return this.#id;
  }
}
