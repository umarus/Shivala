import * as v from 'valibot';

import { betStatusSchema } from '../shared/enums.js';
import { GAME_CONFIG_VALUE_SCHEMAS } from '../shared/game-config.js';
import {
  amountXofSchema,
  autoCashoutCentsSchema,
  betIdSchema,
  multiplierCentsSchema,
  roundIdSchema,
  seedHashSchema,
  slotSchema,
} from '../shared/primitives.js';

/**
 * Building blocks shared by the client <-> server messages (SPEC §5, docs/PROTOCOL.md).
 *
 * Field names are the ones of SPEC §5 (`autoCashout`, `multiplier`, `crashPoint`, `closesAt`,
 * `startedAt`). Units, fixed by docs/PROTOCOL.md §2:
 * - every multiplier is an integer number of hundredths (2.37x -> 237), never a float;
 * - every amount is an integer number of XOF;
 * - every time is a wall-clock time in milliseconds since the Unix epoch.
 * The values are therefore the same as in the internal contracts: no conversion anywhere.
 */

/**
 * Version of the client <-> server protocol. Bumped by one for ANY change of a message
 * (objects are strict: an added field is already a breaking change). See PROTOCOL.md §3.
 */
export const PROTOCOL_VERSION = 1;

export const protocolVersionSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));

/**
 * House edge in integer basis points (300 = 3 %), the unit of `@shivala/fairness`.
 * Bounds are those of `computeCrashPoint`: an integer in [0, 9999].
 */
export const houseEdgeBpsSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(9_999));
export type HouseEdgeBps = v.InferOutput<typeof houseEdgeBpsSchema>;

/**
 * The two draw parameters of a round, published BEFORE betting opens (product decision D-039,
 * addition to SPEC §5): with the seed and the public salt, they are everything a player needs
 * to recompute the crash point. Same units as `@shivala/fairness`.
 */
export const roundDrawParametersEntries = {
  /** House edge of the round, in basis points (300 = 3 %). */
  houseEdgeBps: houseEdgeBpsSchema,
  /** Maximum multiplier of the round, in hundredths (100000 = 1000.00x). */
  maxMultiplierCents: GAME_CONFIG_VALUE_SCHEMAS.maxMultiplierCents,
} as const;

/** What is public about a round as soon as betting opens. */
export const publicRoundEntries = {
  roundId: roundIdSchema,
  seedHash: seedHashSchema,
  ...roundDrawParametersEntries,
} as const;

/**
 * Masked nickname shown in the public feed. Its format and its source are an open product
 * question (GAME-RULES R-8): the schema only bounds its length. Never a `playerId`.
 */
export const maskedNameSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(32));
export type MaskedName = v.InferOutput<typeof maskedNameSchema>;

/** A bet as its owner sees it in `state.sync`. Client-side form of the internal `BetView`. */
export const playerBetSchema = v.strictObject({
  betId: betIdSchema,
  roundId: roundIdSchema,
  slot: slotSchema,
  amount: amountXofSchema,
  /** Auto-cashout target in hundredths (at least 101), or `null` when there is none. */
  autoCashout: v.nullable(autoCashoutCentsSchema),
  status: betStatusSchema,
  /** Cashout multiplier in hundredths when `status` is `CASHED`, otherwise `null`. */
  multiplier: v.nullable(multiplierCentsSchema),
  /** Payout in XOF when `status` is `CASHED`, otherwise `null`. */
  payout: v.nullable(amountXofSchema),
});
export type PlayerBet = v.InferOutput<typeof playerBetSchema>;
