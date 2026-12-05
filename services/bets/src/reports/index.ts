/**
 * `@shivala/bets/reports` — the reports, closed days, monthly statements, indicative
 * consolidation and CSV exports of the back-office (J6-M4; BACKOFFICE.md §5.3, §6; D-109, D-115,
 * D-116, D-117). Functions over a database connection, without the rest of the bets service:
 * the back-office API calls the READ functions and the exports in its own transaction (role
 * `shivala_backoffice`, scope set: the row-level security applies); the bets service runs the
 * closing (`startReportsCloser`). See `docs/BACKOFFICE.md` §6 for the definitions and
 * `services/bets/README.md` (J6-M4) for the wiring.
 */
export type { ClosedDayMismatch, ClosedDayReport } from './closing.js';
export { DAILY_CLOSE_GRACE_MS, MAX_DAYS_CLOSED_PER_CALL, closeDueDays, countClosedDays, issueMonthlyStatements, recordDayAdjustment, statementContent, verifyClosedDays } from './closing.js';
export type { ExportKind, ExportParameters, ExportStatus } from './exports.js';
export { buildExport, createExport, exportDownloadPath, readExportFile, readExportStatus } from './exports.js';
export type { DayFigures, OperatorRow, PeriodFigures, Queryable } from './figures.js';
export { bps, closedDayContent, computeDayFigures, computePeriodFigures, daysBetween, fingerprint, floorDiv, readOperators, theoreticalHoldBps } from './figures.js';
export type { FxRateRecord, PeriodQuery } from './reports.js';
export { ReportScopeError, accountingDays, computeMonthlyStatement, consolidated, feeRateBpsOf, rateFor, readClosedDays, readRates, reportConsolidated, reportDays, reportMonthly, reportSummary } from './reports.js';
export type { ReportsCloserOptions } from './closer.js';
export { startReportsCloser } from './closer.js';
