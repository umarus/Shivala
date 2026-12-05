import { TEST_GAME_CONFIG, toPublicGameConfig } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import type { RoundView } from '../state/store.js';
import { ART_SPEC, emptyArt } from './art.js';
import type { Picture, SceneArt } from './art.js';
import { sceneModel, tierProgress } from './model.js';
import { START_CLIP_MS, drawFrame } from './renderer.js';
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

/** Stand-ins for the loaded pictures: the recorder prints them by name. */
function loaded(quality: Quality, missing: readonly string[] = []): SceneArt {
  const named = (name: string): Picture | null => (missing.includes(name) ? null : ({ toString: () => `<${name}>` } as unknown as Picture));
  return {
    quality,
    spec: ART_SPEC[quality],
    pictures: {
      sky: named('sky'),
      horizon: named('horizon'),
      cloudsFar: named('cloudsFar'),
      cloudsNear: named('cloudsNear'),
      ground: named('ground'),
      runnerRun: named('runnerRun'),
      runnerHalt: named('runnerHalt'),
      runnerDown: named('runnerDown'),
      bisonRun: named('bisonRun'),
      bisonHalt: named('bisonHalt'),
      bisonStart: named('bisonStart'),
      impact: named('impact'),
      props: named('props'),
    },
  };
}

function picture(input: FrameInput, art: SceneArt = loaded(input.quality)): string[] {
  const { ctx, log } = recorder();
  drawFrame(ctx, 800, 450, input, art);
  return log;
}

/** One drawing: what it drew, and its report. */
function pictureAndReport(input: FrameInput, art: SceneArt = loaded(input.quality)): { log: string[]; caught: boolean } {
  const { ctx, log } = recorder();
  return { log, caught: drawFrame(ctx, 800, 450, input, art).caught };
}

function caughtAt(input: FrameInput, art: SceneArt = loaded(input.quality)): boolean {
  return drawFrame(recorder().ctx, 800, 450, input, art).caught;
}

/** The figures drawn from their loops and poses (not the take of the end). */
const FIGURES = ['runnerRun', 'runnerHalt', 'runnerDown', 'bisonRun', 'bisonHalt', 'bisonStart'] as const;
/** The filmed pieces: left out, the scene falls back on the still poses under dust. */
const FILMS = ['impact', 'bisonStart'] as const;
/** The numbers of a `drawImage` call, after the picture. */
const numbers = (entry: string): number[] => entry.slice(entry.indexOf('>,') + 2, -1).split(',').map(Number);

const drawn = (log: readonly string[], name: string): string[] => log.filter((entry) => entry.startsWith(`drawImage(<${name}>`));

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
      expect(log.length).toBeGreaterThan(60);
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

  it('draws the same single pursuer at every tier: the bison, from the same sheet', () => {
    for (const [elapsedMs, progress] of [[3_000, 0], [14_000, 1], [42_000, 2], [82_000, 3]] as const) {
      const log = picture({ phase: 'RUNNING', elapsedMs, tierProgress: progress, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: null, quality: 'light' });
      expect(drawn(log, 'bisonRun')).toHaveLength(1);
      expect(drawn(log, 'runnerRun')).toHaveLength(1);
      expect(drawn(log, 'bisonHalt')).toHaveLength(0);
    }
    // Full scene: its rim of amber light is the same frame added to itself, from 2x on.
    const full = (elapsedMs: number, progress: number): string[] =>
      drawn(picture({ phase: 'RUNNING', elapsedMs, tierProgress: progress, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: null, quality: 'full' }), 'bisonRun');
    expect(full(3_000, 0)).toHaveLength(1);
    expect(full(42_000, 2)).toHaveLength(2);
    expect(new Set(full(42_000, 2)).size).toBe(1);
  });

  it('takes every frame from inside the sheet, on the ground line, at one scale for the man and the bison', () => {
    for (const quality of ['full', 'light'] as const) {
      const spec = ART_SPEC[quality];
      for (let t = 2_000; t < 4_000; t += 37) {
        const log = picture({ phase: 'RUNNING', elapsedMs: t, tierProgress: 0, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: null, quality });
        const runner = numbers(drawn(log, 'runnerRun')[0] ?? '');
        const bison = numbers(drawn(log, 'bisonRun')[0] ?? '');
        for (const [frame, loop] of [[runner, spec.runner.run], [bison, spec.bison.run]] as const) {
          const [sx = -1, sy = -1, sw = 0, sh = 0, , dy = 0, dw = 0, dh = 0] = frame;
          expect(sx).toBeGreaterThanOrEqual(0);
          expect(sy).toBeGreaterThanOrEqual(0);
          expect(sx + sw).toBeLessThanOrEqual(loop.columns * loop.cellW);
          expect(sy + sh).toBeLessThanOrEqual(Math.ceil(loop.frames / loop.columns) * loop.cellH);
          expect([sw, sh]).toEqual([loop.w, loop.h]);
          // Same factor from sheet to screen for both figures; the ground row lands on the track.
          expect(dw / sw).toBeCloseTo(450 / spec.unit, 6);
          expect(dh / sh).toBeCloseTo(dw / sw, 6);
          expect(dy + loop.groundY * (dh / sh)).toBeCloseTo(450 * 0.865, 6);
        }
      }
    }
  });

  it('plays the loop of the runner with the ground: one loop per stride of ground, every frame in turn', () => {
    const seen = new Set<string>();
    const spec = ART_SPEC.full.runner.run;
    for (let t = 3_000; t < 3_000 + 600; t += 4) {
      const log = picture({ phase: 'RUNNING', elapsedMs: t, tierProgress: 0, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: null, quality: 'full' });
      seen.add((drawn(log, 'runnerRun')[0] ?? '').split(',').slice(1, 3).join(','));
    }
    expect(seen.size).toBe(spec.frames);
  });

  it('sharpens the amber light with the tiers, and trembles the camera beyond 10x in the full scene only', () => {
    const at = (elapsedMs: number, progress: number, quality: Quality): string[] =>
      picture({ phase: 'RUNNING', elapsedMs, tierProgress: progress, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: null, quality });
    const glow = (log: string[]): number => log.filter((entry) => entry.startsWith('createLinearGradient(0,180,')).length;
    expect(glow(at(3_000, 0, 'full'))).toBe(0);
    expect(glow(at(42_000, 2, 'full'))).toBe(1);
    // The first translation of a frame is the tremble of the camera, when there is one.
    const trembles = (log: string[]): boolean => {
      const save = log.indexOf('save()');
      return (log[save + 1] ?? '').startsWith('translate(');
    };
    expect(trembles(at(14_000, 1, 'full'))).toBe(false);
    expect([42_000, 42_050, 42_100, 42_150].some((t) => trembles(at(t, 2, 'full')))).toBe(true);
    expect([42_000, 42_050, 42_100, 42_150].some((t) => trembles(at(t, 2, 'light')))).toBe(false);
  });

  it('ends a round in one take: the bison closes in on its loop, the take follows on both loops on the ground line, plays forward and its last frame stays', () => {
    for (const quality of ['full', 'light'] as const) {
      const spec = ART_SPEC[quality];
      const take = spec.impact;
      if (take === undefined) throw new Error('missing take');
      const k = (450 / spec.unit) * take.zoom;
      // 1,00x (stopped at once, the bison still springing from its standstill), early, each tier.
      for (const [elapsedMs, progress] of [[0, 0], [300, 0], [5_000, 0], [18_000, 1], [18_137, 1], [90_000, 3], [90_211, 3]] as const) {
        let frame = -1;
        let before: string[] = [];
        let soundAt = -1;
        for (let stoppedForMs = 0; stoppedForMs <= 5_000; stoppedForMs += stoppedForMs < 3_400 ? 10 : 800) {
          const input = { phase: 'CRASHED', elapsedMs, tierProgress: progress, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs, quality } as const;
          // One drawing per image, read twice: what it drew, and whether it says the bison caught him.
          const { log, caught } = pictureAndReport(input);
          // ONE expectation per image for what every image must be (about 4 800 images: an
          // expectation per entry of each log made most of the time of this test). Each fault is
          // named, with the image it is in.
          const at = `${quality} ${String(elapsedMs)} ms, stopped for ${String(stoppedForMs)} ms`;
          const faults: string[] = [];
          for (const entry of log) {
            if (entry.includes('NaN') || entry.includes('undefined')) faults.push(`${at}: not a number in ${entry}`);
            // No colour of the scene is red: amber at the reddest, green at least half of the red.
            const match = /rgba\((\d+),(\d+),(\d+)/.exec(entry);
            if (match !== null && Number(match[2]) < Number(match[1]) * 0.5) faults.push(`${at}: red ${entry}`);
          }
          const call = drawn(log, 'impact').map(numbers)[0];
          if (call === undefined) {
            if (frame !== -1) faults.push(`${at}: the take stopped after frame ${String(frame)}`);
            if (drawn(log, 'runnerRun').length + drawn(log, 'runnerHalt').length === 0) faults.push(`${at}: no runner before the take`);
          } else {
            const now = Math.round(((call[1] ?? 0) - take.pad) / take.cellH) * take.columns + Math.round(((call[0] ?? 0) - take.pad) / take.cellW);
            if (frame === -1) {
              // The first frame of the take: one of those that follow the loops, laid on the runner's loop.
              expect(take.entries.map((entry) => entry.frame)).toContain(now);
              const run = numbers(drawn(before, 'runnerRun')[0] ?? '');
              const runFrame = Math.round(((run[1] ?? 0) - spec.runner.run.pad) / spec.runner.run.cellH) * spec.runner.run.columns + Math.round(((run[0] ?? 0) - spec.runner.run.pad) / spec.runner.run.cellW);
              // (The loop may have stepped to its next frame in these last milliseconds.)
              const shifts = take.entries.filter((entry) => entry.frame === now).flatMap((entry) => [entry.runner[runFrame]?.[1] ?? NaN, entry.runner[(runFrame + 1) % spec.runner.run.frames]?.[1] ?? NaN]);
              expect(shifts.some((shift) => Math.abs((call[4] ?? 0) - ((run[4] ?? 0) + shift * (450 / spec.unit))) < 0.6)).toBe(true);
              // And the bison of the loop where the bison of the take is, within a little of its closing in.
              const gallop = numbers(drawn(before, 'bisonRun')[0] ?? '');
              const gallopFrame = Math.round(((gallop[1] ?? 0) - spec.bison.run.pad) / spec.bison.run.cellH) * spec.bison.run.columns + Math.round(((gallop[0] ?? 0) - spec.bison.run.pad) / spec.bison.run.cellW);
              const bisonShifts = take.entries.filter((entry) => entry.frame === now).flatMap((entry) => [entry.bison[gallopFrame]?.[1] ?? NaN, entry.bison[(gallopFrame + 1) % spec.bison.run.frames]?.[1] ?? NaN]);
              expect(bisonShifts.some((shift) => Math.abs((call[4] ?? 0) - ((gallop[4] ?? 0) + shift * (450 / spec.unit))) < 450 * 0.02)).toBe(true);
            }
            // The take only goes forward, on the ground line, and nothing else of the figures shows.
            if (now < frame) faults.push(`${at}: the take went back from frame ${String(frame)} to ${String(now)}`);
            frame = now;
            const ground = (call[5] ?? 0) + take.ground * k;
            // (`toBeCloseTo(…, 6)`: within 0.5e-6.)
            if (!(Math.abs(ground - 450 * 0.865) < 0.5e-6)) faults.push(`${at}: the take stands at ${String(ground)}, off the ground line`);
            const figures = log.filter((entry) => FIGURES.some((name) => entry.startsWith(`drawImage(<${name}>`)));
            if (figures.length > 0) faults.push(`${at}: a figure besides the take: ${figures.join(' ; ')}`);
          }
          // The sound of the catch waits for the frame of the blow.
          if (soundAt < 0 && caught) soundAt = stoppedForMs;
          if (caught !== frame >= take.contact) faults.push(`${at}: caught ${String(caught)} at frame ${String(frame)} (blow at ${String(take.contact)})`);
          expect(faults).toEqual([]);
          before = log;
        }
        expect(frame).toBe(take.frames - 1);
        expect(soundAt).toBeGreaterThan(0);
      }
    }
    // The ground has come to rest with them: a second later nothing has moved.
    expect(picture({ phase: 'CRASHED', elapsedMs: 18_000, tierProgress: 1, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: 6_000, quality: 'light' }).filter((entry) => entry.startsWith('drawImage(<ground'))).toEqual(
      picture({ phase: 'CRASHED', elapsedMs: 18_000, tierProgress: 1, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: 5_000, quality: 'light' }).filter((entry) => entry.startsWith('drawImage(<ground')),
    );
    // Draws about 4 800 full frames for both qualities. Its own limit keeps it from failing on
    // the load of a shared two-processor machine alone.
  }, 30_000);

  it('starts a round on film: the bison springs from its standing frame and the gallop takes over on the frame the film ends on', () => {
    const spec = ART_SPEC.full;
    const start = spec.bison.start;
    if (start?.exit === undefined) throw new Error('missing clip');
    const at = (elapsedMs: number): string[] => picture({ phase: 'RUNNING', elapsedMs, tierProgress: 0, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: null, quality: 'full' });
    const cell = (call: number[] | undefined, columns: number, cellW: number, cellH: number, pad: number): number => (call === undefined ? -1 : Math.round(((call[1] ?? 0) - pad) / cellH) * columns + Math.round(((call[0] ?? 0) - pad) / cellW));
    let before = 0;
    for (let t = 0; t < START_CLIP_MS; t += 25) {
      const log = at(t);
      expect(drawn(log, 'bisonRun')).toHaveLength(0);
      const frame = cell(drawn(log, 'bisonStart').map(numbers)[0], start.columns, start.cellW, start.cellH, start.pad);
      expect(frame).toBeGreaterThanOrEqual(before);
      before = frame;
    }
    expect(before).toBe(start.frames - 1);
    const after = at(START_CLIP_MS);
    expect(drawn(after, 'bisonStart')).toHaveLength(0);
    expect(cell(drawn(after, 'bisonRun').map(numbers)[0], spec.bison.run.columns, spec.bison.run.cellW, spec.bison.run.cellH, spec.bison.run.pad)).toBe(start.exit[0]);
  });

  it('falls back on the poses under dust while the films are not decoded: a cloud, the runner sitting, the bison standing', () => {
    const art = loaded('full', FILMS);
    for (const stoppedForMs of [0, 150, 320, 600, 1_000, 1_600, 5_000]) {
      const log = picture({ phase: 'CRASHED', elapsedMs: 18_000, tierProgress: 3, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs, quality: 'full' }, art);
      expect(log.filter((entry) => entry.includes('NaN') || entry.includes('undefined'))).toEqual([]);
    }
    const end = picture({ phase: 'CRASHED', elapsedMs: 18_000, tierProgress: 1, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: 5_000, quality: 'full' }, art);
    expect(drawn(end, 'runnerDown')).toHaveLength(1);
    expect(drawn(end, 'bisonHalt')).toHaveLength(1);
    expect(drawn(end, 'impact')).toHaveLength(0);
    // The sound of the catch when the bison reaches him.
    expect(caughtAt({ phase: 'CRASHED', elapsedMs: 18_000, tierProgress: 1, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: 100, quality: 'full' }, art)).toBe(false);
    expect(caughtAt({ phase: 'CRASHED', elapsedMs: 18_000, tierProgress: 1, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: 400, quality: 'full' }, art)).toBe(true);
    expect(drawn(end, 'runnerRun')).toHaveLength(0);
    expect(drawn(end, 'bisonRun')).toHaveLength(0);
    // Until the cloud is up, he is still on his feet.
    const before = picture({ phase: 'CRASHED', elapsedMs: 18_000, tierProgress: 1, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: 200, quality: 'full' }, art);
    expect(drawn(before, 'runnerDown')).toHaveLength(0);
    expect(drawn(before, 'runnerRun')).toHaveLength(1);
    // And before the start the bison stands on its still pose.
    const waiting = picture({ phase: 'BETTING', elapsedMs: 0, tierProgress: 0, growthRatePerMs: GROWTH, idleMs: 4_000, stoppedForMs: null, quality: 'full' }, art);
    expect(drawn(waiting, 'bisonHalt')).toHaveLength(1);
  });

  it('waits for the bets with the runner catching his breath and the bison standing far behind, on the first frame of its start', () => {
    const log = picture({ phase: 'BETTING', elapsedMs: 0, tierProgress: 0, growthRatePerMs: GROWTH, idleMs: 4_000, stoppedForMs: null, quality: 'full' });
    expect(drawn(log, 'runnerHalt')).toHaveLength(1);
    const bison = drawn(log, 'bisonStart').map(numbers);
    expect(bison).toHaveLength(1);
    expect(bison[0]?.slice(0, 2)).toEqual([2, 2]);
    expect(drawn(log, 'bisonHalt')).toHaveLength(0);
    expect(drawn(log, 'runnerRun')).toHaveLength(0);
    // Whole in the picture, even on a narrow phone, and well behind him.
    const { ctx, log: narrow } = recorder();
    drawFrame(ctx, 336, 210, { phase: 'BETTING', elapsedMs: 0, tierProgress: 0, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: null, quality: 'full' }, loaded('full'));
    const start = ART_SPEC.full.bison.start;
    const call = drawn(narrow, 'bisonStart').map(numbers)[0];
    if (start === undefined || call === undefined) throw new Error('missing clip');
    expect((call[4] ?? 0) + (start.back[0] ?? 0) * ((call[6] ?? 0) / start.w)).toBeGreaterThan(0);
  });

  it('freezes a voided round calmly: both standing, no cloud of a fall', () => {
    const input = { phase: 'VOIDED', elapsedMs: 9_000, tierProgress: 0.4, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: 3_000, quality: 'full' } as const;
    const voided = picture(input);
    expect(voided).toEqual(picture(input));
    expect(drawn(voided, 'runnerHalt')).toHaveLength(1);
    expect(drawn(voided, 'bisonHalt')).toHaveLength(1);
    expect(drawn(voided, 'runnerDown')).toHaveLength(0);
  });

  it('stays playable without any picture, and with only some of them', () => {
    for (const phase of ['BETTING', 'RUNNING', 'CRASHED', 'VOIDED'] as const) {
      const input = { phase, elapsedMs: 12_000, tierProgress: 1, growthRatePerMs: GROWTH, idleMs: 3_000, stoppedForMs: phase === 'CRASHED' || phase === 'VOIDED' ? 2_500 : null, quality: 'full' } as const;
      const bare = picture(input, emptyArt('full'));
      expect(bare.filter((entry) => entry.startsWith('drawImage('))).toEqual([]);
      // A plain dark shape stands for each figure, on the same ground.
      expect(bare.filter((entry) => entry.startsWith('ellipse(')).length).toBeGreaterThanOrEqual(2);
      expect(bare.filter((entry) => entry.includes('NaN') || entry.includes('undefined'))).toEqual([]);
    }
    // The sheets still on their way: the poses that have arrived stand in for them.
    const partial = picture({ phase: 'RUNNING', elapsedMs: 5_000, tierProgress: 0, growthRatePerMs: GROWTH, idleMs: 0, stoppedForMs: null, quality: 'full' }, loaded('full', ['runnerRun', 'bisonRun']));
    expect(drawn(partial, 'runnerHalt')).toHaveLength(1);
    expect(drawn(partial, 'bisonHalt')).toHaveLength(1);
  });
});
