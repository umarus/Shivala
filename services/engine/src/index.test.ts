import { describe, expect, it } from 'vitest';

import { VERSION } from './index.js';

describe('@shivala/engine skeleton', () => {
  it('exposes the version of the milestone it was last delivered for (D-089)', () => {
    expect(VERSION).toBe('0.2.0');
  });

  it('offers its test doubles through the entry @shivala/engine/testing (D-074, D-086 point 5)', async () => {
    const testing = await import('./testing/index.js');
    expect(Object.keys(testing).sort()).toEqual(['ManualClock', 'MemoryLogger', 'MemoryOutput', 'RoomMemoryOutput', 'RoundCloser', 'driveRounds']);
    const main: Record<string, unknown> = await import('./index.js');
    // The same objects as the deprecated exports of the main entry, until the imports have moved.
    // `RoomMemoryOutput` (J6-K1) is new: in the testing entry only.
    for (const [name, value] of Object.entries(testing).filter(([name]) => name !== 'RoomMemoryOutput')) {
      expect(main[name]).toBe(value);
    }
    expect(main['RoomMemoryOutput']).toBeUndefined();
  });
});
