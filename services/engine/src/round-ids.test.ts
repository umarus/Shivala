import { roundIdSchema, validate } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { createRandomRoundIdSource, createSequentialRoundIdSource } from './round-ids.js';

describe('round identifiers (D-062, EC-26)', () => {
  it('sequential source: a plain counter, valid round identifiers', () => {
    const ids = createSequentialRoundIdSource();
    expect([ids.next(), ids.next(), ids.next()]).toEqual(['r-000001', 'r-000002', 'r-000003']);
    expect(validate(roundIdSchema, createSequentialRoundIdSource('sim', 42).next())).toEqual({ ok: true, value: 'sim-000042' });
  });

  it('random source: distinct valid identifiers, drawn without any knowledge of the round', () => {
    const ids = createRandomRoundIdSource();
    const drawn = new Set(Array.from({ length: 1_000 }, () => ids.next()));
    expect(drawn.size).toBe(1_000);
    for (const id of drawn) {
      expect(validate(roundIdSchema, id).ok).toBe(true);
    }
    // The source takes no argument: it cannot derive anything from a seed or a crash point.
    expect(ids.next.length).toBe(0);
  });
});
