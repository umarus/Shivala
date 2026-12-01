import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BETS_OWING_SUBMISSION_SQL, RECORD_REFUSED_CREDIT_PAYOUT_SQL, REFUSED_CREDIT_TOTALS_SQL, REFUSED_CREDITS_SQL } from './queries.js';
import { DB_CONSTRAINTS } from './schema.js';
import type { TestDatabase } from './test-database.js';
import {
  cashTestBet,
  createTestDatabase,
  inTransaction,
  insertTestBet,
  insertTestRound,
  insertTestWalletTx,
  readIntegrationDatabaseUrl,
  refusal,
  setTestBetStatus,
  SQLSTATE,
  startTestRound,
  submitTestBet,
  voidTestRound,
} from './test-database.js';

// Integration: needs PostgreSQL (DATABASE_URL). Skipped without it; never part of `npm test`.
const adminUrl = readIntegrationDatabaseUrl();

describe.skipIf(adminUrl === undefined)('migration 0007: opening decisions of milestone 2 (D-063 to D-066)', () => {
  let db: TestDatabase;
  let nextRound = 100;

  const newRound = async (): Promise<{ id: string; index: number }> => {
    const index = nextRound++;
    return { id: await insertTestRound(db.pool, { index }), index };
  };
  const debitSucceeded = async (betId: string): Promise<void> => {
    await insertTestWalletTx(db.pool, betId, 'DEBIT', 500);
    await db.pool.query(`UPDATE wallet_tx SET status = 'SUCCEEDED', attempts = 1 WHERE tx_id = $1`, [`${betId}:debit`]);
  };
  const mark = (betId: string) => db.pool.query(`UPDATE bets SET submitted_at = '2001-01-01T00:00:00Z' WHERE id = $1`, [betId]);

  beforeAll(async () => {
    db = await createTestDatabase(adminUrl ?? '');
  });
  afterAll(async () => {
    await db.drop();
  });

  describe('D-064: the mark "submitted to the engine"', () => {
    it('is stamped by the database clock, whatever the caller sends, and is set once', async () => {
      const round = await newRound();
      await insertTestBet(db.pool, { id: 's-1', roundId: round.id });
      await debitSucceeded('s-1');
      await mark('s-1');
      const { rows } = await db.pool.query<{ fresh: boolean }>(
        `SELECT submitted_at > now() - interval '1 minute' AS fresh FROM bets WHERE id = 's-1'`,
      );
      expect(rows).toEqual([{ fresh: true }]);
      expect(await refusal(db.pool.query(`UPDATE bets SET submitted_at = now() WHERE id = 's-1'`))).toMatchObject({ code: SQLSTATE.restrictViolation });
      expect(await refusal(db.pool.query(`UPDATE bets SET submitted_at = NULL WHERE id = 's-1'`))).toMatchObject({ code: SQLSTATE.restrictViolation });
    });

    it('refuses a bet created already marked', async () => {
      const round = await newRound();
      const created = db.pool.query(
        `INSERT INTO bets (id, round_id, player_id, slot, amount, forced_cashout_cents, exposure, request_id, submitted_at)
         VALUES ('s-2', $1, 'player-1', 1, 500, 100000, 1000, 'req-s-2', now())`,
        [round.id],
      );
      expect(await refusal(created)).toMatchObject({ code: SQLSTATE.restrictViolation });
    });

    it('refuses the mark while the debit has not succeeded (S-1)', async () => {
      const round = await newRound();
      await insertTestBet(db.pool, { id: 's-3', roundId: round.id });
      expect(await refusal(mark('s-3'))).toMatchObject({ constraint: DB_CONSTRAINTS.betSubmissionAfterDebit });
      await insertTestWalletTx(db.pool, 's-3', 'DEBIT', 500);
      expect(await refusal(mark('s-3'))).toMatchObject({ constraint: DB_CONSTRAINTS.betSubmissionAfterDebit });
      await db.pool.query(`UPDATE wallet_tx SET status = 'UNRESOLVED' WHERE tx_id = 's-3:debit'`);
      expect(await refusal(mark('s-3'))).toMatchObject({ constraint: DB_CONSTRAINTS.betSubmissionAfterDebit });
    });

    it('refuses the mark once the round started, and once it is voided (S-1, S-3, O-7)', async () => {
      const started = await newRound();
      await insertTestBet(db.pool, { id: 's-4', roundId: started.id });
      await debitSucceeded('s-4');
      await startTestRound(db.pool, started.id);
      expect(await refusal(mark('s-4'))).toMatchObject({ constraint: DB_CONSTRAINTS.betSubmissionWhileBetting });

      const voided = await newRound();
      await insertTestBet(db.pool, { id: 's-5', roundId: voided.id });
      await debitSucceeded('s-5');
      await voidTestRound(db.pool, voided.id, voided.index, 'BETTING');
      expect(await refusal(mark('s-5'))).toMatchObject({ constraint: DB_CONSTRAINTS.betSubmissionWhileBetting });
    });

    it('serialises the mark with the start of the round: a mark that waits for the start is refused', async () => {
      const round = await newRound();
      await insertTestBet(db.pool, { id: 's-6', roundId: round.id });
      await debitSucceeded('s-6');
      let pendingMark: Promise<unknown> | undefined;
      await inTransaction(db.pool, async (client) => {
        await startTestRound(client, round.id);
        // The mark needs the row of the round, held by this transaction: it waits.
        pendingMark = refusal(mark('s-6'));
        await new Promise((resolve) => setTimeout(resolve, 200));
        const { rows } = await client.query(`SELECT submitted_at FROM bets WHERE id = 's-6'`);
        expect(rows).toEqual([{ submitted_at: null }]);
      });
      expect(await pendingMark).toMatchObject({ constraint: DB_CONSTRAINTS.betSubmissionWhileBetting });
    });

    it('refuses the mark on a bet that is no longer PENDING', async () => {
      const round = await newRound();
      await insertTestBet(db.pool, { id: 's-7', roundId: round.id });
      await debitSucceeded('s-7');
      await setTestBetStatus(db.pool, 's-7', 'CANCELLED', 'DEBIT_UNRESOLVED_AT_CLOSE');
      expect(await refusal(mark('s-7'))).toMatchObject({ constraint: DB_CONSTRAINTS.betSubmissionOfPendingBet });
    });

    it('lets the engine answer a submitted bet only: ACTIVE or ENGINE_REFUSED on an unsubmitted bet is refused (S-6)', async () => {
      const round = await newRound();
      for (const [id, status, trigger] of [['s-8', 'ACTIVE', 'ENGINE_REGISTERED'], ['s-9', 'CANCELLED', 'ENGINE_REFUSED']] as const) {
        await insertTestBet(db.pool, { id, roundId: round.id, playerId: `player-${id}` });
        await debitSucceeded(id);
        const change = db.pool.query(`UPDATE bets SET status = $2, status_trigger = $3 WHERE id = $1`, [id, status, trigger]);
        expect(await refusal(change), id).toMatchObject({ constraint: DB_CONSTRAINTS.betEngineAnswerNeedsSubmission });
        await mark(id);
        await db.pool.query(`UPDATE bets SET status = $2, status_trigger = $3 WHERE id = $1`, [id, status, trigger]);
      }
    });

    it('never cancels a submitted bet for its debit: it waits for the engine (O-6)', async () => {
      const round = await newRound();
      await insertTestBet(db.pool, { id: 's-10', roundId: round.id });
      await submitTestBet(db.pool, 's-10');
      for (const trigger of ['DEBIT_REFUSED', 'DEBIT_UNRESOLVED_AT_CLOSE']) {
        const change = db.pool.query(`UPDATE bets SET status = 'CANCELLED', status_trigger = $1 WHERE id = 's-10'`, [trigger]);
        expect(await refusal(change), trigger).toMatchObject({ constraint: DB_CONSTRAINTS.betSubmittedWaitsForEngine });
      }
    });

    it('keeps the instant of the last emission after the mark and never moves it back; lists the bets that owe their event (S-4)', async () => {
      const round = await newRound();
      await insertTestBet(db.pool, { id: 's-11', roundId: round.id, playerId: 'player-s-11' });
      await insertTestBet(db.pool, { id: 's-12', roundId: round.id, playerId: 'player-s-12' });
      expect(await refusal(db.pool.query(`UPDATE bets SET submission_last_sent_at = now() WHERE id = 's-11'`))).toMatchObject({
        code: SQLSTATE.checkViolation,
      });
      await submitTestBet(db.pool, 's-11');
      await submitTestBet(db.pool, 's-12');
      const owing = async (minAgeMs: number) =>
        (await db.pool.query<{ id: string }>(BETS_OWING_SUBMISSION_SQL, [minAgeMs])).rows.map((row) => row.id).filter((id) => ['s-11', 's-12'].includes(id));
      expect(await owing(2_000)).toEqual(['s-11', 's-12']);

      await db.pool.query(`UPDATE bets SET submission_last_sent_at = clock_timestamp() WHERE id = 's-11'`);
      expect(await owing(2_000)).toEqual(['s-12']);
      expect(await owing(0)).toEqual(['s-11', 's-12']);
      expect(await refusal(db.pool.query(`UPDATE bets SET submission_last_sent_at = submitted_at WHERE id = 's-11'`))).toMatchObject({
        code: SQLSTATE.restrictViolation,
      });

      // An answer of the engine takes the bet out of the list for good.
      await setTestBetStatus(db.pool, 's-12', 'ACTIVE', 'ENGINE_REGISTERED');
      expect(await owing(0)).toEqual(['s-11']);
    });
  });

  describe('D-065: events set aside as CONFLICT', () => {
    const insert = (seq: number, eventId: string) =>
      db.pool.query(
        `INSERT INTO engine_event_conflicts (seq, engine_epoch, event_id, event_type, event) VALUES ($1, 2, $2, 'engine.cashout_decided', $3)
         ON CONFLICT DO NOTHING`,
        [seq, eventId, JSON.stringify({ type: 'engine.cashout_decided', seq })],
      );

    it('keeps one row per (seq, epoch, eventId): the second sighting inserts nothing', async () => {
      expect((await insert(4, 'engine.cashout_decided:r-1:b-1')).rowCount).toBe(1);
      expect((await insert(4, 'engine.cashout_decided:r-1:b-1')).rowCount).toBe(0);
      expect((await insert(4, 'engine.cashout_decided:r-1:b-2')).rowCount).toBe(1);
    });

    it('is append-only', async () => {
      expect(await refusal(db.pool.query(`DELETE FROM engine_event_conflicts`))).toMatchObject({ code: SQLSTATE.restrictViolation });
      expect(await refusal(db.pool.query(`UPDATE engine_event_conflicts SET seq = 9`))).toMatchObject({ code: SQLSTATE.restrictViolation });
    });

    it('refuses two applied rows with the same seq (one record per position)', async () => {
      const apply = () =>
        db.pool.query(`INSERT INTO engine_events_applied (seq, event_id, engine_epoch, event_type) VALUES (1, 'engine.round_started:r-1', 1, 'engine.round_started')`);
      await apply();
      expect(await refusal(apply())).toMatchObject({ code: SQLSTATE.checkViolation, constraint: DB_CONSTRAINTS.engineEventInOrder });
      expect((await db.pool.query(`SELECT count(*)::int AS n FROM engine_events_applied WHERE seq = 1`)).rows).toEqual([{ n: 1 }]);
    });
  });

  describe('D-066: gains whose credit was refused', () => {
    const cashedBetWithCredit = async (betId: string, payout: number): Promise<void> => {
      const round = await newRound();
      await insertTestBet(db.pool, { id: betId, roundId: round.id, playerId: `player-${betId}` });
      await setTestBetStatus(db.pool, betId, 'ACTIVE', 'ENGINE_REGISTERED');
      await startTestRound(db.pool, round.id);
      await cashTestBet(db.pool, betId, 274, payout);
      await insertTestWalletTx(db.pool, betId, 'CREDIT', payout);
    };
    const refuse = (betId: string, code: string | null = 'DEBIT_NOT_FOUND') =>
      db.pool.query(`UPDATE wallet_tx SET status = 'REFUSED', attempts = 1, wallet_code = $2 WHERE tx_id = $1`, [`${betId}:credit`, code]);
    const due = async () => (await db.pool.query<Record<string, unknown>>(REFUSED_CREDITS_SQL, [true])).rows;
    const totals = async () => (await db.pool.query<Record<string, unknown>>(REFUSED_CREDIT_TOTALS_SQL)).rows[0];

    it('starts empty: the totals are zero and carry the database clock', async () => {
      expect(await due()).toEqual([]);
      expect(await totals()).toMatchObject({ due: '0', overdue: '0', paid: '0' });
      expect(Number((await totals())?.['as_of_ms'])).toBeGreaterThan(1_700_000_000_000);
    });

    it('enters a refused credit in the state, in the transaction of the refusal, due exactly 24 h later', async () => {
      await cashedBetWithCredit('c-1', 1_370);
      await refuse('c-1');
      const rows = await due();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        tx_id: 'c-1:credit',
        bet_id: 'c-1',
        player_id: 'player-c-1',
        amount: '1370',
        wallet_refusal_code: 'DEBIT_NOT_FOUND',
        status: 'DUE',
        paid_at_ms: null,
        payment_reference: null,
      });
      expect(Number(rows[0]?.['payout_due_at_ms']) - Number(rows[0]?.['refused_at_ms'])).toBe(86_400_000);
      expect(await totals()).toMatchObject({ due: '1', overdue: '0', paid: '0' });
      // The wallet_tx row and the bet are untouched (D-027, D-062).
      expect((await db.pool.query(`SELECT status FROM bets WHERE id = 'c-1'`)).rows).toEqual([{ status: 'CASHED' }]);
    });

    it('refuses a credit recorded as refused without the code of the wallet', async () => {
      await cashedBetWithCredit('c-2', 900);
      expect(await refusal(refuse('c-2', null))).toMatchObject({ constraint: DB_CONSTRAINTS.refusedCreditHasCode });
      expect(await due()).toHaveLength(1);
    });

    it('does not enter a refused rollback, nor a credit that is still pending', async () => {
      await cashedBetWithCredit('c-3', 700);
      await db.pool.query(`UPDATE wallet_tx SET attempts = 3, wallet_code = 'INVALID_SIGNATURE' WHERE tx_id = 'c-3:credit'`);
      const round = await newRound();
      await insertTestBet(db.pool, { id: 'c-4', roundId: round.id });
      await setTestBetStatus(db.pool, 'c-4', 'CANCELLED', 'ENGINE_REFUSED');
      await insertTestWalletTx(db.pool, 'c-4', 'ROLLBACK', 500);
      await db.pool.query(`UPDATE wallet_tx SET status = 'REFUSED', wallet_code = 'DEBIT_ALREADY_CREDITED' WHERE tx_id = 'c-4:rollback'`);
      expect((await due()).map((row) => row['tx_id'])).toEqual(['c-1:credit']);
    });

    it('is written by the database only, and never changed', async () => {
      const direct = db.pool.query(
        `INSERT INTO refused_credits (tx_id, bet_id, round_id, player_id, amount, wallet_refusal_code, refused_at, payout_due_at)
         SELECT 'c-3:credit', 'c-3', round_id, player_id, 700, 'DEBIT_NOT_FOUND', now(), now() + interval '24 hours' FROM bets WHERE id = 'c-3'`,
      );
      expect(await refusal(direct)).toMatchObject({ code: SQLSTATE.restrictViolation });
      expect(await refusal(db.pool.query(`UPDATE refused_credits SET amount = 1`))).toMatchObject({ code: SQLSTATE.restrictViolation });
      expect(await refusal(db.pool.query(`DELETE FROM refused_credits`))).toMatchObject({ code: SQLSTATE.restrictViolation });
    });

    it('counts a gain as overdue once the database clock passes its deadline', async () => {
      const { rows } = await db.pool.query<{ overdue: string }>(
        `SELECT count(*) FILTER (WHERE now() + interval '24 hours 1 second' > payout_due_at) AS overdue FROM refused_credits`,
      );
      expect(rows).toEqual([{ overdue: '1' }]);
      expect(await totals()).toMatchObject({ overdue: '0' });
    });

    it('records the payment once, by an addition traced in audit_log; the entry leaves the list and no credit row changes', async () => {
      const before = (await db.pool.query(`SELECT status, attempts, wallet_code FROM wallet_tx WHERE tx_id = 'c-1:credit'`)).rows;
      const recorded = await db.pool.query<{ tx_id: string; paid_at_ms: string }>(RECORD_REFUSED_CREDIT_PAYOUT_SQL, ['c-1:credit', 'cs-agent-7', 'BET360-PAY-0001']);
      expect(recorded.rows[0]?.tx_id).toBe('c-1:credit');
      expect(await due()).toEqual([]);
      expect(await totals()).toMatchObject({ due: '0', overdue: '0', paid: '1' });

      const all = (await db.pool.query<Record<string, unknown>>(REFUSED_CREDITS_SQL, [false])).rows;
      expect(all).toHaveLength(1);
      expect(all[0]).toMatchObject({ status: 'PAID', payment_reference: 'BET360-PAY-0001' });
      expect(Number(all[0]?.['paid_at_ms'])).toBeGreaterThanOrEqual(Number(all[0]?.['refused_at_ms']));

      const audit = await db.pool.query(`SELECT actor, payload FROM audit_log WHERE action = 'refused_credit.payout_recorded'`);
      expect(audit.rows).toEqual([{ actor: 'cs-agent-7', payload: { txId: 'c-1:credit', paymentReference: 'BET360-PAY-0001' } }]);
      expect((await db.pool.query(`SELECT status, attempts, wallet_code FROM wallet_tx WHERE tx_id = 'c-1:credit'`)).rows).toEqual(before);

      const again = db.pool.query(RECORD_REFUSED_CREDIT_PAYOUT_SQL, ['c-1:credit', 'cs-agent-8', 'BET360-PAY-0002']);
      expect(await refusal(again)).toMatchObject({ code: SQLSTATE.uniqueViolation, constraint: DB_CONSTRAINTS.refusedCreditPayout });
      const unknown = db.pool.query(RECORD_REFUSED_CREDIT_PAYOUT_SQL, ['c-3:credit', 'cs-agent-8', 'BET360-PAY-0003']);
      expect(await refusal(unknown)).toMatchObject({ code: SQLSTATE.foreignKeyViolation });
      expect(await refusal(db.pool.query(`DELETE FROM refused_credit_payouts`))).toMatchObject({ code: SQLSTATE.restrictViolation });
    });
  });
});
