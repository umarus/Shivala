import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RECENT_ROUNDS_SQL, ROUND_TOTALS_SQL, VOIDED_ROUNDS_SQL } from './queries.js';
import type { TestDatabase } from './test-database.js';
import {
  crashTestRound,
  createTestDatabase,
  insertTestRound,
  readIntegrationDatabaseUrl,
  refusal,
  settleTestRound,
  SQLSTATE,
  startTestRound,
  testSeed,
  testSeedHash,
  voidTestRound,
} from './test-database.js';

// Integration: needs PostgreSQL (DATABASE_URL). Skipped without it; never part of `npm test`.
const adminUrl = readIntegrationDatabaseUrl();

describe.skipIf(adminUrl === undefined)('table rounds (J2-M1; SPEC §3, §7; D-037, D-039, D-047, D-056)', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase(adminUrl ?? '');
  });
  afterAll(async () => {
    await db.drop();
  });

  it('archives the draw parameters of the round and refuses a pair that is not the one of its configuration (D-039)', async () => {
    await insertTestRound(db.pool, { index: 1, config: { houseEdgeBps: 250, maxMultiplierCents: 50_000 } });
    const { rows } = await db.pool.query(`SELECT house_edge_bps, max_multiplier_cents, state, seed, crash_point FROM rounds WHERE id = 'r-1'`);
    expect(rows).toEqual([{ house_edge_bps: 250, max_multiplier_cents: '50000', state: 'BETTING', seed: null, crash_point: null }]);

    const mismatch = db.pool.query(
      `INSERT INTO rounds (id, chain_index, seed_hash, house_edge_bps, max_multiplier_cents, config_version, config, opened_at, closes_at)
       VALUES ('r-bad', 900, $1, 300, 100000, 1, '{"houseEdgeBps":250,"maxMultiplierCents":100000,"maxRoundExposure":1000}', now(), now())`,
      [testSeedHash(900)],
    );
    expect(await refusal(mismatch)).toMatchObject({ constraint: 'rounds_draw_parameters_match_config' });
    expect(await refusal(db.pool.query(`UPDATE rounds SET house_edge_bps = 100 WHERE id = 'r-1'`))).toMatchObject({
      code: SQLSTATE.restrictViolation,
    });
  });

  it('refuses a crash point or a seed while the round is neither crashed nor voided (SPEC §3)', async () => {
    const id = await insertTestRound(db.pool, { index: 2 });
    const early = db.pool.query(`UPDATE rounds SET seed = $2, crash_point = 237 WHERE id = $1`, [id, testSeed(2)]);
    expect(await refusal(early)).toMatchObject({ constraint: 'rounds_outcome_secret_until_end' });
    await startTestRound(db.pool, id);
    const running = db.pool.query(`UPDATE rounds SET crash_point = 237 WHERE id = $1`, [id]);
    expect(await refusal(running)).toMatchObject({ code: SQLSTATE.checkViolation });
    const created = db.pool.query(
      `INSERT INTO rounds (id, chain_index, seed_hash, seed, crash_point, house_edge_bps, max_multiplier_cents, config_version, config, opened_at, closes_at)
       VALUES ('r-leak', 901, $1, $2, 150, 300, 100000, 1, '{"houseEdgeBps":300,"maxMultiplierCents":100000,"maxRoundExposure":1000}', now(), now())`,
      [testSeedHash(901), testSeed(901)],
    );
    expect(await refusal(created)).toMatchObject({ constraint: 'rounds_outcome_secret_until_end' });
  });

  it('refuses a revealed seed whose SHA-256 is not the published fingerprint (FAIRNESS §3)', async () => {
    const id = await insertTestRound(db.pool, { index: 3 });
    await startTestRound(db.pool, id);
    const forged = db.pool.query(`UPDATE rounds SET state = 'CRASHED', crashed_at = now(), seed = $2, crash_point = 237 WHERE id = $1`, [
      id,
      testSeed(4),
    ]);
    expect(await refusal(forged)).toMatchObject({ constraint: 'rounds_seed_matches_hash' });
    await crashTestRound(db.pool, id, 3);
    // Once recorded, the outcome is never rewritten.
    expect(await refusal(db.pool.query(`UPDATE rounds SET crash_point = 100 WHERE id = $1`, [id]))).toMatchObject({
      code: SQLSTATE.restrictViolation,
    });
  });

  it('refuses a crash point above the maximum multiplier of the round', async () => {
    const id = await insertTestRound(db.pool, { index: 5, config: { maxMultiplierCents: 200 } });
    await startTestRound(db.pool, id);
    expect(await refusal(crashTestRound(db.pool, id, 5, 201))).toMatchObject({ constraint: 'rounds_crash_point_range' });
    await crashTestRound(db.pool, id, 5, 200);
  });

  it('follows ROUND_STATE_TRANSITIONS and no other path', async () => {
    const id = await insertTestRound(db.pool, { index: 6 });
    const jump = (state: string) => db.pool.query(`UPDATE rounds SET state = $2 WHERE id = $1`, [id, state]);
    // BETTING cannot jump to CRASHED nor to SETTLED without being voided.
    expect((await refusal(jump('CRASHED'))).code).toMatch(/^23/);
    expect((await refusal(jump('SETTLED'))).code).toMatch(/^23/);
    await startTestRound(db.pool, id);
    expect(await refusal(db.pool.query(`UPDATE rounds SET state = 'BETTING', started_at = NULL WHERE id = $1`, [id]))).toMatchObject({
      code: SQLSTATE.restrictViolation,
    });
    await crashTestRound(db.pool, id, 6);
    // After CRASHED the result stands: no voiding (D-037).
    expect(await refusal(voidTestRound(db.pool, id, 6, 'RUNNING'))).toMatchObject({ code: SQLSTATE.restrictViolation });
    await settleTestRound(db.pool, id);
    expect(await refusal(jump('BETTING'))).toMatchObject({ code: SQLSTATE.restrictViolation });
    const { rows } = await db.pool.query(`SELECT state, voided FROM rounds WHERE id = $1`, [id]);
    expect(rows).toEqual([{ state: 'SETTLED', voided: false }]);
  });

  it('creates a round in BETTING only, and never deletes one', async () => {
    const insert = db.pool.query(
      `INSERT INTO rounds (id, chain_index, seed_hash, state, started_at, house_edge_bps, max_multiplier_cents, config_version, config, opened_at, closes_at)
       VALUES ('r-run', 902, $1, 'RUNNING', now(), 300, 100000, 1, '{"houseEdgeBps":300,"maxMultiplierCents":100000,"maxRoundExposure":1000}', now(), now())`,
      [testSeedHash(902)],
    );
    expect(await refusal(insert)).toMatchObject({ code: SQLSTATE.restrictViolation });
    expect(await refusal(db.pool.query(`DELETE FROM rounds WHERE id = 'r-1'`))).toMatchObject({ code: SQLSTATE.restrictViolation });
  });

  it('refuses a chain index or a fingerprint already used by another round (D-030)', async () => {
    const sameIndex = db.pool.query(
      `INSERT INTO rounds (id, chain_index, seed_hash, house_edge_bps, max_multiplier_cents, config_version, config, opened_at, closes_at)
       VALUES ('r-dup', 1, $1, 300, 100000, 1, '{"houseEdgeBps":300,"maxMultiplierCents":100000,"maxRoundExposure":1000}', now(), now())`,
      [testSeedHash(903)],
    );
    expect(await refusal(sameIndex)).toMatchObject({ constraint: 'rounds_chain_index_key' });
    const sameHash = db.pool.query(
      `INSERT INTO rounds (id, chain_index, seed_hash, house_edge_bps, max_multiplier_cents, config_version, config, opened_at, closes_at)
       VALUES ('r-dup', 904, $1, 300, 100000, 1, '{"houseEdgeBps":300,"maxMultiplierCents":100000,"maxRoundExposure":1000}', now(), now())`,
      [testSeedHash(1)],
    );
    expect(await refusal(sameHash)).toMatchObject({ constraint: 'rounds_seed_hash_key' });
  });

  it('records a voided round with its reason and state, reveals its seed, and settles it without CRASHED (D-037, D-056)', async () => {
    const betting = await insertTestRound(db.pool, { index: 7 });
    const partial = db.pool.query(`UPDATE rounds SET voided = true, seed = $2, crash_point = 150 WHERE id = $1`, [betting, testSeed(7)]);
    expect(await refusal(partial)).toMatchObject({ constraint: 'rounds_void_fields_together' });
    const wrongState = voidTestRound(db.pool, betting, 7, 'RUNNING');
    expect(await refusal(wrongState)).toMatchObject({ code: SQLSTATE.restrictViolation });
    expect(await refusal(voidTestRound(db.pool, betting, 7, 'BETTING', 'OPERATOR_CHOICE'))).toMatchObject({
      constraint: 'rounds_void_reason_valid',
    });
    await voidTestRound(db.pool, betting, 7, 'BETTING', 'ENGINE_ABORT');
    // A voided round is never un-voided, and never crashes.
    expect(await refusal(db.pool.query(`UPDATE rounds SET voided = false, void_reason = NULL, voided_in_state = NULL, voided_at = NULL WHERE id = $1`, [betting]))).toMatchObject({
      code: SQLSTATE.restrictViolation,
    });
    expect((await refusal(db.pool.query(`UPDATE rounds SET state = 'RUNNING', started_at = now() WHERE id = $1`, [betting]))).code).toMatch(/^23/);
    await settleTestRound(db.pool, betting);

    const running = await insertTestRound(db.pool, { index: 8 });
    await startTestRound(db.pool, running);
    await voidTestRound(db.pool, running, 8, 'RUNNING');
    await settleTestRound(db.pool, running);
    const { rows } = await db.pool.query(
      `SELECT id, state, voided, void_reason, voided_in_state, crashed_at, seed IS NOT NULL AS revealed FROM rounds WHERE id IN ($1, $2) ORDER BY chain_index`,
      [betting, running],
    );
    expect(rows).toEqual([
      { id: 'r-7', state: 'SETTLED', voided: true, void_reason: 'ENGINE_ABORT', voided_in_state: 'BETTING', crashed_at: null, revealed: true },
      { id: 'r-8', state: 'SETTLED', voided: true, void_reason: 'ENGINE_FAILOVER', voided_in_state: 'RUNNING', crashed_at: null, revealed: true },
    ]);
  });

  it('keeps a round without a revealed seed out of the history query, most recent first (D-047)', async () => {
    // r-9 in BETTING, r-10 in RUNNING: neither may come out. r-11 crashed: it does.
    await insertTestRound(db.pool, { index: 9 });
    await startTestRound(db.pool, await insertTestRound(db.pool, { index: 10 }));
    const crashed = await insertTestRound(db.pool, { index: 11 });
    await startTestRound(db.pool, crashed);
    await crashTestRound(db.pool, crashed, 11, 412);

    const { rows } = await db.pool.query<{ id: string; seed: string | null; crash_point: string; voided: boolean }>(RECENT_ROUNDS_SQL, [50]);
    const ids = rows.map((row) => row.id);
    expect(ids).toEqual(['r-11', 'r-8', 'r-7', 'r-6', 'r-5', 'r-3']);
    expect(ids).not.toContain('r-9');
    expect(ids).not.toContain('r-10');
    expect(rows.every((row) => row.seed !== null)).toBe(true);
    expect(rows[0]).toMatchObject({ id: 'r-11', seed: testSeed(11), crash_point: '412', voided: false });
    expect((await db.pool.query(RECENT_ROUNDS_SQL, [2])).rows.map((row: { id: string }) => row.id)).toEqual(['r-11', 'r-8']);

    const plan = await db.pool.query<{ 'QUERY PLAN': string }>(`EXPLAIN ${RECENT_ROUNDS_SQL.replace('$1', '50')}`);
    expect(plan.rows.length).toBeGreaterThan(0);
  });

  it('serves the public log of voided rounds by pages of decreasing chain index, with its totals (D-056)', async () => {
    const first = await db.pool.query<{ id: string; chain_index: string }>(VOIDED_ROUNDS_SQL, [1, null]);
    expect(first.rows.map((row) => row.id)).toEqual(['r-8']);
    const second = await db.pool.query<{ id: string; void_reason: string; voided_in_state: string; seed: string }>(VOIDED_ROUNDS_SQL, [
      1,
      first.rows[0]?.chain_index,
    ]);
    expect(second.rows).toMatchObject([{ id: 'r-7', void_reason: 'ENGINE_ABORT', voided_in_state: 'BETTING', seed: testSeed(7) }]);
    expect((await db.pool.query(VOIDED_ROUNDS_SQL, [50, 7])).rows).toEqual([]);

    const totals = await db.pool.query(ROUND_TOTALS_SQL);
    // Recorded outcomes: r-3, r-5, r-6, r-11 crashed; r-7, r-8 voided. r-1, r-2, r-9, r-10 are still in play.
    expect(totals.rows).toEqual([{ rounds_recorded: '6', rounds_voided: '2' }]);
  });
});
