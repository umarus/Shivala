import { describe, expect, it } from 'vitest';

import { BACKOFFICE_EXAMPLES } from '@shivala/protocol/backoffice';

import { formatBps, formatCount, formatMinorAsMajor, formatMoney, parseAmountInput } from './money.js';

/** Writes the test expectations with plain spaces; the formatter uses no-break ones. */
const plain = (text: string): string => text.replace(/[\u00A0\u202F]/g, ' ').replace(/\u2212/g, '-');

describe('formatMoney (D-114: decimals of the currency, French grouping)', () => {
  it('writes the three examples of the plan', () => {
    expect(plain(formatMoney(5_000, 'XOF'))).toBe('5 000 F CFA');
    expect(plain(formatMoney(1_234, 'EUR'))).toBe('12,34 €');
    expect(plain(formatMoney(300, 'USD'))).toBe('3,00 $');
  });

  it('never writes decimals for XOF, always two for EUR and USD', () => {
    expect(plain(formatMoney(0, 'XOF'))).toBe('0 F CFA');
    expect(plain(formatMoney(0, 'EUR'))).toBe('0,00 €');
    expect(plain(formatMoney(5, 'EUR'))).toBe('0,05 €');
    expect(plain(formatMoney(50_000_000, 'XOF'))).toBe('50 000 000 F CFA');
    expect(plain(formatMoney(7_500_000, 'EUR'))).toBe('75 000,00 €');
    expect(plain(formatMoney(Number.MAX_SAFE_INTEGER, 'USD'))).toBe('90 071 992 547 409,91 $');
  });

  it('signs a negative amount (GGR, worst case) with a minus sign', () => {
    expect(plain(formatMoney(-456, 'EUR'))).toBe('-4,56 €');
    expect(plain(formatMoney(-2_072_450, 'XOF'))).toBe('-2 072 450 F CFA');
    expect(formatMoney(-1, 'EUR')).toBe('\u22120,01\u00A0€');
  });

  it('keeps the number and its symbol together (no-break space)', () => {
    expect(formatMoney(1_234_567, 'EUR')).toBe('12\u202F345,67\u00A0€');
    expect(formatMoney(5_000, 'XOF')).toBe('5\u202F000\u00A0F\u00A0CFA');
  });

  it('refuses a non-integer amount (never a float in a contract)', () => {
    expect(() => formatMoney(12.5, 'EUR')).toThrow(RangeError);
    expect(() => formatMinorAsMajor(Number.NaN, 'XOF')).toThrow(RangeError);
  });

  it('formats every amount of the contract examples without throwing', () => {
    const groups = BACKOFFICE_EXAMPLES.reportSummary.response.groups;
    expect(groups.map((group) => plain(formatMoney(group.ggr, group.currency)))).toEqual(['300 000 F CFA', '307,23 €']);
  });
});

describe('formatCount and formatBps', () => {
  it('groups counts', () => {
    expect(plain(formatCount(1_210))).toBe('1 210');
    expect(plain(formatCount(-12))).toBe('-12');
    expect(formatCount(999)).toBe('999');
  });

  it('writes basis points as an exact percentage', () => {
    expect(plain(formatBps(333))).toBe('3,33 %');
    expect(plain(formatBps(9_666))).toBe('96,66 %');
    expect(plain(formatBps(5))).toBe('0,05 %');
    expect(plain(formatBps(-12))).toBe('-0,12 %');
    expect(plain(formatBps(1_000_000))).toBe('10 000,00 %');
  });
});

describe('parseAmountInput (J6-I1: an XOF amount with cents is refused before sending)', () => {
  it('converts major units into minor units of the currency', () => {
    expect(parseAmountInput('12,34', 'EUR')).toEqual({ ok: true, value: 1_234 });
    expect(parseAmountInput('12.3', 'USD')).toEqual({ ok: true, value: 1_230 });
    expect(parseAmountInput('5000', 'XOF')).toEqual({ ok: true, value: 5_000 });
    expect(parseAmountInput(' 5 000 ', 'XOF')).toEqual({ ok: true, value: 5_000 });
    expect(parseAmountInput('1\u202F500,00', 'EUR')).toEqual({ ok: true, value: 150_000 });
  });

  it('refuses cents in XOF, and a third decimal in EUR or USD', () => {
    const xof = parseAmountInput('100,50', 'XOF');
    expect(xof.ok).toBe(false);
    if (!xof.ok) expect(xof.error).toMatch(/franc CFA n’a pas de centimes/);
    expect(parseAmountInput('100,0', 'XOF').ok).toBe(false);
    expect(parseAmountInput('12,345', 'EUR').ok).toBe(false);
    expect(parseAmountInput('0,001', 'USD').ok).toBe(false);
  });

  it('refuses what is not a positive amount, with a French message', () => {
    for (const text of ['', 'abc', '-5', '1e3', '12,3,4', '1 000.5.']) {
      const result = parseAmountInput(text, 'EUR');
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/^Montant illisible/);
    }
    const zero = parseAmountInput('0,00', 'EUR');
    expect(zero.ok).toBe(false);
    if (!zero.ok) expect(zero.error).toMatch(/supérieur à zéro/);
    const huge = parseAmountInput('99999999999999999999', 'XOF');
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.error).toBe('Montant trop grand.');
  });
});
