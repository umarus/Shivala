import { ENGINE_EVENT_EXAMPLES } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { assertValidOutput, EngineInvariantError } from './output.js';
import { fictitiousSeed } from './testing/fixtures.js';

describe('engine outputs are validated against their contracts before they leave (D-053)', () => {
  const crashed = Object.values(ENGINE_EVENT_EXAMPLES).find((event) => event.type === 'engine.round_crashed');
  if (crashed?.type !== 'engine.round_crashed') throw new Error('missing example');

  it('accepts every example event of the protocol', () => {
    for (const event of Object.values(ENGINE_EVENT_EXAMPLES)) {
      expect(() => assertValidOutput({ kind: 'EVENT', event })).not.toThrow();
    }
  });

  it('refuses an event, a message, a snapshot or a cursor that does not match its schema', () => {
    const seed = fictitiousSeed('output');
    expect(() => assertValidOutput({ kind: 'EVENT', event: { ...crashed, seq: 0 } })).toThrow(EngineInvariantError);
    expect(() =>
      assertValidOutput({
        kind: 'BROADCAST',
        envelope: { audience: { kind: 'ALL' }, message: { type: 'round.started', roundId: 'r-1', startedAt: -1 } },
      }),
    ).toThrow(/round\.started/);
    expect(() =>
      assertValidOutput({ kind: 'CHAIN_CURSOR', cursor: { chainIndex: -1, roundId: 'r-1', updatedAtMs: 0 } }),
    ).toThrow(/chain cursor/);
    // A round.started message cannot be made to carry a seed: the strict schema refuses the field.
    const leaking = { type: 'round.started', roundId: 'r-1', startedAt: 1, seed } as never;
    expect(() => assertValidOutput({ kind: 'BROADCAST', envelope: { audience: { kind: 'ALL' }, message: leaking } })).toThrow(EngineInvariantError);
  });

  it('names the faulty fields in the error, never their values', () => {
    const secret = fictitiousSeed('never-in-an-error').toUpperCase();
    try {
      assertValidOutput({ kind: 'EVENT', event: { ...crashed, seed: secret } });
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(EngineInvariantError);
      expect(String(error)).toContain('seed');
      expect(String(error)).not.toContain(secret);
    }
  });
});
