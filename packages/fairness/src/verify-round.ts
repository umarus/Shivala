import { computeCrashPoint, seedHash } from './crash-point.js';
import { FairnessInputError } from './errors.js';
import type { HashProvider } from './hash.js';
import { bytesToHex, seedToBytes } from './hash.js';
import { pureHashProvider } from './sha256.js';

/** What a player knows once a round is over. */
export interface RoundVerificationInput {
  /** Seed revealed at the crash (`round.crashed`), 64 hexadecimal characters. */
  readonly seed: string;
  /**
   * Seed revealed by the previous round, which is also the fingerprint published before
   * this round (`seedHash` of `round.betting`). For the very first round of a chain, this
   * is the first published fingerprint.
   */
  readonly previousSeed: string;
  /** Public salt, as the exact published character string. */
  readonly publicSalt: string;
  /** House edge in basis points (300 = 3 %). */
  readonly houseEdgeBps: number;
  /** Maximum multiplier in hundredths. */
  readonly maxMultiplierCents: number;
  /** Crash point announced by the operator, in hundredths. Omit to only recompute it. */
  readonly claimedCrashPointCents?: number;
}

export interface RoundVerification {
  /** True when the chain link holds and the claimed crash point (if any) is the recomputed one. */
  readonly valid: boolean;
  /** SHA-256(seed) equals `previousSeed`. */
  readonly chainValid: boolean;
  /** SHA-256(seed), lowercase hex. */
  readonly seedHash: string;
  /** Crash point recomputed from the seed, in hundredths. */
  readonly crashPointCents: number;
  /** Whether the claimed crash point equals the recomputed one; `null` when none was claimed. */
  readonly crashPointMatches: boolean | null;
}

/** True when SHA-256(seed) equals `previousSeed` (SPEC §4: each seed is the SHA-256 of the next one). */
export function verifyChainLink(seed: string, previousSeed: string, hash: HashProvider = pureHashProvider): boolean {
  const expected = bytesToHex(seedToBytes(previousSeed));
  return seedHash(seed, hash) === expected;
}

/**
 * Re-does the operator's computation for one round (SPEC §4, "Vérification par le joueur").
 * A failed verification is a normal result (`valid: false`), not an exception;
 * only malformed arguments throw `FairnessInputError`.
 */
export function verifyRound(input: RoundVerificationInput, hash: HashProvider = pureHashProvider): RoundVerification {
  const claimed = input.claimedCrashPointCents;
  if (claimed !== undefined && !Number.isSafeInteger(claimed)) {
    throw new FairnessInputError('claimedCrashPointCents must be an integer number of hundredths');
  }
  const expectedHash = bytesToHex(seedToBytes(input.previousSeed));
  const actualHash = seedHash(input.seed, hash);
  const chainValid = actualHash === expectedHash;
  const crashPointCents = computeCrashPoint(
    input.seed,
    input.publicSalt,
    input.houseEdgeBps,
    input.maxMultiplierCents,
    hash,
  );
  const crashPointMatches = claimed === undefined ? null : claimed === crashPointCents;
  return {
    valid: chainValid && crashPointMatches !== false,
    chainValid,
    seedHash: actualHash,
    crashPointCents,
    crashPointMatches,
  };
}
