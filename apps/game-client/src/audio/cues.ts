import type { ErrorCode } from '@shivala/protocol';

import { tierOf, tierProgress } from '../scene/model.js';
import type { SceneModel, ScenePhase } from '../scene/model.js';
import { bisonCadenceAt } from '../scene/motion.js';
import type { GameState, SlotBetStatus } from '../state/store.js';
import { GALLOP_REFERENCE_CADENCE } from './catalogue.js';
import type { SoundName } from './catalogue.js';

/**
 * Which sounds a change of the game asks for: a pure function of what the screen showed a
 * moment ago and what it shows now (`AudioSnapshot`). It decides nothing about the game: the
 * snapshot is derived from the state the server announced and from the scene model.
 */

export interface SlotSnapshot {
  readonly betId: string | null;
  readonly status: SlotBetStatus | null;
  readonly error: ErrorCode | null;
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
export const TICK_FROM_SECONDS = 5;

export type OneShot = Exclude<SoundName, 'night' | 'gallop'>;

export interface LoopTarget {
  /** 0 to 1; 0 stops the loop. */
  readonly gain: number;
  /** Playback rate, 1 at the recorded speed. */
  readonly rate: number;
  /** Where in the loop it should be, 0 to 1, when it (re)starts. */
  readonly phase: number;
}

export interface Cues {
  readonly oneShots: readonly OneShot[];
  readonly night: LoopTarget;
  readonly gallop: LoopTarget;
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
  if (now.phase === 'RUNNING' && before.phase === 'BETTING' && sameRound) sounds.push('start');
  // Caught: on the picture of the blow, which may come a moment after the stop.
  const shown = now.caughtShown !== false;
  if (now.phase === 'CRASHED' && sameRound && shown && (before.phase === 'RUNNING' || (before.phase === 'CRASHED' && before.caughtShown === false))) sounds.push('caught');
  if (now.phase === 'VOIDED' && (before.phase === 'RUNNING' || before.phase === 'BETTING') && sameRound) sounds.push('voided');
  if (now.phase === 'BETTING' && before.phase === 'BETTING' && sameRound) {
    const left = countdownSeconds(now.countdownMs);
    if (left < countdownSeconds(before.countdownMs) && left >= 1 && left <= TICK_FROM_SECONDS) sounds.push('tick');
  }
  if (now.phase === 'RUNNING' && before.phase === 'RUNNING' && sameRound && now.multiplierCents !== null && before.multiplierCents !== null) {
    if (tierOf(now.multiplierCents) > tierOf(before.multiplierCents)) sounds.push('breath');
  }
  now.slots.forEach((slot, index) => {
    const earlier = before.slots[index === 0 ? 0 : 1];
    const sameBet = earlier.betId === slot.betId;
    if (slot.status === 'CASHED' && (!sameBet || earlier.status !== 'CASHED')) sounds.push('cashout');
    if (slot.status === 'ACTIVE' && (!sameBet || earlier.status === 'PENDING' || earlier.status === null)) sounds.push('betAccepted');
    if (slot.error !== null && slot.error !== earlier.error) sounds.push('betRefused');
  });
  return sounds;
}

/** How the loops should sound now. */
export function loopsOf(now: AudioSnapshot): { night: LoopTarget; gallop: LoopTarget } {
  const night = { gain: 1, rate: 1, phase: 0 };
  if (now.phase !== 'RUNNING') return { night, gallop: { gain: 0, rate: 1, phase: 0 } };
  // The gallop rises as the bison springs from its standstill (its start is filmed over about a
  // second), then grows louder at each tier; its pace is that of the bison's legs.
  const rise = Math.max(0, Math.min(1, (now.elapsedMs - 250) / 900));
  const gain = rise * (0.45 + (0.55 * Math.max(0, Math.min(3, now.tierProgress))) / 3);
  const rate = bisonCadenceAt(now.elapsedMs, now.growthRatePerMs) / GALLOP_REFERENCE_CADENCE;
  const phase = now.gallopPhase - Math.floor(now.gallopPhase);
  return { night, gallop: { gain, rate: Math.max(0.5, Math.min(2, rate)), phase } };
}

export function cuesBetween(before: AudioSnapshot | null, now: AudioSnapshot): Cues {
  return { oneShots: oneShotsBetween(before, now), ...loopsOf(now) };
}

/** The snapshot of what the screen shows: the scene model, the slots, the stride of the gallop drawn, and whether the catch is on screen. */
export function snapshotOf(state: GameState, model: SceneModel, bisonStride: number, caughtShown = true): AudioSnapshot {
  const slot = (index: 0 | 1): SlotSnapshot => {
    const shown = state.slots[index].bet ?? state.slots[index].previous;
    return { betId: shown?.betId ?? null, status: shown?.status ?? null, error: state.slots[index].error };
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
