import { randomUUID } from 'node:crypto';

import type { RoundId } from '@shivala/protocol';

/**
 * Where round identifiers come from (D-062, EC-26): a counter or a random draw that is
 * independent of the seed chain. An identifier is NEVER derived from a seed, from its
 * fingerprint, from the round HMAC or from the crash point. The source is handed nothing
 * about the round, so it cannot derive anything from it.
 */
export interface RoundIdSource {
  next(): RoundId;
}

/** Production source: a version 4 UUID from the platform generator, unrelated to the chain. */
export function createRandomRoundIdSource(): RoundIdSource {
  return Object.freeze({ next: (): RoundId => randomUUID() });
}

/**
 * Deterministic source for tests and simulations: `r-000001`, `r-000002`... A plain counter.
 * Not for production: two engine processes would produce the same identifiers.
 */
export function createSequentialRoundIdSource(prefix = 'r', first = 1): RoundIdSource {
  let counter = first;
  return Object.freeze({
    next: (): RoundId => {
      const id = `${prefix}-${String(counter).padStart(6, '0')}`;
      counter += 1;
      return id;
    },
  });
}
