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
