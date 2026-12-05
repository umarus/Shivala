import { describe, expect, it } from 'vitest';

import { STALE_ROUND_GRACE_MS, publicMultiplier, readSnapshot } from './live.js';

/** Defect 3 of Inès: with the engine stopped, the live screen extrapolated a running round without end (7 231x). */
describe('public multiplier of the live screen', () => {
  const startedAtMs = 1_000_000;
  const rate = 0.00006;
  // 1 000.00x is reached after ln(1000) / rate milliseconds.
  const atMaxMs = Math.log(1_000) / rate;
  const snapshot = readSnapshot(
    JSON.stringify({ state: 'RUNNING', roundId: 'r-1', roomId: 'main', openedAtMs: 0, closesAtMs: 1, startedAtMs, maxMultiplierCents: 100_000, publicConfig: { growthRatePerMs: rate } }),
  );
  if (snapshot === null) throw new Error('snapshot not read');

  it('follows the curve while the round may still be running', () => {
    expect(publicMultiplier(snapshot, startedAtMs + 1_000)).toEqual({ multiplierCents: 106, stale: false });
  });

  it('never goes above the maximal multiplier of the round', () => {
    expect(publicMultiplier(snapshot, startedAtMs + atMaxMs + STALE_ROUND_GRACE_MS / 2)).toEqual({ multiplierCents: 100_000, stale: false });
  });

  it('says the snapshot is stale (no multiplier) once the round would have ended more than the grace ago', () => {
    expect(publicMultiplier(snapshot, startedAtMs + atMaxMs + STALE_ROUND_GRACE_MS + 1_000)).toEqual({ multiplierCents: null, stale: true });
    expect(publicMultiplier(snapshot, startedAtMs + 10 * 24 * 3_600_000)).toEqual({ multiplierCents: null, stale: true });
  });

  it('shows nothing for a round that is not running, or a snapshot without its maximum', () => {
    const betting = readSnapshot(JSON.stringify({ state: 'BETTING', roundId: 'r-2', openedAtMs: 0, closesAtMs: 1, maxMultiplierCents: 100_000, publicConfig: { growthRatePerMs: rate } }));
    const withoutMax = readSnapshot(JSON.stringify({ state: 'RUNNING', roundId: 'r-3', openedAtMs: 0, closesAtMs: 1, startedAtMs, publicConfig: { growthRatePerMs: rate } }));
    expect(betting === null ? null : publicMultiplier(betting, startedAtMs)).toEqual({ multiplierCents: null, stale: false });
    expect(withoutMax === null ? null : publicMultiplier(withoutMax, startedAtMs + 1_000)).toEqual({ multiplierCents: null, stale: false });
  });
});
