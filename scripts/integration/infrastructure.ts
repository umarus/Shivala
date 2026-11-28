import { randomBytes } from 'node:crypto';

import { Redis } from 'ioredis';
import pg from 'pg';

/**
 * Shared helpers of the integration test command (J2-A1). Nothing here is used by a service.
 *
 * The infrastructure is found through two environment variables, the same ones the services
 * read: DATABASE_URL (PostgreSQL) and REDIS_URL (Redis).
 */

export const DATABASE_URL_VARIABLE = 'DATABASE_URL';
export const REDIS_URL_VARIABLE = 'REDIS_URL';

/** Set by the per-file setup: the connection string the command was started with. */
export const ADMIN_DATABASE_URL_VARIABLE = 'INTEGRATION_ADMIN_DATABASE_URL';

/** Every database created by the integration tests starts with this prefix, and only they do. */
export const TEST_DATABASE_PREFIX = 'shivala_it_';

/** Logical databases of a default Redis: 0 is left to development, 1 to 15 go to the workers. */
export const REDIS_TEST_DATABASE_COUNT = 15;

/** Table and key that the two control files both create: they collide if isolation fails. */
export const ISOLATION_PROBE_TABLE = 'integration_isolation_probe';
export const ISOLATION_PROBE_KEY = 'integration:isolation:probe';

const CONNECT_TIMEOUT_MS = 3_000;

const HOW_TO_START =
  'Start PostgreSQL and Redis with `npm run dev:infra` (Docker), or with `npm run dev:infra:local` ' +
  'when Docker is not available, and make sure DATABASE_URL and REDIS_URL point to them ' +
  '(copy .env.example to .env, or export the two variables). See docs/CONVENTIONS.md §8.';

export class IntegrationInfrastructureError extends Error {
  override readonly name = 'IntegrationInfrastructureError';
}

function fail(problem: string): never {
  throw new IntegrationInfrastructureError(`Integration tests cannot run: ${problem}\n${HOW_TO_START}`);
}

/** Host and port of a connection string, for messages. Never the user nor the password. */
export function describeTarget(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    return `${url.hostname}:${url.port === '' ? '(default port)' : url.port}`;
  } catch {
    return '(unreadable URL)';
  }
}

function reasonOf(error: unknown): string {
  if (error instanceof AggregateError && error.errors.length > 0) {
    return reasonOf(error.errors[0]);
  }
  if (error instanceof Error) {
    const code = 'code' in error && typeof error.code === 'string' ? error.code : null;
    return code ?? error.message;
  }
  return 'unknown error';
}

export function requireUrl(variable: string, protocols: readonly string[]): string {
  const value = process.env[variable];
  if (value === undefined || value.trim() === '') {
    fail(`${variable} is not set.`);
  }
  let protocol: string;
  try {
    protocol = new URL(value).protocol;
  } catch {
    fail(`${variable} is not a valid URL.`);
  }
  if (!protocols.includes(protocol)) {
    fail(`${variable} must start with ${protocols.map((entry) => `${entry}//`).join(' or ')}.`);
  }
  return value;
}

export const requireDatabaseUrl = (): string => requireUrl(DATABASE_URL_VARIABLE, ['postgres:', 'postgresql:']);
export const requireRedisUrl = (): string => requireUrl(REDIS_URL_VARIABLE, ['redis:', 'rediss:']);

export async function withPostgres<T>(connectionString: string, use: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: CONNECT_TIMEOUT_MS });
  // Without a listener, a connection lost while idle would crash the process.
  client.on('error', () => undefined);
  await client.connect();
  try {
    return await use(client);
  } finally {
    await client.end();
  }
}

export function connectRedis(url: string): Redis {
  const redis = new Redis(url, {
    lazyConnect: true,
    connectTimeout: CONNECT_TIMEOUT_MS,
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    retryStrategy: () => null,
  });
  redis.on('error', () => undefined);
  return redis;
}

export async function withRedis<T>(url: string, use: (redis: Redis) => Promise<T>): Promise<T> {
  const redis = connectRedis(url);
  await redis.connect();
  try {
    return await use(redis);
  } finally {
    redis.disconnect();
  }
}

/** Checks that PostgreSQL answers and that the role may create databases. */
export async function checkPostgres(connectionString: string): Promise<{ serverVersion: string }> {
  try {
    return await withPostgres(connectionString, async (client) => {
      const result = await client.query<{ version: string; may_create: boolean }>(
        `SELECT current_setting('server_version') AS version,
                (SELECT rolcreatedb OR rolsuper FROM pg_roles WHERE rolname = current_user) AS may_create`,
      );
      const row = result.rows[0];
      if (row === undefined) {
        fail('PostgreSQL returned no row to the control query.');
      }
      if (!row.may_create) {
        fail('the PostgreSQL role of DATABASE_URL may not create databases (CREATEDB), which the isolation between test files needs.');
      }
      return { serverVersion: row.version };
    });
  } catch (error) {
    if (error instanceof IntegrationInfrastructureError) {
      throw error;
    }
    fail(`PostgreSQL does not answer at ${describeTarget(connectionString)} (${reasonOf(error)}).`);
  }
}

/** Checks that Redis answers and offers enough logical databases for the workers. */
export async function checkRedis(url: string): Promise<{ serverVersion: string }> {
  try {
    return await withRedis(url, async (redis) => {
      const pong = await redis.ping();
      if (pong !== 'PONG') {
        fail(`Redis at ${describeTarget(url)} did not answer PONG.`);
      }
      const info = await redis.info('server');
      const serverVersion = /^redis_version:(.+)$/m.exec(info)?.[1]?.trim() ?? 'unknown';
      try {
        await redis.select(REDIS_TEST_DATABASE_COUNT);
      } catch {
        fail(`Redis at ${describeTarget(url)} has fewer than ${String(REDIS_TEST_DATABASE_COUNT + 1)} logical databases.`);
      }
      return { serverVersion };
    });
  } catch (error) {
    if (error instanceof IntegrationInfrastructureError) {
      throw error;
    }
    fail(`Redis does not answer at ${describeTarget(url)} (${reasonOf(error)}).`);
  }
}

/** The same server, another database. */
export function withDatabaseName(connectionString: string, database: string): string {
  const url = new URL(connectionString);
  url.pathname = `/${database}`;
  return url.toString();
}

/** The same server, another logical database. */
export function withRedisDatabase(redisUrl: string, index: number): string {
  const url = new URL(redisUrl);
  url.pathname = `/${String(index)}`;
  return url.toString();
}

export interface TestDatabase {
  readonly name: string;
  readonly connectionString: string;
  /** Drops the database. Safe to call twice. */
  drop(): Promise<void>;
}

/**
 * Creates an empty database with a unique name on the server of `adminConnectionString`.
 * The name is built here from a fixed prefix and random hexadecimal digits: nothing from
 * outside reaches the SQL text.
 */
export async function createTestDatabase(adminConnectionString: string, label = 'db'): Promise<TestDatabase> {
  const safeLabel = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
  const name = `${TEST_DATABASE_PREFIX}${safeLabel === '' ? 'db' : safeLabel}_${randomBytes(6).toString('hex')}`;
  await withPostgres(adminConnectionString, async (client) => {
    await client.query(`CREATE DATABASE "${name}" ENCODING 'UTF8' TEMPLATE template0`);
  });
  let dropped = false;
  return {
    name,
    connectionString: withDatabaseName(adminConnectionString, name),
    async drop() {
      if (dropped) {
        return;
      }
      dropped = true;
      await withPostgres(adminConnectionString, async (client) => {
        await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      });
    },
  };
}

/** Drops the test databases an interrupted run left behind. */
export async function dropLeftoverTestDatabases(adminConnectionString: string): Promise<string[]> {
  return withPostgres(adminConnectionString, async (client) => {
    const result = await client.query<{ datname: string }>(
      `SELECT datname FROM pg_database WHERE datname ~ $1 ORDER BY datname`,
      [`^${TEST_DATABASE_PREFIX}[a-z0-9_]+$`],
    );
    const names = result.rows.map((row) => row.datname);
    for (const name of names) {
      await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    }
    return names;
  });
}

/** The admin connection string kept by the per-file setup, for a test that needs its own databases. */
export function requireAdminDatabaseUrl(): string {
  return requireUrl(ADMIN_DATABASE_URL_VARIABLE, ['postgres:', 'postgresql:']);
}
