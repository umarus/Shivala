import * as v from 'valibot';

import { operatorCurrencySchema } from '../shared/enums.js';
import type { OperatorCurrency } from '../shared/enums.js';
import { CURRENCY_EXPONENTS, nonNegativeMinorUnitsSchema, signedMinorUnitsSchema } from '../shared/money.js';
import { operatorIdSchema } from '../shared/operators.js';
import { wallClockMsSchema } from '../shared/primitives.js';
import { userIdSchema } from '../internal/multi-operator/identifiers.js';

/**
 * Figures of the back-office (D-109, D-115, D-117; BACKOFFICE.md §6). Every amount is an integer
 * of minor units of ONE currency, named next to it; ratios are integer basis points rounded
 * down. No total ever adds two currencies: a report over several operators is grouped by
 * currency, and a consolidation is a separate, INDICATIVE figure.
 */

const count = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const bpsOrNull = v.nullable(v.pipe(v.number(), v.safeInteger()));

const isRealDate = (text: string): boolean => {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
};

/** An accounting day of an operator, `YYYY-MM-DD`, in its time zone (D-109). */
export const accountingDateSchema = v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD'), v.check(isRealDate, 'a real calendar date'));
/** A calendar month of an operator, `YYYY-MM`. */
export const accountingMonthSchema = v.pipe(v.string(), v.regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'YYYY-MM'));
/** An IANA time zone (`Africa/Abidjan`, `Europe/Paris`, `UTC`). Checked against the time zone database by the API. */
export const timeZoneSchema = v.pipe(v.string(), v.maxLength(64), v.regex(/^(UTC|[A-Z][A-Za-z_]+(\/[A-Za-z0-9_+-]+){1,2})$/, 'an IANA time zone'));

/**
 * A rate of consolidation, typed as decimal text (never a float): units of `to` for ONE unit
 * (major) of `from`. 9 decimals at most, strictly positive.
 */
export const FX_RATE_PATTERN = /^(0|[1-9]\d{0,11})(\.\d{1,9})?$/;
export const fxRateTextSchema = v.pipe(
  v.string(),
  v.regex(FX_RATE_PATTERN, 'a decimal rate, 9 decimals at most'),
  v.check((text) => /[1-9]/.test(text), 'a rate is strictly positive'),
);

/** A rate entered by the platform's finance at two people (D-115), append-only. */
export const fxRateSchema = v.pipe(
  v.strictObject({
    from: operatorCurrencySchema,
    to: operatorCurrencySchema,
    rate: fxRateTextSchema,
    /** First accounting day the rate applies to; it applies until the next rate of the pair. */
    effectiveDate: accountingDateSchema,
    enteredBy: userIdSchema,
    approvedBy: userIdSchema,
    enteredAtMs: wallClockMsSchema,
  }),
  v.check((rate) => rate.from !== rate.to, 'a rate converts between two different currencies'),
  v.check((rate) => rate.enteredBy !== rate.approvedBy, 'a rate is approved by another person (D-108)'),
);
export type FxRate = v.InferOutput<typeof fxRateSchema>;

const floorDiv = (numerator: bigint, denominator: bigint): bigint => {
  const quotient = numerator / denominator;
  return numerator % denominator !== 0n && (numerator < 0n) !== (denominator < 0n) ? quotient - 1n : quotient;
};

/**
 * INDICATIVE conversion of an amount of minor units of `from` into minor units of `to`, at the
 * typed rate, exactly (integers), rounded DOWN to the minor unit of `to` (toward minus infinity,
 * GGR may be negative). For screens and exports marked "indicative" only (D-115): never for a
 * movement of money, a limit, a cap, a closed day or a monthly statement.
 */
export function consolidateIndicative(amount: number, from: OperatorCurrency, to: OperatorCurrency, rate: string): number {
  if (!Number.isSafeInteger(amount)) throw new RangeError('consolidateIndicative: amount is not a safe integer of minor units');
  if (!v.is(fxRateTextSchema, rate)) throw new RangeError('consolidateIndicative: malformed rate');
  if (from === to) return amount;
  const [whole = '0', fraction = ''] = rate.split('.');
  const rateNumerator = BigInt(whole + fraction);
  const rateDenominator = 10n ** BigInt(fraction.length);
  const numerator = BigInt(amount) * rateNumerator * 10n ** BigInt(CURRENCY_EXPONENTS[to]);
  const denominator = rateDenominator * 10n ** BigInt(CURRENCY_EXPONENTS[from]);
  const result = floorDiv(numerator, denominator);
  if (result > BigInt(Number.MAX_SAFE_INTEGER) || result < BigInt(Number.MIN_SAFE_INTEGER)) throw new RangeError('consolidateIndicative: result beyond safe integers');
  return Number(result);
}

/** A converted figure: always with its source, its rate, its date and the word "indicative". */
export const consolidatedAmountSchema = v.strictObject({
  indicative: v.literal(true),
  source: v.strictObject({ currency: operatorCurrencySchema, amount: signedMinorUnitsSchema }),
  /** `null` when no rate exists for the date: the figure is empty, never guessed (D-115). */
  converted: v.nullable(v.strictObject({ currency: operatorCurrencySchema, amount: signedMinorUnitsSchema, rate: fxRateTextSchema, rateDate: accountingDateSchema })),
});

/** Summary of a period for a group of operators OF ONE CURRENCY (C1, BACKOFFICE.md §6.2). */
export const reportSummarySchema = v.pipe(
  v.strictObject({
    currency: operatorCurrencySchema,
    operatorIds: v.pipe(v.array(operatorIdSchema), v.minLength(1)),
    from: accountingDateSchema,
    to: accountingDateSchema,
    /** `true` when the period holds a day that is not closed. */
    provisional: v.boolean(),
    turnover: nonNegativeMinorUnitsSchema,
    betCount: count,
    payouts: nonNegativeMinorUnitsSchema,
    ggr: signedMinorUnitsSchema,
    holdBps: bpsOrNull,
    rtpBps: bpsOrNull,
    theoreticalHoldBps: bpsOrNull,
    refunds: nonNegativeMinorUnitsSchema,
    roundCount: count,
    voidedRoundCount: count,
    activePlayers: count,
    largestPayout: v.nullable(nonNegativeMinorUnitsSchema),
  }),
  v.check((summary) => summary.ggr === summary.turnover - summary.payouts, 'GGR = turnover - payouts (D-109)'),
  v.check((summary) => summary.from <= summary.to, 'from <= to'),
  v.check((summary) => (summary.turnover === 0) === (summary.holdBps === null), 'a hold exists exactly when something was staked'),
);
export type ReportSummary = v.InferOutput<typeof reportSummarySchema>;

/** A report over several operators: one group per currency, never a sum across them (D-115). */
export const reportSummaryResponseSchema = v.pipe(
  v.strictObject({ groups: v.array(reportSummarySchema) }),
  v.check(({ groups }) => new Set(groups.map((group) => group.currency)).size === groups.length, 'one group per currency'),
);

export const ACCOUNTING_DAY_STATES = ['OPEN', 'CLOSED', 'CLOSED_WITH_ADJUSTMENT'] as const;

const sha256Hex = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/, '64 lowercase hex chars'));

/** One accounting day of one operator (C2, D-109). A closed day never changes. */
export const accountingDaySchema = v.pipe(
  v.strictObject({
    operatorId: operatorIdSchema,
    day: accountingDateSchema,
    timeZone: timeZoneSchema,
    currency: operatorCurrencySchema,
    state: v.picklist(ACCOUNTING_DAY_STATES),
    turnover: nonNegativeMinorUnitsSchema,
    payouts: nonNegativeMinorUnitsSchema,
    ggr: signedMinorUnitsSchema,
    refunds: nonNegativeMinorUnitsSchema,
    betCount: count,
    roundCount: count,
    activePlayers: count,
    /** SHA-256 of the closed figures, and of the last audit line of the day; `null` while open. */
    closeFingerprint: v.nullable(sha256Hex),
    auditChainHead: v.nullable(sha256Hex),
  }),
  v.check((day) => day.ggr === day.turnover - day.payouts, 'GGR = turnover - payouts (D-109)'),
  v.check((day) => (day.state === 'OPEN') === (day.closeFingerprint === null) && (day.state === 'OPEN') === (day.auditChainHead === null), 'a closed day, and only a closed day, has its fingerprints'),
);
export type AccountingDay = v.InferOutput<typeof accountingDaySchema>;

/** Largest share of the platform: 100 %. */
export const MAX_PLATFORM_FEE_BPS = 10_000;

/**
 * Monthly statement of an operator (Q-33, D-117; BACKOFFICE.md §6.7), in ITS currency:
 * net = ggr - carriedLossIn ; base = max(net, 0) ; carriedLossOut = max(-net, 0) ;
 * platformShare = floor(base x feeRateBps / 10 000). The schema refuses any other arithmetic.
 */
export const monthlyStatementSchema = v.pipe(
  v.strictObject({
    operatorId: operatorIdSchema,
    month: accountingMonthSchema,
    currency: operatorCurrencySchema,
    /** `true` while a day of the month is not closed. */
    provisional: v.boolean(),
    ggr: signedMinorUnitsSchema,
    carriedLossIn: nonNegativeMinorUnitsSchema,
    net: signedMinorUnitsSchema,
    base: nonNegativeMinorUnitsSchema,
    carriedLossOut: nonNegativeMinorUnitsSchema,
    feeRateBps: v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(MAX_PLATFORM_FEE_BPS)),
    platformShare: nonNegativeMinorUnitsSchema,
  }),
  v.check((s) => s.net === s.ggr - s.carriedLossIn, 'net = ggr - carriedLossIn'),
  v.check((s) => s.base === Math.max(s.net, 0), 'base = max(net, 0)'),
  v.check((s) => s.carriedLossOut === Math.max(-s.net, 0), 'carriedLossOut = max(-net, 0)'),
  v.check((s) => BigInt(s.platformShare) === (BigInt(s.base) * BigInt(s.feeRateBps)) / 10_000n, 'platformShare = floor(base x feeRateBps / 10 000)'),
);
export type MonthlyStatement = v.InferOutput<typeof monthlyStatementSchema>;

/** The figures of a monthly statement from the GGR of the month and the loss carried in (reference arithmetic of D-117). */
export function monthlyStatementFigures(ggr: number, carriedLossIn: number, feeRateBps: number) {
  const net = ggr - carriedLossIn;
  const base = Math.max(net, 0);
  return {
    net,
    base,
    carriedLossOut: Math.max(-net, 0),
    platformShare: Number((BigInt(base) * BigInt(feeRateBps)) / 10_000n),
  };
}

/** Generic CSV exports (D-116: no regulatory format in this version). */
export const EXPORT_KINDS = ['DAYS', 'BET_DETAILS', 'MONTHLY_STATEMENTS', 'CONSOLIDATED'] as const;
export const EXPORT_STATES = ['PENDING', 'READY', 'FAILED', 'EXPIRED'] as const;

/** How long a download link of an export stays valid. */
export const EXPORT_LINK_TTL_MS = 24 * 60 * 60 * 1_000;
