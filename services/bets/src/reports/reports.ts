import type { OperatorCurrency } from '@shivala/protocol';
import { consolidateIndicative, monthlyStatementFigures, monthlyStatementSchema, reportSummaryResponseSchema, accountingDaySchema, consolidatedAmountSchema, PAGE_MAX } from '@shivala/protocol/backoffice';
import type { AccountingDay, MonthlyStatement, ReportSummary } from '@shivala/protocol/backoffice';
import * as v from 'valibot';

import type { DayFigures, OperatorRow, Queryable } from './figures.js';
import { bps, computeDayFigures, computePeriodFigures, daysBetween, monthBounds, previousMonth, readOperators, safeInteger, theoreticalHoldBps } from './figures.js';

/**
 * The READ side of the reports of the back-office (module C; BACKOFFICE.md §5.3, §6): what the
 * routes `reports/summary`, `reports/days`, `reports/monthly` and `reports/consolidated` answer,
 * validated against the schemas of `@shivala/protocol/backoffice` before they leave.
 *
 * Every function takes a database connection and reads; none writes. The back-office API calls
 * them inside its transaction (role `shivala_backoffice`, scope set by `SET_BACKOFFICE_SCOPE_SQL`):
 * an operator outside the scope is then invisible, exactly as if it did not exist — the function
 * throws `ReportScopeError` and the API answers `403` without saying whether it exists.
 */

/** An operator of the request is unknown, or outside the scope of the connection (row-level security). */
export class ReportScopeError extends Error {
  override readonly name = 'ReportScopeError';
}

async function operatorsOf(db: Queryable, operatorIds: readonly string[]): Promise<ReadonlyMap<string, OperatorRow>> {
  const operators = await readOperators(db, [...new Set(operatorIds)]);
  if (operators.size !== new Set(operatorIds).size) throw new ReportScopeError('an operator is unknown or outside the scope');
  return operators;
}

interface ClosedDayRecord {
  readonly operator_id: string;
  readonly day: string;
  readonly time_zone: string;
  readonly currency: OperatorCurrency;
  readonly turnover: string;
  readonly payouts: string;
  readonly ggr: string;
  readonly refunds: string;
  readonly bet_count: string;
  readonly round_count: string;
  readonly active_players: string;
  readonly close_fingerprint: string;
  readonly audit_chain_head: string;
  readonly adjustments: string;
  readonly adjustment_count: string;
}

/** The closed days of the operators between `from` and `to`, with the sum and number of their adjustments. */
export async function readClosedDays(db: Queryable, operatorIds: readonly string[], from: string, to: string): Promise<ReadonlyMap<string, ClosedDayRecord>> {
  const { rows } = await db.query<ClosedDayRecord>(
    `SELECT d.operator_id, d.day::text AS day, d.time_zone, d.currency, d.turnover::text, d.payouts::text, d.ggr::text, d.refunds::text,
            d.bet_count::text, d.round_count::text, d.active_players::text, d.close_fingerprint, d.audit_chain_head,
            coalesce((SELECT sum(a.ggr_delta) FROM accounting_day_adjustments a WHERE a.operator_id = d.operator_id AND a.day = d.day), 0)::text AS adjustments,
            (SELECT count(*) FROM accounting_day_adjustments a WHERE a.operator_id = d.operator_id AND a.day = d.day)::text AS adjustment_count
       FROM accounting_days d
      WHERE d.operator_id = ANY ($1::text[]) AND d.day BETWEEN $2::date AND $3::date`,
    [operatorIds, from, to],
  );
  return new Map(rows.map((row) => [`${row.operator_id}\u0000${row.day}`, row]));
}

/** C2: a closed day as it was frozen, or an open day computed now (§6.6). */
export function toAccountingDay(figures: DayFigures, closed: ClosedDayRecord | undefined): AccountingDay {
  if (closed === undefined) {
    return { operatorId: figures.operatorId, day: figures.day, timeZone: figures.timeZone, currency: figures.currency, state: 'OPEN', turnover: figures.turnover, payouts: figures.payouts, ggr: figures.ggr, refunds: figures.refunds, betCount: figures.betCount, roundCount: figures.roundCount, activePlayers: figures.activePlayers, closeFingerprint: null, auditChainHead: null };
  }
  return {
    operatorId: closed.operator_id,
    day: closed.day,
    timeZone: closed.time_zone,
    currency: closed.currency,
    state: safeInteger(closed.adjustment_count) > 0 ? 'CLOSED_WITH_ADJUSTMENT' : 'CLOSED',
    turnover: safeInteger(closed.turnover),
    payouts: safeInteger(closed.payouts),
    ggr: safeInteger(closed.ggr),
    refunds: safeInteger(closed.refunds),
    betCount: safeInteger(closed.bet_count),
    roundCount: safeInteger(closed.round_count),
    activePlayers: safeInteger(closed.active_players),
    closeFingerprint: closed.close_fingerprint,
    auditChainHead: closed.audit_chain_head,
  };
}

export interface PeriodQuery {
  readonly operatorIds: readonly string[];
  /** Accounting days, `YYYY-MM-DD`, both included, each in its operator's time zone. */
  readonly from: string;
  readonly to: string;
}

/**
 * `GET /bo/v1/reports/summary` (C1): one group per currency, never a sum across currencies
 * (D-115). `provisional` while a day of the period is not closed for one of the operators.
 */
export async function reportSummary(db: Queryable, query: PeriodQuery): Promise<{ readonly groups: readonly ReportSummary[] }> {
  const operators = await operatorsOf(db, query.operatorIds);
  const periods = await computePeriodFigures(db, operators, query.from, query.to);
  const closed = await readClosedDays(db, [...operators.keys()], query.from, query.to);
  const days = daysBetween(query.from, query.to);
  const groups = periods.map((period): ReportSummary => ({
    currency: period.currency,
    operatorIds: [...period.operatorIds],
    from: query.from,
    to: query.to,
    provisional: period.operatorIds.some((operatorId) => days.some((day) => !closed.has(`${operatorId}\u0000${day}`))),
    turnover: period.turnover,
    betCount: period.betCount,
    payouts: period.payouts,
    ggr: period.ggr,
    holdBps: bps(period.ggr, period.turnover),
    rtpBps: bps(period.payouts, period.turnover),
    theoreticalHoldBps: theoreticalHoldBps(period.theoreticalNumerator, period.turnover),
    refunds: period.refunds,
    roundCount: period.roundCount,
    voidedRoundCount: period.voidedRoundCount,
    activePlayers: period.activePlayers,
    largestPayout: period.largestPayout,
  }));
  return v.parse(reportSummaryResponseSchema, { groups });
}

/**
 * `GET /bo/v1/reports/days` (C2): one row per operator and accounting day, the source of the
 * exports. Ordered by day then operator; `cursor` is the offset of the next page.
 */
export async function reportDays(db: Queryable, query: PeriodQuery & { readonly cursor: string | null; readonly limit: number }): Promise<{ readonly items: readonly AccountingDay[]; readonly nextCursor: string | null }> {
  const operators = await operatorsOf(db, query.operatorIds);
  const all = await accountingDays(db, operators, query.from, query.to);
  const offset = query.cursor === null ? 0 : Number(query.cursor);
  const limit = Math.min(query.limit, PAGE_MAX);
  const items = all.slice(offset, offset + limit);
  return { items, nextCursor: offset + limit < all.length ? String(offset + limit) : null };
}

/** Every accounting day of the operators in the period: frozen when closed, computed when open. */
export async function accountingDays(db: Queryable, operators: ReadonlyMap<string, OperatorRow>, from: string, to: string): Promise<readonly AccountingDay[]> {
  const figures = await computeDayFigures(db, operators, from, to);
  const closed = await readClosedDays(db, [...operators.keys()], from, to);
  return figures.map((day) => v.parse(accountingDaySchema, toAccountingDay(day, closed.get(`${day.operatorId}\u0000${day.day}`))));
}

// ---------------------------------------------------------------------------
// Monthly statement (§6.7, D-117)
// ---------------------------------------------------------------------------

/** The platform fee of an operator for a month: the latest rate whose first month is not later (D-117); 0 without one. */
export async function feeRateBpsOf(db: Queryable, operatorId: string, month: string): Promise<number> {
  const { rows } = await db.query<{ fee_rate_bps: number }>(`SELECT fee_rate_bps FROM operator_fee_rates WHERE operator_id = $1 AND from_month <= $2 ORDER BY from_month DESC, id DESC LIMIT 1`, [operatorId, month]);
  return rows[0]?.fee_rate_bps ?? 0;
}

interface IssuedStatementRecord {
  readonly ggr: string;
  readonly carried_loss_in: string;
  readonly net: string;
  readonly base: string;
  readonly carried_loss_out: string;
  readonly fee_rate_bps: number;
  readonly platform_share: string;
  readonly currency: OperatorCurrency;
}

async function issuedStatement(db: Queryable, operatorId: string, month: string): Promise<MonthlyStatement | null> {
  const { rows } = await db.query<IssuedStatementRecord>(
    `SELECT ggr::text, carried_loss_in::text, net::text, base::text, carried_loss_out::text, fee_rate_bps, platform_share::text, currency FROM monthly_statements WHERE operator_id = $1 AND month = $2`,
    [operatorId, month],
  );
  const row = rows[0];
  if (row === undefined) return null;
  return {
    operatorId,
    month,
    currency: row.currency,
    provisional: false,
    ggr: safeInteger(row.ggr),
    carriedLossIn: safeInteger(row.carried_loss_in),
    net: safeInteger(row.net),
    base: safeInteger(row.base),
    carriedLossOut: safeInteger(row.carried_loss_out),
    feeRateBps: row.fee_rate_bps,
    platformShare: safeInteger(row.platform_share),
  };
}

/** First month of an operator's statements: the month of its first closed day, or of its creation when earlier. */
async function firstMonthOf(db: Queryable, operator: OperatorRow): Promise<string> {
  const { rows } = await db.query<{ first_day: string | null }>(`SELECT min(day)::text AS first_day FROM accounting_days WHERE operator_id = $1`, [operator.operatorId]);
  const firstClosed = rows[0]?.first_day ?? null;
  const created = operator.createdDay;
  return (firstClosed !== null && firstClosed < created ? firstClosed : created).slice(0, 7);
}

/**
 * The statement of an operator for a month (§6.7): the one issued when it exists; otherwise
 * computed from its CLOSED days (GGR, with the adjustments recorded on them) and the loss
 * carried from the month before, `provisional` while a day of the month is not closed.
 */
export async function computeMonthlyStatement(db: Queryable, operator: OperatorRow, month: string): Promise<MonthlyStatement> {
  const issued = await issuedStatement(db, operator.operatorId, month);
  if (issued !== null) return issued;
  const { first, last } = monthBounds(month);
  const { rows } = await db.query<{ ggr: string; adjustments: string; closed_days: string }>(
    `SELECT coalesce(sum(d.ggr), 0)::text AS ggr,
            coalesce((SELECT sum(a.ggr_delta) FROM accounting_day_adjustments a WHERE a.operator_id = $1 AND a.day BETWEEN $2::date AND $3::date), 0)::text AS adjustments,
            count(*)::text AS closed_days
       FROM accounting_days d WHERE d.operator_id = $1 AND d.day BETWEEN $2::date AND $3::date`,
    [operator.operatorId, first, last],
  );
  const row = rows[0];
  const ggr = safeInteger(row?.ggr) + safeInteger(row?.adjustments);
  const provisional = safeInteger(row?.closed_days) < daysBetween(first, last).length;
  const carriedLossIn = month <= (await firstMonthOf(db, operator)) ? 0 : (await computeMonthlyStatement(db, operator, previousMonth(month))).carriedLossOut;
  const feeRateBps = await feeRateBpsOf(db, operator.operatorId, month);
  return v.parse(monthlyStatementSchema, { operatorId: operator.operatorId, month, currency: operator.currency, provisional, ggr, carriedLossIn, feeRateBps, ...monthlyStatementFigures(ggr, carriedLossIn, feeRateBps) });
}

/** `GET /bo/v1/reports/monthly`: the statement of each operator for the month, in ITS currency. */
export async function reportMonthly(db: Queryable, query: { readonly operatorIds: readonly string[]; readonly month: string }): Promise<{ readonly statements: readonly MonthlyStatement[] }> {
  const operators = await operatorsOf(db, query.operatorIds);
  const statements: MonthlyStatement[] = [];
  for (const operator of operators.values()) statements.push(await computeMonthlyStatement(db, operator, query.month));
  return { statements };
}

// ---------------------------------------------------------------------------
// Indicative consolidation (D-115)
// ---------------------------------------------------------------------------

export interface FxRateRecord {
  readonly from: OperatorCurrency;
  readonly to: OperatorCurrency;
  readonly rate: string;
  readonly effectiveDate: string;
}

/** Every rate of the pairs towards `to`, latest correction first for a date. */
export async function readRates(db: Queryable, to: OperatorCurrency): Promise<readonly FxRateRecord[]> {
  const { rows } = await db.query<{ from_currency: OperatorCurrency; to_currency: OperatorCurrency; rate: string; effective_date: string }>(
    `SELECT from_currency, to_currency, rate, effective_date::text AS effective_date FROM fx_rates WHERE to_currency = $1 ORDER BY effective_date DESC, id DESC`,
    [to],
  );
  return rows.map((row) => ({ from: row.from_currency, to: row.to_currency, rate: row.rate, effectiveDate: row.effective_date }));
}

/** The rate that applies to a day: the latest of its pair whose date is not later (D-115); `null`, never guessed. */
export function rateFor(rates: readonly FxRateRecord[], from: OperatorCurrency, to: OperatorCurrency, day: string): FxRateRecord | null {
  return rates.find((rate) => rate.from === from && rate.to === to && rate.effectiveDate <= day) ?? null;
}

/** One indicative figure: a source amount, and its conversion with the rate and its date, or `null` without a rate. */
export function consolidated(amount: number, currency: OperatorCurrency, referenceCurrency: OperatorCurrency, day: string, rates: readonly FxRateRecord[]) {
  if (currency === referenceCurrency) return { indicative: true as const, source: { currency, amount }, converted: { currency, amount, rate: '1', rateDate: day } };
  const rate = rateFor(rates, currency, referenceCurrency, day);
  return {
    indicative: true as const,
    source: { currency, amount },
    converted: rate === null ? null : { currency: referenceCurrency, amount: consolidateIndicative(amount, currency, referenceCurrency, rate.rate), rate: rate.rate, rateDate: rate.effectiveDate },
  };
}

/**
 * `GET /bo/v1/reports/consolidated` (platform only, D-115): the GGR of each currency, DAY BY DAY
 * (the rate of a day applies to that day), converted into the reference currency at the rate
 * typed for that day, each line with its rate, its date and `indicative: true`. A day without a
 * rate has no converted figure. Never used for money.
 */
export async function reportConsolidated(db: Queryable, query: PeriodQuery & { readonly referenceCurrency: OperatorCurrency }) {
  const operators = await operatorsOf(db, query.operatorIds);
  const figures = await computeDayFigures(db, operators, query.from, query.to);
  const rates = await readRates(db, query.referenceCurrency);
  const lines: v.InferOutput<typeof consolidatedAmountSchema>[] = [];
  const currencies = [...new Set([...operators.values()].map((operator) => operator.currency))].sort();
  for (const day of daysBetween(query.from, query.to)) {
    for (const currency of currencies) {
      const ggr = figures.filter((entry) => entry.day === day && entry.currency === currency).reduce((sum, entry) => sum + entry.ggr, 0);
      lines.push(v.parse(consolidatedAmountSchema, consolidated(ggr, currency, query.referenceCurrency, day, rates)));
    }
  }
  return { referenceCurrency: query.referenceCurrency, ggr: lines };
}
