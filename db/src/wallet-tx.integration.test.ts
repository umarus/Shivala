import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEBITS_TO_WATCH_SQL, PENDING_WALLET_TX_SQL } from './queries.js';
import { DB_CONSTRAINTS, FINAL_WALLET_TX_STATUSES, WALLET_TX_STATUSES } from './schema.js';
import type { TestDatabase } from './test-database.js';
import {
  cashTestBet,
  createTestDatabase,
  insertTestBet,
  insertTestRound,
  insertTestWalletTx,
  inTransaction,
  readIntegrationDatabaseUrl,
  refusal,
  setTestBetStatus,
  SQLSTATE,
} from './test-database.js';

// Integration: needs PostgreSQL (DATABASE_URL). Skipped without it; never part of `npm test`.
const adminUrl = readIntegrationDatabaseUrl();

describe.skipIf(adminUrl === undefined)('table wallet_tx (J2-M1; SPEC §7; D-027, D-034, D-050, D-057, D-062)', () => {
  let db: TestDatabase;
  let roundId: string;
  let counter = 0;

  /** A PENDING bet of 500 with its debit row. */
  const newBet = async (): Promise<string> => {
    const id = `bet-${String((counter += 1))}`;
    await insertTestBet(db.pool, { id, roundId, playerId: `player-${String(counter)}`, amount: 500 });
    await insertTestWalletTx(db.pool, id, 'DEBIT', 500);
    return id;
  };
  const setStatus = (txId: string, status: string, attempts: number, walletCode: string | null = null) =>
    db.pool.query(`UPDATE wallet_tx SET status = $2, attempts = $3, wallet_code = $4 WHERE tx_id = $1`, [txId, status, attempts, walletCode]);
  const rowOf = async (txId: string) =>
    (await db.pool.query(`SELECT status, attempts, wallet_code, amount FROM wallet_tx WHERE tx_id = $1`, [txId])).rows[0] as unknown;

  beforeAll(async () => {
    db = await createTestDatabase(adminUrl ?? '');
    roundId = await insertTestRound(db.pool, { index: 1 });
  });
  afterAll(async () => {
    await db.drop();
  });

  it('refuses the same tx_id twice: one movement of each type per bet (D-034)', async () => {
    const betId = await newBet();
    expect(await refusal(insertTestWalletTx(db.pool, betId, 'DEBIT', 500))).toEqual(
      expect.objectContaining({ code: SQLSTATE.uniqueViolation, constraint: DB_CONSTRAINTS.walletTxId }),
    );
    const { rows } = await db.pool.query(`SELECT count(*)::int AS n FROM wallet_tx WHERE bet_id = $1`, [betId]);
    expect(rows).toEqual([{ n: 1 }]);
  });

  it('refuses a tx_id that is not derived from the bet and the movement type (deriveTxId)', async () => {
    const betId = await newBet();
    for (const txId of [`${betId}:credit`, `other:rollback`, `${betId}:ROLLBACK`, `${betId}:rollback:2`, 'random-uuid']) {
      const insert = db.pool.query(`INSERT INTO wallet_tx (tx_id, bet_id, type, amount) VALUES ($1, $2, 'ROLLBACK', 500)`, [txId, betId]);
      expect(await refusal(insert), txId).toMatchObject({ constraint: 'wallet_tx_tx_id_derived' });
    }
  });

  it.each([0, -1])('refuses an amount of %i', async (amount) => {
    const id = `amount-${String((counter += 1))}`;
    await insertTestBet(db.pool, { id, roundId, playerId: `player-${id}` });
    expect(await refusal(insertTestWalletTx(db.pool, id, 'DEBIT', amount))).toMatchObject({
      code: SQLSTATE.checkViolation,
      constraint: 'wallet_tx_amount_positive',
    });
  });

  it('refuses a movement for an unknown bet, an unknown type and an unknown status', async () => {
    expect(await refusal(insertTestWalletTx(db.pool, 'no-such-bet', 'DEBIT', 500))).toMatchObject({ code: SQLSTATE.foreignKeyViolation });
    const betId = await newBet();
    const unknownType = db.pool.query(`INSERT INTO wallet_tx (tx_id, bet_id, type, amount) VALUES ($1, $2, 'BONUS', 500)`, [`${betId}:bonus`, betId]);
    expect(await refusal(unknownType)).toMatchObject({ constraint: 'wallet_tx_type_valid' });
    expect(await refusal(setStatus(`${betId}:debit`, 'DONE', 1))).toMatchObject({ constraint: 'wallet_tx_status_valid' });
  });

  it('creates a movement PENDING with no attempt, whatever the caller sends', async () => {
    const id = `bet-${String((counter += 1))}`;
    await insertTestBet(db.pool, { id, roundId, playerId: `player-${id}` });
    const insert = db.pool.query(`INSERT INTO wallet_tx (tx_id, bet_id, type, amount, status, attempts) VALUES ($1, $2, 'DEBIT', 500, 'SUCCEEDED', 1)`, [
      `${id}:debit`,
      id,
    ]);
    expect(await refusal(insert)).toMatchObject({ code: SQLSTATE.restrictViolation });
  });

  it('tells apart done, pending, refused, not applicable and never known (D-050, D-057, D-062)', async () => {
    expect(WALLET_TX_STATUSES).toEqual(['PENDING', 'SUCCEEDED', 'REFUSED', 'NOT_APPLICABLE', 'UNRESOLVED']);
    const done = await newBet();
    await setStatus(`${done}:debit`, 'SUCCEEDED', 1);
    const refused = await newBet();
    await setStatus(`${refused}:debit`, 'REFUSED', 1, 'INSUFFICIENT_FUNDS');
    expect(await rowOf(`${refused}:debit`)).toEqual({ status: 'REFUSED', attempts: 1, wallet_code: 'INSUFFICIENT_FUNDS', amount: '500' });

    // Debit never answered, bet refused at betting close, rollback answered DEBIT_NOT_FOUND.
    const unknown = await newBet();
    await setStatus(`${unknown}:debit`, 'PENDING', 2);
    await inTransaction(db.pool, async (client) => {
      await setTestBetStatus(client, unknown, 'CANCELLED', 'DEBIT_UNRESOLVED_AT_CLOSE');
      await client.query(`UPDATE wallet_tx SET status = 'UNRESOLVED' WHERE tx_id = $1`, [`${unknown}:debit`]);
      await insertTestWalletTx(client, unknown, 'ROLLBACK', 500);
    });
    await setStatus(`${unknown}:rollback`, 'NOT_APPLICABLE', 1, 'DEBIT_NOT_FOUND');
    expect(await rowOf(`${unknown}:rollback`)).toMatchObject({ status: 'NOT_APPLICABLE', wallet_code: 'DEBIT_NOT_FOUND' });
    expect(await rowOf(`${unknown}:debit`)).toMatchObject({ status: 'UNRESOLVED', attempts: 2 });
  });

  it('keeps UNRESOLVED for debits and never marks a credit NOT_APPLICABLE', async () => {
    const betId = await newBet();
    await setTestBetStatus(db.pool, betId, 'ACTIVE', 'ENGINE_REGISTERED');
    await inTransaction(db.pool, async (client) => {
      await cashTestBet(client, betId, 200, 1_000);
      await insertTestWalletTx(client, betId, 'CREDIT', 1_000);
    });
    expect(await refusal(setStatus(`${betId}:credit`, 'UNRESOLVED', 1))).toMatchObject({ constraint: 'wallet_tx_unresolved_is_a_debit' });
    expect(await refusal(setStatus(`${betId}:credit`, 'NOT_APPLICABLE', 1))).toMatchObject({ constraint: 'wallet_tx_credit_always_due' });
  });

  it('lists the debits to watch: unresolved debits only, with their bet, player and round (D-057, W-5)', async () => {
    const { rows } = await db.pool.query(DEBITS_TO_WATCH_SQL);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tx_id: expect.stringMatching(/^bet-\d+:debit$/) as unknown, amount: '500', attempts: 2, round_id: roundId });
    // Settled by the reconciliation: the debit leaves the list, and the change is traced.
    const txId = (rows[0] as { tx_id: string }).tx_id;
    await db.pool.query(`UPDATE wallet_tx SET status = 'NOT_APPLICABLE' WHERE tx_id = $1`, [txId]);
    expect((await db.pool.query(DEBITS_TO_WATCH_SQL)).rows).toEqual([]);
  });

  it('never replays an unresolved debit: no attempt, no way back to PENDING (D-057, W-1, W-6)', async () => {
    const betId = await newBet();
    await setStatus(`${betId}:debit`, 'UNRESOLVED', 0);
    expect(await refusal(setStatus(`${betId}:debit`, 'PENDING', 0))).toMatchObject({ code: SQLSTATE.restrictViolation });
    expect(await refusal(setStatus(`${betId}:debit`, 'UNRESOLVED', 1))).toMatchObject({ code: SQLSTATE.restrictViolation });
    expect(await refusal(setStatus(`${betId}:debit`, 'SUCCEEDED', 1))).toMatchObject({ code: SQLSTATE.restrictViolation });
    await setStatus(`${betId}:debit`, 'SUCCEEDED', 0);
  });

  it.each(FINAL_WALLET_TX_STATUSES)('never reopens nor rewrites a movement in the final status %s', async (finalStatus) => {
    const betId = await newBet();
    const txId = `${betId}:debit`;
    await setStatus(txId, 'PENDING', 3);
    await setStatus(txId, 'UNRESOLVED', 3);
    await setStatus(txId, finalStatus, 3, 'SOME_CODE');
    for (const status of WALLET_TX_STATUSES.filter((candidate) => candidate !== finalStatus)) {
      expect(await refusal(setStatus(txId, status, 3, 'SOME_CODE')), status).toMatchObject({ code: SQLSTATE.restrictViolation });
    }
    expect(await refusal(setStatus(txId, finalStatus, 4, 'SOME_CODE'))).toMatchObject({ code: SQLSTATE.restrictViolation });
    expect(await refusal(setStatus(txId, finalStatus, 3, 'OTHER_CODE'))).toMatchObject({ code: SQLSTATE.restrictViolation });
    expect(await rowOf(txId)).toMatchObject({ status: finalStatus, attempts: 3, wallet_code: 'SOME_CODE' });
  });

  it('never changes the identity or the amount of a movement, never lowers attempts, never deletes (D-027)', async () => {
    const betId = await newBet();
    const other = await newBet();
    const txId = `${betId}:debit`;
    await setStatus(txId, 'PENDING', 5);
    for (const statement of [
      `UPDATE wallet_tx SET amount = 1 WHERE tx_id = '${txId}'`,
      `UPDATE wallet_tx SET bet_id = '${other}' WHERE tx_id = '${txId}'`,
      `UPDATE wallet_tx SET type = 'CREDIT' WHERE tx_id = '${txId}'`,
      `UPDATE wallet_tx SET attempts = 4 WHERE tx_id = '${txId}'`,
      `DELETE FROM wallet_tx WHERE tx_id = '${txId}'`,
    ]) {
      expect((await refusal(db.pool.query(statement))).code, statement).toMatch(/^23/);
    }
    expect(await rowOf(txId)).toMatchObject({ status: 'PENDING', attempts: 5, amount: '500' });
  });

  it('counts eleven attempts for a credit that fails ten times then succeeds, and traces each one (D-027)', async () => {
    const betId = await newBet();
    await setTestBetStatus(db.pool, betId, 'ACTIVE', 'ENGINE_REGISTERED');
    await inTransaction(db.pool, async (client) => {
      await cashTestBet(client, betId, 237, 1_185);
      await insertTestWalletTx(client, betId, 'CREDIT', 1_185);
    });
    const txId = `${betId}:credit`;
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      await setStatus(txId, 'PENDING', attempt);
    }
    await setStatus(txId, 'SUCCEEDED', 11);
    const { rows } = await db.pool.query<{ from_status: string | null; to_status: string; attempts: number }>(
      `SELECT from_status, to_status, attempts FROM wallet_tx_history WHERE tx_id = $1 ORDER BY id`,
      [txId],
    );
    expect(rows).toHaveLength(12);
    expect(rows[0]).toEqual({ from_status: null, to_status: 'PENDING', attempts: 0 });
    expect(rows.at(-1)).toEqual({ from_status: 'PENDING', to_status: 'SUCCEEDED', attempts: 11 });
    expect(rows.map((row) => row.attempts)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(await refusal(db.pool.query(`UPDATE wallet_tx_history SET attempts = 1 WHERE tx_id = $1`, [txId]))).toMatchObject({
      code: SQLSTATE.restrictViolation,
    });
    expect(await refusal(db.pool.query(`DELETE FROM wallet_tx_history WHERE tx_id = $1`, [txId]))).toMatchObject({ code: SQLSTATE.restrictViolation });
    expect(await refusal(db.pool.query(`INSERT INTO wallet_tx_history (tx_id, to_status, attempts) VALUES ($1, 'REFUSED', 12)`, [txId]))).toMatchObject({
      code: SQLSTATE.restrictViolation,
    });
  });

  it('lists the movements still to send or replay, oldest first, for the rebuild of the credit queue', async () => {
    const { rows } = await db.pool.query<{ tx_id: string }>(PENDING_WALLET_TX_SQL);
    const statuses = await db.pool.query<{ tx_id: string }>(`SELECT tx_id FROM wallet_tx WHERE status = 'PENDING' ORDER BY created_at, tx_id`);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((row) => row.tx_id)).toEqual(statuses.rows.map((row) => row.tx_id));
  });

  describe('a movement agrees with its bet when the transaction commits', () => {
    it('refuses a debit or a rollback whose amount is not the stake', async () => {
      const id = `bet-${String((counter += 1))}`;
      await insertTestBet(db.pool, { id, roundId, playerId: `player-${id}`, amount: 500 });
      expect(await refusal(insertTestWalletTx(db.pool, id, 'DEBIT', 501))).toMatchObject({ constraint: DB_CONSTRAINTS.walletTxAgreesWithBet });
      await insertTestWalletTx(db.pool, id, 'DEBIT', 500);
      const rollback = inTransaction(db.pool, async (client) => {
        await setTestBetStatus(client, id, 'CANCELLED', 'ENGINE_REFUSED');
        await insertTestWalletTx(client, id, 'ROLLBACK', 499);
      });
      expect(await refusal(rollback)).toMatchObject({ constraint: DB_CONSTRAINTS.walletTxAgreesWithBet });
      // The whole transaction was refused: the bet is still PENDING.
      expect((await db.pool.query(`SELECT status FROM bets WHERE id = $1`, [id])).rows).toEqual([{ status: 'PENDING' }]);
    });

    it('refuses a rollback for a bet that still plays, and accepts it with the cancellation, in either order', async () => {
      const betId = await newBet();
      await setTestBetStatus(db.pool, betId, 'ACTIVE', 'ENGINE_REGISTERED');
      expect(await refusal(insertTestWalletTx(db.pool, betId, 'ROLLBACK', 500))).toMatchObject({ constraint: DB_CONSTRAINTS.walletTxAgreesWithBet });
      await inTransaction(db.pool, async (client) => {
        await insertTestWalletTx(client, betId, 'ROLLBACK', 500);
        await setTestBetStatus(client, betId, 'CANCELLED', 'PLAYER_CANCELLED');
      });
      expect(await rowOf(`${betId}:rollback`)).toMatchObject({ status: 'PENDING', amount: '500' });
    });

    it('refuses a credit for a bet that is not CASHED, and a credit that is not exactly its payout', async () => {
      const betId = await newBet();
      await setTestBetStatus(db.pool, betId, 'ACTIVE', 'ENGINE_REGISTERED');
      expect(await refusal(insertTestWalletTx(db.pool, betId, 'CREDIT', 1_185))).toMatchObject({ constraint: DB_CONSTRAINTS.walletTxAgreesWithBet });
      await cashTestBet(db.pool, betId, 237, 1_185);
      for (const amount of [1_184, 1_186, 500]) {
        expect(await refusal(insertTestWalletTx(db.pool, betId, 'CREDIT', amount)), String(amount)).toMatchObject({
          constraint: DB_CONSTRAINTS.walletTxAgreesWithBet,
        });
      }
      await insertTestWalletTx(db.pool, betId, 'CREDIT', 1_185);
      // Replay of the same credit: one movement only.
      expect(await refusal(insertTestWalletTx(db.pool, betId, 'CREDIT', 1_185))).toMatchObject({ constraint: DB_CONSTRAINTS.walletTxId });
    });

    it('never gives a bet both a credit and a rollback (WALLET-API §2.2)', async () => {
      const cashed = await newBet();
      await setTestBetStatus(db.pool, cashed, 'ACTIVE', 'ENGINE_REGISTERED');
      await cashTestBet(db.pool, cashed, 200, 1_000);
      await insertTestWalletTx(db.pool, cashed, 'CREDIT', 1_000);
      expect(await refusal(insertTestWalletTx(db.pool, cashed, 'ROLLBACK', 500))).toMatchObject({ constraint: DB_CONSTRAINTS.walletTxAgreesWithBet });

      const refunded = await newBet();
      await inTransaction(db.pool, async (client) => {
        await setTestBetStatus(client, refunded, 'REFUNDED', 'ROUND_VOIDED');
        await insertTestWalletTx(client, refunded, 'ROLLBACK', 500);
      });
      expect(await refusal(insertTestWalletTx(db.pool, refunded, 'CREDIT', 500))).toMatchObject({ constraint: DB_CONSTRAINTS.walletTxAgreesWithBet });
    });
  });
});
