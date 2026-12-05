import { cp, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { applyMigrations, MIGRATIONS_DIRECTORY } from './migrator.js';
import { AUDIT_CHAIN_CHECK_SQL, GAME_CONFIG_ROWS_SQL } from './queries.js';
import { DB_LEGACY_OPERATOR_ID, DB_OPERATOR_CONFIG_KEYS, DB_ROOM_CONFIG_KEYS } from './schema.js';
import { DEV_GAME_CONFIG_SEED_FILE } from './dev-seed.js';
import type { TestDatabase } from './test-database.js';
import { createTestDatabase, readIntegrationDatabaseUrl, testSeed, testSeedHash } from './test-database.js';

// Integration: needs PostgreSQL (DATABASE_URL). Skipped without it; never part of `npm test`.
const adminUrl = readIntegrationDatabaseUrl();

/** The rows that must come through the migration unchanged, as text, table by table. */
const SNAPSHOT_SQL = {
  rounds: `SELECT id, chain_index, seed_hash, seed, crash_point, state, config::text, opened_at, crashed_at, settled_at FROM rounds ORDER BY id`,
  bets: `SELECT id, round_id, player_id, slot, amount, exposure, status, status_trigger, cashout_multiplier, payout, request_id, created_at FROM bets ORDER BY id`,
  bet_status_history: `SELECT id, bet_id, from_status, to_status, status_trigger, changed_at FROM bet_status_history ORDER BY id`,
  wallet_tx: `SELECT tx_id, bet_id, type, amount, status, attempts, wallet_code, created_at FROM wallet_tx ORDER BY tx_id`,
  wallet_tx_history: `SELECT id, tx_id, from_status, to_status, attempts, wallet_code FROM wallet_tx_history ORDER BY id`,
  round_exposure: `SELECT round_id, max_exposure, exposure FROM round_exposure ORDER BY round_id`,
  refused_credits: `SELECT tx_id, bet_id, player_id, amount, wallet_refusal_code, refused_at, payout_due_at FROM refused_credits ORDER BY tx_id`,
  refused_credit_payouts: `SELECT tx_id, paid_by, payment_reference, paid_at FROM refused_credit_payouts ORDER BY tx_id`,
  game_config: `SELECT id, key, value::text, valid_from, changed_by, created_at, first_of_key FROM game_config ORDER BY id`,
  audit_log: `SELECT id, actor, action, payload::text, created_at FROM audit_log ORDER BY id`,
} as const;

describe.skipIf(adminUrl === undefined)('J6-M1 — the rows written before the multi-operator schema come through it, none lost (0012, 0013)', () => {
  let db: TestDatabase;
  let before: Record<string, unknown[]>;

  beforeAll(async () => {
    db = await createTestDatabase(adminUrl ?? '', { migrate: false });
    // The schema as it was before J6-M1: migrations 0001 to 0011.
    const directory = await mkdtemp(join(tmpdir(), 'shivala-before-j6-'));
    try {
      await cp(MIGRATIONS_DIRECTORY, directory, { recursive: true });
      for (const name of await readdir(directory)) if (Number(name.slice(0, 4)) >= 12) await rm(join(directory, name));
      await applyMigrations({ connectionString: db.connectionString, directory });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
    // What a development database of Bet360 with Jon Do held: the sixteen keys, rounds, bets of
    // every outcome, movements, a refused credit paid by hand, traces.
    await db.pool.query(await readFile(DEV_GAME_CONFIG_SEED_FILE, 'utf8'));
    const config = JSON.stringify({ houseEdgeBps: 300, maxMultiplierCents: 100_000, maxRoundExposure: 50_000_000 });
    for (const index of [1, 2]) {
      await db.pool.query(
        `INSERT INTO rounds (id, chain_index, seed_hash, house_edge_bps, max_multiplier_cents, config_version, config, opened_at, closes_at)
         VALUES ($1, $2, $3, 300, 100000, 1, $4, now(), now() + interval '6 seconds')`,
        [`r-${String(index)}`, index, testSeedHash(index), config],
      );
    }
    const bet = (id: string, player: string, slot: number, amount: number) =>
      db.pool.query(`INSERT INTO bets (id, round_id, player_id, slot, amount, forced_cashout_cents, exposure, request_id) VALUES ($1, 'r-1', $2, $3, $4, 100000, $5, $6)`, [
        id,
        player,
        slot,
        amount,
        amount * 5,
        `rq-${id}`,
      ]);
    const debitAndSubmit = async (id: string, amount: number) => {
      await db.pool.query(`INSERT INTO wallet_tx (tx_id, bet_id, type, amount) VALUES ($1, $2, 'DEBIT', $3)`, [`${id}:debit`, id, amount]);
      await db.pool.query(`UPDATE wallet_tx SET status = 'SUCCEEDED', attempts = 1 WHERE tx_id = $1`, [`${id}:debit`]);
      await db.pool.query(`UPDATE bets SET submitted_at = clock_timestamp() WHERE id = $1`, [id]);
      await db.pool.query(`UPDATE bets SET status = 'ACTIVE', status_trigger = 'ENGINE_REGISTERED' WHERE id = $1`, [id]);
    };
    await bet('won', 'sim-jon-do', 1, 10_000);
    await bet('lost', 'sim-jon-do', 2, 5_000);
    await bet('refused', 'sim-awa', 1, 2_000);
    await bet('cancelled', 'sim-binta', 1, 1_000);
    for (const [id, amount] of [
      ['won', 10_000],
      ['lost', 5_000],
      ['refused', 2_000],
    ] as const) {
      await debitAndSubmit(id, amount);
    }
    await db.pool.query(`UPDATE bets SET status = 'CANCELLED', status_trigger = 'DEBIT_REFUSED' WHERE id = 'cancelled'`);
    await db.pool.query(`UPDATE rounds SET state = 'RUNNING', started_at = now() WHERE id = 'r-1'`);
    await db.pool.query(`UPDATE bets SET status = 'CASHED', status_trigger = 'CASHOUT_DECIDED', cashout_multiplier = 237, payout = 23700 WHERE id = 'won'`);
    await db.pool.query(`UPDATE bets SET status = 'CASHED', status_trigger = 'CASHOUT_DECIDED', cashout_multiplier = 150, payout = 3000 WHERE id = 'refused'`);
    await db.pool.query(`INSERT INTO wallet_tx (tx_id, bet_id, type, amount) VALUES ('won:credit', 'won', 'CREDIT', 23700), ('refused:credit', 'refused', 'CREDIT', 3000)`);
    await db.pool.query(`UPDATE wallet_tx SET status = 'SUCCEEDED', attempts = 1 WHERE tx_id = 'won:credit'`);
    await db.pool.query(`UPDATE wallet_tx SET status = 'REFUSED', attempts = 1, wallet_code = 'PLAYER_BLOCKED' WHERE tx_id = 'refused:credit'`);
    await db.pool.query(`INSERT INTO refused_credit_payouts (tx_id, paid_by, payment_reference) VALUES ('refused:credit', 'cs-agent-7', 'BET360-PAY-1')`);
    await db.pool.query(`UPDATE rounds SET state = 'CRASHED', crashed_at = now(), seed = $1, crash_point = 412 WHERE id = 'r-1'`, [testSeed(1)]);
    await db.pool.query(`UPDATE bets SET status = 'LOST', status_trigger = 'ROUND_CRASHED' WHERE id = 'lost'`);
    await db.pool.query(`INSERT INTO audit_log (actor, action, payload) VALUES ('bets-service', 'round.voided', '{"roundId":"r-0"}')`);

    before = {};
    for (const [table, sql] of Object.entries(SNAPSHOT_SQL)) before[table] = (await db.pool.query(sql)).rows;
    expect(before['bets']).toHaveLength(4);
    expect(before['refused_credit_payouts']).toHaveLength(1);
    expect((before['audit_log'] ?? []).length).toBeGreaterThan(16);

    // J6-M1.
    const applied = await applyMigrations({ connectionString: db.connectionString });
    expect(applied.map((migration) => migration.fileName)).toEqual(['0012_multi-operator-money-and-scopes.sql', '0013_backoffice-tables-audit-chain-and-row-security.sql', '0014_config-change-requests-and-export-files.sql']);
  }, 60_000);
  afterAll(async () => {
    await (db as TestDatabase | undefined)?.drop();
  });

  it('every row of before is still there, unchanged', async () => {
    for (const [table, sql] of Object.entries(SNAPSHOT_SQL)) {
      expect((await db.pool.query(sql)).rows, table).toEqual(before[table]);
    }
  });

  it('every money row belongs to demo-xof, in XOF; every round to the room main', async () => {
    for (const table of ['bets', 'wallet_tx', 'round_exposure', 'refused_credits', 'refused_credit_payouts']) {
      const { rows } = await db.pool.query(`SELECT DISTINCT operator_id, currency FROM ${table}`);
      expect(rows, table).toEqual([{ operator_id: DB_LEGACY_OPERATOR_ID, currency: 'XOF' }]);
    }
    expect((await db.pool.query(`SELECT DISTINCT room_id FROM rounds`)).rows).toEqual([{ room_id: 'main' }]);
    expect((await db.pool.query(`SELECT id, currency, room_id, status, demonstration FROM operators`)).rows).toEqual([
      { id: DB_LEGACY_OPERATOR_ID, currency: 'XOF', room_id: 'main', status: 'TEST', demonstration: true },
    ]);
    expect((await db.pool.query(`SELECT operator_id, player_id FROM players ORDER BY player_id`)).rows).toEqual(
      ['sim-awa', 'sim-binta', 'sim-jon-do'].map((player) => ({ operator_id: DB_LEGACY_OPERATOR_ID, player_id: player })),
    );
  });

  it('the global configuration is split between the room main and demo-xof, by the scope of each key', async () => {
    const { rows } = await db.pool.query<{ key: string; room_id: string | null; operator_id: string | null }>(`SELECT key, room_id, operator_id FROM game_config ORDER BY key`);
    expect(rows).toHaveLength(16);
    for (const row of rows) {
      if ((DB_ROOM_CONFIG_KEYS as readonly string[]).includes(row.key)) expect(row, row.key).toEqual({ key: row.key, room_id: 'main', operator_id: null });
      else {
        expect(DB_OPERATOR_CONFIG_KEYS as readonly string[], row.key).toContain(row.key);
        expect(row, row.key).toEqual({ key: row.key, room_id: null, operator_id: DB_LEGACY_OPERATOR_ID });
      }
    }
    // The mono-operator bets service reads the same sixteen rows as before.
    expect((await db.pool.query(GAME_CONFIG_ROWS_SQL)).rows.map((row: { key: string }) => row.key).sort()).toEqual(rows.map((row) => row.key).sort());
  });

  it('the existing audit lines are chained in the order they were written, and the chain goes on', async () => {
    const { rows } = await db.pool.query<{ id: string; sequence: string }>(`SELECT id, sequence FROM audit_log ORDER BY id`);
    expect(rows.map((row) => Number(row.sequence))).toEqual(rows.map((_, index) => index + 1));
    await db.pool.query(`INSERT INTO audit_log (actor, action, payload) VALUES ('after', 'j6.migrated', '{}')`);
    expect((await db.pool.query(AUDIT_CHAIN_CHECK_SQL, [1, 1_000_000])).rows[0]).toMatchObject({ intact: true, to_sequence: String(rows.length + 1) });
  });

  it('the mono-operator code goes on as before: a bet without operator in a round of the old configuration', async () => {
    await db.pool.query(`INSERT INTO bets (id, round_id, player_id, slot, amount, forced_cashout_cents, exposure, request_id) VALUES ('new', 'r-2', 'sim-jon-do', 1, 700, 100000, 3500, 'rq-new')`);
    expect((await db.pool.query(`SELECT operator_id, currency FROM bets WHERE id = 'new'`)).rows).toEqual([{ operator_id: DB_LEGACY_OPERATOR_ID, currency: 'XOF' }]);
    expect((await db.pool.query(`SELECT operator_id, max_exposure, exposure FROM round_exposure WHERE round_id = 'r-2'`)).rows).toEqual([
      { operator_id: DB_LEGACY_OPERATOR_ID, max_exposure: '50000000', exposure: '3500' },
    ]);
  });
});
