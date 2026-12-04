import { elapsedMsToReach } from '@shivala/fairness';
import { TEST_GAME_CONFIG, toPublicGameConfig } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import type { RoundView } from '../state/store.js';
import { sceneModel, tierOf, tierProgress } from './model.js';

const GROWTH = TEST_GAME_CONFIG.growthRatePerMs;
const T0 = 1_796_200_000_000;

function round(overrides: Partial<RoundView>): RoundView {
  return {
    roundId: 'r-000042',
    seedHash: 'ab'.repeat(32),
    houseEdgeBps: 300,
    maxMultiplierCents: 100_000,
    publicConfig: toPublicGameConfig(TEST_GAME_CONFIG),
    openedAtMs: T0,
    phase: 'BETTING',
    closesAt: T0 + 6_000,
    startedAt: null,
    crashPoint: null,
    seed: null,
    ...overrides,
  };
}

describe('scene model (J4-I3)', () => {
  it('counts down to the indicative end of betting, on the server clock', () => {
    const model = sceneModel(round({}), T0 + 1_800);
    expect(model).toMatchObject({ phase: 'BETTING', countdownMs: 4_200, bettingTotalMs: 6_000, multiplierCents: null });
    expect(sceneModel(round({}), T0 + 9_000).countdownMs).toBe(0);
  });

  it('computes the multiplier from startedAt, the server time and the growth rate of the round', () => {
    const running = round({ phase: 'RUNNING', closesAt: null, startedAt: T0 + 6_000 });
    expect(sceneModel(running, T0 + 6_000).multiplierCents).toBe(100);
    expect(sceneModel(running, T0 + 6_000 + Math.ceil(elapsedMsToReach(200, GROWTH))).multiplierCents).toBe(200);
    expect(sceneModel(running, T0 + 6_000 + 38_400).multiplierCents).toBe(1_001);
    // A server clock estimated slightly before the start never gives less than 1,00x.
    expect(sceneModel(running, T0 + 5_900).multiplierCents).toBe(100);
  });

  it('uses the growth rate published with the round, never a constant (D-046)', () => {
    const fast = round({
      phase: 'RUNNING',
      startedAt: T0,
      publicConfig: { ...toPublicGameConfig(TEST_GAME_CONFIG), growthRatePerMs: GROWTH * 2 },
    });
    expect(sceneModel(fast, T0 + Math.ceil(elapsedMsToReach(200, GROWTH * 2))).multiplierCents).toBe(200);
  });

  it('never shows more than the maximum multiplier of the round', () => {
    const capped = round({ phase: 'RUNNING', startedAt: T0, maxMultiplierCents: 150 });
    expect(sceneModel(capped, T0 + 60_000).multiplierCents).toBe(150);
  });

  it('a race left without news for days stays on the maximum, and never throws', () => {
    const forgotten = round({ phase: 'RUNNING', startedAt: T0 });
    const model = sceneModel(forgotten, T0 + 5 * 24 * 3_600_000);
    expect(model.multiplierCents).toBe(100_000);
    expect(model.elapsedMs).toBe(elapsedMsToReach(100_000, GROWTH));
  });

  it('freezes on the crash point of the server', () => {
    const crashed = round({ phase: 'CRASHED', startedAt: T0, crashPoint: 237, seed: 'cd'.repeat(32) });
    const model = sceneModel(crashed, T0 + 99_000);
    expect(model.multiplierCents).toBe(237);
    expect(model.elapsedMs).toBeCloseTo(elapsedMsToReach(237, GROWTH), 6);
  });

  it('shows no result for a voided round', () => {
    const voided = round({ phase: 'VOIDED', startedAt: T0, crashPoint: 900, seed: 'cd'.repeat(32) });
    expect(sceneModel(voided, T0 + 5_000).multiplierCents).toBeNull();
  });

  it('is identical for two rounds until the first one crashes (SPEC §10: nothing betrays the crash point)', () => {
    // While RUNNING the client holds no crash point at all: the two rounds are the same object.
    const a = round({ phase: 'RUNNING', startedAt: T0 });
    const b = round({ phase: 'RUNNING', startedAt: T0 });
    for (let t = 0; t <= 12_000; t += 250) expect(sceneModel(a, T0 + t)).toEqual(sceneModel(b, T0 + t));
    expect(Object.values(sceneModel(a, T0 + 5_000))).not.toContain(undefined);
  });

  it('raises the menace at 2x, 10x and 100x, from the elapsed time alone', () => {
    expect([100, 199, 200, 999, 1_000, 9_999, 10_000, 50_000].map(tierOf)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect(tierProgress(0, GROWTH)).toBe(0);
    expect(tierProgress(elapsedMsToReach(200, GROWTH) + 800, GROWTH)).toBeCloseTo(0.5, 5);
    expect(tierProgress(elapsedMsToReach(1_000, GROWTH) + 5_000, GROWTH)).toBe(2);
    expect(tierProgress(elapsedMsToReach(10_000, GROWTH) + 5_000, GROWTH)).toBe(3);
  });
});
