import { elapsedMsToReach } from '@shivala/fairness';
import { TEST_GAME_CONFIG } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { bisonCadenceAt } from '../scene/motion.js';
import { initialState } from '../state/store.js';
import { GALLOP_REFERENCE_CADENCE } from './catalogue.js';
import { countdownSeconds, cuesBetween, loopsOf, oneShotsBetween, snapshotOf, TICK_FROM_SECONDS } from './cues.js';
import type { AudioSnapshot, SlotSnapshot } from './cues.js';

const GROWTH = TEST_GAME_CONFIG.growthRatePerMs;
const EMPTY: SlotSnapshot = { betId: null, status: null, error: null };

function snap(overrides: Partial<AudioSnapshot> = {}): AudioSnapshot {
  return {
    phase: 'BETTING',
    roundId: 'r-1',
    countdownMs: 6_000,
    multiplierCents: null,
    elapsedMs: 0,
    tierProgress: 0,
    growthRatePerMs: GROWTH,
    gallopPhase: 0,
    slots: [EMPTY, EMPTY],
    ...overrides,
  };
}

const running = (elapsedMs: number, multiplierCents: number, extra: Partial<AudioSnapshot> = {}): AudioSnapshot =>
  snap({ phase: 'RUNNING', countdownMs: 0, elapsedMs, multiplierCents, ...extra });

describe('audio cues: which game event plays which sound', () => {
  it('plays nothing on the first frame (nothing that already happened is replayed)', () => {
    expect(oneShotsBetween(null, running(5_000, 250))).toEqual([]);
    expect(oneShotsBetween(null, snap({ phase: 'CRASHED' }))).toEqual([]);
  });

  it('the start: « top » when the round of the countdown starts running', () => {
    expect(oneShotsBetween(snap({ countdownMs: 10 }), running(0, 100))).toEqual(['start']);
    // A round seen for the first time already running (reconnection): no « top ».
    expect(oneShotsBetween(snap({ roundId: 'r-0' }), running(800, 104))).toEqual([]);
  });

  it('ticks once per second over the last seconds of the betting countdown, never before', () => {
    const ticks: number[] = [];
    let before = snap({ countdownMs: 9_000 });
    for (let ms = 8_980; ms >= 0; ms -= 20) {
      const now = snap({ countdownMs: ms });
      if (oneShotsBetween(before, now).includes('tick')) ticks.push(countdownSeconds(ms));
      before = now;
    }
    expect(ticks).toEqual([5, 4, 3, 2, 1].filter((s) => s <= TICK_FROM_SECONDS));
  });

  it('the bison blows at each tier (2x, 10x, 100x) and only then', () => {
    expect(oneShotsBetween(running(1_000, 199), running(1_016, 200))).toEqual(['breath']);
    expect(oneShotsBetween(running(1_000, 999), running(1_016, 1_000))).toEqual(['breath']);
    expect(oneShotsBetween(running(1_000, 9_999), running(1_016, 10_000))).toEqual(['breath']);
    expect(oneShotsBetween(running(1_000, 150), running(1_016, 151))).toEqual([]);
    expect(oneShotsBetween(running(1_000, 1_500), running(1_016, 1_501))).toEqual([]);
  });

  it('caught on the picture of the blow, which may come a moment after the stop; once', () => {
    const waiting = snap({ phase: 'CRASHED', multiplierCents: 230, caughtShown: false });
    const blow = snap({ phase: 'CRASHED', multiplierCents: 230, caughtShown: true });
    expect(oneShotsBetween(running(4_000, 230), waiting)).toEqual([]);
    expect(oneShotsBetween(waiting, waiting)).toEqual([]);
    expect(oneShotsBetween(waiting, blow)).toEqual(['caught']);
    expect(oneShotsBetween(blow, blow)).toEqual([]);
    // Shown at once (no take): on the stop, as before.
    expect(oneShotsBetween(running(4_000, 230), blow)).toEqual(['caught']);
    // Another round's blow is not this one's.
    expect(oneShotsBetween(waiting, { ...blow, roundId: 'r-2' })).toEqual([]);
  });

  it('caught when the running round stops; neutral sound when a round is voided', () => {
    expect(oneShotsBetween(running(4_000, 230), snap({ phase: 'CRASHED', multiplierCents: 230 }))).toEqual(['caught']);
    expect(oneShotsBetween(running(4_000, 230), snap({ phase: 'VOIDED' }))).toEqual(['voided']);
    expect(oneShotsBetween(snap(), snap({ phase: 'VOIDED' }))).toEqual(['voided']);
    // A stopped round seen again (same phase) plays nothing more.
    expect(oneShotsBetween(snap({ phase: 'CRASHED' }), snap({ phase: 'CRASHED' }))).toEqual([]);
    // The next round opening is not a catch.
    expect(oneShotsBetween(snap({ phase: 'CRASHED' }), snap({ roundId: 'r-2' }))).toEqual([]);
  });

  it('bet accepted, refused and cashed, per slot, once each', () => {
    const pending: SlotSnapshot = { betId: 'b-1', status: 'PENDING', error: null };
    const active: SlotSnapshot = { betId: 'b-1', status: 'ACTIVE', error: null };
    const cashed: SlotSnapshot = { betId: 'b-1', status: 'CASHED', error: null };
    const refused: SlotSnapshot = { betId: null, status: null, error: 'INSUFFICIENT_FUNDS' };
    expect(oneShotsBetween(snap(), snap({ slots: [EMPTY, active] }))).toEqual(['betAccepted']);
    expect(oneShotsBetween(snap({ slots: [pending, EMPTY] }), snap({ slots: [active, EMPTY] }))).toEqual(['betAccepted']);
    expect(oneShotsBetween(snap({ slots: [active, EMPTY] }), snap({ slots: [active, EMPTY] }))).toEqual([]);
    expect(oneShotsBetween(snap(), snap({ slots: [refused, EMPTY] }))).toEqual(['betRefused']);
    expect(oneShotsBetween(snap({ slots: [refused, EMPTY] }), snap({ slots: [refused, EMPTY] }))).toEqual([]);
    expect(oneShotsBetween(running(2_000, 140, { slots: [active, EMPTY] }), running(2_016, 141, { slots: [cashed, EMPTY] }))).toEqual(['cashout']);
    expect(oneShotsBetween(running(2_016, 141, { slots: [cashed, EMPTY] }), running(2_032, 142, { slots: [cashed, EMPTY] }))).toEqual([]);
    // A lost bet plays nothing of its own: the catch says it.
    const lost: SlotSnapshot = { betId: 'b-1', status: 'LOST', error: null };
    expect(oneShotsBetween(running(2_000, 140, { slots: [active, EMPTY] }), snap({ phase: 'CRASHED', multiplierCents: 141, slots: [lost, EMPTY] }))).toEqual(['caught']);
  });

  it('a whole round, frame by frame, gives exactly the expected sounds in order', () => {
    const active: SlotSnapshot = { betId: 'b-9', status: 'ACTIVE', error: null };
    const cashed: SlotSnapshot = { betId: 'b-9', status: 'CASHED', error: null };
    const frames: AudioSnapshot[] = [];
    for (let ms = 7_000; ms >= 0; ms -= 16) frames.push(snap({ countdownMs: ms, slots: ms < 6_500 ? [active, EMPTY] : [EMPTY, EMPTY] }));
    const crashAt = elapsedMsToReach(1_200, GROWTH);
    const cashAt = elapsedMsToReach(300, GROWTH);
    for (let t = 0; t < crashAt; t += 16) {
      const cents = Math.floor(100 * Math.exp(GROWTH * t));
      frames.push(running(t, cents, { slots: [t >= cashAt ? cashed : active, EMPTY] }));
    }
    frames.push(snap({ phase: 'CRASHED', multiplierCents: 1_200, slots: [cashed, EMPTY] }));
    const sounds: string[] = [];
    let before: AudioSnapshot | null = null;
    for (const frame of frames) {
      sounds.push(...oneShotsBetween(before, frame));
      before = frame;
    }
    expect(sounds).toEqual(['betAccepted', 'tick', 'tick', 'tick', 'tick', 'tick', 'start', 'breath', 'cashout', 'breath', 'caught']);
  });
});

describe('audio cues: the loops', () => {
  it('the wind of the night always; the gallop only while the bison runs', () => {
    expect(loopsOf(snap()).night.gain).toBe(1);
    expect(loopsOf(snap()).gallop.gain).toBe(0);
    expect(loopsOf(snap({ phase: 'CRASHED' })).gallop.gain).toBe(0);
    expect(loopsOf(snap({ phase: 'VOIDED' })).gallop.gain).toBe(0);
    expect(loopsOf(running(3_000, 120)).gallop.gain).toBeGreaterThan(0.4);
  });

  it('rises as the bison springs, then grows louder at each tier', () => {
    expect(loopsOf(running(0, 100)).gallop.gain).toBe(0);
    const gains = [0, 1, 2, 3].map((tier) => loopsOf(running(3_000, 120, { tierProgress: tier })).gallop.gain);
    for (let i = 1; i < gains.length; i += 1) expect(gains[i] ?? 0).toBeGreaterThan(gains[i - 1] ?? 0);
    expect(gains[3]).toBeCloseTo(1, 5);
  });

  it('is paced on the stride of the bison and starts on the stride drawn', () => {
    for (const t of [1_500, 10_000, 40_000]) {
      const gallop = loopsOf(running(t, 150, { gallopPhase: 12.25 })).gallop;
      expect(gallop.rate).toBeCloseTo(bisonCadenceAt(t, GROWTH) / GALLOP_REFERENCE_CADENCE, 6);
      expect(gallop.phase).toBeCloseTo(0.25, 9);
    }
  });

  it('cuesBetween gathers both', () => {
    const cues = cuesBetween(snap({ countdownMs: 5 }), running(0, 100));
    expect(cues.oneShots).toEqual(['start']);
    expect(cues.gallop.gain).toBe(0);
  });
});

describe('audio snapshot', () => {
  it('reads the scene model and the slots (the bet shown, else the previous one)', () => {
    const state = initialState();
    const model = { phase: 'BETTING', roundId: 'r-5', elapsedMs: 0, multiplierCents: null, countdownMs: 3_000, bettingTotalMs: 6_000, growthRatePerMs: GROWTH } as const;
    const shot = snapshotOf(state, model, 3.5);
    expect(shot).toMatchObject({ phase: 'BETTING', roundId: 'r-5', countdownMs: 3_000, gallopPhase: 3.5, tierProgress: 0 });
    expect(shot.slots).toEqual([EMPTY, EMPTY]);
  });
});
