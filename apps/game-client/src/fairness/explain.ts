import { drawFromHmac, FairnessInputError, roundHmac, verifyRound } from '@shivala/fairness';
import type { RoundVerdict } from '@shivala/fairness';

/**
 * Re-does the draw of one round IN THE BROWSER with `@shivala/fairness` (J4-I5) and keeps every
 * intermediate value, so the page can show each step. Same integer arithmetic as the server
 * (D-040). A round is called "vérifiée" only on the verdict `VERIFIED` (D-052): the chain link
 * holds AND the recomputed crash point equals the published one.
 */

export interface RoundToVerify {
  /** Seed revealed at the end of the round. */
  readonly seed: string;
  /** Fingerprint published before the round (`seedHash`): the seed of the round before. */
  readonly seedHash: string;
  /** Crash point published by the server, in hundredths; `null` to only recompute it. */
  readonly crashPoint: number | null;
  /** Draw parameters published with THIS round (D-039), never constants of the page. */
  readonly houseEdgeBps: number;
  readonly maxMultiplierCents: number;
}

export type Explanation =
  | {
      readonly ok: true;
      readonly verdict: RoundVerdict;
      /** SHA-256 of the revealed seed. */
      readonly computedHash: string;
      readonly chainValid: boolean;
      /** HMAC-SHA256(key = seed, message = public salt). */
      readonly hmac: string;
      /** The 52 bits read from the HMAC, as an integer. */
      readonly draw: number;
      readonly computedCrashPoint: number;
      readonly crashPointMatches: boolean | null;
    }
  | { readonly ok: false; readonly reason: string };

export function explainRound(round: RoundToVerify, publicSalt: string): Explanation {
  try {
    const verification = verifyRound({
      seed: round.seed,
      previousSeed: round.seedHash,
      publicSalt,
      houseEdgeBps: round.houseEdgeBps,
      maxMultiplierCents: round.maxMultiplierCents,
      ...(round.crashPoint === null ? {} : { claimedCrashPointCents: round.crashPoint }),
    });
    const hmac = roundHmac(round.seed, publicSalt);
    return {
      ok: true,
      verdict: verification.verdict,
      computedHash: verification.seedHash,
      chainValid: verification.chainValid,
      hmac,
      draw: drawFromHmac(hmac),
      computedCrashPoint: verification.crashPointCents,
      crashPointMatches: verification.crashPointMatches,
    };
  } catch (error) {
    if (error instanceof FairnessInputError) return { ok: false, reason: 'Valeurs saisies invalides : vérifiez la graine, l’empreinte et le sel.' };
    throw error;
  }
}

/** Text of a verdict. « Manche vérifiée » is written for `VERIFIED` and for nothing else. */
export function verdictLabel(verdict: RoundVerdict): string {
  switch (verdict) {
    case 'VERIFIED':
      return 'Manche vérifiée';
    case 'CHAIN_ONLY':
      return 'Chaînage vérifié seulement (aucun point d’arrêt à comparer)';
    case 'FAILED':
      return 'Échec de la vérification';
  }
}
