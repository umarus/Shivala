import { createHash, randomBytes } from 'node:crypto';

import pg from 'pg';

import { DATABASE_URL_VARIABLE, readDatabaseUrl } from './database-url.js';
import { applyMigrations } from './migrator.js';

/**
 * Support of the integration tests (`*.integration.test.ts`): a throw-away database per test
 * file, created on the server named by `DATABASE_URL`, migrated, then dropped. Never used by
 * a service. The role of `DATABASE_URL` must be allowed to create databases.
 */

/** Connection string of the integration server, or `undefined`: the tests are then skipped. */
export function readIntegrationDatabaseUrl(env: Readonly<Record<string, string | undefined>> = process.env): string | undefined {
  const config = readDatabaseUrl(env);
  if (config.ok) {
    return config.connectionString;
  }
  if (config.code === 'DATABASE_URL_INVALID') {
    throw new Error(`${DATABASE_URL_VARIABLE} is set but invalid: integration tests cannot run (value not shown).`);
  }
  return undefined;
}

export interface TestDatabase {
  readonly connectionString: string;
  readonly pool: pg.Pool;
  /** Closes the pool and drops the database. */
  drop(): Promise<void>;
}

const withAdmin = async (adminUrl: string, statement: string): Promise<void> => {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(statement);
  } finally {
    await admin.end();
  }
};

/** Creates an empty database with a random name. `migrate: false` leaves it without any table. */
export async function createTestDatabase(adminUrl: string, options: { readonly migrate?: boolean } = {}): Promise<TestDatabase> {
  // The name is ours (hex only): safe to splice into the statement, which takes no parameter.
  const name = `shivala_it_${randomBytes(8).toString('hex')}`;
  await withAdmin(adminUrl, `CREATE DATABASE ${name} ENCODING 'UTF8' TEMPLATE template0`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const connectionString = url.toString();
  if (options.migrate !== false) {
    await applyMigrations({ connectionString });
  }
  const pool = new pg.Pool({ connectionString, max: 8 });
  // An idle client that loses its connection must not crash the test process.
  pool.on('error', () => undefined);
  return {
    connectionString,
    pool,
    drop: async () => {
      await pool.end();
      await withAdmin(adminUrl, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}

export interface TestLogin {
  readonly name: string;
  readonly connectionString: string;
  readonly pool: pg.Pool;
  /** Closes the pool and drops the login. */
  drop(): Promise<void>;
}

/**
 * Creates a login that is a member of ONE group role of D-075 and of nothing else, the way a
 * deployment does, and opens a pool with it on `database`. Random name and password, made for
 * the test and dropped with it: nothing here is a secret.
 */
export async function createTestLogin(adminUrl: string, database: Pick<TestDatabase, 'connectionString'>, groupRole: string): Promise<TestLogin> {
  if (!/^[a-z_]{1,63}$/.test(groupRole)) throw new Error('unexpected group role name');
  const name = `shivala_it_login_${randomBytes(8).toString('hex')}`;
  const password = randomBytes(16).toString('hex');
  await withAdmin(adminUrl, `CREATE ROLE ${name} LOGIN PASSWORD '${password}' IN ROLE ${groupRole}`);
  const url = new URL(database.connectionString);
  url.username = name;
  url.password = password;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 4 });
  pool.on('error', () => undefined);
  return {
    name,
    connectionString: url.toString(),
    pool,
    drop: async () => {
      await pool.end();
      await withAdmin(adminUrl, `DROP ROLE IF EXISTS ${name}`);
    },
  };
}

// ---------------------------------------------------------------------------
// Fixtures: valid rows, with fictitious values
// ---------------------------------------------------------------------------

/** A deterministic, fictitious seed (64 lowercase hex chars) for the round of rank `index`. */
export function testSeed(index: number): string {
  return createHash('sha256').update(`shivala-test-seed-${String(index)}`).digest('hex');
}

/** SHA-256 of the 32 bytes of the seed (FAIRNESS §3). */
export function testSeedHash(index: number): string {
  return createHash('sha256').update(Buffer.from(testSeed(index), 'hex')).digest('hex');
}

export const TEST_ROUND_CONFIG = {
  houseEdgeBps: 300,
  maxMultiplierCents: 100_000,
  maxRoundExposure: 50_000_000,
} as const;

type Queryable = Pick<pg.Pool, 'query'>;

export interface TestRoundInput {
  readonly index: number;
  readonly config?: Readonly<Record<string, unknown>>;
}

/** Inserts a round in BETTING. Its id is `r-<index>`. */
export async function insertTestRound(db: Queryable, input: TestRoundInput): Promise<string> {
  const id = `r-${String(input.index)}`;
  const config = { ...TEST_ROUND_CONFIG, ...input.config };
  await db.query(
    `INSERT INTO rounds (id, chain_index, seed_hash, house_edge_bps, max_multiplier_cents, config_version, config, opened_at, closes_at)
     VALUES ($1, $2, $3, $4, $5, 1, $6, now(), now() + interval '6 seconds')`,
    [id, input.index, testSeedHash(input.index), config.houseEdgeBps, config.maxMultiplierCents, JSON.stringify(config)],
  );
  return id;
}

export const startTestRound = (db: Queryable, id: string) =>
  db.query(`UPDATE rounds SET state = 'RUNNING', started_at = now() WHERE id = $1`, [id]);

export const crashTestRound = (db: Queryable, id: string, index: number, crashPoint = 237) =>
  db.query(`UPDATE rounds SET state = 'CRASHED', crashed_at = now(), seed = $2, crash_point = $3 WHERE id = $1`, [
    id,
    testSeed(index),
    crashPoint,
  ]);

export const voidTestRound = (db: Queryable, id: string, index: number, state: 'BETTING' | 'RUNNING', reason = 'ENGINE_FAILOVER') =>
  db.query(
    `UPDATE rounds SET voided = true, void_reason = $4, voided_in_state = $3, voided_at = now(), seed = $2, crash_point = 150 WHERE id = $1`,
    [id, testSeed(index), state, reason],
  );

export const settleTestRound = (db: Queryable, id: string) =>
  db.query(`UPDATE rounds SET state = 'SETTLED', settled_at = now() WHERE id = $1`, [id]);

export interface TestBetInput {
  readonly id: string;
  readonly roundId: string;
  readonly playerId?: string;
  readonly slot?: 1 | 2;
  readonly amount?: number;
  readonly exposure?: number;
  readonly requestId?: string;
  /** Default: the column default (the legacy operator, migration 0012). */
  readonly operatorId?: string;
  /** Default: none given, the database takes the operator's (0012). */
  readonly currency?: string;
}

/** Inserts a PENDING bet. Defaults: player `player-1`, slot 1, stake 500, exposure 1 000. */
export const insertTestBet = (db: Queryable, input: TestBetInput) =>
  db.query(
    `INSERT INTO bets (id, round_id, player_id, slot, amount, auto_cashout, forced_cashout_cents, exposure, request_id, operator_id, currency)
     VALUES ($1, $2, $3, $4, $5, NULL, 100000, $6, $7, coalesce($8, shivala_legacy_operator_id()), $9)`,
    [
      input.id,
      input.roundId,
      input.playerId ?? 'player-1',
      input.slot ?? 1,
      input.amount ?? 500,
      // Above any payout the tests record (multipliers up to 5.00x): `bets_payout_within_exposure` (0009).
      input.exposure ?? (input.amount ?? 500) * 5,
      input.requestId ?? `req-${input.id}`,
      input.operatorId ?? null,
      input.currency ?? null,
    ],
  );

// ---------------------------------------------------------------------------
// Multi-operator fixtures (J6-M1): fictitious operators, a round of the ROOM configuration
// ---------------------------------------------------------------------------

export interface TestOperatorInput {
  readonly id: string;
  readonly currency: 'XOF' | 'EUR' | 'USD';
  /** Its `maxRoundExposure`, in force from now (first row of the key: no notice). */
  readonly maxRoundExposure: number;
  readonly timeZone?: string;
}

/** Creates an operator in the room `main`, and its first `maxRoundExposure` and `currency` rows. */
export async function insertTestOperator(db: Queryable, input: TestOperatorInput): Promise<void> {
  await db.query(
    `INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id, status, demonstration)
     VALUES ($1, $1, 'TEST - FICTITIOUS', 'CI', $2, $3, 'main', 'TEST', true)`,
    [input.id, input.currency, input.timeZone ?? 'Africa/Abidjan'],
  );
  await db.query(
    `INSERT INTO game_config (key, value, valid_from, changed_by, operator_id)
     VALUES ('currency', to_jsonb($2::text), now(), 'test', $1), ('maxRoundExposure', to_jsonb($3::bigint), now(), 'test', $1)`,
    [input.id, input.currency, input.maxRoundExposure],
  );
}

/**
 * Inserts a round in BETTING with the configuration of the ROOM only (J6-K1): no
 * `maxRoundExposure`, so each operator's counter opens at its first bet. Its id is `r-<index>`.
 */
export async function insertTestRoomRound(db: Queryable, index: number): Promise<string> {
  const id = `r-${String(index)}`;
  const config = { houseEdgeBps: TEST_ROUND_CONFIG.houseEdgeBps, maxMultiplierCents: TEST_ROUND_CONFIG.maxMultiplierCents };
  await db.query(
    `INSERT INTO rounds (id, chain_index, seed_hash, house_edge_bps, max_multiplier_cents, config_version, config, opened_at, closes_at)
     VALUES ($1, $2, $3, $4, $5, 1, $6, clock_timestamp(), clock_timestamp() + interval '6 seconds')`,
    [id, index, testSeedHash(index), config.houseEdgeBps, config.maxMultiplierCents, JSON.stringify(config)],
  );
  return id;
}

/** Runs `work` in one transaction whose back-office scope is `scope` (`*`, or operators separated by commas, or `null`: unset). */
export async function inScope<T>(pool: pg.Pool, scope: string | null, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  return inTransaction(pool, async (client) => {
    if (scope !== null) await client.query(`SELECT set_config('shivala.scope_operator_ids', $1, true)`, [scope]);
    return work(client);
  });
}

/**
 * Hands a PENDING bet to the engine the way the bets service does (D-064, S-1): its debit is
 * recorded as succeeded (created when the test did not insert it), then the bet is marked
 * "submitted". The round must still be in BETTING. Does nothing to a bet already marked.
 */
export async function submitTestBet(db: Queryable, betId: string): Promise<void> {
  await db.query(
    `INSERT INTO wallet_tx (tx_id, bet_id, type, amount) SELECT id || ':debit', id, 'DEBIT', amount FROM bets WHERE id = $1
     ON CONFLICT (tx_id) DO NOTHING`,
    [betId],
  );
  await db.query(`UPDATE wallet_tx SET status = 'SUCCEEDED', attempts = attempts + 1 WHERE tx_id = $1 AND status = 'PENDING'`, [`${betId}:debit`]);
  await db.query(`UPDATE bets SET submitted_at = clock_timestamp() WHERE id = $1 AND submitted_at IS NULL`, [betId]);
}

/** Triggers that are answers of the engine: they apply to a submitted bet only (0007, S-6). */
const ENGINE_ANSWER_TRIGGERS: readonly (string | null)[] = ['ENGINE_REGISTERED', 'ENGINE_REFUSED'];

/** Changes the status of a bet. For an answer of the engine, the bet is submitted first. */
export async function setTestBetStatus(db: Queryable, betId: string, status: string, trigger: string | null): Promise<pg.QueryResult> {
  if (ENGINE_ANSWER_TRIGGERS.includes(trigger)) {
    await submitTestBet(db, betId);
  }
  return db.query(`UPDATE bets SET status = $2, status_trigger = $3 WHERE id = $1`, [betId, status, trigger]);
}

export const cashTestBet = (db: Queryable, betId: string, multiplierCents: number, payout: number) =>
  db.query(
    `UPDATE bets SET status = 'CASHED', status_trigger = 'CASHOUT_DECIDED', cashout_multiplier = $2, payout = $3 WHERE id = $1`,
    [betId, multiplierCents, payout],
  );

export const insertTestWalletTx = (db: Queryable, betId: string, type: 'DEBIT' | 'CREDIT' | 'ROLLBACK', amount: number) =>
  db.query(`INSERT INTO wallet_tx (tx_id, bet_id, type, amount) VALUES ($1, $2, $3, $4)`, [
    `${betId}:${type.toLowerCase()}`,
    betId,
    type,
    amount,
  ]);

/** What a refused statement looks like: SQLSTATE, and the constraint when the error names one. */
export interface DbRefusal {
  readonly code: string;
  readonly constraint: string | null;
  readonly message: string;
}

/** Runs a statement that must be refused by the database, and returns how it was refused. */
export async function refusal(statement: Promise<unknown>): Promise<DbRefusal> {
  try {
    await statement;
  } catch (error) {
    if (error instanceof pg.DatabaseError) {
      return { code: error.code ?? '', constraint: error.constraint ?? null, message: error.message };
    }
    throw error;
  }
  throw new Error('the statement was accepted, a refusal was expected');
}

/** SQLSTATE values the tests expect. */
export const SQLSTATE = {
  insufficientPrivilege: '42501',
  uniqueViolation: '23505',
  checkViolation: '23514',
  restrictViolation: '23001',
  notNullViolation: '23502',
  foreignKeyViolation: '23503',
} as const;

/** Runs `work` inside one transaction on a dedicated client. Rolls back when it throws. */
export async function inTransaction<T>(pool: pg.Pool, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
