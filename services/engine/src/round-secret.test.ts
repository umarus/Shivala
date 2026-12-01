import { inspect } from 'node:util';

import { elapsedMsToReach, multiplierCentsAt } from '@shivala/fairness';
import { describe, expect, it } from 'vitest';

import { RoundSecret } from './round-secret.js';
import { fictitiousSeed } from './testing/fixtures.js';

const SEED = fictitiousSeed('round-secret');
const K = 0.00006;
const OUTCOME = { seed: SEED, crashPointCents: 73_519, crashElapsedMs: elapsedMsToReach(73_519, K) };

function sealed(crashPointCents: number, growthRatePerMs = K): RoundSecret {
  return new RoundSecret({ seed: SEED, crashPointCents, crashElapsedMs: elapsedMsToReach(crashPointCents, growthRatePerMs) }, growthRatePerMs);
}

/** The largest double strictly below a positive finite double. */
function nextDown(value: number): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  view.setBigUint64(0, view.getBigUint64(0) - 1n);
  return view.getFloat64(0);
}

/** Deterministic pseudo-random numbers in [0, 1): tests never use `Math.random`. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function everyRendering(value: unknown): string {
  return [
    JSON.stringify(value),
    JSON.stringify({ nested: [value] }),
    inspect(value, { depth: null, showHidden: true, getters: true }),
    inspect({ nested: value }, { depth: null, showHidden: true }),
    String(value),
    `${String(value)}`,
    JSON.stringify(Object.entries(value as object)),
    JSON.stringify(Object.getOwnPropertyNames(value)),
    JSON.stringify({ ...(value as object) }),
  ].join('\n');
}

describe('RoundSecret (SPEC §3, CONVENTIONS §6)', () => {
  it('shows neither the seed, nor the crash point, nor the crash instant, however it is rendered', () => {
    const text = everyRendering(new RoundSecret(OUTCOME, K));
    expect(text).not.toContain(SEED);
    expect(text).not.toContain('73519');
    expect(text).not.toContain(String(Math.floor(OUTCOME.crashElapsedMs)));
    expect(text).not.toContain(String(K));
    expect(text).toContain('sealed');
  });

  it('cannot be cloned or extended into something that carries the outcome', () => {
    const secret = new RoundSecret(OUTCOME, K);
    expect(Object.isFrozen(secret)).toBe(true);
    expect(JSON.stringify(structuredClone(secret))).not.toContain(SEED);
    expect(Object.keys(secret)).toEqual([]);
  });

  it('answers only whether the crash instant is reached, the instant itself included (SPEC §8)', () => {
    const secret = new RoundSecret(OUTCOME, K);
    expect(secret.hasCrashedBy(0)).toBe(false);
    expect(secret.hasCrashedBy(nextDown(OUTCOME.crashElapsedMs))).toBe(false);
    expect(secret.hasCrashedBy(OUTCOME.crashElapsedMs)).toBe(true);
    expect(secret.hasCrashedBy(200_000)).toBe(true);
    expect(secret.revealed).toBe(false);
  });

  it('a round at 1.00x has crashed at the very start of the run (R-4)', () => {
    expect(new RoundSecret({ seed: SEED, crashPointCents: 100, crashElapsedMs: 0 }, K).hasCrashedBy(0)).toBe(true);
  });

  it('reveals the outcome on request, and stays opaque to serialisation afterwards', () => {
    const secret = new RoundSecret(OUTCOME, K);
    expect(secret.reveal()).toEqual(OUTCOME);
    expect(secret.revealed).toBe(true);
    expect(everyRendering(secret)).not.toContain(SEED);
  });
});

describe('RoundSecret — the two questions of the cashout arbitration (J2-K2)', () => {
  it('cashoutCentsAt: the curve at the reception time, rounded down (D-021); null from the crash instant on (SPEC §8)', () => {
    const secret = sealed(250);
    const crashElapsedMs = elapsedMsToReach(250, K);
    expect(secret.cashoutCentsAt(0)).toBe(100);
    expect(secret.cashoutCentsAt(5_000)).toBe(multiplierCentsAt(5_000, K));
    expect(secret.cashoutCentsAt(5_000)).toBe(134); // exp(0.3) = 1.3498...: 1.34x, not 1.35x
    expect(secret.cashoutCentsAt(crashElapsedMs - 1)).toBe(249);
    expect(secret.cashoutCentsAt(crashElapsedMs)).toBeNull();
    expect(secret.cashoutCentsAt(crashElapsedMs + 1)).toBeNull();
    expect(secret.cashoutCentsAt(1e12)).toBeNull();
    expect(secret.revealed).toBe(false);
  });

  it('reachesThreshold: won when the crash point is at least the threshold, equality included (D-020)', () => {
    const secret = sealed(250);
    const late = 1e9;
    expect(secret.reachesThreshold(249, late)).toBe(true);
    expect(secret.reachesThreshold(250, late)).toBe(true);
    expect(secret.reachesThreshold(251, late)).toBe(false);
    expect(secret.reachesThreshold(250, elapsedMsToReach(250, K))).toBe(true);
  });

  it('reachesThreshold cannot look ahead: before the curve reaches the threshold the answer is false, whatever the crash point', () => {
    for (const crashPointCents of [101, 150, 200, 201, 5_000, 100_000]) {
      const secret = sealed(crashPointCents);
      for (const thresholdCents of [101, 150, 200, 201, 5_000, 100_000]) {
        const reachMs = elapsedMsToReach(thresholdCents, K);
        expect(secret.reachesThreshold(thresholdCents, 0)).toBe(false);
        expect(secret.reachesThreshold(thresholdCents, nextDown(reachMs))).toBe(false);
        expect(secret.reachesThreshold(thresholdCents, reachMs)).toBe(thresholdCents <= crashPointCents);
      }
    }
  });

  it('in a round at 1.00x nothing is won, not even a threshold of 1.00x (R-4, D-022)', () => {
    const secret = sealed(100);
    expect(secret.cashoutCentsAt(0)).toBeNull();
    expect(secret.reachesThreshold(100, 0)).toBe(false);
    expect(secret.reachesThreshold(101, 1e9)).toBe(false);
  });

  it('never answers above the crash point, and the bound on a manual cashout never binds: 200 000 draws, down to the last double before the crash instant', () => {
    const random = mulberry32(20261128);
    let checked = 0;
    for (let i = 0; i < 50_000; i += 1) {
      const growthRatePerMs = [0.00006, 0.00008, 0.0001234, 0.001][i % 4] ?? K;
      // Crash points spread over the hundredths, with many small ones, as the draw gives them.
      const crashPointCents = 101 + Math.floor(Math.pow(random(), 4) * 200_000);
      const crashElapsedMs = elapsedMsToReach(crashPointCents, growthRatePerMs);
      const secret = sealed(crashPointCents, growthRatePerMs);
      const instants = [nextDown(crashElapsedMs), nextDown(nextDown(crashElapsedMs)), crashElapsedMs - random() * 0.001, crashElapsedMs * random()];
      for (const elapsedMs of instants) {
        if (elapsedMs < 0) continue;
        const cents = secret.cashoutCentsAt(elapsedMs);
        expect(cents).not.toBeNull();
        // The curve itself, without the bound, is already at or below the crash point.
        const curve = multiplierCentsAt(elapsedMs, growthRatePerMs);
        if (curve > crashPointCents || cents !== curve) {
          expect({ curve, cents, crashPointCents, elapsedMs }).toBe('at or below the crash point');
        }
        checked += 1;
      }
      expect(secret.cashoutCentsAt(crashElapsedMs)).toBeNull();
      expect(secret.reachesThreshold(crashPointCents + 1, Number.MAX_VALUE)).toBe(false);
    }
    expect(checked).toBeGreaterThan(199_000);
  });
});
