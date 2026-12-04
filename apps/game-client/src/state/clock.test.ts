import { describe, expect, it } from 'vitest';

import { FRESH_MS, HIDDEN_SILENCE_MS, ServerClock, STALE_MS, VISIBLE_SILENCE_MS } from './clock.js';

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

describe('ServerClock.displayNow (EC-65: no curve beyond what the server can have reached after a wake)', () => {
  /** A page drawing 60 frames a second, receiving a heartbeat every `beat` ms, offset +5 000 ms, delay 20 ms. */
  function page(beat = 1_000) {
    let local = 100_000;
    let hidden = false;
    const clock = new ServerClock(() => local, 8, () => hidden);
    const server = (): number => local + 5_000;
    let nextBeat = local;
    const run = (ms: number): void => {
      const end = local + ms;
      while (local < end) {
        local = Math.min(end, local + 16);
        if (local >= nextBeat) {
          clock.observe(server() - 20);
          nextBeat += beat;
        }
        if (!hidden) clock.displayNow(true);
      }
    };
    return {
      clock,
      run,
      server,
      setHidden: (value: boolean) => {
        hidden = value;
      },
      /** The JavaScript stops: time passes, nothing runs. Returns the server times sent meanwhile. */
      freeze: (ms: number): number[] => {
        const sent: number[] = [];
        const end = local + ms;
        while (nextBeat <= end) {
          sent.push(nextBeat + 5_000 - 20);
          nextBeat += beat;
        }
        local = end;
        return sent;
      },
      advance: (ms: number) => {
        local += ms;
      },
    };
  }

  it('follows now() while the page lives', () => {
    const p = page();
    p.run(5_000);
    expect(p.clock.holding).toBe(false);
    expect(p.clock.displayNow()).toBe(p.clock.now());
  });

  it('frozen 8 s: woken, the display stays where it was, the waiting messages do not move it, a fresh one does', () => {
    const p = page(500);
    p.run(3_000);
    const before = p.clock.displayNow();
    const waiting = p.freeze(8_000);
    // The first frame after the wake: nothing beyond what was shown.
    expect(p.clock.displayNow()).toBe(before);
    expect(p.clock.holding).toBe(true);
    // The messages that waited are read: still held, and the clock is not pulled back by them.
    const offset = p.clock.offsetMs;
    for (const serverTime of waiting.slice(0, -1)) {
      p.clock.observe(serverTime);
      expect(p.clock.displayNow()).toBe(before);
    }
    expect(p.clock.offsetMs).toBe(offset);
    // A message sent after the wake: the display is the server's time again.
    p.advance(30);
    p.clock.observe(p.server() - 20);
    expect(p.clock.holding).toBe(false);
    expect(p.clock.displayNow()).toBe(p.clock.now());
  });

  it('holds what the drawing reader last drew, not what another reader read a frame later', () => {
    const p = page(500);
    p.run(1_000);
    const drawn = p.clock.displayNow(true);
    p.advance(16);
    p.clock.displayNow(); // the panels, one frame later; the scene skipped this frame (light mode)
    p.freeze(8_000);
    expect(p.clock.displayNow(true)).toBe(drawn);
    expect(p.clock.displayNow()).toBe(drawn);
  });

  it('a waiting message sent just before the wake releases it (everything before it has been read)', () => {
    const p = page(500);
    p.run(2_000);
    p.freeze(2_000);
    p.clock.displayNow();
    expect(p.clock.holding).toBe(true);
    p.clock.observe(p.server() - FRESH_MS + 10);
    expect(p.clock.holding).toBe(false);
  });

  it('a new connection (first state.sync after reset) releases it', () => {
    const p = page();
    p.run(2_000);
    p.freeze(10_000);
    p.clock.displayNow();
    p.clock.reset();
    p.clock.observe(p.server() - 2_000);
    expect(p.clock.holding).toBe(false);
  });

  it('hidden (no frame, messages still read): no hold when shown again', () => {
    const p = page(1_000);
    p.run(2_000);
    p.setHidden(true);
    p.run(8_000);
    p.setHidden(false);
    p.clock.displayNow();
    expect(p.clock.holding).toBe(false);
  });

  it('visible with a silence just under the limit: no hold; just over: hold', () => {
    const p = page();
    p.run(1_000);
    p.advance(VISIBLE_SILENCE_MS - 1);
    p.clock.displayNow();
    expect(p.clock.holding).toBe(false);
    p.advance(VISIBLE_SILENCE_MS + 1);
    p.clock.displayNow();
    expect(p.clock.holding).toBe(true);
  });

  it('hidden longer than a heartbeat allows (the page was suspended): hold', () => {
    const p = page();
    p.run(1_000);
    p.setHidden(true);
    p.clock.displayNow();
    p.freeze(HIDDEN_SILENCE_MS + 500);
    p.setHidden(false);
    p.clock.displayNow();
    expect(p.clock.holding).toBe(true);
  });

  it('no message at all (evicted page, dead link): the display stops STALE_MS after the last server time', () => {
    const p = page(1_000);
    p.run(2_000);
    const lastSeen = p.clock.now();
    // Frames go on, messages stop.
    let shown = 0;
    for (let index = 0; index < 600; index += 1) {
      p.advance(16);
      shown = p.clock.displayNow();
    }
    expect(p.clock.holding).toBe(false);
    expect(shown).toBeLessThanOrEqual(lastSeen + STALE_MS);
    expect(p.clock.now() - shown).toBeGreaterThan(5_000);
  });

  it('never holds before the first server time', () => {
    let local = 0;
    const clock = new ServerClock(() => local);
    clock.displayNow();
    local = 10_000;
    expect(clock.displayNow()).toBe(10_000);
    expect(clock.holding).toBe(false);
  });
});
