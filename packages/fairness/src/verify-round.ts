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

/**
 * What a verification is allowed to conclude (D-052).
 * - `VERIFIED`: both checks were made and passed: the chain link holds AND a claimed crash
 *   point was compared and equals the recomputed one. The only value that may be shown as
 *   "manche vérifiée".
 * - `CHAIN_ONLY`: the chain link holds, but no crash point was given: the crash point was
 *   recomputed and compared with nothing. A wrong salt, edge or maximum goes unnoticed here.
 * - `FAILED`: at least one check that was made failed.
 */
export type RoundVerdict = 'VERIFIED' | 'CHAIN_ONLY' | 'FAILED';

export const ROUND_VERDICTS: readonly RoundVerdict[] = ['VERIFIED', 'CHAIN_ONLY', 'FAILED'];

export interface RoundVerification {
  /**
   * The conclusion to show or to act on (D-052). Added by J2-K4; every other field keeps
   * its earlier meaning.
   */
  readonly verdict: RoundVerdict;
  /**
   * "No check that was made has failed": the chain link holds and the claimed crash point,
   * IF ONE WAS GIVEN, is the recomputed one. It does NOT mean "round verified": it is also
   * true when no crash point was compared (`verdict` is then `CHAIN_ONLY`). Kept unchanged
   * for existing callers; use `verdict` to decide what to tell a person or a program.
   */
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
 * A failed verification is a normal result (`verdict: 'FAILED'`, `valid: false`), not an
 * exception; only malformed arguments throw `FairnessInputError`.
 * Read `verdict`, not `valid`, to know whether the round is verified (D-052): without
 * `claimedCrashPointCents` the best possible answer is `CHAIN_ONLY`.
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
  const valid = chainValid && crashPointMatches !== false;
  const verdict: RoundVerdict = !valid ? 'FAILED' : crashPointMatches === true ? 'VERIFIED' : 'CHAIN_ONLY';
  return {
    verdict,
    valid,
    chainValid,
    seedHash: actualHash,
    crashPointCents,
    crashPointMatches,
  };
}
