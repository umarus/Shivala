import * as v from 'valibot';

import { operatorCurrencySchema } from './enums.js';
import type { OperatorCurrency } from './enums.js';
import type { Result } from './validation.js';

/**
 * Money of the multi-operator platform (D-114, 2026-12-04).
 *
 * An amount is an INTEGER of MINOR units of the currency of its operator: the franc for XOF
 * (exponent 0), the cent for EUR and USD (exponent 2). 12.34 EUR is `1234`; 5 000 XOF is `5000`.
 * Never a float, never a decimal text in a contract, never a currency left implicit: every new
 * contract carries `currency` next to an amount or a group of amounts of one currency.
 *
 * The formulas of the game do not change, they apply to minor units: payout =
 * floor(amount x multiplierCents / 100), so a payout is rounded down to the franc in XOF and to
 * the cent in EUR and USD (D-021 extended). Money is never converted (D-104); a consolidation
 * between currencies is indicative only and lives in the back-office contract (D-115).
 */

/** ISO 4217 exponent of each currency: how many decimal digits its minor unit has. */
export const CURRENCY_EXPONENTS = {
  XOF: 0,
  EUR: 2,
  USD: 2,
} as const satisfies Record<OperatorCurrency, number>;

/** What a screen writes next to an amount (the applications decide where and how). */
export const CURRENCY_SYMBOLS = {
  XOF: 'F CFA',
  EUR: '€',
  USD: '$',
} as const satisfies Record<OperatorCurrency, string>;

/** Exponent of a currency. */
export function currencyExponent(currency: OperatorCurrency): number {
  return CURRENCY_EXPONENTS[currency];
}

/** A strictly positive amount in minor units (stake, payout, limit). */
export const minorUnitsSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
/** An amount in minor units that may be zero (balance, sum of a day without bet). */
export const nonNegativeMinorUnitsSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
/** An amount in minor units that may be negative (GGR, result of the house). */
export const signedMinorUnitsSchema = v.pipe(v.number(), v.safeInteger());

/** A strictly positive amount with its currency. */
export const moneySchema = v.strictObject({ currency: operatorCurrencySchema, amount: minorUnitsSchema });
export type Money = v.InferOutput<typeof moneySchema>;

/** An amount that may be zero, with its currency. */
export const nonNegativeMoneySchema = v.strictObject({ currency: operatorCurrencySchema, amount: nonNegativeMinorUnitsSchema });
export type NonNegativeMoney = v.InferOutput<typeof nonNegativeMoneySchema>;

/** An amount that may be negative, with its currency. */
export const signedMoneySchema = v.strictObject({ currency: operatorCurrencySchema, amount: signedMinorUnitsSchema });
export type SignedMoney = v.InferOutput<typeof signedMoneySchema>;

/** A strictly positive amount that must be in ONE given currency (the operator's). */
export function moneyInCurrencySchema<const TCurrency extends OperatorCurrency>(currency: TCurrency) {
  return v.strictObject({ currency: v.literal(currency), amount: minorUnitsSchema });
}

/** Why a typed amount is refused. */
export const DECIMAL_AMOUNT_ERRORS = [
  /** Not digits with at most one decimal separator (`.` or `,`); no sign, no space, no grouping. */
  'MALFORMED',
  /** More decimal digits than the currency has: any decimal for XOF, a third one for EUR or USD. */
  'TOO_MANY_DECIMALS',
  /** Zero. */
  'NOT_POSITIVE',
  /** Beyond the largest safe integer of minor units. */
  'TOO_LARGE',
] as const;
export type DecimalAmountError = (typeof DECIMAL_AMOUNT_ERRORS)[number];

const DECIMAL_AMOUNT_PATTERN = /^(\d{1,20})(?:[.,](\d{1,20}))?$/;

/**
 * Converts an amount typed in MAJOR units ("12,34", "5000", "0.5") into minor units of
 * `currency`, exactly, without any float. Refuses more decimal digits than the currency has:
 * "100,50" is refused for XOF (`TOO_MANY_DECIMALS`), "12,345" for EUR. Trailing zeros count as
 * digits ("100,0" is refused for XOF): what is typed is what is checked.
 */
export function parseDecimalAmount(text: string, currency: OperatorCurrency): Result<number, DecimalAmountError> {
  const match = DECIMAL_AMOUNT_PATTERN.exec(text);
  if (match === null) return { ok: false, error: 'MALFORMED' };
  const whole = match[1] ?? '';
  const fraction = match[2] ?? '';
  const exponent = CURRENCY_EXPONENTS[currency];
  if (fraction.length > exponent) return { ok: false, error: 'TOO_MANY_DECIMALS' };
  const minor = BigInt(whole) * 10n ** BigInt(exponent) + BigInt(fraction.padEnd(exponent, '0') || '0');
  if (minor === 0n) return { ok: false, error: 'NOT_POSITIVE' };
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) return { ok: false, error: 'TOO_LARGE' };
  return { ok: true, value: Number(minor) };
}

/**
 * Writes an amount of minor units in major units, plain: digits, a `.` before the decimals,
 * no grouping, no symbol ("1234" EUR -> "12.34", "-5" EUR -> "-0.05", "5000" XOF -> "5000").
 * For CSV files and logs; a screen formats for its reader.
 */
export function formatMinorUnits(amount: number, currency: OperatorCurrency): string {
  if (!Number.isSafeInteger(amount)) throw new RangeError('formatMinorUnits: not a safe integer of minor units');
  const exponent = CURRENCY_EXPONENTS[currency];
  const sign = amount < 0 ? '-' : '';
  const digits = String(Math.abs(amount));
  if (exponent === 0) return `${sign}${digits}`;
  const padded = digits.padStart(exponent + 1, '0');
  return `${sign}${padded.slice(0, -exponent)}.${padded.slice(-exponent)}`;
}
