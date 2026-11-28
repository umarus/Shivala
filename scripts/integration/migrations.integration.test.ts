import { appendFile, cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  LEDGER_TABLE,
  MIGRATIONS_DIRECTORY,
  MigrationConflictError,
  applyMigrations,
  loadLocalMigrations,
  readMigrationStatus,
} from '@shivala/db';
import { afterEach, describe, expect, it } from 'vitest';

import { createTestDatabase, requireAdminDatabaseUrl, withPostgres } from './infrastructure.js';
import type { TestDatabase } from './infrastructure.js';

/**
 * The criterion of J1-M2 that had never run against a real database (PLAN, J2-A1, "Ajout
 * J1-A2"): `applyMigrations` twice in a row, two simultaneous runs, and an applied file that
 * was modified. Each test works on an empty database of its own, not on the migrated one the
 * per-file setup provides.
 */

const databases: TestDatabase[] = [];
const directories: string[] = [];

async function emptyDatabase(): Promise<TestDatabase> {
  const database = await createTestDatabase(requireAdminDatabaseUrl(), 'migrations_case');
  databases.push(database);
  return database;
}

async function ledgerNames(connectionString: string): Promise<string[]> {
  return withPostgres(connectionString, async (client) => {
    const result = await client.query<{ name: string }>(`SELECT name FROM ${LEDGER_TABLE} ORDER BY id`);
    return result.rows.map((row) => row.name);
  });
}

afterEach(async () => {
  for (const database of databases.splice(0)) {
    await database.drop();
  }
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

describe('applyMigrations against a real PostgreSQL (J1-M2)', () => {
  it('applies every migration on an empty database, and nothing the second time', async () => {
    const { connectionString } = await emptyDatabase();
    const local = await loadLocalMigrations();

    const first = await applyMigrations({ connectionString });
    expect(first.map((migration) => migration.name)).toEqual(local.map((migration) => migration.name));

    const second = await applyMigrations({ connectionString });
    expect(second).toEqual([]);

    expect(await ledgerNames(connectionString)).toEqual(local.map((migration) => migration.name));
    const status = await readMigrationStatus({ connectionString });
    expect(status.map((entry) => entry.state)).toEqual(local.map(() => 'applied'));
  });

  it('two simultaneous runs: each migration is applied by exactly one of them', async () => {
    const { connectionString } = await emptyDatabase();
    const local = await loadLocalMigrations();

    const runs = await Promise.all([applyMigrations({ connectionString }), applyMigrations({ connectionString })]);
    const appliedBy = runs.map((run) => run.map((migration) => migration.name));

    expect([...appliedBy.flat()].sort()).toEqual(local.map((migration) => migration.name).sort());
    // One run applied everything, the other found the database up to date.
    expect(appliedBy.map((names) => names.length).sort((a, b) => a - b)).toEqual([0, local.length]);
    expect(await ledgerNames(connectionString)).toEqual(local.map((migration) => migration.name));
  });

  it('refuses to run when an applied migration file was modified, and changes nothing', async () => {
    const { connectionString } = await emptyDatabase();
    const directory = await mkdtemp(path.join(os.tmpdir(), 'shivala-migrations-'));
    directories.push(directory);
    await cp(MIGRATIONS_DIRECTORY, directory, { recursive: true });

    await applyMigrations({ connectionString, directory });
    const before = await ledgerNames(connectionString);

    const [firstFile] = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort();
    if (firstFile === undefined) {
      throw new Error('db/migrations holds no migration file');
    }
    await appendFile(path.join(directory, firstFile), '\n-- modified after it was applied\n');

    await expect(applyMigrations({ connectionString, directory })).rejects.toBeInstanceOf(MigrationConflictError);
    expect(await ledgerNames(connectionString)).toEqual(before);
    const status = await readMigrationStatus({ connectionString, directory });
    expect(status.find((entry) => entry.fileName === firstFile)?.state).toBe('modified');
  });
});
