import { describe, expect, it } from 'vitest';

import { AlertCounter, ratioBps } from './metrics.js';
import type { BetsAlert } from './ports.js';

describe('measures of the bets service: ratios in whole basis points, alerts counted by code (J3-M1)', () => {
  it('a ratio is floored to the basis point and exact on large whole amounts; no stake, no ratio', () => {
    expect(ratioBps(20_000, 10_000)).toBe(20_000);
    expect(ratioBps(9_700, 10_000)).toBe(9_700);
    expect(ratioBps(1, 3)).toBe(3_333);
    expect(ratioBps(2, 3)).toBe(6_666);
    expect(ratioBps(0, 5_000)).toBe(0);
    expect(ratioBps(0, 0)).toBeNull();
    expect(ratioBps(5, 0)).toBeNull();
    // Beyond what a float product would keep exact.
    expect(ratioBps(9_007_199_254_740_991, 9_007_199_254_740_991)).toBe(10_000);
    expect(ratioBps(9_007_199_254_740_990, 9_007_199_254_740_991)).toBe(9_999);
  });

  it('refuses a fractional or negative amount: an amount is a whole number of XOF', () => {
    expect(() => ratioBps(1.5, 3)).toThrow(RangeError);
    expect(() => ratioBps(-1, 3)).toThrow(RangeError);
    expect(() => ratioBps(1, Number.NaN)).toThrow(RangeError);
  });

  it('counts every alert by code and hands it to the sink untouched', () => {
    const raised: BetsAlert[] = [];
    const counter = new AlertCounter({ raise: (alert) => raised.push(alert) });
    expect(counter.counts()).toEqual({});
    counter.raise({ code: 'ROUND_LEFT_OPEN', context: { roundId: 'r-1' } });
    counter.raise({ code: 'ROUND_LEFT_OPEN', context: { roundId: 'r-2' } });
    counter.raise({ code: 'STREAM_ENTRY_REJECTED', context: {} });
    expect(counter.counts()).toEqual({ ROUND_LEFT_OPEN: 2, STREAM_ENTRY_REJECTED: 1 });
    expect(raised.map((alert) => alert.context)).toEqual([{ roundId: 'r-1' }, { roundId: 'r-2' }, {}]);
  });
});
