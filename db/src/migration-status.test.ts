import { describe, expect, it } from 'vitest';

import type { AppliedMigration, LocalMigration } from './migration-status.js';
import { checkMigrationFileNames, compareWithLedger, findDrift, formatStatus } from './migration-status.js';

describe('checkMigrationFileNames', () => {
  it('orders the files by number, whatever the order of the directory listing', () => {
    const result = checkMigrationFileNames(['0003_add-wallet-tx.sql', '0001_migration-control.sql', '0002_create-rounds.sql']);
    expect(result).toEqual({
      ok: true,
      orderedFileNames: ['0001_migration-control.sql', '0002_create-rounds.sql', '0003_add-wallet-tx.sql'],
    });
  });

  it('accepts an empty directory', () => {
    expect(checkMigrationFileNames([])).toEqual({ ok: true, orderedFileNames: [] });
  });

  it('refuses a gap in the numbering', () => {
    const result = checkMigrationFileNames(['0001_a.sql', '0003_c.sql']);
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ problems: [expect.stringContaining("'0003_c.sql': expected number 0002")] });
  });

  it('refuses a numbering that does not start at 0001', () => {
    expect(checkMigrationFileNames(['0000_a.sql']).ok).toBe(false);
    expect(checkMigrationFileNames(['0002_a.sql']).ok).toBe(false);
  });

  it('refuses two files with the same number', () => {
    const result = checkMigrationFileNames(['0001_a.sql', '0001_b.sql']);
    expect(result).toMatchObject({ ok: false, problems: [expect.stringContaining('number already used')] });
  });

  it.each(['1_short-number.sql', '0001-dash.sql', '0001_Upper.sql', '0001_snake_case.sql', '0001_script.js', 'notes.txt', '0001_.sql'])(
    'refuses the badly named file %s',
    (fileName) => {
      expect(checkMigrationFileNames([fileName]).ok).toBe(false);
    },
  );
});

const EXECUTED_AT = new Date('2026-01-01T00:00:00.000Z');

function local(id: number, hash: string): LocalMigration {
  return { id, name: `m${id}`, fileName: `000${id}_m${id}.sql`, hash };
}

function applied(id: number, hash: string): AppliedMigration {
  return { id, name: `m${id}`, hash, executedAt: EXECUTED_AT };
}

describe('compareWithLedger', () => {
  it('marks every file as pending on an empty database', () => {
    const entries = compareWithLedger([local(1, 'h1'), local(2, 'h2')], []);
    expect(entries.map((entry) => [entry.id, entry.state])).toEqual([
      [1, 'pending'],
      [2, 'pending'],
    ]);
    expect(findDrift(entries)).toEqual([]);
  });

  it('marks unchanged applied files as applied and newer files as pending', () => {
    const entries = compareWithLedger([local(1, 'h1'), local(2, 'h2')], [applied(1, 'h1')]);
    expect(entries).toEqual([
      { id: 1, name: 'm1', fileName: '0001_m1.sql', state: 'applied', executedAt: EXECUTED_AT },
      { id: 2, name: 'm2', fileName: '0002_m2.sql', state: 'pending', executedAt: null },
    ]);
    expect(findDrift(entries)).toEqual([]);
  });

  it('detects an applied migration whose file was modified', () => {
    const entries = compareWithLedger([local(1, 'edited')], [applied(1, 'h1')]);
    expect(entries.map((entry) => entry.state)).toEqual(['modified']);
    expect(findDrift(entries)).toHaveLength(1);
  });

  it('detects an applied migration whose file was deleted', () => {
    const entries = compareWithLedger([local(1, 'h1')], [applied(1, 'h1'), applied(2, 'h2')]);
    expect(entries.map((entry) => [entry.id, entry.state, entry.fileName])).toEqual([
      [1, 'applied', '0001_m1.sql'],
      [2, 'missing-file', null],
    ]);
    expect(findDrift(entries).map((entry) => entry.id)).toEqual([2]);
  });

  it('returns the entries ordered by number', () => {
    const entries = compareWithLedger([local(3, 'h3'), local(1, 'h1'), local(2, 'h2')], [applied(2, 'h2'), applied(1, 'h1')]);
    expect(entries.map((entry) => entry.id)).toEqual([1, 2, 3]);
  });
});

describe('formatStatus', () => {
  it('lists each migration with its state and a summary line', () => {
    const text = formatStatus(compareWithLedger([local(1, 'h1'), local(2, 'x')], [applied(1, 'h1'), applied(2, 'h2'), applied(3, 'h3')]));
    const lines = text.split('\n');
    expect(lines[1]).toMatch(/^0001 {2}applied +2026-01-01T00:00:00\.000Z +0001_m1\.sql$/);
    expect(lines[2]).toMatch(/^0002 {2}MODIFIED +/);
    expect(lines[3]).toMatch(/^0003 {2}MISSING FILE +.*\(no file\) m3$/);
    expect(lines[4]).toBe('1 applied, 0 pending, 2 in conflict');
  });
});
