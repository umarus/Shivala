import { describe, expect, it } from 'vitest';

import { REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS } from './channels.js';

// Opening of milestone 3 (J3-A0): D-091, the lock of the active engine enters the contract.

describe('D-091 — the lock of the active engine is a key of the contract', () => {
  it('carries the name the engine already uses (J3-K1)', () => {
    expect(REDIS_KEYS.engineActiveLock).toBe('shivala:engine:active-lock');
  });

  it('sits with the other keys only the engine writes, under the same prefix', () => {
    for (const key of [REDIS_KEYS.engineActiveLock, REDIS_KEYS.engineEpoch, REDIS_KEYS.engineEventCursor, REDIS_KEYS.chainCursor]) {
      expect(key.startsWith('shivala:engine:')).toBe(true);
    }
  });

  it('adds one key and renames none', () => {
    expect(REDIS_KEYS).toMatchObject({
      roundSnapshot: 'shivala:round:current',
      gameConfig: 'shivala:config:current',
      chainCursor: 'shivala:engine:chain-cursor',
      engineEpoch: 'shivala:engine:epoch',
      engineEventCursor: 'shivala:engine:event-cursor',
    });
  });

  it('no name of a key, a stream or a channel collides with another or suggests a stored secret', () => {
    const names: readonly string[] = [...Object.values(REDIS_KEYS), ...Object.values(REDIS_STREAMS), ...Object.values(REDIS_PUBSUB_CHANNELS)];
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((name) => /seed|secret|crash|hmac|salt|token/i.test(name))).toEqual([]);
    expect(names.every((name) => name.startsWith('shivala:'))).toBe(true);
  });
});
