import { FairnessInputError } from './errors.js';
import type { HashProvider } from './hash.js';
import { bytesToHex, SEED_BYTES, seedToBytes } from './hash.js';
import { pureHashProvider } from './sha256.js';

/**
 * Seed chain, SPEC §4.
 *
 * Indexing (the same as `rounds.chain_index`): the chain holds `length` seeds, numbered
 * 0 .. length-1 in the order they are PLAYED.
 *   seed[length-1] = origin seed (the 256-bit secret supplied by the caller)
 *   seed[i-1]      = SHA-256(seed[i])          for i = length-1 .. 1
 *   commitment     = SHA-256(seed[0])          the first published fingerprint
 * Generation therefore runs from the highest index down, and play from index 0 up.
 *
 * This file is named hash-chain.ts because the repository .gitignore excludes `seed-chain*`.
 */

export interface SeedChainOptions {
  /**
   * Distance between two checkpoints kept in memory. Memory is ceil(length / interval) seeds,
   * and reading one seed costs at most interval - 1 hashes. Defaults to ceil(sqrt(length)).
   */
  readonly checkpointInterval?: number;
  /** Hashing implementation; defaults to the portable one. */
  readonly hash?: HashProvider;
}

export interface ChainSeed {
  readonly index: number;
  /** 64 lowercase hexadecimal characters. */
  readonly seed: string;
}

/** What is safe to print or serialize about a chain. */
export interface SeedChainPublicInfo {
  readonly length: number;
  readonly checkpointInterval: number;
  readonly commitment: string;
}

/**
 * A seed chain held as checkpoints only: never `length` seeds in memory.
 *
 * SECRET: the checkpoints allow every round up to their index to be predicted. An instance
 * lives in memory only; this library performs no input/output. Its private fields are not
 * enumerable and `toJSON()` returns public information only, so an instance that ends up in
 * a log or a JSON message does not leak seeds.
 */
export class SeedChain {
  readonly length: number;
  readonly checkpointInterval: number;
  /** SHA-256(seed[0]): the first fingerprint to publish. */
  readonly commitment: string;

  readonly #hash: HashProvider;
  /** Top seed of each block of `checkpointInterval` indices, 32 bytes each, block 0 first. */
  readonly #checkpoints: Uint8Array;

  constructor(originSeed: string, length: number, options: SeedChainOptions = {}) {
    if (!Number.isSafeInteger(length) || length < 1) {
      throw new FairnessInputError('chain length must be a positive safe integer');
    }
    const interval = options.checkpointInterval ?? Math.ceil(Math.sqrt(length));
    if (!Number.isSafeInteger(interval) || interval < 1) {
      throw new FairnessInputError('checkpointInterval must be a positive safe integer');
    }
    const hash = options.hash ?? pureHashProvider;
    const blockCount = Math.ceil(length / interval);
    const checkpoints = new Uint8Array(blockCount * SEED_BYTES);

    let current = seedToBytes(originSeed);
    for (let index = length - 1; index >= 0; index -= 1) {
      if (index === length - 1 || (index + 1) % interval === 0) {
        checkpoints.set(current, Math.floor(index / interval) * SEED_BYTES);
      }
      current = hash.sha256(current);
    }

    this.length = length;
    this.checkpointInterval = interval;
    this.commitment = bytesToHex(current);
    this.#hash = hash;
    this.#checkpoints = checkpoints;
  }

  #assertIndex(index: number): void {
    if (!Number.isSafeInteger(index) || index < 0 || index >= this.length) {
      throw new FairnessInputError(`chain index must be an integer in [0, ${this.length - 1}]`);
    }
  }

  #blockTopIndex(block: number): number {
    return Math.min((block + 1) * this.checkpointInterval, this.length) - 1;
  }

  #seedBytesAt(index: number): Uint8Array {
    const block = Math.floor(index / this.checkpointInterval);
    let current: Uint8Array = this.#checkpoints.slice(block * SEED_BYTES, (block + 1) * SEED_BYTES);
    for (let i = this.#blockTopIndex(block); i > index; i -= 1) {
      current = this.#hash.sha256(current);
    }
    return current;
  }

  /** Seed of the round at `index` (0 = first round played). At most `checkpointInterval - 1` hashes. */
  seedAt(index: number): string {
    this.#assertIndex(index);
    return bytesToHex(this.#seedBytesAt(index));
  }

  /**
   * Fingerprint to publish before the round at `index` (`seedHash` of `round.betting`):
   * SHA-256(seed[index]), i.e. the commitment for index 0 and seed[index - 1] otherwise.
   */
  seedHashAt(index: number): string {
    this.#assertIndex(index);
    return index === 0 ? this.commitment : bytesToHex(this.#seedBytesAt(index - 1));
  }

  /**
   * Walks the seeds in play order (ascending index, the reverse of generation), from
   * `fromIndex` included to `toIndex` excluded. Holds one block of seeds at a time.
   */
  *seeds(fromIndex = 0, toIndex: number = this.length): Generator<ChainSeed, void, undefined> {
    if (!Number.isSafeInteger(fromIndex) || !Number.isSafeInteger(toIndex) || fromIndex < 0 || toIndex > this.length) {
      throw new FairnessInputError(`chain range must lie within [0, ${this.length}]`);
    }
    let index = fromIndex;
    while (index < toIndex) {
      const block = Math.floor(index / this.checkpointInterval);
      const top = this.#blockTopIndex(block);
      const last = Math.min(top, toIndex - 1);
      // Recompute the block from its checkpoint downwards, then hand it out upwards.
      const blockSeeds: Uint8Array[] = [];
      let current: Uint8Array = this.#checkpoints.slice(block * SEED_BYTES, (block + 1) * SEED_BYTES);
      for (let i = top; i >= index; i -= 1) {
        if (i <= last) {
          blockSeeds.push(current);
        }
        if (i > index) {
          current = this.#hash.sha256(current);
        }
      }
      for (let k = blockSeeds.length - 1; k >= 0; k -= 1) {
        const bytes = blockSeeds[k];
        if (bytes !== undefined) {
          yield { index, seed: bytesToHex(bytes) };
          index += 1;
        }
      }
    }
  }

  /** Public information only: an instance never serializes its seeds. */
  toJSON(): SeedChainPublicInfo {
    return { length: this.length, checkpointInterval: this.checkpointInterval, commitment: this.commitment };
  }
}

/**
 * Builds the chain of `length` seeds that ends with `originSeed` (SPEC §4, preparation step 2).
 * Costs `length` hashes, synchronously: run it once at start-up, off the round loop.
 */
export function buildSeedChain(originSeed: string, length: number, options: SeedChainOptions = {}): SeedChain {
  return new SeedChain(originSeed, length, options);
}

/**
 * A fresh 256-bit origin seed from the platform's cryptographic generator (SPEC §4, step 1).
 * Uses the Web Crypto global, available in Node and in browsers. The value is a secret:
 * the caller is responsible for storing it encrypted, and never in the repository.
 */
export function generateOriginSeed(): string {
  const bytes = new Uint8Array(SEED_BYTES);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}
