import { TEST_GAME_CONFIG, toPublicGameConfig } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import type { RoundView } from '../state/store.js';
import { sceneModel, tierProgress } from './model.js';
import { drawFrame } from './renderer.js';
import type { Ctx, FrameInput, Quality } from './renderer.js';

const T0 = 1_796_200_000_000;
const GROWTH = TEST_GAME_CONFIG.growthRatePerMs;

/** A canvas context that records every call and every property set, instead of drawing. */
function recorder(): { ctx: Ctx; log: string[] } {
  const log: string[] = [];
  const gradient = { addColorStop: (...args: unknown[]) => log.push(`stop(${args.join(',')})`) };
  const ctx = new Proxy(
    {},
    {
      get: (_target, property) => {
        const name = String(property);
        return (...args: unknown[]) => {
          log.push(`${name}(${args.join(',')})`);
          return name.startsWith('create') ? gradient : undefined;
        };
      },
      set: (_target, property, value) => {
        log.push(`${String(property)}=${typeof value === 'object' ? '[gradient]' : String(value)}`);
        return true;
      },
    },
  ) as unknown as Ctx;
  return { ctx, log };
}

function picture(input: FrameInput): string[] {
  const { ctx, log } = recorder();
  drawFrame(ctx, 800, 450, input);
  return log;
}

function round(overrides: Partial<RoundView>): RoundView {
  return {
    roundId: 'r-000042',
    seedHash: 'ab'.repeat(32),
    houseEdgeBps: 300,
    maxMultiplierCents: 100_000,
    publicConfig: toPublicGameConfig(TEST_GAME_CONFIG),
    openedAtMs: T0 - 6_000,
    phase: 'RUNNING',
    closesAt: null,
    startedAt: T0,
    crashPoint: null,
    seed: null,
    ...overrides,
  };
}

/** The frame the view draws for a round at a server time (no idle clock: it plays no part in a race). */
function frameOf(view: RoundView, serverNow: number, quality: Quality, stoppedForMs: number | null): FrameInput {
  const model = sceneModel(view, serverNow);
  return {
    phase: model.phase,
    elapsedMs: model.elapsedMs,
    tierProgress: tierProgress(model.elapsedMs, model.growthRatePerMs),
    growthRatePerMs: model.growthRatePerMs,
    idleMs: 0,
    stoppedForMs,
    quality,
  };
}

describe('scene pictures (J4-I3, SPEC §10)', () => {
  it.each(['full', 'light'] as const)('draws something in every phase (%s)', (quality) => {
    for (const phase of ['IDLE', 'BETTING', 'RUNNING', 'CRASHED', 'VOIDED'] as const) {
      const log = picture({ phase, elapsedMs: 12_000, tierProgress: 1, growthRatePerMs: GROWTH, idleMs: 3_000, stoppedForMs: phase === 'CRASHED' || phase === 'VOIDED' ? 500 : null, quality });
      expect(log.length).toBeGreaterThan(100);
      expect(log.filter((entry) => entry.includes('NaN') || entry.includes('undefined'))).toEqual([]);
    }
  });

  it('draws less in the light mode', () => {
    const base = { phase: 'RUNNING', elapsedMs: 80_000, tierProgress: 3, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: null } as const;
    expect(picture({ ...base, quality: 'light' }).length).toBeLessThan(picture({ ...base, quality: 'full' }).length * 0.8);
  });

  it('gives identical pictures for two rounds until the first one is stopped by the server', () => {
    // Round A will stop at 3,00x (18,3 s), round B at 9,00x: before `round.crashed`, the client
    // holds nothing that tells them apart, and the pictures are the same call for call.
    const a = round({ roundId: 'r-A' });
    const b = round({ roundId: 'r-B' });
    for (let t = 0; t <= 18_000; t += 500) {
      expect(picture(frameOf(a, T0 + t, 'full', null))).toEqual(picture(frameOf(b, T0 + t, 'full', null)));
    }
    // After the server stopped A, and only then, the pictures differ.
    const stoppedA = round({ roundId: 'r-A', phase: 'CRASHED', crashPoint: 300, seed: 'cd'.repeat(32) });
    expect(picture(frameOf(stoppedA, T0 + 18_400, 'full', 100))).not.toEqual(picture(frameOf(b, T0 + 18_400, 'full', null)));
  });

  it('draws the same single pursuer at every tier: the bull, and nothing of another animal', () => {
    // The ring at the muzzle is drawn at 1x, 2x, 10x and 100x alike. The eye is small and dark;
    // a discreet red glow comes into it at the high tiers only (owner's remark of 2026-12-02).
    for (const [elapsedMs, progress] of [[3_000, 0], [14_000, 1], [42_000, 2], [82_000, 3]] as const) {
      const log = picture({ phase: 'RUNNING', elapsedMs, tierProgress: progress, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: null, quality: 'full' });
      expect(log.filter((entry) => entry === 'strokeStyle=#e0b23f')).toHaveLength(1);
      expect(log.filter((entry) => entry === 'fillStyle=#ff4a2e')).toHaveLength(progress >= 2 ? 1 : 0);
    }
  });

  it('lowers the daylight with the tiers, and trembles the camera beyond 10x in the full scene only', () => {
    const at = (elapsedMs: number, progress: number, quality: Quality): string[] =>
      picture({ phase: 'RUNNING', elapsedMs, tierProgress: progress, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: null, quality });
    const translates = (log: string[]): string[] => log.filter((entry) => entry.startsWith('translate('));
    // Day: no veil over the scenery. Late afternoon: a veil.
    const veil = (log: string[]): number => log.filter((entry) => entry.startsWith('stop(') && entry.includes('rgba(226,128,44')).length;
    expect(veil(at(3_000, 0, 'full'))).toBe(0);
    expect(veil(at(42_000, 2, 'full'))).toBe(1);
    expect(veil(at(42_000, 2, 'light'))).toBe(1);
    // The first translation of a frame is the tremble of the camera, when there is one; the
    // next one is the first plane of the scenery, on a whole pixel.
    const trembles = (log: string[]): boolean => !/^translate\(-?\d+,0\)$/.test(translates(log)[0] ?? '');
    expect(trembles(at(14_000, 1, 'full'))).toBe(false);
    expect([42_000, 42_050, 42_100, 42_150].some((t) => trembles(at(t, 2, 'full')))).toBe(true);
    expect([42_000, 42_050, 42_100, 42_150].some((t) => trembles(at(t, 2, 'light')))).toBe(false);
  });

  it('ends a round without violence: a tumble in the dust, never a red stain', () => {
    for (const progress of [1, 3]) {
      for (const stoppedForMs of [0, 150, 320, 600, 1_000, 1_600, 5_000]) {
        const log = picture({ phase: 'CRASHED', elapsedMs: 18_000, tierProgress: progress, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs, quality: 'full' });
        expect(log.filter((entry) => entry.includes('NaN') || entry.includes('undefined'))).toEqual([]);
        // The only red of the scene is the glow in the eye of the bull at the high tiers (the pack is brick).
        const reds = new Set(log.filter((entry) => /^(fill|stroke)Style=#(ff|e[0-9a-f]|d[0-9a-f])[0-4]/.test(entry)));
        expect([...reds].sort()).toEqual(progress >= 2 ? ['fillStyle=#ff4a2e'] : []);
      }
    }
  });

  it('freezes a voided round calmly: no tumble, no cloud', () => {
    const voided = picture({ phase: 'VOIDED', elapsedMs: 9_000, tierProgress: 0.4, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: 3_000, quality: 'full' });
    const later = picture({ phase: 'VOIDED', elapsedMs: 9_000, tierProgress: 0.4, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: 3_000, quality: 'full' });
    expect(voided).toEqual(later);
    expect(voided.filter((entry) => entry.startsWith('rotate(6.28'))).toEqual([]);
  });
});
