/**
 * Pure rules of the migration ledger: file naming, ordering, and comparison
 * between the migration files and what a database says was applied.
 * No I/O here, so everything is unit-testable without PostgreSQL.
 */

/** `0001_create-rounds.sql`: four digits, underscore, kebab-case name, `.sql`. */
export const MIGRATION_FILE_NAME_PATTERN = /^(\d{4})_[a-z0-9]+(?:-[a-z0-9]+)*\.sql$/;

/** Number of the first migration file. Number 0 is reserved for the tool's own ledger table. */
export const FIRST_MIGRATION_ID = 1;

export type MigrationFileNamesResult =
  | { readonly ok: true; readonly orderedFileNames: readonly string[] }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * Checks the content of the migrations directory: every entry is a well-named
 * SQL file and the numbers are consecutive from 0001, without gap or duplicate.
 */
export function checkMigrationFileNames(fileNames: readonly string[]): MigrationFileNamesResult {
  const problems: string[] = [];
  const numbered: { readonly id: number; readonly fileName: string }[] = [];

  for (const fileName of fileNames) {
    const match = MIGRATION_FILE_NAME_PATTERN.exec(fileName);
    const digits = match?.[1];
    if (digits === undefined) {
      problems.push(`'${fileName}': expected NNNN_kebab-case-name.sql (plain SQL files only)`);
      continue;
    }
    numbered.push({ id: Number.parseInt(digits, 10), fileName });
  }

  numbered.sort((a, b) => a.id - b.id || a.fileName.localeCompare(b.fileName));

  let expectedId = FIRST_MIGRATION_ID;
  let previous: { readonly id: number; readonly fileName: string } | undefined;
  for (const entry of numbered) {
    if (previous !== undefined && previous.id === entry.id) {
      problems.push(`'${entry.fileName}': number already used by '${previous.fileName}'`);
    } else {
      if (entry.id !== expectedId) {
        problems.push(
          `'${entry.fileName}': expected number ${String(expectedId).padStart(4, '0')} (numbers are consecutive from 0001)`,
        );
      }
      expectedId = entry.id + 1;
    }
    previous = entry;
  }

  if (problems.length > 0) {
    return { ok: false, problems };
  }
  return { ok: true, orderedFileNames: numbered.map((entry) => entry.fileName) };
}

/** A migration as found on disk. `hash` covers the file name and its content. */
export interface LocalMigration {
  readonly id: number;
  readonly name: string;
  readonly fileName: string;
  readonly hash: string;
}

/** A row of the ledger table: a migration the database says it has applied. */
export interface AppliedMigration {
  readonly id: number;
  readonly name: string;
  readonly hash: string;
  readonly executedAt: Date | null;
}

/**
 * - `applied`: in the ledger, file unchanged.
 * - `pending`: file present, not applied yet.
 * - `modified`: applied, but the file was edited or renamed since. Forbidden.
 * - `missing-file`: applied, but the file no longer exists. Forbidden.
 */
export type MigrationState = 'applied' | 'pending' | 'modified' | 'missing-file';

export interface MigrationStatusEntry {
  readonly id: number;
  readonly name: string;
  readonly fileName: string | null;
  readonly state: MigrationState;
  readonly executedAt: Date | null;
}

/** Compares the files with the ledger, ordered by migration number. */
export function compareWithLedger(
  local: readonly LocalMigration[],
  applied: readonly AppliedMigration[],
): MigrationStatusEntry[] {
  const localById = new Map(local.map((migration) => [migration.id, migration]));
  const appliedById = new Map(applied.map((migration) => [migration.id, migration]));
  const ids = [...new Set([...localById.keys(), ...appliedById.keys()])].sort((a, b) => a - b);

  const entries: MigrationStatusEntry[] = [];
  for (const id of ids) {
    const file = localById.get(id);
    const row = appliedById.get(id);
    if (file !== undefined && row !== undefined) {
      entries.push({
        id,
        name: file.name,
        fileName: file.fileName,
        state: file.hash === row.hash ? 'applied' : 'modified',
        executedAt: row.executedAt,
      });
    } else if (file !== undefined) {
      entries.push({ id, name: file.name, fileName: file.fileName, state: 'pending', executedAt: null });
    } else if (row !== undefined) {
      entries.push({ id, name: row.name, fileName: null, state: 'missing-file', executedAt: row.executedAt });
    }
  }
  return entries;
}

/** Entries that break the rule "an applied migration is never modified". */
export function findDrift(entries: readonly MigrationStatusEntry[]): MigrationStatusEntry[] {
  return entries.filter((entry) => entry.state === 'modified' || entry.state === 'missing-file');
}

function describeState(state: MigrationState): string {
  switch (state) {
    case 'applied':
      return 'applied';
    case 'pending':
      return 'pending';
    case 'modified':
      return 'MODIFIED';
    case 'missing-file':
      return 'MISSING FILE';
    default: {
      const unreachable: never = state;
      return unreachable;
    }
  }
}

/** Human-readable table for `migrate:status`. */
export function formatStatus(entries: readonly MigrationStatusEntry[]): string {
  const lines = entries.map((entry) => {
    const id = String(entry.id).padStart(4, '0');
    const state = describeState(entry.state).padEnd(12);
    const when = (entry.executedAt?.toISOString() ?? '-').padEnd(24);
    return `${id}  ${state}  ${when}  ${entry.fileName ?? `(no file) ${entry.name}`}`;
  });
  const count = (state: MigrationState): number => entries.filter((entry) => entry.state === state).length;
  const summary = `${count('applied')} applied, ${count('pending')} pending, ${findDrift(entries).length} in conflict`;
  return [`${'id'.padEnd(4)}  ${'state'.padEnd(12)}  ${'applied at'.padEnd(24)}  file`, ...lines, summary].join('\n');
}
