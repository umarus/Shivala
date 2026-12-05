import * as v from 'valibot';

/**
 * Stable codes of the operational alerts the decisions require (D-049, D-050, D-055 to D-060,
 * D-064 to D-066, D-080, D-097).
 * An alert is raised for the operator, never shown to a player. Same rule as the error codes:
 * a code is never renamed nor reused with another meaning.
 *
 * `IMMEDIATE`: raised at the first occurrence. `THRESHOLD`: raised after a delay or a count
 * defined by the task that implements it.
 */
export const OPERATIONAL_ALERTS = {
  /** A debit was cancelled while its outcome was unknown: it may still reach the wallet (D-057). */
  DEBIT_CANCELLED_UNRESOLVED: 'IMMEDIATE',
  /** The wallet answered a late debit after its rollback, or applied it (D-051, D-057). */
  LATE_DEBIT_REPORTED: 'IMMEDIATE',
  /** A credit or a rollback was refused, rejected or unreadable (D-049, D-050). */
  WALLET_MOVEMENT_REFUSED: 'IMMEDIATE',
  /**
   * A credit was refused for good by the wallet: the gain is owed and Bet360 customer service
   * pays it by hand within 24 hours (D-066). Addressed to customer service, raised together
   * with `WALLET_MOVEMENT_REFUSED`; carries what `refusedCreditSchema` describes.
   */
  CREDIT_REFUSED_PAYOUT_DUE: 'IMMEDIATE',
  /** A refused credit is still not recorded as paid 24 hours after its refusal (D-066). */
  REFUSED_CREDIT_PAYOUT_OVERDUE: 'THRESHOLD',
  /** A credit is still not delivered after `creditAlertAfterMs` (SPEC §6). */
  CREDIT_PENDING_TOO_LONG: 'THRESHOLD',
  /** A round was voided: every voiding is traced and published (D-056). */
  ROUND_VOIDED: 'IMMEDIATE',
  /** A `game_config` row of a draw parameter does not respect the notice period (D-055). */
  DRAW_PARAMETER_NOTICE_VIOLATED: 'IMMEDIATE',
  /** An engine event of a deposed engine epoch was read (D-059). */
  STALE_ENGINE_EPOCH: 'IMMEDIATE',
  /**
   * An engine event is missing for too long in the sequence of the stream; `seq` is global,
   * not per round (D-058).
   */
  ENGINE_EVENT_GAP: 'THRESHOLD',
  /**
   * A position of the stream that is already applied is claimed by a newer epoch or by an
   * event that is not the one recorded there (D-058, D-059, D-065).
   */
  ENGINE_SEQUENCE_CONFLICT: 'IMMEDIATE',
  /** An engine event applied in order met a bet in a status the table does not allow (D-058). */
  ENGINE_EVENT_ANOMALY: 'IMMEDIATE',
  /** A cashout decision failed the cross-checks of the bets service (D-060). */
  ENGINE_DECISION_REJECTED: 'IMMEDIATE',
  /** `registeredBetCount` of `engine.round_started` differs from the bets service's count. */
  REGISTERED_BET_COUNT_MISMATCH: 'IMMEDIATE',
  /**
   * A bet marked as submitted has no answer of the engine although `bets.bet_placed` was
   * written again: its round cannot close (D-064).
   */
  BET_SUBMISSION_UNANSWERED: 'THRESHOLD',
  /**
   * An entry of a durable stream was set aside: no `payload` field, a value that is not JSON,
   * or a message that does not match the schema of its stream (D-078, D-080). Either one of
   * our services is at fault or the entry was written by a stranger (D-060). Raised by the
   * bets service for `engine-events`; the engine has no alert channel and exposes a counter
   * per stream, on which the same alert is raised.
   */
  STREAM_ENTRY_REJECTED: 'IMMEDIATE',
  /**
   * A debit was refused `PLAYER_NOT_FOUND` although the player holds a valid session (D-050),
   * or the answer to a debit could not be read (D-049).
   */
  WALLET_DEBIT_ANOMALY: 'IMMEDIATE',
  /**
   * The game configuration of the database is incoherent or holds an unusable row: it is not
   * published to the engine, which keeps the previous one (D-080, D-085).
   */
  GAME_CONFIG_NOT_PUBLISHED: 'IMMEDIATE',
  /**
   * A round opens while an earlier round is neither closed nor voided (D-080, EC-52): the
   * takeover of D-086 did not happen or did not finish. Money may be held on the earlier round.
   */
  ROUND_LEFT_OPEN: 'IMMEDIATE',
  /**
   * A token of the SIMULATED Bet360 platform, or a token signed by a simulation key, was
   * presented to a service that is not in simulated mode (D-097). The token is refused like
   * any invalid token; the alert says that somebody holds development material and tries it
   * here, or that a client is pointed at the wrong environment. Raised by the gateway, at most
   * once a minute per process, with the count since the last one.
   */
  SIMULATED_TOKEN_PRESENTED: 'IMMEDIATE',
} as const satisfies Record<string, 'IMMEDIATE' | 'THRESHOLD'>;

export type OperationalAlertCode = keyof typeof OPERATIONAL_ALERTS;

export const OPERATIONAL_ALERT_CODES = Object.freeze(Object.keys(OPERATIONAL_ALERTS)) as readonly OperationalAlertCode[];

export const operationalAlertCodeSchema = v.picklist(OPERATIONAL_ALERT_CODES);

/**
 * Alert codes RESERVED for the multi-operator platform and the back-office (D-118). Written in
 * the contract from J6-A1, NOT yet in `OPERATIONAL_ALERTS`: a code of the live catalogue must be
 * raised by a service (rule of the tester, `tests/src/contracts/spec-coverage.test.ts`). Each
 * one moves into `OPERATIONAL_ALERTS`, by a commit of Awa, when the task that raises it is
 * integrated (named below). Same rules: never renamed nor reused.
 */
export const RESERVED_MULTI_OPERATOR_ALERTS = {
  /** An operator was suspended or resumed (D-107). Raised by the back-office API (J6-Y2). */
  OPERATOR_SUSPENDED: 'IMMEDIATE',
  /** The room was paused or resumed (D-107). Raised by the engine (J6-K1). */
  ROOM_PAUSED: 'IMMEDIATE',
  /**
   * A wallet answered in another currency than its operator's, or a money request named another
   * currency than its operator's (D-114). Refused, nothing moved. Raised by the connector or the
   * bets service (J6-M2, J6-M3).
   */
  OPERATOR_CURRENCY_MISMATCH: 'IMMEDIATE',
  /** The chain of fingerprints of the audit log is broken (D-108). Raised by the back-office API (J6-Y2). */
  AUDIT_CHAIN_BROKEN: 'IMMEDIATE',
  /** A closed accounting day recomputed from the bets gives other figures (D-109). Raised by the reports (J6-M4). */
  DAILY_CLOSE_RECOMPUTE_MISMATCH: 'IMMEDIATE',
  /** A back-office account was locked after repeated failures (D-110). Raised by the back-office API (J6-Y2). */
  BACKOFFICE_ACCOUNT_LOCKED: 'THRESHOLD',
  /** A launch ticket was presented again, expired, or for another operator (D-111). Raised by the gateway (J6-Y1). */
  LAUNCH_TICKET_REJECTED: 'THRESHOLD',
  /**
   * The daily reconciliation of an operator (`npm run reconcile`, J3-M2) found a discrepancy
   * that is not a late debit (D-057, D-128): a movement missing on one side, twice, with another
   * amount, player or currency, a movement that did not complete, a manual payout missing from
   * the statement. Names the bet, the player, the amount and the `txId`. `LATE_DEBIT_REPORTED`
   * keeps the late debits (EC-21, D-076); `SAFETY_ROLLBACK_REFUNDED` lines are listed, not
   * alerted (D-081). Raised by the bets service (Mariam, J3-M2 continued).
   */
  RECONCILIATION_DISCREPANCY: 'IMMEDIATE',
} as const satisfies Record<string, 'IMMEDIATE' | 'THRESHOLD'>;

export type ReservedMultiOperatorAlertCode = keyof typeof RESERVED_MULTI_OPERATOR_ALERTS;
