import { describe, expect, it } from 'vitest';

import {
  ISOLATION_PROBE_KEY as SHARED_KEY,
  ISOLATION_PROBE_TABLE as SHARED_TABLE,
  requireDatabaseUrl,
  requireRedisUrl,
  withPostgres,
  withRedis,
} from './infrastructure.js';

/**
 * Twin of `infrastructure.integration.test.ts` (J2-A1): same table, same Redis key. Both
 * files pass only if each one has its own database and its own Redis logical database,
 * whether vitest runs them at the same time or one after the other in the same worker.
 */
describe('integration infrastructure: isolation between test files', () => {
  it('creates in PostgreSQL the table the other file creates too', async () => {
    await withPostgres(requireDatabaseUrl(), async (client) => {
      await client.query(`CREATE TABLE ${SHARED_TABLE} (owner text PRIMARY KEY)`);
      await client.query(`INSERT INTO ${SHARED_TABLE} (owner) VALUES ($1)`, ['isolation']);
      const result = await client.query<{ owner: string }>(`SELECT owner FROM ${SHARED_TABLE}`);
      expect(result.rows).toEqual([{ owner: 'isolation' }]);
    });
  });

  it('writes in Redis the key the other file writes too, and finds the database empty first', async () => {
    await withRedis(requireRedisUrl(), async (redis) => {
      expect(await redis.dbsize()).toBe(0);
      expect(await redis.set(SHARED_KEY, 'isolation', 'NX')).toBe('OK');
      expect(await redis.get(SHARED_KEY)).toBe('isolation');
    });
  });
});
