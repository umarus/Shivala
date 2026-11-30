import { describe, expect, it } from 'vitest';

import { createSystemScheduler } from './scheduler.js';

describe('engine scheduler (CONVENTIONS §5)', () => {
  it('calls the task periodically until it is stopped, and never again afterwards', async () => {
    const scheduler = createSystemScheduler();
    let calls = 0;
    const stop = scheduler.every(2, () => {
      calls += 1;
    });
    await scheduler.sleep(40);
    stop();
    const atStop = calls;
    expect(atStop).toBeGreaterThanOrEqual(3);
    await scheduler.sleep(20);
    expect(calls).toBe(atStop);
  });

  it('sleeps at least the duration asked', async () => {
    const before = performance.now();
    await createSystemScheduler().sleep(15);
    expect(performance.now() - before).toBeGreaterThanOrEqual(14);
  });
});
