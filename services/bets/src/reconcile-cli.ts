import pg from 'pg';

import { RECONCILE_USAGE, RECONCILIATION_EXIT_CODES, isReconcileSetupError, parseReconcileArguments, runReconciliation } from './reconcile-command.js';

/**
 * `npm run reconcile -w @shivala/bets -- --operator <id> (--day YYYY-MM-DD | --watch-list)
 * (--statement <file> | --simulator <origin>) [--json]` (J3-M2). Reads `DATABASE_URL`. The
 * report goes to stdout, each alert as one JSON line to stderr. Exit code: 0 no discrepancy,
 * 1 at least one, 2 the reconciliation could not run.
 */
let exitCode: number;
const databaseUrl = process.env['DATABASE_URL'];
let pool: pg.Pool | null = null;
try {
  const args = parseReconcileArguments(process.argv.slice(2));
  if (databaseUrl === undefined || databaseUrl === '') throw new Error('DATABASE_URL is not set');
  pool = new pg.Pool({ connectionString: databaseUrl, max: 2 });
  const run = await runReconciliation(pool, args);
  process.stdout.write(run.output);
  for (const alert of run.report.alerts) process.stderr.write(`${JSON.stringify({ level: 'error', msg: 'alert', alert: alert.code, ...alert.context })}\n`);
  exitCode = run.exitCode;
} catch (error) {
  // Message only: never a connection string.
  process.stderr.write(`reconcile: ${error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error'}\n`);
  if (isReconcileSetupError(error)) process.stderr.write(`${RECONCILE_USAGE}\n`);
  exitCode = RECONCILIATION_EXIT_CODES.CANNOT_RUN;
} finally {
  await pool?.end();
}
process.exit(exitCode);
