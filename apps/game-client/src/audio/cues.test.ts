import { elapsedMsToReach } from '@shivala/fairness';
import { TEST_GAME_CONFIG } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { bisonCadenceAt } from '../scene/motion.js';
import { initialState } from '../state/store.js';
import { BIG_WIN, GALLOP_REFERENCE_CADENCE, MUSIC_DUCK, TENSION_FULL_CENTS } from './catalogue.js';
import { countdownSeconds, cuesBetween, isBigWin, loopsOf, oneShotsBetween, snapshotOf, tensionLevel, TICK_FROM_SECONDS } from './cues.js';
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
    expect(oneShotsBetween(snap({ countdownMs: 10 }), running(0, 100))).toEqual(['start', 'bisonStart']);
    // A round seen for the first time already running (reconnection): no « top ».
    expect(oneShotsBetween(snap({ roundId: 'r-0' }), running(800, 104))).toEqual([]);
  });

  it('ticks once per second over the whole betting countdown (owner, 2026-12-04)', () => {
    const ticks: number[] = [];
    let before = snap({ countdownMs: 9_000 });
    for (let ms = 8_980; ms >= 0; ms -= 20) {
      const now = snap({ countdownMs: ms });
      if (oneShotsBetween(before, now).includes('tick')) ticks.push(countdownSeconds(ms));
      before = now;
    }
    expect(ticks).toEqual([8, 7, 6, 5, 4, 3, 2, 1].filter((s) => s <= TICK_FROM_SECONDS));
  });

  it('each tier (2x, 10x, 100x) sounds, then the bison blows; only then', () => {
    expect(oneShotsBetween(running(1_000, 199), running(1_016, 200))).toEqual(['tier', 'breath']);
    expect(oneShotsBetween(running(1_000, 999), running(1_016, 1_000))).toEqual(['tier', 'breath']);
    expect(oneShotsBetween(running(1_000, 9_999), running(1_016, 10_000))).toEqual(['tier', 'breath']);
    expect(oneShotsBetween(running(1_000, 150), running(1_016, 151))).toEqual([]);
    expect(oneShotsBetween(running(1_000, 1_500), running(1_016, 1_501))).toEqual([]);
  });

  it('caught on the picture of the blow, which may come a moment after the stop; once', () => {
    const waiting = snap({ phase: 'CRASHED', multiplierCents: 230, caughtShown: false });
    const blow = snap({ phase: 'CRASHED', multiplierCents: 230, caughtShown: true });
    expect(oneShotsBetween(running(4_000, 230), waiting)).toEqual([]);
    expect(oneShotsBetween(waiting, waiting)).toEqual([]);
    expect(oneShotsBetween(waiting, blow)).toEqual(['caught', 'fall']);
    expect(oneShotsBetween(blow, blow)).toEqual([]);
    // Shown at once (no take): on the stop, as before.
    expect(oneShotsBetween(running(4_000, 230), blow)).toEqual(['caught', 'fall']);
    // Another round's blow is not this one's.
    expect(oneShotsBetween(waiting, { ...blow, roundId: 'r-2' })).toEqual([]);
  });

  it('caught when the running round stops; neutral sound when a round is voided', () => {
    expect(oneShotsBetween(running(4_000, 230), snap({ phase: 'CRASHED', multiplierCents: 230 }))).toEqual(['caught', 'fall']);
    // Voided while the bison runs: it pulls up; voided before the start: the neutral sound alone.
    expect(oneShotsBetween(running(4_000, 230), snap({ phase: 'VOIDED' }))).toEqual(['voided', 'bisonBrake']);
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
    // A bet of this round lost: « lost » after the blow (its `after`); one of an earlier round shown in the slot: nothing.
    const lost: SlotSnapshot = { betId: 'b-1', roundId: 'r-1', status: 'LOST', error: null };
    expect(oneShotsBetween(running(2_000, 140, { slots: [active, EMPTY] }), snap({ phase: 'CRASHED', multiplierCents: 141, slots: [lost, EMPTY] }))).toEqual(['caught', 'fall', 'lost']);
    const older: SlotSnapshot = { ...lost, roundId: 'r-0' };
    expect(oneShotsBetween(running(2_000, 140), snap({ phase: 'CRASHED', multiplierCents: 141, slots: [older, EMPTY] }))).toEqual(['caught', 'fall']);
  });

  it('« lost » follows the blow even when the loss is announced after it, once', () => {
    const active: SlotSnapshot = { betId: 'b-1', roundId: 'r-1', status: 'ACTIVE', error: null };
    const lost: SlotSnapshot = { ...active, status: 'LOST' };
    const waiting = snap({ phase: 'CRASHED', multiplierCents: 230, caughtShown: false, slots: [EMPTY, lost] });
    expect(oneShotsBetween(running(4_000, 230, { slots: [EMPTY, active] }), waiting)).toEqual([]);
    expect(oneShotsBetween(waiting, { ...waiting, caughtShown: true })).toEqual(['caught', 'fall', 'lost']);
    const shown = snap({ phase: 'CRASHED', multiplierCents: 230, caughtShown: true, slots: [EMPTY, active] });
    expect(oneShotsBetween(shown, { ...shown, slots: [EMPTY, lost] })).toEqual(['lost']);
    expect(oneShotsBetween({ ...shown, slots: [EMPTY, lost] }, { ...shown, slots: [EMPTY, lost] })).toEqual([]);
  });

  it('a big cashout (10x or more, or 50 000 F or more) plays its own sound instead of the usual one', () => {
    const active: SlotSnapshot = { betId: 'b-1', roundId: 'r-1', status: 'ACTIVE', error: null };
    const cashed = (multiplier: number, payout: number): SlotSnapshot => ({ ...active, status: 'CASHED', multiplier, payout });
    const at = (slot: SlotSnapshot): readonly string[] => oneShotsBetween(running(2_000, 1_500, { slots: [active, EMPTY] }), running(2_016, 1_501, { slots: [slot, EMPTY] }));
    expect(at(cashed(999, 9_990))).toEqual(['cashout']);
    expect(at(cashed(1_000, 10_000))).toContain('bigCashout');
    expect(at(cashed(1_000, 10_000))).not.toContain('cashout');
    expect(at(cashed(250, 49_999))).toEqual(['cashout']);
    expect(at(cashed(250, 50_000))).toEqual(['bigCashout']);
    expect(isBigWin({ ...EMPTY, multiplier: BIG_WIN.multiplierCents })).toBe(true);
    expect(isBigWin({ ...EMPTY, payout: BIG_WIN.payout - 1, multiplier: BIG_WIN.multiplierCents - 1 })).toBe(false);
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
    expect(sounds).toEqual(['betAccepted', 'tick', 'tick', 'tick', 'tick', 'tick', 'tick', 'start', 'bisonStart', 'tier', 'breath', 'cashout', 'tier', 'breath', 'caught', 'fall']);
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

  it('rises as the bison springs (taking over from its start), then grows louder at each tier', () => {
    expect(loopsOf(running(0, 100)).gallop.gain).toBe(0);
    expect(loopsOf(running(900, 105)).gallop.gain).toBe(0);
    expect(loopsOf(running(1_500, 109)).gallop.gain).toBeGreaterThan(0);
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
    expect(cues.oneShots).toEqual(['start', 'bisonStart']);
    expect(cues.gallop.gain).toBe(0);
    expect(cues.music.gain).toBe(1);
  });

  it('the music always; the tension rises with the multiplier, without a step, and the music steps back as much', () => {
    for (const phase of ['BETTING', 'CRASHED', 'VOIDED'] as const) {
      expect(loopsOf(snap({ phase })).music.gain).toBe(1);
      expect(loopsOf(snap({ phase })).tension.gain).toBe(0);
    }
    expect(tensionLevel(100)).toBe(0);
    expect(tensionLevel(TENSION_FULL_CENTS)).toBeCloseTo(1, 9);
    expect(tensionLevel(100_000)).toBe(1);
    let previous = -1;
    for (let cents = 100; cents <= 2_000; cents += 1) {
      const loops = loopsOf(running(1_000, cents));
      expect(loops.tension.gain).toBeGreaterThanOrEqual(previous);
      // No step between two hundredths.
      if (previous >= 0) expect(loops.tension.gain - previous).toBeLessThan(0.01);
      expect(loops.music.gain).toBeCloseTo(1 - MUSIC_DUCK * loops.tension.gain, 9);
      previous = loops.tension.gain;
    }
    expect(loopsOf(running(1_000, 200)).tension.gain).toBeGreaterThan(0.25);
  });

  it('the runner\'s steps during the race only, a little faster as he speeds up', () => {
    expect(loopsOf(snap()).steps.gain).toBe(0);
    expect(loopsOf(running(0, 100)).steps.gain).toBe(0);
    expect(loopsOf(running(2_000, 112)).steps.gain).toBe(1);
    expect(loopsOf(running(2_000, 112)).steps.rate).toBeLessThan(loopsOf(running(40_000, 1_100)).steps.rate);
    expect(loopsOf(running(90_000, 22_000)).steps.rate).toBeLessThanOrEqual(1.4);
  });
});

describe('audio snapshot', () => {
  it('reads the scene model and the slots (the bet shown, else the previous one)', () => {
    const state = initialState();
    const model = { phase: 'BETTING', roundId: 'r-5', elapsedMs: 0, multiplierCents: null, countdownMs: 3_000, bettingTotalMs: 6_000, growthRatePerMs: GROWTH } as const;
    const shot = snapshotOf(state, model, 3.5);
    expect(shot).toMatchObject({ phase: 'BETTING', roundId: 'r-5', countdownMs: 3_000, gallopPhase: 3.5, tierProgress: 0 });
    expect(shot.slots).toEqual([
      { ...EMPTY, roundId: null, multiplier: null, payout: null },
      { ...EMPTY, roundId: null, multiplier: null, payout: null },
    ]);
  });
});
