import type { BetStatus, RoundState, WalletTxType } from './enums.js';

/**
 * State machines as typed data, without logic. Services read these tables to accept or refuse
 * a transition; tests and SQL constraints can be generated from them. Anything that is not
 * listed here is forbidden.
 */

// ---------------------------------------------------------------------------
// Rounds (SPEC §3, §8)
// ---------------------------------------------------------------------------

/**
 * - `BETTING_WINDOW_ELAPSED`: `bettingDurationMs` elapsed on the engine's monotonic clock.
 * - `CRASH_INSTANT_REACHED`: the multiplier reached the crash point (which is capped by the
 *   maximum multiplier, SPEC §4).
 * - `ROUND_CLOSED`: `crashedDurationMs` elapsed AND the bets service confirmed that every
 *   outcome of the round is recorded (`bets.round_closed`, GAME-RULES R-7).
 * - `ROUND_VOIDED`: engine failure; the round ends without a crash (SPEC §8, "Pannes"). The
 *   round is then archived as `SETTLED` with a void marker, never as `CRASHED`.
 */
export type RoundTransitionTrigger =
  | 'BETTING_WINDOW_ELAPSED'
  | 'CRASH_INSTANT_REACHED'
  | 'ROUND_CLOSED'
  | 'ROUND_VOIDED';

export interface RoundStateTransition {
  readonly from: RoundState;
  readonly to: RoundState;
  readonly trigger: RoundTransitionTrigger;
  /** `NOMINAL`: the cycle of SPEC §3. `VOID`: exceptional path of SPEC §8 ("Pannes"). */
  readonly path: 'NOMINAL' | 'VOID';
}

export const ROUND_STATE_TRANSITIONS = [
  { from: 'BETTING', to: 'RUNNING', trigger: 'BETTING_WINDOW_ELAPSED', path: 'NOMINAL' },
  { from: 'RUNNING', to: 'CRASHED', trigger: 'CRASH_INSTANT_REACHED', path: 'NOMINAL' },
  { from: 'CRASHED', to: 'SETTLED', trigger: 'ROUND_CLOSED', path: 'NOMINAL' },
  { from: 'BETTING', to: 'SETTLED', trigger: 'ROUND_VOIDED', path: 'VOID' },
  { from: 'RUNNING', to: 'SETTLED', trigger: 'ROUND_VOIDED', path: 'VOID' },
] as const satisfies readonly RoundStateTransition[];

/** States in which a round can still be voided. After `CRASHED` the result stands. */
export const VOIDABLE_ROUND_STATES = ['BETTING', 'RUNNING'] as const satisfies readonly RoundState[];

/** What a player may ask for in each state (SPEC §3). */
export const PLAYER_ACTIONS_BY_ROUND_STATE = {
  BETTING: ['bet.place', 'bet.cancel'],
  RUNNING: ['bet.cashout'],
  CRASHED: [],
  SETTLED: [],
} as const satisfies Record<RoundState, readonly ('bet.place' | 'bet.cancel' | 'bet.cashout')[]>;

/** States before which neither the crash point nor the seed may leave the engine (SPEC §3). */
export const SECRET_KEEPING_ROUND_STATES = ['BETTING', 'RUNNING'] as const satisfies readonly RoundState[];

// ---------------------------------------------------------------------------
// Bets (SPEC §7, GAME-RULES §3)
// ---------------------------------------------------------------------------

/**
 * - `ENGINE_REGISTERED`: the debit succeeded and the engine registered the bet before the
 *   start of the run (`engine.bet_registered`).
 * - `DEBIT_REFUSED`: the wallet refused the debit; no money moved. No rollback is owed; a
 *   safety rollback is sent all the same (`SAFETY_ROLLBACK_DEBIT_OUTCOMES`, D-081).
 * - `DEBIT_UNRESOLVED_AT_CLOSE`: the debit has no usable answer: none when betting closed
 *   (SPEC §6), or a rejected request (`ERROR`), which is handled at once as an unknown outcome
 *   (D-067). The name is kept: a code is never renamed.
 * - `ENGINE_REFUSED`: the debit succeeded but the engine received the bet after betting
 *   closed (`engine.bet_refused`).
 * - `PLAYER_CANCELLED`: `bet.cancel` during `BETTING`, confirmed by the engine
 *   (`engine.bet_unregistered`).
 * - `CASHOUT_DECIDED`: the engine decided a cashout (`engine.cashout_decided`).
 * - `ROUND_CRASHED`: the bet was still active at the crash (`engine.round_crashed`).
 * - `ROUND_VOIDED`: the round was voided (`engine.round_voided`).
 */
export type BetTransitionTrigger =
  | 'ENGINE_REGISTERED'
  | 'DEBIT_REFUSED'
  | 'DEBIT_UNRESOLVED_AT_CLOSE'
  | 'ENGINE_REFUSED'
  | 'PLAYER_CANCELLED'
  | 'CASHOUT_DECIDED'
  | 'ROUND_CRASHED'
  | 'ROUND_VOIDED';

export interface BetStatusTransition {
  readonly from: BetStatus;
  readonly to: BetStatus;
  readonly trigger: BetTransitionTrigger;
  /**
   * Wallet movement that must be recorded in `wallet_tx` together with the transition, if any.
   * The `DEBIT` itself is issued while the bet is `PENDING` and is not tied to a transition.
   * A `ROLLBACK` is only OWED when a debit succeeded or when its outcome is unknown; `null`
   * for `DEBIT_REFUSED` says that none is owed, not that none is sent (safety rollback, D-081).
   */
  readonly walletMovement: WalletTxType | null;
}

export const BET_STATUS_TRANSITIONS = [
  { from: 'PENDING', to: 'ACTIVE', trigger: 'ENGINE_REGISTERED', walletMovement: null },
  { from: 'PENDING', to: 'CANCELLED', trigger: 'DEBIT_REFUSED', walletMovement: null },
  { from: 'PENDING', to: 'CANCELLED', trigger: 'DEBIT_UNRESOLVED_AT_CLOSE', walletMovement: 'ROLLBACK' },
  { from: 'PENDING', to: 'CANCELLED', trigger: 'ENGINE_REFUSED', walletMovement: 'ROLLBACK' },
  { from: 'PENDING', to: 'REFUNDED', trigger: 'ROUND_VOIDED', walletMovement: 'ROLLBACK' },
  { from: 'ACTIVE', to: 'CANCELLED', trigger: 'PLAYER_CANCELLED', walletMovement: 'ROLLBACK' },
  { from: 'ACTIVE', to: 'CASHED', trigger: 'CASHOUT_DECIDED', walletMovement: 'CREDIT' },
  { from: 'ACTIVE', to: 'LOST', trigger: 'ROUND_CRASHED', walletMovement: null },
  { from: 'ACTIVE', to: 'REFUNDED', trigger: 'ROUND_VOIDED', walletMovement: 'ROLLBACK' },
] as const satisfies readonly BetStatusTransition[];

/**
 * What the wallet connector may answer to a debit (D-048, D-049): `OK` and `REFUSED` are final
 * answers of the wallet, `ERROR` is a rejected request (HTTP 400, 401, 409), `UNKNOWN` is no
 * usable answer (timeout, 5xx, unreadable).
 */
export const DEBIT_OUTCOMES = ['OK', 'REFUSED', 'ERROR', 'UNKNOWN'] as const;
export type DebitOutcome = (typeof DEBIT_OUTCOMES)[number];

/**
 * Whether the debit of a bet that does not play must be rolled back, by outcome of the debit
 * (D-050 as corrected by D-067, EC-50 (b)).
 *
 * - `OK`: `IF_BET_ENDS_UNPLAYED` — the debit is applied; it is rolled back when the bet ends
 *   `CANCELLED` or `REFUNDED`, and only then.
 * - `REFUSED`: `NEVER` — the wallet states that nothing moved: no rollback is OWED. A SAFETY
 *   rollback is nevertheless sent after a refused debit (`SAFETY_ROLLBACK_DEBIT_OUTCOMES`,
 *   D-081): it is a precaution against a crossed answer, not a duty of this table.
 * - `ERROR`: `ALWAYS` — a rejected request does NOT prove that nothing was done:
 *   `REPLAYED_REQUEST` says that a first copy of the request was received, `TX_ID_CONFLICT`
 *   that the `txId` is known. The bet is refused at once (`INTERNAL_ERROR`), no further debit
 *   is attempted for it (W-1), and the rollback is sent and replayed like for an unknown
 *   outcome (W-2, W-4, W-5). A rollback too many moves nothing (D-051).
 * - `UNKNOWN`: `ALWAYS` — SPEC §6.
 */
export const ROLLBACK_DUTY_BY_DEBIT_OUTCOME = {
  OK: 'IF_BET_ENDS_UNPLAYED',
  REFUSED: 'NEVER',
  ERROR: 'ALWAYS',
  UNKNOWN: 'ALWAYS',
} as const satisfies Record<DebitOutcome, 'IF_BET_ENDS_UNPLAYED' | 'NEVER' | 'ALWAYS'>;

/** `true` when a debit with this outcome must be rolled back as soon as its bet is refused. */
export function debitOutcomeRequiresRollback(outcome: DebitOutcome): boolean {
  return ROLLBACK_DUTY_BY_DEBIT_OUTCOME[outcome] === 'ALWAYS';
}

/**
 * Outcomes of a debit after which the bets service sends a SAFETY rollback although none is
 * owed (D-076 point 3, D-081, EC-50 (a)).
 *
 * A refusal of the wallet does not repeat the `txId` of the request: a refusal crossed with
 * the answer of another debit reads exactly like the refusal of a debit that WAS applied. So
 * the rollback of a refused debit is recorded in the transaction that makes its bet
 * `CANCELLED`, sent once the debit attempt is over, and replayed like any rollback. It moves
 * nothing when the debit was really refused (D-051) and gives the stake back when it was not.
 * It does not DETECT the crossing: only the reconciliation does (D-076 point 4).
 *
 * The safety rollback is on by default and stays on until the wallet repeats the `txId` in its
 * refusals (question Q-25): turning it off is a go-live decision, never a tuning.
 */
export const SAFETY_ROLLBACK_DEBIT_OUTCOMES = ['REFUSED'] as const satisfies readonly DebitOutcome[];

/**
 * `true` when a rollback follows a debit with this outcome once its bet is refused, owed
 * (`debitOutcomeRequiresRollback`) or sent by precaution (`SAFETY_ROLLBACK_DEBIT_OUTCOMES`).
 * With the safety rollback on, only `OK` is left out: the debit of a bet that goes on playing.
 */
export function debitOutcomeIsFollowedByRollback(outcome: DebitOutcome, safetyRollback = true): boolean {
  if (debitOutcomeRequiresRollback(outcome)) return true;
  return safetyRollback && (SAFETY_ROLLBACK_DEBIT_OUTCOMES as readonly DebitOutcome[]).includes(outcome);
}

/** Statuses a bet never leaves. */
export const TERMINAL_BET_STATUSES = [
  'CASHED',
  'LOST',
  'CANCELLED',
  'REFUNDED',
] as const satisfies readonly BetStatus[];

/** Status a bet is created in. */
export const INITIAL_BET_STATUS = 'PENDING' satisfies BetStatus;

/** State a round is created in. */
export const INITIAL_ROUND_STATE = 'BETTING' satisfies RoundState;

// ---------------------------------------------------------------------------
// Slots (SPEC §5, §7; product decision D-054)
// ---------------------------------------------------------------------------

/**
 * Statuses in which a bet holds its slot (`round_id`, `player_id`, `slot`).
 *
 * D-054: a bet that was refused or cancelled does not keep its slot. Both cases end in
 * `CANCELLED`, so `CANCELLED` is the only status that releases the slot; the player may place
 * a new bet on the same slot of the same round while betting is open. `REFUNDED` keeps the
 * slot: the round was voided, nobody bets on it any more.
 *
 * Consequence for the database (SPEC §7): the uniqueness of (`round_id`, `player_id`, `slot`)
 * holds among the rows whose status is in this list, not among all rows.
 */
export const SLOT_HOLDING_BET_STATUSES = [
  'PENDING',
  'ACTIVE',
  'CASHED',
  'LOST',
  'REFUNDED',
] as const satisfies readonly BetStatus[];

/** Statuses in which a bet has released its slot (D-054). */
export const SLOT_RELEASING_BET_STATUSES = ['CANCELLED'] as const satisfies readonly BetStatus[];

/** `true` when a bet in this status holds its slot: another bet on the slot is `SLOT_TAKEN`. */
export function holdsSlot(status: BetStatus): boolean {
  return (SLOT_HOLDING_BET_STATUSES as readonly BetStatus[]).includes(status);
}
