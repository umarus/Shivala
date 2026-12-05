import type { ClosedDayMismatch } from './closing.js';
import { closeDueDays, issueMonthlyStatements, verifyClosedDays } from './closing.js';
import type { Queryable } from './figures.js';
import { addDays } from './figures.js';

/** What the closer tells its process. Never throws. */
export interface ReportsCloserOptions {
  readonly db: Queryable;
  /** Period of a turn. Default one minute. */
  readonly intervalMs?: number;
  readonly onClosed?: (report: { readonly operatorId: string; readonly day: string }) => void;
  readonly onIssued?: (report: { readonly operatorId: string; readonly month: string }) => void;
  /**
   * A closed day recomputed from the bets gives other figures: a defect, to raise as the alert
   * `DAILY_CLOSE_RECOMPUTE_MISMATCH` (reserved in the contract, D-118: the process logs it as an
   * alert until the code enters `OPERATIONAL_ALERTS`).
   */
  readonly onMismatch?: (mismatch: ClosedDayMismatch) => void;
  readonly onError?: (error: unknown) => void;
}

/**
 * The background work of the reports in the bets service (J6-M4): every turn, the days that are
 * due are closed, then the statements of the complete months issued; each day closed by the
 * turn before is recomputed once (§6.6). Several replicas may run it: inserts are first-wins.
 * Returns the function that stops it.
 */
export function startReportsCloser(options: ReportsCloserOptions): () => Promise<void> {
  let stopped = false;
  let running: Promise<void> | null = null;
  let toVerify: { readonly operatorId: string; readonly day: string }[] = [];
  const turn = async (): Promise<void> => {
    try {
      for (const day of toVerify) for (const mismatch of await verifyClosedDays(options.db, [day.operatorId], day.day, addDays(day.day, 0))) options.onMismatch?.(mismatch);
      const closed = await closeDueDays(options.db);
      toVerify = closed.map(({ operatorId, day }) => ({ operatorId, day }));
      for (const report of closed) options.onClosed?.(report);
      for (const statement of await issueMonthlyStatements(options.db)) options.onIssued?.({ operatorId: statement.operatorId, month: statement.month });
    } catch (error) {
      options.onError?.(error);
    }
  };
  const timer = setInterval(() => {
    if (stopped || running !== null) return;
    running = turn().finally(() => {
      running = null;
    });
  }, options.intervalMs ?? 60_000);
  timer.unref();
  running = turn().finally(() => {
    running = null;
  });
  return async () => {
    stopped = true;
    clearInterval(timer);
    await running;
  };
}
