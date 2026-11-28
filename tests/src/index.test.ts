import { describe, expect, it } from 'vitest';

import { VERSION, loadFairnessApi, readFairnessApi, referenceCrashPointCents } from './index.js';

describe('@shivala/tests public API', () => {
  it('exposes a version string and the reference oracle', () => {
    expect(VERSION).toBe('0.0.0');
    expect(referenceCrashPointCents('0'.repeat(64), 'shivala-test-salt-not-a-real-block-hash', '0.03', 100_000)).toBe(101);
  });

  it('detects the expected functions of @shivala/fairness by name, and only functions', async () => {
    const present = readFairnessApi({ computeCrashPoint: () => 100, hashSeed: 'not a function' });
    expect(present.computeCrashPoint).toBeTypeOf('function');
    expect(present.hashSeed).toBeUndefined();
    expect(present.computeCrashPointFromHash).toBeUndefined();
    await expect(loadFairnessApi()).resolves.toHaveProperty('computeCrashPoint');
  });
});
