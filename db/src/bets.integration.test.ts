import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DB_BET_STATUS_TRANSITIONS, DB_BET_STATUSES, DB_BET_TRANSITION_TRIGGERS, DB_CONSTRAINTS } from './schema.js';
import type { TestDatabase } from './test-database.js';
import {
  cashTestBet,
  createTestDatabase,
  insertTestBet,
  insertTestRound,
  inTransaction,
  readIntegrationDatabaseUrl,
  refusal,
  setTestBetStatus,
  submitTestBet,
  SQLSTATE,
} from './test-database.js';

// Integration: needs PostgreSQL (DATABASE_URL). Skipped without it; never part of `npm test`.
const adminUrl = readIntegrationDatabaseUrl();

describe.skipIf(adminUrl === undefined)('table bets (J2-M1; SPEC §7; D-027, D-054, D-061)', () => {
  let db: TestDatabase;
  let nextRound = 0;
  const newRound = (config?: Readonly<Record<string, unknown>>) =>
    insertTestRound(db.pool, config === undefined ? { index: (nextRound += 1) } : { index: (nextRound += 1), config });
  const exposureOf = async (roundId: string): Promise<number> => {
    const { rows } = await db.pool.query<{ exposure: string }>(`SELECT exposure FROM round_exposure WHERE round_id = $1`, [roundId]);
    return Number(rows[0]?.exposure);
  };
  const statusOf = async (betId: string): Promise<string | undefined> => {
    const { rows } = await db.pool.query<{ status: string }>(`SELECT status FROM bets WHERE id = $1`, [betId]);
    return rows[0]?.status;
  };

  beforeAll(async () => {
    db = await createTestDatabase(adminUrl ?? '');
  });
  afterAll(async () => {
    await db.drop();
  });

  describe('uniqueness (SPEC §7, D-054, D-062)', () => {
    it('refuses a second bet on the same (round_id, player_id, slot)', async () => {
      const roundId = await newRound();
      await insertTestBet(db.pool, { id: 'u-1', roundId });
      expect(await refusal(insertTestBet(db.pool, { id: 'u-2', roundId }))).toEqual(
        expect.objectContaining({ code: SQLSTATE.uniqueViolation, constraint: DB_CONSTRAINTS.betSlotHolder }),
      );
      // The other slot, another player and another round are free.
      await insertTestBet(db.pool, { id: 'u-3', roundId, slot: 2 });
      await insertTestBet(db.pool, { id: 'u-4', roundId, playerId: 'player-2' });
      await insertTestBet(db.pool, { id: 'u-5', roundId: await newRound() });
    });

    it('refuses a third slot: a player has slots 1 and 2 only (SPEC §5)', async () => {
      const roundId = await newRound();
      const third = db.pool.query(
        `INSERT INTO bets (id, round_id, player_id, slot, amount, forced_cashout_cents, exposure, request_id) VALUES ('u-6', $1, 'player-1', 3, 500, 100000, 1000, 'req-u-6')`,
        [roundId],
      );
      expect(await refusal(third)).toMatchObject({ constraint: 'bets_slot_valid' });
    });

    it('refuses the same request_id twice, whoever the player and whatever the round (SPEC §7, D-062)', async () => {
      const roundId = await newRound();
      await insertTestBet(db.pool, { id: 'q-1', roundId, requestId: 'same-request' });
      const replay = insertTestBet(db.pool, { id: 'q-2', roundId: await newRound(), playerId: 'player-9', slot: 2, requestId: 'same-request' });
      expect(await refusal(replay)).toEqual(expect.objectContaining({ code: SQLSTATE.uniqueViolation, constraint: DB_CONSTRAINTS.betRequestId }));
      const { rows } = await db.pool.query(`SELECT id FROM bets WHERE request_id = 'same-request'`);
      expect(rows).toEqual([{ id: 'q-1' }]);
    });
  });

  describe('a CANCELLED bet releases its slot (D-054)', () => {
    it('accepts a new row on the slot of a CANCELLED bet, then refuses a second row that is not CANCELLED', async () => {
      const roundId = await newRound();
      await insertTestBet(db.pool, { id: 's-1', roundId });
      await setTestBetStatus(db.pool, 's-1', 'CANCELLED', 'DEBIT_REFUSED');
      await insertTestBet(db.pool, { id: 's-2', roundId });
      expect(await refusal(insertTestBet(db.pool, { id: 's-3', roundId }))).toMatchObject({ constraint: DB_CONSTRAINTS.betSlotHolder });
      const { rows } = await db.pool.query(`SELECT id, status FROM bets WHERE round_id = $1 ORDER BY id`, [roundId]);
      expect(rows).toEqual([
        { id: 's-1', status: 'CANCELLED' },
        { id: 's-2', status: 'PENDING' },
      ]);
    });

    it('lets several CANCELLED rows share a slot, and never deletes them', async () => {
      const roundId = await newRound();
      for (const id of ['c-1', 'c-2', 'c-3']) {
        await insertTestBet(db.pool, { id, roundId });
        await setTestBetStatus(db.pool, id, 'ACTIVE', 'ENGINE_REGISTERED');
        await setTestBetStatus(db.pool, id, 'CANCELLED', 'PLAYER_CANCELLED');
      }
      await insertTestBet(db.pool, { id: 'c-4', roundId });
      const { rows } = await db.pool.query(`SELECT count(*)::int AS n FROM bets WHERE round_id = $1 AND status = 'CANCELLED'`, [roundId]);
      expect(rows).toEqual([{ n: 3 }]);
      expect(await refusal(db.pool.query(`DELETE FROM bets WHERE id = 'c-1'`))).toMatchObject({ code: SQLSTATE.restrictViolation });
    });

    it('keeps the slot of an ACTIVE bet whose cancellation is not committed yet (rule 2)', async () => {
      const roundId = await newRound();
      await insertTestBet(db.pool, { id: 'w-1', roundId });
      await setTestBetStatus(db.pool, 'w-1', 'ACTIVE', 'ENGINE_REGISTERED');
      expect(await refusal(insertTestBet(db.pool, { id: 'w-2', roundId }))).toMatchObject({ constraint: DB_CONSTRAINTS.betSlotHolder });
    });

    it.each(['CASHED', 'LOST', 'REFUNDED'] as const)('keeps the slot of a %s bet (rule 5)', async (status) => {
      const roundId = await newRound();
      const id = `k-${status}`;
      await insertTestBet(db.pool, { id, roundId });
      await setTestBetStatus(db.pool, id, 'ACTIVE', 'ENGINE_REGISTERED');
      if (status === 'CASHED') await cashTestBet(db.pool, id, 200, 1_000);
      if (status === 'LOST') await setTestBetStatus(db.pool, id, 'LOST', 'ROUND_CRASHED');
      if (status === 'REFUNDED') await setTestBetStatus(db.pool, id, 'REFUNDED', 'ROUND_VOIDED');
      expect(await refusal(insertTestBet(db.pool, { id: `${id}-again`, roundId }))).toMatchObject({ constraint: DB_CONSTRAINTS.betSlotHolder });
    });

    it('accepts exactly one of two simultaneous new bets on a freed slot', async () => {
      const roundId = await newRound();
      await insertTestBet(db.pool, { id: 'f-0', roundId });
      await setTestBetStatus(db.pool, 'f-0', 'CANCELLED', 'ENGINE_REFUSED');
      const results = await Promise.allSettled(
        ['f-1', 'f-2', 'f-3', 'f-4'].map((id) => inTransaction(db.pool, (client) => insertTestBet(client, { id, roundId }))),
      );
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const { rows } = await db.pool.query(`SELECT count(*)::int AS n FROM bets WHERE round_id = $1 AND status <> 'CANCELLED'`, [roundId]);
      expect(rows).toEqual([{ n: 1 }]);
    });
  });

  describe('amounts (SPEC §1, CONVENTIONS §4)', () => {
    it.each([0, -1, -500])('refuses a stake of %i', async (amount) => {
      const roundId = await newRound();
      const insert = db.pool.query(
        `INSERT INTO bets (id, round_id, player_id, slot, amount, forced_cashout_cents, exposure, request_id) VALUES ($1, $2, 'player-1', 1, $3, 100000, 1000, $1)`,
        [`a${String(Math.abs(amount))}-${amount < 0 ? 'neg' : 'zero'}`, roundId, amount],
      );
      expect(await refusal(insert)).toMatchObject({ code: SQLSTATE.checkViolation, constraint: 'bets_amount_positive' });
    });

    it('refuses a stake that is not an integer or exceeds the safe integer range', async () => {
      const roundId = await newRound();
      const insert = (id: string, amount: string, slot = 1) =>
        db.pool.query(
          `INSERT INTO bets (id, round_id, player_id, slot, amount, forced_cashout_cents, exposure, request_id) VALUES ($1, $2, 'player-1', $4, $3::numeric, 100000, greatest($3::numeric, 1000), $1)`,
          [id, roundId, amount, slot],
        );
      expect(await refusal(insert('big-1', '9007199254740992'))).toMatchObject({ constraint: 'bets_amount_positive' });
      // PostgreSQL rounds a fractional literal assigned to BIGINT: the column can only hold an integer.
      await insert('frac-1', '100.4');
      expect((await db.pool.query(`SELECT amount FROM bets WHERE id = 'frac-1'`)).rows).toEqual([{ amount: '100' }]);
    });

    it('refuses a zero or negative payout, a payout without CASHED, and a payout above amount x multiplier (R-3)', async () => {
      const roundId = await newRound();
      await insertTestBet(db.pool, { id: 'p-1', roundId, amount: 500 });
      await setTestBetStatus(db.pool, 'p-1', 'ACTIVE', 'ENGINE_REGISTERED');
      expect(await refusal(cashTestBet(db.pool, 'p-1', 237, 0))).toMatchObject({ constraint: 'bets_payout_positive' });
      expect(await refusal(cashTestBet(db.pool, 'p-1', 237, -5))).toMatchObject({ constraint: 'bets_payout_positive' });
      // floor(500 x 237 / 100) = 1 185: one franc more is refused.
      expect(await refusal(cashTestBet(db.pool, 'p-1', 237, 1_186))).toMatchObject({ constraint: 'bets_payout_bounded' });
      expect(await refusal(db.pool.query(`UPDATE bets SET status = 'CASHED', status_trigger = 'CASHOUT_DECIDED' WHERE id = 'p-1'`))).toMatchObject({
        constraint: 'bets_cashout_fields_when_cashed',
      });
      expect(await refusal(db.pool.query(`UPDATE bets SET payout = 1185, cashout_multiplier = 237 WHERE id = 'p-1'`))).toMatchObject({
        code: SQLSTATE.restrictViolation,
      });
      await cashTestBet(db.pool, 'p-1', 237, 1_185);
      // A recorded payout is never rewritten.
      expect(await refusal(db.pool.query(`UPDATE bets SET payout = 1 WHERE id = 'p-1'`))).toMatchObject({ code: SQLSTATE.restrictViolation });
    });

    it('refuses a payout above the exposure the bet was counted for in the cap of the round (migration 0009; D-031, D-070)', async () => {
      const roundId = await newRound();
      // Stake 500 counted for 1 000 (a target of 2.00x): 1 000 is the most this bet may ever pay.
      await insertTestBet(db.pool, { id: 'pe-1', roundId, amount: 500, exposure: 1_000 });
      await setTestBetStatus(db.pool, 'pe-1', 'ACTIVE', 'ENGINE_REGISTERED');
      // floor(500 x 2.37) = 1 185 respects R-3 and still exceeds the exposure.
      expect(await refusal(cashTestBet(db.pool, 'pe-1', 237, 1_185))).toMatchObject({ constraint: DB_CONSTRAINTS.betPayoutWithinExposure });
      expect(await refusal(cashTestBet(db.pool, 'pe-1', 237, 1_001))).toMatchObject({ constraint: DB_CONSTRAINTS.betPayoutWithinExposure });
      await cashTestBet(db.pool, 'pe-1', 200, 1_000);
      expect((await db.pool.query(`SELECT status, payout FROM bets WHERE id = 'pe-1'`)).rows).toEqual([{ status: 'CASHED', payout: '1000' }]);
    });

    it.each(['amount', 'player_id', 'round_id', 'slot', 'auto_cashout', 'exposure', 'request_id', 'forced_cashout_cents'])(
      'never lets %s of a recorded bet change (D-027)',
      async (column) => {
        const roundId = await newRound();
        const otherRound = await newRound();
        const id = `i-${column.replace(/_/g, '-')}`;
        await insertTestBet(db.pool, { id, roundId });
        const value: Record<string, unknown> = {
          amount: 1,
          player_id: 'player-2',
          round_id: otherRound,
          slot: 2,
          auto_cashout: 150,
          exposure: 2_000,
          request_id: 'other-request',
          forced_cashout_cents: 200,
        };
        expect(await refusal(db.pool.query(`UPDATE bets SET ${column} = $2 WHERE id = $1`, [id, value[column]]))).toMatchObject({
          code: SQLSTATE.restrictViolation,
        });
      },
    );
  });

  describe('status (BET_STATUS_TRANSITIONS, D-027)', () => {
    it('creates a bet PENDING only', async () => {
      const roundId = await newRound();
      const insert = db.pool.query(
        `INSERT INTO bets (id, round_id, player_id, slot, amount, forced_cashout_cents, exposure, status, status_trigger, request_id)
         VALUES ('n-1', $1, 'player-1', 1, 500, 100000, 1000, 'ACTIVE', 'ENGINE_REGISTERED', 'req-n-1')`,
        [roundId],
      );
      expect(await refusal(insert)).toMatchObject({ code: SQLSTATE.restrictViolation });
    });

    it('accepts every transition of the table with its trigger, and refuses every other (from, to, trigger)', async () => {
      const allowed = new Set(DB_BET_STATUS_TRANSITIONS.map((t) => `${t.from}>${t.to}:${t.trigger}`));
      const reach: Record<string, readonly (readonly [string, string])[]> = {
        PENDING: [],
        ACTIVE: [['ACTIVE', 'ENGINE_REGISTERED']],
        CASHED: [['ACTIVE', 'ENGINE_REGISTERED'], ['CASHED', 'CASHOUT_DECIDED']],
        LOST: [['ACTIVE', 'ENGINE_REGISTERED'], ['LOST', 'ROUND_CRASHED']],
        CANCELLED: [['CANCELLED', 'DEBIT_REFUSED']],
        REFUNDED: [['REFUNDED', 'ROUND_VOIDED']],
      };
      let counter = 0;
      let accepted = 0;
      let refused = 0;
      for (const from of DB_BET_STATUSES) {
        const roundId = await newRound();
        for (const to of DB_BET_STATUSES) {
          if (to === from) continue;
          for (const trigger of DB_BET_TRANSITION_TRIGGERS) {
            const id = `t-${String((counter += 1))}`;
            await insertTestBet(db.pool, { id, roundId, playerId: `player-${String(counter)}` });
            // Since 0007 the engine answers a submitted bet only (D-064): the bet is marked first
            // wherever the path, or the attempt itself, is an answer of the engine.
            if (from !== 'PENDING' ? reach[from]?.[0]?.[1] === 'ENGINE_REGISTERED' : trigger.startsWith('ENGINE_')) {
              await submitTestBet(db.pool, id);
            }
            for (const [status, by] of reach[from] ?? []) {
              await db.pool.query(
                `UPDATE bets SET status = $2, status_trigger = $3, cashout_multiplier = $4, payout = $5 WHERE id = $1`,
                [id, status, by, status === 'CASHED' ? 200 : null, status === 'CASHED' ? 1_000 : null],
              );
            }
            const attempt = db.pool.query(
              `UPDATE bets SET status = $2, status_trigger = $3, cashout_multiplier = $4, payout = $5 WHERE id = $1`,
              [id, to, to === 'PENDING' ? null : trigger, to === 'CASHED' ? 200 : null, to === 'CASHED' ? 1_000 : null],
            );
            const label = `${from}>${to}:${trigger}`;
            if (allowed.has(label)) {
              await attempt;
              expect(await statusOf(id), label).toBe(to);
              accepted += 1;
            } else {
              expect((await refusal(attempt)).code, label).toMatch(/^23/);
              expect(await statusOf(id), label).toBe(from);
              refused += 1;
            }
          }
        }
      }
      expect(accepted).toBe(DB_BET_STATUS_TRANSITIONS.length);
      expect(accepted + refused).toBe(6 * 5 * 8);
    });

    it('traces every status change by itself, and the trace cannot be written or rewritten by hand (D-027)', async () => {
      const roundId = await newRound();
      await insertTestBet(db.pool, { id: 'h-1', roundId });
      await setTestBetStatus(db.pool, 'h-1', 'ACTIVE', 'ENGINE_REGISTERED');
      // An update that changes nothing leaves no trace.
      await db.pool.query(`UPDATE bets SET status = 'ACTIVE' WHERE id = 'h-1'`);
      await cashTestBet(db.pool, 'h-1', 150, 750);
      const { rows } = await db.pool.query(`SELECT from_status, to_status, status_trigger FROM bet_status_history WHERE bet_id = 'h-1' ORDER BY id`);
      expect(rows).toEqual([
        { from_status: null, to_status: 'PENDING', status_trigger: null },
        { from_status: 'PENDING', to_status: 'ACTIVE', status_trigger: 'ENGINE_REGISTERED' },
        { from_status: 'ACTIVE', to_status: 'CASHED', status_trigger: 'CASHOUT_DECIDED' },
      ]);
      expect(await refusal(db.pool.query(`INSERT INTO bet_status_history (bet_id, to_status) VALUES ('h-1', 'LOST')`))).toMatchObject({
        code: SQLSTATE.restrictViolation,
      });
      expect(await refusal(db.pool.query(`UPDATE bet_status_history SET to_status = 'LOST' WHERE bet_id = 'h-1'`))).toMatchObject({
        code: SQLSTATE.restrictViolation,
      });
      expect(await refusal(db.pool.query(`DELETE FROM bet_status_history WHERE bet_id = 'h-1'`))).toMatchObject({
        code: SQLSTATE.restrictViolation,
      });
    });
  });

  describe('exposure counter of the round (D-061; D-054, rule 6)', () => {
    it('creates the counter with the round, at zero, with the cap of the round configuration', async () => {
      const roundId = await newRound({ maxRoundExposure: 12_345 });
      const { rows } = await db.pool.query(`SELECT max_exposure, exposure FROM round_exposure WHERE round_id = $1`, [roundId]);
      expect(rows).toEqual([{ max_exposure: '12345', exposure: '0' }]);
    });

    it('refuses a round whose configuration has no usable maxRoundExposure', async () => {
      for (const cap of [0, -5, 1.5, '1000', null]) {
        expect((await refusal(newRound({ maxRoundExposure: cap }))).code, String(cap)).toBe(SQLSTATE.checkViolation);
      }
    });

    it('adds the exposure of a recorded bet and refuses the bet that would exceed the cap', async () => {
      const roundId = await newRound({ maxRoundExposure: 10_000 });
      await insertTestBet(db.pool, { id: 'e-1', roundId, exposure: 6_000 });
      await insertTestBet(db.pool, { id: 'e-2', roundId, playerId: 'player-2', exposure: 4_000 });
      expect(await exposureOf(roundId)).toBe(10_000);
      const over = insertTestBet(db.pool, { id: 'e-3', roundId, playerId: 'player-3', exposure: 500 });
      expect(await refusal(over)).toEqual(expect.objectContaining({ code: SQLSTATE.checkViolation, constraint: DB_CONSTRAINTS.roundExposureCap }));
      expect(await statusOf('e-3')).toBeUndefined();
      expect(await exposureOf(roundId)).toBe(10_000);
    });

    it('removes the exposure of a bet that becomes CANCELLED, in the same transaction, and of no other status', async () => {
      const roundId = await newRound({ maxRoundExposure: 10_000 });
      await insertTestBet(db.pool, { id: 'x-1', roundId, exposure: 6_000 });
      await insertTestBet(db.pool, { id: 'x-2', roundId, playerId: 'player-2', exposure: 4_000 });
      await setTestBetStatus(db.pool, 'x-2', 'ACTIVE', 'ENGINE_REGISTERED');
      await setTestBetStatus(db.pool, 'x-2', 'REFUNDED', 'ROUND_VOIDED');
      expect(await exposureOf(roundId)).toBe(10_000);

      // Rolled back cancellation: the counter does not move.
      await inTransaction(db.pool, async (client) => {
        await setTestBetStatus(client, 'x-1', 'CANCELLED', 'DEBIT_REFUSED');
        throw new Error('rollback');
      }).catch(() => undefined);
      expect(await exposureOf(roundId)).toBe(10_000);

      await setTestBetStatus(db.pool, 'x-1', 'CANCELLED', 'DEBIT_REFUSED');
      expect(await exposureOf(roundId)).toBe(4_000);
      // The freed room is usable at once (D-054, rule 6).
      await insertTestBet(db.pool, { id: 'x-3', roundId, exposure: 6_000 });
      expect(await exposureOf(roundId)).toBe(10_000);
    });

    it('lets exactly one of two simultaneous increments pass at the edge of the cap', async () => {
      const roundId = await newRound({ maxRoundExposure: 10_000 });
      await insertTestBet(db.pool, { id: 'z-0', roundId, playerId: 'player-0', exposure: 9_000 });
      // Each transaction stays open a moment after its insert, so that the two really overlap.
      const place = (id: string, playerId: string) =>
        inTransaction(db.pool, async (client) => {
          await insertTestBet(client, { id, roundId, playerId, exposure: 1_000 });
          await client.query('SELECT pg_sleep(0.2)');
        });
      const results = await Promise.allSettled([place('z-1', 'player-1'), place('z-2', 'player-2')]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const failure = results.find((result) => result.status === 'rejected');
      expect(failure).toMatchObject({ reason: { constraint: DB_CONSTRAINTS.roundExposureCap } });
      expect(await exposureOf(roundId)).toBe(10_000);
    });

    it('never exceeds the cap under 50 simultaneous bets, and the counter equals the sum of the bets recorded', async () => {
      const roundId = await newRound({ maxRoundExposure: 20_000 });
      const results = await Promise.allSettled(
        Array.from({ length: 50 }, (_, index) =>
          insertTestBet(db.pool, { id: `m-${String(index)}`, roundId, playerId: `crowd-${String(index)}`, exposure: 1_500 }),
        ),
      );
      // 13 x 1 500 = 19 500 fits; a fourteenth would reach 21 000.
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(13);
      const { rows } = await db.pool.query<{ total: string }>(
        `SELECT coalesce(sum(exposure), 0) AS total FROM bets WHERE round_id = $1 AND status <> 'CANCELLED'`,
        [roundId],
      );
      expect(Number(rows[0]?.total)).toBe(19_500);
      expect(await exposureOf(roundId)).toBe(19_500);
    });

    it('cannot be moved by hand: only the triggers of bets write the counter', async () => {
      const roundId = await newRound();
      expect(await refusal(db.pool.query(`UPDATE round_exposure SET exposure = 0 WHERE round_id = $1`, [roundId]))).toMatchObject({
        code: SQLSTATE.restrictViolation,
      });
      expect(await refusal(db.pool.query(`UPDATE round_exposure SET max_exposure = max_exposure * 2 WHERE round_id = $1`, [roundId]))).toMatchObject({
        code: SQLSTATE.restrictViolation,
      });
      expect(await refusal(db.pool.query(`DELETE FROM round_exposure WHERE round_id = $1`, [roundId]))).toMatchObject({
        code: SQLSTATE.restrictViolation,
      });
    });
  });
});
