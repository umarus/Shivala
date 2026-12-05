import { cp, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { applyMigrations, MIGRATIONS_DIRECTORY } from './migrator.js';
import { DATABASE_SESSION_FACTS_SQL, GAME_CONFIG_ROWS_SQL, RECORD_NOTICE_VERDICT_SQL } from './queries.js';
import { DB_CONSTRAINTS, DB_NOTICE_BOUND_CONFIG_KEYS, DB_NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY, DB_NOTICE_VERDICT_REASONS, DB_ROLES, DB_TABLE_NAMES } from './schema.js';
import type { TestDatabase, TestLogin } from './test-database.js';
import {
  cashTestBet,
  createTestDatabase,
  createTestLogin,
  insertTestBet,
  insertTestRound,
  insertTestWalletTx,
  readIntegrationDatabaseUrl,
  refusal,
  setTestBetStatus,
  SQLSTATE,
  startTestRound,
  submitTestBet,
} from './test-database.js';

// Integration: needs PostgreSQL (DATABASE_URL). Skipped without it; never part of `npm test`.
// Migration 0010 (J2-M5): cap of four pending changes, trace of every insertion, verdicts of
// the notice, and the four roles of D-075 — what each one CANNOT do is tried for real, with a
// login that is a member of that role and of nothing else.
const adminUrl = readIntegrationDatabaseUrl();

const announce = (db: Pick<pg.Pool, 'query'>, key: string, value: unknown, offset: string, changedBy = 'test') =>
  db.query<{ id: string }>(
    `INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ($1, $2::jsonb, clock_timestamp() + $3::interval, $4) RETURNING id`,
    [key, JSON.stringify(value), offset, changedBy],
  );

describe.skipIf(adminUrl === undefined)('game_config: at most four pending changes per bound key (0010, D-071, EC-46 a)', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase(adminUrl ?? '');
  });
  afterAll(async () => {
    await db.drop();
  });

  it.each(DB_NOTICE_BOUND_CONFIG_KEYS)('%s: four pending changes are accepted, the fifth is refused by the database, the first row does not count', async (key) => {
    await announce(db.pool, key, 1_000, '0 seconds');
    for (let index = 1; index <= DB_NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY; index += 1) {
      await announce(db.pool, key, 1_000 + index, `${String(24 + index)} hours`);
    }
    const fifth = await refusal(announce(db.pool, key, 2_000, '40 hours'));
    expect(fifth).toMatchObject({ code: SQLSTATE.checkViolation, constraint: DB_CONSTRAINTS.gameConfigPendingChangesCap });
    // Whatever its date: before, between or after the four pending ones.
    expect(await refusal(announce(db.pool, key, 2_000, '24 hours 30 minutes'))).toMatchObject({ constraint: DB_CONSTRAINTS.gameConfigPendingChangesCap });
    const { rows } = await db.pool.query(`SELECT count(*)::int AS n FROM game_config WHERE key = $1`, [key]);
    expect(rows).toEqual([{ n: 5 }]);
  });

  it('counts the changes that are PENDING only: a key whose changes are in force accepts new ones', async () => {
    const scratch = await createTestDatabase(adminUrl ?? '');
    try {
      await announce(scratch.pool, 'maxBet', 1_000, '0 seconds');
      // Four changes already in force: written with the guard switched off, by the owner of the
      // database, because 24 hours cannot be waited for. The rule under test is the count.
      await scratch.pool.query('ALTER TABLE game_config DISABLE TRIGGER game_config_guard_insert');
      await scratch.pool.query('ALTER TABLE game_config DISABLE TRIGGER game_config_prompt_commit');
      for (let index = 1; index <= 4; index += 1) {
        await scratch.pool.query(
          `INSERT INTO game_config (key, value, valid_from, changed_by, created_at) VALUES ('maxBet', $1::jsonb, clock_timestamp() - $2::interval, 'test', clock_timestamp() - interval '30 days')`,
          [String(1_000 + index), `${String(index)} hours`],
        );
      }
      await scratch.pool.query('ALTER TABLE game_config ENABLE TRIGGER game_config_guard_insert');
      await scratch.pool.query('ALTER TABLE game_config ENABLE TRIGGER game_config_prompt_commit');
      for (let index = 1; index <= 4; index += 1) {
        await announce(scratch.pool, 'maxBet', 2_000 + index, `${String(24 + index)} hours`);
      }
      expect(await refusal(announce(scratch.pool, 'maxBet', 3_000, '48 hours'))).toMatchObject({ constraint: DB_CONSTRAINTS.gameConfigPendingChangesCap });
    } finally {
      await scratch.drop();
    }
  });

  it('holds under concurrency: of six simultaneous announcements on a key with three pending changes, exactly one is accepted', async () => {
    const scratch = await createTestDatabase(adminUrl ?? '');
    try {
      await announce(scratch.pool, 'maxPayoutPerBet', 5_000_000, '0 seconds');
      for (let index = 1; index <= 3; index += 1) await announce(scratch.pool, 'maxPayoutPerBet', 5_000_000 + index, `${String(24 + index)} hours`);
      const results = await Promise.allSettled(Array.from({ length: 6 }, (_, index) => announce(scratch.pool, 'maxPayoutPerBet', 6_000_000 + index, `${String(30 + index)} hours`)));
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      for (const result of results) {
        if (result.status === 'rejected') expect(result.reason).toMatchObject({ constraint: DB_CONSTRAINTS.gameConfigPendingChangesCap });
      }
    } finally {
      await scratch.drop();
    }
  });

  it('leaves the keys without notice free of any cap', async () => {
    await announce(db.pool, 'minBet', 100, '0 seconds');
    for (let index = 1; index <= 6; index += 1) await announce(db.pool, 'minBet', 100 + index, `${String(index)} days`);
  });

  it('cuts valid_from to the millisecond before the notice is checked: the stored instant is the published one', async () => {
    const { rows } = await db.pool.query<{ exact: boolean; notice_ok: boolean }>(
      `INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('syncIntervalMs', '1000', '2031-05-06T07:08:09.123456Z', 'test')
       RETURNING valid_from = '2031-05-06T07:08:09.123Z'::timestamptz AS exact, true AS notice_ok`,
    );
    expect(rows).toEqual([{ exact: true, notice_ok: true }]);
  });

  it('traces every insertion in audit_log, by the database itself: key, value, the two instants, who (D-069)', async () => {
    const scratch = await createTestDatabase(adminUrl ?? '');
    try {
      const first = await announce(scratch.pool, 'maxBet', 100_000, '0 seconds', 'ops: initial value');
      const change = await announce(scratch.pool, 'maxBet', 150_000, '30 hours', 'ops: ticket 42');
      const { rows } = await scratch.pool.query<{ actor: string; payload: Record<string, unknown> }>(`SELECT actor, payload FROM audit_log WHERE action = 'game_config.inserted' ORDER BY id`);
      expect(rows.map((row) => row.actor)).toEqual(['ops: initial value', 'ops: ticket 42']);
      expect(rows[0]?.payload).toMatchObject({ configId: Number(first.rows[0]?.id), key: 'maxBet', value: 100_000, firstOfKey: true });
      expect(rows[1]?.payload).toMatchObject({ configId: Number(change.rows[0]?.id), key: 'maxBet', value: 150_000, firstOfKey: false });
      const payload = rows[1]?.payload ?? {};
      expect(Number(payload['effectiveAtMs']) - Number(payload['announcedAtMs'])).toBeGreaterThanOrEqual(86_400_000);
      expect(typeof payload['sessionUser']).toBe('string');
      // A refused insertion leaves nothing: neither the row nor its trace.
      await refusal(announce(scratch.pool, 'maxBet', 1, '1 hour'));
      expect((await scratch.pool.query(`SELECT count(*)::int AS n FROM audit_log`)).rows).toEqual([{ n: 2 }]);
    } finally {
      await scratch.drop();
    }
  });
});

describe.skipIf(adminUrl === undefined)('game_config_notice_verdicts: the verdict of the re-check, given once (0010, D-072)', () => {
  let db: TestDatabase;
  let firstId: number;
  let changeId: number;
  let shortNoticeId: number;
  let unboundId: number;

  const record = (configId: number, verdict: string, reason: string, target: Pick<pg.Pool, 'query'> = db.pool) =>
    target.query(RECORD_NOTICE_VERDICT_SQL, [configId, verdict, reason, Date.now(), 'bets-service']);

  beforeAll(async () => {
    db = await createTestDatabase(adminUrl ?? '');
    firstId = Number((await announce(db.pool, 'maxBet', 100_000, '0 seconds')).rows[0]?.id);
    changeId = Number((await announce(db.pool, 'maxBet', 120_000, '25 hours')).rows[0]?.id);
    unboundId = Number((await announce(db.pool, 'minBet', 100, '0 seconds')).rows[0]?.id);
    await announce(db.pool, 'minBet', 200, '1 hour');
    // A change that leaves one hour only: the guard is bypassed by the owner of the database.
    await db.pool.query('ALTER TABLE game_config DISABLE TRIGGER game_config_guard_insert');
    shortNoticeId = Number(
      (await db.pool.query<{ id: string }>(`INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('maxBet', '5', clock_timestamp() + interval '1 hour', 'bypass') RETURNING id`)).rows[0]?.id,
    );
    await db.pool.query('ALTER TABLE game_config ENABLE TRIGGER game_config_guard_insert');
  });
  afterAll(async () => {
    await db.drop();
  });

  it('reads every row with its commit instant: the server tracks commit timestamps', async () => {
    const { rows } = await db.pool.query<{ id: string; created_at_ms: string; committed_at_ms: string | null; verdict: string | null }>(GAME_CONFIG_ROWS_SQL);
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row.verdict).toBeNull();
      expect(row.committed_at_ms).not.toBeNull();
      expect(Math.abs(Number(row.committed_at_ms) - Number(row.created_at_ms))).toBeLessThan(5_000);
    }
  });

  it('never records as ACCEPTED a change that leaves less than 24 hours', async () => {
    expect(await refusal(record(shortNoticeId, 'ACCEPTED', 'NOTICE_RESPECTED'))).toMatchObject({ code: SQLSTATE.checkViolation, constraint: DB_CONSTRAINTS.noticeVerdictAcceptsFullNotice });
    expect((await record(shortNoticeId, 'REJECTED', 'NOTICE_TOO_SHORT')).rowCount).toBe(1);
  });

  it('accepts a verdict for a change of a bound key only: neither the first row of a key nor a key without notice', async () => {
    expect(await refusal(record(firstId, 'ACCEPTED', 'NOTICE_RESPECTED'))).toMatchObject({ constraint: DB_CONSTRAINTS.noticeVerdictOfBoundChange });
    expect(await refusal(record(unboundId, 'ACCEPTED', 'NOTICE_RESPECTED'))).toMatchObject({ constraint: DB_CONSTRAINTS.noticeVerdictOfBoundChange });
    expect(await refusal(record(999_999, 'ACCEPTED', 'NOTICE_RESPECTED'))).toMatchObject({ code: SQLSTATE.foreignKeyViolation });
  });

  it('is given once: the second verdict of a change changes nothing, and a verdict is neither edited nor removed', async () => {
    expect((await record(changeId, 'ACCEPTED', 'NOTICE_RESPECTED')).rowCount).toBe(1);
    // REPLAY, and a replica that judged differently: the first verdict stands.
    expect((await record(changeId, 'ACCEPTED', 'NOTICE_RESPECTED')).rowCount).toBe(0);
    expect((await record(changeId, 'REJECTED', 'COMMITTED_TOO_LATE')).rowCount).toBe(0);
    expect(await refusal(db.pool.query(`INSERT INTO game_config_notice_verdicts (config_id, verdict, reason, recorded_by) VALUES ($1, 'REJECTED', 'COMMITTED_TOO_LATE', 'x')`, [changeId]))).toMatchObject({
      constraint: DB_CONSTRAINTS.noticeVerdictOnce,
    });
    expect(await refusal(db.pool.query(`UPDATE game_config_notice_verdicts SET verdict = 'REJECTED', reason = 'COMMITTED_TOO_LATE'`))).toMatchObject({ code: SQLSTATE.restrictViolation });
    expect(await refusal(db.pool.query(`DELETE FROM game_config_notice_verdicts`))).toMatchObject({ code: SQLSTATE.restrictViolation });
    expect(await refusal(db.pool.query(`TRUNCATE game_config_notice_verdicts`))).toMatchObject({ code: SQLSTATE.restrictViolation });
    const { rows } = await db.pool.query(`SELECT config_id::int AS id, verdict, reason FROM game_config_notice_verdicts ORDER BY config_id`);
    expect(rows).toEqual([
      { id: changeId, verdict: 'ACCEPTED', reason: 'NOTICE_RESPECTED' },
      { id: shortNoticeId, verdict: 'REJECTED', reason: 'NOTICE_TOO_SHORT' },
    ]);
  });

  it('refuses a reason that does not belong to the verdict, and traces every verdict in audit_log', async () => {
    for (const [verdict, reasons] of Object.entries(DB_NOTICE_VERDICT_REASONS)) {
      const other = verdict === 'ACCEPTED' ? DB_NOTICE_VERDICT_REASONS.REJECTED[0] : DB_NOTICE_VERDICT_REASONS.ACCEPTED[0];
      expect(reasons.length).toBeGreaterThan(0);
      expect(await refusal(db.pool.query(`INSERT INTO game_config_notice_verdicts (config_id, verdict, reason, recorded_by) VALUES ($1, $2, $3, 'x')`, [changeId, verdict, other]))).toMatchObject({
        code: SQLSTATE.checkViolation,
      });
    }
    const { rows } = await db.pool.query<{ payload: Record<string, unknown> }>(`SELECT payload FROM audit_log WHERE action = 'game_config.notice_verdict' ORDER BY id`);
    expect(rows.map((row) => [row.payload['configId'], row.payload['verdict'], row.payload['reason']])).toEqual([
      [shortNoticeId, 'REJECTED', 'NOTICE_TOO_SHORT'],
      [changeId, 'ACCEPTED', 'NOTICE_RESPECTED'],
    ]);
  });
});

describe.skipIf(adminUrl === undefined)('roles of D-075: what each role can and CANNOT do, tried with a real login (0010)', () => {
  let db: TestDatabase;
  let bets: TestLogin;
  let config: TestLogin;
  let readonly: TestLogin;
  let owner: TestLogin;

  const denied = async (statement: Promise<unknown>) => (await refusal(statement)).code;

  beforeAll(async () => {
    db = await createTestDatabase(adminUrl ?? '');
    const login = (role: string) => createTestLogin(adminUrl ?? '', db, role);
    [bets, config, readonly, owner] = await Promise.all([login(DB_ROLES.bets), login(DB_ROLES.config), login(DB_ROLES.readonly), login(DB_ROLES.owner)]);
    // A finished bet with its money rows, written the way the service writes them.
    await insertTestRound(db.pool, { index: 1 });
    await insertTestBet(db.pool, { id: 'bet-past', roundId: 'r-1', amount: 500 });
    await submitTestBet(db.pool, 'bet-past');
    await announce(db.pool, 'maxBet', 100_000, '0 seconds');
  });
  afterAll(async () => {
    await Promise.all([bets, config, readonly, owner].map((login) => login.drop()));
    await db.drop();
  });

  it('creates four group roles that cannot log in and hold no server-wide power; shivala_owner owns every table', async () => {
    const { rows } = await db.pool.query(
      `SELECT rolname, rolcanlogin OR rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication AS powerful
         FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname`,
      [Object.values(DB_ROLES)],
    );
    expect(rows).toEqual([
      { rolname: 'shivala_bets', powerful: false },
      { rolname: 'shivala_config', powerful: false },
      { rolname: 'shivala_owner', powerful: false },
      { rolname: 'shivala_readonly', powerful: false },
    ]);
    const owners = await db.pool.query<{ tablename: string; tableowner: string }>(`SELECT tablename, tableowner FROM pg_tables WHERE schemaname = 'public'`);
    expect(owners.rows.length).toBe(DB_TABLE_NAMES.length + 1);
    expect(new Set(owners.rows.map((row) => row.tableowner))).toEqual(new Set(['shivala_owner']));
    const functions = await db.pool.query<{ owner: string }>(`SELECT DISTINCT pg_get_userbyid(proowner) AS owner FROM pg_proc WHERE pronamespace = 'public'::regnamespace`);
    expect(functions.rows).toEqual([{ owner: 'shivala_owner' }]);
  });

  it('fixes the search path of every SECURITY DEFINER function', async () => {
    const { rows } = await db.pool.query<{ proname: string; proconfig: string[] | null }>(`SELECT proname, proconfig FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosecdef ORDER BY proname`);
    // 0012 and 0013 (J6-M1) add those of the multi-operator schema and of the back-office.
    expect(rows.map((row) => row.proname)).toEqual([
      'audit_log_guard_insert',
      'audit_log_verify_chain',
      'backoffice_check_super_admins',
      'backoffice_role_assignments_guard',
      'backoffice_user_credentials',
      'backoffice_user_credentials_by_id',
      'bets_after_write',
      'bets_guard_operator_insert',
      'bets_record_player',
      'change_request_decisions_guard_insert',
      'engine_events_applied_advance_cursor',
      'game_config_notice_verdicts_trace',
      'game_config_trace',
      'game_state_events_guard_insert',
      'operator_keys_guard',
      'player_blocks_guard_insert',
      'refused_credit_payouts_trace',
      'rounds_create_exposure',
      'shivala_fill_operator_currency',
      'wallet_tx_after_write',
      'wallet_tx_guard_operator_insert',
      'wallet_tx_record_refused_credit',
    ]);
    for (const row of rows) expect(row.proconfig, row.proname).toEqual(['search_path=public, pg_temp']);
  });

  describe('shivala_bets (the bets service)', () => {
    it('does the work of the service: round, bet, debit, mark, and the tables written by trigger are fed', async () => {
      await insertTestRound(bets.pool, { index: 2 });
      await insertTestBet(bets.pool, { id: 'bet-live', roundId: 'r-2', amount: 700 });
      await submitTestBet(bets.pool, 'bet-live');
      await bets.pool.query(`INSERT INTO audit_log (actor, action, payload) VALUES ('bets-service', 'test.trace', '{}')`);
      const { rows } = await bets.pool.query(
        `SELECT (SELECT exposure::int FROM round_exposure WHERE round_id = 'r-2') AS exposure,
                (SELECT count(*)::int FROM bet_status_history WHERE bet_id = 'bet-live') AS bet_history,
                (SELECT count(*)::int FROM wallet_tx_history WHERE tx_id = 'bet-live:debit') AS tx_history`,
      );
      expect(rows).toEqual([{ exposure: 3_500, bet_history: 1, tx_history: 2 }]);
      const facts = (await bets.pool.query(DATABASE_SESSION_FACTS_SQL)).rows[0];
      expect(facts).toMatchObject({ superuser: false, owns_tables: false, excessive_rights: false, tracks_commit_timestamps: true, session_user_name: bets.name });
    });

    it('reads the ledger of the migrations — its process verifies the schema before it serves (0011) — and CANNOT write it', async () => {
      const { rows } = await bets.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM migrations`);
      expect(rows[0]?.n).toBeGreaterThanOrEqual(12);
      expect(await denied(bets.pool.query(`INSERT INTO migrations (id, name, hash) VALUES (9999, 'forged', 'forged')`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`UPDATE migrations SET hash = 'forged'`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`DELETE FROM migrations`))).toBe(SQLSTATE.insufficientPrivilege);
    });

    it('CANNOT disable or drop a trigger, nor switch triggers off for its session: refused by the rights', async () => {
      for (const table of ['wallet_tx', 'bets', 'rounds', 'game_config', 'audit_log', 'engine_event_cursor']) {
        expect(await denied(bets.pool.query(`ALTER TABLE ${table} DISABLE TRIGGER ALL`)), table).toBe(SQLSTATE.insufficientPrivilege);
        expect(await denied(bets.pool.query(`ALTER TABLE ${table} DISABLE TRIGGER USER`)), table).toBe(SQLSTATE.insufficientPrivilege);
      }
      expect(await denied(bets.pool.query(`ALTER TABLE wallet_tx DISABLE TRIGGER wallet_tx_guard_update`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`DROP TRIGGER wallet_tx_guard_update ON wallet_tx`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`SET session_replication_role = replica`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`CREATE OR REPLACE FUNCTION wallet_tx_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`ALTER FUNCTION wallet_tx_guard_update() OWNER TO ${bets.name}`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`SET ROLE shivala_owner`))).toBe(SQLSTATE.insufficientPrivilege);
    });

    it('CANNOT delete or truncate anything: refused by the rights, on every table', async () => {
      for (const table of [...DB_TABLE_NAMES, 'migrations']) {
        expect(await denied(bets.pool.query(`DELETE FROM ${table}`)), table).toBe(SQLSTATE.insufficientPrivilege);
        expect(await denied(bets.pool.query(`TRUNCATE ${table} CASCADE`)), table).toBe(SQLSTATE.insufficientPrivilege);
      }
    });

    it('CANNOT rewrite a past money row: amount, owner and identifiers by the rights, a settled status by the trigger it cannot disable', async () => {
      expect(await denied(bets.pool.query(`UPDATE wallet_tx SET amount = 1 WHERE tx_id = 'bet-past:debit'`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`UPDATE wallet_tx SET bet_id = 'bet-live' WHERE tx_id = 'bet-past:debit'`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`UPDATE wallet_tx SET type = 'CREDIT' WHERE tx_id = 'bet-past:debit'`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`UPDATE bets SET amount = 1 WHERE id = 'bet-past'`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`UPDATE bets SET player_id = 'someone-else' WHERE id = 'bet-past'`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`UPDATE rounds SET seed_hash = repeat('0', 64) WHERE id = 'r-1'`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`UPDATE rounds SET config = '{}' WHERE id = 'r-1'`))).toBe(SQLSTATE.insufficientPrivilege);
      // The status of a movement is a column the service writes; a final status never changes (trigger of 0004).
      expect(await denied(bets.pool.query(`UPDATE wallet_tx SET status = 'REFUSED' WHERE tx_id = 'bet-past:debit'`))).toBe(SQLSTATE.restrictViolation);
      expect(await denied(bets.pool.query(`UPDATE wallet_tx SET status = 'PENDING' WHERE tx_id = 'bet-past:debit'`))).toBe(SQLSTATE.restrictViolation);
      const { rows } = await db.pool.query(`SELECT amount::int AS amount, status FROM wallet_tx WHERE tx_id = 'bet-past:debit'`);
      expect(rows).toEqual([{ amount: 500, status: 'SUCCEEDED' }]);
    });

    it('CANNOT write the tables kept by trigger, the history, the configuration, nor create anything', async () => {
      expect(await denied(bets.pool.query(`UPDATE round_exposure SET exposure = 0`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`INSERT INTO bet_status_history (bet_id, from_status, to_status, status_trigger) VALUES ('bet-past', NULL, 'PENDING', NULL)`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`INSERT INTO wallet_tx_history (tx_id, from_status, to_status, attempts) VALUES ('bet-past:debit', NULL, 'PENDING', 0)`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`UPDATE engine_event_cursor SET last_seq = 99`))).toBe(SQLSTATE.insufficientPrivilege);
      // The one column it may name on the cursor (to lock the row) does not let it move the cursor.
      expect(await denied(bets.pool.query(`UPDATE engine_event_cursor SET updated_at = now()`))).toBe(SQLSTATE.restrictViolation);
      expect(await denied(announce(bets.pool, 'maxBet', 1, '25 hours'))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`UPDATE audit_log SET actor = 'nobody'`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`UPDATE engine_events_applied SET event_id = 'x'`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`CREATE TABLE scratch_of_the_service (id int)`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`ALTER TABLE wallet_tx OWNER TO ${bets.name}`))).toBe(SQLSTATE.insufficientPrivilege);
      // A GRANT by a role that holds no grant option is not an error for PostgreSQL: it grants nothing.
      await bets.pool.query(`GRANT DELETE ON wallet_tx TO PUBLIC`);
      expect(await denied(bets.pool.query(`DELETE FROM wallet_tx`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(readonly.pool.query(`DELETE FROM wallet_tx`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`DROP TABLE wallet_tx CASCADE`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(bets.pool.query(`SELECT shivala_adopt_schema_objects()`))).toBe(SQLSTATE.insufficientPrivilege);
    });
  });

  describe('shivala_config (controlled insertion of the configuration)', () => {
    it('announces a change under the notice of the database, and CANNOT judge it, shorten it, edit it or reach the money tables', async () => {
      const inserted = await announce(config.pool, 'maxBet', 150_000, '25 hours', 'ops: ticket 7');
      const changeId = Number(inserted.rows[0]?.id);
      expect(await denied(announce(config.pool, 'maxBet', 1, '1 hour'))).toBe(SQLSTATE.checkViolation);
      expect(await denied(config.pool.query(RECORD_NOTICE_VERDICT_SQL, [changeId, 'ACCEPTED', 'NOTICE_RESPECTED', null, 'ops']))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(config.pool.query(`ALTER TABLE game_config DISABLE TRIGGER game_config_guard_insert`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(config.pool.query(`UPDATE game_config SET valid_from = now()`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(config.pool.query(`DELETE FROM game_config`))).toBe(SQLSTATE.insufficientPrivilege);
      for (const table of ['bets', 'wallet_tx', 'rounds']) {
        expect(await denied(config.pool.query(`SELECT 1 FROM ${table}`)), table).toBe(SQLSTATE.insufficientPrivilege);
        expect(await denied(config.pool.query(`DELETE FROM ${table}`)), table).toBe(SQLSTATE.insufficientPrivilege);
      }
      // The trace of its insertion names the login that made it.
      const { rows } = await db.pool.query<{ payload: Record<string, unknown> }>(`SELECT payload FROM audit_log WHERE action = 'game_config.inserted' AND actor = 'ops: ticket 7'`);
      expect(rows.map((row) => row.payload['sessionUser'])).toEqual([config.name]);
    });
  });

  describe('a gain whose credit is refused, across the roles (D-066)', () => {
    it('the service records the refusal (the state is fed by a trigger it could not write itself), the config role records the payment once', async () => {
      await insertTestRound(bets.pool, { index: 3 });
      await insertTestBet(bets.pool, { id: 'bet-won', roundId: 'r-3', amount: 1_000 });
      await setTestBetStatus(bets.pool, 'bet-won', 'ACTIVE', 'ENGINE_REGISTERED');
      await startTestRound(bets.pool, 'r-3');
      await cashTestBet(bets.pool, 'bet-won', 150, 1_500);
      await insertTestWalletTx(bets.pool, 'bet-won', 'CREDIT', 1_500);
      await bets.pool.query(`UPDATE wallet_tx SET status = 'REFUSED', attempts = 1, wallet_code = 'DEBIT_NOT_FOUND' WHERE tx_id = 'bet-won:credit'`);
      expect(await denied(bets.pool.query(`INSERT INTO refused_credits (tx_id, bet_id, round_id, player_id, amount, wallet_refusal_code, refused_at, payout_due_at) VALUES ('x:credit', 'x', 'r-3', 'p', 1, 'X', now(), now() + interval '24 hours')`))).toBe(SQLSTATE.insufficientPrivilege);

      // The person who records payments sees what is owed, and nothing of the bets themselves.
      const owed = await config.pool.query(`SELECT r.tx_id, r.amount::int AS amount FROM refused_credits r LEFT JOIN refused_credit_payouts p ON p.tx_id = r.tx_id WHERE p.tx_id IS NULL`);
      expect(owed.rows).toEqual([{ tx_id: 'bet-won:credit', amount: 1_500 }]);
      await config.pool.query(`INSERT INTO refused_credit_payouts (tx_id, paid_by, payment_reference) VALUES ('bet-won:credit', 'customer service: test', 'REF-TEST-0001')`);
      // REPLAY: the same payment recorded again is refused; nothing else changed.
      expect(await refusal(config.pool.query(`INSERT INTO refused_credit_payouts (tx_id, paid_by, payment_reference) VALUES ('bet-won:credit', 'customer service: test', 'REF-TEST-0002')`))).toMatchObject({
        constraint: DB_CONSTRAINTS.refusedCreditPayout,
      });
      expect(await denied(config.pool.query(`UPDATE refused_credit_payouts SET payment_reference = 'x'`))).toBe(SQLSTATE.insufficientPrivilege);
      const trace = await db.pool.query(`SELECT actor FROM audit_log WHERE action = 'refused_credit.payout_recorded'`);
      expect(trace.rows).toEqual([{ actor: 'customer service: test' }]);
      expect((await db.pool.query(`SELECT status, payout::int AS payout FROM bets WHERE id = 'bet-won'`)).rows).toEqual([{ status: 'CASHED', payout: 1_500 }]);
    });
  });

  describe('shivala_readonly (reconciliation, reports)', () => {
    it('reads every table and writes none', async () => {
      for (const table of DB_TABLE_NAMES) {
        await readonly.pool.query(`SELECT 1 FROM ${table} LIMIT 1`);
        expect(await denied(readonly.pool.query(`DELETE FROM ${table}`)), table).toBe(SQLSTATE.insufficientPrivilege);
      }
      expect(await denied(readonly.pool.query(`INSERT INTO audit_log (actor, action, payload) VALUES ('x', 'x', '{}')`))).toBe(SQLSTATE.insufficientPrivilege);
      expect(await denied(readonly.pool.query(`UPDATE wallet_tx SET attempts = attempts + 1`))).toBe(SQLSTATE.insufficientPrivilege);
    });
  });

  describe('shivala_owner (migrations only)', () => {
    it('runs a later migration as the owner role: the new table belongs to shivala_owner, not to the login, and is closed to PUBLIC', async () => {
      const directory = await mkdtemp(join(tmpdir(), 'shivala-migrations-'));
      try {
        await cp(MIGRATIONS_DIRECTORY, directory, { recursive: true });
        // The number after the last migration of the repository.
        const next = String(Math.max(...(await readdir(MIGRATIONS_DIRECTORY)).map((name) => Number(name.slice(0, 4)))) + 1).padStart(4, '0');
        await writeFile(join(directory, `${next}_scratch-table-of-the-test.sql`), 'CREATE TABLE scratch_of_a_later_migration (id bigint PRIMARY KEY);\n');
        const applied = await applyMigrations({ connectionString: owner.connectionString, directory });
        expect(applied.map((migration) => migration.fileName)).toEqual([`${next}_scratch-table-of-the-test.sql`]);
        const { rows } = await db.pool.query(`SELECT tableowner FROM pg_tables WHERE tablename = 'scratch_of_a_later_migration'`);
        expect(rows).toEqual([{ tableowner: 'shivala_owner' }]);
        // The readonly role reads it at once (granted by the adoption); the service has no right until a migration grants one.
        await readonly.pool.query('SELECT 1 FROM scratch_of_a_later_migration');
        expect(await denied(bets.pool.query('SELECT 1 FROM scratch_of_a_later_migration'))).toBe(SQLSTATE.insufficientPrivilege);
        // A service login cannot run the migrations.
        await expect(applyMigrations({ connectionString: bets.connectionString, directory })).rejects.toThrow();
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    });

    it('is recognised by a service as a session that must not serve: it owns the tables', async () => {
      expect((await owner.pool.query(DATABASE_SESSION_FACTS_SQL)).rows[0]).toMatchObject({ superuser: false, owns_tables: true, excessive_rights: true });
      expect((await db.pool.query(DATABASE_SESSION_FACTS_SQL)).rows[0]).toMatchObject({ superuser: true });
    });
  });
});
