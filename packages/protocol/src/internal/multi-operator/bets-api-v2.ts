import * as v from 'valibot';

import { gameStateSchema } from '../../client/v8/messages.js';
import { operatorPublicConfigSchema } from '../../shared/config-scopes.js';
import { houseEdgeBpsSchema, maxMultiplierCentsSchema, wallClockMsSchema } from '../../shared/primitives.js';
import { NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY, satisfiesDrawParameterNotice } from '../../shared/draw-parameter-notice.js';
import { operatorCurrencySchema } from '../../shared/enums.js';
import { roundDrawParametersSchema } from '../../shared/game-config.js';
import { minorUnitsSchema } from '../../shared/money.js';
import { operatorIdSchema, roomIdSchema } from '../../shared/operators.js';
import { holdsSlot } from '../../shared/transitions.js';
import { DRAW_PARAMETER_SCHEDULE_MAX, PLAYER_STATE_ROUNDS } from '../bets-api.js';
import { playerStateRequestSchema, playerStateResponseSchema } from './bets-api.js';

/**
 * Second version of two routes of the internal API gateway -> bets service (J6-A3, D-119, D-122),
 * served NEXT TO the first ones (`BETS_INTERNAL_API`), which do not change: the gateway checks
 * every answer with a strict schema, so a field added to an existing answer would break it.
 * The gateway moves to these routes when the bets service serves them; the first versions go
 * at J6-A2, and these take their names back.
 *
 * Kept apart from `BETS_INTERNAL_API` on purpose: the gateway's tests call every route of that
 * record once and count them.
 */
export const BETS_INTERNAL_API_ADDITIONS = {
  /** `playerState` v2: the bets of the player AND what the gateway needs to open his session. */
  playerStateV2: { method: 'POST', path: '/internal/v2/players/state-v2' },
  /** `drawParameterSchedule` v2: the announced changes split by scope, limits in minor units. */
  drawParameterScheduleV2: { method: 'POST', path: '/internal/v2/config/draw-parameters-v2' },
} as const;

// ---------------------------------------------------------------------------
// playerState v2 (request of Yao, J6-Y1 point 1)
// ---------------------------------------------------------------------------

/** Same request as v1: the player, named by the gateway from the verified session. */
export const playerStateRequestSchemaV2 = playerStateRequestSchema;
export type PlayerStateRequestV2 = v.InferOutput<typeof playerStateRequestSchemaV2>;

/**
 * Everything the gateway needs for a `state.sync` of version 8, from ONE durable source (the
 * database of the bets service), so that a gateway that restarts forgets nothing (D-122):
 * - the fields of v1 (bets of the two most recent rounds, last known balance, same rules);
 * - `roomId`: the room the operator plays in;
 * - `operatorConfig`: the public limits of the player's OPERATOR, in its currency, those a bet
 *   placed now is checked against (in force at the opening of the round in `BETTING`; between
 *   two rounds, those the next round will use). Never another operator's;
 * - `gameState`: the room (`OPEN`, `PAUSE_REQUESTED`, `PAUSED`), the operator (`ACTIVE`,
 *   `SUSPENDED`), the player (`ACTIVE`, `EXCLUDED`): the very object of `state.sync.gameState`.
 *   Never a reason, never who decided.
 */
export const playerStateResponseSchemaV2 = v.pipe(
  v.strictObject({
    ...playerStateResponseSchema.pipe[0].entries,
    roomId: roomIdSchema,
    operatorConfig: operatorPublicConfigSchema,
    gameState: gameStateSchema,
  }),
  v.check(({ bets }) => bets.every((bet) => holdsSlot(bet.status)), 'a CANCELLED bet holds no slot and is not listed (D-054)'),
  v.check(({ bets }) => new Set(bets.map((bet) => `${bet.roundId}:${String(bet.slot)}`)).size === bets.length, 'at most one bet per round and slot (D-054)'),
  v.check(({ bets }) => new Set(bets.map((bet) => bet.roundId)).size <= PLAYER_STATE_ROUNDS, 'bets of the two most recent rounds only (D-068)'),
  v.check(({ currency, bets }) => bets.every((bet) => bet.currency === currency), 'every bet of a player is in the currency of its operator'),
  v.check(({ currency, operatorConfig }) => operatorConfig.currency === currency, 'playerState v2: operatorConfig is in the currency of the operator'),
);
export type PlayerStateResponseV2 = v.InferOutput<typeof playerStateResponseSchemaV2>;

// ---------------------------------------------------------------------------
// drawParameterSchedule v2 (request of Mariam, J6-M3 point 3)
// ---------------------------------------------------------------------------

export const drawParameterScheduleRequestSchemaV2 = v.strictObject({ operatorId: operatorIdSchema });
export type DrawParameterScheduleRequestV2 = v.InferOutput<typeof drawParameterScheduleRequestSchemaV2>;

const changeTimes = { announcedAtMs: wallClockMsSchema, effectiveAtMs: wallClockMsSchema };

/**
 * One announced change of a key bound by the notice (D-055, D-063), with its SCOPE (D-106): the
 * two draw parameters belong to the room, the three limits to the operator, in minor units of
 * the operator's currency (D-114). Same notice rule as `noticeBoundChangeSchema`.
 */
export const scheduledChangeSchemaV2 = v.pipe(
  v.variant('key', [
    v.strictObject({ key: v.literal('houseEdgeBps'), scope: v.literal('ROOM'), value: houseEdgeBpsSchema, ...changeTimes }),
    v.strictObject({ key: v.literal('maxMultiplierCents'), scope: v.literal('ROOM'), value: maxMultiplierCentsSchema, ...changeTimes }),
    v.strictObject({ key: v.literal('maxPayoutPerBet'), scope: v.literal('OPERATOR'), value: minorUnitsSchema, ...changeTimes }),
    v.strictObject({ key: v.literal('maxBet'), scope: v.literal('OPERATOR'), value: minorUnitsSchema, ...changeTimes }),
    v.strictObject({ key: v.literal('maxRoundExposure'), scope: v.literal('OPERATOR'), value: minorUnitsSchema, ...changeTimes }),
  ]),
  v.check((change) => satisfiesDrawParameterNotice(change), 'a change of a notice-bound key takes effect at least 24 h after its announcement (D-055, D-063)'),
);
export type ScheduledChangeV2 = v.InferOutput<typeof scheduledChangeSchemaV2>;

/** The three limits of an operator bound by the notice, in minor units of its currency. */
export const noticeBoundLimitsSchemaV2 = v.strictObject({
  maxPayoutPerBet: minorUnitsSchema,
  maxBet: minorUnitsSchema,
  maxRoundExposure: minorUnitsSchema,
});

type Change = ScheduledChangeV2;
const isPendingAt = (asOfMs: number) => (change: Change): boolean => change.effectiveAtMs > asOfMs;

/**
 * What a player of `operatorId` may consult about the notice (D-122, answers Mariam):
 * - the ROOM part: `roomId`, the two draw parameters in force (`current`) and their changes;
 * - the OPERATOR part: the three limits of the player's operator in force (`currentLimits`, in
 *   `currency`) and their changes. `maxRoundExposure` stays public, per operator: D-063 holds
 *   for each operator (lowering it for a chosen round keeps players out of that round). `minBet`
 *   is not bound by the notice and is not here (it comes with `operatorConfig`).
 * - NEVER a value or a change of another operator; never the 30-day notice owed to operators
 *   (D-117): that is a contract between the platform and the operators, not a promise to players.
 * Content rules of v1 (D-071, EC-46): every pending change, then the latest in force of each key,
 * then older ones up to the cap; one change per (key, `effectiveAtMs`); the value in force of a key
 * is the one of its latest change in force; `maxBet` <= `maxPayoutPerBet`.
 */
export const drawParameterScheduleResponseSchemaV2 = v.pipe(
  v.strictObject({
    asOfMs: wallClockMsSchema,
    roomId: roomIdSchema,
    operatorId: operatorIdSchema,
    currency: operatorCurrencySchema,
    current: roundDrawParametersSchema,
    currentLimits: noticeBoundLimitsSchemaV2,
    changes: v.pipe(v.array(scheduledChangeSchemaV2), v.maxLength(DRAW_PARAMETER_SCHEDULE_MAX)),
  }),
  v.check(({ currentLimits }) => currentLimits.maxBet <= currentLimits.maxPayoutPerBet, 'drawParameterSchedule v2: maxBet in force is at most maxPayoutPerBet in force (D-063 rule 5)'),
  v.check(({ asOfMs, changes }) => changes.every((change) => change.announcedAtMs <= asOfMs), 'drawParameterSchedule v2: a change is announced at or before asOfMs (EC-46 c)'),
  v.check(
    ({ changes }) => new Set(changes.map((change) => `${change.key}:${String(change.effectiveAtMs)}`)).size === changes.length,
    'drawParameterSchedule v2: at most one change of a key per effectiveAtMs (EC-46 e)',
  ),
  v.check(({ asOfMs, changes }) => {
    const perKey = new Map<string, number>();
    for (const change of changes.filter(isPendingAt(asOfMs))) perKey.set(change.key, (perKey.get(change.key) ?? 0) + 1);
    return [...perKey.values()].every((count) => count <= NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY);
  }, 'drawParameterSchedule v2: more pending changes of a key than the database allows (D-071)'),
  v.check(({ asOfMs, current, currentLimits, changes }) => {
    const inForce: Readonly<Record<string, number>> = { ...current, ...currentLimits };
    const latest = new Map<string, Change>();
    for (const change of changes) {
      const known = latest.get(change.key);
      if (!isPendingAt(asOfMs)(change) && (known === undefined || change.effectiveAtMs > known.effectiveAtMs)) latest.set(change.key, change);
    }
    return [...latest.values()].every((change) => inForce[change.key] === change.value);
  }, 'drawParameterSchedule v2: the value in force of a key is the value of its latest change in force (EC-46 d)'),
);
export type DrawParameterScheduleResponseV2 = v.InferOutput<typeof drawParameterScheduleResponseSchemaV2>;
