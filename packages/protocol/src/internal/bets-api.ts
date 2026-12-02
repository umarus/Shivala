import * as v from 'valibot';

import {
  NOTICE_BOUND_PENDING_CHANGES_MAX,
  NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY,
  noticeBoundChangeSchema,
  noticeBoundLimitsSchema,
} from '../shared/draw-parameter-notice.js';
import type { NoticeBoundChange } from '../shared/draw-parameter-notice.js';
import { betStatusSchema, roundVoidReasonSchema } from '../shared/enums.js';
import { betRejectionCodeSchema, cancelRejectionCodeSchema } from '../shared/error-codes.js';
import { roundDrawParametersSchema } from '../shared/game-config.js';
import {
  amountXofSchema,
  autoCashoutCentsSchema,
  balanceXofSchema,
  betIdSchema,
  chainIndexSchema,
  multiplierCentsSchema,
  playerIdSchema,
  requestIdSchema,
  roundIdSchema,
  seedHashSchema,
  seedSchema,
  slotSchema,
  wallClockMsSchema,
} from '../shared/primitives.js';
import { holdsSlot } from '../shared/transitions.js';

/**
 * Internal HTTP API gateway -> bets service (Fastify, internal network only).
 *
 * - The gateway authenticates the player and sets `playerId` itself: it never forwards a
 *   `playerId` chosen by the client.
 * - An expected refusal is a `200` response with `outcome: 'REJECTED'` and a stable code. Any
 *   other HTTP status, or a timeout, means "outcome unknown": the gateway answers
 *   `SERVICE_UNAVAILABLE` and the client replays the same request (same `requestId`).
 * - Every route is idempotent: replaying a request returns the first answer.
 * - `recentRounds` and `voidedRounds` are the only routes that carry a crash point and a seed:
 *   those of rounds whose outcome is already public, never those of a round in `BETTING` or
 *   `RUNNING`.
 * - `drawParameterSchedule` (D-055) and `voidedRounds` (D-056) feed what the players may
 *   consult: the announced changes of the keys bound by the notice (the draw parameters and,
 *   since D-063, three limits) and the public log of voided rounds.
 * - All bodies are JSON; `playerId` travels in the body (its format is not ours, see
 *   `playerIdSchema`), never in the URL of this API. (The wallet's `GET /balance?playerId=` is
 *   another contract, imposed by SPEC §6: WALLET-API question P-5.)
 */
export const BETS_INTERNAL_API = {
  placeBet: { method: 'POST', path: '/internal/v1/bets/place' },
  cancelBet: { method: 'POST', path: '/internal/v1/bets/cancel' },
  playerState: { method: 'POST', path: '/internal/v1/players/state' },
  recentRounds: { method: 'POST', path: '/internal/v1/rounds/recent' },
  voidedRounds: { method: 'POST', path: '/internal/v1/rounds/voided' },
  drawParameterSchedule: { method: 'POST', path: '/internal/v1/config/draw-parameters' },
} as const;

/** A bet as shown to its owner. */
export const betViewSchema = v.strictObject({
  betId: betIdSchema,
  roundId: roundIdSchema,
  slot: slotSchema,
  amount: amountXofSchema,
  autoCashoutCents: v.nullable(autoCashoutCentsSchema),
  status: betStatusSchema,
  /** Set when `status` is `CASHED`, otherwise `null`. */
  cashoutMultiplierCents: v.nullable(multiplierCentsSchema),
  /** Payout in XOF when `status` is `CASHED`, otherwise `null`. */
  payout: v.nullable(amountXofSchema),
});
export type BetView = v.InferOutput<typeof betViewSchema>;

/**
 * Balance known to the bets service when it answers, or `null` when the wallet could not be
 * read. Display only (SPEC §6): the game holds no balance.
 */
const knownBalanceSchema = v.nullable(balanceXofSchema);

// --- Place a bet (SPEC §5 `bet.place`) ---

export const placeBetRequestSchema = v.strictObject({
  requestId: requestIdSchema,
  playerId: playerIdSchema,
  roundId: roundIdSchema,
  slot: slotSchema,
  amount: amountXofSchema,
  autoCashoutCents: v.nullable(autoCashoutCentsSchema),
});
export type PlaceBetRequest = v.InferOutput<typeof placeBetRequestSchema>;

/**
 * `ACCEPTED` is answered only once the debit succeeded AND the engine registered the bet
 * (`engine.bet_registered`): the bet is `ACTIVE`.
 */
export const placeBetResponseSchema = v.variant('outcome', [
  v.strictObject({
    outcome: v.literal('ACCEPTED'),
    bet: betViewSchema,
    balance: knownBalanceSchema,
  }),
  v.strictObject({
    outcome: v.literal('REJECTED'),
    code: betRejectionCodeSchema,
    /** Identifier of the refused bet when one was recorded, otherwise `null`. */
    betId: v.nullable(betIdSchema),
    balance: knownBalanceSchema,
  }),
]);
export type PlaceBetResponse = v.InferOutput<typeof placeBetResponseSchema>;

// --- Cancel a bet (SPEC §5 `bet.cancel`) ---

/**
 * `bet.cancel` carries no `requestId` in SPEC §5: the bet itself is the idempotency key
 * (deliberate exception to SPEC §1, D-062). Replay rule: once the player's cancellation
 * succeeded, every replay answers `ACCEPTED` with the same bet (`CANCELLED`) and issues no
 * second rollback; a refusal is not sticky, it reflects the state of the bet at each call.
 */
export const cancelBetRequestSchema = v.strictObject({
  playerId: playerIdSchema,
  betId: betIdSchema,
});
export type CancelBetRequest = v.InferOutput<typeof cancelBetRequestSchema>;

export const cancelBetResponseSchema = v.variant('outcome', [
  v.strictObject({
    outcome: v.literal('ACCEPTED'),
    bet: betViewSchema,
    balance: knownBalanceSchema,
  }),
  v.strictObject({
    outcome: v.literal('REJECTED'),
    code: cancelRejectionCodeSchema,
  }),
]);
export type CancelBetResponse = v.InferOutput<typeof cancelBetResponseSchema>;

// --- State of a player, for `state.sync` (SPEC §5) ---

export const playerStateRequestSchema = v.strictObject({
  playerId: playerIdSchema,
});
export type PlayerStateRequest = v.InferOutput<typeof playerStateRequestSchema>;

/** Number of rounds whose bets `playerState` returns: the latest recorded and the one before (D-068). */
export const PLAYER_STATE_ROUNDS = 2;

/** `true` when equal round identifiers are neighbours: no round comes back after another one. */
function listsEachRoundOnce(roundIds: readonly string[]): boolean {
  const closed = new Set<string>();
  let current: string | undefined;
  for (const roundId of roundIds) {
    if (roundId !== current) {
      if (closed.has(roundId)) {
        return false;
      }
      if (current !== undefined) {
        closed.add(current);
      }
      current = roundId;
    }
  }
  return true;
}

export const playerStateResponseSchema = v.strictObject({
  playerId: playerIdSchema,
  /**
   * The player's bets that hold a slot (D-054: never a `CANCELLED` one) in the TWO MOST RECENT
   * ROUNDS the bets service has recorded: the one with the highest chain index, whatever its
   * state, and the one before it (D-062 as made precise by D-068). While the latest round is in
   * progress, the other one is "the most recently ended round"; when the latest round has
   * itself crashed or been voided, the one before is still returned, so that a client that
   * reconnects between two rounds still learns that its cashout was confirmed. At most one
   * bet per round and slot. Empty when there is none.
   *
   * D-073: this route NEVER calls the wallet. `balance` below is the last balance a wallet
   * answer gave the bets service for this player (the meaning D-062 gave to `bet.cashed`), or
   * `null` when it holds none. A client may call `state.request` at every round: the cost of
   * this route must not depend on the wallet.
   *
   * ORDER (D-077): the bets of the most recent round (highest chain index) come first, then the
   * bets of the round before; inside a round, by increasing slot. A bet carries `roundId` and no
   * chain index: this order is how the gateway knows which of the two rounds is the most recent
   * when neither is the round of the public snapshot (engine one round ahead, or no snapshot).
   * Its rule: `previousRoundBets` = the bets of the FIRST round of this list that is not the
   * round of the snapshot. The schema can only refuse a list where two rounds are interleaved;
   * the order itself is checked against the database (J2-S1).
   */
  bets: v.pipe(
    v.array(betViewSchema),
    v.check((bets) => bets.every((bet) => holdsSlot(bet.status)), 'a CANCELLED bet holds no slot and is not listed (D-054)'),
    v.check(
      (bets) => new Set(bets.map((bet) => `${bet.roundId}:${String(bet.slot)}`)).size === bets.length,
      'at most one bet per round and slot (D-054)',
    ),
    v.check(
      (bets) => new Set(bets.map((bet) => bet.roundId)).size <= PLAYER_STATE_ROUNDS,
      'bets of the two most recent rounds only (D-068)',
    ),
    v.check(
      (bets) => listsEachRoundOnce(bets.map((bet) => bet.roundId)),
      'the bets of a round are listed together, most recent round first (D-077)',
    ),
  ),
  balance: knownBalanceSchema,
});
export type PlayerStateResponse = v.InferOutput<typeof playerStateResponseSchema>;

// --- Latest finished rounds, for `history.rounds` and the verification page (D-047) ---

/** Most rounds one `recentRounds` call may return; also the size of `history.rounds`. */
export const RECENT_ROUNDS_MAX = 50;

export const recentRoundsRequestSchema = v.strictObject({
  limit: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(RECENT_ROUNDS_MAX)),
});
export type RecentRoundsRequest = v.InferOutput<typeof recentRoundsRequestSchema>;

/**
 * A finished round as archived in `rounds`, with everything needed to verify it apart from
 * the public salt: the published fingerprint, the draw parameters of THIS round (D-039), the
 * revealed seed and the crash point.
 */
export const archivedRoundViewSchema = v.strictObject({
  roundId: roundIdSchema,
  /**
   * Rank of the round's seed in the chain (D-071, EC-47): two consecutive entries of the
   * history differ by exactly 1 when no round is missing between them, voided rounds included.
   */
  chainIndex: chainIndexSchema,
  seedHash: seedHashSchema,
  /**
   * Instant the round was opened: `openedAtMs` of `engine.round_opened`, archived as is
   * (`rounds.opened_at`, D-071). It is the instant the notice of a bound key is checked
   * against (`mayRoundUseNoticeBoundChange`, EC-46 b).
   */
  openedAtMs: wallClockMsSchema,
  ...roundDrawParametersSchema.entries,
  /** Crash point in hundredths; for a voided round, the one it would have had. */
  crashPointCents: multiplierCentsSchema,
  seed: seedSchema,
  /** `true` when the round was voided (D-037): bets were refunded, there was no crash. */
  voided: v.boolean(),
});
export type ArchivedRoundView = v.InferOutput<typeof archivedRoundViewSchema>;

/**
 * Most recent first. Only rounds whose crash or voiding is recorded in the database: the
 * bets service learns a crash point from `engine.round_crashed` / `engine.round_voided` and
 * has none to give before (SPEC §3). May be empty.
 */
export const recentRoundsResponseSchema = v.strictObject({
  rounds: v.pipe(
    v.array(archivedRoundViewSchema),
    v.maxLength(RECENT_ROUNDS_MAX),
    v.check(
      (rounds) => new Set(rounds.map((round) => round.roundId)).size === rounds.length,
      'recentRounds lists a round once (EC-47)',
    ),
    v.check(
      (rounds) => rounds.every((round, index) => index === 0 || round.chainIndex < (rounds[index - 1]?.chainIndex ?? 0)),
      'recentRounds lists rounds by strictly decreasing chainIndex (EC-47)',
    ),
  ),
});
export type RecentRoundsResponse = v.InferOutput<typeof recentRoundsResponseSchema>;

// --- Public log of voided rounds (D-056) ---

/** Most voided rounds one `voidedRounds` call may return. The log itself is not bounded. */
export const VOIDED_ROUNDS_PAGE_MAX = 50;

export const voidedRoundsRequestSchema = v.strictObject({
  limit: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(VOIDED_ROUNDS_PAGE_MAX)),
  /** Page cursor: only rounds whose `chainIndex` is lower. `null` for the most recent page. */
  beforeChainIndex: v.nullable(chainIndexSchema),
});
export type VoidedRoundsRequest = v.InferOutput<typeof voidedRoundsRequestSchema>;

/**
 * One entry of the public log of voided rounds: which round, why, in which state, and the
 * revealed seed, with what is needed to recompute the crash point the round would have had.
 * `chainIndex` lets anyone check that no round is missing between two entries of the history.
 */
export const voidedRoundViewSchema = v.strictObject({
  roundId: roundIdSchema,
  chainIndex: chainIndexSchema,
  seedHash: seedHashSchema,
  ...roundDrawParametersSchema.entries,
  reason: roundVoidReasonSchema,
  voidedInState: v.picklist(['BETTING', 'RUNNING']),
  voidedAtMs: wallClockMsSchema,
  /** Crash point the round would have had, in hundredths, recomputable from the seed. */
  crashPointCents: multiplierCentsSchema,
  seed: seedSchema,
});
export type VoidedRoundView = v.InferOutput<typeof voidedRoundViewSchema>;

/** Rounds recorded and rounds voided since the seed chain was put in service (D-056). */
export const voidedRoundsTotalsSchema = v.pipe(
  v.strictObject({
    roundsRecorded: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
    roundsVoided: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
  }),
  v.check((totals) => totals.roundsVoided <= totals.roundsRecorded, 'roundsVoided cannot exceed roundsRecorded'),
);
export type VoidedRoundsTotals = v.InferOutput<typeof voidedRoundsTotalsSchema>;

/**
 * Most recent first. Only rounds whose voiding is recorded (`engine.round_voided` applied).
 * `totals` covers every round recorded since the seed chain was put in service, so that the
 * share of voided rounds is public too.
 *
 * A page is coherent by itself (EC-47 b, D-090), like a page of `recentRounds` and like the
 * `voided.rounds` message built from it: a round is listed once, by strictly decreasing
 * `chainIndex`, and a page never holds more entries than the published number of voided
 * rounds. The log only grows: whoever builds a page reads the entries FIRST and the totals
 * AFTER (or both in one snapshot), so that a round voided in between cannot make an honest
 * page look incoherent.
 */
export const voidedRoundsResponseSchema = v.pipe(
  v.strictObject({
    rounds: v.pipe(v.array(voidedRoundViewSchema), v.maxLength(VOIDED_ROUNDS_PAGE_MAX)),
    totals: voidedRoundsTotalsSchema,
  }),
  v.check(
    ({ rounds }) => new Set(rounds.map((round) => round.roundId)).size === rounds.length,
    'voidedRounds lists a round once (EC-47)',
  ),
  v.check(
    ({ rounds }) => rounds.every((round, index) => index === 0 || round.chainIndex < (rounds[index - 1]?.chainIndex ?? 0)),
    'voidedRounds lists rounds by strictly decreasing chainIndex (EC-47)',
  ),
  v.check(
    ({ rounds, totals }) => rounds.length <= totals.roundsVoided,
    'voidedRounds: more entries than the published number of voided rounds (EC-47)',
  ),
);
export type VoidedRoundsResponse = v.InferOutput<typeof voidedRoundsResponseSchema>;

// --- Announced changes of the keys bound by the notice (D-055, D-063) ---

/** Most changes one `drawParameterSchedule` call returns: every pending one, then the latest in force (D-071). */
export const DRAW_PARAMETER_SCHEDULE_MAX = 50;

export const drawParameterScheduleRequestSchema = v.strictObject({});
export type DrawParameterScheduleRequest = v.InferOutput<typeof drawParameterScheduleRequestSchema>;

const isPendingAt = (asOfMs: number) => (change: NoticeBoundChange): boolean => change.effectiveAtMs > asOfMs;

/**
 * What a player may consult about the keys bound by the notice: the values a round created
 * now would use (`current` for the two draw parameters, `currentLimits` for the three limits
 * bound since D-063), and the announced changes of any of the five keys. A change whose
 * `effectiveAtMs` is later than `asOfMs` is pending; it cannot be closer than 24 h to its
 * announcement (`noticeBoundChangeSchema`).
 *
 * Content (D-071, closes EC-46 a, c, d, e without a cursor):
 * - EVERY pending change is listed. That is possible in one answer because a key never has more
 *   than `NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY` pending changes (database rule);
 * - then, for each bound key, its latest change already in force when it has one; then the
 *   other changes in force, most recent `effectiveAtMs` first, up to the cap;
 * - a change is announced at or before `asOfMs`: an answer cannot publish an announcement
 *   dated in its own future;
 * - a key has at most one change per `effectiveAtMs` (D-055, rule 6);
 * - the value in force of a key is the value of its latest listed change in force;
 * - the limits in force agree with each other: `maxBet` <= `maxPayoutPerBet` (D-063 rule 5,
 *   D-077). `parameters.schedule` (protocol version 5) refuses anything else, so an answer that
 *   broke the rule could not be relayed to a player.
 *
 * Older changes in force are not served: the rounds they applied to are not served either
 * (`recentRounds` returns the latest `RECENT_ROUNDS_MAX`). To revisit with any public archive
 * of older rounds.
 */
export const drawParameterScheduleResponseSchema = v.pipe(
  v.strictObject({
    /** Database clock when the answer was built. */
    asOfMs: wallClockMsSchema,
    current: roundDrawParametersSchema,
    currentLimits: noticeBoundLimitsSchema,
    changes: v.pipe(v.array(noticeBoundChangeSchema), v.maxLength(DRAW_PARAMETER_SCHEDULE_MAX)),
  }),
  v.check(
    ({ currentLimits }) => currentLimits.maxBet <= currentLimits.maxPayoutPerBet,
    'drawParameterSchedule: maxBet in force is at most maxPayoutPerBet in force (D-063 rule 5, D-077)',
  ),
  v.check(
    ({ asOfMs, changes }) => changes.every((change) => change.announcedAtMs <= asOfMs),
    'drawParameterSchedule: a change is announced at or before asOfMs (EC-46 c)',
  ),
  v.check(
    ({ changes }) => new Set(changes.map((change) => `${change.key}:${String(change.effectiveAtMs)}`)).size === changes.length,
    'drawParameterSchedule: at most one change of a key per effectiveAtMs (D-055 rule 6, EC-46 e)',
  ),
  v.check(({ asOfMs, changes }) => {
    const pending = changes.filter(isPendingAt(asOfMs));
    const perKey = new Map<string, number>();
    for (const change of pending) {
      perKey.set(change.key, (perKey.get(change.key) ?? 0) + 1);
    }
    return (
      pending.length <= NOTICE_BOUND_PENDING_CHANGES_MAX &&
      [...perKey.values()].every((count) => count <= NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY)
    );
  }, 'drawParameterSchedule: more pending changes of a key than the database allows (D-071, EC-46 a)'),
  v.check(({ asOfMs, current, currentLimits, changes }) => {
    const inForce: Readonly<Record<string, number>> = { ...current, ...currentLimits };
    const latest = new Map<string, NoticeBoundChange>();
    for (const change of changes) {
      const known = latest.get(change.key);
      if (!isPendingAt(asOfMs)(change) && (known === undefined || change.effectiveAtMs > known.effectiveAtMs)) {
        latest.set(change.key, change);
      }
    }
    return [...latest.values()].every((change) => inForce[change.key] === change.value);
  }, 'drawParameterSchedule: the value in force of a key is the value of its latest change in force (EC-46 d)'),
);
export type DrawParameterScheduleResponse = v.InferOutput<typeof drawParameterScheduleResponseSchema>;
