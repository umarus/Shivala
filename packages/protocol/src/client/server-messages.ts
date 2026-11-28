import * as v from 'valibot';

import { cashoutKindSchema, roundStateSchema } from '../shared/enums.js';
import {
  betRejectionCodeSchema,
  cancelRejectionCodeSchema,
  cashoutRejectionCodeSchema,
  errorCodeSchema,
} from '../shared/error-codes.js';
import {
  amountXofSchema,
  autoCashoutCentsSchema,
  balanceXofSchema,
  betIdSchema,
  multiplierCentsSchema,
  requestIdSchema,
  roundIdSchema,
  seedSchema,
  slotSchema,
  wallClockMsSchema,
} from '../shared/primitives.js';
import type { RoundId } from '../shared/primitives.js';
import { holdsSlot } from '../shared/transitions.js';
import { RECENT_ROUNDS_MAX } from '../internal/bets-api.js';
import {
  liveRoundEntries,
  maskedNameSchema,
  playerBetSchema,
  protocolVersionSchema,
  publicRoundEntries,
} from './common.js';

/**
 * Server -> client messages (SPEC §5 and the additions of docs/PROTOCOL.md §6).
 *
 * Secrecy rule (SPEC §3, §9): `round.crashed` is the first message of a round that may carry
 * its crash point or its seed. Every message that can be sent earlier is a strict object with
 * no field able to hold either of them; `secrecy.test.ts` proves it on the schemas.
 */

/**
 * Balance known when the message is built, or `null` when the wallet could not be read.
 * Display only: the game holds no balance (SPEC §6).
 */
const knownBalanceSchema = v.nullable(balanceXofSchema);

// ---------------------------------------------------------------------------
// Round life cycle, sent to everyone
// ---------------------------------------------------------------------------

/**
 * Betting opens. Carries the draw parameters of the round (`houseEdgeBps`,
 * `maxMultiplierCents`: product decision D-039) and the public part of its configuration
 * (`publicConfig`: D-046). Both are additions to SPEC §5.
 */
export const roundBettingMessageSchema = v.strictObject({
  type: v.literal('round.betting'),
  ...liveRoundEntries,
  /** Indicative wall-clock end of betting. The engine's own clock decides (D-035). */
  closesAt: wallClockMsSchema,
});
export type RoundBettingMessage = v.InferOutput<typeof roundBettingMessageSchema>;

/** The run starts. The client animates the curve from `startedAt` (SPEC §3). */
export const roundStartedMessageSchema = v.strictObject({
  type: v.literal('round.started'),
  roundId: roundIdSchema,
  /** Server wall-clock time of the start of the run. */
  startedAt: wallClockMsSchema,
});
export type RoundStartedMessage = v.InferOutput<typeof roundStartedMessageSchema>;

/** The round stopped: first message allowed to carry the crash point and the seed. */
export const roundCrashedMessageSchema = v.strictObject({
  type: v.literal('round.crashed'),
  roundId: roundIdSchema,
  /** Crash point in hundredths (100 = 1.00x). */
  crashPoint: multiplierCentsSchema,
  seed: seedSchema,
});
export type RoundCrashedMessage = v.InferOutput<typeof roundCrashedMessageSchema>;

/**
 * Addition to SPEC §5. The round is voided (SPEC §8, "Pannes"): confirmed cashouts stand, bets
 * still pending or active are refunded. The seed is revealed anyway.
 */
export const roundVoidedMessageSchema = v.strictObject({
  type: v.literal('round.voided'),
  roundId: roundIdSchema,
  voidedInState: v.picklist(['BETTING', 'RUNNING']),
  /** Crash point the round would have had, in hundredths, so that it can still be verified. */
  crashPoint: multiplierCentsSchema,
  seed: seedSchema,
});
export type RoundVoidedMessage = v.InferOutput<typeof roundVoidedMessageSchema>;

// ---------------------------------------------------------------------------
// Public feed, sent to everyone
// ---------------------------------------------------------------------------

/** Someone placed a bet. */
export const feedBetMessageSchema = v.strictObject({
  type: v.literal('feed.bet'),
  roundId: roundIdSchema,
  player: maskedNameSchema,
  amount: amountXofSchema,
});
export type FeedBetMessage = v.InferOutput<typeof feedBetMessageSchema>;

/** Someone cashed out. */
export const feedCashoutMessageSchema = v.strictObject({
  type: v.literal('feed.cashout'),
  roundId: roundIdSchema,
  player: maskedNameSchema,
  /** Stake of the bet, in XOF. */
  amount: amountXofSchema,
  /** Cashout multiplier in hundredths. */
  multiplier: multiplierCentsSchema,
  payout: amountXofSchema,
});
export type FeedCashoutMessage = v.InferOutput<typeof feedCashoutMessageSchema>;

// ---------------------------------------------------------------------------
// Answers to one player
// ---------------------------------------------------------------------------

/** Answer to `bet.place`: the bet is debited and registered by the engine; it plays. */
export const betAcceptedMessageSchema = v.strictObject({
  type: v.literal('bet.accepted'),
  requestId: requestIdSchema,
  betId: betIdSchema,
  roundId: roundIdSchema,
  slot: slotSchema,
  amount: amountXofSchema,
  autoCashout: v.nullable(autoCashoutCentsSchema),
  balance: knownBalanceSchema,
});
export type BetAcceptedMessage = v.InferOutput<typeof betAcceptedMessageSchema>;

/**
 * Answer to `bet.place`: refused; any debit taken for it is rolled back (D-057). The slot is
 * not taken by the refused bet: the player may bet on it at once, in the same round, with a new
 * `requestId` (D-054).
 */
export const betRejectedMessageSchema = v.strictObject({
  type: v.literal('bet.rejected'),
  requestId: requestIdSchema,
  roundId: roundIdSchema,
  slot: slotSchema,
  code: betRejectionCodeSchema,
  /** Identifier of the refused bet when one was recorded, otherwise `null`. */
  betId: v.nullable(betIdSchema),
  balance: knownBalanceSchema,
});
export type BetRejectedMessage = v.InferOutput<typeof betRejectedMessageSchema>;

/** A cashout is confirmed, whether asked by the player, automatic or forced. */
export const betCashedMessageSchema = v.strictObject({
  type: v.literal('bet.cashed'),
  betId: betIdSchema,
  roundId: roundIdSchema,
  /** `requestId` of the player's `bet.cashout` when `kind` is `MANUAL`, otherwise `null`. */
  requestId: v.nullable(requestIdSchema),
  kind: cashoutKindSchema,
  /** Cashout multiplier in hundredths. */
  multiplier: multiplierCentsSchema,
  payout: amountXofSchema,
  /**
   * Last balance returned by the wallet that the bets service knows, or `null`. Never a balance
   * to which the game added the payout: the game computes no balance (D-062, EC-42, R-11).
   */
  balance: knownBalanceSchema,
});
export type BetCashedMessage = v.InferOutput<typeof betCashedMessageSchema>;

/**
 * Addition to SPEC §5. Answer to `bet.cancel`: the bet is cancelled, its debit rolled back. Its
 * slot is free again: the player may bet on it at once, in the same round, with a new
 * `requestId` (D-054). No `requestId` here: `bet.cancel` has none, `betId` names the request
 * (D-062). Every replay of a successful cancellation gets this message again.
 */
export const betCancelledMessageSchema = v.strictObject({
  type: v.literal('bet.cancelled'),
  betId: betIdSchema,
  roundId: roundIdSchema,
  balance: knownBalanceSchema,
});
export type BetCancelledMessage = v.InferOutput<typeof betCancelledMessageSchema>;

/**
 * Addition to SPEC §5. Answer to `bet.cancel`: refused; the bet is unchanged. A refusal is not
 * remembered: it reflects the state of the bet at each call (D-062). `betId` names the request.
 */
export const betCancelRejectedMessageSchema = v.strictObject({
  type: v.literal('bet.cancel_rejected'),
  betId: betIdSchema,
  code: cancelRejectionCodeSchema,
});
export type BetCancelRejectedMessage = v.InferOutput<typeof betCancelRejectedMessageSchema>;

/**
 * Addition to SPEC §5. Answer to `bet.cashout`: refused by the engine (D-036). The code
 * `CASHOUT_TOO_LATE` is never sent before the engine itself has seen the round stop.
 */
export const betCashoutRejectedMessageSchema = v.strictObject({
  type: v.literal('bet.cashout_rejected'),
  betId: betIdSchema,
  requestId: requestIdSchema,
  code: cashoutRejectionCodeSchema,
});
export type BetCashoutRejectedMessage = v.InferOutput<typeof betCashoutRejectedMessageSchema>;

// ---------------------------------------------------------------------------
// State of the game for one player (connection and reconnection)
// ---------------------------------------------------------------------------

/**
 * Round in progress, one variant per state, so that the crash point and the seed cannot be
 * written before the round has crashed: the `BETTING` and `RUNNING` variants have no such field.
 */
export const syncRoundBettingSchema = v.strictObject({
  state: v.literal('BETTING'),
  ...liveRoundEntries,
  closesAt: wallClockMsSchema,
});

export const syncRoundRunningSchema = v.strictObject({
  state: v.literal('RUNNING'),
  ...liveRoundEntries,
  startedAt: wallClockMsSchema,
});

export const syncRoundCrashedSchema = v.strictObject({
  state: v.literal('CRASHED'),
  ...liveRoundEntries,
  startedAt: wallClockMsSchema,
  crashPoint: multiplierCentsSchema,
  seed: seedSchema,
});

export const syncRoundSettledSchema = v.strictObject({
  state: v.literal('SETTLED'),
  ...liveRoundEntries,
  /** `null` when the round was voided during `BETTING`. */
  startedAt: v.nullable(wallClockMsSchema),
  /** `true` when the round was voided: bets were refunded, there was no crash. */
  voided: v.boolean(),
  crashPoint: multiplierCentsSchema,
  seed: seedSchema,
});

export const syncRoundSchema = v.variant('state', [
  syncRoundBettingSchema,
  syncRoundRunningSchema,
  syncRoundCrashedSchema,
  syncRoundSettledSchema,
]);
export type SyncRound = v.InferOutput<typeof syncRoundSchema>;

/**
 * A list of bets as the internal `playerState` route returns them (D-054, D-062): only bets that
 * hold a slot (`holdsSlot`: never a `CANCELLED` one), at most one per round and slot.
 */
const slotHoldingBetsSchema = v.pipe(
  v.array(playerBetSchema),
  v.check((bets) => bets.every((bet) => holdsSlot(bet.status)), 'a CANCELLED bet holds no slot and is not listed (D-054)'),
  v.check(
    (bets) => new Set(bets.map((bet) => `${bet.roundId}:${String(bet.slot)}`)).size === bets.length,
    'at most one bet per round and slot (D-054)',
  ),
);

/** Complete state, sent at connection and reconnection (SPEC §5, §9). */
export const stateSyncMessageSchema = v.strictObject({
  type: v.literal('state.sync'),
  protocolVersion: protocolVersionSchema,
  /** Server wall-clock time when the message was built: reference for `closesAt`, `startedAt`. */
  serverTime: wallClockMsSchema,
  /** Round in progress, or `null` when the game has no round (engine starting or failing over). */
  round: v.nullable(syncRoundSchema),
  /**
   * The player's bets that hold a slot in that round: at most one per slot, never a `CANCELLED`
   * one (a cancelled or refused bet frees its slot and is not listed, D-054). Empty when there
   * is none.
   */
  bets: slotHoldingBetsSchema,
  /**
   * The player's bets that hold a slot in the most recently ended round, when that round is
   * not `round` itself (D-062, EC-27): same rule as `bets`. Empty when the player had none, or
   * when `round` is itself the most recently ended round. A client that reconnects after the
   * end of a round learns here whether its cashout was confirmed.
   */
  previousRoundBets: slotHoldingBetsSchema,
  balance: knownBalanceSchema,
});
export type StateSyncMessage = v.InferOutput<typeof stateSyncMessageSchema>;

// ---------------------------------------------------------------------------
// Other additions to SPEC §5
// ---------------------------------------------------------------------------

/**
 * Synchronisation heartbeat, every `syncIntervalMs` (SPEC §5: "heure serveur"). `roundId` and
 * `state` let a client notice that it missed a `round.*` message.
 */
export const syncHeartbeatMessageSchema = v.strictObject({
  type: v.literal('sync.heartbeat'),
  serverTime: wallClockMsSchema,
  roundId: v.nullable(roundIdSchema),
  state: v.nullable(roundStateSchema),
});
export type SyncHeartbeatMessage = v.InferOutput<typeof syncHeartbeatMessageSchema>;

/**
 * Generic error: the request could not be handled (invalid message, rate limit, service
 * down...). Carries a stable code only, never an internal message (CONVENTIONS §7).
 */
export const errorMessageSchema = v.strictObject({
  type: v.literal('error'),
  code: errorCodeSchema,
  /** `requestId` of the faulty request when it could be read, otherwise `null`. */
  requestId: v.nullable(requestIdSchema),
});
export type ErrorMessage = v.InferOutput<typeof errorMessageSchema>;

/**
 * Another connection of the same account took over (R-6, D-024). Last message on this
 * connection: the server then closes it with `WS_CLOSE_CODES.sessionReplaced`. The player's
 * bets are untouched. The client must not reconnect on its own.
 */
export const sessionReplacedMessageSchema = v.strictObject({
  type: v.literal('session.replaced'),
  code: v.literal('SESSION_REPLACED'),
});
export type SessionReplacedMessage = v.InferOutput<typeof sessionReplacedMessageSchema>;

/**
 * Identifier of the round of a `state.sync` whose outcome is still secret (`BETTING` or
 * `RUNNING`), or `null`. It is the value `history.rounds.openRoundId` must have when both
 * messages are built for the same connection: the gateway fills it with this function, the
 * client checks it with this function.
 */
export function openRoundIdOf(sync: StateSyncMessage): RoundId | null {
  const round = sync.round;
  return round !== null && (round.state === 'BETTING' || round.state === 'RUNNING') ? round.roundId : null;
}

/** Most rounds a `history.rounds` message may carry: the size of one `recentRounds` answer (D-047). */
export const HISTORY_MAX_ROUNDS = RECENT_ROUNDS_MAX;

/**
 * A finished round, with everything needed to verify it (apart from the public salt). Client
 * form of the internal `ArchivedRoundView` (D-047): `crashPointCents` is renamed `crashPoint`.
 */
export const historyRoundSchema = v.strictObject({
  ...publicRoundEntries,
  crashPoint: multiplierCentsSchema,
  seed: seedSchema,
  /** `true` when the round was voided: `crashPoint` is the one it would have had. */
  voided: v.boolean(),
});
export type HistoryRound = v.InferOutput<typeof historyRoundSchema>;

/**
 * Latest finished rounds, most recent first. Sent once, right after `state.sync`.
 *
 * This message carries crash points and seeds and is sent while a round may be in progress
 * (EC-25). The schema therefore makes its sender name the round whose outcome is still secret
 * (`openRoundId`, see `openRoundIdOf`) and refuses the message when that round is listed, or
 * when a round is listed twice. A list that reveals the round in progress is not a valid
 * message: `parseServerMessage` rejects it, on the server before sending and in the client.
 */
export const historyRoundsMessageSchema = v.pipe(
  v.strictObject({
    type: v.literal('history.rounds'),
    /**
     * Round in `BETTING` or `RUNNING` when the list was built, or `null` when there is none.
     * Equal to `openRoundIdOf` of the `state.sync` sent just before on the same connection.
     */
    openRoundId: v.nullable(roundIdSchema),
    rounds: v.pipe(v.array(historyRoundSchema), v.maxLength(HISTORY_MAX_ROUNDS)),
  }),
  v.check(
    (message) => message.rounds.every((round) => round.roundId !== message.openRoundId),
    'history.rounds must not list the round in progress (openRoundId)',
  ),
  v.check(
    (message) => new Set(message.rounds.map((round) => round.roundId)).size === message.rounds.length,
    'history.rounds must not list a round twice',
  ),
);
export type HistoryRoundsMessage = v.InferOutput<typeof historyRoundsMessageSchema>;

/**
 * WebSocket close codes set by the gateway (application range 4000-4999).
 * Addition to SPEC §5.
 */
export const WS_CLOSE_CODES = {
  /** Sent after `session.replaced`. The client must not reconnect on its own. */
  sessionReplaced: 4001,
} as const;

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
]);
export type ServerMessage = v.InferOutput<typeof serverMessageSchema>;
export type ServerMessageType = ServerMessage['type'];
