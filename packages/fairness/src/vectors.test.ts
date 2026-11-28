import { describe, expect, it } from 'vitest';

import { FairnessInputError } from './errors.js';
import { loadVectorJson } from './test-support/load-vectors.js';
import { parseChainVector, parseCrashPointVectors, parseDrawVectors } from './vectors.js';

describe('frozen vector files', () => {
  it('are well formed and not empty', () => {
    expect(parseDrawVectors(loadVectorJson('crash-point-from-draw.json')).length).toBeGreaterThanOrEqual(30);
    expect(parseCrashPointVectors(loadVectorJson('crash-point.json')).length).toBeGreaterThanOrEqual(40);
    const chain = parseChainVector(loadVectorJson('chain.json'));
    expect(chain.rounds).toHaveLength(chain.length);
    expect(chain.rounds.map((round) => round.index)).toEqual(chain.rounds.map((_, i) => i));
  });

  it('are rejected when malformed', () => {
    expect(() => parseDrawVectors(null)).toThrow(FairnessInputError);
    expect(() => parseDrawVectors({ cases: 'x' })).toThrow(FairnessInputError);
    expect(() => parseDrawVectors({ cases: [{ name: 'x' }] })).toThrow(FairnessInputError);
    expect(() => parseCrashPointVectors({ cases: [[]] })).toThrow(FairnessInputError);
    expect(() => parseCrashPointVectors({ cases: [{ name: 1 }] })).toThrow(FairnessInputError);
    expect(() => parseChainVector({ rounds: [] })).toThrow(FairnessInputError);
    expect(() => parseChainVector({ rounds: [{ index: 0.5 }] })).toThrow(FairnessInputError);
  });
});
