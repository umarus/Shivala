import { describe, expect, it } from 'vitest';

import { ServerClock } from './clock.js';

describe('ServerClock (J4-I2: clock offset from the heartbeat)', () => {
  it('is the local clock until a server time is seen', () => {
    const clock = new ServerClock(() => 1_000);
    expect(clock.synced).toBe(false);
    expect(clock.now()).toBe(1_000);
  });

  it('keeps the sample with the smallest network delay', () => {
    let local = 10_000;
    const clock = new ServerClock(() => local);
    // True offset: +5 000 ms. Delays: 120 ms, 20 ms, 300 ms.
    clock.observe(local + 5_000 - 120);
    local += 1_000;
    clock.observe(local + 5_000 - 20);
    local += 1_000;
    clock.observe(local + 5_000 - 300);
    expect(clock.offsetMs).toBe(4_980);
    expect(clock.now()).toBe(local + 4_980);
  });

  it('follows a server behind the local clock', () => {
    const clock = new ServerClock(() => 50_000);
    clock.observe(20_000);
    expect(clock.now()).toBe(20_000);
  });

  it('forgets old samples after the window', () => {
    let local = 0;
    const clock = new ServerClock(() => local, 2);
    clock.observe(1_000); // offset 1 000
    local = 10;
    clock.observe(510); // offset 500
    local = 20;
    clock.observe(520); // offset 500: the first sample left the window
    expect(clock.offsetMs).toBe(500);
  });
});
