import * as v from 'valibot';

import { OPERATOR_PLAY_STATES } from '../../internal/multi-operator/game-state.js';
import { launchTicketSchema } from '../../internal/multi-operator/launcher.js';
import { displayNameSchema } from '../../internal/session-admission.js';
import { ROOM_PLAY_STATES } from '../../internal/multi-operator/rooms.js';
import { operatorPublicConfigSchema, roomPublicConfigSchema } from '../../shared/config-scopes.js';
import { operatorCurrencySchema } from '../../shared/enums.js';
import { ERROR_CODES, RESERVED_MULTI_OPERATOR_ERROR_CODES, betRejectionCodeSchema, reservedMultiOperatorErrorCodeSchema } from '../../shared/error-codes.js';
import { CURRENCY_EXPONENTS, minorUnitsSchema } from '../../shared/money.js';
import { operatorIdSchema } from '../../shared/operators.js';
import { autoCashoutCentsSchema, multiplierCentsSchema, requestIdSchema, roundIdSchema, slotSchema, wallClockMsSchema } from '../../shared/primitives.js';
import {
  betCancelMessageSchema,
  betCashoutMessageSchema,
  parametersRequestMessageSchema,
  SESSION_OPEN_TOKEN_MAX_LENGTH,
  stateRequestMessageSchema,
  voidedRequestMessageSchema,
} from '../client-messages.js';
import { maskedNameSchema, protocolVersionSchema, publicRoundEntries } from '../common.js';
import {
  balanceUpdatedMessageSchema,
  betAcceptedMessageSchema,
  betCancelRejectedMessageSchema,
  betCancelledMessageSchema,
  betCashedMessageSchema,
  betCashoutRejectedMessageSchema,
  betStatusesAllowedIn,
  historyRoundsMessageSchema,
  parametersAnnouncedMessageSchema,
  parametersScheduleMessageSchema,
  roundCrashedMessageSchema,
  roundStartedMessageSchema,
  roundVoidedMessageSchema,
  sessionReplacedMessageSchema,
  stateSyncFieldsSchema,
  syncHeartbeatMessageSchema,
  voidedRoundsMessageSchema,
} from '../server-messages.js';

/**
 * PROTOCOL VERSION 8 (J6-Y1, D-111, D-114): the client <-> server protocol of the
 * MULTI-OPERATOR platform. docs/PROTOCOL.md §9 describes it message by message.
 *
 * What changes from version 7, and nothing else:
 * - `session.open` names the operator (`operatorId`) and carries a CREDENTIAL: the single-use
 *   launch ticket (`TICKET`, D-111) or the operator's session token (`TOKEN`, the `postMessage`
 *   alternative of D-111).
 * - Every amount of every frame is an integer of MINOR units of the currency of the session
 *   (the franc for XOF, the cent for EUR and USD, D-114). The field names do not change
 *   (`amount`, `payout`, `balance`). No frame carries a decimal.
 * - `state.sync` carries the currency of the session, its exponent, the public configuration of
 *   the player's OPERATOR (`operatorConfig`: currency, `minBet`, `maxBet`, `maxPayoutPerBet`) and
 *   the state of the game for this player (`gameState`: room, operator, player).
 * - The `publicConfig` of a round (`round.betting`, `round` of `state.sync`) is the ROOM's only
 *   (`growthRatePerMs`): the limits are each operator's, and come with `state.sync`.
 * - `feed.bet` and `feed.cashout` carry the `currency` of their amounts: the feed of a room is
 *   common to its operators (Q-36, D-117), masked names, no operator name.
 * - `game.state` (new): the room is paused or open again, the operator is suspended or active
 *   again, the player is excluded or allowed again (D-107).
 * - `error` and `bet.rejected` may carry the two codes of the platform, `GAME_SUSPENDED` and
 *   `PLAYER_EXCLUDED` (D-107). They join `ERROR_CODES` with the labels of the game client
 *   (J6-I7, commit of Awa); until then they are listed here.
 *
 * Messages that keep their version 7 form are REUSED as they are (the very same schema objects):
 * `bet.cancel`, `bet.cashout`, `state.request`, `parameters.request`, `voided.request`,
 * `round.started`, `round.crashed`, `round.voided`, `bet.accepted`, `bet.cashed`,
 * `bet.cancelled`, `bet.cancel_rejected`, `bet.cashout_rejected`, `sync.heartbeat`,
 * `session.replaced`, `history.rounds`, `balance.updated`, `parameters.announced`,
 * `parameters.schedule`, `voided.rounds`. Their amounts are read in minor units of the session.
 *
 * Coexistence (same principle as D-118): version 7 stays the root export of the package and the
 * form the game client speaks until J6-I7; the gateway speaks both while it lasts (a version 7
 * session is a session of the gateway's DEFAULT operator, in XOF). Version 7 goes at J6-A2.
 */
export const PROTOCOL_VERSION = 8;

// ---------------------------------------------------------------------------
// Codes
// ---------------------------------------------------------------------------

/** The codes a version 8 player may read: those of version 7 and the two of the platform. */
export const ERROR_CODES_V8 = [...ERROR_CODES, ...RESERVED_MULTI_OPERATOR_ERROR_CODES] as const;
export const errorCodeV8Schema = v.picklist(ERROR_CODES_V8);
export type ErrorCodeV8 = v.InferOutput<typeof errorCodeV8Schema>;

/** Codes that may refuse a `bet.place` in version 8. */
export const betRejectionCodeV8Schema = v.union([betRejectionCodeSchema, reservedMultiOperatorErrorCodeSchema]);

// ---------------------------------------------------------------------------
// Client -> server
// ---------------------------------------------------------------------------

/** How long the gateway waits for `session.open` (unchanged). */
export { SESSION_OPEN_TIMEOUT_MS } from '../client-messages.js';

/**
 * The credential of a version 8 session, one of two:
 * - `TICKET`: the launch ticket the platform gave the operator's server (`POST
 *   /operator/v1/launch`, D-111): 43 base64url characters, single use, valid 60 seconds. The
 *   recommended path. The page reads it from the launch URL and never stores it.
 * - `TOKEN`: the session token the operator gave its page (`postMessage`), for an operator that
 *   cannot call a server (alternative of D-111). Opaque, as in version 7.
 * Both lead to the same verified session (`operatorId`, `playerId`, pseudo, currency).
 */
export const sessionCredentialSchema = v.variant('kind', [
  v.strictObject({ kind: v.literal('TICKET'), ticket: launchTicketSchema }),
  v.strictObject({ kind: v.literal('TOKEN'), token: v.pipe(v.string(), v.minLength(1), v.maxLength(SESSION_OPEN_TOKEN_MAX_LENGTH)) }),
]);
export type SessionCredential = v.InferOutput<typeof sessionCredentialSchema>;

/**
 * FIRST frame of every connection (version 8). Same rules as version 7 (5 seconds, once, nothing
 * else before `state.sync`, never logged), plus: the operator is named, from the launch URL; a
 * ticket of ANOTHER operator, a ticket used, expired or unknown, a token the operator's wallet
 * refuses: `error` / `UNAUTHENTICATED`, close 4002, the player never learns which check failed.
 */
export const sessionOpenMessageSchema = v.strictObject({
  type: v.literal('session.open'),
  protocolVersion: protocolVersionSchema,
  /** Public identifier of the operator, as the launch URL gives it (`?operator=`). */
  operatorId: operatorIdSchema,
  credential: sessionCredentialSchema,
});
export type SessionOpenMessage = v.InferOutput<typeof sessionOpenMessageSchema>;

/** Place a bet. Same fields as version 7; `amount` in MINOR units of the currency of the session. */
export const betPlaceMessageSchema = v.strictObject({
  type: v.literal('bet.place'),
  roundId: roundIdSchema,
  slot: slotSchema,
  /** Stake in minor units of the session's currency: 1234 is 12.34 EUR, 1000 is 1 000 F CFA. */
  amount: minorUnitsSchema,
  autoCashout: v.nullable(autoCashoutCentsSchema),
  requestId: requestIdSchema,
});
export type BetPlaceMessage = v.InferOutput<typeof betPlaceMessageSchema>;

export {
  betCancelMessageSchema,
  betCashoutMessageSchema,
  parametersRequestMessageSchema,
  stateRequestMessageSchema,
  voidedRequestMessageSchema,
};

export const clientMessageSchema = v.variant('type', [
  betPlaceMessageSchema,
  betCancelMessageSchema,
  betCashoutMessageSchema,
  stateRequestMessageSchema,
  parametersRequestMessageSchema,
  voidedRequestMessageSchema,
  sessionOpenMessageSchema,
]);
export type ClientMessage = v.InferOutput<typeof clientMessageSchema>;
export type ClientMessageType = ClientMessage['type'];

// ---------------------------------------------------------------------------
// Server -> client
// ---------------------------------------------------------------------------

/** A round announced or in progress: the public round, the ROOM's public configuration, its opening instant. */
export const liveRoundEntries = {
  ...publicRoundEntries,
  publicConfig: roomPublicConfigSchema,
  openedAtMs: wallClockMsSchema,
} as const;

/** Betting opens. `publicConfig` is the room's: the growth rate of the curve. */
export const roundBettingMessageSchema = v.strictObject({
  type: v.literal('round.betting'),
  ...liveRoundEntries,
  closesAt: wallClockMsSchema,
});
export type RoundBettingMessage = v.InferOutput<typeof roundBettingMessageSchema>;

/**
 * Someone of the room placed a bet. The feed is common to the operators of the room (Q-36,
 * D-117): a masked name, never an operator, and the currency of the amount.
 */
export const feedBetMessageSchema = v.strictObject({
  type: v.literal('feed.bet'),
  roundId: roundIdSchema,
  player: maskedNameSchema,
  currency: operatorCurrencySchema,
  amount: minorUnitsSchema,
});
export type FeedBetMessage = v.InferOutput<typeof feedBetMessageSchema>;

/** Someone of the room cashed out; `amount` and `payout` in minor units of `currency`. */
export const feedCashoutMessageSchema = v.strictObject({
  type: v.literal('feed.cashout'),
  roundId: roundIdSchema,
  player: maskedNameSchema,
  currency: operatorCurrencySchema,
  amount: minorUnitsSchema,
  multiplier: multiplierCentsSchema,
  payout: minorUnitsSchema,
});
export type FeedCashoutMessage = v.InferOutput<typeof feedCashoutMessageSchema>;

/** Answer to `bet.place`: refused. Version 8 adds `GAME_SUSPENDED` and `PLAYER_EXCLUDED`. */
export const betRejectedMessageSchema = v.strictObject({
  type: v.literal('bet.rejected'),
  requestId: requestIdSchema,
  roundId: roundIdSchema,
  slot: slotSchema,
  code: betRejectionCodeV8Schema,
  betId: v.nullable(betAcceptedMessageSchema.entries.betId),
  balance: betAcceptedMessageSchema.entries.balance,
});
export type BetRejectedMessage = v.InferOutput<typeof betRejectedMessageSchema>;

/** Generic error. Version 8 adds `GAME_SUSPENDED` and `PLAYER_EXCLUDED`. */
export const errorMessageSchema = v.strictObject({
  type: v.literal('error'),
  code: errorCodeV8Schema,
  requestId: v.nullable(requestIdSchema),
});
export type ErrorMessage = v.InferOutput<typeof errorMessageSchema>;

/** State of the room for its players (D-107; pause at the end of the round, PROVISIONAL while Q-27 is open). */
export const roomPlayStateV8Schema = v.picklist(ROOM_PLAY_STATES);
/** State of the player's operator (D-107): `SUSPENDED` refuses new bets, accepted ones go to their end. */
export const operatorPlayStateV8Schema = v.picklist(OPERATOR_PLAY_STATES);
/** State of the player himself (D-107): `EXCLUDED` refuses his new bets, accepted ones go to their end. */
export const PLAYER_PLAY_STATES = ['ACTIVE', 'EXCLUDED'] as const;
export const playerPlayStateV8Schema = v.picklist(PLAYER_PLAY_STATES);

/** The state of the game as one player sees it: the three levels at once. */
export const gameStateSchema = v.strictObject({
  room: roomPlayStateV8Schema,
  operator: operatorPlayStateV8Schema,
  player: playerPlayStateV8Schema,
});
export type GameState = v.InferOutput<typeof gameStateSchema>;

/** The game is open for this player: room open, operator active, player active. */
export const GAME_STATE_OPEN = Object.freeze({ room: 'OPEN', operator: 'ACTIVE', player: 'ACTIVE' }) satisfies GameState;

/** `true` when a new bet of this player may be accepted as far as the state of the game goes. */
export function gameStateAllowsBets(state: GameState): boolean {
  return state.room !== 'PAUSED' && state.operator === 'ACTIVE' && state.player === 'ACTIVE';
}

/**
 * New in version 8 (D-107). One level of the state of the game changed:
 * - `ROOM` (to every player of the room): `PAUSE_REQUESTED` (the round in progress goes to its
 *   end, no round opens after it), `PAUSED`, or `OPEN` again;
 * - `OPERATOR` (to the players of ONE operator): `SUSPENDED` (new bets refused,
 *   `GAME_SUSPENDED`; accepted bets go to their end) or `ACTIVE` again;
 * - `PLAYER` (to one player): `EXCLUDED` (`PLAYER_EXCLUDED`) or `ACTIVE` again.
 * The reason typed by the staff is NEVER sent to a player. `sinceMs`: wall clock of the change.
 * Sent on the broadcast: it may be lost; `state.sync` carries all three levels.
 */
export const gameStateMessageSchema = v.variant('scope', [
  v.strictObject({ type: v.literal('game.state'), scope: v.literal('ROOM'), state: roomPlayStateV8Schema, sinceMs: wallClockMsSchema }),
  v.strictObject({ type: v.literal('game.state'), scope: v.literal('OPERATOR'), state: operatorPlayStateV8Schema, sinceMs: wallClockMsSchema }),
  v.strictObject({ type: v.literal('game.state'), scope: v.literal('PLAYER'), state: playerPlayStateV8Schema, sinceMs: wallClockMsSchema }),
]);
export type GameStateMessage = v.InferOutput<typeof gameStateMessageSchema>;

/** The three forms of the round of `state.sync`, with the room's `publicConfig`. Same rules as version 7. */
export const syncRoundBettingSchema = v.strictObject({ state: v.literal('BETTING'), ...liveRoundEntries, closesAt: wallClockMsSchema });
export const syncRoundRunningSchema = v.strictObject({ state: v.literal('RUNNING'), ...liveRoundEntries, startedAt: wallClockMsSchema });
export const syncRoundCrashedSchema = v.strictObject({
  state: v.literal('CRASHED'),
  ...liveRoundEntries,
  startedAt: wallClockMsSchema,
  crashPoint: multiplierCentsSchema,
  seed: roundCrashedMessageSchema.entries.seed,
});
export const syncRoundSettledSchema = v.strictObject({
  state: v.literal('SETTLED'),
  ...liveRoundEntries,
  startedAt: v.nullable(wallClockMsSchema),
  voided: v.boolean(),
  crashPoint: multiplierCentsSchema,
  seed: roundCrashedMessageSchema.entries.seed,
});
export const syncRoundSchema = v.variant('state', [syncRoundBettingSchema, syncRoundRunningSchema, syncRoundCrashedSchema, syncRoundSettledSchema]);
export type SyncRound = v.InferOutput<typeof syncRoundSchema>;

/** ISO 4217 exponent of a currency of the contract: 0, 2... */
const exponentSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(4));

/**
 * Complete state for one player (connection, reconnection, `state.request`). Every rule of
 * version 7 (EC-38, D-054, D-062, D-077) and, new in version 8:
 * - `currency` is the currency of the session, `currencyExponent` its exponent
 *   (`CURRENCY_EXPONENTS`): the client shows `amount / 10^exponent` units ("12,34 €") and
 *   converts what is typed with `parseDecimalAmount`;
 * - `operatorConfig` is the public configuration of the player's operator, in that currency
 *   (`minBet`, `maxBet`, `maxPayoutPerBet` in minor units); it is never another operator's;
 * - `gameState` says whether the room is paused, the operator suspended, the player excluded;
 * - `displayName` is the player's own pseudo, the one his operator gave (D-124), or
 *   `DISPLAY_NAME_FALLBACK` ("Joueur") when it gave none; never his identifier. The gateway
 *   always sends it; the schema keeps it OPTIONAL until J6-A2, so that a client or a double
 *   written before it still compiles (then it becomes required).
 */
export const stateSyncMessageSchema = v.pipe(
  v.strictObject({
    ...stateSyncFieldsSchema.entries,
    round: v.nullable(syncRoundSchema),
    currency: operatorCurrencySchema,
    currencyExponent: exponentSchema,
    operatorConfig: operatorPublicConfigSchema,
    gameState: gameStateSchema,
    displayName: v.optional(displayNameSchema),
  }),
  v.check(({ currency, currencyExponent }) => CURRENCY_EXPONENTS[currency] === currencyExponent, 'state.sync: currencyExponent is the exponent of currency (D-114)'),
  v.check(({ currency, operatorConfig }) => operatorConfig.currency === currency, 'state.sync: operatorConfig is in the currency of the session'),
  v.check(
    ({ round, bets }) => (round === null ? bets.length === 0 : bets.every((bet) => bet.roundId === round.roundId)),
    'state.sync: bets holds only bets of round, and none when there is no round',
  ),
  v.check(({ round, bets }) => {
    if (round === null) return true;
    const allowed = betStatusesAllowedIn(round);
    return bets.every((bet) => allowed.includes(bet.status));
  }, 'state.sync: a bet of bets has a status that the state of round does not allow'),
  v.check(
    ({ round, previousRoundBets }) =>
      new Set(previousRoundBets.map((bet) => bet.roundId)).size <= 1 && previousRoundBets.every((bet) => bet.roundId !== round?.roundId),
    'state.sync: previousRoundBets holds bets of one round, which is not round',
  ),
  v.check(({ bets, previousRoundBets }) => {
    const betIds = [...bets, ...previousRoundBets].map((bet) => bet.betId);
    return new Set(betIds).size === betIds.length;
  }, 'state.sync: a bet is listed once'),
);
export type StateSyncMessage = v.InferOutput<typeof stateSyncMessageSchema>;

/** Identifier of the round of a version 8 `state.sync` whose outcome is still secret, or `null`. */
export function openRoundIdOf(sync: StateSyncMessage): string | null {
  const round = sync.round;
  return round !== null && (round.state === 'BETTING' || round.state === 'RUNNING') ? round.roundId : null;
}

export {
  balanceUpdatedMessageSchema,
  betAcceptedMessageSchema,
  betCancelRejectedMessageSchema,
  betCancelledMessageSchema,
  betCashedMessageSchema,
  betCashoutRejectedMessageSchema,
  historyRoundsMessageSchema,
  parametersAnnouncedMessageSchema,
  parametersScheduleMessageSchema,
  roundCrashedMessageSchema,
  roundStartedMessageSchema,
  roundVoidedMessageSchema,
  sessionReplacedMessageSchema,
  syncHeartbeatMessageSchema,
  voidedRoundsMessageSchema,
};

export const serverMessageSchema = v.variant('type', [
  roundBettingMessageSchema,
  roundStartedMessageSchema,
  roundCrashedMessageSchema,
  roundVoidedMessageSchema,
  feedBetMessageSchema,
  feedCashoutMessageSchema,
  betAcceptedMessageSchema,
  betRejectedMessageSchema,
  betCashedMessageSchema,
  betCancelledMessageSchema,
  betCancelRejectedMessageSchema,
  betCashoutRejectedMessageSchema,
  stateSyncMessageSchema,
  syncHeartbeatMessageSchema,
  errorMessageSchema,
  sessionReplacedMessageSchema,
  historyRoundsMessageSchema,
  balanceUpdatedMessageSchema,
  parametersAnnouncedMessageSchema,
  parametersScheduleMessageSchema,
  voidedRoundsMessageSchema,
  gameStateMessageSchema,
]);
export type ServerMessage = v.InferOutput<typeof serverMessageSchema>;
export type ServerMessageType = ServerMessage['type'];

/** Every operator currency with its exponent, for a client that wants the table. */
export { CURRENCY_EXPONENTS };
