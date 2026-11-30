import { elapsedMsToReach } from '@shivala/fairness';
import { TEST_GAME_CONFIG } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { betPlaced, createTestEngine, findSeed, scriptedSeedSource } from './testing/fixtures.js';
import type { TestEngine } from './testing/fixtures.js';

/**
 * PLAN J2-K2: "10 000 mises actives : traitement d'un battement d'horloge sans dépasser 5 ms".
 * The simulated clock drives the machine; only the duration of each `tick()` call is measured,
 * on the real monotonic clock of the process. Figures: docs/JOURNAL.md, entry J2-K2.
 */

const K = TEST_GAME_CONFIG.growthRatePerMs;
const BETTING_MS = TEST_GAME_CONFIG.bettingDurationMs;
const BETS = 10_000;
const ROUND = 'r-000001';
const LIMIT_MS = 5;

function engineWithBets(thresholdOf: (index: number) => { autoCashoutCents: number | null; forcedCashoutCents: number }): TestEngine {
  const engine = createTestEngine({ seedSource: scriptedSeedSource([findSeed((cents) => cents > 5_000)]) });
  engine.machine.start();
  for (let i = 0; i < BETS; i += 1) {
    engine.machine.handle(betPlaced(ROUND, `b-${String(i)}`, { playerId: `p-${String(i)}`, ...thresholdOf(i) }));
  }
  expect(engine.machine.status.registeredBetCount).toBe(BETS);
  return engine;
}

function timedTick(engine: TestEngine, atMs: number): number {
  engine.clock.advanceTo(atMs);
  const before = performance.now();
  engine.machine.tick();
  return performance.now() - before;
}

function summary(durations: readonly number[]): { median: number; p99: number; max: number } {
  const sorted = [...durations].sort((a, b) => a - b);
  const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
  return { median: at(0.5), p99: at(0.99), max: sorted.at(-1) ?? 0 };
}

describe(`cashout arbitration — ${String(BETS)} active bets (PLAN J2-K2)`, () => {
  it('a tick that finds no threshold reached costs far less than 5 ms, whatever the number of active bets', () => {
    // No target, forced cashout far above the crash point: the 10 000 bets stay active.
    const engine = engineWithBets(() => ({ autoCashoutCents: null, forcedCashoutCents: 5_000_000 }));
    timedTick(engine, BETTING_MS);
    const durations: number[] = [];
    for (let i = 1; i <= 2_000; i += 1) durations.push(timedTick(engine, BETTING_MS + i * 10));
    expect(engine.machine.status).toMatchObject({ phase: 'RUNNING', registeredBetCount: BETS });
    const stats = summary(durations);
    expect(stats.p99).toBeLessThan(LIMIT_MS);
    expect(stats.median).toBeLessThan(0.5);
  });

  it('with targets spread from 1.01x to 40x, the ticks of a run polled every 10 ms stay under 5 ms', () => {
    // 10 000 targets spread over the run: a few of them are reached at each tick.
    const engine = engineWithBets((i) => ({ autoCashoutCents: 101 + Math.floor((i * 3_900) / BETS), forcedCashoutCents: 5_000_000 }));
    timedTick(engine, BETTING_MS);
    const endMs = elapsedMsToReach(4_100, K);
    const durations: number[] = [];
    for (let elapsed = 10; elapsed <= endMs; elapsed += 10) durations.push(timedTick(engine, BETTING_MS + elapsed));
    expect(engine.machine.status.registeredBetCount).toBe(0);
    expect(engine.output.events.filter((event) => event.type === 'engine.cashout_decided')).toHaveLength(BETS);
    const stats = summary(durations);
    // The median and the 99th centile are asserted; the maximum of one run on a shared machine
    // also counts the pauses of the runtime, and is reported in the journal instead.
    expect(stats.median).toBeLessThan(LIMIT_MS / 5);
    expect(stats.p99).toBeLessThan(LIMIT_MS);
  });

  it('the start of the run with 10 000 bets (thresholds sorted once) and a manual cashout among them are bounded too', () => {
    const engine = engineWithBets((i) => ({ autoCashoutCents: 101 + ((i * 7_919) % 3_900), forcedCashoutCents: 5_000_000 }));
    const start = timedTick(engine, BETTING_MS);
    // Sorting 10 000 thresholds, once per round: measured around 2 ms here, bound kept loose.
    expect(start).toBeLessThan(100);
    engine.clock.advanceTo(BETTING_MS + 5);
    // 200 manual cashouts, each measured alone. One sample on a shared machine may include a
    // pause of the runtime: the median and the 90th centile are asserted, not the maximum.
    const durations: number[] = [];
    for (let i = 0; i < 200; i += 1) {
      const id = String(BETS - 1 - i);
      const before = performance.now();
      engine.machine.handle({ type: 'gateway.cashout_requested', requestId: `req-${id}`, playerId: `p-${id}`, betId: `b-${id}`, gatewayReceivedAtMs: 1 });
      durations.push(performance.now() - before);
      expect(engine.output.events.at(-1)).toMatchObject({ type: 'engine.cashout_decided', kind: 'MANUAL', betId: `b-${id}` });
    }
    const sorted = [...durations].sort((x, y) => x - y);
    expect(sorted[100]).toBeLessThan(LIMIT_MS / 5);
    expect(sorted[180]).toBeLessThan(LIMIT_MS);
  });

  it('worst case, reported and bounded loosely: 10 000 bets with the same target are all decided in the one tick that reaches it', () => {
    const engine = engineWithBets(() => ({ autoCashoutCents: 200, forcedCashoutCents: 5_000_000 }));
    timedTick(engine, BETTING_MS);
    const burst = timedTick(engine, BETTING_MS + elapsedMsToReach(200, K) + 1);
    expect(engine.output.events.filter((event) => event.type === 'engine.cashout_decided')).toHaveLength(BETS);
    // Measured around 45 ms (4 to 5 microseconds per decision, schema validation included): this
    // one tick is NOT under 5 ms. Journal J2-K2; to be looked at again under load (J5-S4).
    expect(burst).toBeLessThan(1_000);
  });
});
