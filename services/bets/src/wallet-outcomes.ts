import type { BetRejectionCode, BetTransitionTrigger, DebitOutcome, OperationalAlertCode } from '@shivala/protocol';
import { ROLLBACK_DUTY_BY_DEBIT_OUTCOME } from '@shivala/protocol';
import type { WalletTxStatus } from '@shivala/db';
import type { CREDIT_REFUSAL_CODES, DEBIT_REFUSAL_CODES, ROLLBACK_REFUSAL_CODES, WalletProtocolErrorCode } from '@shivala/wallet-connector';

/**
 * Correspondence between the answers of the wallet and what the game does with them, AS DATA
 * (D-050, corrected by D-067). The placement and rollback code reads these tables and holds no
 * condition on a wallet code of its own; there is one test per row.
 *
 * Rule of D-050: a code of the wallet never reaches the player. The player receives an
 * `ErrorCode` of `@shivala/protocol`.
 */

/**
 * Alerts of this service that have no code in `OPERATIONAL_ALERTS` yet. Asked of Awa (journal,
 * J2-M3): D-050 requires an alert for a debit refused `PLAYER_NOT_FOUND` and names no code.
 */
export const BETS_LOCAL_ALERTS = ['WALLET_DEBIT_ANOMALY', 'GAME_CONFIG_NOT_PUBLISHED'] as const;
export type BetsLocalAlertCode = (typeof BETS_LOCAL_ALERTS)[number];
export type BetsAlertCode = OperationalAlertCode | BetsLocalAlertCode;

// ---------------------------------------------------------------------------
// debit
// ---------------------------------------------------------------------------

export type DebitRefusalCode = (typeof DEBIT_REFUSAL_CODES)[number];

/** A final answer to a debit, as a key of the table: `OK`, `REFUSED:<code>`, `ERROR`. */
export type DebitAnswerKey = 'OK' | `REFUSED:${DebitRefusalCode}` | 'ERROR';

export interface DebitAnswerRule {
  /** Outcome of the debit, as `ROLLBACK_DUTY_BY_DEBIT_OUTCOME` names it. */
  readonly outcome: Exclude<DebitOutcome, 'UNKNOWN'>;
  /** Status the `wallet_tx` row of the debit takes. */
  readonly debitStatus: Extract<WalletTxStatus, 'SUCCEEDED' | 'REFUSED' | 'UNRESOLVED'>;
  /** Transition of the bet, or `null` when the bet goes on (debit applied: it is submitted). */
  readonly betTransition: Extract<BetTransitionTrigger, 'DEBIT_REFUSED' | 'DEBIT_UNRESOLVED_AT_CLOSE'> | null;
  /** Code the player receives in `bet.rejected`, or `null` when the bet is not refused by this answer. */
  readonly playerCode: BetRejectionCode | null;
  /** Alert raised at the first occurrence, or `null`. */
  readonly alert: BetsAlertCode | null;
}

/**
 * One row per final answer of the wallet to a debit (D-050). `UNKNOWN` is not a final answer:
 * the debit is replayed with the same `txId` while betting is open, and the close of betting
 * settles it (`DEBIT_UNRESOLVED_AT_CLOSE_RULE`).
 *
 * `REFUSED:DEBIT_ROLLED_BACK` can only answer a debit delivered after its own rollback
 * (D-051): the bet was already refused, nothing reaches the player. If it ever answers a bet
 * that is still pending, the bet is refused `INTERNAL_ERROR` and the anomaly is reported.
 */
export const DEBIT_ANSWER_RULES = {
  OK: { outcome: 'OK', debitStatus: 'SUCCEEDED', betTransition: null, playerCode: null, alert: null },
  'REFUSED:INSUFFICIENT_FUNDS': {
    outcome: 'REFUSED',
    debitStatus: 'REFUSED',
    betTransition: 'DEBIT_REFUSED',
    playerCode: 'INSUFFICIENT_FUNDS',
    alert: null,
  },
  'REFUSED:PLAYER_BLOCKED': {
    outcome: 'REFUSED',
    debitStatus: 'REFUSED',
    betTransition: 'DEBIT_REFUSED',
    playerCode: 'PLAYER_BLOCKED',
    alert: null,
  },
  // The player was just authenticated by this very wallet: an inconsistency handled on our side.
  'REFUSED:PLAYER_NOT_FOUND': {
    outcome: 'REFUSED',
    debitStatus: 'REFUSED',
    betTransition: 'DEBIT_REFUSED',
    playerCode: 'INTERNAL_ERROR',
    alert: 'WALLET_DEBIT_ANOMALY',
  },
  'REFUSED:DEBIT_ROLLED_BACK': {
    outcome: 'REFUSED',
    debitStatus: 'REFUSED',
    betTransition: 'DEBIT_REFUSED',
    playerCode: 'INTERNAL_ERROR',
    alert: 'LATE_DEBIT_REPORTED',
  },
  // D-067: a rejected request does not prove that nothing was done. Handled as an unknown
  // outcome: refused at once, no further debit, rollback sent and replayed (W-1, W-2, W-4, W-5).
  ERROR: {
    outcome: 'ERROR',
    debitStatus: 'UNRESOLVED',
    betTransition: 'DEBIT_UNRESOLVED_AT_CLOSE',
    playerCode: 'INTERNAL_ERROR',
    alert: 'DEBIT_CANCELLED_UNRESOLVED',
  },
} as const satisfies Record<DebitAnswerKey, DebitAnswerRule>;

/** The debit had no usable answer when betting closed (SPEC §6, D-057). */
export const DEBIT_UNRESOLVED_AT_CLOSE_RULE = {
  outcome: 'UNKNOWN',
  debitStatus: 'UNRESOLVED',
  betTransition: 'DEBIT_UNRESOLVED_AT_CLOSE',
  playerCode: 'WALLET_UNAVAILABLE',
  alert: 'DEBIT_CANCELLED_UNRESOLVED',
} as const;

/**
 * `true` when a debit with this outcome is rolled back as soon as its bet is refused.
 *
 * D-067: always after a rejected request (`ERROR`) or an unknown outcome.
 *
 * D-076, EC-50 (a) — `safetyRollbackAfterRefusal`: a refusal of the wallet does not repeat the
 * `txId` of the request, so a refusal crossed with the answer of another debit reads exactly
 * like the refusal of a debit that WAS applied. Until the wallet repeats the `txId` in its
 * refusals (Q-25), a SAFETY ROLLBACK follows every refused debit. It moves nothing when the
 * debit was really refused (D-051), and gives the stake back when it was not. It can never
 * cancel the debit of a bet that plays: it is recorded in the transaction that makes the bet
 * `CANCELLED`, and the database accepts a rollback for a `CANCELLED` or `REFUNDED` bet only.
 */
export function debitRuleRequiresRollback(rule: { readonly outcome: DebitOutcome }, safetyRollbackAfterRefusal = false): boolean {
  if (ROLLBACK_DUTY_BY_DEBIT_OUTCOME[rule.outcome] === 'ALWAYS') return true;
  return safetyRollbackAfterRefusal && rule.outcome === 'REFUSED';
}

export function debitAnswerKey(
  answer: { readonly outcome: 'OK' } | { readonly outcome: 'REFUSED'; readonly code: DebitRefusalCode } | { readonly outcome: 'ERROR'; readonly code: WalletProtocolErrorCode },
): DebitAnswerKey {
  if (answer.outcome === 'REFUSED') return `REFUSED:${answer.code}`;
  return answer.outcome;
}

// ---------------------------------------------------------------------------
// Why a recorded bet was refused: the answer replayed for its `requestId`
// ---------------------------------------------------------------------------

/**
 * Code of `bet.rejected` for a bet that ended `CANCELLED` without having played, rebuilt from
 * what the database keeps (trigger of the cancellation, status and code of the debit): the
 * same request replayed gets the same answer, from any replica, after any restart.
 */
export function rejectionCodeOfCancelledBet(
  trigger: BetTransitionTrigger,
  debit: { readonly status: WalletTxStatus; readonly walletCode: string | null },
): BetRejectionCode {
  if (trigger === 'DEBIT_REFUSED') {
    const key = `REFUSED:${debit.walletCode ?? ''}`;
    const rule = (DEBIT_ANSWER_RULES as Readonly<Record<string, DebitAnswerRule>>)[key];
    return rule?.playerCode ?? 'INTERNAL_ERROR';
  }
  if (trigger === 'DEBIT_UNRESOLVED_AT_CLOSE') {
    // Debit applied but the bet was not handed to the engine before the start: too late.
    if (debit.status === 'SUCCEEDED') return 'BETTING_CLOSED';
    // A rejected request keeps its code (D-067); no answer at all keeps none (SPEC §6).
    return debit.walletCode === null ? DEBIT_UNRESOLVED_AT_CLOSE_RULE.playerCode : DEBIT_ANSWER_RULES.ERROR.playerCode;
  }
  // ENGINE_REFUSED: the engine read the bet after betting closed (D-035).
  return 'BETTING_CLOSED';
}

// ---------------------------------------------------------------------------
// rollback
// ---------------------------------------------------------------------------

export type RollbackRefusalCode = (typeof ROLLBACK_REFUSAL_CODES)[number];

/**
 * A final answer to a rollback. `DEBIT_NOT_FOUND` reads differently according to what the
 * debit ever answered (D-050): nothing to cancel when it never had an `OK`, an anomaly when it had.
 */
export type RollbackAnswerKey =
  | 'OK'
  | 'REFUSED:DEBIT_ALREADY_CREDITED'
  | 'REFUSED:DEBIT_NOT_FOUND:DEBIT_NEVER_CONFIRMED'
  | 'REFUSED:DEBIT_NOT_FOUND:DEBIT_CONFIRMED';

export interface RollbackAnswerRule {
  /** Final status of the `wallet_tx` row of the rollback. */
  readonly rollbackStatus: Extract<WalletTxStatus, 'SUCCEEDED' | 'REFUSED' | 'NOT_APPLICABLE'>;
  /** Alert raised at once, or `null`. */
  readonly alert: OperationalAlertCode | null;
}

export const ROLLBACK_ANSWER_RULES = {
  OK: { rollbackStatus: 'SUCCEEDED', alert: null },
  // A defect of the game: a bet is never both paid and cancelled.
  'REFUSED:DEBIT_ALREADY_CREDITED': { rollbackStatus: 'REFUSED', alert: 'WALLET_MOVEMENT_REFUSED' },
  // Nothing to cancel: the outcome is recorded and the debit stays on the watch list (W-5).
  'REFUSED:DEBIT_NOT_FOUND:DEBIT_NEVER_CONFIRMED': { rollbackStatus: 'NOT_APPLICABLE', alert: null },
  // The wallet confirmed the debit and now says it does not know it.
  'REFUSED:DEBIT_NOT_FOUND:DEBIT_CONFIRMED': { rollbackStatus: 'REFUSED', alert: 'WALLET_MOVEMENT_REFUSED' },
} as const satisfies Record<RollbackAnswerKey, RollbackAnswerRule>;

export function rollbackAnswerKey(
  answer: { readonly outcome: 'OK' } | { readonly outcome: 'REFUSED'; readonly code: RollbackRefusalCode },
  debitStatus: WalletTxStatus,
): RollbackAnswerKey {
  if (answer.outcome === 'OK') return 'OK';
  if (answer.code === 'DEBIT_ALREADY_CREDITED') return 'REFUSED:DEBIT_ALREADY_CREDITED';
  return debitStatus === 'SUCCEEDED' ? 'REFUSED:DEBIT_NOT_FOUND:DEBIT_CONFIRMED' : 'REFUSED:DEBIT_NOT_FOUND:DEBIT_NEVER_CONFIRMED';
}

/**
 * A rollback that is not settled is replayed without limit of time (W-4): no answer, an
 * unreadable answer, or a rejected request. The last two raise `WALLET_MOVEMENT_REFUSED` at
 * the first occurrence, without stopping the replays (D-049, D-050).
 */
export const ROLLBACK_REPLAY_ALERT: OperationalAlertCode = 'WALLET_MOVEMENT_REFUSED';

// ---------------------------------------------------------------------------
// credit (J2-M4)
// ---------------------------------------------------------------------------

export type CreditRefusalCode = (typeof CREDIT_REFUSAL_CODES)[number];

/** An answer of the wallet to a credit, as a key of the table: `OK`, `REFUSED:<code>`, `ERROR`, `UNKNOWN:<kind>`. */
export type CreditAnswerKey = 'OK' | `REFUSED:${CreditRefusalCode}` | 'ERROR' | 'UNKNOWN:UNREADABLE' | 'UNKNOWN:NO_ANSWER';

export interface CreditAnswerRule {
  /** Status of the `wallet_tx` row of the credit after this answer. `PENDING`: replayed with the same `txId`. */
  readonly creditStatus: Extract<WalletTxStatus, 'SUCCEEDED' | 'REFUSED' | 'PENDING'>;
  /** Alerts raised at the first occurrence for the credit; the replays, when there are any, go on. */
  readonly alerts: readonly OperationalAlertCode[];
}

/**
 * One row per answer of the wallet to a credit (D-050, D-062, D-066, D-070 point 6). The bet
 * is `CASHED` and stays so whatever the wallet answers: the gain is owed (SPEC §6).
 *
 * - `OK`: delivered; an unknown field in the answer changes nothing (D-049).
 * - `REFUSED`: final, the replay would get the same answer: not replayed (D-062). The gain is
 *   paid by Bet360 customer service within 24 hours (D-066): two alerts, at once.
 * - `ERROR`: the request itself was rejected. It stays `PENDING`, is replayed, and is reported
 *   at once (D-070: only `REFUSED` is final).
 * - `UNKNOWN`: no usable answer. Replayed until the wallet answers; an UNREADABLE answer is
 *   reported at once (D-049), a missing one only after `creditAlertAfterMs`
 *   (`CREDIT_PENDING_TOO_LONG`).
 */
export const CREDIT_ANSWER_RULES = {
  OK: { creditStatus: 'SUCCEEDED', alerts: [] },
  'REFUSED:DEBIT_NOT_FOUND': { creditStatus: 'REFUSED', alerts: ['WALLET_MOVEMENT_REFUSED', 'CREDIT_REFUSED_PAYOUT_DUE'] },
  'REFUSED:DEBIT_ROLLED_BACK': { creditStatus: 'REFUSED', alerts: ['WALLET_MOVEMENT_REFUSED', 'CREDIT_REFUSED_PAYOUT_DUE'] },
  ERROR: { creditStatus: 'PENDING', alerts: ['WALLET_MOVEMENT_REFUSED'] },
  'UNKNOWN:UNREADABLE': { creditStatus: 'PENDING', alerts: ['WALLET_MOVEMENT_REFUSED'] },
  'UNKNOWN:NO_ANSWER': { creditStatus: 'PENDING', alerts: [] },
} as const satisfies Record<CreditAnswerKey, CreditAnswerRule>;

export function creditAnswerKey(
  answer:
    | { readonly outcome: 'OK' }
    | { readonly outcome: 'REFUSED'; readonly code: CreditRefusalCode }
    | { readonly outcome: 'ERROR'; readonly code: WalletProtocolErrorCode }
    | { readonly outcome: 'UNKNOWN'; readonly reason: string },
): CreditAnswerKey {
  switch (answer.outcome) {
    case 'OK':
    case 'ERROR':
      return answer.outcome;
    case 'REFUSED':
      return `REFUSED:${answer.code}`;
    case 'UNKNOWN':
      return answer.reason === 'INVALID_RESPONSE' ? 'UNKNOWN:UNREADABLE' : 'UNKNOWN:NO_ANSWER';
  }
}
