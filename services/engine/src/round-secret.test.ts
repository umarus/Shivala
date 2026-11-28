import { inspect } from 'node:util';

import { describe, expect, it } from 'vitest';

import { RoundSecret } from './round-secret.js';
import { fictitiousSeed } from './testing/fixtures.js';

const SEED = fictitiousSeed('round-secret');
const OUTCOME = { seed: SEED, crashPointCents: 73_519, crashElapsedMs: 110_012.625 };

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
    const text = everyRendering(new RoundSecret(OUTCOME));
    expect(text).not.toContain(SEED);
    expect(text).not.toContain('73519');
    expect(text).not.toContain('110012');
    expect(text).toContain('sealed');
  });

  it('cannot be cloned or extended into something that carries the outcome', () => {
    const secret = new RoundSecret(OUTCOME);
    expect(Object.isFrozen(secret)).toBe(true);
    expect(JSON.stringify(structuredClone(secret))).not.toContain(SEED);
    expect(Object.keys(secret)).toEqual([]);
  });

  it('answers only whether the crash instant is reached, the instant itself included (SPEC §8)', () => {
    const secret = new RoundSecret(OUTCOME);
    expect(secret.hasCrashedBy(0)).toBe(false);
    expect(secret.hasCrashedBy(110_012.624)).toBe(false);
    expect(secret.hasCrashedBy(110_012.625)).toBe(true);
    expect(secret.hasCrashedBy(200_000)).toBe(true);
    expect(secret.revealed).toBe(false);
  });

  it('a round at 1.00x has crashed at the very start of the run (R-4)', () => {
    expect(new RoundSecret({ seed: SEED, crashPointCents: 100, crashElapsedMs: 0 }).hasCrashedBy(0)).toBe(true);
  });

  it('reveals the outcome on request, and stays opaque to serialisation afterwards', () => {
    const secret = new RoundSecret(OUTCOME);
    expect(secret.reveal()).toEqual(OUTCOME);
    expect(secret.revealed).toBe(true);
    expect(everyRendering(secret)).not.toContain(SEED);
  });
});
