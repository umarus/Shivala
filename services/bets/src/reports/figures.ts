import { createHash } from 'node:crypto';

import type { OperatorCurrency } from '@shivala/protocol';

/**
 * The figures of BACKOFFICE.md §6, EXACTLY (J6-M4; D-109, D-114, D-115), read from the bets.
 *
 * - A COUNTED bet is `CASHED` or `LOST` (§6.1); `REFUNDED` goes to the refunds; `CANCELLED`,
 *   `PENDING`, `ACTIVE` count nowhere here.
 * - A bet belongs to the accounting day, in ITS OPERATOR'S time zone, of the END of its round:
 *   `crashed_at`, or `voided_at` for a voided round (§6.5). A round that is not over has no day:
 *   its bets count once it ends. A round across midnight belongs wholly to the day of its end.
 * - turnover = Σ amount of the counted bets; payouts = Σ payout of the `CASHED` bets, counted on
 *   the day of the decision whatever became of the credit (credited, pending, refused then paid
 *   by hand); GGR = turnover − payouts; refunds = Σ amount of the `REFUNDED` bets; active
 *   players = distinct (operator, player) with a counted bet; theoretical numerator = Σ amount ×
 *   `house_edge_bps` of the round of the bet (§6.2).
 * - Round count (not defined by §6, defined here): the rounds of the operator's ROOM that ended
 *   in the day, voided ones included; `voidedRoundCount` the voided ones among them.
 * - Ratios are integer basis points rounded DOWN (towards −∞ for a negative GGR); `null` when
 *   nothing was staked. Every amount is an integer of minor units of ONE currency; sums are made
 *   by the database in `numeric` and read as `bigint`: no float anywhere, and no sum ever adds
 *   two currencies (D-115).
 *
 * The queries read `operators`, `bets` and `rounds` (the columns granted to the back-office:
 * never `rounds.config`), so the back-office API can call these functions in its own
 * transaction: the row-level security of its scope then applies (D-105).
 */

export interface Queryable {
  query<R extends object = Record<string, unknown>>(text: string, values?: unknown[]): Promise<{ rows: R[] }>;
}

/** Figures of one operator on one accounting day (or a period, for `PeriodFigures`), in minor units. */
export interface DayFigures {
  readonly operatorId: string;
  readonly day: string;
  readonly currency: OperatorCurrency;
  readonly timeZone: string;
  readonly turnover: number;
  readonly payouts: number;
  readonly ggr: number;
  readonly refunds: number;
  readonly betCount: number;
  readonly roundCount: number;
  readonly voidedRoundCount: number;
  readonly activePlayers: number;
  /** Σ amount × house_edge_bps of the counted bets (bigint: the product leaves the safe integers quickly). */
  readonly theoreticalNumerator: bigint;
  readonly largestPayout: number | null;
}

export interface OperatorRow {
  readonly operatorId: string;
  readonly currency: OperatorCurrency;
  readonly timeZone: string;
  readonly roomId: string;
  /** Accounting day (operator's time zone) of its creation. */
  readonly createdDay: string;
}

/** A sum or a count read as `numeric` text: an integer within the safe integers, or an error (never a silent rounding). */
export function safeInteger(text: string | null | undefined): number {
  if (text === null || text === undefined) return 0;
  const value = BigInt(text);
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) throw new RangeError('reports: a figure leaves the safe integers');
  return Number(value);
}

/** ⌊ numerator / denominator ⌋ towards −∞, exactly. */
export function floorDiv(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  return numerator % denominator !== 0n && numerator < 0n !== denominator < 0n ? quotient - 1n : quotient;
}

/** ⌊ value × 10 000 / turnover ⌋ in basis points; `null` when turnover is zero (§6.2). */
export function bps(value: number | bigint, turnover: number): number | null {
  if (turnover === 0) return null;
  return Number(floorDiv(BigInt(value) * 10_000n, BigInt(turnover)));
}

/** ⌊ Σ (amount × house_edge_bps) / turnover ⌋ (§6.2); `null` when turnover is zero. */
export function theoreticalHoldBps(numerator: bigint, turnover: number): number | null {
  return turnover === 0 ? null : Number(floorDiv(numerator, BigInt(turnover)));
}

// --- dates (calendar strings, no time zone involved) --------------------------------------

const DAY_MS = 86_400_000;
const toDate = (day: string): Date => new Date(`${day}T00:00:00Z`);
const toDay = (date: Date): string => date.toISOString().slice(0, 10);

export function addDays(day: string, days: number): string {
  return toDay(new Date(toDate(day).getTime() + days * DAY_MS));
}

/** Every day from `from` to `to`, both included; empty when `from > to`. */
export function daysBetween(from: string, to: string): readonly string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** `YYYY-MM` -> its first and last day. */
export function monthBounds(month: string): { readonly first: string; readonly last: string } {
  const [year = 0, monthIndex = 1] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, monthIndex, 0));
  return { first: `${month}-01`, last: toDay(last) };
}

export function previousMonth(month: string): string {
  const [year = 0, monthIndex = 1] = month.split('-').map(Number);
  return monthIndex === 1 ? `${String(year - 1)}-12` : `${String(year)}-${String(monthIndex - 1).padStart(2, '0')}`;
}

/** Every month touched by the days from `from` to `to`. */
export function monthsBetween(from: string, to: string): readonly string[] {
  const months: string[] = [];
  for (let month = from.slice(0, 7); month <= to.slice(0, 7); ) {
    months.push(month);
    const [year = 0, monthIndex = 1] = month.split('-').map(Number);
    month = monthIndex === 12 ? `${String(year + 1)}-01` : `${String(year)}-${String(monthIndex + 1).padStart(2, '0')}`;
  }
  return months;
}

/** SHA-256 (hex) of a JSON value written with its keys in the order given: the fingerprint of a closed day or a statement. */
export function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// --- queries ----------------------------------------------------------------------------

export async function readOperators(db: Queryable, operatorIds: readonly string[]): Promise<ReadonlyMap<string, OperatorRow>> {
  const { rows } = await db.query<{ id: string; currency: OperatorCurrency; time_zone: string; room_id: string; created_day: string }>(
    `SELECT id, currency, time_zone, room_id, (created_at AT TIME ZONE time_zone)::date::text AS created_day FROM operators WHERE id = ANY ($1::text[]) ORDER BY id`,
    [operatorIds],
  );
  return new Map(rows.map((row) => [row.id, { operatorId: row.id, currency: row.currency, timeZone: row.time_zone, roomId: row.room_id, createdDay: row.created_day }]));
}

/** The counted and refunded bets of the operators, with the accounting day of the end of their round in each operator's time zone. */
const BET_DAYS_CTE = `
  op AS (SELECT id, currency, time_zone, room_id FROM operators WHERE id = ANY ($1::text[])),
  bet_days AS (
    SELECT o.id AS operator_id, o.currency, (coalesce(r.voided_at, r.crashed_at) AT TIME ZONE o.time_zone)::date AS day,
           b.player_id, b.status, b.amount, b.payout, r.house_edge_bps
      FROM op o
      JOIN bets b ON b.operator_id = o.id
      JOIN rounds r ON r.id = b.round_id
     WHERE b.status IN ('CASHED', 'LOST', 'REFUNDED')
       AND coalesce(r.voided_at, r.crashed_at) >= ($2::date::timestamp AT TIME ZONE o.time_zone)
       AND coalesce(r.voided_at, r.crashed_at) < (($3::date + 1)::timestamp AT TIME ZONE o.time_zone)
  ),
  round_days AS (
    SELECT o.id AS operator_id, o.currency, r.id AS round_id, r.voided, (coalesce(r.voided_at, r.crashed_at) AT TIME ZONE o.time_zone)::date AS day
      FROM op o
      JOIN rounds r ON r.room_id = o.room_id
     WHERE coalesce(r.voided_at, r.crashed_at) >= ($2::date::timestamp AT TIME ZONE o.time_zone)
       AND coalesce(r.voided_at, r.crashed_at) < (($3::date + 1)::timestamp AT TIME ZONE o.time_zone)
  )`;

const FIGURE_COLUMNS = `
  coalesce(sum(amount) FILTER (WHERE status IN ('CASHED', 'LOST')), 0)::text AS turnover,
  coalesce(sum(payout) FILTER (WHERE status = 'CASHED'), 0)::text AS payouts,
  coalesce(sum(amount) FILTER (WHERE status = 'REFUNDED'), 0)::text AS refunds,
  count(*) FILTER (WHERE status IN ('CASHED', 'LOST'))::text AS bet_count,
  count(DISTINCT (operator_id, player_id)) FILTER (WHERE status IN ('CASHED', 'LOST'))::text AS active_players,
  coalesce(sum(amount::numeric * house_edge_bps) FILTER (WHERE status IN ('CASHED', 'LOST')), 0)::text AS theoretical,
  max(payout) FILTER (WHERE status = 'CASHED')::text AS largest_payout`;

interface FigureRecord {
  readonly turnover: string;
  readonly payouts: string;
  readonly refunds: string;
  readonly bet_count: string;
  readonly active_players: string;
  readonly theoretical: string;
  readonly largest_payout: string | null;
}

const figuresOf = (row: FigureRecord | undefined) => {
  const turnover = safeInteger(row?.turnover);
  const payouts = safeInteger(row?.payouts);
  return {
    turnover,
    payouts,
    ggr: turnover - payouts,
    refunds: safeInteger(row?.refunds),
    betCount: safeInteger(row?.bet_count),
    activePlayers: safeInteger(row?.active_players),
    theoreticalNumerator: BigInt(row?.theoretical ?? '0'),
    largestPayout: row?.largest_payout === null || row?.largest_payout === undefined ? null : safeInteger(row.largest_payout),
  };
};

/**
 * The figures of every day from `from` to `to` of each operator (a day without activity has
 * zero figures), computed from the bets. Ordered by day, then operator.
 */
export async function computeDayFigures(db: Queryable, operators: ReadonlyMap<string, OperatorRow>, from: string, to: string): Promise<readonly DayFigures[]> {
  const ids = [...operators.keys()];
  if (ids.length === 0 || from > to) return [];
  const bets = await db.query<FigureRecord & { operator_id: string; day: string }>(`WITH ${BET_DAYS_CTE} SELECT operator_id, day::text AS day, ${FIGURE_COLUMNS} FROM bet_days GROUP BY operator_id, day`, [ids, from, to]);
  const rounds = await db.query<{ operator_id: string; day: string; rounds: string; voided: string }>(
    `WITH ${BET_DAYS_CTE} SELECT operator_id, day::text AS day, count(*)::text AS rounds, count(*) FILTER (WHERE voided)::text AS voided FROM round_days GROUP BY operator_id, day`,
    [ids, from, to],
  );
  const key = (operatorId: string, day: string): string => `${operatorId}\u0000${day}`;
  const byBets = new Map(bets.rows.map((row) => [key(row.operator_id, row.day), row]));
  const byRounds = new Map(rounds.rows.map((row) => [key(row.operator_id, row.day), row]));
  const result: DayFigures[] = [];
  for (const day of daysBetween(from, to)) {
    for (const operator of operators.values()) {
      const roundRow = byRounds.get(key(operator.operatorId, day));
      result.push({
        operatorId: operator.operatorId,
        day,
        currency: operator.currency,
        timeZone: operator.timeZone,
        ...figuresOf(byBets.get(key(operator.operatorId, day))),
        roundCount: safeInteger(roundRow?.rounds),
        voidedRoundCount: safeInteger(roundRow?.voided),
      });
    }
  }
  return result;
}

/** Figures of a period for the operators of ONE currency taken together (players and rounds counted once). */
export interface PeriodFigures extends Omit<DayFigures, 'operatorId' | 'day' | 'timeZone'> {
  readonly operatorIds: readonly string[];
}

/** The figures of the period, one entry per currency of the operators (never a sum across currencies, D-115). */
export async function computePeriodFigures(db: Queryable, operators: ReadonlyMap<string, OperatorRow>, from: string, to: string): Promise<readonly PeriodFigures[]> {
  const ids = [...operators.keys()];
  if (ids.length === 0) return [];
  const bets = await db.query<FigureRecord & { currency: OperatorCurrency }>(`WITH ${BET_DAYS_CTE} SELECT currency, ${FIGURE_COLUMNS} FROM bet_days GROUP BY currency`, [ids, from, to]);
  const rounds = await db.query<{ currency: OperatorCurrency; rounds: string; voided: string }>(
    `WITH ${BET_DAYS_CTE} SELECT currency, count(DISTINCT round_id)::text AS rounds, count(DISTINCT round_id) FILTER (WHERE voided)::text AS voided FROM round_days GROUP BY currency`,
    [ids, from, to],
  );
  const currencies = [...new Set([...operators.values()].map((operator) => operator.currency))].sort();
  return currencies.map((currency) => {
    const roundRow = rounds.rows.find((row) => row.currency === currency);
    return {
      currency,
      operatorIds: [...operators.values()].filter((operator) => operator.currency === currency).map((operator) => operator.operatorId),
      ...figuresOf(bets.rows.find((row) => row.currency === currency)),
      roundCount: safeInteger(roundRow?.rounds),
      voidedRoundCount: safeInteger(roundRow?.voided),
    };
  });
}

/** The fingerprinted content of a closed day (§6.6): the figures of `accounting_days`, in this order. */
export function closedDayContent(figures: DayFigures) {
  return {
    operatorId: figures.operatorId,
    day: figures.day,
    timeZone: figures.timeZone,
    currency: figures.currency,
    turnover: figures.turnover,
    payouts: figures.payouts,
    ggr: figures.ggr,
    refunds: figures.refunds,
    betCount: figures.betCount,
    roundCount: figures.roundCount,
    activePlayers: figures.activePlayers,
  };
}
