import { describe, expect, it } from 'vitest';

import { readDatabaseUrl } from './database-url.js';

// Fictitious value built in the test: no real credential (SPEC §1).
const FAKE_PASSWORD = 'fake-password-for-tests';
const VALID_URL = `postgres://someone:${FAKE_PASSWORD}@localhost:5432/some_db`;

describe('readDatabaseUrl', () => {
  it('accepts a postgres:// connection string from the environment', () => {
    expect(readDatabaseUrl({ DATABASE_URL: VALID_URL })).toEqual({ ok: true, connectionString: VALID_URL });
  });

  it('accepts the postgresql:// protocol', () => {
    const url = VALID_URL.replace('postgres://', 'postgresql://');
    expect(readDatabaseUrl({ DATABASE_URL: url })).toEqual({ ok: true, connectionString: url });
  });

  it('reports a missing or blank variable', () => {
    expect(readDatabaseUrl({})).toMatchObject({ ok: false, code: 'DATABASE_URL_MISSING' });
    expect(readDatabaseUrl({ DATABASE_URL: '  ' })).toMatchObject({ ok: false, code: 'DATABASE_URL_MISSING' });
  });

  it('rejects a value that is not a URL, another protocol, or a URL without database name', () => {
    expect(readDatabaseUrl({ DATABASE_URL: 'not a url' })).toMatchObject({ ok: false, code: 'DATABASE_URL_INVALID' });
    expect(readDatabaseUrl({ DATABASE_URL: 'mysql://a:b@localhost/db' })).toMatchObject({
      ok: false,
      code: 'DATABASE_URL_INVALID',
    });
    expect(readDatabaseUrl({ DATABASE_URL: 'postgres://a:b@localhost:5432' })).toMatchObject({
      ok: false,
      code: 'DATABASE_URL_INVALID',
    });
  });

  it('never echoes the connection string or its password in an error message (SPEC §1)', () => {
    const result = readDatabaseUrl({ DATABASE_URL: `mysql://someone:${FAKE_PASSWORD}@localhost/some_db` });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(FAKE_PASSWORD);
  });
});
