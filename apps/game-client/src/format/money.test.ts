import { describe, expect, it } from 'vitest';

import {
  currencyLabel,
  defaultAmount,
  formatBalance,
  formatMajor,
  formatMoney,
  moneyInputText,
  parseMoneyInput,
  quickAmounts,
  sanitizeMoneyText,
} from './money.js';
import { formatAmount, formatFrancs } from './units.js';

const NBSP = ' ';

describe('money of the session (protocol version 8, D-114)', () => {
  it('XOF: exactly the texts of the single-currency client (Jon Do sees the same screen)', () => {
    for (const amount of [0, 1, 100, 1_000, 5_000_000, 123_456_789]) {
      expect(formatMoney(amount, 'XOF')).toBe(formatFrancs(amount));
      expect(formatBalance(amount, 'XOF')).toBe(`${formatFrancs(amount)} CFA`);
      expect(moneyInputText(amount, 'XOF')).toBe(formatAmount(amount));
    }
    expect(currencyLabel('XOF')).toBe('F CFA');
    expect(quickAmounts('XOF').map((quick) => [quick.label, quick.minor])).toEqual([
      ['500', 500],
      [`1${NBSP}000`, 1_000],
      [`5${NBSP}000`, 5_000],
      [`10${NBSP}000`, 10_000],
    ]);
    expect([defaultAmount(1, 'XOF'), defaultAmount(2, 'XOF')]).toEqual([1_000, 500]);
  });

  it('EUR and USD: minor units are cents, written with two decimals', () => {
    expect(formatMajor(1_234, 'EUR')).toBe('12,34');
    expect(formatMajor(5, 'EUR')).toBe('0,05');
    expect(formatMajor(-5, 'EUR')).toBe('-0,05');
    expect(formatMajor(500_000, 'EUR')).toBe(`5${NBSP}000,00`);
    expect(formatMoney(1_690, 'EUR')).toBe(`16,90${NBSP}€`);
    expect(formatMoney(1_690, 'USD')).toBe(`16,90${NBSP}$`);
    expect(formatBalance(498_766, 'EUR')).toBe(`4${NBSP}987,66${NBSP}€`);
  });

  it('quick bets are worth the same in the currency: 1 €, 2 €, 5 €, 10 € — not 500 €', () => {
    expect(quickAmounts('EUR').map((quick) => [quick.label, quick.minor])).toEqual([
      [`1${NBSP}€`, 100],
      [`2${NBSP}€`, 200],
      [`5${NBSP}€`, 500],
      [`10${NBSP}€`, 1_000],
    ]);
    expect([defaultAmount(1, 'EUR'), defaultAmount(2, 'EUR')]).toEqual([200, 100]);
  });

  it('converts what is typed with parseDecimalAmount: no float, no third decimal, no centime in XOF', () => {
    expect(parseMoneyInput('12,34', 'EUR')).toEqual({ ok: true, minor: 1_234 });
    expect(parseMoneyInput('0.1', 'EUR')).toEqual({ ok: true, minor: 10 });
    expect(parseMoneyInput(`1${NBSP}000,5`, 'EUR')).toEqual({ ok: true, minor: 100_050 });
    expect(parseMoneyInput('12,345', 'EUR')).toEqual({ ok: false, error: 'TOO_MANY_DECIMALS' });
    expect(parseMoneyInput('0,00', 'EUR')).toEqual({ ok: false, error: 'NOT_POSITIVE' });
    expect(parseMoneyInput('', 'EUR')).toEqual({ ok: false, error: 'EMPTY' });
    expect(parseMoneyInput(`1${NBSP}000`, 'XOF')).toEqual({ ok: true, minor: 1_000 });
    expect(parseMoneyInput('100,50', 'XOF')).toEqual({ ok: false, error: 'TOO_MANY_DECIMALS' });
    // 0,1 + 0,2 in floating point is not 0,3: the conversion is exact.
    expect(parseMoneyInput('0,3', 'EUR')).toEqual({ ok: true, minor: 30 });
  });

  it('the field keeps digits only in XOF, and digits with one separator in EUR', () => {
    expect(sanitizeMoneyText('1 000,50 F', 'XOF')).toBe('100050');
    expect(sanitizeMoneyText('12.34.5 €', 'EUR')).toBe('12,345');
    expect(sanitizeMoneyText(',5', 'EUR')).toBe('0,5');
    expect(sanitizeMoneyText('007', 'EUR')).toBe('7');
  });
});
