import { CURRENCY_SYMBOLS, formatMinorUnits, parseDecimalAmount } from '@shivala/protocol';
import type { DecimalAmountError, OperatorCurrency, Result } from '@shivala/protocol';

/**
 * Amounts as the staff reads and types them (D-114, BACKOFFICE.md §5): an amount travels as an
 * INTEGER of minor units with its currency; the screen writes it in major units with the decimals
 * of the currency (none for XOF, two for EUR and USD), French grouping and the symbol of the
 * contract: "5 000 F CFA", "12,34 €", "3,00 $". Never a float, never a sum of two currencies.
 */

/** Narrow no-break space: French thousands separator, never broken across lines. */
export const GROUP_SEPARATOR = '\u202F';
/** No-break space between the number and its symbol. */
export const SYMBOL_SEPARATOR = '\u00A0';
/** Typographic minus sign. */
export const MINUS = '\u2212';

function groupDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, GROUP_SEPARATOR);
}

/** "1234" -> "1 234" (any safe integer, signed). */
export function formatCount(value: number): string {
  if (!Number.isSafeInteger(value)) throw new RangeError('formatCount: not a safe integer');
  return `${value < 0 ? MINUS : ''}${groupDigits(String(Math.abs(value)))}`;
}

/** The number alone, in major units: 123456 EUR -> "1 234,56"; -5 EUR -> "\u22120,05"; 5000 XOF -> "5 000". */
export function formatMinorAsMajor(amount: number, currency: OperatorCurrency): string {
  const plain = formatMinorUnits(amount, currency);
  const negative = plain.startsWith('-');
  const [whole = '', fraction] = (negative ? plain.slice(1) : plain).split('.');
  return `${negative ? MINUS : ''}${groupDigits(whole)}${fraction === undefined ? '' : `,${fraction}`}`;
}

/** The amount with its symbol, never broken across lines: "5 000 F CFA", "12,34 €", "\u22124,56 €", "3,00 $". */
export function formatMoney(amount: number, currency: OperatorCurrency): string {
  return `${formatMinorAsMajor(amount, currency)}${SYMBOL_SEPARATOR}${CURRENCY_SYMBOLS[currency].replaceAll(' ', SYMBOL_SEPARATOR)}`;
}

/** Basis points as a percentage with two decimals, exactly (integers only): 333 -> "3,33 %", -12 -> "\u22120,12 %". */
export function formatBps(bps: number): string {
  if (!Number.isSafeInteger(bps)) throw new RangeError('formatBps: not a safe integer');
  const digits = String(Math.abs(bps)).padStart(3, '0');
  return `${bps < 0 ? MINUS : ''}${groupDigits(digits.slice(0, -2))},${digits.slice(-2)}${SYMBOL_SEPARATOR}%`;
}

/** What the staff is told when a typed amount is refused, BEFORE anything is sent (J6-I1). */
export function amountErrorMessage(error: DecimalAmountError, currency: OperatorCurrency): string {
  switch (error) {
    case 'MALFORMED':
      return 'Montant illisible : des chiffres, avec au plus une virgule.';
    case 'TOO_MANY_DECIMALS':
      return currency === 'XOF' ? 'Le franc CFA n’a pas de centimes : saisissez un nombre entier de francs.' : 'Deux décimales au plus (les centimes).';
    case 'NOT_POSITIVE':
      return 'Le montant doit être supérieur à zéro.';
    case 'TOO_LARGE':
      return 'Montant trop grand.';
  }
}

/**
 * A typed amount in major units -> minor units of `currency`, through the contract's
 * `parseDecimalAmount` (exact, no float). Spaces used to group thousands are tolerated; anything
 * else the contract refuses is refused here, with a French message: "100,50" in XOF is refused.
 */
export function parseAmountInput(text: string, currency: OperatorCurrency): Result<number, string> {
  const compact = text.trim().replace(/[\s\u00A0\u202F]/g, '');
  const parsed = parseDecimalAmount(compact, currency);
  return parsed.ok ? parsed : { ok: false, error: amountErrorMessage(parsed.error, currency) };
}
