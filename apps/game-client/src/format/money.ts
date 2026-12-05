import { CURRENCY_EXPONENTS, CURRENCY_SYMBOLS, parseDecimalAmount } from '@shivala/protocol';
import type { DecimalAmountError } from '@shivala/protocol';

import type { Currency } from '../net/protocol.js';

/**
 * THE module that converts between what a player reads or types and the money on the wire
 * (protocol version 8, D-114): every amount is an integer of MINOR units of the currency of the
 * session (the franc for XOF, exponent 0; the cent for EUR and USD, exponent 2). It is written
 * in MAJOR units with the exponent the server gave, and typed in major units converted by
 * `parseDecimalAmount` of the contract: no float, no decimal ever leaves the client.
 *
 * In XOF every text is exactly the one of the single-currency client (« 1 000 F », « 5 000 000
 * F CFA »): the demonstration player Jon Do sees the same screen as before.
 */

const NBSP = ' ';

/** The currency a screen assumes before the first `state.sync`: the one of the default operator (`demo-xof`). */
export const DEFAULT_CURRENCY: Currency = 'XOF';

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

/** Minor units -> major units in French: « 5 000 000 » (XOF), « 1 234,50 » (EUR). No symbol. */
export function formatMajor(minor: number, currency: Currency): string {
  const safe = Number.isSafeInteger(minor) ? minor : 0;
  const sign = safe < 0 ? '-' : '';
  const exponent = CURRENCY_EXPONENTS[currency];
  const digits = String(Math.abs(safe));
  if (exponent === 0) return `${sign}${groupThousands(digits)}`;
  const padded = digits.padStart(exponent + 1, '0');
  return `${sign}${groupThousands(padded.slice(0, -exponent))},${padded.slice(-exponent)}`;
}

/** Symbol written after an amount: « F » in XOF (the client's habit), « € », « $ ». */
function shortSymbol(currency: Currency): string {
  return currency === 'XOF' ? 'F' : CURRENCY_SYMBOLS[currency];
}

/** An amount of a bet, a payout, a line of the feed: « 1 000 F », « 12,34 € ». */
export function formatMoney(minor: number, currency: Currency): string {
  return `${formatMajor(minor, currency)}${NBSP}${shortSymbol(currency)}`;
}

/** The balance of the player: « 5 000 000 F CFA », « 5 000,00 € ». */
export function formatBalance(minor: number, currency: Currency): string {
  return `${formatMajor(minor, currency)}${NBSP}${CURRENCY_SYMBOLS[currency]}`;
}

/** Name of the currency next to the amount field: « F CFA », « € », « $ ». */
export function currencyLabel(currency: Currency): string {
  return CURRENCY_SYMBOLS[currency];
}

/** An amount as the amount field shows it: « 1 000 » (XOF), « 2,50 » (EUR). */
export function moneyInputText(minor: number, currency: Currency): string {
  return formatMajor(minor, currency);
}

export type MoneyInput = { readonly ok: true; readonly minor: number } | { readonly ok: false; readonly error: DecimalAmountError | 'EMPTY' };

/**
 * What the player typed, in major units (« 12,34 », « 1 000 », « 0.5 ») -> minor units, by
 * `parseDecimalAmount`: « 12,345 » is refused in EUR, « 100,50 » in XOF. Spaces are grouping.
 */
export function parseMoneyInput(text: string, currency: Currency): MoneyInput {
  const compact = text.replace(/[\s\u00a0\u202f]/g, '');
  if (compact === '') return { ok: false, error: 'EMPTY' };
  const parsed = parseDecimalAmount(compact, currency);
  return parsed.ok ? { ok: true, minor: parsed.value } : { ok: false, error: parsed.error };
}

/**
 * Keeps what the amount field may hold. XOF: digits only (a centime cannot be typed). EUR and
 * USD: digits and ONE decimal separator; a third decimal stays visible, so the player sees why
 * the amount is refused.
 */
export function sanitizeMoneyText(text: string, currency: Currency): string {
  if (CURRENCY_EXPONENTS[currency] === 0) return text.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 12);
  const kept = text.replace(/[^\d.,]/g, '');
  const separator = kept.search(/[.,]/);
  const whole = (separator < 0 ? kept : kept.slice(0, separator)).replace(/^0+(?=\d)/, '').slice(0, 10);
  if (separator < 0) return whole;
  const fraction = kept.slice(separator + 1).replace(/[.,]/g, '').slice(0, 4);
  return `${whole === '' ? '0' : whole},${fraction}`;
}

/** Why a typed amount is refused, in French. */
export function moneyInputHint(error: DecimalAmountError | 'EMPTY', currency: Currency): string {
  const exponent = CURRENCY_EXPONENTS[currency];
  if (exponent === 0) return `Saisissez un montant entier en ${currencyLabel(currency)}.`;
  if (error === 'TOO_MANY_DECIMALS') return `Deux décimales au plus (centimes) : par exemple ${moneyInputText(1_234, currency)}.`;
  return `Saisissez un montant en ${currencyLabel(currency)}, par exemple ${moneyInputText(1_234, currency)}.`;
}

/**
 * Quick-bet chips, in MAJOR units of the currency: 100 F is not worth 100 €. XOF keeps the
 * chips of the single-currency client.
 */
const QUICK_MAJOR: Readonly<Record<Currency, readonly number[]>> = {
  XOF: [500, 1_000, 5_000, 10_000],
  EUR: [1, 2, 5, 10],
  USD: [1, 2, 5, 10],
};

/** Amount shown in each panel before the player types anything, in major units. */
const DEFAULT_MAJOR: Readonly<Record<Currency, readonly [number, number]>> = {
  XOF: [1_000, 500],
  EUR: [2, 1],
  USD: [2, 1],
};

function toMinor(major: number, currency: Currency): number {
  return major * 10 ** CURRENCY_EXPONENTS[currency];
}

export interface QuickAmount {
  readonly label: string;
  readonly minor: number;
}

/** The quick-bet chips of a currency: « 500 », « 1 000 »… in XOF ; « 1 € », « 2 € »… in EUR. */
export function quickAmounts(currency: Currency): readonly QuickAmount[] {
  return QUICK_MAJOR[currency].map((major) => {
    const minor = toMinor(major, currency);
    return { minor, label: currency === 'XOF' ? formatMajor(minor, currency) : `${String(major)}${NBSP}${shortSymbol(currency)}` };
  });
}

/** The amount a panel starts with, in minor units. */
export function defaultAmount(slot: 1 | 2, currency: Currency): number {
  const [first, second] = DEFAULT_MAJOR[currency];
  return toMinor(slot === 1 ? first : second, currency);
}
