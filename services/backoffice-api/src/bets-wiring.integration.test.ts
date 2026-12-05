import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import { createBetsHttpServer } from '@shivala/bets';
import type { BetsService } from '@shivala/bets';
import { DRAW_PARAMETER_NOTICE_MS } from '@shivala/protocol';
import { SETTING_NOTICE_CLOCK_MARGIN_MS, accountingDaySchema, exportStatusSchema, monthlyStatementSchema, reportSummaryResponseSchema } from '@shivala/protocol/backoffice';
import pg from 'pg';
import * as v from 'valibot';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS, DEMO_PASSWORD } from './demo.js';
import { createBetsOps } from './ops-client.js';
import type { BetsOps } from './ops-client.js';
import { Client, newRequestId, startHarness } from './testing/harness.js';
import type { Answer, Harness } from './testing/harness.js';

/**
 * The 503 of J6-Y2 replaced by the real thing (J6-M3, J6-M4 of Mariam): the reports and exports
 * of `@shivala/bets/reports` in the transaction of the API, and the operation routes `/ops/v2`
 * of the REAL HTTP server of the bets service (its `opsV2` routes, on the database of the test
 * file, with a login member of `shivala_config`), called by the signed client of the API.
 */

const SUPER_1 = DEMO_ACCOUNTS[0]?.email ?? '';
const SUPER_2 = DEMO_ACCOUNTS[1]?.email ?? '';
const XOF_ADMIN = DEMO_ACCOUNTS[2]?.email ?? '';
const XOF_RISK = DEMO_ACCOUNTS[3]?.email ?? '';
const HOUR = 3_600_000;
const errorOf = (answer: Answer): unknown => (answer.body as { error?: unknown } | null)?.error;
const today = (): string => new Date().toISOString().slice(0, 10);

const XOF_CONFIG = { currency: 'XOF', creditAlertAfterMs: 180_000, minBet: 100, maxBet: 100_000, maxPayoutPerBet: 5_000_000, maxRoundExposure: 50_000_000, requestsPerSecondLimit: 10 };
const USD_CONFIG = { currency: 'USD', creditAlertAfterMs: 180_000, minBet: 10, maxBet: 15_000, maxPayoutPerBet: 750_000, maxRoundExposure: 7_500_000, requestsPerSecondLimit: 10 };
const rangesAround = (config: Record<string, unknown>) =>
  Object.fromEntries(['creditAlertAfterMs', 'minBet', 'maxBet', 'maxPayoutPerBet', 'maxRoundExposure', 'requestsPerSecondLimit'].map((key) => [key, { min: Math.ceil(Number(config[key]) / 10), max: Number(config[key]) * 10 }]));

describe('J6-M3/J6-M4 wired: reports, exports and /ops/v2 of the real bets service', () => {
  let harness: Harness;
  let bets: ReturnType<typeof createBetsHttpServer>;
  let configPool: pg.Pool;
  let owner: pg.Pool;
  const roleName = `bo_wiring_config_${String(process.pid)}`;
  /** When set, the clock of the API is frozen there (D-130: an approval at an exact instant). */
  let frozenNowMs: number | null = null;
  /** `false`: the bets service does not answer `initializeOperatorConfig` (to see the resumption). */
  let initializeServed = true;
  /** What the API sent to `initializeOperatorConfig`, served or not. */
  const initializeCalls: { changeRequestId: string; config: unknown }[] = [];

  const connect = async (email: string): Promise<Client> => {
    const client = new Client(harness);
    expect((await client.login(email, DEMO_PASSWORD)).status, `login of ${email}`).toBe(200);
    return client;
  };

  beforeAll(async () => {
    owner = new pg.Pool({ connectionString: process.env['DATABASE_URL'], max: 2 });
    await owner.query(`DROP ROLE IF EXISTS ${roleName}`);
    await owner.query(`CREATE ROLE ${roleName} LOGIN PASSWORD 'dev-only-config-of-the-test' IN ROLE shivala_config`);
    const url = new URL(process.env['DATABASE_URL'] ?? '');
    url.username = roleName;
    url.password = 'dev-only-config-of-the-test';
    configPool = new pg.Pool({ connectionString: url.toString(), max: 2 });
    // The bets service: only its operation routes are called (the service object is never reached).
    bets = createBetsHttpServer({} as BetsService, { opsV2: { pool: owner, configPool, wallets: {} } });
    await bets.listen({ port: 0, host: '127.0.0.1' });
    const real = createBetsOps({ baseUrl: `http://127.0.0.1:${String((bets.server.address() as AddressInfo).port)}`, keyId: 'backoffice-test', secret: Buffer.from('dev-only-not-a-secret:backoffice-ops-test-0001') });
    const ops: BetsOps = { ...real, initializeOperatorConfig: (request) => {
        initializeCalls.push({ changeRequestId: request.changeRequestId, config: request.config });
        return initializeServed ? real.initializeOperatorConfig(request) : Promise.resolve(null);
      },
    };
    harness = await startHarness({ ops, nowMs: () => frozenNowMs ?? Date.now() });
    await owner.query(
      `INSERT INTO game_config (key, value, valid_from, changed_by, operator_id)
       SELECT seed.key, seed.value, now(), 'test', 'demo-xof' FROM jsonb_each($1::jsonb) AS seed (key, value)
        WHERE NOT EXISTS (SELECT 1 FROM game_config g WHERE g.operator_id = 'demo-xof' AND g.key = seed.key)`,
      [JSON.stringify(XOF_CONFIG)],
    );
    await owner.query(
      `INSERT INTO operator_allowed_ranges (operator_id, ranges, recorded_by) SELECT 'demo-xof', $1, 'test' WHERE NOT EXISTS (SELECT 1 FROM operator_allowed_ranges WHERE operator_id = 'demo-xof')`,
      [JSON.stringify(rangesAround(XOF_CONFIG))],
    );
  });

  afterAll(async () => {
    await harness.close();
    await bets.close();
    await configPool.end();
    await owner.query(`DROP ROLE IF EXISTS ${roleName}`).catch(() => undefined);
    await owner.end();
  });

  it('reports: summary, days, monthly and consolidated come from @shivala/bets/reports, in the scope of the user', async () => {
    const admin = await connect(XOF_ADMIN);
    const period = `operatorIds=demo-xof&from=${today()}&to=${today()}`;
    const summary = await admin.get('/bo/v1/reports/summary', period);
    expect(summary.status, summary.text).toBe(200);
    expect(v.is(reportSummaryResponseSchema, summary.body)).toBe(true);
    const days = await admin.get('/bo/v1/reports/days', `${period}&limit=10`);
    expect(days.status, days.text).toBe(200);
    expect((days.body as { items: unknown[] }).items.every((item) => v.is(accountingDaySchema, item))).toBe(true);
    const monthly = await admin.get('/bo/v1/reports/monthly', `operatorIds=demo-xof&month=${today().slice(0, 7)}`);
    expect(monthly.status, monthly.text).toBe(200);
    expect((monthly.body as { statements: unknown[] }).statements.every((statement) => v.is(monthlyStatementSchema, statement))).toBe(true);
    // Another operator: refused by the rights; one that does not exist, for the platform: refused by the reports (ReportScopeError).
    expect(errorOf(await admin.get('/bo/v1/reports/summary', `operatorIds=demo-eur&from=${today()}&to=${today()}`))).toBe('FORBIDDEN');
    const platform = await connect(SUPER_1);
    expect(errorOf(await platform.get('/bo/v1/reports/summary', `operatorIds=ghost-operator&from=${today()}&to=${today()}`))).toBe('FORBIDDEN');
    const consolidated = await platform.get('/bo/v1/reports/consolidated', `${period}&referenceCurrency=EUR`);
    expect(consolidated.status, consolidated.text).toBe(200);
    expect(consolidated.body).toMatchObject({ referenceCurrency: 'EUR' });
    expect(errorOf(await admin.get('/bo/v1/reports/consolidated', `${period}&referenceCurrency=EUR`))).toBe('FORBIDDEN');
  });

  it('exports: built and stored at once, its status, its file checked by its SHA-256, both audited', async () => {
    const admin = await connect(XOF_ADMIN);
    const body = { requestId: newRequestId(), kind: 'DAYS', operatorIds: ['demo-xof'], from: today(), to: today(), referenceCurrency: null };
    expect(errorOf(await admin.post('/bo/v1/exports', body))).toBe('REAUTHENTICATION_REQUIRED');
    expect((await admin.reauth()).status).toBe(200);
    const created = await admin.post('/bo/v1/exports', body);
    expect(created.status, created.text).toBe(200);
    const status = v.parse(exportStatusSchema, created.body);
    expect(status.state).toBe('READY');
    // A replay answers the same export.
    expect((await admin.post('/bo/v1/exports', body)).body).toEqual(created.body);
    expect((await admin.get(`/bo/v1/exports/${status.exportId}`)).body).toEqual(created.body);
    const file = await fetch(`${harness.api.url}${status.downloadPath ?? ''}`, { headers: { cookie: `__Host-shivala-bo=${admin.cookie ?? ''}` } });
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toMatch(/^text\/csv/);
    const bytes = Buffer.from(await file.arrayBuffer());
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(status.sha256);
    expect(file.headers.get('x-content-sha256')).toBe(status.sha256);
    // Without a session: nothing; another operator's staff: absent.
    expect((await fetch(`${harness.api.url}${status.downloadPath ?? ''}`)).status).toBe(401);
    const lines = await owner.query<{ action: string }>(`SELECT action FROM audit_log WHERE object_type = 'export' AND object_id = $1 ORDER BY sequence`, [status.exportId]);
    expect(lines.rows.map((row) => row.action)).toEqual(['EXPORT_REPORTS', 'EXPORT_DOWNLOADED']);
  });

  it('a validated setting is applied by /ops/v2/config/apply of the bets service, with its request, author and approver', async () => {
    const admin = await connect(XOF_ADMIN);
    const scope = { kind: 'OPERATOR', operatorId: 'demo-xof' };
    const proposal = await admin.post('/bo/v1/change-requests', {
      requestId: newRequestId(),
      reason: 'Plafond plus haut',
      payload: { kind: 'SETTING', scope, entries: [{ key: 'maxBet', scope, value: 150_000 }], requestedEffectiveAtMs: Date.now() + 25 * HOUR },
    });
    expect(proposal.status, proposal.text).toBe(200);
    const id = (proposal.body as { changeRequestId: string }).changeRequestId;
    const risk = await connect(XOF_RISK);
    expect((await risk.reauth()).status).toBe(200);
    const approved = await risk.post(`/bo/v1/change-requests/${id}/approve`, { requestId: newRequestId() });
    expect(approved.status, approved.text).toBe(200);
    expect(approved.body).toMatchObject({ state: 'APPROVED' });
    const rows = await owner.query(`SELECT key, value, proposed_by, approved_by FROM game_config WHERE change_request_id = $1`, [id]);
    expect(rows.rows).toEqual([{ key: 'maxBet', value: 150_000, proposed_by: 'u-demo-xof-admin', approved_by: 'u-demo-xof-risk' }]);
  });

  it('D-130 on the real database: a bound setting left "at the earliest" is applied (24 h + the margin); a date at validation + 24 h exactly is refused 422 NOTICE_TOO_SHORT, nothing written', async () => {
    const scope = { kind: 'OPERATOR', operatorId: 'demo-xof' };
    const propose = async (value: number, requestedEffectiveAtMs: number | null): Promise<string> => {
      const admin = await connect(XOF_ADMIN);
      const proposal = await admin.post('/bo/v1/change-requests', { requestId: newRequestId(), reason: 'Préavis (D-130)', payload: { kind: 'SETTING', scope, entries: [{ key: 'maxBet', scope, value }], requestedEffectiveAtMs } });
      expect(proposal.status, proposal.text).toBe(200);
      return (proposal.body as { changeRequestId: string }).changeRequestId;
    };
    const risk = await connect(XOF_RISK);

    // 1. No date: the earliest. Before D-130 the database refused it every time (valid_from − created_at < 24 h by a few ms).
    const earliest = await propose(160_000, null);
    expect((await risk.reauth()).status).toBe(200);
    const approvedAt = Date.now();
    const approved = await risk.post(`/bo/v1/change-requests/${earliest}/approve`, { requestId: newRequestId() });
    expect(approved.status, approved.text).toBe(200);
    expect(approved.body).toMatchObject({ state: 'APPROVED' });
    const rows = await owner.query<{ value: number; notice_ms: string; valid_from_ms: string }>(
      `SELECT value, (extract(epoch FROM valid_from - created_at) * 1000)::bigint AS notice_ms, (extract(epoch FROM valid_from) * 1000)::bigint AS valid_from_ms FROM game_config WHERE change_request_id = $1`,
      [earliest],
    );
    expect(rows.rows.map((row) => row.value)).toEqual([160_000]);
    // The database's own count: never under 24 h; the instant asked: approval + 24 h + the margin.
    expect(Number(rows.rows[0]?.notice_ms)).toBeGreaterThanOrEqual(DRAW_PARAMETER_NOTICE_MS);
    expect(Number(rows.rows[0]?.valid_from_ms) - approvedAt).toBeGreaterThanOrEqual(DRAW_PARAMETER_NOTICE_MS + SETTING_NOTICE_CLOCK_MARGIN_MS);
    expect(Number(rows.rows[0]?.valid_from_ms) - approvedAt).toBeLessThan(DRAW_PARAMETER_NOTICE_MS + SETTING_NOTICE_CLOCK_MARGIN_MS + 60_000);

    // 2. A date accepted at proposal, then approved exactly 24 h before it: refused by the API, with the code of the database, before any write.
    const base = Date.now();
    const requested = base + DRAW_PARAMETER_NOTICE_MS + SETTING_NOTICE_CLOCK_MARGIN_MS + 30_000;
    const exact = await propose(170_000, requested);
    frozenNowMs = requested - DRAW_PARAMETER_NOTICE_MS;
    try {
      expect((await risk.reauth()).status).toBe(200);
      const refused = await risk.post(`/bo/v1/change-requests/${exact}/approve`, { requestId: newRequestId() });
      expect([refused.status, errorOf(refused)]).toEqual([422, 'NOTICE_TOO_SHORT']);
    } finally {
      frozenNowMs = null;
    }
    expect((await owner.query(`SELECT 1 FROM game_config WHERE change_request_id = $1`, [exact])).rowCount).toBe(0);
    const state = await owner.query<{ n: string }>(`SELECT count(*)::text AS n FROM change_request_decisions WHERE change_request_id = $1`, [exact]);
    expect(state.rows[0]?.n).toBe('0');
  });

  it('an operator creation: the API writes the operator, the bets service its first configuration, then the decision; a failure in between resumes', async () => {
    const proposer = await connect(SUPER_1);
    const approver = await connect(SUPER_2);
    const operatorId = `demo-usd-${String(process.pid % 1000)}`;
    const payload = { kind: 'OPERATOR_CREATION', operatorId, name: 'Démonstration USD', legalEntity: 'TEST', country: 'US', currency: 'USD', timeZone: 'America/New_York', roomId: 'main', ranges: rangesAround(USD_CONFIG), initialConfig: USD_CONFIG, feeRateBps: 1_500 };
    const proposal = await proposer.post('/bo/v1/change-requests', { requestId: newRequestId(), reason: 'Nouvel opérateur', payload });
    expect(proposal.status, proposal.text).toBe(200);
    const id = (proposal.body as { changeRequestId: string }).changeRequestId;
    expect((await approver.reauth()).status).toBe(200);
    // The bets service does not answer: 503, the operator is a DRAFT without configuration, the request still proposed.
    initializeServed = false;
    expect(errorOf(await approver.post(`/bo/v1/change-requests/${id}/approve`, { requestId: newRequestId() }))).toBe('SERVICE_UNAVAILABLE');
    expect((await owner.query(`SELECT status FROM operators WHERE id = $1`, [operatorId])).rows).toEqual([{ status: 'DRAFT' }]);
    expect((await owner.query(`SELECT 1 FROM game_config WHERE operator_id = $1`, [operatorId])).rowCount).toBe(0);
    expect((await owner.query(`SELECT 1 FROM change_request_decisions WHERE change_request_id = $1`, [id])).rowCount).toBe(0);
    // It answers again: the approval resumes, the configuration is written once, the request approved.
    initializeServed = true;
    const approved = await approver.post(`/bo/v1/change-requests/${id}/approve`, { requestId: newRequestId() });
    expect(approved.status, approved.text).toBe(200);
    expect(approved.body).toMatchObject({ state: 'APPROVED', proposedBy: 'u-demo-super-1', decidedBy: 'u-demo-super-2' });
    const config = await owner.query<{ key: string; value: unknown }>(`SELECT key, value FROM game_config WHERE operator_id = $1 AND change_request_id = $2 ORDER BY key`, [operatorId, id]);
    expect(Object.fromEntries(config.rows.map((row) => [row.key, row.value]))).toEqual(USD_CONFIG);
    expect((await owner.query(`SELECT 1 FROM operators WHERE id = $1`, [operatorId])).rowCount).toBe(1);
    expect(errorOf(await approver.post(`/bo/v1/change-requests/${id}/approve`, { requestId: newRequestId() }))).toBe('STATE_CONFLICT');
    // Mariam (J6-M4): the bets service does not compare the configuration of a replay; the API
    // sends, each time, the one stored with the request (append-only), never one of the new call.
    expect(initializeCalls.filter((call) => call.changeRequestId === id)).toEqual([
      { changeRequestId: id, config: USD_CONFIG },
      { changeRequestId: id, config: USD_CONFIG },
    ]);
    await expect(owner.query(`UPDATE change_requests SET payload = payload WHERE id = $1`, [id])).rejects.toThrow();
  });

  it('balance and wallet test go to the bets service: with no wallet in its process, 503 and a failed test recorded', async () => {
    await owner.query(`INSERT INTO operator_wallets (operator_id, environment, base_url) VALUES ('demo-xof', 'TEST', 'https://wallet.demo-xof.invalid') ON CONFLICT DO NOTHING`);
    const admin = await connect(XOF_ADMIN);
    expect(errorOf(await admin.get('/bo/v1/operators/demo-xof/players/p-1/balance'))).toBe('SERVICE_UNAVAILABLE');
    const platform = await connect(SUPER_1);
    const tested = await platform.post('/bo/v1/operators/demo-xof/wallet/test', { requestId: newRequestId(), environment: 'TEST' });
    expect(tested.status, tested.text).toBe(200);
    expect(tested.body).toMatchObject({ operatorId: 'demo-xof', environment: 'TEST', lastConnectionTest: { ok: false } });
  });
});
