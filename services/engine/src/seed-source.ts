import type { SeedChain } from '@shivala/fairness';
import { publicSaltSchema, validate } from '@shivala/protocol';

/**
 * The seed of one round, as the seed source hands it to the state machine. SECRET until the
 * round has crashed or has been voided: the machine seals it at once (`RoundSecret`).
 */
export interface RoundSeed {
  /** Rank of the seed in play order (`rounds.chain_index`), strictly increasing. */
  readonly chainIndex: number;
  /** SHA-256 of `seed`: the fingerprint published when betting opens. */
  readonly seedHash: string;
  readonly seed: string;
}

/**
 * Where the seeds come from. Injected: the state machine does not know whether the chain is
 * a throw-away one (development) or comes from the secret vault (J3-K2).
 *
 * `next()` consumes one seed. The machine calls it when it creates a round, never earlier:
 * the fingerprint of round N+1 is the seed of round N, so nothing about round N+1 may exist
 * before round N has revealed its seed (D-062).
 */
export interface SeedSource {
  /** Public salt of the chain (SPEC §4), exactly as published. */
  readonly publicSalt: string;
  /** The seed of the next round, or `null` when the chain is exhausted. */
  next(): RoundSeed | null;
}

/** A start-up fault: the engine must not start. Carries a stable code, never a secret. */
export class EngineStartupError extends Error {
  readonly code: string;

  constructor(code: string, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'EngineStartupError';
    this.code = code;
  }
}

export interface ChainSeedSourceOptions {
  /** Public salt of the chain. Refused unless it matches `publicSaltSchema` (D-041). */
  readonly publicSalt: string;
  /** Index of the first seed to hand out: the chain cursor plus one (D-030), 0 for a new chain. */
  readonly nextIndex: number;
}

/**
 * Seed source backed by a `SeedChain` of `@shivala/fairness`. Hands the seeds out in play
 * order from `nextIndex`, each one once.
 */
export function createChainSeedSource(chain: SeedChain, options: ChainSeedSourceOptions): SeedSource {
  const salt = validate(publicSaltSchema, options.publicSalt);
  if (!salt.ok) {
    throw new EngineStartupError('INVALID_PUBLIC_SALT', 'the public salt must be 1-256 printable ASCII characters, no space (D-041)');
  }
  const { nextIndex } = options;
  if (!Number.isSafeInteger(nextIndex) || nextIndex < 0 || nextIndex > chain.length) {
    throw new EngineStartupError('INVALID_CHAIN_INDEX', `nextIndex must be an integer in [0, ${String(chain.length)}]`);
  }
  return new ChainSeedSource(chain, salt.value, nextIndex);
}

class ChainSeedSource implements SeedSource {
  readonly publicSalt: string;
  readonly #chain: SeedChain;
  #nextIndex: number;
  #seeds: Generator<{ readonly index: number; readonly seed: string }, void, undefined> | null = null;
  /** Seed handed out last. Its round is over before the next call (D-062), so it is public by then. */
  #previousSeed: string | null = null;

  constructor(chain: SeedChain, publicSalt: string, nextIndex: number) {
    this.publicSalt = publicSalt;
    this.#chain = chain;
    this.#nextIndex = nextIndex;
  }

  next(): RoundSeed | null {
    const chainIndex = this.#nextIndex;
    if (chainIndex >= this.#chain.length) {
      return null;
    }
    this.#seeds ??= this.#chain.seeds(chainIndex);
    const step = this.#seeds.next();
    if (step.done === true || step.value.index !== chainIndex) {
      return null;
    }
    // seedHash of round i is SHA-256(seed[i]) = seed[i-1] (or the commitment for i = 0).
    const seedHash = this.#previousSeed ?? this.#chain.seedHashAt(chainIndex);
    this.#previousSeed = step.value.seed;
    this.#nextIndex = chainIndex + 1;
    return { chainIndex, seedHash, seed: step.value.seed };
  }

  /** Public information only: the source never serialises a seed. */
  toJSON(): { readonly publicSalt: string; readonly nextIndex: number } {
    return { publicSalt: this.publicSalt, nextIndex: this.#nextIndex };
  }
}
