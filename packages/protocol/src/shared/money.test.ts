import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { CURRENCIES, SINGLE_OPERATOR_CURRENCIES, currencySchema, operatorCurrencySchema } from './enums.js';
import {
  CURRENCY_EXPONENTS,
  CURRENCY_SYMBOLS,
  formatMinorUnits,
  minorUnitsSchema,
  moneyInCurrencySchema,
  moneySchema,
  nonNegativeMoneySchema,
  parseDecimalAmount,
  signedMoneySchema,
} from './money.js';
import { amountXofSchema } from './primitives.js';

describe('D-114 — currencies of the platform and their exponents', () => {
  it('the contract lists XOF, EUR and USD, each with its ISO 4217 exponent and a symbol', () => {
    expect([...CURRENCIES]).toEqual(['XOF', 'EUR', 'USD']);
    expect(CURRENCY_EXPONENTS).toEqual({ XOF: 0, EUR: 2, USD: 2 });
    expect(Object.keys(CURRENCY_EXPONENTS).sort()).toEqual([...CURRENCIES].sort());
    expect(Object.keys(CURRENCY_SYMBOLS).sort()).toEqual([...CURRENCIES].sort());
    expect(v.is(operatorCurrencySchema, 'XAF')).toBe(false);
  });

  it('compatibility: the single-operator currency is still XOF alone, so code that counts in francs never opens a session in cents', () => {
    expect([...SINGLE_OPERATOR_CURRENCIES]).toEqual(['XOF']);
    expect(v.is(currencySchema, 'XOF')).toBe(true);
    expect(v.is(currencySchema, 'EUR')).toBe(false);
    expect(v.is(currencySchema, 'USD')).toBe(false);
  });
});

describe('D-114 — an amount is an integer of minor units, never a float', () => {
  it('an EUR or USD amount in cents passes', () => {
    for (const currency of ['EUR', 'USD'] as const) {
      expect(v.is(moneySchema, { currency, amount: 1_234 }), currency).toBe(true);
      expect(v.is(moneySchema, { currency, amount: 1 }), currency).toBe(true);
    }
  });

  it('a decimal or floating amount is refused, whatever the currency', () => {
    for (const currency of CURRENCIES) {
      for (const amount of [12.34, 0.5, 1e-9, Number.NaN, Number.POSITIVE_INFINITY, '1234', 2 ** 53]) {
        expect(v.is(moneySchema, { currency, amount }), `${currency} ${String(amount)}`).toBe(false);
      }
    }
    expect(v.is(minorUnitsSchema, 0)).toBe(false);
    expect(v.is(minorUnitsSchema, -1)).toBe(false);
  });

  it('a zero balance and a negative GGR have their own schemas; an amount never travels without its currency', () => {
    expect(v.is(nonNegativeMoneySchema, { currency: 'EUR', amount: 0 })).toBe(true);
    expect(v.is(nonNegativeMoneySchema, { currency: 'EUR', amount: -1 })).toBe(false);
    expect(v.is(signedMoneySchema, { currency: 'XOF', amount: -5_000 })).toBe(true);
    expect(v.is(signedMoneySchema, { currency: 'XOF', amount: -0.5 })).toBe(false);
    expect(v.is(moneySchema, { amount: 1_234 })).toBe(false);
    expect(v.is(moneySchema, { currency: 'EUR', amount: 1_234, exponent: 2 })).toBe(false);
  });

  it('an amount bound to one currency refuses the others', () => {
    const xofOnly = moneyInCurrencySchema('XOF');
    expect(v.is(xofOnly, { currency: 'XOF', amount: 5_000 })).toBe(true);
    expect(v.is(xofOnly, { currency: 'EUR', amount: 5_000 })).toBe(false);
    expect(v.is(xofOnly, { currency: 'XOF', amount: 100.5 })).toBe(false);
  });

  it('numerically, a positive amount of minor units is what amountXofSchema accepted: the franc is unchanged', () => {
    for (const value of [1, 100, 5_000_000, Number.MAX_SAFE_INTEGER, 0, -1, 1.5]) {
      expect(v.is(minorUnitsSchema, value), String(value)).toBe(v.is(amountXofSchema, value));
    }
  });
});

describe('D-114 — typed amounts: parseDecimalAmount', () => {
  it('converts major units to minor units exactly, without a float', () => {
    expect(parseDecimalAmount('12,34', 'EUR')).toEqual({ ok: true, value: 1_234 });
    expect(parseDecimalAmount('12.34', 'USD')).toEqual({ ok: true, value: 1_234 });
    expect(parseDecimalAmount('0,1', 'EUR')).toEqual({ ok: true, value: 10 });
    expect(parseDecimalAmount('0.01', 'EUR')).toEqual({ ok: true, value: 1 });
    expect(parseDecimalAmount('5000', 'XOF')).toEqual({ ok: true, value: 5_000 });
    expect(parseDecimalAmount('5000', 'EUR')).toEqual({ ok: true, value: 500_000 });
    // 0.1 + 0.2 is not 0.3 in floating point; here it is exact.
    expect(parseDecimalAmount('0.30', 'EUR')).toEqual({ ok: true, value: 30 });
  });

  it('an XOF amount with centimes is refused; an EUR or USD amount with a third decimal too', () => {
    expect(parseDecimalAmount('100,50', 'XOF')).toEqual({ ok: false, error: 'TOO_MANY_DECIMALS' });
    expect(parseDecimalAmount('100.5', 'XOF')).toEqual({ ok: false, error: 'TOO_MANY_DECIMALS' });
    expect(parseDecimalAmount('100,0', 'XOF')).toEqual({ ok: false, error: 'TOO_MANY_DECIMALS' });
    expect(parseDecimalAmount('12,345', 'EUR')).toEqual({ ok: false, error: 'TOO_MANY_DECIMALS' });
    expect(parseDecimalAmount('0.001', 'USD')).toEqual({ ok: false, error: 'TOO_MANY_DECIMALS' });
  });

  it('refuses what is not a plain positive number', () => {
    for (const text of ['', ' 12', '12 ', '-5', '+5', '1 000', '1,000.00', '12.', '.5', '1e3', 'abc', '0x10']) {
      expect(parseDecimalAmount(text, 'EUR'), JSON.stringify(text)).toEqual({ ok: false, error: 'MALFORMED' });
    }
    expect(parseDecimalAmount('0', 'XOF')).toEqual({ ok: false, error: 'NOT_POSITIVE' });
    expect(parseDecimalAmount('0,00', 'EUR')).toEqual({ ok: false, error: 'NOT_POSITIVE' });
    expect(parseDecimalAmount('90071992547409.92', 'EUR')).toEqual({ ok: false, error: 'TOO_LARGE' });
    expect(parseDecimalAmount('90071992547409.91', 'EUR')).toEqual({ ok: true, value: Number.MAX_SAFE_INTEGER });
  });

  it('formatMinorUnits writes major units plainly, and parseDecimalAmount reads them back', () => {
    expect(formatMinorUnits(1_234, 'EUR')).toBe('12.34');
    expect(formatMinorUnits(5, 'USD')).toBe('0.05');
    expect(formatMinorUnits(-456, 'EUR')).toBe('-4.56');
    expect(formatMinorUnits(5_000, 'XOF')).toBe('5000');
    expect(formatMinorUnits(0, 'EUR')).toBe('0.00');
    for (const [amount, currency] of [[1, 'EUR'], [99, 'USD'], [100, 'EUR'], [123_456_789, 'USD'], [7, 'XOF']] as const) {
      expect(parseDecimalAmount(formatMinorUnits(amount, currency), currency)).toEqual({ ok: true, value: amount });
    }
    expect(() => formatMinorUnits(12.5, 'EUR')).toThrow(RangeError);
  });
});
