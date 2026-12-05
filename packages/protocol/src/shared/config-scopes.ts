import * as v from 'valibot';

import { DRAW_PARAMETER_GAME_CONFIG_KEYS, NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS } from './draw-parameter-notice.js';
import { operatorCurrencySchema } from './enums.js';
import { GAME_CONFIG_VALUE_SCHEMAS } from './game-config.js';
import type { GameConfigKey } from './game-config.js';
import { minorUnitsSchema } from './money.js';
import { operatorIdSchema, roomIdSchema } from './operators.js';
import { chainIndexSchema, wallClockMsSchema } from './primitives.js';

/**
 * Configuration of the multi-operator platform: every one of the sixteen keys of `game_config`
 * belongs to exactly ONE scope (D-106, D-118).
 *
 * - ROOM: common to every operator of the room, because it enters the draw or the clock of the
 *   engine (house edge, maximum multiplier, durations, slots...). Set by the platform.
 * - OPERATOR: one value per operator, in its currency and in MINOR units for money (D-114).
 *   `currency` is fixed when the operator is created and never changes.
 *
 * The notice of 24 hours (D-055, D-063) applies per (scope, key) to the five bound keys: two of
 * the room, three of the operator. The platform also sets, per operator, the ALLOWED RANGE of
 * each operator key (a contract term, not a value applied to the game).
 */

export const GAME_CONFIG_SCOPE_KINDS = ['ROOM', 'OPERATOR'] as const;
export type GameConfigScopeKind = (typeof GAME_CONFIG_SCOPE_KINDS)[number];

/** The scope of each key. Exhaustive by construction: a seventeenth key will not compile without one. */
export const GAME_CONFIG_KEY_SCOPES = {
  bettingDurationMs: 'ROOM',
  crashedDurationMs: 'ROOM',
  growthRatePerMs: 'ROOM',
  houseEdgeBps: 'ROOM',
  slotsPerPlayer: 'ROOM',
  syncIntervalMs: 'ROOM',
  betIntakeGuardMs: 'ROOM',
  engineFailoverMaxMs: 'ROOM',
  maxMultiplierCents: 'ROOM',
  currency: 'OPERATOR',
  creditAlertAfterMs: 'OPERATOR',
  minBet: 'OPERATOR',
  maxBet: 'OPERATOR',
  maxPayoutPerBet: 'OPERATOR',
  maxRoundExposure: 'OPERATOR',
  requestsPerSecondLimit: 'OPERATOR',
} as const satisfies Record<GameConfigKey, GameConfigScopeKind>;

export const ROOM_GAME_CONFIG_KEYS = [
  'bettingDurationMs',
  'crashedDurationMs',
  'growthRatePerMs',
  'houseEdgeBps',
  'slotsPerPlayer',
  'syncIntervalMs',
  'betIntakeGuardMs',
  'engineFailoverMaxMs',
  'maxMultiplierCents',
] as const satisfies readonly GameConfigKey[];
export type RoomGameConfigKey = (typeof ROOM_GAME_CONFIG_KEYS)[number];

export const OPERATOR_GAME_CONFIG_KEYS = [
  'currency',
  'creditAlertAfterMs',
  'minBet',
  'maxBet',
  'maxPayoutPerBet',
  'maxRoundExposure',
  'requestsPerSecondLimit',
] as const satisfies readonly GameConfigKey[];
export type OperatorGameConfigKey = (typeof OPERATOR_GAME_CONFIG_KEYS)[number];

/** Scope of a key. */
export function gameConfigKeyScope(key: GameConfigKey): GameConfigScopeKind {
  return GAME_CONFIG_KEY_SCOPES[key];
}

/** The bound keys of the room: the two draw parameters (D-055). */
export const ROOM_NOTICE_BOUND_GAME_CONFIG_KEYS = DRAW_PARAMETER_GAME_CONFIG_KEYS satisfies readonly RoomGameConfigKey[];
/** The bound keys of an operator: the three limits of D-063. */
export const OPERATOR_NOTICE_BOUND_GAME_CONFIG_KEYS = NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS satisfies readonly OperatorGameConfigKey[];

/** Operator keys whose value is money: integers of minor units of the operator's currency (D-114). */
export const OPERATOR_MONEY_GAME_CONFIG_KEYS = [
  'minBet',
  'maxBet',
  'maxPayoutPerBet',
  'maxRoundExposure',
] as const satisfies readonly OperatorGameConfigKey[];

/** Operator keys fixed at the creation of the operator: never the object of a change request. */
export const OPERATOR_FIXED_GAME_CONFIG_KEYS = ['currency'] as const satisfies readonly OperatorGameConfigKey[];

/** Operator keys the platform bounds by an allowed range (every operator key but its currency). */
export const OPERATOR_RANGED_GAME_CONFIG_KEYS = [
  'creditAlertAfterMs',
  'minBet',
  'maxBet',
  'maxPayoutPerBet',
  'maxRoundExposure',
  'requestsPerSecondLimit',
] as const satisfies readonly OperatorGameConfigKey[];
export type OperatorRangedGameConfigKey = (typeof OPERATOR_RANGED_GAME_CONFIG_KEYS)[number];

/** Value schema of each room key: the very schemas of `game_config`. */
export const ROOM_GAME_CONFIG_VALUE_SCHEMAS = {
  bettingDurationMs: GAME_CONFIG_VALUE_SCHEMAS.bettingDurationMs,
  crashedDurationMs: GAME_CONFIG_VALUE_SCHEMAS.crashedDurationMs,
  growthRatePerMs: GAME_CONFIG_VALUE_SCHEMAS.growthRatePerMs,
  houseEdgeBps: GAME_CONFIG_VALUE_SCHEMAS.houseEdgeBps,
  slotsPerPlayer: GAME_CONFIG_VALUE_SCHEMAS.slotsPerPlayer,
  syncIntervalMs: GAME_CONFIG_VALUE_SCHEMAS.syncIntervalMs,
  betIntakeGuardMs: GAME_CONFIG_VALUE_SCHEMAS.betIntakeGuardMs,
  engineFailoverMaxMs: GAME_CONFIG_VALUE_SCHEMAS.engineFailoverMaxMs,
  maxMultiplierCents: GAME_CONFIG_VALUE_SCHEMAS.maxMultiplierCents,
} as const satisfies Record<RoomGameConfigKey, v.GenericSchema>;

/**
 * Value schema of each operator key. Differs from `game_config` today on two points: the
 * currency is any currency of the contract, and money is in minor units of that currency.
 */
export const OPERATOR_GAME_CONFIG_VALUE_SCHEMAS = {
  currency: operatorCurrencySchema,
  creditAlertAfterMs: GAME_CONFIG_VALUE_SCHEMAS.creditAlertAfterMs,
  minBet: minorUnitsSchema,
  maxBet: minorUnitsSchema,
  maxPayoutPerBet: minorUnitsSchema,
  maxRoundExposure: minorUnitsSchema,
  requestsPerSecondLimit: GAME_CONFIG_VALUE_SCHEMAS.requestsPerSecondLimit,
} as const satisfies Record<OperatorGameConfigKey, v.GenericSchema>;

/** The configuration of a room: what the engine runs a round with (D-106). */
export const roomGameConfigSchema = v.pipe(
  v.strictObject(ROOM_GAME_CONFIG_VALUE_SCHEMAS),
  v.check((config) => config.betIntakeGuardMs < config.bettingDurationMs, 'betIntakeGuardMs must be shorter than bettingDurationMs'),
);
export type RoomGameConfig = v.InferOutput<typeof roomGameConfigSchema>;

/** The configuration of an operator, in its currency; coherent at every instant (D-063 rule 5). */
export const operatorGameConfigSchema = v.pipe(
  v.strictObject(OPERATOR_GAME_CONFIG_VALUE_SCHEMAS),
  v.check((config) => config.minBet <= config.maxBet, 'minBet must not exceed maxBet'),
  v.check((config) => config.maxBet <= config.maxPayoutPerBet, 'maxBet must not exceed maxPayoutPerBet'),
);
export type OperatorGameConfig = v.InferOutput<typeof operatorGameConfigSchema>;

/** What a configuration row or a change request applies to. Never absent: no key without a scope. */
export const gameConfigScopeSchema = v.variant('kind', [
  v.strictObject({ kind: v.literal('ROOM'), roomId: roomIdSchema }),
  v.strictObject({ kind: v.literal('OPERATOR'), operatorId: operatorIdSchema }),
]);
export type GameConfigScope = v.InferOutput<typeof gameConfigScopeSchema>;

const roomScope = v.strictObject({ kind: v.literal('ROOM'), roomId: roomIdSchema });
const operatorScope = v.strictObject({ kind: v.literal('OPERATOR'), operatorId: operatorIdSchema });

const roomEntry = <const TKey extends RoomGameConfigKey>(key: TKey) =>
  v.strictObject({ key: v.literal(key), scope: roomScope, value: ROOM_GAME_CONFIG_VALUE_SCHEMAS[key] });
const operatorEntry = <const TKey extends OperatorGameConfigKey>(key: TKey) =>
  v.strictObject({ key: v.literal(key), scope: operatorScope, value: OPERATOR_GAME_CONFIG_VALUE_SCHEMAS[key] });

/**
 * One (scope, key, value) as stored in a scoped configuration row or carried by a change
 * request. A key with no scope, or with the scope of the other kind, is refused.
 */
export const scopedGameConfigEntrySchema = v.variant('key', [
  roomEntry('bettingDurationMs'),
  roomEntry('crashedDurationMs'),
  roomEntry('growthRatePerMs'),
  roomEntry('houseEdgeBps'),
  roomEntry('slotsPerPlayer'),
  roomEntry('syncIntervalMs'),
  roomEntry('betIntakeGuardMs'),
  roomEntry('engineFailoverMaxMs'),
  roomEntry('maxMultiplierCents'),
  operatorEntry('currency'),
  operatorEntry('creditAlertAfterMs'),
  operatorEntry('minBet'),
  operatorEntry('maxBet'),
  operatorEntry('maxPayoutPerBet'),
  operatorEntry('maxRoundExposure'),
  operatorEntry('requestsPerSecondLimit'),
]);
export type ScopedGameConfigEntry = v.InferOutput<typeof scopedGameConfigEntrySchema>;

/** A closed interval of integers; money in minor units of the operator's currency. */
export const allowedRangeSchema = v.pipe(
  v.strictObject({
    min: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
    max: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  }),
  v.check((range) => range.min <= range.max, 'an allowed range has min <= max'),
);
export type AllowedRange = v.InferOutput<typeof allowedRangeSchema>;

/** The allowed ranges of an operator, set by the platform by contract (BACKOFFICE.md §5.2). */
export const operatorAllowedRangesSchema = v.strictObject({
  creditAlertAfterMs: allowedRangeSchema,
  minBet: allowedRangeSchema,
  maxBet: allowedRangeSchema,
  maxPayoutPerBet: allowedRangeSchema,
  maxRoundExposure: allowedRangeSchema,
  requestsPerSecondLimit: allowedRangeSchema,
});
export type OperatorAllowedRanges = v.InferOutput<typeof operatorAllowedRangesSchema>;

/** The operator keys whose value is outside its allowed range, in the order of the list. Empty when all fit. */
export function operatorConfigOutOfRange(config: OperatorGameConfig, ranges: OperatorAllowedRanges): readonly OperatorRangedGameConfigKey[] {
  return OPERATOR_RANGED_GAME_CONFIG_KEYS.filter((key) => config[key] < ranges[key].min || config[key] > ranges[key].max);
}

/** Public part of a room's configuration, published with each round: the growth rate of the curve. */
export const roomPublicConfigSchema = v.strictObject({
  growthRatePerMs: ROOM_GAME_CONFIG_VALUE_SCHEMAS.growthRatePerMs,
});
export type RoomPublicConfig = v.InferOutput<typeof roomPublicConfigSchema>;

/**
 * Public part of an operator's configuration, sent by the gateway to each of its players
 * (protocol version 8): currency, its exponent being `CURRENCY_EXPONENTS[currency]`, and the
 * three stake and payout limits, in minor units. Display and input help only.
 */
export const operatorPublicConfigSchema = v.pipe(
  v.strictObject({
    currency: OPERATOR_GAME_CONFIG_VALUE_SCHEMAS.currency,
    minBet: OPERATOR_GAME_CONFIG_VALUE_SCHEMAS.minBet,
    maxBet: OPERATOR_GAME_CONFIG_VALUE_SCHEMAS.maxBet,
    maxPayoutPerBet: OPERATOR_GAME_CONFIG_VALUE_SCHEMAS.maxPayoutPerBet,
  }),
  v.check((config) => config.minBet <= config.maxBet, 'minBet must not exceed maxBet'),
  v.check((config) => config.maxBet <= config.maxPayoutPerBet, 'maxBet must not exceed maxPayoutPerBet'),
);
export type OperatorPublicConfig = v.InferOutput<typeof operatorPublicConfigSchema>;

/** The only way to build a `RoomPublicConfig`: nothing else of the room can leak. */
export function toRoomPublicConfig(config: RoomGameConfig): RoomPublicConfig {
  return { growthRatePerMs: config.growthRatePerMs };
}

/** The only way to build an `OperatorPublicConfig`: neither the exposure cap nor the rate limit can leak. */
export function toOperatorPublicConfig(config: OperatorGameConfig): OperatorPublicConfig {
  return { currency: config.currency, minBet: config.minBet, maxBet: config.maxBet, maxPayoutPerBet: config.maxPayoutPerBet };
}

/**
 * The room configuration as the bets service hands it to the engine of that room (D-030 per
 * room): Redis key `roomRedisKeys(roomId).roomConfig` and body of `bets.room_config_published`.
 */
export const roomGameConfigSnapshotSchema = v.strictObject({
  roomId: roomIdSchema,
  /** Strictly increasing with every change of the room's configuration. */
  configVersion: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  config: roomGameConfigSchema,
  /** Highest `rounds.chain_index` of the room recorded when the snapshot was built, or `null`. */
  chainWatermark: v.nullable(chainIndexSchema),
  publishedAtMs: wallClockMsSchema,
});
export type RoomGameConfigSnapshot = v.InferOutput<typeof roomGameConfigSnapshotSchema>;

/**
 * TEST VALUES - FICTITIOUS, like `TEST_GAME_CONFIG`, of which they are the split: the room
 * part, and the operator part for the two demonstration operators. `demo-xof` has exactly the
 * values of `TEST_GAME_CONFIG`; `demo-eur` has limits of the same order in euro cents. Neither
 * is a recommendation nor a product decision (D-038).
 */
export const TEST_ROOM_GAME_CONFIG = Object.freeze({
  bettingDurationMs: 6_000,
  crashedDurationMs: 3_000,
  growthRatePerMs: 0.00006,
  houseEdgeBps: 300,
  slotsPerPlayer: 2,
  syncIntervalMs: 1_000,
  betIntakeGuardMs: 200,
  engineFailoverMaxMs: 10_000,
  maxMultiplierCents: 100_000,
}) satisfies RoomGameConfig;

export const TEST_OPERATOR_GAME_CONFIGS = Object.freeze({
  'demo-xof': Object.freeze({
    currency: 'XOF',
    creditAlertAfterMs: 180_000,
    minBet: 100,
    maxBet: 100_000,
    maxPayoutPerBet: 5_000_000,
    maxRoundExposure: 50_000_000,
    requestsPerSecondLimit: 10,
  }),
  'demo-eur': Object.freeze({
    currency: 'EUR',
    creditAlertAfterMs: 180_000,
    /** 0.10 EUR. */
    minBet: 10,
    /** 150.00 EUR. */
    maxBet: 15_000,
    /** 7 500.00 EUR. */
    maxPayoutPerBet: 750_000,
    /** 75 000.00 EUR. */
    maxRoundExposure: 7_500_000,
    requestsPerSecondLimit: 10,
  }),
}) satisfies Record<string, OperatorGameConfig>;

