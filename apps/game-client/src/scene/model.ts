import { elapsedMsToReach, multiplierCentsAt } from '@shivala/fairness';

import type { RoundView } from '../state/store.js';

/**
 * What the scene shows, derived from the round the server announced and from the estimated
 * server time (J4-I3). Pure. During the race everything depends on the elapsed time alone:
 * NOTHING here reads the crash point before the server has revealed it, so no frame can
 * betray it (SPEC §10).
 */

export type ScenePhase = 'IDLE' | 'BETTING' | 'RUNNING' | 'CRASHED' | 'VOIDED';
export type Tier = 0 | 1 | 2 | 3;

/** Thresholds of SPEC §10, in hundredths: 2x, 10x, 100x. */
export const TIER_THRESHOLDS_CENTS = [200, 1_000, 10_000] as const;
/** Time the bison takes to become more menacing once a threshold is passed. */
export const TIER_FADE_MS = 1_600;

export interface SceneModel {
  readonly phase: ScenePhase;
  readonly roundId: string | null;
  /** Milliseconds of race shown: live while `RUNNING`, frozen at the crash instant afterwards. */
  readonly elapsedMs: number;
  /** Multiplier on screen, in hundredths; `null` when none is shown. */
  readonly multiplierCents: number | null;
  /** Time left before betting closes (indicative), and length of the betting window. */
  readonly countdownMs: number;
  readonly bettingTotalMs: number;
  readonly growthRatePerMs: number;
}

const IDLE: SceneModel = {
  phase: 'IDLE',
  roundId: null,
  elapsedMs: 0,
  multiplierCents: null,
  countdownMs: 0,
  bettingTotalMs: 0,
  growthRatePerMs: 0.00006,
};

export function tierOf(multiplierCents: number): Tier {
  let tier: Tier = 0;
  if (multiplierCents >= TIER_THRESHOLDS_CENTS[0]) tier = 1;
  if (multiplierCents >= TIER_THRESHOLDS_CENTS[1]) tier = 2;
  if (multiplierCents >= TIER_THRESHOLDS_CENTS[2]) tier = 3;
  return tier;
}

/**
 * Position in the tiers of menace as a real number: 0 at the start, 1 once the 2x tier is
 * fully in, etc. (see `menaceAt`). A function of the elapsed time only.
 */
export function tierProgress(elapsedMs: number, growthRatePerMs: number): number {
  let progress = 0;
  for (const threshold of TIER_THRESHOLDS_CENTS) {
    const reachedAt = elapsedMsToReach(threshold, growthRatePerMs);
    progress += Math.max(0, Math.min(1, (elapsedMs - reachedAt) / TIER_FADE_MS));
  }
  return progress;
}

export function sceneModel(round: RoundView | null, serverNow: number): SceneModel {
  if (round === null) return IDLE;
  const growthRatePerMs = round.publicConfig.growthRatePerMs;
  const base = { roundId: round.roundId, growthRatePerMs };
  switch (round.phase) {
    case 'BETTING': {
      const closesAt = round.closesAt ?? serverNow;
      return {
        ...base,
        phase: 'BETTING',
        elapsedMs: 0,
        multiplierCents: null,
        countdownMs: Math.max(0, closesAt - serverNow),
        bettingTotalMs: Math.max(1, closesAt - round.openedAtMs),
      };
    }
    case 'RUNNING': {
      // The curve of the protocol, from the server's start time and THIS round's growth rate.
      // The display never passes the published maximum of the round: neither does the time of
      // the race (a page left without news must not push the curve beyond what it can count).
      const elapsedMs = Math.min(Math.max(0, serverNow - (round.startedAt ?? serverNow)), elapsedMsToReach(round.maxMultiplierCents, growthRatePerMs));
      const cents = Math.min(multiplierCentsAt(elapsedMs, growthRatePerMs), round.maxMultiplierCents);
      return { ...base, phase: 'RUNNING', elapsedMs, multiplierCents: cents, countdownMs: 0, bettingTotalMs: 0 };
    }
    case 'CRASHED': {
      const crashPoint = round.crashPoint ?? 100;
      return {
        ...base,
        phase: 'CRASHED',
        elapsedMs: elapsedMsToReach(crashPoint, growthRatePerMs),
        multiplierCents: crashPoint,
        countdownMs: 0,
        bettingTotalMs: 0,
      };
    }
    case 'VOIDED':
      // A voided round has no result: its "would-have-been" crash point is never shown as one.
      return { ...base, phase: 'VOIDED', elapsedMs: 0, multiplierCents: null, countdownMs: 0, bettingTotalMs: 0 };
  }
}

/**
 * Seconds of race weighted by the tiers passed: the integral of `tierProgress` over the race.
 * What speeds up with the tiers (the drift of the clouds) follows it, so it never jumps.
 */
export function tierSeconds(elapsedMs: number, growthRatePerMs: number): number {
  let total = 0;
  for (const threshold of TIER_THRESHOLDS_CENTS) {
    const since = elapsedMs - elapsedMsToReach(threshold, growthRatePerMs);
    if (since <= 0) continue;
    total += since < TIER_FADE_MS ? (since * since) / (2 * TIER_FADE_MS) : since - TIER_FADE_MS / 2;
  }
  return total / 1_000;
}
