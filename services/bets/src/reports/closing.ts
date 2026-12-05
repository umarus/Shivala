import { monthlyStatementSchema } from '@shivala/protocol/backoffice';
import type { MonthlyStatement } from '@shivala/protocol/backoffice';
import * as v from 'valibot';

import type { DayFigures, OperatorRow, Queryable } from './figures.js';
import { addDays, closedDayContent, computeDayFigures, daysBetween, fingerprint, monthBounds, monthsBetween, readOperators, safeInteger } from './figures.js';
import { computeMonthlyStatement, readClosedDays } from './reports.js';

/**
 * The WRITE side of the reports (J6-M4; BACKOFFICE.md §6.6, §6.7; D-109, D-117): closing the
 * accounting days, the dated adjustments, issuing the monthly statements. Run by the bets
 * service (role `shivala_bets`, which alone may insert into `accounting_days` and
 * `monthly_statements`): `startReportsCloser` in the process, every minute.
 *
 * - A day of an operator is CLOSED 2 hours after its end in the operator's time zone
 *   (`DAILY_CLOSE_GRACE_MS`), on the DATABASE clock: its figures (§6.2) are written once, in
 *   `accounting_days` (append-only), with the SHA-256 of their content and that of the last line
 *   of the audit log; then a line `accounting_day.closed` is appended to the audit log. Days are
 *   closed in order, from the first day the operator has a bet (or its creation) on; a day
 *   without activity is closed with zero figures. Two replicas closing at once: the first insert
 *   wins (`ON CONFLICT DO NOTHING`).
 * - A closed day NEVER CHANGES. `verifyClosedDays` recomputes it from the bets; a difference is a
 *   defect (alert `DAILY_CLOSE_RECOMPUTE_MISMATCH`). A fact known later — the payment by hand of a
 *   refused credit — changes nothing: the gain was counted at its decision (§6.2).
 * - A correction is an ADJUSTMENT dated and attached to the day (`recordDayAdjustment`), never a
 *   rewrite; the day then reads `CLOSED_WITH_ADJUSTMENT` and its adjustment enters the statement.
 * - A month whose every day is closed gets its statement, in order (the loss carried from the
 *   month before is needed), in the operator's currency, written once (`monthly_statements`).
 */

/** The grace after the end of a day before it is closed (§6.6, proposed value). */
export const DAILY_CLOSE_GRACE_MS = 2 * 60 * 60 * 1_000;
/** At most this many days are closed for one operator in one call (a long gap is caught up over several calls). */
export const MAX_DAYS_CLOSED_PER_CALL = 400;

export interface ClosedDayReport {
  readonly operatorId: string;
  readonly day: string;
  readonly closeFingerprint: string;
}

/** Operators of the installation, in identifier order. */
async function allOperators(db: Queryable): Promise<ReadonlyMap<string, OperatorRow>> {
  const { rows } = await db.query<{ id: string }>(`SELECT id FROM operators ORDER BY id`);
  return readOperators(db, rows.map((row) => row.id));
}

/** The last day of the operator that may be closed now, `clockAdvanceMs` after the database clock (tests). */
async function lastClosableDay(db: Queryable, operator: OperatorRow, clockAdvanceMs: number): Promise<string> {
  const { rows } = await db.query<{ day: string }>(
    `SELECT (((clock_timestamp() + make_interval(secs => $2::double precision / 1000) - make_interval(secs => $3::double precision / 1000)) AT TIME ZONE $1)::date - 1)::text AS day`,
    [operator.timeZone, clockAdvanceMs, DAILY_CLOSE_GRACE_MS],
  );
  return rows[0]?.day ?? '0001-01-01';
}

/** The first day to close: the day after the last closed one, or the first day of activity (or of creation). */
async function firstDayToClose(db: Queryable, operator: OperatorRow): Promise<string> {
  const { rows } = await db.query<{ last_closed: string | null; first_bet_day: string | null }>(
    `SELECT (SELECT max(day)::text FROM accounting_days WHERE operator_id = $1) AS last_closed,
            (SELECT (min(coalesce(r.voided_at, r.crashed_at)) AT TIME ZONE $2)::date::text
               FROM bets b JOIN rounds r ON r.id = b.round_id WHERE b.operator_id = $1) AS first_bet_day`,
    [operator.operatorId, operator.timeZone],
  );
  const row = rows[0];
  if (row?.last_closed !== null && row?.last_closed !== undefined) return addDays(row.last_closed, 1);
  const firstBet = row?.first_bet_day ?? null;
  return firstBet !== null && firstBet < operator.createdDay ? firstBet : operator.createdDay;
}

async function auditChainHead(db: Queryable): Promise<string> {
  const { rows } = await db.query<{ hash: string | null }>(`SELECT hash FROM audit_log WHERE hash IS NOT NULL ORDER BY sequence DESC LIMIT 1`);
  // An installation without a single line of audit: the SHA-256 of nothing.
  return rows[0]?.hash ?? 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
}

async function insertClosedDay(db: Queryable, figures: DayFigures): Promise<ClosedDayReport | null> {
  const closeFingerprint = fingerprint(closedDayContent(figures));
  const head = await auditChainHead(db);
  const { rows } = await db.query<{ day: string }>(
    `INSERT INTO accounting_days (operator_id, day, time_zone, currency, turnover, payouts, ggr, refunds, bet_count, round_count, active_players, close_fingerprint, audit_chain_head)
     VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (operator_id, day) DO NOTHING RETURNING day::text`,
    [figures.operatorId, figures.day, figures.timeZone, figures.currency, figures.turnover, figures.payouts, figures.ggr, figures.refunds, figures.betCount, figures.roundCount, figures.activePlayers, closeFingerprint, head],
  );
  if (rows.length === 0) return null;
  await db.query(`INSERT INTO audit_log (actor, action, payload, operator_id) VALUES ('bets-service', 'accounting_day.closed', $1, $2)`, [
    JSON.stringify({ day: figures.day, currency: figures.currency, ggr: figures.ggr, closeFingerprint, auditChainHead: head }),
    figures.operatorId,
  ]);
  return { operatorId: figures.operatorId, day: figures.day, closeFingerprint };
}

/**
 * Closes every day that is due (§6.6), operator by operator, day by day in order. Returns the
 * days this call closed. `operatorIds`: only these (default: every operator).
 */
export async function closeDueDays(db: Queryable, options: { readonly operatorIds?: readonly string[]; readonly clockAdvanceMs?: number } = {}): Promise<readonly ClosedDayReport[]> {
  const operators = options.operatorIds === undefined ? await allOperators(db) : await readOperators(db, options.operatorIds);
  const closed: ClosedDayReport[] = [];
  for (const operator of operators.values()) {
    const from = await firstDayToClose(db, operator);
    const last = await lastClosableDay(db, operator, options.clockAdvanceMs ?? 0);
    if (from > last) continue;
    const to = daysBetween(from, last).slice(0, MAX_DAYS_CLOSED_PER_CALL).at(-1) ?? from;
    for (const figures of await computeDayFigures(db, new Map([[operator.operatorId, operator]]), from, to)) {
      const report = await insertClosedDay(db, figures);
      if (report !== null) closed.push(report);
    }
  }
  return closed;
}

export interface ClosedDayMismatch {
  readonly operatorId: string;
  readonly day: string;
  readonly closeFingerprint: string;
  readonly recomputedFingerprint: string;
}

/** Recomputes the closed days of the period from the bets (§6.6, J6-S3): every difference, empty when they agree. */
export async function verifyClosedDays(db: Queryable, operatorIds: readonly string[], from: string, to: string): Promise<readonly ClosedDayMismatch[]> {
  const operators = await readOperators(db, operatorIds);
  const closed = await readClosedDays(db, [...operators.keys()], from, to);
  const mismatches: ClosedDayMismatch[] = [];
  for (const figures of await computeDayFigures(db, operators, from, to)) {
    const frozen = closed.get(`${figures.operatorId}\u0000${figures.day}`);
    if (frozen === undefined) continue;
    const recomputedFingerprint = fingerprint(closedDayContent(figures));
    if (recomputedFingerprint !== frozen.close_fingerprint) mismatches.push({ operatorId: figures.operatorId, day: figures.day, closeFingerprint: frozen.close_fingerprint, recomputedFingerprint });
  }
  return mismatches;
}

/** A dated correction of a closed day (§6.6): an addition, never a rewrite. The day must be closed. */
export async function recordDayAdjustment(
  db: Queryable,
  adjustment: { readonly operatorId: string; readonly day: string; readonly ggrDelta: number; readonly reason: string; readonly recordedBy: string; readonly changeRequestId: string | null },
): Promise<void> {
  if (!Number.isSafeInteger(adjustment.ggrDelta) || adjustment.ggrDelta === 0) throw new RangeError('an adjustment is a non-zero integer of minor units');
  // The currency is the operator's (trigger of 0013), never given.
  await db.query(`INSERT INTO accounting_day_adjustments (operator_id, day, currency, ggr_delta, reason, change_request_id, recorded_by) VALUES ($1, $2::date, (SELECT currency FROM operators WHERE id = $1), $3, $4, $5, $6)`, [
    adjustment.operatorId,
    adjustment.day,
    adjustment.ggrDelta,
    adjustment.reason,
    adjustment.changeRequestId,
    adjustment.recordedBy,
  ]);
}

/** The fingerprinted content of a statement, in this order. */
export function statementContent(statement: MonthlyStatement) {
  const { provisional: _provisional, ...content } = statement;
  return content;
}

/**
 * Issues the statement of every month whose days are all closed and which has none yet, in
 * order, for each operator (§6.7). Returns the statements this call issued.
 */
export async function issueMonthlyStatements(db: Queryable, options: { readonly operatorIds?: readonly string[] } = {}): Promise<readonly MonthlyStatement[]> {
  const operators = options.operatorIds === undefined ? await allOperators(db) : await readOperators(db, options.operatorIds);
  const issued: MonthlyStatement[] = [];
  for (const operator of operators.values()) {
    const { rows } = await db.query<{ first_day: string | null; last_day: string | null; last_issued: string | null }>(
      `SELECT min(day)::text AS first_day, max(day)::text AS last_day, (SELECT max(month) FROM monthly_statements WHERE operator_id = $1) AS last_issued FROM accounting_days WHERE operator_id = $1`,
      [operator.operatorId],
    );
    const span = rows[0];
    if (span?.first_day === null || span?.first_day === undefined || span.last_day === null) continue;
    for (const month of monthsBetween(span.first_day, span.last_day)) {
      if (span.last_issued !== null && month <= span.last_issued) continue;
      const { last } = monthBounds(month);
      if (last > span.last_day) break;
      const statement = await computeMonthlyStatement(db, operator, month);
      if (statement.provisional) break;
      const valid = v.parse(monthlyStatementSchema, statement);
      const inserted = await db.query<{ month: string }>(
        `INSERT INTO monthly_statements (operator_id, month, currency, ggr, carried_loss_in, net, base, carried_loss_out, fee_rate_bps, platform_share, fingerprint)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT (operator_id, month) DO NOTHING RETURNING month`,
        [valid.operatorId, valid.month, valid.currency, valid.ggr, valid.carriedLossIn, valid.net, valid.base, valid.carriedLossOut, valid.feeRateBps, valid.platformShare, fingerprint(statementContent(valid))],
      );
      if (inserted.rows.length > 0) issued.push(valid);
    }
  }
  return issued;
}

/** The number of closed days of an operator (for the measures and the tests). */
export async function countClosedDays(db: Queryable, operatorId: string): Promise<number> {
  const { rows } = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM accounting_days WHERE operator_id = $1`, [operatorId]);
  return safeInteger(rows[0]?.n);
}
