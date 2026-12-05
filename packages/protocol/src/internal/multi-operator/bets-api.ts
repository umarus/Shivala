import * as v from 'valibot';

import { noticeBoundChangeSchema } from '../../shared/draw-parameter-notice.js';
import { betStatusSchema, operatorCurrencySchema } from '../../shared/enums.js';
import { betRejectionCodeSchema, cancelRejectionCodeSchema, reservedMultiOperatorErrorCodeSchema } from '../../shared/error-codes.js';
import { roundDrawParametersSchema } from '../../shared/game-config.js';
import { minorUnitsSchema, nonNegativeMinorUnitsSchema } from '../../shared/money.js';
import { operatorIdSchema, roomIdSchema } from '../../shared/operators.js';
import {
  autoCashoutCentsSchema,
  betIdSchema,
  multiplierCentsSchema,
  playerIdSchema,
  requestIdSchema,
  roundIdSchema,
  slotSchema,
  wallClockMsSchema,
} from '../../shared/primitives.js';
import { holdsSlot } from '../../shared/transitions.js';
import {
  DRAW_PARAMETER_SCHEDULE_MAX,
  PLAYER_STATE_ROUNDS,
  RECENT_ROUNDS_MAX,
  VOIDED_ROUNDS_PAGE_MAX,
  recentRoundsResponseSchema,
  voidedRoundsResponseSchema,
} from '../bets-api.js';

/**
 * Internal HTTP API gateway -> bets service, MULTI-OPERATOR version (D-101, D-114, D-118).
 *
 * Same rules as the single-operator API (`../bets-api.ts`): the gateway sets the player itself
 * from the verified session, an expected refusal is a `200` with `outcome: 'REJECTED'`, every
 * route is idempotent, bodies are JSON. Three changes:
 * - a player is (`operatorId`, `playerId`): every request and answer that names a player names
 *   both, and a request without the operator is refused by the schema;
 * - money is an integer of MINOR units of the operator's currency, and the currency travels
 *   with it (`currency`): the bets service refuses a request whose currency is not the one of
 *   the operator (routing mistake between two operators; nothing is debited);
 * - routes are under `/internal/v2/`: the bets service serves v1 and v2 side by side while the
 *   gateway migrates (J6-M3, J6-Y1); v1 goes at J6-A2.
 * The schemas keep the names of the single-operator API on purpose: migrating is changing the
 * import to `@shivala/protocol/multi-operator`.
 */
export const BETS_INTERNAL_API = {
  placeBet: { method: 'POST', path: '/internal/v2/bets/place' },
  cancelBet: { method: 'POST', path: '/internal/v2/bets/cancel' },
  playerState: { method: 'POST', path: '/internal/v2/players/state' },
  recentRounds: { method: 'POST', path: '/internal/v2/rounds/recent' },
  voidedRounds: { method: 'POST', path: '/internal/v2/rounds/voided' },
  drawParameterSchedule: { method: 'POST', path: '/internal/v2/config/draw-parameters' },
} as const;

/** The player of a request: who, at which operator. Spread into every schema that names a player. */
const player = {
  operatorId: operatorIdSchema,
  playerId: playerIdSchema,
};

/** A bet as shown to its owner; amounts in minor units of `currency`. */
export const betViewSchema = v.pipe(
  v.strictObject({
    betId: betIdSchema,
    roundId: roundIdSchema,
    slot: slotSchema,
    currency: operatorCurrencySchema,
    amount: minorUnitsSchema,
    autoCashoutCents: v.nullable(autoCashoutCentsSchema),
    status: betStatusSchema,
    cashoutMultiplierCents: v.nullable(multiplierCentsSchema),
    /** Payout in minor units, rounded down to the minor unit (D-114), when `CASHED`; otherwise `null`. */
    payout: v.nullable(minorUnitsSchema),
  }),
  v.check((bet) => (bet.status === 'CASHED') === (bet.payout !== null && bet.cashoutMultiplierCents !== null), 'payout and multiplier are set exactly when the bet is CASHED'),
);
export type BetView = v.InferOutput<typeof betViewSchema>;

/** Last balance a wallet answer gave, in minor units of the operator's currency; `null` when unknown. Display only. */
const knownBalanceSchema = v.nullable(nonNegativeMinorUnitsSchema);

/** Codes that may refuse a bet: the single-operator ones and the two reserved for the platform (D-107). */
export const multiOperatorBetRejectionCodeSchema = v.union([betRejectionCodeSchema, reservedMultiOperatorErrorCodeSchema]);

export const placeBetRequestSchema = v.strictObject({
  requestId: requestIdSchema,
  ...player,
  roundId: roundIdSchema,
  slot: slotSchema,
  /** Currency of the session; must be the operator's. */
  currency: operatorCurrencySchema,
  amount: minorUnitsSchema,
  autoCashoutCents: v.nullable(autoCashoutCentsSchema),
});
export type PlaceBetRequest = v.InferOutput<typeof placeBetRequestSchema>;

export const placeBetResponseSchema = v.variant('outcome', [
  v.strictObject({ outcome: v.literal('ACCEPTED'), bet: betViewSchema, balance: knownBalanceSchema }),
  v.strictObject({
    outcome: v.literal('REJECTED'),
    code: multiOperatorBetRejectionCodeSchema,
    betId: v.nullable(betIdSchema),
    balance: knownBalanceSchema,
  }),
]);
export type PlaceBetResponse = v.InferOutput<typeof placeBetResponseSchema>;

export const cancelBetRequestSchema = v.strictObject({
  ...player,
  betId: betIdSchema,
});
export type CancelBetRequest = v.InferOutput<typeof cancelBetRequestSchema>;

export const cancelBetResponseSchema = v.variant('outcome', [
  v.strictObject({ outcome: v.literal('ACCEPTED'), bet: betViewSchema, balance: knownBalanceSchema }),
  v.strictObject({ outcome: v.literal('REJECTED'), code: cancelRejectionCodeSchema }),
]);
export type CancelBetResponse = v.InferOutput<typeof cancelBetResponseSchema>;

export const playerStateRequestSchema = v.strictObject({ ...player });
export type PlayerStateRequest = v.InferOutput<typeof playerStateRequestSchema>;

/** Same content and order rules as the single-operator answer (D-054, D-068, D-073, D-077). */
export const playerStateResponseSchema = v.pipe(
  v.strictObject({
    ...player,
    currency: operatorCurrencySchema,
    bets: v.array(betViewSchema),
    balance: knownBalanceSchema,
  }),
  v.check(({ bets }) => bets.every((bet) => holdsSlot(bet.status)), 'a CANCELLED bet holds no slot and is not listed (D-054)'),
  v.check(({ bets }) => new Set(bets.map((bet) => `${bet.roundId}:${String(bet.slot)}`)).size === bets.length, 'at most one bet per round and slot (D-054)'),
  v.check(({ bets }) => new Set(bets.map((bet) => bet.roundId)).size <= PLAYER_STATE_ROUNDS, 'bets of the two most recent rounds only (D-068)'),
  v.check(({ currency, bets }) => bets.every((bet) => bet.currency === currency), 'every bet of a player is in the currency of its operator'),
);
export type PlayerStateResponse = v.InferOutput<typeof playerStateResponseSchema>;

/** History of a room: the rounds are common to the operators of the room (D-102). */
export const recentRoundsRequestSchema = v.strictObject({
  roomId: roomIdSchema,
  limit: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(RECENT_ROUNDS_MAX)),
});
export type RecentRoundsRequest = v.InferOutput<typeof recentRoundsRequestSchema>;
/** Unchanged: a finished round carries nothing of an operator. */
export { recentRoundsResponseSchema, voidedRoundsResponseSchema };

export const voidedRoundsRequestSchema = v.strictObject({
  roomId: roomIdSchema,
  limit: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(VOIDED_ROUNDS_PAGE_MAX)),
  beforeChainIndex: v.nullable(v.pipe(v.number(), v.safeInteger(), v.minValue(0))),
});
export type VoidedRoundsRequest = v.InferOutput<typeof voidedRoundsRequestSchema>;

/** The announced changes a player of an operator may consult: those of its room and those of its operator. */
export const drawParameterScheduleRequestSchema = v.strictObject({
  operatorId: operatorIdSchema,
});
export type DrawParameterScheduleRequest = v.InferOutput<typeof drawParameterScheduleRequestSchema>;

/**
 * Values in force and announced changes of the five bound keys (D-055, D-063), for a player of
 * `operatorId`: the two draw parameters of its room, the three limits of its operator in minor
 * units of `currency`. A change of a limit carries minor units too.
 */
export const drawParameterScheduleResponseSchema = v.pipe(
  v.strictObject({
    asOfMs: wallClockMsSchema,
    roomId: roomIdSchema,
    operatorId: operatorIdSchema,
    currency: operatorCurrencySchema,
    current: roundDrawParametersSchema,
    currentLimits: v.strictObject({
      maxPayoutPerBet: minorUnitsSchema,
      maxBet: minorUnitsSchema,
      maxRoundExposure: minorUnitsSchema,
    }),
    changes: v.pipe(v.array(noticeBoundChangeSchema), v.maxLength(DRAW_PARAMETER_SCHEDULE_MAX)),
  }),
  v.check(({ currentLimits }) => currentLimits.maxBet <= currentLimits.maxPayoutPerBet, 'maxBet in force is at most maxPayoutPerBet in force (D-063 rule 5)'),
  v.check(({ asOfMs, changes }) => changes.every((change) => change.announcedAtMs <= asOfMs), 'a change is announced at or before asOfMs (EC-46 c)'),
);
export type DrawParameterScheduleResponse = v.InferOutput<typeof drawParameterScheduleResponseSchema>;
