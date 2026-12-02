import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createSystemClock, isoTimestamp } from './clock.js';
import { ManualClock } from './testing/manual-clock.js';

const SRC = import.meta.dirname;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

describe('engine clock (CONVENTIONS §5)', () => {
  it('system clock: the monotonic time never goes back and the wall clock is an integer', () => {
    const clock = createSystemClock();
    const first = clock.monotonicMs();
    const second = clock.monotonicMs();
    expect(second).toBeGreaterThanOrEqual(first);
    expect(Number.isSafeInteger(clock.wallClockMs())).toBe(true);
  });

  it('reads the wall clock in clock.ts only, and nowhere else in the engine (SPEC §2)', () => {
    const offenders = sourceFiles(SRC)
      .filter((path) => /\bDate\s*\.\s*now\b|new Date\(/.test(readFileSync(path, 'utf8')))
      .map((path) => path.slice(SRC.length + 1));
    expect(offenders).toEqual(['clock.ts']);
  });

  it('arms real timers in scheduler.ts only: everywhere else time is injected', () => {
    // Test code that waits for a real Redis (`*.suite.ts`, `testing/redis-*.ts`) is not engine logic.
    const isRedisTestSupport = (path: string): boolean => path.endsWith('.suite.ts') || /[\\/]testing[\\/]redis-[a-z]+\.ts$/.test(path);
    const offenders = sourceFiles(SRC)
      .filter((path) => !isRedisTestSupport(path))
      .filter((path) => /\bset(Timeout|Interval|Immediate)\b/.test(readFileSync(path, 'utf8')))
      .map((path) => path.slice(SRC.length + 1));
    expect(offenders).toEqual(['scheduler.ts']);
  });

  it('formats a wall-clock time as ISO 8601, without reading any clock', () => {
    expect(isoTimestamp(1_893_456_000_005)).toBe('2030-01-01T00:00:00.005Z');
  });

  it('manual clock: moves only by hand, fractions included, and never backwards', () => {
    const clock = new ManualClock({ startMs: 10, wallOriginMs: 1_000 });
    expect(clock.monotonicMs()).toBe(10);
    clock.advance(0.25);
    expect(clock.monotonicMs()).toBe(10.25);
    expect(clock.wallClockMs()).toBe(1_010);
    clock.advanceTo(500);
    expect(clock.monotonicMs()).toBe(500);
    expect(() => clock.advance(-1)).toThrow();
    expect(() => clock.advanceTo(499)).toThrow();
  });
});
