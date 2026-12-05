/** Package version marker. */
export const VERSION = '0.0.0';

export type { DatabaseUrlErrorCode, DatabaseUrlResult } from './database-url.js';
export { DATABASE_URL_VARIABLE, readDatabaseUrl } from './database-url.js';
export type {
  AppliedMigration,
  LocalMigration,
  MigrationFileNamesResult,
  MigrationState,
  MigrationStatusEntry,
} from './migration-status.js';
export { checkMigrationFileNames, compareWithLedger, findDrift, formatStatus } from './migration-status.js';
export type { MigrationLogger, MigrationOptions } from './migrator.js';
export {
  applyMigrations,
  LEDGER_TABLE,
  loadLocalMigrations,
  MigrationConflictError,
  MIGRATIONS_DIRECTORY,
  readMigrationStatus,
  SCHEMA_OWNER_ROLE,
} from './migrator.js';

// J2-M1: business schema (migrations 0002 to 0013), reference queries, development data set.
export type { DevSeedOptions } from './dev-seed.js';
export { DEMO_GAME_CONFIG_SEED_FILE, DEMO_OPERATORS_SEED_FILE, DEV_GAME_CONFIG_SEED_FILE, DevSeedRefusedError, demoSeedRefusal, seedDemonstrationGameConfig, seedDemonstrationOperators, seedDevelopmentGameConfig } from './dev-seed.js';
export type { AuditLineFields, AuditLogLineRow } from './audit-chain.js';
export { auditLineFieldsOf, auditLineHash, firstBrokenAuditLine } from './audit-chain.js';
export {
  AUDIT_CHAIN_CHECK_SQL,
  AUDIT_LOG_LINES_SQL,
  BETS_OWING_SUBMISSION_SQL,
  DATABASE_SESSION_FACTS_SQL,
  DEBITS_TO_WATCH_SQL,
  GAME_CONFIG_CLOCK_SQL,
  GAME_CONFIG_ROWS_SQL,
  GAME_CONFIG_ROWS_OF_OPERATOR_SQL,
  OPERATOR_CONFIG_VALUE_AT_SQL,
  PENDING_WALLET_TX_SQL,
  RECENT_ROUNDS_SQL,
  RECORD_NOTICE_VERDICT_SQL,
  RECORD_REFUSED_CREDIT_PAYOUT_SQL,
  REFUSED_CREDIT_TOTALS_SQL,
  REFUSED_CREDITS_SQL,
  ROUND_TOTALS_SQL,
  SET_BACKOFFICE_SCOPE_SQL,
  VOIDED_ROUNDS_SQL,
} from './queries.js';
export type { DbBetStatus, DbBetTransitionTrigger, DbCurrency, DbNoticeVerdict, DbNoticeVerdictReason, DbRoleName, DbTableName, WalletTxStatus } from './schema.js';
export {
  APPEND_ONLY_TABLES,
  backofficeScopeSettingValue,
  DB_AUDIT_CHAIN_GENESIS,
  DB_BACKOFFICE_ROLE,
  DB_BACKOFFICE_ROLES,
  DB_BACKOFFICE_SCOPE_SETTING,
  DB_CHANGE_REQUEST_DECISIONS,
  DB_CHANGE_REQUEST_KINDS,
  DB_CURRENCIES,
  DB_DEFAULT_ROOM_ID,
  DB_EXPORT_KINDS,
  DB_EXPORT_STATES,
  DB_GAME_STATE_EVENTS,
  DB_LEGACY_OPERATOR_ID,
  DB_OPERATOR_CONFIG_KEYS,
  DB_OPERATOR_STATUSES,
  DB_PLATFORM_SCOPE,
  DB_ROOM_CONFIG_KEYS,
  DB_BET_STATUS_TRANSITIONS,
  DB_BET_STATUSES,
  DB_BET_TRANSITION_TRIGGERS,
  DB_CONSTRAINTS,
  DB_DRAW_PARAMETER_NOTICE_HOURS,
  DB_ENGINE_EVENT_ANOMALIES,
  DB_NOTICE_BOUND_CONFIG_KEYS,
  DB_NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY,
  DB_NOTICE_VERDICT_REASONS,
  DB_REFUSED_CREDIT_PAYOUT_DEADLINE_HOURS,
  DB_ROLES,
  DB_ROUND_STATES,
  DB_ROUND_VOID_REASONS,
  DB_TABLE_NAMES,
  DB_TABLES,
  DB_VOIDABLE_ROUND_STATES,
  DB_WALLET_TX_TYPES,
  FINAL_WALLET_TX_STATUSES,
  WALLET_TX_STATUSES,
} from './schema.js';
