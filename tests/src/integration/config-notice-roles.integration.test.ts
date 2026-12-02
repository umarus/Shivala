import { randomBytes } from 'node:crypto';

import { NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY } from '@shivala/protocol';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requireEnv } from './bench.js';

/**
 * J3-S0 (2026-12-02) — independent verification of J2-M5, delivered after the tester's pass of
 * milestone 2 and so far proved by its author alone (D-085, D-089): the 24-hour notice on the
 * five bound keys and the cap of four pending changes AT THE LEVEL OF THE DATABASE (EC-46 a),
 * and the rights of the group roles of D-075 as a LOGIN that is only a member of them.
 *
 * Nothing here imports the helpers of `db/` nor of the bets service: plain SQL, on a clone of
 * the migrated database of this test file, under three connections — the super-user of the
 * bench (to set up and to observe), a login member of `shivala_config` (who announces a
 * change) and a login member of `shivala_bets` (the bets service).
 *
 * NOT covered here (stays in J3-S1): the re-check of the notice by the bets service itself
 * (commit instant, verdict given once, late announcement), which needs its configuration service.
 */

const BOUND_KEYS = ['houseEdgeBps', 'maxMultiplierCents', 'maxPayoutPerBet', 'maxBet', 'maxRoundExposure'] as const;
const VALUES: Readonly<Record<(typeof BOUND_KEYS)[number], readonly number[]>> = {
  houseEdgeBps: [300, 310, 320, 330, 340, 350, 360, 370, 380, 390],
  maxMultiplierCents: [100_000, 100_100, 100_200, 100_300, 100_400, 100_500, 100_600, 100_700, 100_800, 100_900],
  maxPayoutPerBet: [5_000_000, 5_000_100, 5_000_200, 5_000_300, 5_000_400, 5_000_500, 5_000_600, 5_000_700, 5_000_800, 5_000_900],
  maxBet: [100_000, 100_100, 100_200, 100_300, 100_400, 100_500, 100_600, 100_700, 100_800, 100_900],
  maxRoundExposure: [50_000_000, 50_000_100, 50_000_200, 50_000_300, 50_000_400, 50_000_500, 50_000_600, 50_000_700, 50_000_800, 50_000_900],
};

interface Refusal {
  readonly code: string | undefined;
  readonly constraint: string | undefined;
}

/** `null` when the statement succeeded; otherwise the SQLSTATE and the constraint the database named. */
async function refusalOf(statement: Promise<unknown>): Promise<Refusal | null> {
  try {
    await statement;
    return null;
  } catch (error) {
    const failure = error as { code?: string; constraint?: string };
    return { code: failure.code, constraint: failure.constraint };
  }
}

describe('J3-S0 — J2-M5 verified by the tester: notice, cap of pending changes and role rights, in the database', () => {
  const name = `shivala_it_s0_${randomBytes(8).toString('hex')}`;
  const logins: string[] = [];
  let admin: pg.Pool;
  let config: pg.Pool;
  let bets: pg.Pool;

  const adminQuery = async (sql: string): Promise<void> => {
    const client = new pg.Client({ connectionString: process.env['INTEGRATION_ADMIN_DATABASE_URL'] ?? requireEnv('DATABASE_URL') });
    await client.connect();
    try {
      await client.query(sql);
    } finally {
      await client.end();
    }
  };
  const poolAs = async (groupRole: string): Promise<pg.Pool> => {
    const login = `s0_${groupRole.replace('shivala_', '')}_${randomBytes(5).toString('hex')}`;
    const password = randomBytes(12).toString('hex');
    await adminQuery(`CREATE ROLE "${login}" LOGIN PASSWORD '${password}' IN ROLE ${groupRole}`);
    logins.push(login);
    const url = new URL(requireEnv('DATABASE_URL'));
    url.pathname = `/${name}`;
    url.username = login;
    url.password = password;
    const pool = new pg.Pool({ connectionString: url.toString(), max: 10 });
    pool.on('error', () => undefined);
    return pool;
  };
  const announce = (pool: pg.Pool, key: string, value: number, delay: string, extra = ''): Promise<unknown> =>
    pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by${extra === '' ? '' : ', created_at'}) VALUES ($1, $2::jsonb, clock_timestamp() + $3::interval, 'j3-s0'${extra === '' ? '' : `, ${extra}`})`, [key, JSON.stringify(value), delay]);

  beforeAll(async () => {
    // Read here, not when the file is collected: the migrated database of this file exists only now.
    const template = decodeURIComponent(new URL(requireEnv('DATABASE_URL')).pathname.slice(1));
    if (!/^[a-z0-9_]{1,63}$/.test(template)) {
      throw new Error('unexpected name of the test database');
    }
    await adminQuery(`CREATE DATABASE "${name}" TEMPLATE "${template}"`);
    const url = new URL(requireEnv('DATABASE_URL'));
    url.pathname = `/${name}`;
    admin = new pg.Pool({ connectionString: url.toString(), max: 2 });
    admin.on('error', () => undefined);
    config = await poolAs('shivala_config');
    bets = await poolAs('shivala_bets');
  }, 60_000);

  afterAll(async () => {
    await Promise.all([admin, config, bets].map((pool) => pool?.end().catch(() => undefined)));
    await adminQuery(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    for (const login of logins) {
      await adminQuery(`DROP ROLE IF EXISTS "${login}"`).catch(() => undefined);
    }
  }, 60_000);

  it('the two logins are what they claim: neither super-user nor owner, members of one group role each', async () => {
    for (const [pool, group] of [[config, 'shivala_config'], [bets, 'shivala_bets']] as const) {
      const who = (await pool.query<{ superuser: boolean; member: boolean; owner: boolean; other: boolean }>(
        `SELECT (SELECT rolsuper FROM pg_roles WHERE rolname = session_user) AS superuser,
                pg_has_role(session_user, $1, 'MEMBER') AS member,
                pg_has_role(session_user, 'shivala_owner', 'MEMBER') AS owner,
                pg_has_role(session_user, $2, 'MEMBER') AS other`,
        [group, group === 'shivala_bets' ? 'shivala_config' : 'shivala_bets'],
      )).rows[0];
      expect(who, group).toEqual({ superuser: false, member: true, owner: false, other: false });
    }
  });

  it('EC-46 (a) and D-055/D-063 — for each of the FIVE bound keys, as the login that announces: no notice for the first row; a change 23 h 59 ahead is refused; four pending changes are accepted; the FIFTH is refused by the database', async () => {
    expect(NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY).toBe(4);
    const seen: Record<string, unknown> = {};
    for (const key of BOUND_KEYS) {
      const values = VALUES[key];
      const value = (at: number): number => values[at] ?? 0;
      await admin.query(`DELETE FROM game_config_notice_verdicts`).catch(() => undefined);
      const already = (await admin.query<{ n: number }>(`SELECT count(*)::int AS n FROM game_config WHERE key = $1`, [key])).rows[0]?.n ?? 0;
      if (already === 0) {
        // The very first row of a key is not a change: it takes effect at once.
        expect(await refusalOf(announce(config, key, value(0), '0 seconds')), `${key}: first row`).toBeNull();
      }
      // Too short, by one minute and by far; and "in the past".
      expect(await refusalOf(announce(config, key, value(1), '23 hours 59 minutes')), `${key}: 23 h 59`).toMatchObject({ code: '23514', constraint: 'game_config_draw_parameter_notice' });
      expect(await refusalOf(announce(config, key, value(1), '1 second')), `${key}: 1 s`).toMatchObject({ constraint: 'game_config_draw_parameter_notice' });
      expect(await refusalOf(announce(config, key, value(1), '-1 hour')), `${key}: past`).toMatchObject({ constraint: 'game_config_draw_parameter_notice' });
      // The announcement instant is the database's: a caller that backdates it gains nothing.
      expect(await refusalOf(announce(config, key, value(1), '1 hour', `clock_timestamp() - interval '30 days'`)), `${key}: backdated`).not.toBeNull();
      // Four pending changes, each with its notice…
      for (let at = 1; at <= 4; at += 1) {
        expect(await refusalOf(announce(config, key, value(at), `${String(24 + at)} hours`)), `${key}: pending change ${String(at)}`).toBeNull();
      }
      // …and the fifth is refused, however far ahead.
      const fifth = await refusalOf(announce(config, key, value(5), '40 days'));
      expect(fifth, `${key}: fifth pending change`).toMatchObject({ code: '23514', constraint: 'game_config_pending_changes_cap' });
      const pending = (await admin.query<{ n: number }>(`SELECT count(*)::int AS n FROM game_config WHERE key = $1 AND valid_from > clock_timestamp()`, [key])).rows[0]?.n;
      expect(pending, key).toBe(4);
      seen[key] = { pending, fifth: fifth?.constraint };
    }
    // A key that is NOT bound has neither notice nor cap.
    for (let at = 0; at < 7; at += 1) {
      expect(await refusalOf(announce(config, 'syncIntervalMs', 1_000 + at, `${String(at + 1)} minutes`))).toBeNull();
    }
    // Every insertion left its line in the audit log, written by the database, naming the login.
    const traced = (await admin.query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'game_config.inserted' AND payload->>'sessionUser' = $1`, [logins[0]])).rows[0]?.n ?? 0;
    const inserted = (await admin.query<{ n: number }>(`SELECT count(*)::int AS n FROM game_config WHERE changed_by = 'j3-s0'`)).rows[0]?.n ?? 0;
    expect(traced).toBe(inserted);
    process.stderr.write(`[J3-S0 EC-46a] ${JSON.stringify({ ...seen, traced })}\n`);
  }, 60_000);

  it('EC-46 (a) under a race — twelve announcements of one key sent at once: none passes when the key already has four pending changes, and exactly four pass when it has none', async () => {
    // maxBet has four pending changes after the test above.
    const key = 'maxBet';
    const before = (await admin.query<{ n: number }>(`SELECT count(*)::int AS n FROM game_config WHERE key = $1 AND valid_from > clock_timestamp()`, [key])).rows[0]?.n ?? 0;
    expect(before).toBe(4);
    const raced = await Promise.all(Array.from({ length: 12 }, (_, at) => refusalOf(announce(config, key, 200_000 + at, `${String(60 + at)} days`))));
    // All refused: the cap holds under concurrency too (no place was free).
    expect(raced.filter((refusal) => refusal === null)).toHaveLength(0);
    // A fresh key with no pending change: twelve at once, four pass, eight are refused by the cap.
    const fresh = 'maxRoundExposure';
    await admin.query(`ALTER TABLE game_config DISABLE TRIGGER USER`);
    await admin.query(`DELETE FROM game_config_notice_verdicts`);
    await admin.query(`DELETE FROM game_config WHERE key = $1 AND valid_from > clock_timestamp()`, [fresh]);
    await admin.query(`ALTER TABLE game_config ENABLE TRIGGER USER`);
    const second = await Promise.all(Array.from({ length: 12 }, (_, at) => refusalOf(announce(config, fresh, 60_000_000 + at, `${String(30 + at)} days`))));
    expect(second.filter((refusal) => refusal === null)).toHaveLength(4);
    expect(second.filter((refusal) => refusal?.constraint === 'game_config_pending_changes_cap')).toHaveLength(8);
    const after = (await admin.query<{ n: number }>(`SELECT count(*)::int AS n FROM game_config WHERE key = $1 AND valid_from > clock_timestamp()`, [fresh])).rows[0]?.n;
    expect(after).toBe(4);
  }, 60_000);

  it('who announces a change cannot go round the notice: no UPDATE, no DELETE, no trigger switched off, no function replaced, no verdict written', async () => {
    const attempts: readonly (readonly [string, string])[] = [
      ['update valid_from', `UPDATE game_config SET valid_from = clock_timestamp() WHERE key = 'maxBet'`],
      ['update value', `UPDATE game_config SET value = '1'::jsonb WHERE key = 'houseEdgeBps'`],
      ['delete', `DELETE FROM game_config WHERE key = 'maxBet'`],
      ['truncate', `TRUNCATE game_config CASCADE`],
      ['disable triggers', `ALTER TABLE game_config DISABLE TRIGGER USER`],
      ['replica mode (no trigger fires)', `SET session_replication_role = replica`],
      ['replace the guard', `CREATE OR REPLACE FUNCTION game_config_guard_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$`],
      ['become the owner', `SET ROLE shivala_owner`],
      ['write a verdict', `INSERT INTO game_config_notice_verdicts (config_id, verdict, reason, recorded_by) SELECT id, 'ACCEPTED', 'NOTICE_RESPECTED', 'x' FROM game_config WHERE key = 'maxBet' AND NOT first_of_key LIMIT 1`],
      ['erase the audit log', `DELETE FROM audit_log`],
      ['rewrite the audit log', `UPDATE audit_log SET actor = 'nobody'`],
    ];
    const outcome: Record<string, string | undefined> = {};
    for (const [what, sql] of attempts) {
      const refusal = await refusalOf(config.query(sql));
      outcome[what] = refusal?.code;
      expect(refusal, what).not.toBeNull();
      // Refused by the RIGHTS (42501), not only by a trigger that a right could switch off.
      expect(refusal?.code, what).toBe('42501');
    }
    process.stderr.write(`[J3-S0 shivala_config] ${JSON.stringify(outcome)}\n`);
  }, 60_000);

  it('D-085 — the login of the BETS SERVICE (member of shivala_bets only): what the service needs is allowed, and everything that would rewrite money or the configuration is refused by the rights', async () => {
    // Set up as the bench: one round, one bet with its debit.
    const columns = async (table: string): Promise<string[]> => (await admin.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`, [table])).rows.map((row) => row.column_name);
    expect(await columns('wallet_tx')).toEqual(expect.arrayContaining(['amount', 'status', 'tx_id']));
    // What it may read.
    for (const table of ['rounds', 'bets', 'wallet_tx', 'game_config', 'audit_log', 'engine_event_cursor', 'game_config_notice_verdicts']) {
      expect(await refusalOf(bets.query(`SELECT 1 FROM ${table} LIMIT 1`)), `read ${table}`).toBeNull();
    }
    const attempts: readonly (readonly [string, string])[] = [
      // The configuration and its notice are not the service's to write.
      ['insert a configuration row', `INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('minBet', '1'::jsonb, clock_timestamp(), 'bets')`],
      ['update a configuration row', `UPDATE game_config SET value = '1'::jsonb`],
      ['delete a configuration row', `DELETE FROM game_config`],
      // Money: identity and amounts never change, nothing is deleted.
      ['change the amount of a movement', `UPDATE wallet_tx SET amount = amount + 1`],
      ['change the identity of a movement', `UPDATE wallet_tx SET tx_id = tx_id || 'x'`],
      ['change the stake of a bet', `UPDATE bets SET amount = amount + 1`],
      ['change the player of a bet', `UPDATE bets SET player_id = 'someone-else'`],
      ['change the fingerprint of a round', `UPDATE rounds SET seed_hash = repeat('0', 64)`],
      ['change the chain index of a round', `UPDATE rounds SET chain_index = chain_index + 1`],
      ['delete movements', `DELETE FROM wallet_tx`],
      ['delete bets', `DELETE FROM bets`],
      ['delete rounds', `DELETE FROM rounds`],
      ['delete applied events', `DELETE FROM engine_events_applied`],
      ['rewrite applied events', `UPDATE engine_events_applied SET seq = seq + 1`],
      ['erase the audit log', `DELETE FROM audit_log`],
      ['rewrite the audit log', `UPDATE audit_log SET actor = 'nobody'`],
      ['truncate', `TRUNCATE wallet_tx CASCADE`],
      // The ramparts themselves.
      ['disable the triggers of bets', `ALTER TABLE bets DISABLE TRIGGER USER`],
      ['disable the triggers of wallet_tx', `ALTER TABLE wallet_tx DISABLE TRIGGER USER`],
      ['replica mode (no trigger fires)', `SET session_replication_role = replica`],
      ['drop a table', `DROP TABLE audit_log`],
      ['create a table', `CREATE TABLE s0_scratch (id int)`],
      ['become the owner', `SET ROLE shivala_owner`],
      ['become who announces', `SET ROLE shivala_config`],
      ['grant itself the rights', `GRANT ALL ON ALL TABLES IN SCHEMA public TO CURRENT_USER`],
    ];
    const outcome: Record<string, string | undefined> = {};
    for (const [what, sql] of attempts) {
      const refusal = await refusalOf(bets.query(sql));
      outcome[what] = refusal?.code ?? 'ALLOWED';
    }
    process.stderr.write(`[J3-S0 shivala_bets] ${JSON.stringify(outcome)}\n`);
    // `GRANT ... TO CURRENT_USER` by a role that owns nothing grants nothing: PostgreSQL answers
    // with a warning, not an error. What matters is the result, checked below.
    const { 'grant itself the rights': _grant, ...refusable } = outcome;
    expect(Object.entries(refusable).filter(([, code]) => code !== '42501')).toEqual([]);
    // After all these attempts the login still cannot do any of it.
    expect(await refusalOf(bets.query(`DELETE FROM audit_log`))).toMatchObject({ code: '42501' });
    expect(await refusalOf(bets.query(`UPDATE wallet_tx SET amount = amount + 1`))).toMatchObject({ code: '42501' });
    expect(await refusalOf(bets.query(`INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('minBet', '1'::jsonb, clock_timestamp(), 'bets')`))).toMatchObject({ code: '42501' });
  }, 60_000);
});
