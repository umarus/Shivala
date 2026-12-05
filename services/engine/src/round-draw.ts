import { computeCrashPoint, elapsedMsToReach, seedHash as fingerprintOf } from '@shivala/fairness';
import type { HashProvider } from '@shivala/fairness';
import type { Result } from '@shivala/protocol';

import { publicConfigOf, SINGLE_OPERATOR_ROOM } from './room.js';
import type { AnyPublicConfig, EngineRoom, RoundConfig } from './room.js';
import { RoundSecret } from './round-secret.js';
import type { RoundSeed } from './seed-source.js';

/**
 * What a round publishes when betting opens: the fingerprint of its seed, the two parameters
 * of its draw (D-039) and the public part of its configuration (D-046): the whole public game
 * configuration in the single-operator contract, the growth rate only for a room (J6-K1).
 */
export interface PublishedRoundParameters {
  readonly seedHash: string;
  readonly houseEdgeBps: number;
  readonly maxMultiplierCents: number;
  readonly publicConfig: AnyPublicConfig;
}

export interface RoundDraw {
  /** Sealed outcome: seed, crash point, crash instant. */
  readonly secret: RoundSecret;
  /** The values to publish, read from the very configuration the draw was made with. */
  readonly published: PublishedRoundParameters;
}

export type RoundDrawError = 'SEED_FINGERPRINT_MISMATCH' | 'DRAW_REJECTED';

/**
 * THE draw of a round (SPEC §4, D-039, EC-34). The one function that receives the
 * configuration of the round and returns both the sealed outcome and the published values:
 * there is no second path by which a house edge or a maximum multiplier could reach the draw.
 * `houseEdgeBps` and `maxMultiplierCents` are read once, here, and the same two variables go
 * to `computeCrashPoint` and to the published parameters.
 *
 * The crash instant is the inverse of the curve at the crash point (`elapsedMsToReach`), with
 * the growth rate of the same configuration.
 *
 * Errors carry a code only: neither the seed nor a message built from it (CONVENTIONS §6).
 */
export function drawRound(
  config: RoundConfig,
  roundSeed: RoundSeed,
  publicSalt: string,
  hash: HashProvider,
  room: EngineRoom = SINGLE_OPERATOR_ROOM,
): Result<RoundDraw, RoundDrawError> {
  const { houseEdgeBps, maxMultiplierCents, growthRatePerMs } = config;
  try {
    // The fingerprint announced for the round must be the one of the seed that is drawn:
    // a source that pairs them wrongly would make the round unverifiable.
    if (fingerprintOf(roundSeed.seed, hash) !== roundSeed.seedHash) {
      return { ok: false, error: 'SEED_FINGERPRINT_MISMATCH' };
    }
    const crashPointCents = computeCrashPoint(roundSeed.seed, publicSalt, houseEdgeBps, maxMultiplierCents, hash);
    const crashElapsedMs = elapsedMsToReach(crashPointCents, growthRatePerMs);
    return {
      ok: true,
      value: {
        secret: new RoundSecret({ seed: roundSeed.seed, crashPointCents, crashElapsedMs }, growthRatePerMs),
        published: Object.freeze({
          seedHash: roundSeed.seedHash,
          houseEdgeBps,
          maxMultiplierCents,
          publicConfig: Object.freeze(publicConfigOf(room, config)),
        }),
      },
    };
  } catch {
    // The cause is deliberately dropped: its message could quote an argument of the draw.
    return { ok: false, error: 'DRAW_REJECTED' };
  }
}
