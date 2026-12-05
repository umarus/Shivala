import type { ErrorCode } from '../net/protocol.js';

import { multiplierRatio } from '../format/units.js';
import { tierOf, tierProgress } from '../scene/model.js';
import type { SceneModel, ScenePhase } from '../scene/model.js';
import { bisonCadenceAt, runnerCadenceAt } from '../scene/motion.js';
import type { GameState, SlotBetStatus } from '../state/store.js';
import { BIG_WIN, GALLOP_REFERENCE_CADENCE, MUSIC_DUCK, TENSION_FULL_CENTS } from './catalogue.js';
import type { LoopName, SoundName } from './catalogue.js';

/**
 * Which sounds a change of the game asks for: a pure function of what the screen showed a
 * moment ago and what it shows now (`AudioSnapshot`). It decides nothing about the game: the
 * snapshot is derived from the state the server announced and from the scene model.
 */

export interface SlotSnapshot {
  readonly betId: string | null;
  /** The round of the bet shown (the slot may still show the bet of the round before). */
  readonly roundId?: string | null;
  readonly status: SlotBetStatus | null;
  readonly error: ErrorCode | null;
  /** Multiplier (hundredths) and payout (F) of a cashout, as the server announced them. */
  readonly multiplier?: number | null;
  readonly payout?: number | null;
}

export interface AudioSnapshot {
  readonly phase: ScenePhase;
  readonly roundId: string | null;
  /** Milliseconds before betting closes (0 outside `BETTING`). */
  readonly countdownMs: number;
  /** Multiplier shown, in hundredths, or `null`. */
  readonly multiplierCents: number | null;
  /** Milliseconds of race shown, and the growth rate of the round: they pace the gallop. */
  readonly elapsedMs: number;
  readonly tierProgress: number;
  readonly growthRatePerMs: number;
  /** Where in its stride the gallop on screen is, 0 to 1: the hoof beats land with the hooves. */
  readonly gallopPhase: number;
  readonly slots: readonly [SlotSnapshot, SlotSnapshot];
  /**
   * The scene shows the bison reaching the runner (`false` while a stopped round still shows the
   * chase): the sound of the catch falls on that picture. Absent: at the stop.
   */
  readonly caughtShown?: boolean;
}

/** The countdown ticks on each of its last seconds, this many at most. */
export const TICK_FROM_SECONDS = 10;

export type OneShot = Exclude<SoundName, LoopName>;

export interface LoopTarget {
  /** 0 to 1; 0 stops the loop. */
  readonly gain: number;
  /** Playback rate, 1 at the recorded speed. */
  readonly rate: number;
  /** Where in the loop it should be, 0 to 1, when it (re)starts. */
  readonly phase: number;
}

export type Loops = Readonly<Record<LoopName, LoopTarget>>;

export interface Cues extends Loops {
  readonly oneShots: readonly OneShot[];
}

/** Whole seconds left, as the countdown shows them (`Départ dans 3 s` until it reads 2). */
export function countdownSeconds(countdownMs: number): number {
  return Math.ceil(Math.max(0, countdownMs) / 1_000);
}

/** The one-shots asked for by the change from `before` to `now` (none when `before` is `null`: a first frame plays nothing). */
export function oneShotsBetween(before: AudioSnapshot | null, now: AudioSnapshot): readonly OneShot[] {
  if (before === null) return [];
  const sounds: OneShot[] = [];
  const sameRound = before.roundId === now.roundId;
  // The start: the signal, and the bison springing from its standstill (quiet at first).
  if (now.phase === 'RUNNING' && before.phase === 'BETTING' && sameRound) sounds.push('start', 'bisonStart');
  // Caught: on the picture of the blow, which may come a moment after the stop; the fall of
  // the runner and, for a player whose bet was running, « lost » follow it (`after` in the table).
  const shown = now.caughtShown !== false;
  const lostNow = now.slots.some((slot) => lostIn(slot, now.roundId));
  const caught = now.phase === 'CRASHED' && sameRound && shown && (before.phase === 'RUNNING' || (before.phase === 'CRASHED' && before.caughtShown === false));
  if (caught) {
    sounds.push('caught', 'fall');
    if (lostNow) sounds.push('lost');
  } else if (now.phase === 'CRASHED' && before.phase === 'CRASHED' && sameRound && shown && before.caughtShown !== false && lostNow && !before.slots.some((slot) => lostIn(slot, now.roundId))) {
    // A loss announced after the blow was shown.
    sounds.push('lost');
  }
  if (now.phase === 'VOIDED' && (before.phase === 'RUNNING' || before.phase === 'BETTING') && sameRound) {
    sounds.push('voided');
    if (before.phase === 'RUNNING') sounds.push('bisonBrake');
  }
  if (now.phase === 'BETTING' && before.phase === 'BETTING' && sameRound) {
    const left = countdownSeconds(now.countdownMs);
    if (left < countdownSeconds(before.countdownMs) && left >= 1 && left <= TICK_FROM_SECONDS) sounds.push('tick');
  }
  if (now.phase === 'RUNNING' && before.phase === 'RUNNING' && sameRound && now.multiplierCents !== null && before.multiplierCents !== null) {
    if (tierOf(now.multiplierCents) > tierOf(before.multiplierCents)) sounds.push('tier', 'breath');
  }
  now.slots.forEach((slot, index) => {
    const earlier = before.slots[index === 0 ? 0 : 1];
    const sameBet = earlier.betId === slot.betId;
    if (slot.status === 'CASHED' && (!sameBet || earlier.status !== 'CASHED')) sounds.push(isBigWin(slot) ? 'bigCashout' : 'cashout');
    if (slot.status === 'ACTIVE' && (!sameBet || earlier.status === 'PENDING' || earlier.status === null)) sounds.push('betAccepted');
    if (slot.error !== null && slot.error !== earlier.error) sounds.push('betRefused');
  });
  return sounds;
}

/** A bet of this round lost (the slot may still show the bet of an earlier round). */
function lostIn(slot: SlotSnapshot, roundId: string | null): boolean {
  return slot.status === 'LOST' && roundId !== null && slot.roundId === roundId;
}

/** A cashout big enough for `bigCashout` (see `BIG_WIN`): the server's multiplier or payout. */
export function isBigWin(slot: SlotSnapshot): boolean {
  return (slot.multiplier ?? 0) >= BIG_WIN.multiplierCents || (slot.payout ?? 0) >= BIG_WIN.payout;
}

/** Level of the tension loop, 0 to 1: nothing at 1x, rising with the logarithm of the multiplier, full at `TENSION_FULL_CENTS`. */
export function tensionLevel(multiplierCents: number | null): number {
  if (multiplierCents === null) return 0;
  const level = Math.log(Math.max(1, multiplierRatio(multiplierCents))) / Math.log(multiplierRatio(TENSION_FULL_CENTS));
  return Math.max(0, Math.min(1, level));
}

const SILENT: LoopTarget = { gain: 0, rate: 1, phase: 0 };

/** How the loops should sound now. */
export function loopsOf(now: AudioSnapshot): Loops {
  const night = { gain: 1, rate: 1, phase: 0 };
  if (now.phase !== 'RUNNING') return { music: { gain: 1, rate: 1, phase: 0 }, night, tension: SILENT, gallop: SILENT, steps: SILENT };
  // The tension comes in with the multiplier, the music steps back as much: the mix moves, its
  // sum hardly; both follow continuous values (the backend glides to each new level).
  const tension = tensionLevel(now.multiplierCents);
  // The gallop comes in as the bison's start (`bisonStart`) runs into it, then grows louder at
  // each tier; its pace is that of the bison's legs.
  const rise = Math.max(0, Math.min(1, (now.elapsedMs - 900) / 1_100));
  const gain = rise * (0.45 + (0.55 * Math.max(0, Math.min(3, now.tierProgress))) / 3);
  const rate = bisonCadenceAt(now.elapsedMs, now.growthRatePerMs) / GALLOP_REFERENCE_CADENCE;
  const phase = now.gallopPhase - Math.floor(now.gallopPhase);
  // The runner's steps: in from his first strides, a little faster as he speeds up (the square
  // root of his cadence against the one he starts at: the recording is no single step to match).
  const steps = Math.max(0, Math.min(1, (now.elapsedMs - 150) / 600));
  const stepRate = Math.sqrt(runnerCadenceAt(now.elapsedMs) / runnerCadenceAt(0));
  return {
    music: { gain: 1 - MUSIC_DUCK * tension, rate: 1, phase: 0 },
    night,
    tension: { gain: tension, rate: 1, phase: 0 },
    gallop: { gain, rate: Math.max(0.5, Math.min(2, rate)), phase },
    steps: { gain: steps, rate: Math.max(0.8, Math.min(1.4, stepRate)), phase: 0 },
  };
}

export function cuesBetween(before: AudioSnapshot | null, now: AudioSnapshot): Cues {
  return { oneShots: oneShotsBetween(before, now), ...loopsOf(now) };
}

/** The snapshot of what the screen shows: the scene model, the slots, the stride of the gallop drawn, and whether the catch is on screen. */
export function snapshotOf(state: GameState, model: SceneModel, bisonStride: number, caughtShown = true): AudioSnapshot {
  const slot = (index: 0 | 1): SlotSnapshot => {
    const shown = state.slots[index].bet ?? state.slots[index].previous;
    return {
      betId: shown?.betId ?? null,
      roundId: shown?.roundId ?? null,
      status: shown?.status ?? null,
      error: state.slots[index].error,
      multiplier: shown?.multiplier ?? null,
      payout: shown?.payout ?? null,
    };
  };
  return {
    phase: model.phase,
    roundId: model.roundId,
    countdownMs: model.phase === 'BETTING' ? model.countdownMs : 0,
    multiplierCents: model.multiplierCents,
    elapsedMs: model.elapsedMs,
    tierProgress: model.phase === 'RUNNING' ? tierProgress(model.elapsedMs, model.growthRatePerMs) : 0,
    growthRatePerMs: model.growthRatePerMs,
    gallopPhase: bisonStride,
    slots: [slot(0), slot(1)],
    caughtShown,
  };
}
