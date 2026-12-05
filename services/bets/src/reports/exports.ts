import { createHash } from 'node:crypto';

import type { OperatorCurrency } from '@shivala/protocol';
import { formatMinorUnits } from '@shivala/protocol';
import { EXPORT_LINK_TTL_MS, exportStatusSchema } from '@shivala/protocol/backoffice';
import type { EXPORT_KINDS } from '@shivala/protocol/backoffice';
import * as v from 'valibot';

import type { Queryable } from './figures.js';
import { computeDayFigures, daysBetween, monthsBetween, readOperators, safeInteger } from './figures.js';
import { ReportScopeError, accountingDays, computeMonthlyStatement, consolidated, readRates } from './reports.js';

/**
 * Generic CSV exports (J6-M4; BACKOFFICE.md §5.3 C5; D-116): DAYS, BET_DETAILS,
 * MONTHLY_STATEMENTS, CONSOLIDATED. UTF-8 without byte-order mark, separator `;`, one line per
 * record ending with `\n`, a header line. Every amount is given three times over two columns:
 * `<name>_minor` (integer of minor units) and `<name>` (the same amount in major units, text with
 * a decimal point, `formatMinorUnits`), next to its `currency`. NO line adds two currencies
 * (D-115); the consolidated export says `indicative` on every line, with its rate and the date
 * of that rate. No regulatory format (D-116).
 *
 * DETERMINISTIC: the same parameters on the same data give the same bytes, hence the same
 * SHA-256 — no instant of generation in the file, every list in a fixed order.
 */

export type ExportKind = (typeof EXPORT_KINDS)[number];

export interface ExportParameters {
  readonly kind: ExportKind;
  readonly operatorIds: readonly string[];
  readonly from: string;
  readonly to: string;
  /** `CONSOLIDATED` only (D-115). */
  readonly referenceCurrency: OperatorCurrency | null;
}

const cell = (value: string | number | boolean | null): string => {
  if (value === null) return '';
  const text = String(value);
  return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const line = (values: readonly (string | number | boolean | null)[]): string => `${values.map(cell).join(';')}\n`;
const money = (amount: number, currency: OperatorCurrency): [number, string] => [amount, formatMinorUnits(amount, currency)];
const moneyHeader = (name: string): [string, string] => [`${name}_minor`, name];
const iso = (ms: string | null): string | null => (ms === null ? null : new Date(Number(ms)).toISOString());

async function scopedOperators(db: Queryable, operatorIds: readonly string[]) {
  const operators = await readOperators(db, [...new Set(operatorIds)]);
  if (operators.size !== new Set(operatorIds).size) throw new ReportScopeError('an operator is unknown or outside the scope');
  return operators;
}

async function daysCsv(db: Queryable, parameters: ExportParameters): Promise<string> {
  const operators = await scopedOperators(db, parameters.operatorIds);
  const { rows: adjustments } = await db.query<{ operator_id: string; day: string; delta: string }>(
    `SELECT operator_id, day::text AS day, sum(ggr_delta)::text AS delta FROM accounting_day_adjustments WHERE operator_id = ANY ($1::text[]) AND day BETWEEN $2::date AND $3::date GROUP BY operator_id, day`,
    [[...operators.keys()], parameters.from, parameters.to],
  );
  let csv = line(['operator_id', 'day', 'time_zone', 'currency', 'state', ...moneyHeader('turnover'), ...moneyHeader('payouts'), ...moneyHeader('ggr'), ...moneyHeader('refunds'), ...moneyHeader('adjustments_ggr'), 'bet_count', 'round_count', 'active_players', 'close_fingerprint', 'audit_chain_head']);
  // Closed days only: "une ligne par opérateur et journée close" (C5).
  for (const day of (await accountingDays(db, operators, parameters.from, parameters.to)).filter((entry) => entry.state !== 'OPEN').sort((a, b) => (a.operatorId === b.operatorId ? a.day.localeCompare(b.day) : a.operatorId.localeCompare(b.operatorId)))) {
    const delta = safeInteger(adjustments.find((row) => row.operator_id === day.operatorId && row.day === day.day)?.delta ?? '0');
    csv += line([day.operatorId, day.day, day.timeZone, day.currency, day.state, ...money(day.turnover, day.currency), ...money(day.payouts, day.currency), ...money(day.ggr, day.currency), ...money(day.refunds, day.currency), ...money(delta, day.currency), day.betCount, day.roundCount, day.activePlayers, day.closeFingerprint, day.auditChainHead]);
  }
  return csv;
}

async function betDetailsCsv(db: Queryable, parameters: ExportParameters): Promise<string> {
  const operators = await scopedOperators(db, parameters.operatorIds);
  const { rows } = await db.query<{
    operator_id: string;
    day: string;
    round_id: string;
    chain_index: string;
    player_id: string;
    slot: number;
    currency: OperatorCurrency;
    amount: string;
    auto_cashout: string | null;
    multiplier: string | null;
    payout: string | null;
    status: string;
    placed_at_ms: string;
    ended_at_ms: string;
    round_voided: boolean;
    debit_status: string | null;
    credit_status: string | null;
    rollback_status: string | null;
    refused_credit_paid_at_ms: string | null;
  }>(
    `SELECT b.operator_id, (coalesce(r.voided_at, r.crashed_at) AT TIME ZONE o.time_zone)::date::text AS day, b.round_id, r.chain_index::text, b.player_id, b.slot, b.currency,
            b.amount::text, b.auto_cashout::text, b.cashout_multiplier::text AS multiplier, b.payout::text, b.status,
            floor(extract(epoch FROM b.created_at) * 1000)::bigint::text AS placed_at_ms,
            floor(extract(epoch FROM coalesce(r.voided_at, r.crashed_at)) * 1000)::bigint::text AS ended_at_ms, r.voided AS round_voided,
            (SELECT w.status FROM wallet_tx w WHERE w.bet_id = b.id AND w.type = 'DEBIT') AS debit_status,
            (SELECT w.status FROM wallet_tx w WHERE w.bet_id = b.id AND w.type = 'CREDIT') AS credit_status,
            (SELECT w.status FROM wallet_tx w WHERE w.bet_id = b.id AND w.type = 'ROLLBACK') AS rollback_status,
            (SELECT floor(extract(epoch FROM p.paid_at) * 1000)::bigint::text FROM refused_credit_payouts p WHERE p.tx_id = b.id || ':credit') AS refused_credit_paid_at_ms
       FROM bets b JOIN rounds r ON r.id = b.round_id JOIN operators o ON o.id = b.operator_id
      WHERE b.operator_id = ANY ($1::text[]) AND b.status IN ('CASHED', 'LOST')
        AND coalesce(r.voided_at, r.crashed_at) >= ($2::date::timestamp AT TIME ZONE o.time_zone)
        AND coalesce(r.voided_at, r.crashed_at) < (($3::date + 1)::timestamp AT TIME ZONE o.time_zone)
      ORDER BY b.operator_id, day, r.chain_index, b.player_id, b.slot, b.id`,
    [[...operators.keys()], parameters.from, parameters.to],
  );
  let csv = line(['operator_id', 'day', 'round_id', 'chain_index', 'round_voided', 'player_id', 'slot', 'currency', ...moneyHeader('amount'), 'auto_cashout_cents', 'cashout_multiplier_cents', ...moneyHeader('payout'), 'status', 'placed_at', 'round_ended_at', 'debit_status', 'credit_status', 'rollback_status', 'refused_credit_paid_at']);
  for (const row of rows) {
    const payout = row.payout === null ? [null, null] : money(safeInteger(row.payout), row.currency);
    csv += line([row.operator_id, row.day, row.round_id, row.chain_index, row.round_voided, row.player_id, row.slot, row.currency, ...money(safeInteger(row.amount), row.currency), row.auto_cashout, row.multiplier, ...payout, row.status, iso(row.placed_at_ms), iso(row.ended_at_ms), row.debit_status, row.credit_status, row.rollback_status, iso(row.refused_credit_paid_at_ms)]);
  }
  return csv;
}

async function monthlyCsv(db: Queryable, parameters: ExportParameters): Promise<string> {
  const operators = await scopedOperators(db, parameters.operatorIds);
  let csv = line(['operator_id', 'month', 'currency', 'provisional', ...moneyHeader('ggr'), ...moneyHeader('carried_loss_in'), ...moneyHeader('net'), ...moneyHeader('base'), ...moneyHeader('carried_loss_out'), 'fee_rate_bps', ...moneyHeader('platform_share')]);
  for (const operator of operators.values()) {
    for (const month of monthsBetween(parameters.from, parameters.to)) {
      const s = await computeMonthlyStatement(db, operator, month);
      csv += line([s.operatorId, s.month, s.currency, s.provisional, ...money(s.ggr, s.currency), ...money(s.carriedLossIn, s.currency), ...money(s.net, s.currency), ...money(s.base, s.currency), ...money(s.carriedLossOut, s.currency), s.feeRateBps, ...money(s.platformShare, s.currency)]);
    }
  }
  return csv;
}

async function consolidatedCsv(db: Queryable, parameters: ExportParameters): Promise<string> {
  const reference = parameters.referenceCurrency;
  if (reference === null) throw new RangeError('a consolidated export names its reference currency (D-115)');
  const operators = await scopedOperators(db, parameters.operatorIds);
  const figures = await computeDayFigures(db, operators, parameters.from, parameters.to);
  const rates = await readRates(db, reference);
  let csv = line(['operator_id', 'day', 'currency', ...moneyHeader('ggr'), 'reference_currency', ...moneyHeader('converted_ggr'), 'rate', 'rate_date', 'indicative']);
  for (const operatorId of [...operators.keys()].sort()) {
    for (const day of daysBetween(parameters.from, parameters.to)) {
      const entry = figures.find((candidate) => candidate.operatorId === operatorId && candidate.day === day);
      if (entry === undefined) continue;
      const result = consolidated(entry.ggr, entry.currency, reference, day, rates);
      const converted = result.converted === null ? [null, null, null, null] : [...money(result.converted.amount, reference), result.converted.rate, result.converted.rateDate];
      csv += line([operatorId, day, entry.currency, ...money(entry.ggr, entry.currency), reference, ...converted, 'indicative']);
    }
  }
  return csv;
}

/** The bytes of an export and their SHA-256 (hex). Same parameters on the same data: same bytes. */
export async function buildExport(db: Queryable, parameters: ExportParameters): Promise<{ readonly content: Buffer; readonly sha256: string }> {
  if (parameters.from > parameters.to) throw new RangeError('from <= to');
  if ((parameters.kind === 'CONSOLIDATED') !== (parameters.referenceCurrency !== null)) throw new RangeError('a reference currency for a consolidated export, and only for it');
  const text = parameters.kind === 'DAYS' ? await daysCsv(db, parameters) : parameters.kind === 'BET_DETAILS' ? await betDetailsCsv(db, parameters) : parameters.kind === 'MONTHLY_STATEMENTS' ? await monthlyCsv(db, parameters) : await consolidatedCsv(db, parameters);
  const content = Buffer.from(text, 'utf8');
  return { content, sha256: createHash('sha256').update(content).digest('hex') };
}

export type ExportStatus = v.InferOutput<typeof exportStatusSchema>;

/** Where the back-office serves the file of a ready export (contract: `/bo/v1/exports/{id}/file`). */
export const exportDownloadPath = (exportId: string): string => `/bo/v1/exports/${exportId}/file`;

/** The status of an export, as `GET /bo/v1/exports/{id}` answers it; `null` for an unknown export (or one outside the scope). */
export async function readExportStatus(db: Queryable, exportId: string): Promise<ExportStatus | null> {
  const { rows } = await db.query<{ id: string; kind: ExportKind; state: ExportStatus['state']; sha256: string | null; link_expires_at_ms: string | null }>(
    `SELECT id, kind, state, sha256, floor(extract(epoch FROM link_expires_at) * 1000)::bigint::text AS link_expires_at_ms FROM exports WHERE id = $1`,
    [exportId],
  );
  const row = rows[0];
  if (row === undefined) return null;
  const ready = row.state === 'READY';
  return v.parse(exportStatusSchema, { exportId: row.id, kind: row.kind, state: row.state, sha256: ready ? row.sha256 : null, downloadPath: ready ? exportDownloadPath(row.id) : null, linkExpiresAtMs: ready && row.link_expires_at_ms !== null ? Number(row.link_expires_at_ms) : null });
}

/**
 * `POST /bo/v1/exports` and its work in the background, in one call: records the export
 * (`PENDING`), builds the file, stores it with its SHA-256 (`export_files`, the database checks
 * the fingerprint), and marks the export `READY` with a link valid 24 hours
 * (`EXPORT_LINK_TTL_MS`). Idempotent by `exportId`: an export that exists is answered as it is.
 * A failure of the build marks it `FAILED` (`BUILD_FAILED`). The caller writes the audit line
 * with the fingerprint (the back-office API, in the same transaction when it can).
 */
export async function createExport(db: Queryable, request: ExportParameters & { readonly exportId: string; readonly requestedBy: string }): Promise<ExportStatus> {
  const existing = await readExportStatus(db, request.exportId);
  if (existing !== null && existing.state !== 'PENDING') return existing;
  // An export of one operator belongs to it (its staff may read it); several operators or a consolidation: the platform.
  const operatorId = request.kind !== 'CONSOLIDATED' && new Set(request.operatorIds).size === 1 ? (request.operatorIds[0] ?? null) : null;
  if (existing === null) {
    const parameters = { kind: request.kind, operatorIds: [...request.operatorIds], from: request.from, to: request.to, referenceCurrency: request.referenceCurrency };
    await db.query(`INSERT INTO exports (id, operator_id, kind, parameters, requested_by) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING`, [request.exportId, operatorId, request.kind, JSON.stringify(parameters), request.requestedBy]);
  }
  let built: { readonly content: Buffer; readonly sha256: string };
  try {
    built = await buildExport(db, request);
  } catch (error) {
    await db.query(`UPDATE exports SET state = 'FAILED', failure_code = 'BUILD_FAILED' WHERE id = $1 AND state = 'PENDING'`, [request.exportId]);
    throw error;
  }
  await db.query(`INSERT INTO export_files (export_id, operator_id, content, sha256, byte_length) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (export_id) DO NOTHING`, [request.exportId, operatorId, built.content, built.sha256, built.content.byteLength]);
  await db.query(
    `UPDATE exports SET state = 'READY', sha256 = f.sha256, storage_ref = 'export_files', ready_at = date_trunc('milliseconds', clock_timestamp()),
            link_expires_at = date_trunc('milliseconds', clock_timestamp()) + make_interval(secs => $2::double precision / 1000)
       FROM export_files f WHERE exports.id = $1 AND f.export_id = $1 AND exports.state = 'PENDING'`,
    [request.exportId, EXPORT_LINK_TTL_MS],
  );
  const status = await readExportStatus(db, request.exportId);
  if (status === null) throw new Error('the export was not recorded');
  return status;
}

/** The bytes of a ready export, checked against its recorded SHA-256; `null` when there is none (or outside the scope). */
export async function readExportFile(db: Queryable, exportId: string): Promise<{ readonly content: Buffer; readonly sha256: string } | null> {
  const { rows } = await db.query<{ content: Buffer; sha256: string; expected: string | null }>(
    `SELECT f.content, f.sha256, e.sha256 AS expected FROM export_files f JOIN exports e ON e.id = f.export_id WHERE f.export_id = $1 AND e.state = 'READY'`,
    [exportId],
  );
  const row = rows[0];
  if (row === undefined || row.expected !== row.sha256) return null;
  return { content: row.content, sha256: row.sha256 };
}
