import { describe, expect, it } from 'vitest';

import { loadFairnessApi, referenceCrashPointCents } from '@shivala/tests';

import { createTerminalSeed, ephemeralSeedChain } from './seed-chain.js';
import { distributionBounds, runSimulation, type SimulationParameters } from './simulate.js';
import { createFairnessSource, createReferenceSource, type CrashPointSource } from './sources.js';

const PARAMETERS: SimulationParameters = {
  houseEdge: '0.03',
  maxMultiplierCents: 100_000,
  targetsCents: [101, 200, 1_000, 10_000],
  tieRule: 'win',
};
const DRAW = { houseEdge: '0.03', maxMultiplierCents: 100_000, publicSalt: 'unit-test-salt' };

/** Source that replays a fixed list of crash points, one per round. */
function scriptedSource(crashPoints: readonly number[]): CrashPointSource {
  let index = 0;
  return {
    name: 'scripted',
    crashPointCents: () => {
      const value = crashPoints[index];
      index += 1;
      if (value === undefined) {
        throw new Error('script exhausted');
      }
      return value;
    },
  };
}

const seeds = (count: number): string[] => new Array<string>(count).fill('00'.repeat(32));

describe('RTP simulation (PLAN J1-S3)', () => {
  it('counts wins, RTP and the 1.00x share from an injected source', () => {
    const script = [100, 100, 101, 199, 200, 201, 1_000, 5_000, 10_000, 100_000];
    const result = runSimulation(seeds(10), scriptedSource(script), PARAMETERS);
    expect(result.rounds).toBe(10);
    expect(result.source).toBe('scripted');
    expect(result.targets.map((target) => target.wins)).toEqual([8, 6, 4, 2]);
    expect(result.targets[1]?.rtp.observed).toBeCloseTo(1.2, 12);
    expect(result.floorShare.count).toBe(2);
    expect(result.floorShare.observed).toBeCloseTo(0.2, 12);
    expect(result.distribution.minObservedCents).toBe(100);
    expect(result.distribution.maxObservedCents).toBe(100_000);
    expect(result.distribution.buckets.map((bucket) => bucket.count)).toEqual([2, 1, 0, 1, 2, 0, 0, 1, 0, 1, 1, 1]);
  });

  it('treats a crash point equal to the target as a loss under the "lose" tie rule (R-2 undecided)', () => {
    const script = [100, 100, 101, 199, 200, 201, 1_000, 5_000, 10_000, 100_000];
    const result = runSimulation(seeds(10), scriptedSource(script), { ...PARAMETERS, tieRule: 'lose' });
    expect(result.targets.map((target) => target.wins)).toEqual([7, 5, 3, 1]);
    // Expected RTP at 2.00x drops from 97 % to 2 × 0.97 / 2.01 = 96.52 %.
    expect(result.targets[1]?.rtp.expected).toBeCloseTo((2 * 0.97) / 2.01, 12);
  });

  it('has theoretical values matching SPEC §4: RTP 97 % for every target, 3.96 % of rounds at 1.00x', () => {
    const result = runSimulation(seeds(1), scriptedSource([100]), PARAMETERS);
    for (const target of result.targets) {
      expect(target.rtp.expected).toBeCloseTo(0.97, 12);
    }
    expect(result.floorShare.expected).toBeCloseTo(4 / 101, 12);
    expect(result.distribution.buckets.reduce((sum, bucket) => sum + bucket.expected, 0)).toBeCloseTo(1, 12);
  });

  it('builds contiguous distribution buckets ending with the cap', () => {
    const bounds = distributionBounds(100_000);
    expect(bounds[0]).toEqual({ fromCents: 100, toCentsExclusive: 101 });
    expect(bounds.at(-1)).toEqual({ fromCents: 100_000, toCentsExclusive: null });
    for (let index = 0; index + 1 < bounds.length; index += 1) {
      expect(bounds[index]?.toCentsExclusive).toBe(bounds[index + 1]?.fromCents);
    }
    expect(distributionBounds(150).map((bound) => bound.fromCents)).toEqual([100, 101, 120, 150]);
  });

  it('stops on a crash point outside [1.00x, cap] instead of counting it', () => {
    expect(() => runSimulation(seeds(1), scriptedSource([99]), PARAMETERS)).toThrow(/out-of-range/);
    expect(() => runSimulation(seeds(1), scriptedSource([100_001]), PARAMETERS)).toThrow(/out-of-range/);
    expect(() => runSimulation(seeds(1), scriptedSource([150.5]), PARAMETERS)).toThrow(/out-of-range/);
  });

  it('rejects invalid targets and empty runs', () => {
    expect(() => runSimulation(seeds(1), scriptedSource([100]), { ...PARAMETERS, targetsCents: [100] })).toThrow(RangeError);
    expect(() => runSimulation(seeds(1), scriptedSource([100]), { ...PARAMETERS, targetsCents: [100_001] })).toThrow(RangeError);
    expect(() => runSimulation(seeds(1), scriptedSource([100]), { ...PARAMETERS, targetsCents: [] })).toThrow(RangeError);
    expect(() => runSimulation([], scriptedSource([]), PARAMETERS)).toThrow(RangeError);
  });

  it('measures an RTP whose 99 % interval contains 97 % on 200 000 rounds of a fixed throwaway chain (SPEC §9)', () => {
    const chain = ephemeralSeedChain(200_000, createTerminalSeed('simulate-unit-test'));
    const result = runSimulation(chain, createReferenceSource(DRAW), PARAMETERS);
    expect(result.rounds).toBe(200_000);
    for (const target of result.targets) {
      expect(target.expectedInsideCi99).toBe(true);
    }
    expect(result.floorShare.expectedInsideCi99).toBe(true);
    expect(result.floorShare.formerlyAnnouncedInsideCi99).toBe(false);
    expect(result.distribution.chiSquare.reliable).toBe(true);
    expect(result.distribution.chiSquare.pValueApprox).toBeGreaterThan(0.001);
  });
});

describe('crash point sources', () => {
  it('reference source returns the oracle crash point', () => {
    const source = createReferenceSource(DRAW);
    const seed = 'ab'.repeat(32);
    expect(source.name).toBe('reference');
    expect(source.crashPointCents(seed)).toBe(referenceCrashPointCents(seed, DRAW.publicSalt, '0.03', 100_000));
  });

  it('fairness source is refused with a clear message while @shivala/fairness has no computeCrashPoint', async () => {
    const api = await loadFairnessApi();
    if (api.computeCrashPoint === undefined) {
      await expect(createFairnessSource(DRAW)).rejects.toThrow(/does not export computeCrashPoint/);
    } else {
      await expect(createFairnessSource(DRAW)).resolves.toMatchObject({ name: 'fairness' });
    }
  });
});
