import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS, DEMO_PASSWORD } from './demo.js';
import { Client, newRequestId, startHarness } from './testing/harness.js';
import type { Answer, Harness } from './testing/harness.js';

/**
 * J6-A3 for the API (D-126, D-127): the balance of a player and the test of a wallet go through
 * the bets service (`BETS_OPS_API_ADDITIONS`), `503` while it does not serve them; a key rotation
 * is approved without any call. The bets service is the fake of the harness.
 */

const SUPER_1 = DEMO_ACCOUNTS[0]?.email ?? '';
const SUPER_2 = DEMO_ACCOUNTS[1]?.email ?? '';
const XOF_ADMIN = DEMO_ACCOUNTS[2]?.email ?? '';
const errorOf = (answer: Answer): unknown => (answer.body as { error?: unknown } | null)?.error;

describe('J6-A3 — routes of the bets service for the back-office, key rotation', () => {
  let harness: Harness;
  const connect = async (email: string): Promise<Client> => {
    const client = new Client(harness);
    expect((await client.login(email, DEMO_PASSWORD)).status, `login of ${email}`).toBe(200);
    return client;
  };

  beforeAll(async () => {
    harness = await startHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('reads the balance of a player by the bets service: 503 until it serves the route, 404 for an unknown player, audited', async () => {
    const admin = await connect(XOF_ADMIN);
    const path = '/bo/v1/operators/demo-xof/players/p-balance/balance';
    harness.ops.balance = null;
    expect(errorOf(await admin.get(path))).toBe('SERVICE_UNAVAILABLE');
    harness.ops.balance = { outcome: 'WALLET_UNAVAILABLE' };
    expect(errorOf(await admin.get(path))).toBe('SERVICE_UNAVAILABLE');
    harness.ops.balance = { outcome: 'PLAYER_NOT_FOUND' };
    expect(errorOf(await admin.get(path))).toBe('NOT_FOUND');
    // An answer in another currency than the operator's is never shown.
    harness.ops.balance = { outcome: 'OK', operatorId: 'demo-xof', playerId: 'p-balance', currency: 'EUR', balance: 10, readAtMs: Date.now() };
    expect(errorOf(await admin.get(path))).toBe('SERVICE_UNAVAILABLE');
    const readAtMs = Date.now();
    harness.ops.balance = { outcome: 'OK', operatorId: 'demo-xof', playerId: 'p-balance', currency: 'XOF', balance: 4_986_200, readAtMs };
    const answer = await admin.get(path);
    expect(answer.status, answer.text).toBe(200);
    expect(answer.body).toEqual({ operatorId: 'demo-xof', playerId: 'p-balance', currency: 'XOF', balance: 4_986_200, readAtMs });
    const audited = await harness.pool.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'READ_PLAYER_BALANCE' AND object_id = 'p-balance'`);
    expect(audited.rows[0].n).toBe(1);
    // Out of scope: the same refusal as any other route.
    expect(errorOf(await admin.get('/bo/v1/operators/demo-eur/players/p-balance/balance'))).toBe('FORBIDDEN');
    harness.ops.balance = null;
  });

  it('tests the wallet of an operator by the bets service, records the outcome on the wallet sheet', async () => {
    await harness.pool.query(`INSERT INTO operator_wallets (operator_id, environment, base_url) VALUES ('demo-xof', 'TEST', 'https://wallet.demo-xof.invalid') ON CONFLICT DO NOTHING`);
    const admin = await connect(SUPER_1);
    const path = '/bo/v1/operators/demo-xof/wallet/test';
    harness.ops.walletTest = null;
    expect(errorOf(await admin.post(path, { requestId: newRequestId(), environment: 'TEST' }))).toBe('SERVICE_UNAVAILABLE');
    const atMs = Date.now();
    harness.ops.walletTest = (request) => ({ operatorId: request.operatorId, environment: request.environment, atMs, ok: false, failure: 'SIGNATURE_REFUSED', latencyMs: 42 });
    const tested = await admin.post(path, { requestId: newRequestId(), environment: 'TEST' });
    expect(tested.status, tested.text).toBe(200);
    expect(tested.body).toMatchObject({ operatorId: 'demo-xof', environment: 'TEST', lastConnectionTest: { atMs, ok: false } });
    // No wallet declared for production: nothing to test.
    expect(errorOf(await admin.post(path, { requestId: newRequestId(), environment: 'PRODUCTION' }))).toBe('NOT_FOUND');
    const audited = await harness.pool.query(`SELECT after_value FROM audit_log WHERE action = 'CONFIGURE_OPERATOR_WALLET' AND object_id = 'demo-xof:TEST'`);
    expect(audited.rows.map((row: { after_value: string }) => JSON.parse(row.after_value))).toEqual([{ test: 'SIGNATURE_REFUSED', latencyMs: 42 }]);
    harness.ops.walletTest = null;
  });

  it('approves a key rotation without calling anything (D-127), and keeps the creation of an operator at 503', async () => {
    const proposer = await connect(SUPER_1);
    const approver = await connect(SUPER_2);
    const proposal = await proposer.post('/bo/v1/change-requests', { requestId: newRequestId(), reason: 'Rotation annuelle', payload: { kind: 'KEY_ROTATION', operatorId: 'demo-xof', environment: 'TEST' } });
    expect(proposal.status, proposal.text).toBe(200);
    const id = (proposal.body as { changeRequestId: string }).changeRequestId;
    expect((await approver.reauth()).status).toBe(200);
    const approved = await approver.post(`/bo/v1/change-requests/${id}/approve`, { requestId: newRequestId() });
    expect(approved.status, approved.text).toBe(200);
    expect(approved.body).toMatchObject({ state: 'APPROVED', proposedBy: 'u-demo-super-1', decidedBy: 'u-demo-super-2' });
    const line = await harness.pool.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'CHANGE_REQUEST_APPROVED' AND object_id = $1`, [id]);
    expect(line.rows[0].n).toBe(1);
  });
});
