import { describe, expect, it } from 'vitest';

import { addDays, bps, daysBetween, fingerprint, floorDiv, monthBounds, monthsBetween, previousMonth, safeInteger, theoreticalHoldBps } from './figures.js';
import { consolidated, rateFor } from './reports.js';

describe('figures of the reports: exact integer arithmetic (BACKOFFICE.md §6)', () => {
  it('rounds every ratio DOWN, towards minus infinity for a negative GGR; nothing staked, no ratio', () => {
    expect(floorDiv(7n, 2n)).toBe(3n);
    expect(floorDiv(-7n, 2n)).toBe(-4n);
    expect(floorDiv(-8n, 2n)).toBe(-4n);
    expect(bps(-800, 19_000)).toBe(-422);
    expect(bps(19_800, 19_000)).toBe(10_421);
    expect(bps(0, 0)).toBeNull();
    expect(theoreticalHoldBps(366_600n, 1_333)).toBe(275);
    expect(theoreticalHoldBps(0n, 0)).toBeNull();
    // A product beyond the safe integers stays exact (bigint).
    expect(bps(9_007_199_254_740_991, 9_007_199_254_740_991)).toBe(10_000);
  });

  it('reads sums of the database as safe integers, never rounded silently', () => {
    expect(safeInteger('123')).toBe(123);
    expect(safeInteger(null)).toBe(0);
    expect(() => safeInteger('9007199254740993')).toThrow(RangeError);
  });

  it('calendar days and months, without time zone', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(daysBetween('2026-01-30', '2026-02-01')).toEqual(['2026-01-30', '2026-01-31', '2026-02-01']);
    expect(daysBetween('2026-02-01', '2026-01-31')).toEqual([]);
    expect(monthBounds('2024-02')).toEqual({ first: '2024-02-01', last: '2024-02-29' });
    expect(monthBounds('2025-12')).toEqual({ first: '2025-12-01', last: '2025-12-31' });
    expect(previousMonth('2026-01')).toBe('2025-12');
    expect(monthsBetween('2025-11-15', '2026-01-02')).toEqual(['2025-11', '2025-12', '2026-01']);
  });

  it('a fingerprint depends on the content and its order', () => {
    expect(fingerprint({ a: 1, b: 2 })).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprint({ a: 1, b: 2 })).not.toBe(fingerprint({ b: 2, a: 1 }));
  });

  it('indicative consolidation (D-115): the rate of the day, its date, rounded down; no rate, no figure', () => {
    const rates = [
      { from: 'EUR', to: 'XOF', rate: '650', effectiveDate: '2026-02-01' },
      { from: 'EUR', to: 'XOF', rate: '655.957', effectiveDate: '2026-01-01' },
    ] as const;
    expect(rateFor(rates, 'EUR', 'XOF', '2025-12-31')).toBeNull();
    expect(rateFor(rates, 'EUR', 'XOF', '2026-01-31')?.rate).toBe('655.957');
    expect(rateFor(rates, 'EUR', 'XOF', '2026-02-01')?.rate).toBe('650');
    expect(consolidated(-451, 'EUR', 'XOF', '2026-01-31', rates)).toEqual({ indicative: true, source: { currency: 'EUR', amount: -451 }, converted: { currency: 'XOF', amount: -2_959, rate: '655.957', rateDate: '2026-01-01' } });
    expect(consolidated(1_000, 'XOF', 'EUR', '2026-01-31', rates).converted).toBeNull();
    expect(consolidated(1_000, 'XOF', 'XOF', '2026-01-31', rates).converted).toEqual({ currency: 'XOF', amount: 1_000, rate: '1', rateDate: '2026-01-31' });
  });
});
