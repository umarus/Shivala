import { randomUUID } from 'node:crypto';

import { ReportScopeError, createExport as buildAndStoreExport, readExportFile, readExportStatus, reportConsolidated, reportDays, reportMonthly, reportSummary } from '@shivala/bets/reports';
import type { ExportKind, Queryable } from '@shivala/bets/reports';
import { mayPerform } from '@shivala/protocol/backoffice';
import type { OperatorCurrency } from '@shivala/protocol';

import type { Tx } from '../database.js';
import { ApiError } from '../errors.js';
import type { HandlerInput } from '../server.js';
import type { Actor } from '../users.js';
import { appendAudit, auditValue } from '../users.js';

/**
 * Reports, closed days, monthly statements, indicative consolidation and CSV exports (C1 to C5,
 * J6-M4): the functions of `@shivala/bets/reports`, called INSIDE the transaction of the request
 * (role `shivala_backoffice`, scope of the user set): the row-level security keeps every other
 * operator out. An operator of the request that the scope cannot see raises `ReportScopeError`,
 * answered `403` without saying whether it exists. The bets service alone closes the days.
 */

/** The transaction of the API as the `Queryable` of the reports. */
export function queryableOf(tx: Tx): Queryable {
  return {
    query: async <R extends object>(sql: string, values: unknown[] = []) => ({ rows: (await tx.query<Record<string, unknown>>(sql, values)) as unknown as R[] }),
  };
}

async function inReports<T>(input: HandlerInput, work: (db: Queryable, tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await input.deps.db.inScope(input.actor.scope, (tx) => work(queryableOf(tx), tx));
  } catch (error) {
    if (error instanceof ReportScopeError) throw new ApiError('FORBIDDEN');
    throw error;
  }
}

const operatorIdsOf = (input: HandlerInput): string[] => (input.query['operatorIds'] as string[] | undefined) ?? [];
const text = (value: unknown): string => String(value);

export const reportSummaryHandler = (input: HandlerInput) =>
  inReports(input, (db) => reportSummary(db, { operatorIds: operatorIdsOf(input), from: text(input.query['from']), to: text(input.query['to']) }));

export const reportDaysHandler = (input: HandlerInput) =>
  inReports(input, (db) =>
    reportDays(db, {
      operatorIds: operatorIdsOf(input),
      from: text(input.query['from']),
      to: text(input.query['to']),
      cursor: typeof input.query['cursor'] === 'string' ? input.query['cursor'] : null,
      limit: Number(input.query['limit']),
    }),
  );

export const reportMonthlyHandler = (input: HandlerInput) => inReports(input, (db) => reportMonthly(db, { operatorIds: operatorIdsOf(input), month: text(input.query['month']) }));

export const reportConsolidatedHandler = (input: HandlerInput) =>
  inReports(input, (db) =>
    reportConsolidated(db, { operatorIds: operatorIdsOf(input), from: text(input.query['from']), to: text(input.query['to']), referenceCurrency: input.query['referenceCurrency'] as OperatorCurrency }),
  );

/**
 * C5: `POST /bo/v1/exports`. The file is built and stored at once (`createExport` of the bets
 * reports, in this transaction) and the audit line carries its fingerprint. A consolidated
 * export needs the right to see the consolidation too (`VIEW_CONSOLIDATED`, platform).
 * The export identifier is drawn by the API; a replay of the `requestId` answers the same.
 */
export async function createExportHandler(input: HandlerInput) {
  const { actor, body, clientAddress } = input;
  const kind = body['kind'] as ExportKind;
  if (kind === 'CONSOLIDATED' && !mayPerform(actor.assignments, 'VIEW_CONSOLIDATED', { kind: 'PLATFORM' })) throw new ApiError('FORBIDDEN');
  const operatorIds = body['operatorIds'] as string[];
  const exportId = `x-${randomUUID()}`;
  return inReports(input, async (db, tx) => {
    const status = await buildAndStoreExport(db, {
      exportId,
      kind,
      operatorIds,
      from: text(body['from']),
      to: text(body['to']),
      referenceCurrency: (body['referenceCurrency'] ?? null) as OperatorCurrency | null,
      requestedBy: actor.userId,
    });
    await auditIn(tx, actor, {
      operatorId: new Set(operatorIds).size === 1 && kind !== 'CONSOLIDATED' ? (operatorIds[0] ?? null) : null,
      objectId: exportId,
      after: auditValue({ kind, operatorIds, from: body['from'], to: body['to'], referenceCurrency: body['referenceCurrency'] ?? null, state: status.state, sha256: status.sha256 }),
      requestId: String(body['requestId']),
      clientAddress,
      event: 'EXPORT_REPORTS',
    });
    return status;
  });
}

/** C5: the status of an export of the scope; another one is absent (`404`). */
export async function exportStatusHandler(input: HandlerInput) {
  const status = await inReports(input, (db) => readExportStatus(db, input.params['exportId'] ?? ''));
  if (status === null) throw new ApiError('NOT_FOUND');
  return status;
}

/** Path of the file of an export (outside the routes of the contract: bytes, not JSON). */
export const EXPORT_FILE_PATH = /^\/bo\/v1\/exports\/([A-Za-z0-9_-]{1,64})\/file$/;

/**
 * `GET /bo/v1/exports/{exportId}/file`: the CSV of a READY export of the scope whose link has not
 * expired, checked against its fingerprint by the database; the download is audited
 * (`EXPORT_DOWNLOADED`, with the fingerprint). `null`: nothing to serve (`404`).
 */
export async function exportFile(input: Pick<HandlerInput, 'deps' | 'actor' | 'clientAddress'>, exportId: string): Promise<{ readonly content: Buffer; readonly sha256: string } | null> {
  const { deps, actor, clientAddress } = input;
  return deps.db.inScope(actor.scope, async (tx) => {
    const db = queryableOf(tx);
    const status = await readExportStatus(db, exportId);
    if (status === null || status.state !== 'READY' || status.linkExpiresAtMs === null || status.linkExpiresAtMs <= deps.nowMs()) return null;
    const file = await readExportFile(db, exportId);
    if (file === null) return null;
    const [owner] = await tx.query<{ operator_id: string | null }>(`SELECT operator_id FROM exports WHERE id = $1`, [exportId]);
    await auditIn(tx, actor, { operatorId: owner?.operator_id ?? null, objectId: exportId, after: auditValue({ sha256: file.sha256 }), requestId: null, clientAddress, event: 'EXPORT_DOWNLOADED' });
    return file;
  });
}

async function auditIn(
  tx: Tx,
  actor: Actor,
  line: { operatorId: string | null; objectId: string; after: string; requestId: string | null; clientAddress: string | null; event: 'EXPORT_REPORTS' | 'EXPORT_DOWNLOADED' },
): Promise<void> {
  await appendAudit(tx, { event: line.event, actor: { userId: actor.userId, scope: actor.scope }, operatorId: line.operatorId, objectType: 'export', objectId: line.objectId, after: line.after, requestId: line.requestId, clientAddress: line.clientAddress });
}
