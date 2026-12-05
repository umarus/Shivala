import { FX_RATE_PATTERN } from '@shivala/protocol/backoffice';

import type { ResponseOf } from '../api/client.js';
import { formatBps, formatCount, formatMoney } from '../format/money.js';
import { formatDateTime } from '../format/time.js';
import type { CellTone, TableCell, TableColumn } from '../ui/table.js';

/**
 * Module C (J6-I4): figures of BACKOFFICE.md §6 as the API computes them (J6-M4), written per
 * currency, never added across currencies; the consolidated report says « indicatif », its rate
 * and its date on every line (D-115). Pure functions of the answers of the API.
 */
export type SummaryGroup = ResponseOf<'reportSummary'>['groups'][number];
export type AccountingDay = ResponseOf<'reportDays'>['items'][number];
export type MonthlyStatement = ResponseOf<'reportMonthly'>['statements'][number];
export type ConsolidatedAmount = ResponseOf<'reportConsolidated'>['ggr'][number];
export type FxRate = ResponseOf<'fxRates'>['items'][number];
export type RoundReport = ResponseOf<'reportRound'>;

const bpsOrDash = (bps: number | null): string => (bps === null ? '—' : formatBps(bps));

export function summaryFacts(group: SummaryGroup): (readonly [string, string])[] {
  const money = (amount: number): string => formatMoney(amount, group.currency);
  return [
    ['Opérateurs', group.operatorIds.join(', ')],
    ['Période', `du ${group.from} au ${group.to}${group.provisional ? ' (provisoire : contient la journée en cours)' : ''}`],
    ['Mises', `${money(group.turnover)} (${formatCount(group.betCount)} mises)`],
    ['Gains', money(group.payouts)],
    ['GGR', money(group.ggr)],
    ['Marge réelle', bpsOrDash(group.holdBps)],
    ['Marge théorique', bpsOrDash(group.theoreticalHoldBps)],
    ['Écart de marge', group.holdBps === null || group.theoreticalHoldBps === null ? '—' : formatBps(group.holdBps - group.theoreticalHoldBps)],
    ['RTP réel', bpsOrDash(group.rtpBps)],
    ['Remboursements (manches invalidées)', money(group.refunds)],
    ['Manches', `${formatCount(group.roundCount)} dont ${formatCount(group.voidedRoundCount)} invalidées`],
    ['Joueurs actifs', formatCount(group.activePlayers)],
    ['Plus gros gain', group.largestPayout === null ? '—' : money(group.largestPayout)],
  ];
}

export const DAY_STATE_LABELS = {
  OPEN: { label: 'Ouverte', tone: 'warn' },
  CLOSED: { label: 'Close', tone: 'ok' },
  CLOSED_WITH_ADJUSTMENT: { label: 'Close avec ajustement', tone: 'warn' },
} as const satisfies Record<AccountingDay['state'], { label: string; tone: CellTone }>;

export const DAY_COLUMNS: readonly TableColumn[] = [
  { label: 'Journée' },
  { label: 'Opérateur' },
  { label: 'État' },
  { label: 'Mises', numeric: true },
  { label: 'Gains', numeric: true },
  { label: 'GGR', numeric: true },
  { label: 'Remboursements', numeric: true },
  { label: 'Mises, manches, joueurs', numeric: true },
  { label: 'Empreinte de clôture' },
];

export function dayCells(day: AccountingDay): TableCell[] {
  const money = (amount: number): string => formatMoney(amount, day.currency);
  const state = DAY_STATE_LABELS[day.state];
  return [
    `${day.day} (${day.timeZone})`,
    day.operatorId,
    { content: state.label, tone: state.tone },
    money(day.turnover),
    money(day.payouts),
    { content: money(day.ggr), tone: day.ggr < 0 ? 'danger' : 'neutral' },
    money(day.refunds),
    `${formatCount(day.betCount)} · ${formatCount(day.roundCount)} · ${formatCount(day.activePlayers)}`,
    day.closeFingerprint === null ? '—' : `${day.closeFingerprint.slice(0, 16)}…`,
  ];
}

/** The monthly statement (§6.7): the loss carried in and out is shown, the platform's share computed by the API. */
export function monthlyFacts(statement: MonthlyStatement): (readonly [string, string])[] {
  const money = (amount: number): string => formatMoney(amount, statement.currency);
  return [
    ['Mois', `${statement.month}${statement.provisional ? ' (provisoire)' : ''}`],
    ['GGR du mois', money(statement.ggr)],
    ['Perte reportée du mois précédent', money(statement.carriedLossIn)],
    ['Net (GGR − report)', money(statement.net)],
    ['Base', money(statement.base)],
    ['Perte reportée au mois suivant', money(statement.carriedLossOut)],
    ['Part de la plateforme', `${money(statement.platformShare)} (${formatBps(statement.feeRateBps)} de la base)`],
  ];
}

export function consolidatedCells(entry: ConsolidatedAmount): TableCell[] {
  return [
    formatMoney(entry.source.amount, entry.source.currency),
    entry.converted === null ? { content: 'Pas de taux pour cette date : pas de montant consolidé', tone: 'warn' } : formatMoney(entry.converted.amount, entry.converted.currency),
    entry.converted === null ? '—' : `1 ${entry.source.currency} = ${entry.converted.rate.replace('.', ',')} ${entry.converted.currency}`,
    entry.converted === null ? '—' : entry.converted.rateDate,
    'Indicatif',
  ];
}

export function fxRateCells(rate: FxRate, timeZone: string): TableCell[] {
  return [`${rate.from} → ${rate.to}`, rate.rate.replace('.', ','), rate.effectiveDate, rate.enteredBy, rate.approvedBy, formatDateTime(rate.enteredAtMs, timeZone)];
}

/** `YYYY-MM-DD` of an instant in a time zone (the accounting day of an operator). */
export function dayOf(ms: number, timeZone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms)).map((part) => [part.type, part.value]));
  return `${parts['year']}-${parts['month']}-${parts['day']}`;
}

/** Default period of a report: the month in progress, up to today (in the given time zone). */
export function defaultPeriod(nowMs: number, timeZone: string): { readonly from: string; readonly to: string } {
  const today = dayOf(nowMs, timeZone);
  return { from: `${today.slice(0, 8)}01`, to: today };
}

/** A typed rate (decimal text, 9 decimals at most, strictly positive) in the form of the contract: `655,957` -> `655.957`. */
export function parseRateInput(text: string): string | null {
  const plain = text.trim().replace(',', '.');
  return FX_RATE_PATTERN.test(plain) && /[1-9]/.test(plain) ? plain : null;
}
