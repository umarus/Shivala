import path from 'node:path';

import { applyMigrations } from '@shivala/db';
import { afterAll, beforeAll, expect } from 'vitest';

import {
  ADMIN_DATABASE_URL_VARIABLE,
  DATABASE_URL_VARIABLE,
  REDIS_TEST_DATABASE_COUNT,
  REDIS_URL_VARIABLE,
  createTestDatabase,
  requireDatabaseUrl,
  requireRedisUrl,
  withRedis,
  withRedisDatabase,
} from './infrastructure.js';
import type { TestDatabase } from './infrastructure.js';

/**
 * Runs in every integration test file, before its tests (vitest `setupFiles`).
 *
 * Isolation between files, with nothing to import in the test:
 * - PostgreSQL: a database of its own, created empty, on which every migration of
 *   `db/migrations/` is applied. DATABASE_URL points to it for the duration of the file; the
 *   database is dropped afterwards.
 * - Redis: the logical database of the worker (1 to 15), emptied before the file. REDIS_URL
 *   points to it. Database 0 is never touched.
 *
 * A test therefore reads DATABASE_URL and REDIS_URL exactly like a service does.
 */

// A worker runs its files one after the other: keep what the command was started with.
const adminDatabaseUrl = process.env[ADMIN_DATABASE_URL_VARIABLE] ?? requireDatabaseUrl();
process.env[ADMIN_DATABASE_URL_VARIABLE] = adminDatabaseUrl;

const BASE_REDIS_URL_VARIABLE = 'INTEGRATION_BASE_REDIS_URL';
const baseRedisUrl = process.env[BASE_REDIS_URL_VARIABLE] ?? requireRedisUrl();
process.env[BASE_REDIS_URL_VARIABLE] = baseRedisUrl;

function workerRedisDatabase(): number {
  const poolId = Number(process.env['VITEST_POOL_ID'] ?? '1');
  const index = Number.isSafeInteger(poolId) && poolId >= 1 ? poolId : 1;
  return ((index - 1) % REDIS_TEST_DATABASE_COUNT) + 1;
}

let database: TestDatabase | undefined;

beforeAll(async () => {
  const fileName = path.basename(expect.getState().testPath ?? 'file').replace(/\.integration\.test\.ts$/, '');
  database = await createTestDatabase(adminDatabaseUrl, fileName);
  await applyMigrations({ connectionString: database.connectionString });
  process.env[DATABASE_URL_VARIABLE] = database.connectionString;

  const redisUrl = withRedisDatabase(baseRedisUrl, workerRedisDatabase());
  await withRedis(redisUrl, async (redis) => {
    await redis.flushdb();
  });
  process.env[REDIS_URL_VARIABLE] = redisUrl;
});

afterAll(async () => {
  const redisUrl = process.env[REDIS_URL_VARIABLE];
  process.env[DATABASE_URL_VARIABLE] = adminDatabaseUrl;
  process.env[REDIS_URL_VARIABLE] = baseRedisUrl;
  if (redisUrl !== undefined && redisUrl !== baseRedisUrl) {
    await withRedis(redisUrl, async (redis) => {
      await redis.flushdb();
    });
  }
  await database?.drop();
  database = undefined;
});
