import { LEDGER_TABLE, loadLocalMigrations } from '@shivala/db';
import { describe, expect, it } from 'vitest';

import {
  ADMIN_DATABASE_URL_VARIABLE,
  ISOLATION_PROBE_KEY as SHARED_KEY,
  ISOLATION_PROBE_TABLE as SHARED_TABLE,
  TEST_DATABASE_PREFIX,
  requireDatabaseUrl,
  requireRedisUrl,
  withPostgres,
  withRedis,
} from './infrastructure.js';

/**
 * Control test of the integration command (J2-A1): PostgreSQL and Redis answer, and this file
 * works on a database and a Redis logical database of its own. Its twin,
 * `isolation.integration.test.ts`, creates the same table and writes the same key: the two
 * files only pass together if they do not share anything.
 */

describe('integration infrastructure: PostgreSQL', () => {
  it('answers on DATABASE_URL, in a database created for this file', async () => {
    const row = await withPostgres(requireDatabaseUrl(), async (client) => {
      const result = await client.query<{ one: number; name: string; version: number; encoding: string }>(
        `SELECT 1 AS one, current_database() AS name,
                current_setting('server_version_num')::int AS version,
                pg_encoding_to_char(encoding) AS encoding
           FROM pg_database WHERE datname = current_database()`,
      );
      return result.rows[0];
    });
    expect(row?.one).toBe(1);
    expect(row?.name.startsWith(`${TEST_DATABASE_PREFIX}infrastructure_`)).toBe(true);
    expect(row?.encoding).toBe('UTF8');
    // Development image: PostgreSQL 17 (docker-compose.yml). 16 is accepted for local runs.
    expect(row?.version).toBeGreaterThanOrEqual(160_000);
    expect(requireDatabaseUrl()).not.toBe(process.env[ADMIN_DATABASE_URL_VARIABLE]);
  });

  it('has every migration of db/migrations applied, once', async () => {
    const local = await loadLocalMigrations();
    const applied = await withPostgres(requireDatabaseUrl(), async (client) => {
      const result = await client.query<{ name: string }>(`SELECT name FROM ${LEDGER_TABLE} ORDER BY id`);
      return result.rows.map((row) => row.name);
    });
    expect(local.length).toBeGreaterThan(0);
    expect(applied).toEqual(local.map((migration) => migration.name));
  });

  it('is not shared with another test file', async () => {
    await withPostgres(requireDatabaseUrl(), async (client) => {
      // Fails with "relation already exists" if the twin file works on the same database.
      await client.query(`CREATE TABLE ${SHARED_TABLE} (owner text PRIMARY KEY)`);
      await client.query(`INSERT INTO ${SHARED_TABLE} (owner) VALUES ($1)`, ['infrastructure']);
      const result = await client.query<{ owner: string }>(`SELECT owner FROM ${SHARED_TABLE}`);
      expect(result.rows).toEqual([{ owner: 'infrastructure' }]);
    });
  });
});

describe('integration infrastructure: Redis', () => {
  it('answers on REDIS_URL, in a logical database other than 0, empty when the file starts', async () => {
    const url = new URL(requireRedisUrl());
    const index = Number(url.pathname.slice(1));
    expect(index).toBeGreaterThanOrEqual(1);
    expect(index).toBeLessThanOrEqual(15);
    await withRedis(requireRedisUrl(), async (redis) => {
      expect(await redis.ping()).toBe('PONG');
      expect(await redis.exists(SHARED_KEY)).toBe(0);
    });
  });

  it('keeps what this file writes, streams included, and nothing of another file', async () => {
    await withRedis(requireRedisUrl(), async (redis) => {
      // NX: fails if the twin file already wrote the key in the same logical database.
      expect(await redis.set(SHARED_KEY, 'infrastructure', 'NX')).toBe('OK');
      expect(await redis.get(SHARED_KEY)).toBe('infrastructure');
      const id = await redis.xadd('integration:probe:stream', '*', 'k', 'v');
      expect(id).toMatch(/^\d+-\d+$/);
      expect(await redis.xlen('integration:probe:stream')).toBe(1);
    });
  });
});
