import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DB_CONSTRAINTS, DB_NOTICE_BOUND_CONFIG_KEYS } from './schema.js';
import type { TestDatabase } from './test-database.js';
import { createTestDatabase, inTransaction, readIntegrationDatabaseUrl, refusal, SQLSTATE } from './test-database.js';

// Integration: needs PostgreSQL (DATABASE_URL). Skipped without it; never part of `npm test`.
const adminUrl = readIntegrationDatabaseUrl();

const INITIAL_VALUES = {
  houseEdgeBps: 300,
  maxMultiplierCents: 100_000,
  maxPayoutPerBet: 5_000_000,
  maxBet: 100_000,
  maxRoundExposure: 50_000_000,
} as const;

describe.skipIf(adminUrl === undefined)('game_config: 24 h notice of the five bound keys (J2-M1, D-055, D-063)', () => {
  let db: TestDatabase;

  /** Inserts a row whose `valid_from` is `offset` after the database clock at the insert. */
  const announce = (key: string, value: unknown, offset: string, target: pg.Pool | pg.PoolClient = db.pool) =>
    target.query<{ id: string; created_at: Date; valid_from: Date; first_of_key: boolean; notice_ms: string }>(
      `INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ($1, $2::jsonb, clock_timestamp() + $3::interval, 'test')
       RETURNING id, created_at, valid_from, first_of_key, round(extract(epoch FROM valid_from - created_at) * 1000) AS notice_ms`,
      [key, JSON.stringify(value), offset],
    );

  beforeAll(async () => {
    db = await createTestDatabase(adminUrl ?? '');
  });
  afterAll(async () => {
    await db.drop();
  });

  it.each(DB_NOTICE_BOUND_CONFIG_KEYS)('accepts the first row of %s without any notice (rule 4)', async (key) => {
    const { rows } = await announce(key, INITIAL_VALUES[key], '0 seconds');
    expect(rows[0]).toMatchObject({ first_of_key: true });
    expect(Number(rows[0]?.notice_ms)).toBeLessThan(1_000);
  });

  it.each(DB_NOTICE_BOUND_CONFIG_KEYS)('refuses a change of %s announced 23 h 59 min 59 s ahead, and accepts it 24 h ahead', async (key) => {
    const tooShort = await refusal(announce(key, INITIAL_VALUES[key] + 1, '23 hours 59 minutes 59 seconds'));
    expect(tooShort).toMatchObject({ code: SQLSTATE.checkViolation, constraint: DB_CONSTRAINTS.drawParameterNotice });
    expect(await refusal(announce(key, INITIAL_VALUES[key] + 1, '0 seconds'))).toMatchObject({ constraint: DB_CONSTRAINTS.drawParameterNotice });
    expect(await refusal(announce(key, INITIAL_VALUES[key] + 1, '-1 day'))).toMatchObject({ constraint: DB_CONSTRAINTS.drawParameterNotice });

    // `valid_from` is computed just before the insert and `created_at` just after: five seconds
    // of margin keeps the accepted case above 24 h, whatever the load of the machine.
    const { rows } = await announce(key, INITIAL_VALUES[key] + 1, '24 hours 5 seconds');
    expect(rows[0]).toMatchObject({ first_of_key: false });
    expect(Number(rows[0]?.notice_ms)).toBeGreaterThanOrEqual(86_400_000);
    const count = await db.pool.query(`SELECT count(*)::int AS n FROM game_config WHERE key = $1`, [key]);
    expect(count.rows).toEqual([{ n: 2 }]);
  });

  it('draws the line at exactly 24 hours: 86 400 000 ms pass, one microsecond less does not', async () => {
    const { rows } = await db.pool.query(
      `SELECT game_config_notice_satisfied(t, t + interval '24 hours') AS exact,
              game_config_notice_satisfied(t, t + interval '24 hours' - interval '1 microsecond') AS one_microsecond_short,
              game_config_notice_satisfied(t, t + interval '23 hours 59 minutes 59 seconds') AS one_second_short,
              game_config_notice_satisfied(t, t + interval '86400000 milliseconds') AS in_ms,
              game_config_notice_satisfied(t, t + interval '48 hours') AS two_days
         FROM (VALUES ('2026-03-28T23:30:00+01'::timestamptz), ('2026-10-24T23:30:00+02'::timestamptz), (now())) AS instants (t)`,
    );
    // The first two instants sit just before a daylight saving change in Europe: 24 hours, not "one day".
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row).toEqual({ exact: true, one_microsecond_short: false, one_second_short: false, in_ms: true, two_days: true });
    }
  });

  it('ignores a created_at and a first_of_key provided by the caller: the database clock decides', async () => {
    const backdated = db.pool.query(
      `INSERT INTO game_config (key, value, valid_from, changed_by, created_at, first_of_key)
       VALUES ('houseEdgeBps', '100', now() + interval '1 hour', 'test', now() - interval '30 days', true)`,
    );
    // Backdating the announcement by 30 days does not buy a notice: the row is refused.
    expect(await refusal(backdated)).toMatchObject({ constraint: DB_CONSTRAINTS.drawParameterNotice });

    const { rows } = await db.pool.query<{ fresh: boolean; first_of_key: boolean }>(
      `INSERT INTO game_config (key, value, valid_from, changed_by, created_at, first_of_key)
       VALUES ('houseEdgeBps', '100', now() + interval '25 hours', 'test', '2001-01-01T00:00:00Z', true)
       RETURNING abs(extract(epoch FROM clock_timestamp() - created_at)) < 5 AS fresh, first_of_key`,
    );
    expect(rows).toEqual([{ fresh: true, first_of_key: false }]);
  });

  it('refuses two rows of a key with the same valid_from (rule 6)', async () => {
    const at = '2030-01-01T00:00:00Z';
    await db.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('maxMultiplierCents', '5000', $1, 'test')`, [at]);
    const twin = db.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('maxMultiplierCents', '6000', $1, 'test')`, [at]);
    expect(await refusal(twin)).toEqual(expect.objectContaining({ code: SQLSTATE.uniqueViolation, constraint: DB_CONSTRAINTS.gameConfigKeyValidFrom }));
    // Another key may share the instant.
    await db.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('houseEdgeBps', '250', $1, 'test')`, [at]);
  });

  it('leaves the other keys without notice: a change applies to the next round (D-015)', async () => {
    expect((await announce('minBet', 100, '0 seconds')).rows[0]).toMatchObject({ first_of_key: true });
    expect((await announce('minBet', 200, '1 second')).rows[0]).toMatchObject({ first_of_key: false });
    expect((await announce('bettingDurationMs', 6_000, '0 seconds')).rows[0]).toMatchObject({ first_of_key: true });
    // No notice at all: the change may take effect at once. Its instant is still its own — a key
    // has ONE value at an instant (`game_config_key_valid_from_key`, to the millisecond since
    // 0010), and two insertions "now" can fall in the same millisecond (EC-55, TEST-REPORT §13):
    // the second is therefore placed a few milliseconds after the first, not "now" again.
    expect((await announce('bettingDurationMs', 5_000, '0.005 seconds')).rows[0]).toMatchObject({ first_of_key: false });
  });

  it('lets one only of several simultaneous inserts be the first row of a key; the others are changes, refused without notice', async () => {
    // A key no test has touched yet would be needed for each bound key: use a scratch database.
    const scratch = await createTestDatabase(adminUrl ?? '');
    try {
      const results = await Promise.allSettled(
        Array.from({ length: 6 }, (_, index) =>
          inTransaction(scratch.pool, async (client) => {
            await client.query(`INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('houseEdgeBps', $1::jsonb, now(), 'test')`, [
              String(100 + index),
            ]);
            await client.query('SELECT pg_sleep(0.1)');
          }),
        ),
      );
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      for (const result of results) {
        if (result.status === 'rejected') {
          expect(result.reason).toMatchObject({ constraint: DB_CONSTRAINTS.drawParameterNotice });
        }
      }
      const { rows } = await scratch.pool.query(`SELECT first_of_key FROM game_config WHERE key = 'houseEdgeBps'`);
      expect(rows).toEqual([{ first_of_key: true }]);
    } finally {
      await scratch.drop();
    }
  });

  it('refuses a draw parameter outside the domain of the draw (D-040, D-041)', async () => {
    // A database of its own: the changes accepted here must not meet the cap of four pending changes (0010).
    const scratch = await createTestDatabase(adminUrl ?? '');
    try {
      await announce('houseEdgeBps', 300, '0 seconds', scratch.pool);
      await announce('maxMultiplierCents', 100_000, '0 seconds', scratch.pool);
      for (const value of [-1, 10_000, 2.5, '300', null, true]) {
        const result = await refusal(announce('houseEdgeBps', value, '25 hours', scratch.pool));
        expect(result.code, JSON.stringify(value)).toBe(SQLSTATE.checkViolation);
      }
      for (const value of [100, 0, 150.5, '5000', 9_007_199_254_740_992]) {
        const result = await refusal(announce('maxMultiplierCents', value, '25 hours', scratch.pool));
        expect(result.code, JSON.stringify(value)).toBe(SQLSTATE.checkViolation);
      }
      await announce('houseEdgeBps', 0, '26 hours', scratch.pool);
      await announce('houseEdgeBps', 9_999, '27 hours', scratch.pool);
      await announce('maxMultiplierCents', 101, '26 hours', scratch.pool);
    } finally {
      await scratch.drop();
    }
  });

  it('refuses an announcement whose transaction stays open more than 5 seconds: it must be public at once', async () => {
    // A key that has one pending change only at this point of the file (cap of four: 0010).
    const held = inTransaction(db.pool, async (client) => {
      await announce('maxRoundExposure', 123, '24 hours 10 seconds', client);
      await client.query('SELECT pg_sleep(5.3)');
    });
    expect(await refusal(held)).toMatchObject({ code: SQLSTATE.checkViolation, constraint: DB_CONSTRAINTS.drawParameterPromptCommit });
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM game_config WHERE value = '123'`)).rows).toEqual([{ n: 0 }]);
  }, 15_000);

  it('is append-only: an announcement is neither edited nor withdrawn (rule 5)', async () => {
    expect(await refusal(db.pool.query(`UPDATE game_config SET valid_from = now() WHERE key = 'houseEdgeBps'`))).toMatchObject({
      code: SQLSTATE.restrictViolation,
    });
    expect(await refusal(db.pool.query(`UPDATE game_config SET value = '1' WHERE key = 'maxMultiplierCents'`))).toMatchObject({
      code: SQLSTATE.restrictViolation,
    });
    expect(await refusal(db.pool.query(`DELETE FROM game_config WHERE NOT first_of_key`))).toMatchObject({ code: SQLSTATE.restrictViolation });
  });
});
