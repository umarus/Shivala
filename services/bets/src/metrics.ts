import type { WalletCallMeasures } from '@shivala/wallet-connector';
import type pg from 'pg';

import type { AlertSink, BetsAlert } from './ports.js';
import type { MoneyMeasuresRow } from './store.js';
import { readMoneyMeasures } from './store.js';

/**
 * The measures of the bets service (SPEC §9; PLAN J3-M1): exposure of the round in progress,
 * sliding RTP, credits waiting, delay of the wallet calls, voided rounds (count and sliding
 * proportion), cancelled bets per player and per round, debits on the watch list, gains to
 * pay by hand and overdue (D-066).
 *
 * TWO SOURCES, kept apart in the answer:
 * - `money`, read in the DATABASE in one statement: the same answer from any replica, after
 *   any restart;
 * - `process`, counted in the memory of THIS replica since it started: the wallet calls and
 *   their durations, the alerts raised by code. To be summed over the replicas by whoever
 *   collects them (J5).
 *
 * Ratios are whole basis points (1 bp = 0.01 %), floored: no floating-point amount anywhere.
 * A measure is never an instruction: nothing here stops a round or refuses a bet.
 */

/** Default size of the sliding window of the RTP and of the proportion of voided rounds, in rounds. */
export const DEFAULT_MEASURES_WINDOW_ROUNDS = 100;

export interface BetsMeasures {
  readonly money: MoneyMeasuresRow & {
    readonly windowRounds: number;
    /** Payouts over stakes of the settled bets of the window, in basis points; `null` when no stake was settled. */
    readonly rtpBps: number | null;
    /** Voided rounds over the rounds of the window, in basis points; `null` when the window is empty. */
    readonly voidedProportionBps: number | null;
    /** Exposure of the round in progress over its cap, in basis points; `null` without a round. */
    readonly exposureUseBps: number | null;
  };
  readonly process: {
    readonly instanceId: string;
    readonly startedAtMs: number;
    readonly wallet: WalletCallMeasures;
    /** Alerts raised by this replica since it started, by code. */
    readonly alerts: Readonly<Record<string, number>>;
  };
}

/** `numerator / denominator` in whole basis points, floored; `null` when the denominator is zero. Exact for safe integers. */
export function ratioBps(numerator: number, denominator: number): number | null {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || numerator < 0 || denominator < 0) throw new RangeError('measures: a ratio is computed on non-negative whole numbers');
  if (denominator === 0) return null;
  return Number((BigInt(numerator) * 10_000n) / BigInt(denominator));
}

/** Counts the alerts by code on their way to the real sink. */
export class AlertCounter implements AlertSink {
  readonly #next: AlertSink;
  readonly #counts = new Map<string, number>();

  constructor(next: AlertSink) {
    this.#next = next;
  }

  raise(alert: BetsAlert): void {
    this.#counts.set(alert.code, (this.#counts.get(alert.code) ?? 0) + 1);
    this.#next.raise(alert);
  }

  counts(): Readonly<Record<string, number>> {
    return Object.fromEntries(this.#counts);
  }
}

export interface MeasuresSources {
  readonly pool: Pick<pg.Pool, 'query'>;
  readonly instanceId: string;
  readonly startedAtMs: number;
  readonly wallet: () => WalletCallMeasures;
  readonly alerts: () => Readonly<Record<string, number>>;
  readonly windowRounds?: number;
}

export async function readBetsMeasures(sources: MeasuresSources): Promise<BetsMeasures> {
  const windowRounds = sources.windowRounds ?? DEFAULT_MEASURES_WINDOW_ROUNDS;
  const money = await readMoneyMeasures(sources.pool, windowRounds);
  return {
    money: {
      ...money,
      windowRounds,
      rtpBps: ratioBps(money.window.payouts, money.window.stakes),
      voidedProportionBps: ratioBps(money.window.voidedRounds, money.window.rounds),
      exposureUseBps: money.currentRound === null ? null : ratioBps(money.currentRound.exposure, money.currentRound.maxExposure),
    },
    process: { instanceId: sources.instanceId, startedAtMs: sources.startedAtMs, wallet: sources.wallet(), alerts: sources.alerts() },
  };
}
