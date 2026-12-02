/**
 * THE module that converts between what a player reads and what travels on the wire (D-045):
 * multipliers are integer hundredths on the wire (2,37x is `237`), amounts are whole F CFA.
 * No other file of the client divides or multiplies by one hundred (a test checks it).
 */

const CENTS_PER_UNIT = 100;
const NBSP = '\u00a0';

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

/** `237` -> « 2,37x » ; `100000` -> « 1 000,00x ». */
export function formatMultiplier(cents: number): string {
  const safe = Number.isSafeInteger(cents) && cents >= 0 ? cents : 0;
  const whole = Math.floor(safe / CENTS_PER_UNIT);
  const fraction = String(safe % CENTS_PER_UNIT).padStart(2, '0');
  return `${groupThousands(String(whole))},${fraction}x`;
}

/** Text typed by the player (« 2,5 », « 2.50 », « 3 ») -> hundredths (`250`), or `null`. */
export function parseMultiplierInput(text: string): number | null {
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(text.replace(/[\s\u00a0\u202f]/g, '').replace(/x$/i, ''));
  if (match === null) return null;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(2, '0'));
  return whole * CENTS_PER_UNIT + fraction;
}

/** Hundredths -> the text of an input field (« 2,50 »). */
export function multiplierInputText(cents: number): string {
  return formatMultiplier(cents).replace(/x$/, '').replaceAll(NBSP, '');
}

/** Real ratio of a multiplier in hundredths. For animation only, never for money. */
export function multiplierRatio(cents: number): number {
  return cents / CENTS_PER_UNIT;
}

/** `5000000` -> « 5 000 000 ». Whole F CFA only. */
export function formatAmount(xof: number): string {
  const safe = Number.isSafeInteger(xof) ? xof : 0;
  return `${safe < 0 ? '-' : ''}${groupThousands(String(Math.abs(safe)))}`;
}

/** `5000000` -> « 5 000 000 F ». */
export function formatFrancs(xof: number): string {
  return `${formatAmount(xof)}${NBSP}F`;
}

/** Text typed by the player -> whole F CFA, or `null`. A non-integer amount cannot be typed. */
export function parseAmountInput(text: string): number | null {
  const compact = text.replace(/[\s\u00a0\u202f]/g, '');
  if (!/^\d{1,12}$/.test(compact)) return null;
  const value = Number(compact);
  return value >= 1 ? value : null;
}

/** Keeps the digits of what was typed: the amount field never holds anything else. */
export function sanitizeAmountText(text: string): string {
  return text.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 12);
}

/**
 * Payout of `amount` at `multiplierCents`, floored to the franc and capped (GAME-RULES §3).
 * The client uses it ONLY to show what a cashout could give ("gain possible"); a confirmed
 * payout is always the one of `bet.cashed`. The scripted development server uses it too.
 */
export function payoutAt(amount: number, multiplierCents: number, maxPayoutPerBet: number): number {
  return Math.min(Math.floor((amount * multiplierCents) / CENTS_PER_UNIT), maxPayoutPerBet);
}

/** Share of a duration already spent, as a CSS percentage between 0 and 100. */
export function percentOf(part: number, whole: number): number {
  if (!(whole > 0)) return 0;
  return Math.max(0, Math.min(CENTS_PER_UNIT, (part / whole) * CENTS_PER_UNIT));
}

/** House edge in basis points -> « 3 % ». */
export function formatBasisPoints(bps: number): string {
  const percent = bps / CENTS_PER_UNIT;
  return `${String(percent).replace('.', ',')}${NBSP}%`;
}

/** Time left, in milliseconds -> seconds with one decimal, rounded up (« 5,6 »). */
export function formatSeconds(ms: number): string {
  const tenths = Math.ceil(Math.max(0, ms) / CENTS_PER_UNIT);
  return `${Math.floor(tenths / 10)},${tenths % 10}`;
}
