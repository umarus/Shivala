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
} from './migrator.js';
