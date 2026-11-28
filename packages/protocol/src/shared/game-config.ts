import * as v from 'valibot';

import { currencySchema } from './enums.js';
import {
  amountXofSchema,
  chainIndexSchema,
  houseEdgeBpsSchema,
  maxMultiplierCentsSchema,
  wallClockMsSchema,
} from './primitives.js';

/**
 * Typed keys of the `game_config` table (SPEC §7, D-015, GAME-RULES §5).
 *
 * `game_config` holds one row per change: (`key`, `value`, `valid_from`, `changed_by`). The
 * configuration of a round is the latest valid value of every key when the round is created;
 * it never changes during the round.
 *
 * Not in this table: the seed chain and its length, the public salt (set up once, before
 * launch, SPEC §4) and everything about infrastructure (environment variables).
 */

const positiveIntegerSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
const nonNegativeIntegerSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** One schema per key. The value column of `game_config` holds exactly this JSON value. */
export const GAME_CONFIG_VALUE_SCHEMAS = {
  /** Duration of `BETTING`, in ms (SPEC §3). */
  bettingDurationMs: positiveIntegerSchema,
  /** Duration of `CRASHED`, in ms (SPEC §3). */
  crashedDurationMs: nonNegativeIntegerSchema,
  /** Growth rate k of the curve m(t) = exp(k x t), t in ms (SPEC §3). */
  growthRatePerMs: v.pipe(v.number(), v.finite(), v.gtValue(0)),
  /**
   * House edge in integer basis points (SPEC §4, D-040). 300 means 3 %, an RTP of 97 %.
   * Published with every round (D-039).
   */
  houseEdgeBps: houseEdgeBpsSchema,
  /** Bets per player and per round (SPEC §5). The protocol knows slots 1 and 2 only. */
  slotsPerPlayer: v.picklist([1, 2]),
  /** Period of the synchronisation heartbeat, in ms (SPEC §5). */
  syncIntervalMs: positiveIntegerSchema,
  /** Currency of every amount (SPEC §1). */
  currency: currencySchema,
  /**
   * Bets service only: it starts no new debit during the last `betIntakeGuardMs` of `BETTING`
   * (betting-close protocol, D-035). Technical tuning; the engine has the last word anyway.
   */
  betIntakeGuardMs: nonNegativeIntegerSchema,
  /** Delay after which an unfinished credit raises an alert, in ms (SPEC §6). */
  creditAlertAfterMs: positiveIntegerSchema,
  /** Upper bound of the engine failover delay, in ms (SPEC §9). */
  engineFailoverMaxMs: positiveIntegerSchema,
  /** Minimum stake per bet, in XOF (SPEC §8). */
  minBet: amountXofSchema,
  /** Maximum stake per bet, in XOF (SPEC §8). */
  maxBet: amountXofSchema,
  /** Maximum payout per bet, in XOF; reaching it forces the cashout (SPEC §8). */
  maxPayoutPerBet: amountXofSchema,
  /**
   * Maximum multiplier, in hundredths; the round stops there (SPEC §4, §8).
   * Published with every round (D-039).
   */
  maxMultiplierCents: maxMultiplierCentsSchema,
  /** Exposure cap of a round, in XOF (SPEC §8, Q-10). */
  maxRoundExposure: amountXofSchema,
  /** Requests per second allowed to one player (SPEC §8). */
  requestsPerSecondLimit: positiveIntegerSchema,
} as const;

export type GameConfigKey = keyof typeof GAME_CONFIG_VALUE_SCHEMAS;

export const GAME_CONFIG_KEYS = Object.freeze(Object.keys(GAME_CONFIG_VALUE_SCHEMAS)) as readonly GameConfigKey[];

/**
 * A complete configuration: every key present, no unknown key, and coherent as a whole.
 * This is what a round runs with.
 */
export const gameConfigSchema = v.pipe(
  v.strictObject(GAME_CONFIG_VALUE_SCHEMAS),
  v.check((config) => config.minBet <= config.maxBet, 'minBet must not exceed maxBet'),
  v.check((config) => config.maxBet <= config.maxPayoutPerBet, 'maxBet must not exceed maxPayoutPerBet'),
  v.check(
    (config) => config.betIntakeGuardMs < config.bettingDurationMs,
    'betIntakeGuardMs must be shorter than bettingDurationMs',
  ),
);
export type GameConfig = v.InferOutput<typeof gameConfigSchema>;

const entry = <const TKey extends GameConfigKey>(key: TKey) =>
  v.strictObject({ key: v.literal(key), value: GAME_CONFIG_VALUE_SCHEMAS[key] });

/** One (`key`, `value`) pair as stored in a `game_config` row. Unknown keys are refused. */
export const gameConfigEntrySchema = v.variant('key', [
  entry('bettingDurationMs'),
  entry('crashedDurationMs'),
  entry('growthRatePerMs'),
  entry('houseEdgeBps'),
  entry('slotsPerPlayer'),
  entry('syncIntervalMs'),
  entry('currency'),
  entry('betIntakeGuardMs'),
  entry('creditAlertAfterMs'),
  entry('engineFailoverMaxMs'),
  entry('minBet'),
  entry('maxBet'),
  entry('maxPayoutPerBet'),
  entry('maxMultiplierCents'),
  entry('maxRoundExposure'),
  entry('requestsPerSecondLimit'),
]);
export type GameConfigEntry = v.InferOutput<typeof gameConfigEntrySchema>;

/**
 * Where the value of a key comes from.
 * - `SPEC`: starting value given by docs/SPEC.md.
 * - `TECHNICAL`: chosen by the team, to be measured and tuned; not a product rule.
 * - `PRODUCT_PENDING`: no value decided by the product owner yet (GAME-RULES §5.2). The
 *   services refuse to start outside development when such a key is missing from `game_config`.
 */
export type GameConfigOrigin = 'SPEC' | 'TECHNICAL' | 'PRODUCT_PENDING';

export const GAME_CONFIG_ORIGINS = {
  bettingDurationMs: 'SPEC',
  crashedDurationMs: 'SPEC',
  growthRatePerMs: 'SPEC',
  houseEdgeBps: 'SPEC',
  slotsPerPlayer: 'SPEC',
  syncIntervalMs: 'SPEC',
  currency: 'SPEC',
  engineFailoverMaxMs: 'SPEC',
  betIntakeGuardMs: 'TECHNICAL',
  creditAlertAfterMs: 'TECHNICAL',
  minBet: 'PRODUCT_PENDING',
  maxBet: 'PRODUCT_PENDING',
  maxPayoutPerBet: 'PRODUCT_PENDING',
  maxMultiplierCents: 'PRODUCT_PENDING',
  maxRoundExposure: 'PRODUCT_PENDING',
  requestsPerSecondLimit: 'PRODUCT_PENDING',
} as const satisfies Record<GameConfigKey, GameConfigOrigin>;

/** Keys that have no product decision yet: they block the go-live, not the development. */
export const PRODUCT_PENDING_GAME_CONFIG_KEYS = GAME_CONFIG_KEYS.filter(
  (key) => GAME_CONFIG_ORIGINS[key] === 'PRODUCT_PENDING',
);

/**
 * TEST VALUES - FICTITIOUS. A complete configuration for development and tests only.
 * The `PRODUCT_PENDING` values below are orders of magnitude chosen to exercise the code
 * (GAME-RULES §5.2). They are neither a recommendation nor a product decision, and must
 * never be used as defaults outside development.
 */
export const TEST_GAME_CONFIG = Object.freeze({
  bettingDurationMs: 6_000,
  crashedDurationMs: 3_000,
  growthRatePerMs: 0.00006,
  houseEdgeBps: 300,
  slotsPerPlayer: 2,
  syncIntervalMs: 1_000,
  currency: 'XOF',
  engineFailoverMaxMs: 10_000,
  betIntakeGuardMs: 200,
  creditAlertAfterMs: 180_000,
  minBet: 100,
  maxBet: 100_000,
  maxPayoutPerBet: 5_000_000,
  maxMultiplierCents: 100_000,
  maxRoundExposure: 50_000_000,
  requestsPerSecondLimit: 10,
}) satisfies GameConfig;

/**
 * The two parameters of the draw that are published with a round (D-039): `round.betting`
 * announces them before betting opens, so that a player can redo the computation of the crash
 * point (FAIRNESS §6). They are the values of the round's configuration
 * (`engine.round_opened.config`), and the very values the engine passed to the draw.
 */
export const roundDrawParametersSchema = v.strictObject({
  houseEdgeBps: houseEdgeBpsSchema,
  maxMultiplierCents: maxMultiplierCentsSchema,
});
export type RoundDrawParameters = v.InferOutput<typeof roundDrawParametersSchema>;

/**
 * Keys of the round's configuration that the game client needs and that are safe to publish
 * (D-046): the growth rate of the curve, to animate it, and the three stake and payout limits,
 * to bound what the player may type. Everything else stays between the services
 * (`maxRoundExposure`, the technical delays, the rate limit).
 */
export const PUBLIC_GAME_CONFIG_KEYS = [
  'growthRatePerMs',
  'minBet',
  'maxBet',
  'maxPayoutPerBet',
] as const satisfies readonly GameConfigKey[];
export type PublicGameConfigKey = (typeof PUBLIC_GAME_CONFIG_KEYS)[number];

/**
 * The public part of a round's configuration (D-046). Published with the round, next to the
 * draw parameters: the engine writes it in the public round snapshot and in `round.betting`,
 * the gateway copies it into `state.sync`. Display and input help only: the bets service
 * checks every bet against the full configuration of the round, whatever the client shows.
 * A public configuration that contradicts itself (`minBet` above `maxBet`, `maxBet` above
 * `maxPayoutPerBet`) is refused, like the complete one.
 */
export const publicGameConfigSchema = v.pipe(
  v.strictObject({
    growthRatePerMs: GAME_CONFIG_VALUE_SCHEMAS.growthRatePerMs,
    minBet: GAME_CONFIG_VALUE_SCHEMAS.minBet,
    maxBet: GAME_CONFIG_VALUE_SCHEMAS.maxBet,
    maxPayoutPerBet: GAME_CONFIG_VALUE_SCHEMAS.maxPayoutPerBet,
  }),
  // Same coherence rules as the complete configuration it is extracted from (EC-48, D-069).
  v.check((config) => config.minBet <= config.maxBet, 'minBet must not exceed maxBet'),
  v.check((config) => config.maxBet <= config.maxPayoutPerBet, 'maxBet must not exceed maxPayoutPerBet'),
);
export type PublicGameConfig = v.InferOutput<typeof publicGameConfigSchema>;

/**
 * Extracts the public part of a round's configuration. The only way to build a
 * `PublicGameConfig`: a key that is not listed in `PUBLIC_GAME_CONFIG_KEYS` cannot leak.
 */
export function toPublicGameConfig(config: GameConfig): PublicGameConfig {
  return {
    growthRatePerMs: config.growthRatePerMs,
    minBet: config.minBet,
    maxBet: config.maxBet,
    maxPayoutPerBet: config.maxPayoutPerBet,
  };
}

/**
 * The configuration as the bets service hands it to the engine (D-030): Redis key
 * `REDIS_KEYS.gameConfig` and body of the `bets.config_published` event.
 */
export const gameConfigSnapshotSchema = v.strictObject({
  /** Strictly increasing with every change of `game_config`. Assigned by the bets service. */
  configVersion: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  config: gameConfigSchema,
  /**
   * Highest `rounds.chain_index` recorded in the database when the snapshot was built, or
   * `null` when no round was ever recorded. Lower bound for the engine's chain cursor.
   */
  chainWatermark: v.nullable(chainIndexSchema),
  publishedAtMs: wallClockMsSchema,
});
export type GameConfigSnapshot = v.InferOutput<typeof gameConfigSnapshotSchema>;
