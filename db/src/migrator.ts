import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import pg from 'pg';
import { loadMigrationFiles, migrate } from 'postgres-migrations';

import type { AppliedMigration, LocalMigration, MigrationStatusEntry } from './migration-status.js';
import { checkMigrationFileNames, compareWithLedger, findDrift } from './migration-status.js';

/** `db/migrations/`, resolved from `db/src/` as well as from `db/dist/`. */
export const MIGRATIONS_DIRECTORY = fileURLToPath(new URL('../migrations/', import.meta.url));

/** Ledger table created and written by postgres-migrations (fixed name in that library). */
export const LEDGER_TABLE = 'migrations';

const CONNECTION_TIMEOUT_MS = 10_000;

export type MigrationLogger = (message: string) => void;

export interface MigrationOptions {
  /** PostgreSQL connection string. Comes from the environment, never from the repository. */
  readonly connectionString: string;
  /** Defaults to `db/migrations/`. Integration tests may point to another directory. */
  readonly directory?: string;
  readonly logger?: MigrationLogger;
}

/** The migration files are badly named, badly numbered, or contradict the ledger of the database. */
export class MigrationConflictError extends Error {
  override readonly name = 'MigrationConflictError';
}

/** Loads the migration files, after checking their names and numbering. Needs no database. */
export async function loadLocalMigrations(directory: string = MIGRATIONS_DIRECTORY): Promise<LocalMigration[]> {
  const check = checkMigrationFileNames(await readdir(directory));
  if (!check.ok) {
    throw new MigrationConflictError(`Invalid migrations directory:\n- ${check.problems.join('\n- ')}`);
  }
  const loaded = await loadMigrationFiles(directory);
  return loaded.map(({ id, name, fileName, hash }) => ({ id, name, fileName, hash }));
}

async function withClient<T>(connectionString: string, use: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: CONNECTION_TIMEOUT_MS });
  let connectionError: Error | undefined;
  // Without a listener, a connection lost while idle would crash the process with an unhandled 'error' event.
  client.on('error', (error) => {
    connectionError = error;
  });
  await client.connect();
  try {
    const result = await use(client);
    if (connectionError !== undefined) {
      throw connectionError;
    }
    return result;
  } finally {
    await client.end();
  }
}

function parseLedgerRow(row: unknown): AppliedMigration {
  if (typeof row === 'object' && row !== null && 'id' in row && 'name' in row && 'hash' in row) {
    const { id, name, hash } = row;
    const executedAt = 'executed_at' in row ? row.executed_at : null;
    if (
      typeof id === 'number' &&
      Number.isSafeInteger(id) &&
      typeof name === 'string' &&
      typeof hash === 'string' &&
      (executedAt === null || executedAt instanceof Date)
    ) {
      return { id, name, hash, executedAt };
    }
  }
  throw new Error(`Unexpected row shape in table '${LEDGER_TABLE}'`);
}

async function readLedger(client: pg.Client): Promise<AppliedMigration[]> {
  const presence = await client.query('SELECT to_regclass($1) IS NOT NULL AS present', [LEDGER_TABLE]);
  const first: unknown = presence.rows[0];
  const present = typeof first === 'object' && first !== null && 'present' in first && first.present === true;
  if (!present) {
    return [];
  }
  // executed_at is a "timestamp without time zone" written in the session time zone: convert it explicitly,
  // otherwise the driver would read it in the time zone of this process.
  const result = await client.query(
    `SELECT id, name, hash, executed_at AT TIME ZONE current_setting('TimeZone') AS executed_at
       FROM ${LEDGER_TABLE} ORDER BY id`,
  );
  return result.rows.map(parseLedgerRow);
}

/** Read-only: compares the migration files with the ledger of the database. Creates nothing. */
export async function readMigrationStatus(options: MigrationOptions): Promise<MigrationStatusEntry[]> {
  const local = await loadLocalMigrations(options.directory);
  const applied = await withClient(options.connectionString, readLedger);
  return compareWithLedger(local, applied);
}

/**
 * Applies the pending migrations, in order, each one in its own transaction
 * together with its ledger row, under a PostgreSQL advisory lock.
 *
 * Refuses to run when an applied migration was modified or deleted.
 * Returns what this run applied (empty when the database was up to date).
 */
export async function applyMigrations(options: MigrationOptions): Promise<LocalMigration[]> {
  const directory = options.directory ?? MIGRATIONS_DIRECTORY;
  const local = await loadLocalMigrations(directory);

  return withClient(options.connectionString, async (client) => {
    const drift = findDrift(compareWithLedger(local, await readLedger(client)));
    if (drift.length > 0) {
      const details = drift.map((entry) => `${entry.fileName ?? entry.name} (${entry.state})`).join(', ');
      throw new MigrationConflictError(
        `Applied migrations were modified or deleted: ${details}. ` +
          'An applied migration is never modified: restore the file and write a new migration instead.',
      );
    }
    await actAsSchemaOwner(client);
    // The library checks the hashes again once it holds the lock, so a concurrent run cannot slip through.
    const done = await migrate({ client }, directory, options.logger === undefined ? {} : { logger: options.logger });
    await adoptSchemaObjects(client);
    return done.map(({ id, name, fileName, hash }) => ({ id, name, fileName, hash }));
  });
}

/** Group role that owns every object of the schema since migration 0010 (D-075). Never a service. */
export const SCHEMA_OWNER_ROLE = 'shivala_owner';

const ADOPT_FUNCTION = 'shivala_adopt_schema_objects()';

async function isTrue(client: pg.Client, sql: string, values: readonly unknown[] = []): Promise<boolean> {
  const result = await client.query(sql, [...values]);
  const first: unknown = result.rows[0];
  return typeof first === 'object' && first !== null && 'answer' in first && first.answer === true;
}

/**
 * D-075: once the roles exist, a login that is not a superuser runs the migrations AS the
 * owner role it is a member of, so that what a migration creates belongs to that role at once.
 * A superuser keeps its own identity (a migration may need it) and the objects are handed over
 * afterwards by `adoptSchemaObjects`.
 */
async function actAsSchemaOwner(client: pg.Client): Promise<void> {
  const applies = await isTrue(
    client,
    `SELECT (to_regprocedure($1) IS NOT NULL
             AND NOT (SELECT rolsuper FROM pg_roles WHERE rolname = session_user)
             AND pg_has_role(session_user, $2, 'MEMBER')) AS answer`,
    [ADOPT_FUNCTION, SCHEMA_OWNER_ROLE],
  ).catch(() => false);
  if (applies) {
    await client.query(`SET ROLE ${SCHEMA_OWNER_ROLE}`);
  }
}

/** Hands to the owner role whatever the run created (function of migration 0010). Does nothing before 0010. */
async function adoptSchemaObjects(client: pg.Client): Promise<void> {
  if (await isTrue(client, `SELECT to_regprocedure($1) IS NOT NULL AS answer`, [ADOPT_FUNCTION])) {
    await client.query(`SELECT ${ADOPT_FUNCTION}`);
  }
}
