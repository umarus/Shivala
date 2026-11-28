/**
 * Thrown when a caller passes a malformed argument (bad hex, out-of-range parameter...).
 * It never carries a seed or any secret in its message.
 */
export class FairnessInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FairnessInputError';
  }
}
