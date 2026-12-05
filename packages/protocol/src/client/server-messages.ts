import * as v from 'valibot';

import {
  drawParameterChangeSchema,
  DRAW_PARAMETER_NOTICE_MS,
  NOTICE_BOUND_GAME_CONFIG_KEYS,
  NOTICE_BOUND_PENDING_CHANGES_MAX,
  NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY,
} from '../shared/draw-parameter-notice.js';
import { cashoutKindSchema, roundStateSchema, roundVoidReasonSchema } from '../shared/enums.js';
import type { BetStatus, WalletTxType } from '../shared/enums.js';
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
  chainIndexSchema,
  multiplierCentsSchema,
  requestIdSchema,
  roundIdSchema,
  seedSchema,
  slotSchema,
  wallClockMsSchema,
} from '../shared/primitives.js';
import type { RoundId } from '../shared/primitives.js';
import type { ErrorCode } from '../shared/error-codes.js';
import { BET_STATUS_TRANSITIONS, holdsSlot } from '../shared/transitions.js';
import {
  archivedRoundViewSchema,
  DRAW_PARAMETER_SCHEDULE_MAX,
  drawParameterScheduleResponseSchema,
  RECENT_ROUNDS_MAX,
  VOIDED_ROUNDS_PAGE_MAX,
  voidedRoundsResponseSchema,
  voidedRoundViewSchema,
} from '../internal/bets-api.js';
import { liveRoundEntries, maskedNameSchema, playerBetSchema, protocolVersionSchema } from './common.js';

/**
 * Server -> client messages (SPEC §5 and the additions of docs/PROTOCOL.md §6).
 *
 * Secrecy rule (SPEC §3, §9): `round.crashed` is the first message of a round that may carry
 * its crash point or its seed. Every message that can be sent earlier is a strict object with
 * no field able to hold either of them; `secrecy.test.ts` proves it on the schemas. The two
 * lists of ended rounds that are sent while a round may be in progress (`history.rounds`,
 * `voided.rounds`) name that round and are refused when they list it. What they say of an ended
 * round (its seed, its rank in the chain, the instant it was opened) tells nothing of the round
 * in progress nor of a round to come: PROTOCOL.md §2.4, `secrecy.test.ts`.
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
 * still pending or active are refunded. The seed is revealed anyway. `reason` is the one the
 * engine declares in `engine.round_voided`, the same that enters the public log (D-056).
 */
export const roundVoidedMessageSchema = v.strictObject({
  type: v.literal('round.voided'),
  roundId: roundIdSchema,
  reason: roundVoidReasonSchema,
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

/**
 * Wallet movements after which the bets service learns a balance without asking for it: the
 * wallet returns the balance in its answer to `credit` and to `rollback` (SPEC §6).
 */
export const BALANCE_UPDATE_CAUSES = ['CREDIT', 'ROLLBACK'] as const satisfies readonly WalletTxType[];
export type BalanceUpdateCause = (typeof BALANCE_UPDATE_CAUSES)[number];

/**
 * Statuses a bet can have once the wallet movement `cause` was owed to it, read from the table of
 * transitions: `CREDIT` -> `CASHED`; `ROLLBACK` -> `CANCELLED` (refused or cancelled bet) or
 * `REFUNDED` (voided round).
 */
export function betStatusesAfterWalletMovement(cause: BalanceUpdateCause): readonly BetStatus[] {
  return [
    ...new Set(
      BET_STATUS_TRANSITIONS.filter((transition) => transition.walletMovement === cause).map((transition) => transition.to),
    ),
  ];
}

/**
 * Addition to SPEC §5 (J2-Y1, D-071). A credit or a rollback of the player has succeeded at
 * the wallet: `balance` is the balance the wallet returned in that very answer, and `bet` is the
 * bet the movement belongs to, as recorded when the answer arrived. No call to the wallet is
 * made for this message. A player who stayed connected learns here his balance after a payout
 * or a refund, the `REFUNDED` status of a bet of a voided round, and, a second time, a cashout
 * whose `bet.cashed` was lost (EC-27, EC-42).
 *
 * Sent on the broadcast, to the player: it may be lost; `state.sync` catches up.
 */
export const balanceUpdatedMessageSchema = v.pipe(
  v.strictObject({
    type: v.literal('balance.updated'),
    /** Balance returned by the wallet in its answer to the movement. Never computed by the game. */
    balance: balanceXofSchema,
    cause: v.picklist(BALANCE_UPDATE_CAUSES),
    bet: playerBetSchema,
  }),
  v.check(
    (message) => betStatusesAfterWalletMovement(message.cause).includes(message.bet.status),
    'balance.updated: a CREDIT belongs to a CASHED bet, a ROLLBACK to a CANCELLED or REFUNDED bet',
  ),
);
export type BalanceUpdatedMessage = v.InferOutput<typeof balanceUpdatedMessageSchema>;

// ---------------------------------------------------------------------------
// State of the game for one player (connection, reconnection, `state.request`)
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

/**
 * What of a round of `state.sync` decides the statuses its bets may have: its state, and for a
 * `SETTLED` round whether it was voided and had started. Any version of the round fits (the
 * version 8 round differs from version 7 by its `publicConfig` only).
 */
export type RoundOutcomeState =
  | { readonly state: 'BETTING' | 'RUNNING' | 'CRASHED' }
  | { readonly state: 'SETTLED'; readonly voided: boolean; readonly startedAt: number | null };

/**
 * Statuses a bet of the player may have in `bets`, given the round it belongs to (EC-38).
 *
 * A status may lag behind the round (the two are read from two sources, the bets first): a bet
 * still `PENDING` or `ACTIVE` in a round that has ended is allowed, the client asks again. A
 * status may never be ahead of the round, nor contradict it:
 * - no outcome (`CASHED`, `LOST`, `REFUNDED`) while the round is in `BETTING`;
 * - no `LOST` and no `REFUNDED` while the round is in `RUNNING`: either would tell that the
 *   round has ended before the message says so;
 * - `REFUNDED` only in a voided round, `LOST` only in a round that crashed;
 * - no `CASHED` in a round voided before its start.
 */
export function betStatusesAllowedIn(round: RoundOutcomeState): readonly BetStatus[] {
  switch (round.state) {
    case 'BETTING':
      return ['PENDING', 'ACTIVE'];
    case 'RUNNING':
      return ['PENDING', 'ACTIVE', 'CASHED'];
    case 'CRASHED':
      return ['PENDING', 'ACTIVE', 'CASHED', 'LOST'];
    case 'SETTLED':
      if (!round.voided) return ['PENDING', 'ACTIVE', 'CASHED', 'LOST'];
      return round.startedAt === null ? ['PENDING', 'ACTIVE', 'REFUNDED'] : ['PENDING', 'ACTIVE', 'CASHED', 'REFUNDED'];
  }
}

/** Fields of `state.sync`. The message itself is `stateSyncMessageSchema`, which adds the rules that tie them. */
export const stateSyncFieldsSchema = v.strictObject({
  type: v.literal('state.sync'),
  protocolVersion: protocolVersionSchema,
  /** Server wall-clock time when the message was built: reference for `closesAt`, `startedAt`. */
  serverTime: wallClockMsSchema,
  /** Round in progress, or `null` when the game has no round (engine starting or failing over). */
  round: v.nullable(syncRoundSchema),
  /**
   * The player's bets that hold a slot in `round`, and in no other round: at most one per slot,
   * never a `CANCELLED` one (a cancelled or refused bet frees its slot and is not listed,
   * D-054), each in a status that `round` allows (`betStatusesAllowedIn`). Empty when there is
   * none, and always empty when `round` is `null`.
   */
  bets: slotHoldingBetsSchema,
  /**
   * The player's bets that hold a slot in ONE other round. `playerState` returns the bets of the
   * two most recent rounds, most recent round first (D-068, D-077): this list holds the bets of
   * the FIRST round of that answer that is not `round` (`splitPlayerStateBets`, EC-27). Same
   * form as `bets`. Empty when the answer holds no other round. The state of `round` does not
   * empty it: while `round` is `CRASHED` or `SETTLED` its own bets are in `bets` and the bets of
   * the round before are still listed here, so that a client that reconnects between two rounds
   * still learns that its cashout was confirmed. When `round` is `null`, or is a round that the
   * bets service has not recorded yet, it is the most recent round where the player has a bet.
   */
  previousRoundBets: slotHoldingBetsSchema,
  balance: knownBalanceSchema,
});

/**
 * Complete state (SPEC §5, §9). Sent at connection and reconnection, and in answer to
 * `state.request` (J2-Y1): a player who stayed connected asks for his personal result without
 * reconnecting.
 *
 * The schema refuses the states that cannot exist (EC-38, D-062): a bet of `bets` that is not a
 * bet of `round`, or whose status `round` does not allow (a `LOST` or `REFUNDED` bet in a
 * `RUNNING` round); bets of two different rounds, or of `round` itself, in `previousRoundBets`;
 * the same bet twice; bets of a round in progress when there is no round.
 */
export const stateSyncMessageSchema = v.pipe(
  stateSyncFieldsSchema,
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
      new Set(previousRoundBets.map((bet) => bet.roundId)).size <= 1 &&
      previousRoundBets.every((bet) => bet.roundId !== round?.roundId),
    'state.sync: previousRoundBets holds bets of one round, which is not round',
  ),
  v.check(({ bets, previousRoundBets }) => {
    const betIds = [...bets, ...previousRoundBets].map((bet) => bet.betId);
    return new Set(betIds).size === betIds.length;
  }, 'state.sync: a bet is listed once'),
);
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
 * How the gateway splits the `bets` of a `playerState` answer between the two lists of
 * `state.sync` (D-077, point 2). The answer lists the bets of the most recent round first, then
 * those of the round before; a bet carries `roundId` and no chain index, so the ORDER of the
 * answer is the only thing that says which round is the most recent.
 *
 * - `bets`: the bets whose `roundId` is `roundId`, the round of the public snapshot. None when
 *   `roundId` is `null`.
 * - `previousRoundBets`: the bets of the FIRST round of the answer that is not `roundId`. When
 *   the snapshot has no round, or a round the bets service has not recorded yet, that is the
 *   most recent round where the player has a bet.
 *
 * The bets of a third round, if any, are dropped. The order inside a round is kept. Nothing is
 * computed: the function only reads `roundId`.
 */
export function splitPlayerStateBets<Bet extends { readonly roundId: string }>(
  betsMostRecentRoundFirst: readonly Bet[],
  roundId: RoundId | null,
): { bets: Bet[]; previousRoundBets: Bet[] } {
  const previousRoundId = betsMostRecentRoundFirst.find((bet) => bet.roundId !== roundId)?.roundId;
  return {
    bets: roundId === null ? [] : betsMostRecentRoundFirst.filter((bet) => bet.roundId === roundId),
    previousRoundBets: betsMostRecentRoundFirst.filter((bet) => bet.roundId === previousRoundId),
  };
}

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
 * form of the internal `ArchivedRoundView` (D-047, D-071): the same fields, reused as they are,
 * `crashPointCents` renamed `crashPoint` (D-045).
 *
 * Since version 6 it carries `chainIndex` and `openedAtMs`:
 * - `openedAtMs` is the instant the round was opened (the number of its `round.betting`): with
 *   it the notice period is checked on an archived round as on a live one
 *   (`mayRoundUseNoticeBoundChange`);
 * - `chainIndex` is the rank of its seed in the chain: two listed rounds whose ranks differ by 1
 *   are neighbours, and the `seedHash` of the later one is the `seed` of the earlier one.
 *
 * Secrecy. Both describe a round whose outcome is public. The rank is a counter: it says which
 * seed of the chain was used, and the chain is played towards the preimages (the seed of rank
 * i is the SHA-256 of the seed of rank i + 1), so a revealed seed and its rank give nothing of
 * the next seed. No field of an entry names or describes another round.
 */
export const historyRoundSchema = v.strictObject({
  ...v.omit(archivedRoundViewSchema, ['crashPointCents']).entries,
  /** Crash point in hundredths; for a voided round, the one it would have had. */
  crashPoint: multiplierCentsSchema,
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
 *
 * Order (version 6, D-071): strictly decreasing `chainIndex`, as in the source (`recentRounds`).
 * A gap between two neighbours is not refused: it can be read (difference above 1).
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
  v.check(
    (message) => message.rounds.every((round, index) => index === 0 || round.chainIndex < (message.rounds[index - 1]?.chainIndex ?? 0)),
    'history.rounds lists rounds by strictly decreasing chainIndex',
  ),
);
export type HistoryRoundsMessage = v.InferOutput<typeof historyRoundsMessageSchema>;

// ---------------------------------------------------------------------------
// Notice period of the game parameters (D-055, D-063), as the players see it
// ---------------------------------------------------------------------------

/**
 * Addition to SPEC §5 (J2-Y1, D-071). A change of a key bound by the notice period has just
 * been recorded: which key, its value to come, when it was announced and when it takes effect.
 *
 * Sent to everyone AFTER THE COMMIT of the insertion, never from inside the transaction that
 * inserts the row (D-072): an announcement counts only once it can be read. `announcedAtMs`
 * keeps its meaning (`game_config.created_at`, the instant of the insertion); a row whose commit
 * came more than `NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS` after it is never applied, and is not
 * announced.
 *
 * `change` is the single definition of `src/shared/` (`drawParameterChangeSchema`, the same
 * schema as `noticeBoundChangeSchema`): the message carries any of the five keys that this
 * schema binds (D-055, D-063: `houseEdgeBps`, `maxMultiplierCents`, `maxPayoutPerBet`, `maxBet`,
 * `maxRoundExposure`), and a change that leaves less than the notice period is not a valid
 * message. Its form did not change when the list grew from two keys to five.
 */
export const parametersAnnouncedMessageSchema = v.strictObject({
  type: v.literal('parameters.announced'),
  change: drawParameterChangeSchema,
});
export type ParametersAnnouncedMessage = v.InferOutput<typeof parametersAnnouncedMessageSchema>;

type ScheduledChange = v.InferOutput<typeof drawParameterChangeSchema>;
const changeSlot = (change: ScheduledChange): string => `${change.key}:${String(change.effectiveAtMs)}`;

/** `true` when no key has more pending changes than the database admits for one key (D-071). */
function respectsPendingCapPerKey(pending: readonly ScheduledChange[]): boolean {
  const perKey = new Map<string, number>();
  for (const change of pending) {
    perKey.set(change.key, (perKey.get(change.key) ?? 0) + 1);
  }
  return [...perKey.values()].every((count) => count <= NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY);
}

/**
 * Addition to SPEC §5 (J2-Y1, D-071). Answer to `parameters.request`: the values in force of
 * the FIVE keys bound by the notice period (D-055, D-063), EVERY change announced and not yet in
 * force, and the latest changes already in force. Client form of the internal
 * `drawParameterSchedule` answer, split in two lists by `asOfMs`.
 *
 * The values in force come in two objects, as in the source: `current` for the two draw
 * parameters, `currentLimits` for the three limits (version 5, D-063). `maxRoundExposure` is
 * published here and with no round. Secrecy: the three limits are configuration amounts, the
 * ones a round created at `asOfMs` would use. They are caps, not what a round has received or
 * still accepts, and they are known 24 h ahead: they say nothing of a round in progress.
 *
 * What the schema imposes, so that the notice can be checked from outside (EC-46):
 * - `noticeMs` is the constant of the code: the promised period is part of the message;
 * - every change respects the period (`drawParameterChangeSchema`);
 * - a pending change takes effect after `asOfMs` and was announced at or before `asOfMs`: an
 *   announcement dated in the future of the answer that publishes it is refused;
 * - a change of `applied` is in force at `asOfMs`;
 * - a parameter has at most one change per instant of effect (D-055, rule 6);
 * - `current` and `currentLimits` are tied to the changes: the value in force of each of the
 *   five keys is the value of its latest change of `applied`, when there is one;
 * - `currentLimits` is coherent: `maxBet` <= `maxPayoutPerBet` (D-063, rule 5);
 * - `pending` is complete, and the reason is a cap, not a page size (version 6, D-071 point 4):
 *   the database admits at most `NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY` pending changes per
 *   key, `NOTICE_BOUND_PENDING_CHANGES_MAX` for the five keys, fewer than one answer of the
 *   source holds. A message with more pending changes than that, in all or for one key, is not
 *   valid: the true cap is the one the client is told.
 */
export const parametersScheduleMessageSchema = v.pipe(
  v.strictObject({
    type: v.literal('parameters.schedule'),
    /** Database clock when the source built its answer (`asOfMs` of `drawParameterSchedule`). */
    asOfMs: wallClockMsSchema,
    /** Notice period in ms: `DRAW_PARAMETER_NOTICE_MS`, a constant of the code (D-055). */
    noticeMs: v.literal(DRAW_PARAMETER_NOTICE_MS),
    /** Values a round created at `asOfMs` would use. Same schema as the source. */
    current: drawParameterScheduleResponseSchema.entries.current,
    /**
     * Values in force at `asOfMs` of the three limits bound by the notice since D-063. Same
     * schema as the source (`noticeBoundLimitsSchema`).
     */
    currentLimits: drawParameterScheduleResponseSchema.entries.currentLimits,
    /** Every change announced and not yet in force at `asOfMs`. */
    pending: v.pipe(v.array(drawParameterChangeSchema), v.maxLength(NOTICE_BOUND_PENDING_CHANGES_MAX)),
    /** Latest changes in force at `asOfMs`. */
    applied: v.pipe(v.array(drawParameterChangeSchema), v.maxLength(DRAW_PARAMETER_SCHEDULE_MAX)),
  }),
  v.check(
    ({ pending, applied }) => pending.length + applied.length <= DRAW_PARAMETER_SCHEDULE_MAX,
    'parameters.schedule: more changes than one answer of the source holds',
  ),
  v.check(
    ({ pending }) => respectsPendingCapPerKey(pending),
    'parameters.schedule: more pending changes of a key than the database allows (D-071)',
  ),
  v.check(
    ({ asOfMs, pending }) => pending.every((change) => change.announcedAtMs <= asOfMs && asOfMs < change.effectiveAtMs),
    'parameters.schedule: a pending change is announced at or before asOfMs and takes effect after it',
  ),
  v.check(
    ({ asOfMs, applied }) => applied.every((change) => change.effectiveAtMs <= asOfMs),
    'parameters.schedule: a change of applied is in force at asOfMs',
  ),
  v.check(({ pending, applied }) => {
    const slots = [...pending, ...applied].map(changeSlot);
    return new Set(slots).size === slots.length;
  }, 'parameters.schedule: at most one change of a parameter per instant of effect (D-055)'),
  v.check(
    ({ currentLimits }) => currentLimits.maxBet <= currentLimits.maxPayoutPerBet,
    'parameters.schedule: maxBet in force is at most maxPayoutPerBet in force (D-063)',
  ),
  v.check(({ current, currentLimits, applied }) => {
    const values = { ...current, ...currentLimits };
    return NOTICE_BOUND_GAME_CONFIG_KEYS.every((key) => {
      const ofKey = applied.filter((change) => change.key === key);
      const latest = ofKey.reduce<ScheduledChange | null>(
        (found, change) => (found === null || change.effectiveAtMs > found.effectiveAtMs ? change : found),
        null,
      );
      return latest === null || latest.value === values[key];
    });
  }, 'parameters.schedule: the value in force of a key is the value of its latest applied change'),
);
export type ParametersScheduleMessage = v.InferOutput<typeof parametersScheduleMessageSchema>;

// ---------------------------------------------------------------------------
// Public log of voided rounds (D-056), as the players read it
// ---------------------------------------------------------------------------

/** Most rounds one `voided.rounds` message may carry: one page of the `voidedRounds` route. */
export const VOIDED_MAX_ROUNDS = VOIDED_ROUNDS_PAGE_MAX;

/**
 * One entry of the public log of voided rounds. Client form of the internal `VoidedRoundView`
 * (D-056): same fields, `crashPointCents` renamed `crashPoint` (D-045).
 */
export const voidedRoundSchema = v.strictObject({
  ...v.omit(voidedRoundViewSchema, ['crashPointCents']).entries,
  /** Crash point the round would have had, in hundredths, recomputable from the seed. */
  crashPoint: multiplierCentsSchema,
});
export type VoidedRound = v.InferOutput<typeof voidedRoundSchema>;

/**
 * Addition to SPEC §5 (J2-Y1, D-071). Answer to `voided.request`: one page of the public log
 * of voided rounds, most recent first, with the totals that make the share of voided rounds
 * public (D-056).
 *
 * This message carries crash points and seeds and is sent while a round may be in progress. Same
 * guard as `history.rounds` (EC-25): its sender names the round whose outcome is still secret
 * (`openRoundId`) and the schema refuses the page when that round is listed. An entry cannot
 * exist without the reason, the state and the instant of its voiding. The schema also refuses
 * what EC-47 showed a page could hold: a round twice, an order other than strictly decreasing
 * `chainIndex`, an entry outside the page asked for, more entries than the published total.
 */
export const voidedRoundsMessageSchema = v.pipe(
  v.strictObject({
    type: v.literal('voided.rounds'),
    /** Round in `BETTING` or `RUNNING` when the page was built, or `null` when there is none. */
    openRoundId: v.nullable(roundIdSchema),
    /** Cursor of the `voided.request` this page answers: every entry has a lower `chainIndex`. */
    beforeChainIndex: v.nullable(chainIndexSchema),
    rounds: v.pipe(v.array(voidedRoundSchema), v.maxLength(VOIDED_MAX_ROUNDS)),
    /** Rounds recorded and rounds voided since the seed chain was put in service. Same schema as the source. */
    totals: voidedRoundsResponseSchema.entries.totals,
  }),
  v.check(
    (message) => message.rounds.every((round) => round.roundId !== message.openRoundId),
    'voided.rounds must not list the round in progress (openRoundId)',
  ),
  v.check(
    (message) => new Set(message.rounds.map((round) => round.roundId)).size === message.rounds.length,
    'voided.rounds must not list a round twice',
  ),
  v.check(
    (message) => message.rounds.every((round, index) => index === 0 || round.chainIndex < (message.rounds[index - 1]?.chainIndex ?? 0)),
    'voided.rounds lists rounds by strictly decreasing chainIndex',
  ),
  v.check(
    ({ beforeChainIndex, rounds }) => beforeChainIndex === null || rounds.every((round) => round.chainIndex < beforeChainIndex),
    'voided.rounds: every entry is below the cursor of the page',
  ),
  v.check(
    ({ rounds, totals }) => rounds.length <= totals.roundsVoided,
    'voided.rounds: more entries than the published number of voided rounds',
  ),
);
export type VoidedRoundsMessage = v.InferOutput<typeof voidedRoundsMessageSchema>;

// ---------------------------------------------------------------------------
// WebSocket close codes
// ---------------------------------------------------------------------------

/**
 * WebSocket close codes set by the gateway (application range 4000-4999).
 * Addition to SPEC §5. 4001: D-044. 4002 to 4005: J2-Y1, validated by D-071.
 */
export const WS_CLOSE_CODES = {
  /** Sent after `session.replaced`. The client must not reconnect on its own. */
  sessionReplaced: 4001,
  /** The session token is missing, refused or expired, at the opening or during the session. */
  unauthenticated: 4002,
  /** The client keeps exceeding the request rate after `error` / `RATE_LIMITED`. */
  rateLimited: 4003,
  /** The client does not read fast enough: its outgoing queue passed the bound of the gateway. */
  slowConsumer: 4004,
  /** The client announced a protocol version that this gateway does not speak. */
  protocolMismatch: 4005,
} as const;
export type WsCloseCode = (typeof WS_CLOSE_CODES)[keyof typeof WS_CLOSE_CODES];

/**
 * What a client does after a close decided by the gateway.
 * - `PLAYER_ACTION`: never on its own; it waits for the player.
 * - `NEW_TOKEN`: it gets a new session token from Bet360 first.
 * - `BACKOFF`: it reconnects after a growing delay.
 * - `RELOAD`: it reloads the application (new version of the client), then connects.
 */
export type WsReconnectPolicy = 'PLAYER_ACTION' | 'NEW_TOKEN' | 'BACKOFF' | 'RELOAD';

export interface WsCloseDescriptor {
  readonly code: WsCloseCode;
  /** Code of the `error` (or `session.replaced`) sent just before the close when it can be, or `null`. */
  readonly lastMessageCode: ErrorCode | null;
  readonly reconnect: WsReconnectPolicy;
}

/** Every close code of the gateway, as data. Any other code is a network close: reconnect with `BACKOFF`. */
export const WS_CLOSE_CATALOG = [
  { code: WS_CLOSE_CODES.sessionReplaced, lastMessageCode: 'SESSION_REPLACED', reconnect: 'PLAYER_ACTION' },
  { code: WS_CLOSE_CODES.unauthenticated, lastMessageCode: 'UNAUTHENTICATED', reconnect: 'NEW_TOKEN' },
  { code: WS_CLOSE_CODES.rateLimited, lastMessageCode: 'RATE_LIMITED', reconnect: 'BACKOFF' },
  { code: WS_CLOSE_CODES.slowConsumer, lastMessageCode: null, reconnect: 'BACKOFF' },
  { code: WS_CLOSE_CODES.protocolMismatch, lastMessageCode: null, reconnect: 'RELOAD' },
] as const satisfies readonly WsCloseDescriptor[];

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
]);
export type ServerMessage = v.InferOutput<typeof serverMessageSchema>;
export type ServerMessageType = ServerMessage['type'];
