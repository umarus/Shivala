import { operatorCurrencySchema, parseTxId, validate } from '@shivala/protocol';
import type { OperatorCurrency, WalletTxType } from '@shivala/protocol';
import type { WalletStatement } from '@shivala/wallet-connector';
import type pg from 'pg';

import type { GameMovement, ReconciliationInput, ReconciliationReport, RefusedCreditEntry } from './reconciliation.js';
import { inTransaction } from './store.js';

/**
 * J3-M2 — what the daily reconciliation reads in the database, and the one thing it writes:
 * the settlement of the watch list (D-057, W-5), traced in `audit_log`. Every query names
 * the operator: a reconciliation never reads the rows of another one (D-105).
 */

type Queryable = Pick<pg.Pool, 'query'> | Pick<pg.PoolClient, 'query'>;

/** Who writes the audit lines of the reconciliation. */
export const RECONCILIATION_ACTOR = 'bets-reconciliation';

/** Why the reconciliation cannot run for this operator or this day. */
export class ReconciliationSetupError extends Error {
  override readonly name = 'ReconciliationSetupError';
}

export interface OperatorDay {
  readonly operatorId: string;
  readonly currency: OperatorCurrency;
  readonly timeZone: string;
  /** `null` for the watch list alone. */
  readonly day: ReconciliationInput['day'];
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The operator, its currency, and its accounting day `YYYY-MM-DD` from 00:00 to 24:00 in ITS
 * time zone (BACKOFFICE.md §6.5), computed by the database (no time zone table in the code).
 */
export async function readOperatorDay(db: Queryable, operatorId: string, day: string | null): Promise<OperatorDay> {
  if (day !== null && !DAY_PATTERN.test(day)) throw new ReconciliationSetupError(`day must be YYYY-MM-DD, got ${day}`);
  const result = await db.query<{ currency: string; time_zone: string; from_ms: string | null; to_ms: string | null }>(
    `SELECT currency, time_zone,
            CASE WHEN $2::text IS NULL THEN NULL ELSE (extract(epoch FROM ($2::date)::timestamp AT TIME ZONE time_zone) * 1000)::bigint END AS from_ms,
            CASE WHEN $2::text IS NULL THEN NULL ELSE (extract(epoch FROM ($2::date + 1)::timestamp AT TIME ZONE time_zone) * 1000)::bigint END AS to_ms
       FROM operators WHERE id = $1`,
    [operatorId, day],
  );
  const row = result.rows[0];
  if (row === undefined) throw new ReconciliationSetupError(`unknown operator ${operatorId}`);
  const currency = validate(operatorCurrencySchema, row.currency);
  if (!currency.ok) throw new ReconciliationSetupError(`operator ${operatorId} has an unknown currency`);
  return {
    operatorId,
    currency: currency.value,
    timeZone: row.time_zone,
    day: day === null || row.from_ms === null || row.to_ms === null ? null : { label: day, fromMs: Number(row.from_ms), toMs: Number(row.to_ms) },
  };
}

/**
 * Every `wallet_tx` row of the bets concerned: a movement created during the day, a debit of the
 * watch list (any day), or a bet the statement names. All the rows of such a bet are read, so
 * that a debit is always seen with its rollback.
 */
const MOVEMENTS_SQL = `
  WITH concerned AS (
    SELECT DISTINCT bet_id FROM wallet_tx
     WHERE operator_id = $1
       AND (($2::bigint IS NOT NULL AND created_at >= to_timestamp($2::bigint / 1000.0) AND created_at < to_timestamp($3::bigint / 1000.0))
            OR (type = 'DEBIT' AND status = 'UNRESOLVED')
            OR bet_id = ANY($4::text[]))
  )
  SELECT w.tx_id, w.bet_id, w.type, w.amount, w.currency, w.status, w.wallet_code,
         floor(extract(epoch FROM w.created_at) * 1000)::bigint AS created_at_ms,
         b.player_id, b.round_id
    FROM wallet_tx w
    JOIN concerned c ON c.bet_id = w.bet_id
    JOIN bets b ON b.id = w.bet_id
   WHERE w.operator_id = $1
   ORDER BY w.created_at, w.tx_id`;

/** Refused credits of the operator: refused during the day, or still owed (D-066). */
const REFUSED_CREDITS_OF_OPERATOR_SQL = `
  SELECT r.tx_id, r.bet_id, r.player_id, r.amount, r.currency,
         floor(extract(epoch FROM r.refused_at) * 1000)::bigint AS refused_at_ms,
         floor(extract(epoch FROM r.payout_due_at) * 1000)::bigint AS payout_due_at_ms,
         floor(extract(epoch FROM p.paid_at) * 1000)::bigint AS paid_at_ms,
         p.payment_reference
    FROM refused_credits r
    LEFT JOIN refused_credit_payouts p ON p.tx_id = r.tx_id
   WHERE r.operator_id = $1
     AND (p.tx_id IS NULL
          OR ($2::bigint IS NOT NULL AND r.refused_at >= to_timestamp($2::bigint / 1000.0) AND r.refused_at < to_timestamp($3::bigint / 1000.0)))
   ORDER BY r.refused_at, r.tx_id`;

const toCurrency = (value: string): OperatorCurrency => {
  const parsed = validate(operatorCurrencySchema, value);
  if (!parsed.ok) throw new ReconciliationSetupError(`unknown currency ${value}`);
  return parsed.value;
};

export async function loadReconciliationInput(db: Queryable, operator: OperatorDay, statement: WalletStatement): Promise<ReconciliationInput> {
  const namedBets = [...new Set(statement.movements.map((movement) => parseTxId(movement.txId)?.betId).filter((betId): betId is string => betId !== undefined))];
  const fromMs = operator.day?.fromMs ?? null;
  const toMs = operator.day?.toMs ?? null;
  const movements = await db.query<{
    tx_id: string;
    bet_id: string;
    type: WalletTxType;
    amount: string;
    currency: string;
    status: GameMovement['status'];
    wallet_code: string | null;
    created_at_ms: string;
    player_id: string;
    round_id: string;
  }>(MOVEMENTS_SQL, [operator.operatorId, fromMs, toMs, namedBets]);
  const refused = await db.query<{
    tx_id: string;
    bet_id: string;
    player_id: string;
    amount: string;
    currency: string;
    refused_at_ms: string;
    payout_due_at_ms: string;
    paid_at_ms: string | null;
    payment_reference: string | null;
  }>(REFUSED_CREDITS_OF_OPERATOR_SQL, [operator.operatorId, fromMs, toMs]);
  const asOf = await db.query<{ as_of_ms: string }>(`SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS as_of_ms`);
  return {
    operatorId: operator.operatorId,
    currency: operator.currency,
    day: operator.day,
    movements: movements.rows.map(
      (row): GameMovement => ({
        txId: row.tx_id,
        betId: row.bet_id,
        roundId: row.round_id,
        playerId: row.player_id,
        type: row.type,
        amount: Number(row.amount),
        currency: toCurrency(row.currency),
        status: row.status,
        walletCode: row.wallet_code,
        createdAtMs: Number(row.created_at_ms),
      }),
    ),
    refusedCredits: refused.rows.map(
      (row): RefusedCreditEntry => ({
        txId: row.tx_id,
        betId: row.bet_id,
        playerId: row.player_id,
        amount: Number(row.amount),
        currency: toCurrency(row.currency),
        refusedAtMs: Number(row.refused_at_ms),
        payoutDueAtMs: Number(row.payout_due_at_ms),
        paidAtMs: row.paid_at_ms === null ? null : Number(row.paid_at_ms),
        paymentReference: row.payment_reference,
      }),
    ),
    statement,
    asOfMs: Number(asOf.rows[0]?.as_of_ms ?? 0),
  };
}

/**
 * Writes what the reconciliation decided: each settled debit of the watch list leaves it
 * (`UNRESOLVED` -> `NOT_APPLICABLE` or `SUCCEEDED`, traced in `wallet_tx_history` by the
 * database), one audit line per settlement and one per discrepancy, with the operator.
 * Idempotent: a debit already settled is not touched again. Returns the debits settled now.
 */
export async function recordReconciliation(pool: pg.Pool, report: ReconciliationReport): Promise<readonly string[]> {
  return inTransaction(pool, async (client) => {
    const settledNow: string[] = [];
    for (const settlement of report.watchList.settled) {
      const updated = await client.query(`UPDATE wallet_tx SET status = $2 WHERE tx_id = $1 AND operator_id = $3 AND status = 'UNRESOLVED'`, [
        settlement.txId,
        settlement.to,
        report.operatorId,
      ]);
      if (updated.rowCount === 1) {
        settledNow.push(settlement.txId);
        await client.query(`INSERT INTO audit_log (actor, action, payload, operator_id) VALUES ($1, 'reconciliation.debit_settled', $2, $3)`, [
          RECONCILIATION_ACTOR,
          JSON.stringify({ txId: settlement.txId, betId: settlement.betId, playerId: settlement.playerId, amount: settlement.amount, currency: report.currency, to: settlement.to }),
          report.operatorId,
        ]);
      }
    }
    for (const discrepancy of report.discrepancies) {
      await client.query(`INSERT INTO audit_log (actor, action, payload, operator_id) VALUES ($1, 'reconciliation.discrepancy', $2, $3)`, [
        RECONCILIATION_ACTOR,
        JSON.stringify({ ...discrepancy, currency: report.currency, day: report.day?.label ?? null }),
        report.operatorId,
      ]);
    }
    return settledNow;
  });
}
