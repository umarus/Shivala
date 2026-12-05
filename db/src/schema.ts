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
  // J6-M1 (migrations 0012, 0013): the multi-operator platform and the back-office.
  rooms: 'rooms',
  operators: 'operators',
  players: 'players',
  operatorAllowedRanges: 'operator_allowed_ranges',
  operatorFeeRates: 'operator_fee_rates',
  operatorWallets: 'operator_wallets',
  operatorKeys: 'operator_keys',
  gameStateEvents: 'game_state_events',
  playerBlocks: 'player_blocks',
  playerNotes: 'player_notes',
  changeRequests: 'change_requests',
  changeRequestDecisions: 'change_request_decisions',
  backofficeUsers: 'backoffice_users',
  backofficeRoleAssignments: 'backoffice_role_assignments',
  backofficeBackupCodes: 'backoffice_backup_codes',
  backofficeSessions: 'backoffice_sessions',
  auditLogHead: 'audit_log_head',
  fxRates: 'fx_rates',
  accountingDays: 'accounting_days',
  accountingDayAdjustments: 'accounting_day_adjustments',
  monthlyStatements: 'monthly_statements',
  exports: 'exports',
  /** 0014 (J6-M4): the content of a CSV export, with its SHA-256. */
  exportFiles: 'export_files',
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
  DB_TABLES.operatorAllowedRanges,
  DB_TABLES.operatorFeeRates,
  DB_TABLES.gameStateEvents,
  DB_TABLES.playerBlocks,
  DB_TABLES.playerNotes,
  DB_TABLES.changeRequests,
  DB_TABLES.changeRequestDecisions,
  DB_TABLES.fxRates,
  DB_TABLES.accountingDays,
  DB_TABLES.accountingDayAdjustments,
  DB_TABLES.monthlyStatements,
  DB_TABLES.exportFiles,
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
  // J6-M1 (0012, 0013).
  /** A bet in another currency than its operator's (D-114): `INVALID_MESSAGE`, nothing debited. */
  betCurrencyOfOperator: 'bets_currency_of_operator',
  /** A bet in a round of another room than its operator's (D-102): a defect. */
  betRoundInOperatorRoom: 'bets_round_in_operator_room',
  /** The operator has no `maxRoundExposure` in force when the round opened (D-061): a defect of configuration. */
  roundExposureCapInForce: 'round_exposure_cap_in_force',
  /** A movement names another operator, or another currency, than its bet's: a defect. */
  walletTxOperatorOfBet: 'wallet_tx_operator_of_bet',
  walletTxCurrencyOfBet: 'wallet_tx_currency_of_bet',
  /** A configuration row of `currency` that is not the operator's (D-114). */
  gameConfigCurrencyOfOperator: 'game_config_currency_of_operator',
  /** A configuration key in the scope of the other kind, or without scope (D-106). */
  gameConfigKeyScope: 'game_config_key_scope',
  /** A suspension of a suspended operator, a resumption of an active one (D-107): replay, or conflict. */
  gameStateAlternate: 'game_state_events_alternate',
  /** A block of a blocked player, an unblock of an unblocked one (D-107). */
  playerBlockAlternate: 'player_blocks_alternate',
  /** An unblock without its approved request at two people (D-108). */
  playerUnblockApproved: 'player_blocks_unblock_approved',
  /** Someone approves or refuses their own request (D-108). */
  changeRequestFourEyes: 'change_request_decisions_four_eyes',
  /** A request withdrawn by someone else than its author. */
  changeRequestWithdrawnByAuthor: 'change_request_decisions_withdrawn_by_author',
  /** A decision after 72 hours, or an expiry before (D-108). */
  changeRequestWithinTtl: 'change_request_decisions_within_ttl',
  /** A second decision on the same request: replay, or `409`. */
  changeRequestDecidedOnce: 'change_request_decisions_pkey',
  /** Fewer than two active platform super-administrators would remain (D-117). */
  platformSuperAdminsMinimum: 'backoffice_platform_super_admins_minimum',
  /** A role with another scope than the user's (D-108). */
  roleAssignmentScopeOfUser: 'backoffice_role_assignments_scope_of_user',
  /** A third valid key for one operator, environment and use (WALLET-API.md §7.6). */
  operatorKeysTwoValidAtMost: 'operator_keys_two_valid_at_most',
  /** The fingerprint of a key already used, by this operator or another: a shared secret. */
  operatorKeyFingerprint: 'operator_keys_fingerprint_key',
  /** An operator status that does not move forward (BACKOFFICE.md §8.2). */
  operatorStatusTransition: 'operators_status_transition',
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

/**
 * Group role of the back-office API (D-105, D-110; migration 0013): reads under ROW-LEVEL
 * SECURITY, writes its own tables only, never `bets`, `wallet_tx`, `rounds` nor the
 * configuration. Same attributes as the four roles of D-075 (no login, no BYPASSRLS).
 */
export const DB_BACKOFFICE_ROLE = 'shivala_backoffice';

// ---------------------------------------------------------------------------
// Multi-operator platform (J6-M1, migrations 0012 and 0013)
// ---------------------------------------------------------------------------

/** CURRENCIES of @shivala/protocol, as written in the CHECK constraints (D-114). */
export const DB_CURRENCIES = ['XOF', 'EUR', 'USD'] as const;
export type DbCurrency = (typeof DB_CURRENCIES)[number];

/** The one room of V1 (DEFAULT_ROOM_ID of @shivala/protocol, D-102). */
export const DB_DEFAULT_ROOM_ID = 'main';

/**
 * The operator of the code that names none yet (D-118): `shivala_legacy_operator_id()`. The
 * existing rows belong to it, `bets.operator_id` defaults to it, and a configuration row
 * inserted without scope takes it for an operator key. Goes with the defaults at J6-M3/J6-A2.
 */
export const DB_LEGACY_OPERATOR_ID = 'demo-xof';

/** ROOM_GAME_CONFIG_KEYS and OPERATOR_GAME_CONFIG_KEYS of @shivala/protocol, as in `game_config_key_scope`. */
export const DB_ROOM_CONFIG_KEYS = [
  'bettingDurationMs',
  'crashedDurationMs',
  'growthRatePerMs',
  'houseEdgeBps',
  'slotsPerPlayer',
  'syncIntervalMs',
  'betIntakeGuardMs',
  'engineFailoverMaxMs',
  'maxMultiplierCents',
] as const;
export const DB_OPERATOR_CONFIG_KEYS = ['currency', 'creditAlertAfterMs', 'minBet', 'maxBet', 'maxPayoutPerBet', 'maxRoundExposure', 'requestsPerSecondLimit'] as const;

/** OPERATOR_STATUSES of @shivala/protocol/backoffice. */
export const DB_OPERATOR_STATUSES = ['DRAFT', 'TEST', 'LIVE', 'CLOSED'] as const;
/** BACKOFFICE_ROLES of @shivala/protocol/backoffice. */
export const DB_BACKOFFICE_ROLES = ['PLATFORM_SUPER_ADMIN', 'OPERATOR_ADMIN', 'RISK', 'FINANCE', 'CUSTOMER_SERVICE', 'READ_ONLY'] as const;
/** CHANGE_REQUEST_STATES of @shivala/protocol/backoffice, but PROPOSED: the decisions a request receives once. */
export const DB_CHANGE_REQUEST_DECISIONS = ['APPROVED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'] as const;
/** Kinds of changeRequestPayloadSchema of @shivala/protocol/backoffice. */
export const DB_CHANGE_REQUEST_KINDS = [
  'SETTING',
  'ALLOWED_RANGES',
  'PLAYER_UNBLOCK',
  'FX_RATE',
  'PLATFORM_FEE',
  'OPERATOR_CREATION',
  'OPERATOR_STATUS',
  'OPERATOR_WALLET',
  'KEY_ROTATION',
  'ROLE_ASSIGNMENT',
  'ROLE_REMOVAL',
  'SECOND_FACTOR_RESET',
] as const;
/** EXPORT_KINDS and EXPORT_STATES of @shivala/protocol/backoffice. */
export const DB_EXPORT_KINDS = ['DAYS', 'BET_DETAILS', 'MONTHLY_STATEMENTS', 'CONSOLIDATED'] as const;
export const DB_EXPORT_STATES = ['PENDING', 'READY', 'FAILED', 'EXPIRED'] as const;
/** Events of `game_state_events` (D-107). */
export const DB_GAME_STATE_EVENTS = ['ROOM_PAUSED', 'ROOM_RESUMED', 'OPERATOR_SUSPENDED', 'OPERATOR_RESUMED'] as const;

/**
 * The setting a back-office transaction fixes with `SET LOCAL` (or `set_config(..., true)`)
 * before it reads or writes: the operators of the user's scope (D-105). Under the role
 * `shivala_backoffice`, row-level security shows the rows of these operators only.
 */
export const DB_BACKOFFICE_SCOPE_SETTING = 'shivala.scope_operator_ids';
/** Value of the setting for a user of the platform: every operator. */
export const DB_PLATFORM_SCOPE = '*';

/**
 * The value of `shivala.scope_operator_ids` for a scope: `*` for the platform, else the
 * operators separated by commas. Throws on an identifier the database would not accept: an
 * unset or malformed setting shows nothing, and a caller must not believe otherwise.
 */
export function backofficeScopeSettingValue(scope: { readonly kind: 'PLATFORM' } | { readonly kind: 'OPERATORS'; readonly operatorIds: readonly string[] }): string {
  if (scope.kind === 'PLATFORM') return DB_PLATFORM_SCOPE;
  if (scope.operatorIds.length < 1 || scope.operatorIds.length > 64) throw new RangeError('a scope names 1 to 64 operators');
  for (const operatorId of scope.operatorIds) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/.test(operatorId)) throw new RangeError('not an operator identifier');
  }
  return scope.operatorIds.join(',');
}

/** AUDIT_CHAIN_GENESIS of @shivala/protocol/backoffice: the `previous_hash` of the first line. */
export const DB_AUDIT_CHAIN_GENESIS = '0'.repeat(64);
