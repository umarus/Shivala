import { createHash, randomBytes } from 'node:crypto';

import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DevSeedRefusedError, seedDemonstrationGameConfig, seedDemonstrationOperators } from './dev-seed.js';
import { auditLineFieldsOf, auditLineHash, firstBrokenAuditLine } from './audit-chain.js';
import type { AuditLogLineRow } from './audit-chain.js';
import { AUDIT_CHAIN_CHECK_SQL, AUDIT_LOG_LINES_SQL, OPERATOR_CONFIG_VALUE_AT_SQL } from './queries.js';
import { DB_AUDIT_CHAIN_GENESIS, DB_BACKOFFICE_ROLE, DB_CONSTRAINTS } from './schema.js';
import type { TestDatabase, TestLogin } from './test-database.js';
import {
  cashTestBet,
  createTestDatabase,
  createTestLogin,
  inScope,
  insertTestBet,
  insertTestOperator,
  insertTestRoomRound,
  inTransaction,
  readIntegrationDatabaseUrl,
  refusal,
  setTestBetStatus,
  SQLSTATE,
  submitTestBet,
} from './test-database.js';

// Integration: needs PostgreSQL (DATABASE_URL). Skipped without it; never part of `npm test`.
const adminUrl = readIntegrationDatabaseUrl();

const ALPHA = 'alpha-xof';
const BETA = 'beta-eur';
const hex = (bytes: number): string => randomBytes(bytes).toString('hex');
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const SCRYPT_PLACEHOLDER = `$scrypt$${'x'.repeat(40)}`;

type Queryable = Pick<pg.Pool, 'query'>;

/**
 * Writes, with the rights of the owner of the test database, one row of the operator in EVERY
 * table that holds rows of an operator: what a back-office of another operator must not see.
 */
async function seedEveryTableOf(db: Queryable, operatorId: string, roundId: string): Promise<void> {
  const player = `player-of-${operatorId}`;
  const userA = `user-a-${operatorId}`;
  const userB = `user-b-${operatorId}`;
  await db.query(
    `INSERT INTO operator_allowed_ranges (operator_id, ranges, recorded_by) VALUES ($1, $2, 'test')`,
    [operatorId, JSON.stringify(Object.fromEntries(['creditAlertAfterMs', 'minBet', 'maxBet', 'maxPayoutPerBet', 'maxRoundExposure', 'requestsPerSecondLimit'].map((key) => [key, { min: 1, max: 10_000_000 }])))],
  );
  await db.query(`INSERT INTO operator_fee_rates (operator_id, from_month, fee_rate_bps, recorded_by) VALUES ($1, '2026-12', 1500, 'test')`, [operatorId]);
  await db.query(`INSERT INTO operator_wallets (operator_id, environment, base_url) VALUES ($1, 'TEST', $2)`, [operatorId, `https://wallet.${operatorId}.example/`]);
  await db.query(`INSERT INTO operator_keys (key_id, operator_id, environment, purpose, secret_ref, fingerprint) VALUES ($1, $2, 'TEST', 'WALLET', $3, $4)`, [
    `key-${operatorId}`,
    operatorId,
    `vault:shivala/${operatorId}/wallet`,
    hex(8),
  ]);
  await db.query(`INSERT INTO game_config (key, value, valid_from, changed_by, operator_id) VALUES ('maxBet', '1500', now(), 'test', $1)`, [operatorId]);
  // A bet that wins, whose credit is refused, then paid by hand: every money table.
  const betId = `bet-${operatorId}`;
  await insertTestBet(db, { id: betId, roundId, playerId: player, operatorId, amount: 1_000, exposure: 5_000 });
  await setTestBetStatus(db, betId, 'ACTIVE', 'ENGINE_REGISTERED');
  await cashTestBet(db, betId, 200, 2_000);
  await db.query(`INSERT INTO wallet_tx (tx_id, bet_id, type, amount) VALUES ($1, $2, 'CREDIT', 2000)`, [`${betId}:credit`, betId]);
  await db.query(`UPDATE wallet_tx SET status = 'REFUSED', attempts = 1, wallet_code = 'PLAYER_BLOCKED' WHERE tx_id = $1`, [`${betId}:credit`]);
  await db.query(`INSERT INTO refused_credit_payouts (tx_id, paid_by, payment_reference) VALUES ($1, 'cs-agent', $2)`, [`${betId}:credit`, `ref-${operatorId}`]);
  await db.query(`INSERT INTO game_state_events (operator_id, event, reason, user_id, request_id) VALUES ($1, 'OPERATOR_SUSPENDED', 'test', $2, $3)`, [operatorId, userA, `rq-susp-${operatorId}`]);
  for (const [user, email] of [
    [userA, `a@${operatorId}.example`],
    [userB, `b@${operatorId}.example`],
  ] as const) {
    await db.query(`INSERT INTO backoffice_users (id, email, display_name, operator_id, password_hash, created_by) VALUES ($1, $2, $1, $3, $4, 'test')`, [user, email, operatorId, SCRYPT_PLACEHOLDER]);
  }
  await db.query(`INSERT INTO backoffice_role_assignments (user_id, role, operator_id, granted_by) VALUES ($1, 'OPERATOR_ADMIN', $2, 'test')`, [userA, operatorId]);
  await db.query(`INSERT INTO backoffice_backup_codes (user_id, code_hash) VALUES ($1, $2)`, [userA, sha256(`code-${operatorId}`)]);
  await db.query(`INSERT INTO backoffice_sessions (session_hash, user_id, csrf_hash, expires_at) VALUES ($1, $2, $3, clock_timestamp() + interval '1 hour')`, [sha256(hex(32)), userA, sha256(hex(32))]);
  await db.query(`INSERT INTO player_blocks (operator_id, player_id, blocked, reason, user_id, request_id) VALUES ($1, $2, true, 'test', $3, $4)`, [operatorId, player, userA, `rq-block-${operatorId}`]);
  const changeRequestId = `cr-unblock-${operatorId}`;
  await db.query(`INSERT INTO change_requests (id, operator_id, kind, payload, reason, proposed_by) VALUES ($1, $2, 'PLAYER_UNBLOCK', $3, 'test', $4)`, [
    changeRequestId,
    operatorId,
    JSON.stringify({ kind: 'PLAYER_UNBLOCK', player: { operatorId, playerId: player } }),
    userA,
  ]);
  await db.query(`INSERT INTO change_request_decisions (change_request_id, decision, decided_by, request_id) VALUES ($1, 'APPROVED', $2, $3)`, [changeRequestId, userB, `rq-approve-${operatorId}`]);
  await db.query(`INSERT INTO player_blocks (operator_id, player_id, blocked, reason, user_id, change_request_id, request_id) VALUES ($1, $2, false, 'test', $3, $4, $5)`, [
    operatorId,
    player,
    userB,
    changeRequestId,
    `rq-unblock-${operatorId}`,
  ]);
  await db.query(`INSERT INTO player_notes (operator_id, player_id, text, user_id, request_id) VALUES ($1, $2, 'test note', $3, $4)`, [operatorId, player, userA, `rq-note-${operatorId}`]);
  await db.query(
    `INSERT INTO audit_log (actor, action, payload, operator_id, user_id, user_scope, user_scope_operator_id, object_type, object_id, request_id)
     VALUES ($1, 'BLOCK_PLAYER', '{}', $2, $1, 'OPERATOR', $2, 'player', $3, $4)`,
    [userA, operatorId, player, `rq-audit-${operatorId}`],
  );
  await db.query(
    `INSERT INTO accounting_days (operator_id, day, time_zone, turnover, payouts, ggr, refunds, bet_count, round_count, active_players, close_fingerprint, audit_chain_head)
     VALUES ($1, '2026-12-01', 'Africa/Abidjan', 1000, 500, 500, 0, 1, 1, 1, $2, $3)`,
    [operatorId, hex(32), hex(32)],
  );
  await db.query(`INSERT INTO accounting_day_adjustments (operator_id, day, ggr_delta, reason, recorded_by) VALUES ($1, '2026-12-01', 10, 'test', 'test')`, [operatorId]);
  await db.query(
    `INSERT INTO monthly_statements (operator_id, month, ggr, carried_loss_in, net, base, carried_loss_out, fee_rate_bps, platform_share, fingerprint)
     VALUES ($1, '2026-11', 500, 0, 500, 500, 0, 1500, 75, $2)`,
    [operatorId, hex(32)],
  );
  await db.query(`INSERT INTO exports (id, operator_id, kind, parameters, requested_by) VALUES ($1, $2, 'DAYS', '{}', $3)`, [`export-${operatorId}`, operatorId, userA]);
}

/** Relations the back-office may read, with the columns it may read (whole relation: `null`). */
async function readableRelations(db: Queryable): Promise<Map<string, readonly string[] | null>> {
  const relations = new Map<string, readonly string[] | null>();
  const whole = await db.query<{ table_name: string }>(
    `SELECT DISTINCT table_name FROM information_schema.role_table_grants WHERE grantee = $1 AND privilege_type = 'SELECT' AND table_schema = 'public'`,
    [DB_BACKOFFICE_ROLE],
  );
  for (const row of whole.rows) relations.set(row.table_name, null);
  const columns = await db.query<{ table_name: string; columns: string[] }>(
    `SELECT table_name, array_agg(column_name::text ORDER BY column_name) AS columns FROM information_schema.column_privileges
      WHERE grantee = $1 AND privilege_type = 'SELECT' AND table_schema = 'public' GROUP BY table_name`,
    [DB_BACKOFFICE_ROLE],
  );
  for (const row of columns.rows) if (!relations.has(row.table_name)) relations.set(row.table_name, row.columns);
  return relations;
}

/** Every readable row of every readable relation, as JSON text, in one transaction of `scope`. */
async function everythingVisible(pool: pg.Pool, relations: Map<string, readonly string[] | null>, scope: string | null): Promise<Map<string, string[]>> {
  return inScope(pool, scope, async (client) => {
    const seen = new Map<string, string[]>();
    for (const [relation, columns] of relations) {
      const select = columns === null ? `SELECT to_jsonb(t)::text AS line FROM ${relation} t` : `SELECT to_jsonb(t)::text AS line FROM (SELECT ${columns.join(', ')} FROM ${relation}) t`;
      seen.set(relation, (await client.query<{ line: string }>(select)).rows.map((row) => row.line));
    }
    return seen;
  });
}

describe.skipIf(adminUrl === undefined)('J6-M1 — multi-operator schema and the wall between operators (0012, 0013)', () => {
  let db: TestDatabase;
  let backoffice: TestLogin;
  let relations: Map<string, readonly string[] | null>;

  beforeAll(async () => {
    db = await createTestDatabase(adminUrl ?? '');
    await insertTestOperator(db.pool, { id: ALPHA, currency: 'XOF', maxRoundExposure: 50_000_000 });
    await insertTestOperator(db.pool, { id: BETA, currency: 'EUR', maxRoundExposure: 7_500_000 });
    const round = await insertTestRoomRound(db.pool, 1);
    await seedEveryTableOf(db.pool, ALPHA, round);
    await seedEveryTableOf(db.pool, BETA, round);
    // Data of the platform: a rate, a user, a request and an audit line of no operator.
    await db.pool.query(`INSERT INTO fx_rates (from_currency, to_currency, rate, effective_date, recorded_by) VALUES ('EUR', 'XOF', '655.957', '2026-12-01', 'test')`);
    await db.pool.query(`INSERT INTO backoffice_users (id, email, display_name, password_hash, created_by) VALUES ('user-platform', 'p@platform.example', 'P', $1, 'test')`, [SCRYPT_PLACEHOLDER]);
    await db.pool.query(`INSERT INTO change_requests (id, kind, payload, reason, proposed_by) VALUES ('cr-fx', 'FX_RATE', '{"kind":"FX_RATE"}', 'test', 'user-platform')`);
    backoffice = await createTestLogin(adminUrl ?? '', db, DB_BACKOFFICE_ROLE);
    relations = await readableRelations(db.pool);
  }, 60_000);
  afterAll(async () => {
    // Optional: a failed `beforeAll` leaves them unset.
    await (backoffice as TestLogin | undefined)?.drop();
    await (db as TestDatabase | undefined)?.drop();
  });

  describe('row-level security under shivala_backoffice (D-105)', () => {
    it('with the scope of A, no row of B is readable, by any table or view the role can read', async () => {
      // The seed reached every table that holds rows of an operator: the proof is not empty.
      const all = await everythingVisible(db.pool, relations, null);
      const operatorTables = ['operators', 'operator_allowed_ranges', 'operator_fee_rates', 'operator_wallets', 'operator_keys', 'bets', 'bet_status_history', 'wallet_tx', 'wallet_tx_history',
        'round_exposure', 'refused_credits', 'refused_credit_payouts', 'players', 'game_config', 'game_state_events', 'player_blocks', 'player_notes', 'change_requests', 'change_request_decisions',
        'backoffice_users', 'backoffice_role_assignments', 'backoffice_backup_codes', 'backoffice_sessions', 'audit_log', 'accounting_days', 'accounting_day_adjustments', 'monthly_statements',
        'exports', 'operator_play_states', 'player_block_states'];
      for (const table of operatorTables) {
        expect(relations.has(table), `${table} is readable by the back-office`).toBe(true);
        expect((all.get(table) ?? []).some((line) => line.includes(BETA)), `${table} holds rows of B (seen by the owner)`).toBe(true);
      }

      const seenByA = await everythingVisible(backoffice.pool, relations, ALPHA);
      for (const [relation, lines] of seenByA) {
        expect(lines.filter((line) => line.includes(BETA)), relation).toEqual([]);
      }
      // And A sees its own rows: the policies hide B, not everything.
      for (const table of operatorTables) {
        if (table === 'change_request_decisions' || table.endsWith('_history') || table.startsWith('backoffice_backup') || table === 'backoffice_sessions') continue;
        expect((seenByA.get(table) ?? []).some((line) => line.includes(ALPHA)), table).toBe(true);
      }
      expect(seenByA.get('fx_rates')).toEqual([]);
      expect((seenByA.get('backoffice_users') ?? []).some((line) => line.includes('user-platform'))).toBe(false);

      // Symmetric: B sees nothing of A.
      const seenByB = await everythingVisible(backoffice.pool, relations, BETA);
      for (const [relation, lines] of seenByB) expect(lines.filter((line) => line.includes(ALPHA)), relation).toEqual([]);
    });

    it('even a query written by hand for B returns nothing under the scope of A; the platform sees both', async () => {
      const handWritten = [
        `SELECT * FROM bets WHERE operator_id = '${BETA}'`,
        `SELECT * FROM wallet_tx WHERE operator_id = '${BETA}' OR true`,
        `SELECT * FROM players WHERE player_id LIKE '%${BETA}%'`,
        `SELECT b.* FROM bets b JOIN round_exposure e ON e.round_id = b.round_id AND e.operator_id = '${BETA}'`,
        `SELECT * FROM audit_log WHERE operator_id IS DISTINCT FROM '${ALPHA}'`,
        `SELECT id, email, operator_id FROM backoffice_users WHERE operator_id IS NULL OR operator_id = '${BETA}'`,
      ];
      for (const sql of handWritten) {
        const { rows } = await inScope(backoffice.pool, ALPHA, (client) => client.query(sql));
        expect(JSON.stringify(rows), sql).not.toContain(BETA);
      }
      expect((await inScope(backoffice.pool, ALPHA, (client) => client.query(`SELECT * FROM bets WHERE operator_id = '${BETA}'`))).rows).toEqual([]);
      const both = await inScope(backoffice.pool, '*', (client) => client.query<{ operator_id: string }>(`SELECT DISTINCT operator_id FROM bets ORDER BY operator_id`));
      expect(both.rows.map((row) => row.operator_id)).toEqual([ALPHA, BETA]);
      const twoOperators = await inScope(backoffice.pool, `${ALPHA},${BETA}`, (client) => client.query(`SELECT 1 FROM players`));
      expect(twoOperators.rowCount).toBe(2);
    });

    it('without a scope, or with a malformed one, nothing of any operator is visible; the room is', async () => {
      for (const scope of [null, '', ' ', 'ALPHA', `${ALPHA}, ${BETA}`, `${ALPHA};${BETA}`, '**', `*,${BETA}`]) {
        const seen = await inScope(backoffice.pool, scope, async (client) => ({
          bets: (await client.query('SELECT 1 FROM bets')).rowCount,
          operators: (await client.query('SELECT 1 FROM operators')).rowCount,
          audit: (await client.query('SELECT 1 FROM audit_log')).rowCount,
          rooms: (await client.query('SELECT 1 FROM rooms')).rowCount,
          rounds: (await client.query('SELECT id FROM rounds')).rowCount,
        }));
        expect(seen, String(scope)).toEqual({ bets: 0, operators: 0, audit: 0, rooms: 1, rounds: 1 });
      }
    });

    it('the scope lasts for its transaction only (SET LOCAL)', async () => {
      const client = await backoffice.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`SELECT set_config('shivala.scope_operator_ids', '*', true)`);
        expect((await client.query('SELECT 1 FROM bets')).rowCount).toBe(2);
        await client.query('COMMIT');
        expect((await client.query('SELECT 1 FROM bets')).rowCount).toBe(0);
      } finally {
        client.release();
      }
    });
  });

  describe('what shivala_backoffice cannot do (D-105, D-110)', () => {
    it('cannot write bets, wallet_tx, rounds, the configuration, nor delete, nor disable a policy, nor read a secret', async () => {
      const denied = [
        `INSERT INTO bets (id, round_id, player_id, slot, amount, forced_cashout_cents, exposure, request_id, operator_id) VALUES ('x', 'r-1', 'p', 2, 1, 100, 1, 'x', '${ALPHA}')`,
        `UPDATE bets SET status = 'LOST'`,
        `INSERT INTO wallet_tx (tx_id, bet_id, type, amount) VALUES ('bet-${ALPHA}:rollback', 'bet-${ALPHA}', 'ROLLBACK', 1000)`,
        `UPDATE wallet_tx SET attempts = attempts + 1`,
        `INSERT INTO rounds (id, chain_index, seed_hash, house_edge_bps, max_multiplier_cents, config_version, config, opened_at, closes_at) VALUES ('r-x', 99, repeat('a', 64), 300, 100000, 1, '{"houseEdgeBps":300,"maxMultiplierCents":100000}', now(), now())`,
        `UPDATE rounds SET state = 'RUNNING'`,
        `INSERT INTO game_config (key, value, valid_from, changed_by, operator_id) VALUES ('minBet', '1', now() + interval '2 days', 'bo', '${ALPHA}')`,
        `INSERT INTO refused_credit_payouts (tx_id, paid_by, payment_reference) VALUES ('x', 'x', 'x')`,
        `DELETE FROM audit_log`,
        `DELETE FROM player_notes`,
        `DELETE FROM backoffice_sessions`,
        `TRUNCATE audit_log`,
        `ALTER TABLE bets DISABLE ROW LEVEL SECURITY`,
        `ALTER TABLE audit_log NO FORCE ROW LEVEL SECURITY`,
        `DROP POLICY bets_backoffice_read ON bets`,
        `CREATE POLICY open_bets ON bets FOR SELECT TO shivala_backoffice USING (true)`,
        `ALTER TABLE audit_log DISABLE TRIGGER USER`,
        `SET ROLE shivala_owner`,
        `SET ROLE shivala_bets`,
        `SELECT password_hash FROM backoffice_users`,
        `SELECT config FROM rounds`,
        `SELECT * FROM engine_events_applied`,
        `SELECT * FROM audit_log_head`,
        `UPDATE audit_log SET reason = 'x'`,
      ];
      for (const sql of denied) {
        const outcome = await refusal(inScope(backoffice.pool, '*', (client) => client.query(sql)));
        expect(outcome.code, sql).toBe(SQLSTATE.insufficientPrivilege);
      }
      // Row security cannot be switched off: the query is refused instead of being shown unfiltered.
      const off = await refusal(
        inScope(backoffice.pool, ALPHA, async (client) => {
          await client.query('SET LOCAL row_security = off');
          return client.query('SELECT * FROM bets');
        }),
      );
      expect(off.code).toBe(SQLSTATE.insufficientPrivilege);
    });

    it('writes its own tables in its scope only: a row of B written under the scope of A is refused', async () => {
      const outcome = await refusal(
        inScope(backoffice.pool, ALPHA, (client) =>
          client.query(`INSERT INTO player_notes (operator_id, player_id, text, user_id, request_id) VALUES ($1, 'p', 'x', 'u', 'rq-cross')`, [BETA]),
        ),
      );
      expect(outcome.code).toBe(SQLSTATE.insufficientPrivilege);
      await inScope(backoffice.pool, ALPHA, (client) =>
        client.query(`INSERT INTO player_notes (operator_id, player_id, text, user_id, request_id) VALUES ($1, 'p', 'x', 'u', 'rq-own')`, [ALPHA]),
      );
      // Creating an operator is the platform's.
      const creation = `INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id) VALUES ('gamma-usd', 'G', 'G', 'US', 'USD', 'UTC', 'main')`;
      expect((await refusal(inScope(backoffice.pool, ALPHA, (client) => client.query(creation)))).code).toBe(SQLSTATE.insufficientPrivilege);
      await inScope(backoffice.pool, '*', (client) => client.query(creation));
    });

    it('reads the credentials through its two functions only, before any scope', async () => {
      const { rows } = await backoffice.pool.query<{ user_id: string; password_hash: string; disabled: boolean }>(`SELECT user_id, password_hash, disabled FROM backoffice_user_credentials($1)`, [
        `A@${BETA}.example`,
      ]);
      expect(rows).toEqual([{ user_id: `user-a-${BETA}`, password_hash: SCRYPT_PLACEHOLDER, disabled: false }]);
      const services = await createTestLogin(adminUrl ?? '', db, 'shivala_bets');
      try {
        expect((await refusal(services.pool.query(`SELECT * FROM backoffice_user_credentials('x')`))).code).toBe(SQLSTATE.insufficientPrivilege);
      } finally {
        await services.drop();
      }
    });
  });

  describe('money in the currency of the operator (D-114)', () => {
    it('refuses a bet whose currency is not its operator’s, and fills it when absent', async () => {
      const round = await insertTestRoomRound(db.pool, 2);
      expect(await refusal(insertTestBet(db.pool, { id: 'eur-as-xof', roundId: round, operatorId: BETA, currency: 'XOF' }))).toMatchObject({
        code: SQLSTATE.checkViolation,
        constraint: DB_CONSTRAINTS.betCurrencyOfOperator,
      });
      expect(await refusal(insertTestBet(db.pool, { id: 'xof-as-eur', roundId: round, operatorId: ALPHA, currency: 'EUR' }))).toMatchObject({
        constraint: DB_CONSTRAINTS.betCurrencyOfOperator,
      });
      // 0.01 EUR: one minor unit.
      await insertTestBet(db.pool, { id: 'one-cent', roundId: round, operatorId: BETA, playerId: 'cent', amount: 1, exposure: 1 });
      expect((await db.pool.query(`SELECT currency FROM bets WHERE id = 'one-cent'`)).rows).toEqual([{ currency: 'EUR' }]);
      await submitTestBet(db.pool, 'one-cent');
      expect((await db.pool.query(`SELECT operator_id, currency, amount FROM wallet_tx WHERE bet_id = 'one-cent'`)).rows).toEqual([{ operator_id: BETA, currency: 'EUR', amount: '1' }]);
      expect(await refusal(db.pool.query(`INSERT INTO wallet_tx (tx_id, bet_id, type, amount, currency) VALUES ('one-cent:rollback', 'one-cent', 'ROLLBACK', 1, 'XOF')`))).toMatchObject({
        constraint: DB_CONSTRAINTS.walletTxCurrencyOfBet,
      });
      expect(await refusal(db.pool.query(`INSERT INTO wallet_tx (tx_id, bet_id, type, amount, operator_id) VALUES ('one-cent:rollback', 'one-cent', 'ROLLBACK', 1, $1)`, [ALPHA]))).toMatchObject({
        constraint: DB_CONSTRAINTS.walletTxOperatorOfBet,
      });
    });

    it('never changes the currency of an operator, nor the operator or currency of a money row', async () => {
      expect((await refusal(db.pool.query(`UPDATE operators SET currency = 'XOF' WHERE id = $1`, [BETA]))).code).toBe(SQLSTATE.restrictViolation);
      expect(await refusal(db.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by, operator_id) VALUES ('currency', '"XOF"', now(), 't', $1)`, [BETA]))).toMatchObject({
        constraint: DB_CONSTRAINTS.gameConfigCurrencyOfOperator,
      });
      for (const [table, key] of [
        ['bets', 'id'],
        ['wallet_tx', 'bet_id'],
        ['round_exposure', 'round_id'],
      ] as const) {
        expect((await refusal(db.pool.query(`UPDATE ${table} SET operator_id = $1 WHERE ${key} IS NOT NULL AND operator_id = $2`, [ALPHA, BETA]))).code, table).toBe(SQLSTATE.restrictViolation);
        expect((await refusal(db.pool.query(`UPDATE ${table} SET currency = 'XOF' WHERE operator_id = $1`, [BETA]))).code, table).toBe(SQLSTATE.restrictViolation);
      }
      expect(await refusal(db.pool.query(`INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id) VALUES ('x-cad', 'x', 'x', 'CA', 'CAD', 'UTC', 'main')`))).toMatchObject({
        constraint: 'operators_currency_valid',
      });
      expect(await refusal(db.pool.query(`INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id) VALUES ('x-tz', 'x', 'x', 'CA', 'USD', 'Mars/Olympus', 'main')`))).toMatchObject({
        constraint: 'operators_time_zone_known',
      });
    });

    it('stores no amount of money as NUMERIC or floating point: every money column is BIGINT', async () => {
      const { rows } = await db.pool.query<{ table_name: string; column_name: string; data_type: string }>(
        `SELECT table_name, column_name, data_type FROM information_schema.columns c
          WHERE table_schema = 'public' AND data_type IN ('numeric', 'real', 'double precision', 'money')
            AND table_name IN (SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE')`,
      );
      expect(rows).toEqual([]);
    });
  });

  describe('the exposure cap per (round, operator) (D-061)', () => {
    it('two bets of A and B at the edge of their own cap in the same round, at the same time: each cap holds alone', async () => {
      await insertTestOperator(db.pool, { id: 'cap-a', currency: 'XOF', maxRoundExposure: 10_000 });
      await insertTestOperator(db.pool, { id: 'cap-b', currency: 'EUR', maxRoundExposure: 2_000 });
      const round = await insertTestRoomRound(db.pool, 3);
      // Both transactions are open at once: neither waits for the other (two counters).
      const a = await db.pool.connect();
      const b = await db.pool.connect();
      try {
        await a.query('BEGIN');
        await b.query('BEGIN');
        await insertTestBet(a, { id: 'edge-a', roundId: round, operatorId: 'cap-a', amount: 2_000, exposure: 10_000 });
        await insertTestBet(b, { id: 'edge-b', roundId: round, operatorId: 'cap-b', amount: 400, exposure: 2_000 });
        await a.query('COMMIT');
        await b.query('COMMIT');
      } finally {
        a.release();
        b.release();
      }
      const counters = await db.pool.query(`SELECT operator_id, currency, max_exposure, exposure FROM round_exposure WHERE round_id = $1 ORDER BY operator_id`, [round]);
      expect(counters.rows).toEqual([
        { operator_id: 'cap-a', currency: 'XOF', max_exposure: '10000', exposure: '10000' },
        { operator_id: 'cap-b', currency: 'EUR', max_exposure: '2000', exposure: '2000' },
      ]);
      for (const [operatorId, id] of [
        ['cap-a', 'over-a'],
        ['cap-b', 'over-b'],
      ] as const) {
        expect(await refusal(insertTestBet(db.pool, { id, roundId: round, operatorId, playerId: 'other', amount: 1, exposure: 1 })), operatorId).toMatchObject({
          constraint: DB_CONSTRAINTS.roundExposureCap,
        });
      }
    });

    it('under concurrency, of five simultaneous bets per operator, exactly what fits each cap is accepted', async () => {
      await insertTestOperator(db.pool, { id: 'race-a', currency: 'XOF', maxRoundExposure: 10_000 });
      await insertTestOperator(db.pool, { id: 'race-b', currency: 'EUR', maxRoundExposure: 2_000 });
      const round = await insertTestRoomRound(db.pool, 4);
      const attempts = [
        ...Array.from({ length: 5 }, (_, index) => ({ id: `race-a-${String(index)}`, operatorId: 'race-a', exposure: 4_000 })),
        ...Array.from({ length: 5 }, (_, index) => ({ id: `race-b-${String(index)}`, operatorId: 'race-b', exposure: 800 })),
      ];
      const results = await Promise.allSettled(
        attempts.map((attempt) =>
          inTransaction(db.pool, async (client) => {
            await insertTestBet(client, { id: attempt.id, roundId: round, operatorId: attempt.operatorId, playerId: attempt.id, amount: 100, exposure: attempt.exposure });
            await client.query('SELECT pg_sleep(0.05)');
          }),
        ),
      );
      const accepted = (operatorId: string) => results.filter((result, index) => result.status === 'fulfilled' && attempts[index]?.operatorId === operatorId).length;
      expect(accepted('race-a')).toBe(2);
      expect(accepted('race-b')).toBe(2);
      for (const result of results) {
        if (result.status === 'rejected') expect((result.reason as pg.DatabaseError).constraint).toBe(DB_CONSTRAINTS.roundExposureCap);
      }
      const counters = await db.pool.query(`SELECT operator_id, exposure FROM round_exposure WHERE round_id = $1 ORDER BY operator_id`, [round]);
      expect(counters.rows).toEqual([
        { operator_id: 'race-a', exposure: '8000' },
        { operator_id: 'race-b', exposure: '1600' },
      ]);
    });

    it('takes the cap in force when the round OPENED: a change announced for later does not apply; no cap, no bet', async () => {
      await insertTestOperator(db.pool, { id: 'later', currency: 'USD', maxRoundExposure: 3_000 });
      await db.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by, operator_id) VALUES ('maxRoundExposure', '9000', clock_timestamp() + interval '25 hours', 't', 'later')`);
      const round = await insertTestRoomRound(db.pool, 5);
      await insertTestBet(db.pool, { id: 'later-1', roundId: round, operatorId: 'later', amount: 100, exposure: 500 });
      expect((await db.pool.query(`SELECT max_exposure FROM round_exposure WHERE round_id = $1 AND operator_id = 'later'`, [round])).rows).toEqual([{ max_exposure: '3000' }]);
      const inForce = await db.pool.query(OPERATOR_CONFIG_VALUE_AT_SQL, ['later', 'maxRoundExposure', Date.now()]);
      expect(inForce.rows[0]?.value).toBe(3_000);
      await db.pool.query(`INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id) VALUES ('nocap', 'n', 'n', 'CI', 'XOF', 'UTC', 'main')`);
      expect(await refusal(insertTestBet(db.pool, { id: 'nocap-1', roundId: round, operatorId: 'nocap' }))).toMatchObject({ constraint: DB_CONSTRAINTS.roundExposureCapInForce });
    });

    it('a player is (operator, player): two players 12345 of A and B hold the same slot of the same round', async () => {
      const round = await insertTestRoomRound(db.pool, 6);
      await insertTestBet(db.pool, { id: 'same-a', roundId: round, operatorId: ALPHA, playerId: '12345' });
      await insertTestBet(db.pool, { id: 'same-b', roundId: round, operatorId: BETA, playerId: '12345' });
      expect(await refusal(insertTestBet(db.pool, { id: 'same-a2', roundId: round, operatorId: ALPHA, playerId: '12345' }))).toMatchObject({ constraint: DB_CONSTRAINTS.betSlotHolder });
      expect((await db.pool.query(`SELECT operator_id FROM players WHERE player_id = '12345' ORDER BY operator_id`)).rows).toEqual([{ operator_id: ALPHA }, { operator_id: BETA }]);
    });
  });

  describe('the configuration per scope (D-106): notice and pending cap per (operator, key)', () => {
    const announce = (client: Queryable, operatorId: string, key: string, value: number, delay: string) =>
      client.query(`INSERT INTO game_config (key, value, valid_from, changed_by, operator_id) VALUES ($1, $2::jsonb, clock_timestamp() + $3::interval, 'test', $4)`, [key, String(value), delay, operatorId]);

    it('a change of maxBet of A announced 23 h 59 min 59 s ahead is refused, 24 h ahead accepted, and B is not touched', async () => {
      await insertTestOperator(db.pool, { id: 'notice-a', currency: 'XOF', maxRoundExposure: 1_000_000 });
      await insertTestOperator(db.pool, { id: 'notice-b', currency: 'EUR', maxRoundExposure: 1_000_000 });
      await announce(db.pool, 'notice-a', 'maxBet', 100_000, '0 seconds');
      await announce(db.pool, 'notice-b', 'maxBet', 15_000, '0 seconds');
      expect(await refusal(announce(db.pool, 'notice-a', 'maxBet', 150_000, '23 hours 59 minutes 59 seconds'))).toMatchObject({
        code: SQLSTATE.checkViolation,
        constraint: DB_CONSTRAINTS.drawParameterNotice,
      });
      // The database takes its own instant AFTER the caller computed `valid_from`: one second of margin.
      await announce(db.pool, 'notice-a', 'maxBet', 150_000, '24 hours 1 second');
      // The boundary itself, exactly: the rule of D-055 with its own instants.
      expect((await db.pool.query(`SELECT game_config_notice_satisfied(t, t + interval '24 hours') AS at24, game_config_notice_satisfied(t, t + interval '24 hours' - interval '1 millisecond') AS before FROM (SELECT now() AS t) n`)).rows).toEqual([
        { at24: true, before: false },
      ]);
      const b = await db.pool.query(`SELECT value, first_of_key FROM game_config WHERE operator_id = 'notice-b' AND key = 'maxBet'`);
      expect(b.rows).toEqual([{ value: 15_000, first_of_key: true }]);
      expect((await db.pool.query(OPERATOR_CONFIG_VALUE_AT_SQL, ['notice-b', 'maxBet', Date.now() + 2 * 86_400_000])).rows[0]?.value).toBe(15_000);
      // B's first row of a key is not a change, whatever A did: no notice for it.
      await announce(db.pool, 'notice-b', 'maxPayoutPerBet', 750_000, '0 seconds');
    });

    it('a fifth pending change of (A, maxBet) is refused; B keeps its own four', async () => {
      await insertTestOperator(db.pool, { id: 'cap5-a', currency: 'XOF', maxRoundExposure: 1_000_000 });
      await insertTestOperator(db.pool, { id: 'cap5-b', currency: 'EUR', maxRoundExposure: 1_000_000 });
      for (const operatorId of ['cap5-a', 'cap5-b']) await announce(db.pool, operatorId, 'maxBet', 1_000, '0 seconds');
      for (let index = 1; index <= 4; index += 1) await announce(db.pool, 'cap5-a', 'maxBet', 1_000 + index, `${String(24 + index)} hours`);
      expect(await refusal(announce(db.pool, 'cap5-a', 'maxBet', 2_000, '48 hours'))).toMatchObject({ constraint: DB_CONSTRAINTS.gameConfigPendingChangesCap });
      for (let index = 1; index <= 4; index += 1) await announce(db.pool, 'cap5-b', 'maxBet', 1_000 + index, `${String(24 + index)} hours`);
      expect(await refusal(announce(db.pool, 'cap5-b', 'maxBet', 2_000, '48 hours'))).toMatchObject({ constraint: DB_CONSTRAINTS.gameConfigPendingChangesCap });
      expect((await db.pool.query(`SELECT count(*)::int AS n FROM game_config WHERE operator_id = 'cap5-a' AND key = 'maxBet' AND valid_from > clock_timestamp()`)).rows).toEqual([{ n: 4 }]);
    });

    it('a key in the scope of the other kind is refused; a row without scope takes the scope of its key (transition, D-118)', async () => {
      expect(await refusal(db.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by, operator_id) VALUES ('houseEdgeBps', '300', now(), 't', $1)`, [ALPHA]))).toMatchObject({
        constraint: DB_CONSTRAINTS.gameConfigKeyScope,
      });
      expect(await refusal(db.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by, room_id) VALUES ('minBet', '100', now(), 't', 'main')`))).toMatchObject({
        constraint: DB_CONSTRAINTS.gameConfigKeyScope,
      });
      const { rows } = await db.pool.query(
        `INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('syncIntervalMs', '1000', now(), 't'), ('minBet', '100', now(), 't') RETURNING key, room_id, operator_id`,
      );
      expect(rows).toEqual([
        { key: 'syncIntervalMs', room_id: 'main', operator_id: null },
        { key: 'minBet', room_id: null, operator_id: 'demo-xof' },
      ]);
    });
  });

  describe('two people for a request (D-108)', () => {
    const propose = (id: string, by: string) =>
      db.pool.query(`INSERT INTO change_requests (id, operator_id, kind, payload, reason, proposed_by) VALUES ($1, $2, 'SETTING', '{"kind":"SETTING"}', 'test', $3)`, [id, ALPHA, by]);
    const decide = (id: string, decision: string, by: string | null, refusalReason: string | null = null) =>
      db.pool.query(`INSERT INTO change_request_decisions (change_request_id, decision, decided_by, refusal_reason) VALUES ($1, $2, $3, $4)`, [id, decision, by, refusalReason]);

    it('nobody approves or refuses their own request; only the author withdraws; a request is decided once, within 72 hours', async () => {
      await propose('cr-own', 'u-1');
      expect(await refusal(decide('cr-own', 'APPROVED', 'u-1'))).toMatchObject({ constraint: DB_CONSTRAINTS.changeRequestFourEyes });
      expect(await refusal(decide('cr-own', 'REJECTED', 'u-1', 'no'))).toMatchObject({ constraint: DB_CONSTRAINTS.changeRequestFourEyes });
      expect(await refusal(decide('cr-own', 'WITHDRAWN', 'u-2'))).toMatchObject({ constraint: DB_CONSTRAINTS.changeRequestWithdrawnByAuthor });
      expect(await refusal(decide('cr-own', 'EXPIRED', null))).toMatchObject({ constraint: DB_CONSTRAINTS.changeRequestWithinTtl });
      expect(await refusal(decide('cr-own', 'REJECTED', 'u-2'))).toMatchObject({ constraint: 'change_request_decisions_refusal_reason' });
      await decide('cr-own', 'APPROVED', 'u-2');
      expect(await refusal(decide('cr-own', 'REJECTED', 'u-3', 'late'))).toMatchObject({ constraint: DB_CONSTRAINTS.changeRequestDecidedOnce });
      const { rows } = await db.pool.query(`SELECT extract(epoch FROM expires_at - proposed_at)::int AS ttl_seconds FROM change_requests WHERE id = 'cr-own'`);
      expect(rows).toEqual([{ ttl_seconds: 72 * 3_600 }]);
      // An expired request: no approval after 72 hours (the proposal is moved back by the owner, as a test may).
      await propose('cr-old', 'u-1');
      await db.pool.query(`ALTER TABLE change_requests DISABLE TRIGGER change_requests_append_only`);
      await db.pool.query(`UPDATE change_requests SET proposed_at = proposed_at - interval '73 hours', expires_at = expires_at - interval '73 hours' WHERE id = 'cr-old'`);
      await db.pool.query(`ALTER TABLE change_requests ENABLE TRIGGER change_requests_append_only`);
      expect(await refusal(decide('cr-old', 'APPROVED', 'u-2'))).toMatchObject({ constraint: DB_CONSTRAINTS.changeRequestWithinTtl });
      await decide('cr-old', 'EXPIRED', null);
    });

    it('an unblock needs the approved request of THAT player; a block alternates', async () => {
      const block = (blocked: boolean, request: string, changeRequestId: string | null = null) =>
        db.pool.query(`INSERT INTO player_blocks (operator_id, player_id, blocked, reason, user_id, change_request_id, request_id) VALUES ($1, 'pb-1', $2, 'r', 'u-1', $3, $4)`, [
          ALPHA,
          blocked,
          changeRequestId,
          request,
        ]);
      expect(await refusal(block(false, 'rq-pb-0', 'cr-own'))).toMatchObject({ constraint: DB_CONSTRAINTS.playerBlockAlternate });
      await block(true, 'rq-pb-1');
      expect(await refusal(block(true, 'rq-pb-2'))).toMatchObject({ constraint: DB_CONSTRAINTS.playerBlockAlternate });
      expect(await refusal(block(false, 'rq-pb-3'))).toMatchObject({ constraint: DB_CONSTRAINTS.playerUnblockApproved });
      // An approved request, but of another kind, or of another player: refused.
      expect(await refusal(block(false, 'rq-pb-4', 'cr-own'))).toMatchObject({ constraint: DB_CONSTRAINTS.playerUnblockApproved });
      expect(await refusal(block(false, 'rq-pb-5', `cr-unblock-${ALPHA}`))).toMatchObject({ constraint: DB_CONSTRAINTS.playerUnblockApproved });
      expect((await db.pool.query(`SELECT blocked FROM player_block_states WHERE operator_id = $1 AND player_id = 'pb-1'`, [ALPHA])).rows).toEqual([{ blocked: true }]);
    });

    it('at least two active platform super-administrators remain once there are two (D-117)', async () => {
      const admin = async (id: string) => {
        await db.pool.query(`INSERT INTO backoffice_users (id, email, display_name, password_hash, created_by) VALUES ($1, $2, $1, $3, 't')`, [id, `${id}@platform.example`, SCRYPT_PLACEHOLDER]);
        await db.pool.query(`INSERT INTO backoffice_role_assignments (user_id, role, granted_by) VALUES ($1, 'PLATFORM_SUPER_ADMIN', 't')`, [id]);
      };
      await admin('sa-1');
      await admin('sa-2');
      expect(await refusal(db.pool.query(`UPDATE backoffice_users SET disabled_at = clock_timestamp() WHERE id = 'sa-1'`))).toMatchObject({ constraint: DB_CONSTRAINTS.platformSuperAdminsMinimum });
      expect(await refusal(db.pool.query(`UPDATE backoffice_role_assignments SET revoked_at = clock_timestamp(), revoked_by = 'sa-2' WHERE user_id = 'sa-1'`))).toMatchObject({
        constraint: DB_CONSTRAINTS.platformSuperAdminsMinimum,
      });
      await admin('sa-3');
      await db.pool.query(`UPDATE backoffice_users SET disabled_at = clock_timestamp() WHERE id = 'sa-1'`);
      expect(await refusal(db.pool.query(`UPDATE backoffice_users SET disabled_at = NULL WHERE id = 'sa-1'`))).toMatchObject({ code: SQLSTATE.restrictViolation });
      // A role of the platform cannot be given to a user of an operator.
      expect(await refusal(db.pool.query(`INSERT INTO backoffice_role_assignments (user_id, role, granted_by) VALUES ($1, 'RISK', 't')`, [`user-a-${ALPHA}`]))).toMatchObject({
        constraint: DB_CONSTRAINTS.roleAssignmentScopeOfUser,
      });
    });

    it('two valid keys at most per operator, environment and use; never a fingerprint shared with another key', async () => {
      const key = (id: string, operatorId: string, fingerprint: string) =>
        db.pool.query(`INSERT INTO operator_keys (key_id, operator_id, environment, purpose, secret_ref, fingerprint) VALUES ($1, $2, 'PRODUCTION', 'WALLET', $3, $4)`, [
          id,
          operatorId,
          `vault:${id}`,
          fingerprint,
        ]);
      await key('k-1', ALPHA, '0000000000000001');
      await key('k-2', ALPHA, '0000000000000002');
      expect(await refusal(key('k-3', ALPHA, '0000000000000003'))).toMatchObject({ constraint: DB_CONSTRAINTS.operatorKeysTwoValidAtMost });
      expect(await refusal(key('k-4', BETA, '0000000000000001'))).toMatchObject({ constraint: DB_CONSTRAINTS.operatorKeyFingerprint });
      await db.pool.query(`UPDATE operator_keys SET revoked_at = clock_timestamp() WHERE key_id = 'k-1'`);
      await key('k-3', ALPHA, '0000000000000003');
      expect(await refusal(db.pool.query(`UPDATE operator_keys SET revoked_at = NULL WHERE key_id = 'k-1'`))).toMatchObject({ code: SQLSTATE.restrictViolation });
      expect(await refusal(db.pool.query(`INSERT INTO operator_keys (key_id, operator_id, environment, purpose, secret_ref, fingerprint) VALUES ('k-9', $1, 'TEST', 'WALLET', 'not a reference', 'abcdabcdabcdabcd')`, [ALPHA]))).toMatchObject({
        constraint: 'operator_keys_secret_ref_format',
      });
    });
  });

  describe('the chained audit log (D-108)', () => {
    let chain: TestDatabase;
    beforeAll(async () => {
      chain = await createTestDatabase(adminUrl ?? '');
    });
    afterAll(async () => {
      await chain.drop();
    });
    const verify = async (from = 1, to = 1_000_000) => (await chain.pool.query(AUDIT_CHAIN_CHECK_SQL, [from, to])).rows[0] as Record<string, unknown>;
    const lines = async () => (await chain.pool.query<AuditLogLineRow>(AUDIT_LOG_LINES_SQL, [1, 1_000_000])).rows;

    it('chains every line, whoever writes it; the hash the database writes is the one the code computes', async () => {
      await chain.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('minBet', '100', now(), 't')`);
      await chain.pool.query(`INSERT INTO audit_log (actor, action, payload, sequence, previous_hash, hash) VALUES ('t', 'forged', '{"a":"é"}', 99, repeat('1', 64), repeat('2', 64))`);
      await chain.pool.query(
        `INSERT INTO audit_log (actor, action, payload, operator_id, user_id, user_scope, object_type, object_id, before_value, after_value, reason, request_id, client_address)
         VALUES ('u-9', 'CHANGE_REQUEST_APPROVED', '{}', 'demo-xof', 'u-9', 'PLATFORM', 'change_request', 'cr-1', '100', '150', 'pourquoi | pas', 'rq-9', '192.0.2.1')`,
      );
      await Promise.all(Array.from({ length: 10 }, (_, index) => chain.pool.query(`INSERT INTO audit_log (actor, action, payload) VALUES ('t', 'parallel', $1)`, [JSON.stringify({ index })])));
      const written = await lines();
      expect(written.map((line) => Number(line.sequence))).toEqual(Array.from({ length: written.length }, (_, index) => index + 1));
      expect(written[0]?.previous_hash).toBe(DB_AUDIT_CHAIN_GENESIS);
      // The caller cannot choose its place in the chain nor its hash.
      expect(written.find((line) => line.action === 'forged')).toMatchObject({ sequence: '2' });
      for (const line of written) expect(auditLineHash(auditLineFieldsOf(line)), line.sequence).toBe(line.hash);
      expect(firstBrokenAuditLine(written, DB_AUDIT_CHAIN_GENESIS, 1n)).toBeNull();
      expect(await verify()).toEqual({ from_sequence: '1', to_sequence: String(written.length), intact: true, first_broken_sequence: null });
    });

    it('a line modified outside the rights breaks the chain, and the verification says where', async () => {
      // What only a superuser can do: switch the triggers off and rewrite a line.
      const superuser = await chain.pool.connect();
      try {
        await superuser.query(`SET session_replication_role = replica`);
        await superuser.query(`UPDATE audit_log SET payload = '{"key":"minBet","value":1}' WHERE sequence = 2`);
        await superuser.query(`RESET session_replication_role`);
      } finally {
        superuser.release();
      }
      expect(await verify()).toMatchObject({ intact: false, first_broken_sequence: '2' });
      expect(firstBrokenAuditLine(await lines(), DB_AUDIT_CHAIN_GENESIS, 1n)).toBe(2n);
      // A range after the modified line is intact on its own; the range that holds it is not.
      expect(await verify(3, 1_000_000)).toMatchObject({ intact: true });
      expect(await verify(1, 2)).toMatchObject({ intact: false, first_broken_sequence: '2' });
    });

    it('a line removed, or rewritten together with its hash, breaks the chain too', async () => {
      const superuser = await chain.pool.connect();
      try {
        await superuser.query(`SET session_replication_role = replica`);
        await superuser.query(`DELETE FROM audit_log WHERE sequence = 5`);
        // Line 7 rewritten with a hash recomputed: line 8 no longer points to it.
        await superuser.query(
          `UPDATE audit_log SET actor = 'someone-else',
                  hash = audit_log_line_hash(previous_hash, sequence, created_at, 'someone-else', action, payload, operator_id, user_id, user_scope,
                         user_scope_operator_id, object_type, object_id, before_value, after_value, reason, request_id, client_address)
            WHERE sequence = 7`,
        );
        await superuser.query(`RESET session_replication_role`);
      } finally {
        superuser.release();
      }
      expect(await verify(3, 1_000_000)).toMatchObject({ intact: false, first_broken_sequence: '5' });
      expect(await verify(7, 1_000_000)).toMatchObject({ intact: false, first_broken_sequence: '8' });
    });

    it('the back-office can verify the whole chain without reading the lines of another operator', async () => {
      const login = await createTestLogin(adminUrl ?? '', chain, DB_BACKOFFICE_ROLE);
      try {
        const outcome = await inScope(login.pool, 'demo-xof', (client) => client.query(AUDIT_CHAIN_CHECK_SQL, [1, 1_000_000]));
        expect(outcome.rows[0]).toMatchObject({ intact: false, first_broken_sequence: '2' });
        const visible = await inScope(login.pool, 'demo-xof', (client) => client.query(`SELECT DISTINCT operator_id FROM audit_log`));
        expect(visible.rows).toEqual([{ operator_id: 'demo-xof' }]);
      } finally {
        await login.drop();
      }
    });
  });

  describe('the two demonstration operators (BACKOFFICE.md §8.3)', () => {
    it('seed:demo-operators installs demo-eur and its limits in euro cents next to demo-xof; a replay inserts nothing; refused outside development', async () => {
      const demo = await createTestDatabase(adminUrl ?? '');
      try {
        const env = { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated' };
        await expect(seedDemonstrationOperators({ connectionString: demo.connectionString, env: { NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'simulated' } })).rejects.toBeInstanceOf(DevSeedRefusedError);
        expect(await seedDemonstrationGameConfig({ connectionString: demo.connectionString, env })).toBe(16);
        expect(await seedDemonstrationOperators({ connectionString: demo.connectionString, env })).toBe(1 + 7);
        expect(await seedDemonstrationOperators({ connectionString: demo.connectionString, env })).toBe(0);
        // The legacy configuration is untouched: the code written for one operator reads its sixteen keys.
        expect(await seedDemonstrationGameConfig({ connectionString: demo.connectionString, env })).toBe(0);
        expect((await demo.pool.query(`SELECT id, currency FROM operators ORDER BY id`)).rows).toEqual([
          { id: 'demo-eur', currency: 'EUR' },
          { id: 'demo-xof', currency: 'XOF' },
        ]);
        const limits = await demo.pool.query<{ operator_id: string; key: string; value: unknown }>(
          `SELECT operator_id, key, value FROM game_config WHERE key IN ('minBet', 'maxBet', 'maxRoundExposure') ORDER BY operator_id, key`,
        );
        expect(limits.rows).toEqual([
          { operator_id: 'demo-eur', key: 'maxBet', value: 15_000 },
          { operator_id: 'demo-eur', key: 'maxRoundExposure', value: 7_500_000 },
          { operator_id: 'demo-eur', key: 'minBet', value: 10 },
          { operator_id: 'demo-xof', key: 'maxBet', value: 100_000 },
          { operator_id: 'demo-xof', key: 'maxRoundExposure', value: 50_000_000 },
          { operator_id: 'demo-xof', key: 'minBet', value: 100 },
        ]);
      } finally {
        await demo.drop();
      }
    });
  });
});
