import { TEST_GAME_CONFIG, toPublicGameConfig } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import type { RoundView } from '../state/store.js';
import { sceneModel, tierProgress } from './model.js';
import { chaseGapAt, distanceAt, drawFrame, speedAt } from './renderer.js';
import type { Ctx, FrameInput, Quality } from './renderer.js';

const T0 = 1_796_200_000_000;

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
    idleMs: 0,
    stoppedForMs,
    quality,
  };
}

describe('scene pictures (J4-I3, SPEC §10)', () => {
  it.each(['full', 'light'] as const)('draws something in every phase (%s)', (quality) => {
    for (const phase of ['IDLE', 'BETTING', 'RUNNING', 'CRASHED', 'VOIDED'] as const) {
      const log = picture({ phase, elapsedMs: 12_000, tierProgress: 1, idleMs: 3_000, stoppedForMs: phase === 'CRASHED' || phase === 'VOIDED' ? 500 : null, quality });
      expect(log.length).toBeGreaterThan(100);
      expect(log.filter((entry) => entry.includes('NaN') || entry.includes('undefined'))).toEqual([]);
    }
  });

  it('draws less in the light mode', () => {
    const base = { phase: 'RUNNING', elapsedMs: 80_000, tierProgress: 3, idleMs: 0, stoppedForMs: null } as const;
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

  it('keeps the beast behind the adventurer for the whole race: only round.crashed closes the gap', () => {
    for (let t = 0; t <= 120_000; t += 50) {
      const gap = chaseGapAt(t);
      expect(gap).toBeGreaterThan(0.12);
      expect(gap).toBeLessThan(0.55);
    }
  });

  it('scrolls faster and faster, up to a top speed', () => {
    expect(speedAt(10_000)).toBeGreaterThan(speedAt(0));
    expect(speedAt(60_000)).toBeGreaterThan(speedAt(10_000));
    expect(speedAt(600_000)).toBe(speedAt(300_000));
    let previous = -1;
    for (let t = 0; t <= 200_000; t += 1_000) {
      expect(distanceAt(t)).toBeGreaterThan(previous);
      previous = distanceAt(t);
    }
  });
});
