import {
  checkPostgres,
  checkRedis,
  describeTarget,
  dropLeftoverTestDatabases,
  requireDatabaseUrl,
  requireRedisUrl,
} from './infrastructure.js';

/**
 * Runs once before the integration tests: PostgreSQL and Redis must answer. When they do not,
 * the command stops here with a message that says which one, where, and how to start it.
 */
export default async function setup(): Promise<() => Promise<void>> {
  const databaseUrl = requireDatabaseUrl();
  const redisUrl = requireRedisUrl();
  const postgres = await checkPostgres(databaseUrl);
  const redis = await checkRedis(redisUrl);
  const leftovers = await dropLeftoverTestDatabases(databaseUrl);

  process.stdout.write(
    `[integration] PostgreSQL ${postgres.serverVersion} at ${describeTarget(databaseUrl)}, ` +
      `Redis ${redis.serverVersion} at ${describeTarget(redisUrl)}` +
      (leftovers.length > 0 ? `; dropped ${String(leftovers.length)} leftover test database(s)` : '') +
      '\n',
  );

  return async () => {
    await dropLeftoverTestDatabases(databaseUrl);
  };
}
