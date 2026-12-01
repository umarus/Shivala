/**
 * Names and enumerations of the database schema (migrations 0002 to 0010), for the services
 * that write to it. The SQL files are the source of truth; `schema.test.ts` checks that the
 * lists below are the ones written in the CHECK constraints.
 *
 * `@shivala/db` does not depend on `@shivala/protocol` (ARCHITECTURE §5.8): the enumerations
 * that exist there (`ROUND_STATES`, `BET_STATUSES`, `WALLET_TX_TYPES`, `ROUND_VOID_REASONS`,
 * `BET_STATUS_TRANSITIONS`) are mirrored here. The bets service, which depends on both,
 * checks at compile time that the two sides agree.
 */

export const DB_TABLES = {
  rounds: 'rounds',
  roundExposure: 'round_exposure',
  bets: 'bets',
  betStatusHistory: 'bet_status_history',
  walletTx: 'wallet_tx',
  walletTxHistory: 'wallet_tx_history',
  gameConfig: 'game_config',
  auditLog: 'audit_log',
  engineEventCursor: 'engine_event_cursor',
  engineEventsApplied: 'engine_events_applied',
  engineEventConflicts: 'engine_event_conflicts',
  refusedCredits: 'refused_credits',
  refusedCreditPayouts: 'refused_credit_payouts',
  gameConfigNoticeVerdicts: 'game_config_notice_verdicts',
} as const;
export type DbTableName = (typeof DB_TABLES)[keyof typeof DB_TABLES];
export const DB_TABLE_NAMES: readonly DbTableName[] = Object.values(DB_TABLES);

/** Tables that accept INSERT only: UPDATE, DELETE and TRUNCATE are refused by trigger. */
export const APPEND_ONLY_TABLES = [
  DB_TABLES.gameConfig,
  DB_TABLES.auditLog,
  DB_TABLES.betStatusHistory,
  DB_TABLES.walletTxHistory,
  DB_TABLES.engineEventsApplied,
  DB_TABLES.engineEventConflicts,
  DB_TABLES.refusedCredits,
  DB_TABLES.refusedCreditPayouts,
  DB_TABLES.gameConfigNoticeVerdicts,
] as const satisfies readonly DbTableName[];

export const DB_ROUND_STATES = ['BETTING', 'RUNNING', 'CRASHED', 'SETTLED'] as const;
export const DB_ROUND_VOID_REASONS = ['ENGINE_FAILOVER', 'ENGINE_ABORT'] as const;
export const DB_VOIDABLE_ROUND_STATES = ['BETTING', 'RUNNING'] as const;
export const DB_BET_STATUSES = ['PENDING', 'ACTIVE', 'CASHED', 'LOST', 'CANCELLED', 'REFUNDED'] as const;
export type DbBetStatus = (typeof DB_BET_STATUSES)[number];
export const DB_BET_TRANSITION_TRIGGERS = [
  'ENGINE_REGISTERED',
  'DEBIT_REFUSED',
  'DEBIT_UNRESOLVED_AT_CLOSE',
  'ENGINE_REFUSED',
  'PLAYER_CANCELLED',
  'CASHOUT_DECIDED',
  'ROUND_CRASHED',
  'ROUND_VOIDED',
] as const;
export type DbBetTransitionTrigger = (typeof DB_BET_TRANSITION_TRIGGERS)[number];

/** The status changes the trigger `bets_guard_update` accepts, and no other. */
export const DB_BET_STATUS_TRANSITIONS = [
  { from: 'PENDING', to: 'ACTIVE', trigger: 'ENGINE_REGISTERED' },
  { from: 'PENDING', to: 'CANCELLED', trigger: 'DEBIT_REFUSED' },
  { from: 'PENDING', to: 'CANCELLED', trigger: 'DEBIT_UNRESOLVED_AT_CLOSE' },
  { from: 'PENDING', to: 'CANCELLED', trigger: 'ENGINE_REFUSED' },
  { from: 'PENDING', to: 'REFUNDED', trigger: 'ROUND_VOIDED' },
  { from: 'ACTIVE', to: 'CANCELLED', trigger: 'PLAYER_CANCELLED' },
  { from: 'ACTIVE', to: 'CASHED', trigger: 'CASHOUT_DECIDED' },
  { from: 'ACTIVE', to: 'LOST', trigger: 'ROUND_CRASHED' },
  { from: 'ACTIVE', to: 'REFUNDED', trigger: 'ROUND_VOIDED' },
] as const satisfies readonly { from: DbBetStatus; to: DbBetStatus; trigger: DbBetTransitionTrigger }[];

export const DB_WALLET_TX_TYPES = ['DEBIT', 'CREDIT', 'ROLLBACK'] as const;

/**
 * Statuses of a `wallet_tx` row (D-050, D-057, D-062, D-070 point 6). Mirror of
 * `WALLET_TX_STATUSES` of `@shivala/protocol`, checked by the bets service.
 *
 * - `PENDING`: no final answer yet; to send, or to replay with the same `tx_id`. A credit or a
 *   rollback whose request was rejected (`ERROR`) stays here: replayed, alert at once.
 * - `SUCCEEDED`: the wallet answered `OK`.
 * - `REFUSED`: the wallet answered `REFUSED`, and only that; final, never replayed (D-062).
 * - `NOT_APPLICABLE`: nothing to move — rollback of a debit the wallet says it never applied.
 * - `UNRESOLVED`: debit cancelled while its outcome was never known, or whose request was
 *   rejected (D-057, W-4; D-067). Never replayed; on the watch list (`DEBITS_TO_WATCH_SQL`)
 *   until the reconciliation settles it.
 */
export const WALLET_TX_STATUSES = ['PENDING', 'SUCCEEDED', 'REFUSED', 'NOT_APPLICABLE', 'UNRESOLVED'] as const;
export type WalletTxStatus = (typeof WALLET_TX_STATUSES)[number];

/** Statuses a `wallet_tx` row never leaves. */
export const FINAL_WALLET_TX_STATUSES = ['SUCCEEDED', 'REFUSED', 'NOT_APPLICABLE'] as const satisfies readonly WalletTxStatus[];

/** Alerts an applied engine event may be recorded with (`engine_events_applied.anomaly`). */
export const DB_ENGINE_EVENT_ANOMALIES = ['ENGINE_EVENT_ANOMALY', 'ENGINE_DECISION_REJECTED'] as const;

/**
 * Keys of `game_config` bound by the 24 h notice (D-055, extended by D-063), as written in the
 * trigger since migration 0007. Mirror of `NOTICE_BOUND_GAME_CONFIG_KEYS` of
 * `@shivala/protocol`: the bets service checks at compile time that the two lists agree.
 */
export const DB_NOTICE_BOUND_CONFIG_KEYS = ['houseEdgeBps', 'maxMultiplierCents', 'maxPayoutPerBet', 'maxBet', 'maxRoundExposure'] as const;
/** Deadline written in `wallet_tx_record_refused_credit` (D-066): refusal + 24 hours. */
export const DB_REFUSED_CREDIT_PAYOUT_DEADLINE_HOURS = 24;

/** Notice period written in `game_config_notice_satisfied` (D-055). */
export const DB_DRAW_PARAMETER_NOTICE_HOURS = 24;

/**
 * Constraints whose violation is an expected business answer, by the `constraint` field of
 * the PostgreSQL error. Everything else is a defect.
 */
export const DB_CONSTRAINTS = {
  /** A bet that is not CANCELLED already holds the slot (D-054): `SLOT_TAKEN`. */
  betSlotHolder: 'bets_slot_holder_key',
  /** The `requestId` was already used (SPEC §7, D-062): replay, or `REQUEST_ID_CONFLICT`. */
  betRequestId: 'bets_request_id_key',
  /** The round is full (D-061): `ROUND_EXPOSURE_EXCEEDED`. */
  roundExposureCap: 'round_exposure_within_cap',
  /** A movement already exists for this bet and type (D-034). */
  walletTxId: 'wallet_tx_pkey',
  /** A movement does not agree with its bet; checked at commit. */
  walletTxAgreesWithBet: 'wallet_tx_agrees_with_bet',
  /** Change of a draw parameter announced less than 24 h ahead (D-055). */
  drawParameterNotice: 'game_config_draw_parameter_notice',
  /** The transaction announcing a draw parameter change stayed open too long (D-055). */
  drawParameterPromptCommit: 'game_config_draw_parameter_prompt_commit',
  /** A fifth pending change of a key bound by the notice (D-071, EC-46 a). */
  gameConfigPendingChangesCap: 'game_config_pending_changes_cap',
  /** A verdict recorded for a row that is not a change of a bound key (D-072). */
  noticeVerdictOfBoundChange: 'game_config_notice_verdicts_of_bound_change',
  /** A change that leaves less than 24 h recorded as accepted (D-072). */
  noticeVerdictAcceptsFullNotice: 'game_config_notice_verdicts_accepts_full_notice',
  /** A second verdict for the same change (D-072: given once). */
  noticeVerdictOnce: 'game_config_notice_verdicts_pkey',
  /** Two rows of a key with the same `valid_from` (D-055, rule 6). */
  gameConfigKeyValidFrom: 'game_config_key_valid_from_key',
  /** The engine event is not the next one: early, or already applied (D-058). */
  engineEventInOrder: 'engine_events_applied_in_order',
  /** The engine event comes from a deposed epoch (D-059). */
  engineEventEpochNotStale: 'engine_events_applied_epoch_not_stale',
  /** The mark "submitted" is asked for a bet that is not PENDING (D-064, S-1). */
  betSubmissionOfPendingBet: 'bets_submission_of_pending_bet',
  /** The mark "submitted" comes after the start or the voiding of the round (D-064, S-1, S-3). */
  betSubmissionWhileBetting: 'bets_submission_while_betting',
  /** The mark "submitted" is asked before the debit succeeded (D-064, S-1). */
  betSubmissionAfterDebit: 'bets_submission_after_debit',
  /** An answer of the engine is applied to a bet that was never submitted (D-064, S-6). */
  betEngineAnswerNeedsSubmission: 'bets_engine_answer_needs_submission',
  /** A submitted bet is cancelled for its debit instead of waiting for the engine (O-6). */
  betSubmittedWaitsForEngine: 'bets_submitted_bet_waits_for_engine',
  /** A credit is recorded as refused without the refusal code of the wallet (D-066). */
  refusedCreditHasCode: 'wallet_tx_refused_credit_has_code',
  /** The payment of a refused credit is recorded twice (D-066). */
  refusedCreditPayout: 'refused_credit_payouts_pkey',
  /** A payout above the exposure the bet was counted for (D-031, D-070): a defect. */
  betPayoutWithinExposure: 'bets_payout_within_exposure',
} as const;

/** Most pending changes of one bound key, as written in `game_config_guard_insert` since 0010 (D-071). */
export const DB_NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY = 4;

/** Verdicts of the re-check of the notice (`game_config_notice_verdicts`, D-072), and the reasons each one may carry. */
export const DB_NOTICE_VERDICT_REASONS = {
  ACCEPTED: ['NOTICE_RESPECTED', 'COMMIT_INSTANT_UNKNOWN_IN_DEVELOPMENT'],
  REJECTED: ['NOTICE_TOO_SHORT', 'COMMITTED_TOO_LATE', 'COMMIT_INSTANT_UNKNOWN', 'PENDING_CAP_EXCEEDED', 'LIMITS_INCOHERENT', 'VALUE_INVALID'],
} as const;
export type DbNoticeVerdict = keyof typeof DB_NOTICE_VERDICT_REASONS;
export type DbNoticeVerdictReason = (typeof DB_NOTICE_VERDICT_REASONS)[DbNoticeVerdict][number];

/**
 * Group roles of D-075 (migration 0010). None may log in: the login accounts are members of
 * them and are created at deployment. `owner` runs the migrations and nothing else.
 */
export const DB_ROLES = {
  owner: 'shivala_owner',
  bets: 'shivala_bets',
  config: 'shivala_config',
  readonly: 'shivala_readonly',
} as const;
export type DbRoleName = (typeof DB_ROLES)[keyof typeof DB_ROLES];
