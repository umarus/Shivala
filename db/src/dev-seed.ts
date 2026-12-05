import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import pg from 'pg';

/** `db/seeds/dev-game-config.sql`, resolved from `db/src/` as well as from `db/dist/`. */
export const DEV_GAME_CONFIG_SEED_FILE = fileURLToPath(new URL('../seeds/dev-game-config.sql', import.meta.url));

const CONNECTION_TIMEOUT_MS = 10_000;

/** The development data set holds fictitious limits (D-038): it must never reach production. */
export class DevSeedRefusedError extends Error {
  override readonly name = 'DevSeedRefusedError';
}

export interface DevSeedOptions {
  /** PostgreSQL connection string. Comes from the environment, never from the repository. */
  readonly connectionString: string;
  /** Environment of the process: the seed refuses to run when `NODE_ENV` is `production`. */
  readonly env: Readonly<Record<string, string | undefined>>;
}

/**
 * Inserts the development data set of `game_config`: the TEST VALUES of GAME-RULES §5.2,
 * labelled as such in `changed_by`. Idempotent: a key that already has a row is left alone.
 * Returns the number of rows inserted by this call.
 */
export async function seedDevelopmentGameConfig(options: DevSeedOptions): Promise<number> {
  if (options.env['NODE_ENV'] === 'production') {
    throw new DevSeedRefusedError(
      'The development game configuration holds fictitious test values and is never applied when NODE_ENV=production.',
    );
  }
  const sql = await readFile(DEV_GAME_CONFIG_SEED_FILE, 'utf8');
  const client = new pg.Client({ connectionString: options.connectionString, connectionTimeoutMillis: CONNECTION_TIMEOUT_MS });
  await client.connect();
  try {
    const result = await client.query(sql);
    return result.rowCount ?? 0;
  } finally {
    await client.end();
  }
}

// ---------------------------------------------------------------------------
// Demonstration configuration (J3-M1): the values Jon Do plays with
// ---------------------------------------------------------------------------

/** `db/seeds/demo-game-config.sql`, resolved from `db/src/` as well as from `db/dist/`. */
export const DEMO_GAME_CONFIG_SEED_FILE = fileURLToPath(new URL('../seeds/demo-game-config.sql', import.meta.url));

/** `db/seeds/demo-operators.sql`: the second demonstration operator, `demo-eur` (J6-M1). */
export const DEMO_OPERATORS_SEED_FILE = fileURLToPath(new URL('../seeds/demo-operators.sql', import.meta.url));

/** Why the demonstration configuration is not installed: `null` when it may be. The two keys of D-097. */
export function demoSeedRefusal(env: Readonly<Record<string, string | undefined>>): string | null {
  const nodeEnv = env['NODE_ENV'];
  if (nodeEnv !== 'development' && nodeEnv !== 'test') return 'NODE_ENV must be "development" or "test"';
  if (env['BET360_INTEGRATION_MODE'] !== 'simulated') return 'BET360_INTEGRATION_MODE must be "simulated"';
  return null;
}

/**
 * Installs the DEMONSTRATION configuration of `game_config` (`seeds/demo-game-config.sql`):
 * values chosen by the team for the demonstration player, NOT product decisions (D-038),
 * labelled as such in `changed_by`. Refuses to run outside development with the simulated
 * Bet360, before any connection. An ordinary insertion: no trigger, role or notice is
 * bypassed. Idempotent: a key that already has a row is left alone. Returns the rows inserted.
 */
export async function seedDemonstrationGameConfig(options: DevSeedOptions): Promise<number> {
  const refusal = demoSeedRefusal(options.env);
  if (refusal !== null) {
    throw new DevSeedRefusedError(`The demonstration game configuration is for development with the simulated Bet360 only: ${refusal}.`);
  }
  const sql = await readFile(DEMO_GAME_CONFIG_SEED_FILE, 'utf8');
  const client = new pg.Client({ connectionString: options.connectionString, connectionTimeoutMillis: CONNECTION_TIMEOUT_MS });
  await client.connect();
  try {
    const result = await client.query(sql);
    return result.rowCount ?? 0;
  } finally {
    await client.end();
  }
}

/**
 * Installs the second DEMONSTRATION operator, `demo-eur`, and its limits in euro cents
 * (`seeds/demo-operators.sql`, J6-M1): the platform of development plays two operators
 * (BACKOFFICE.md §8.3). Same refusal as `seedDemonstrationGameConfig`, before any connection.
 * Kept apart from it on purpose: the configuration of the code written for one operator stays
 * the sixteen keys of `demo-xof`. Idempotent. Returns the rows inserted (operator and keys).
 */
export async function seedDemonstrationOperators(options: DevSeedOptions): Promise<number> {
  const refusal = demoSeedRefusal(options.env);
  if (refusal !== null) {
    throw new DevSeedRefusedError(`The demonstration operators are for development with the simulated platform only: ${refusal}.`);
  }
  const sql = await readFile(DEMO_OPERATORS_SEED_FILE, 'utf8');
  const client = new pg.Client({ connectionString: options.connectionString, connectionTimeoutMillis: CONNECTION_TIMEOUT_MS });
  await client.connect();
  try {
    const results = (await client.query(sql)) as unknown as readonly pg.QueryResult[];
    return results.reduce((sum, part) => sum + (part.rowCount ?? 0), 0);
  } finally {
    await client.end();
  }
}
