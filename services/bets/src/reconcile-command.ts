import { readFile } from 'node:fs/promises';

import { validate } from '@shivala/protocol';
import type { WalletStatement } from '@shivala/wallet-connector';
import { walletStatementSchema } from '@shivala/wallet-connector';
import type pg from 'pg';

import type { ReconciliationReport } from './reconciliation.js';
import { ReconciliationInputError, reconcile, renderReconciliationReport } from './reconciliation.js';
import type { OperatorDay } from './reconciliation-store.js';
import { ReconciliationSetupError, loadReconciliationInput, readOperatorDay, recordReconciliation } from './reconciliation-store.js';

/**
 * J3-M2 — the reconciliation COMMAND, for one operator: a day, or the watch list alone
 * (D-057: it can run on it without waiting for the day).
 *
 *   npm run reconcile -w @shivala/bets -- --operator demo-xof --day 2026-12-05 --simulator http://127.0.0.1:8090
 *   npm run reconcile -w @shivala/bets -- --operator demo-eur --watch-list --statement releve.json
 *
 * The statement comes from a file (`walletStatementSchema`: what P-9 will tell us how to get),
 * or from a simulated operator (`POST /sim/statement`). Exit code: 0 no discrepancy, 1 at least
 * one, 2 the reconciliation could not run (arguments, operator, statement).
 */

/** Margins of the statement around the day: a movement sent at 23:59:59 may be applied after midnight. */
export const RECONCILIATION_STATEMENT_MARGINS_MS = { before: 3_600_000, after: 7_200_000 } as const;

export const RECONCILIATION_EXIT_CODES = { CLEAN: 0, DISCREPANCY: 1, CANNOT_RUN: 2 } as const;

export interface ReconcileArguments {
  readonly operatorId: string;
  /** `null`: the watch list alone. */
  readonly day: string | null;
  readonly source: { readonly kind: 'FILE'; readonly path: string } | { readonly kind: 'SIMULATOR'; readonly origin: string };
  readonly json: boolean;
}

export class ReconcileUsageError extends Error {
  override readonly name = 'ReconcileUsageError';
}

export const RECONCILE_USAGE =
  'usage: reconcile --operator <id> (--day YYYY-MM-DD | --watch-list) (--statement <file.json> | --simulator <origin>) [--json]';

export function parseReconcileArguments(argv: readonly string[]): ReconcileArguments {
  const values = new Map<string, string | true>();
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index] ?? '';
    if (name === '--watch-list' || name === '--json') {
      values.set(name, true);
      continue;
    }
    if (!['--operator', '--day', '--statement', '--simulator'].includes(name)) throw new ReconcileUsageError(`unknown argument ${name}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new ReconcileUsageError(`${name} needs a value`);
    values.set(name, value);
    index += 1;
  }
  const text = (name: string): string | null => {
    const value = values.get(name);
    return typeof value === 'string' ? value : null;
  };
  const operatorId = text('--operator');
  if (operatorId === null) throw new ReconcileUsageError('--operator is required');
  const day = text('--day');
  const watchList = values.get('--watch-list') === true;
  if ((day === null) === !watchList) throw new ReconcileUsageError('give --day or --watch-list, not both');
  const file = text('--statement');
  const simulator = text('--simulator');
  if ((file === null) === (simulator === null)) throw new ReconcileUsageError('give --statement or --simulator, not both');
  return {
    operatorId,
    day,
    source: file !== null ? { kind: 'FILE', path: file } : { kind: 'SIMULATOR', origin: simulator ?? '' },
    json: values.get('--json') === true,
  };
}

/** The period the statement must cover: the day and its margins, or everything up to now for the watch list. */
export function statementPeriod(operator: OperatorDay, nowMs: number): { readonly fromMs: number; readonly toMs: number } {
  if (operator.day === null) return { fromMs: 0, toMs: nowMs + 1 };
  return { fromMs: Math.max(0, operator.day.fromMs - RECONCILIATION_STATEMENT_MARGINS_MS.before), toMs: operator.day.toMs + RECONCILIATION_STATEMENT_MARGINS_MS.after };
}

export async function readStatement(
  source: ReconcileArguments['source'],
  period: { readonly fromMs: number; readonly toMs: number },
  fetchImpl: typeof fetch = fetch,
): Promise<WalletStatement> {
  let raw: unknown;
  if (source.kind === 'FILE') {
    raw = JSON.parse(await readFile(source.path, 'utf8')) as unknown;
  } else {
    const response = await fetchImpl(new URL('/sim/statement', source.origin), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(period),
    });
    if (response.status !== 200) throw new ReconciliationSetupError(`the simulated operator answered ${String(response.status)} to /sim/statement`);
    raw = (await response.json()) as unknown;
  }
  const statement = validate(walletStatementSchema, raw);
  if (!statement.ok) throw new ReconciliationSetupError(`unreadable statement: ${statement.error.map((issue) => issue.message).join('; ')}`);
  return statement.value;
}

export interface ReconcileRun {
  readonly report: ReconciliationReport;
  readonly settledNow: readonly string[];
  readonly exitCode: number;
  readonly output: string;
}

/** One reconciliation: read, compare, record the settlements and the discrepancies, render. */
export async function runReconciliation(pool: pg.Pool, args: ReconcileArguments, fetchImpl: typeof fetch = fetch): Promise<ReconcileRun> {
  const operator = await readOperatorDay(pool, args.operatorId, args.day);
  const now = await pool.query<{ now_ms: string }>(`SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS now_ms`);
  const statement = await readStatement(args.source, statementPeriod(operator, Number(now.rows[0]?.now_ms ?? Date.now())), fetchImpl);
  const report = reconcile(await loadReconciliationInput(pool, operator, statement));
  const settledNow = await recordReconciliation(pool, report);
  return {
    report,
    settledNow,
    exitCode: report.clean ? RECONCILIATION_EXIT_CODES.CLEAN : RECONCILIATION_EXIT_CODES.DISCREPANCY,
    output: args.json ? `${JSON.stringify(report)}\n` : renderReconciliationReport(report),
  };
}

/** The errors after which the command says why and exits `CANNOT_RUN`. */
export const isReconcileSetupError = (error: unknown): boolean =>
  error instanceof ReconcileUsageError || error instanceof ReconciliationSetupError || error instanceof ReconciliationInputError || error instanceof SyntaxError;
