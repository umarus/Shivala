import { describe, expect, it } from 'vitest';

import { DurationStats } from './metrics.js';

describe('DurationStats (J3-K2, D-086 point 1)', () => {
  it('summarises what was recorded since the last drain, then starts again', () => {
    const stats = new DurationStats();
    expect(stats.drain()).toEqual({ count: 0, p50Ms: null, p99Ms: null, maxMs: null });
    for (let i = 1; i <= 100; i += 1) stats.record(i);
    expect(stats.drain()).toEqual({ count: 100, p50Ms: 50, p99Ms: 99, maxMs: 100 });
    expect(stats.drain()).toEqual({ count: 0, p50Ms: null, p99Ms: null, maxMs: null });
  });

  it('keeps a bounded number of samples; count and maximum stay exact', () => {
    const stats = new DurationStats(4);
    for (const value of [900, 1, 2, 3, 4]) stats.record(value);
    // The centiles are those of the last four samples; the maximum is the one of all five.
    expect(stats.drain()).toEqual({ count: 5, p50Ms: 2, p99Ms: 4, maxMs: 900 });
  });

  it('ignores a non-finite duration and never reports a negative one', () => {
    const stats = new DurationStats();
    stats.record(Number.NaN);
    stats.record(-3);
    expect(stats.drain()).toEqual({ count: 1, p50Ms: 0, p99Ms: 0, maxMs: 0 });
    expect(() => new DurationStats(0)).toThrow();
  });
});
