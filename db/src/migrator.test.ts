import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { AppliedMigration } from './migration-status.js';
import { compareWithLedger, findDrift } from './migration-status.js';
import { loadLocalMigrations, MigrationConflictError, MIGRATIONS_DIRECTORY } from './migrator.js';

// File-system only: no database, no network. Runs against PostgreSQL are integration tests (J2-A1).

describe('repository migrations (db/migrations)', () => {
  it('are well named and consecutively numbered', async () => {
    const migrations = await loadLocalMigrations();
    // Number 0 is the ledger table shipped with the tool; our files start at 1.
    expect(migrations.map((migration) => migration.id)).toEqual(migrations.map((_, index) => index));
    expect(migrations[1]?.fileName).toBe('0001_migration-control.sql');
  });

  it('contain SQL files only', async () => {
    const fileNames = await readdir(MIGRATIONS_DIRECTORY);
    expect(fileNames.filter((fileName) => !fileName.endsWith('.sql'))).toEqual([]);
  });
});

describe('loadLocalMigrations', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'shivala-migrations-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('loads the files in numeric order', async () => {
    await writeFile(join(directory, '0002_second.sql'), 'SELECT 2;\n');
    await writeFile(join(directory, '0001_first.sql'), 'SELECT 1;\n');
    const migrations = await loadLocalMigrations(directory);
    expect(migrations.map((migration) => migration.fileName)).toEqual([
      '0_create-migrations-table.sql',
      '0001_first.sql',
      '0002_second.sql',
    ]);
  });

  it('refuses a directory with a gap in the numbering', async () => {
    await writeFile(join(directory, '0001_first.sql'), 'SELECT 1;\n');
    await writeFile(join(directory, '0003_third.sql'), 'SELECT 3;\n');
    await expect(loadLocalMigrations(directory)).rejects.toBeInstanceOf(MigrationConflictError);
  });

  it('refuses a JavaScript migration', async () => {
    await writeFile(join(directory, '0001_first.js'), 'module.exports.generateSql = () => "SELECT 1";\n');
    await expect(loadLocalMigrations(directory)).rejects.toBeInstanceOf(MigrationConflictError);
  });

  it('detects that an applied migration file was modified, even by one character', async () => {
    const file = join(directory, '0001_first.sql');
    await writeFile(file, 'SELECT 1;\n');
    const ledger: AppliedMigration[] = (await loadLocalMigrations(directory)).map(({ id, name, hash }) => ({
      id,
      name,
      hash,
      executedAt: null,
    }));
    expect(findDrift(compareWithLedger(await loadLocalMigrations(directory), ledger))).toEqual([]);

    await writeFile(file, 'SELECT 2;\n');
    const drift = findDrift(compareWithLedger(await loadLocalMigrations(directory), ledger));
    expect(drift.map((entry) => [entry.fileName, entry.state])).toEqual([['0001_first.sql', 'modified']]);
  });

  it('detects that an applied migration file was renamed', async () => {
    await writeFile(join(directory, '0001_first.sql'), 'SELECT 1;\n');
    const ledger: AppliedMigration[] = (await loadLocalMigrations(directory)).map(({ id, name, hash }) => ({
      id,
      name,
      hash,
      executedAt: null,
    }));
    await rm(join(directory, '0001_first.sql'));
    await writeFile(join(directory, '0001_renamed.sql'), 'SELECT 1;\n');
    const drift = findDrift(compareWithLedger(await loadLocalMigrations(directory), ledger));
    expect(drift.map((entry) => entry.state)).toEqual(['modified']);
  });
});
