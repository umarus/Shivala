import * as v from 'valibot';

/**
 * Stable codes of the operational alerts the decisions require (D-049, D-050, D-055 to D-060).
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
  /** A credit is still not delivered after `creditAlertAfterMs` (SPEC §6). */
  CREDIT_PENDING_TOO_LONG: 'THRESHOLD',
  /** A round was voided: every voiding is traced and published (D-056). */
  ROUND_VOIDED: 'IMMEDIATE',
  /** A `game_config` row of a draw parameter does not respect the notice period (D-055). */
  DRAW_PARAMETER_NOTICE_VIOLATED: 'IMMEDIATE',
  /** An engine event of a deposed engine epoch was read (D-059). */
  STALE_ENGINE_EPOCH: 'IMMEDIATE',
  /** An engine event is missing in the sequence of its round for too long (D-058). */
  ENGINE_EVENT_GAP: 'THRESHOLD',
  /** Two different engine events claim the same position in a round (D-058, D-059). */
  ENGINE_SEQUENCE_CONFLICT: 'IMMEDIATE',
  /** An engine event applied in order met a bet in a status the table does not allow (D-058). */
  ENGINE_EVENT_ANOMALY: 'IMMEDIATE',
  /** A cashout decision failed the cross-checks of the bets service (D-060). */
  ENGINE_DECISION_REJECTED: 'IMMEDIATE',
  /** `registeredBetCount` of `engine.round_started` differs from the bets service's count. */
  REGISTERED_BET_COUNT_MISMATCH: 'IMMEDIATE',
} as const satisfies Record<string, 'IMMEDIATE' | 'THRESHOLD'>;

export type OperationalAlertCode = keyof typeof OPERATIONAL_ALERTS;

export const OPERATIONAL_ALERT_CODES = Object.freeze(Object.keys(OPERATIONAL_ALERTS)) as readonly OperationalAlertCode[];

export const operationalAlertCodeSchema = v.picklist(OPERATIONAL_ALERT_CODES);
