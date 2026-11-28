import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DB_CONSTRAINTS } from './schema.js';
import type { TestDatabase } from './test-database.js';
import {
  createTestDatabase,
  insertTestBet,
  insertTestRound,
  inTransaction,
  readIntegrationDatabaseUrl,
  refusal,
  setTestBetStatus,
  SQLSTATE,
} from './test-database.js';

// Integration: needs PostgreSQL (DATABASE_URL). Skipped without it; never part of `npm test`.
const adminUrl = readIntegrationDatabaseUrl();

type Queryable = Pick<TestDatabase['pool'], 'query'>;

describe.skipIf(adminUrl === undefined)('engine event cursor and memory (J2-M1; D-058, D-059)', () => {
  let db: TestDatabase;

  const apply = (client: Queryable, seq: number, epoch = 1, extra: { anomaly?: string; event?: object } = {}) =>
    client.query(`INSERT INTO engine_events_applied (seq, event_id, engine_epoch, event_type, anomaly, event) VALUES ($1, $2, $3, 'engine.bet_registered', $4, $5)`, [
      seq,
      `engine.bet_registered:r-1:bet-${String(seq)}`,
      epoch,
      extra.anomaly ?? null,
      extra.event === undefined ? null : JSON.stringify(extra.event),
    ]);
  const cursor = async () => (await db.pool.query(`SELECT engine_epoch, last_seq FROM engine_event_cursor`)).rows as unknown;

  beforeAll(async () => {
    db = await createTestDatabase(adminUrl ?? '');
  });
  afterAll(async () => {
    await db.drop();
  });

  it('advances the cursor with each applied event, in order, and keeps seq, eventId and epoch (O-1, EC-43)', async () => {
    await apply(db.pool, 1);
    await apply(db.pool, 2);
    await apply(db.pool, 3, 2);
    expect(await cursor()).toEqual([{ engine_epoch: '2', last_seq: '3' }]);
    const { rows } = await db.pool.query(`SELECT seq, event_id, engine_epoch FROM engine_events_applied ORDER BY seq`);
    expect(rows).toEqual([
      { seq: '1', event_id: 'engine.bet_registered:r-1:bet-1', engine_epoch: '1' },
      { seq: '2', event_id: 'engine.bet_registered:r-1:bet-2', engine_epoch: '1' },
      { seq: '3', event_id: 'engine.bet_registered:r-1:bet-3', engine_epoch: '2' },
    ]);
  });

  it('refuses an early event: none is skipped, the cursor does not move (O-3, O-9)', async () => {
    expect(await refusal(apply(db.pool, 5, 2))).toMatchObject({ code: SQLSTATE.checkViolation, constraint: DB_CONSTRAINTS.engineEventInOrder });
    expect(await refusal(apply(db.pool, 100, 2))).toMatchObject({ constraint: DB_CONSTRAINTS.engineEventInOrder });
    expect(await cursor()).toEqual([{ engine_epoch: '2', last_seq: '3' }]);
  });

  it('refuses to apply a position twice: a replayed event has no second effect (O-1)', async () => {
    for (const seq of [1, 2, 3]) {
      expect(await refusal(apply(db.pool, seq, 2)), String(seq)).toMatchObject({ constraint: DB_CONSTRAINTS.engineEventInOrder });
    }
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM engine_events_applied`)).rows).toEqual([{ n: 3 }]);
  });

  it('refuses the next event when it comes from a deposed epoch (D-059, E-5)', async () => {
    expect(await refusal(apply(db.pool, 4, 1))).toMatchObject({ constraint: DB_CONSTRAINTS.engineEventEpochNotStale });
    expect(await cursor()).toEqual([{ engine_epoch: '2', last_seq: '3' }]);
  });

  it('commits the effect of an event and the cursor together, or neither (O-2)', async () => {
    const roundId = await insertTestRound(db.pool, { index: 1 });
    await insertTestBet(db.pool, { id: 'bet-4', roundId });

    // The effect fails after the cursor moved: the whole transaction is undone.
    const failed = inTransaction(db.pool, async (client) => {
      await apply(client, 4, 2);
      await setTestBetStatus(client, 'bet-4', 'LOST', 'ROUND_CRASHED');
    });
    expect((await refusal(failed)).code).toBe(SQLSTATE.restrictViolation);
    expect(await cursor()).toEqual([{ engine_epoch: '2', last_seq: '3' }]);
    expect((await db.pool.query(`SELECT status FROM bets WHERE id = 'bet-4'`)).rows).toEqual([{ status: 'PENDING' }]);

    await inTransaction(db.pool, async (client) => {
      await apply(client, 4, 2);
      await setTestBetStatus(client, 'bet-4', 'ACTIVE', 'ENGINE_REGISTERED');
    });
    expect(await cursor()).toEqual([{ engine_epoch: '2', last_seq: '4' }]);
    expect((await db.pool.query(`SELECT status FROM bets WHERE id = 'bet-4'`)).rows).toEqual([{ status: 'ACTIVE' }]);
  });

  it('lets one replica only apply a position when several try at once: the others wait, then are refused', async () => {
    const attempt = () =>
      inTransaction(db.pool, async (client) => {
        await apply(client, 5, 2);
        await client.query('SELECT pg_sleep(0.15)');
      });
    const results = await Promise.allSettled([attempt(), attempt(), attempt(), attempt()]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    for (const result of results) {
      if (result.status === 'rejected') {
        expect(result.reason).toMatchObject({ constraint: DB_CONSTRAINTS.engineEventInOrder });
      }
    }
    expect(await cursor()).toEqual([{ engine_epoch: '2', last_seq: '5' }]);
  });

  it('keeps the whole event of an anomaly or of a disputed gain, and still advances (O-8, D-060)', async () => {
    const event = { type: 'engine.cashout_decided', betId: 'bet-4', multiplierCents: 999_999 };
    expect(await refusal(apply(db.pool, 6, 2, { anomaly: 'ENGINE_DECISION_REJECTED' }))).toMatchObject({
      constraint: 'engine_events_applied_anomaly_keeps_event',
    });
    expect(await refusal(apply(db.pool, 6, 2, { anomaly: 'SOMETHING_ELSE', event }))).toMatchObject({
      constraint: 'engine_events_applied_anomaly_valid',
    });
    await apply(db.pool, 6, 2, { anomaly: 'ENGINE_DECISION_REJECTED', event });
    await apply(db.pool, 7, 2, { anomaly: 'ENGINE_EVENT_ANOMALY', event });
    const { rows } = await db.pool.query(`SELECT seq, anomaly, event FROM engine_events_applied WHERE anomaly IS NOT NULL ORDER BY seq`);
    expect(rows).toEqual([
      { seq: '6', anomaly: 'ENGINE_DECISION_REJECTED', event },
      { seq: '7', anomaly: 'ENGINE_EVENT_ANOMALY', event },
    ]);
    expect(await cursor()).toEqual([{ engine_epoch: '2', last_seq: '7' }]);
  });

  it('cannot be moved by hand: no direct update, no second row, no deletion, no rewriting of the memory', async () => {
    for (const statement of [
      `UPDATE engine_event_cursor SET last_seq = 0`,
      `UPDATE engine_event_cursor SET last_seq = last_seq + 1`,
      `UPDATE engine_event_cursor SET engine_epoch = 1`,
      `INSERT INTO engine_event_cursor (singleton) VALUES (true)`,
      `INSERT INTO engine_event_cursor (singleton) VALUES (false)`,
      `DELETE FROM engine_event_cursor`,
      `UPDATE engine_events_applied SET event_id = 'engine.other:r-1' WHERE seq = 1`,
      `DELETE FROM engine_events_applied WHERE seq = 7`,
    ]) {
      expect((await refusal(db.pool.query(statement))).code, statement).toMatch(/^23/);
    }
    expect(await cursor()).toEqual([{ engine_epoch: '2', last_seq: '7' }]);
  });
});
