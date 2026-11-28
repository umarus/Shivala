/**
 * Throwaway seed chain for simulations (SPEC §4): each seed is the SHA-256 of the next one.
 * The chain lives in memory only; nothing is ever written to disk and no seed is printed.
 */
import { createHash, randomBytes } from 'node:crypto';

const SEED_BYTES = 32;

/** Terminal seed of a throwaway chain: random, or derived from a public label for reproducible runs. */
export function createTerminalSeed(label?: string): Buffer {
  if (label === undefined) {
    return randomBytes(SEED_BYTES);
  }
  return createHash('sha256').update(`shivala-simulation-chain:${label}`, 'utf8').digest();
}

/**
 * Yields `length` chained seeds as 64 lowercase hex characters, in generation order:
 * the terminal seed first, then SHA-256 of the previous one, and so on. A game consumes the chain
 * in the reverse order; aggregate statistics do not depend on the order, so the simulator streams
 * the chain in generation order and keeps a single seed in memory.
 */
export function* ephemeralSeedChain(length: number, terminalSeed: Buffer): Generator<string, void, void> {
  if (!Number.isSafeInteger(length) || length < 0) {
    throw new RangeError('chain length must be a non-negative safe integer');
  }
  if (terminalSeed.length !== SEED_BYTES) {
    throw new RangeError('the terminal seed must be 32 bytes');
  }
  let current = terminalSeed;
  for (let index = 0; index < length; index += 1) {
    yield current.toString('hex');
    current = createHash('sha256').update(current).digest();
  }
}
