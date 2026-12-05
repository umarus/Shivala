import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedDevelopmentGameConfig } from './dev-seed.js';
import { applyMigrations, readMigrationStatus } from './migrator.js';
import { APPEND_ONLY_TABLES, DB_TABLE_NAMES } from './schema.js';
import type { TestDatabase } from './test-database.js';
import { createTestDatabase, readIntegrationDatabaseUrl, refusal, SQLSTATE } from './test-database.js';

// Integration: needs PostgreSQL (DATABASE_URL). Skipped without it; never part of `npm test`.
const adminUrl = readIntegrationDatabaseUrl();

describe.skipIf(adminUrl === undefined)('migrations on an empty database (J2-M1)', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase(adminUrl ?? '', { migrate: false });
  });
  afterAll(async () => {
    await db.drop();
  });

  it('applies every migration on an empty database, then has nothing left to do', async () => {
    const first = await applyMigrations({ connectionString: db.connectionString });
    expect(first.map((migration) => migration.fileName)).toEqual([
      '0_create-migrations-table.sql',
      '0001_migration-control.sql',
      '0002_create-rounds.sql',
      '0003_create-bets.sql',
      '0004_create-wallet-tx.sql',
      '0005_create-game-config-and-audit-log.sql',
      '0006_create-engine-event-ledger.sql',
      '0007_opening-decisions-of-milestone-2.sql',
      '0008_engine-event-lookup-by-event-id.sql',
      '0009_payout-within-exposure.sql',
      '0010_config-notice-cap-audit-and-roles.sql',
      '0011_bets-service-reads-the-migration-ledger.sql',
      '0012_multi-operator-money-and-scopes.sql',
      '0013_backoffice-tables-audit-chain-and-row-security.sql',
      '0014_config-change-requests-and-export-files.sql',
    ]);
    expect(await applyMigrations({ connectionString: db.connectionString })).toEqual([]);
    const status = await readMigrationStatus({ connectionString: db.connectionString });
    expect(status.every((entry) => entry.state === 'applied')).toBe(true);
  });

  it('creates the tables of SPEC §7 and those the closing decisions add', async () => {
    const { rows } = await db.pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> 'migrations'`,
    );
    expect(rows.map((row) => row.table_name).sort()).toEqual([...DB_TABLE_NAMES].sort());
  });

  it('starts with the engine event cursor at epoch 0, seq 0 (INITIAL_ENGINE_EVENT_CURSOR)', async () => {
    const { rows } = await db.pool.query('SELECT engine_epoch, last_seq FROM engine_event_cursor');
    expect(rows).toEqual([{ engine_epoch: '0', last_seq: '0' }]);
  });

  it('refuses UPDATE and DELETE on game_config and audit_log (SPEC §7, D-027)', async () => {
    await db.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('minBet', '100', now(), 'test')`);
    await db.pool.query(`INSERT INTO audit_log (actor, action, payload) VALUES ('test', 'config.changed', '{"key":"minBet"}')`);
    for (const table of ['game_config', 'audit_log']) {
      const column = table === 'game_config' ? 'changed_by' : 'actor';
      expect(await refusal(db.pool.query(`UPDATE ${table} SET ${column} = 'someone-else'`)), table).toMatchObject({
        code: SQLSTATE.restrictViolation,
      });
      expect(await refusal(db.pool.query(`DELETE FROM ${table}`)), table).toMatchObject({ code: SQLSTATE.restrictViolation });
      const { rows } = await db.pool.query(`SELECT count(*)::int AS n FROM ${table}`);
      // Since 0010 the insertion into game_config leaves its own line in audit_log (D-069).
      expect(rows, table).toEqual([{ n: table === 'audit_log' ? 2 : 1 }]);
    }
  });

  it('refuses TRUNCATE on every table: no row is ever removed (D-027)', async () => {
    for (const table of DB_TABLE_NAMES) {
      expect(await refusal(db.pool.query(`TRUNCATE ${table} CASCADE`)), table).toMatchObject({ code: SQLSTATE.restrictViolation });
    }
  });

  it('refuses UPDATE and DELETE on the trace tables too', async () => {
    for (const table of APPEND_ONLY_TABLES) {
      const { rows } = await db.pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_trigger WHERE tgrelid = $1::regclass AND tgname = $2`,
        [table, `${table}_append_only`],
      );
      expect(rows, table).toEqual([{ n: 1 }]);
    }
  });

  it('sets audit_log.created_at itself and requires an actor, an action and an object payload', async () => {
    const { rows } = await db.pool.query<{ fresh: boolean }>(
      `INSERT INTO audit_log (actor, action, payload, created_at) VALUES ('test', 'seed-chain.read', '{}', '2001-01-01T00:00:00Z')
       RETURNING created_at > now() - interval '1 minute' AS fresh`,
    );
    expect(rows).toEqual([{ fresh: true }]);
    expect(await refusal(db.pool.query(`INSERT INTO audit_log (actor, action, payload) VALUES ('', 'a', '{}')`))).toMatchObject({
      constraint: 'audit_log_actor_format',
    });
    expect(await refusal(db.pool.query(`INSERT INTO audit_log (actor, action, payload) VALUES ('a', 'a', '[]')`))).toMatchObject({
      constraint: 'audit_log_payload_is_object',
    });
  });

  it('seeds the development game configuration once: sixteen keys, labelled as test values; a replay inserts nothing', async () => {
    const before = await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM game_config WHERE key <> 'minBet'`);
    expect(before.rows).toEqual([{ n: 0 }]);
    // `minBet` already has a row (test above): the seed leaves it alone.
    expect(await seedDevelopmentGameConfig({ connectionString: db.connectionString, env: {} })).toBe(15);
    expect(await seedDevelopmentGameConfig({ connectionString: db.connectionString, env: {} })).toBe(0);
    const { rows } = await db.pool.query<{ key: string; value: unknown; changed_by: string; first_of_key: boolean }>(
      `SELECT key, value, changed_by, first_of_key FROM game_config WHERE changed_by LIKE 'dev-seed:%' ORDER BY key`,
    );
    expect(rows).toHaveLength(15);
    expect(rows.every((row) => row.changed_by.includes('TEST VALUES - FICTITIOUS') && row.first_of_key)).toBe(true);
    const values = Object.fromEntries(rows.map((row) => [row.key, row.value]));
    expect(values).toMatchObject({ houseEdgeBps: 300, maxMultiplierCents: 100_000, maxRoundExposure: 50_000_000, currency: 'XOF', growthRatePerMs: 0.00006 });
  });
});
