import type { WalletCallName } from '../contract/api.js';
import type { WalletUnknownReason } from '../contract/client.js';
import type { WalletInvalidResponseCause } from '../contract/response.js';

/**
 * What the HTTP client reports about each call, for the journal and the measures of the
 * service that uses it (SPEC §9: "délai des appels portefeuille"; D-049: ignored fields named
 * and counted, unreadable answer alerted at once).
 *
 * A report never carries a session token, a body, a balance or a signature: identifiers,
 * codes, names and durations only (CONVENTIONS §7).
 */
export interface WalletCallReport {
  readonly call: WalletCallName;
  /** `txId` of a money call, `null` for `sessionValidate` and `balance`. */
  readonly txId: string | null;
  readonly outcome: 'OK' | 'REFUSED' | 'ERROR' | 'UNKNOWN';
  /** Refusal code or protocol error code; `null` for `OK` and `UNKNOWN`. */
  readonly code: string | null;
  /** Why the outcome is unknown; `null` otherwise. `TIMEOUT` and `INVALID_RESPONSE` differ here. */
  readonly unknownReason: WalletUnknownReason | null;
  /** Why the answer is unreadable; `null` unless `unknownReason` is `INVALID_RESPONSE`. */
  readonly invalidResponseCause: WalletInvalidResponseCause | null;
  /** HTTP status received, or `null` when no response head arrived. */
  readonly httpStatus: number | null;
  /** Time from the start of the call to its outcome, on the monotonic clock. */
  readonly durationMs: number;
  /** Names (never values) of the response fields the contract does not know (D-049). */
  readonly ignoredFields: readonly string[];
  /**
   * `true` for an unreadable 200 answer to a money call: the caller raises an alert at the
   * first occurrence and keeps replaying (D-049, point 4).
   */
  readonly immediateAlert: boolean;
}

/** Port the service plugs its journal, its measures and its alerts into. Must not throw. */
export interface WalletClientObserver {
  onCall(report: WalletCallReport): void;
}

export interface WalletCallDurations {
  readonly count: number;
  readonly totalMs: number;
  readonly maxMs: number;
}

export interface WalletCallMeasures {
  /** Calls by name, then by outcome (`OK`, `REFUSED`, `ERROR`, or `UNKNOWN:<reason>`). */
  readonly calls: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly durations: Readonly<Record<string, WalletCallDurations>>;
  /** Occurrences of each unknown response field name: a drift of the contract shows here. */
  readonly ignoredFields: Readonly<Record<string, number>>;
  readonly immediateAlerts: number;
}

export interface WalletCallRecorder extends WalletClientObserver {
  measures(): WalletCallMeasures;
  /** Every report received, oldest first. Bounded by `maxReports`. */
  reports(): readonly WalletCallReport[];
}

/**
 * In-memory counters: a ready-made observer for tests and a starting point for the measures
 * of the bets service (J3-M1). Keeps the last `maxReports` reports only.
 */
export function createWalletCallRecorder(maxReports = 1_000): WalletCallRecorder {
  const calls = new Map<string, Map<string, number>>();
  const durations = new Map<string, { count: number; totalMs: number; maxMs: number }>();
  const ignoredFields = new Map<string, number>();
  const reports: WalletCallReport[] = [];
  let immediateAlerts = 0;

  return {
    onCall(report) {
      const outcome = report.outcome === 'UNKNOWN' ? `UNKNOWN:${report.unknownReason ?? ''}` : report.outcome;
      const byOutcome = calls.get(report.call) ?? new Map<string, number>();
      byOutcome.set(outcome, (byOutcome.get(outcome) ?? 0) + 1);
      calls.set(report.call, byOutcome);

      const duration = durations.get(report.call) ?? { count: 0, totalMs: 0, maxMs: 0 };
      duration.count += 1;
      duration.totalMs += report.durationMs;
      duration.maxMs = Math.max(duration.maxMs, report.durationMs);
      durations.set(report.call, duration);

      for (const name of report.ignoredFields) {
        ignoredFields.set(name, (ignoredFields.get(name) ?? 0) + 1);
      }
      if (report.immediateAlert) {
        immediateAlerts += 1;
      }
      reports.push(report);
      if (reports.length > maxReports) {
        reports.shift();
      }
    },
    measures() {
      return {
        calls: Object.fromEntries([...calls].map(([name, byOutcome]) => [name, Object.fromEntries(byOutcome)])),
        durations: Object.fromEntries([...durations].map(([name, duration]) => [name, { ...duration }])),
        ignoredFields: Object.fromEntries(ignoredFields),
        immediateAlerts,
      };
    },
    reports() {
      return [...reports];
    },
  };
}
