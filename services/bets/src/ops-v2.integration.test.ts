import { deriveTxId } from '@shivala/protocol';
import { OPS_API_EXAMPLES, operatorMeasuresResponseSchema, refusedCreditsResponseSchema } from '@shivala/protocol/multi-operator';
import * as v from 'valibot';
import { afterEach, describe, expect, it } from 'vitest';

import { createBetsHttpServer } from './http.js';
import { GameConfigService } from './config-service.js';
import { OperatorWalletLatency, UnknownOperatorError, applyConfigChange, operatorMeasures, operatorRefusedCredits, recordOperatorRefusedCreditPayout } from './ops-v2.js';
import { readMoneyMeasures } from './store.js';
import { walletTxSettles } from './testing/harness.js';
import type { TwoOperatorBench } from './testing/two-operators.js';
import { EUR, JANE, JON, XOF, startTwoOperatorBench } from './testing/two-operators.js';

// J6-M3 — the operation routes of the back-office (`BETS_OPS_API` of the multi-operator entry),
// on a real PostgreSQL with the two demonstration operators.

const HOUR = 3_600_000;
const REFUSED = (code: string): string => JSON.stringify({ outcome: 'REFUSED', code });

describe('J6-M3 — operation routes of the back-office, per operator (/ops/v2)', () => {
  let bench: TwoOperatorBench;
  afterEach(async () => {
    await bench.close();
  });

  const change = (overrides: Record<string, unknown>) => ({
    requestId: 'req-apply-1',
    changeRequestId: 'cr-0001',
    scope: { kind: 'ROOM', roomId: 'main' },
    entries: [{ key: 'houseEdgeBps', scope: { kind: 'ROOM', roomId: 'main' }, value: 250 }],
    effectiveAtMs: Date.now() + 25 * HOUR,
    proposedBy: 'u-risk-1',
    approvedBy: 'u-risk-2',
    ...overrides,
  }) as Parameters<typeof applyConfigChange>[1];

  it('config/apply: a validated change is written under shivala_config with its request, author and approver; a replay writes nothing; the database refuses a short notice', async () => {
    bench = await startTwoOperatorBench();
    const config = await bench.configPool();
    const first = await applyConfigChange(config, change({}));
    expect(first).toMatchObject({ outcome: 'APPLIED' });
    if (first.outcome !== 'APPLIED') throw new Error('applied expected');
    expect(first.effectiveAtMs - first.announcedAtMs).toBeGreaterThanOrEqual(24 * HOUR);
    const rows = async () => (await bench.h.pool.query(`SELECT key, value, room_id, operator_id, change_request_id, proposed_by, approved_by, changed_by FROM game_config WHERE change_request_id IS NOT NULL ORDER BY id`)).rows;
    expect(await rows()).toEqual([{ key: 'houseEdgeBps', value: 250, room_id: 'main', operator_id: null, change_request_id: 'cr-0001', proposed_by: 'u-risk-1', approved_by: 'u-risk-2', changed_by: 'u-risk-2' }]);
    // Replayed (same change request, even under another requestId): the same instants, no second row.
    expect(await applyConfigChange(config, change({ requestId: 'req-apply-2' }))).toEqual(first);
    expect(await rows()).toHaveLength(1);
    // 23 hours of notice: refused by the database (D-055), nothing written.
    expect(await applyConfigChange(config, change({ changeRequestId: 'cr-0002', effectiveAtMs: Date.now() + 23 * HOUR }))).toEqual({ outcome: 'REJECTED', code: 'NOTICE_TOO_SHORT' });
    expect(await rows()).toHaveLength(1);
  });

  it('config/apply: limits of an operator, in its minor units; incoherent limits and an unknown scope are refused, nothing written', async () => {
    bench = await startTwoOperatorBench();
    const config = await bench.configPool();
    const eur = { kind: 'OPERATOR', operatorId: EUR } as const;
    // maxBet of demo-eur above its maxPayoutPerBet (750 000 cents) from tomorrow: D-063 rule 5.
    expect(await applyConfigChange(config, change({ changeRequestId: 'cr-0010', scope: eur, entries: [{ key: 'maxBet', scope: eur, value: 800_000 }] }))).toEqual({ outcome: 'REJECTED', code: 'INCOHERENT_LIMITS' });
    // Both together are coherent.
    expect(
      await applyConfigChange(config, change({ changeRequestId: 'cr-0011', scope: eur, entries: [{ key: 'maxBet', scope: eur, value: 800_000 }, { key: 'maxPayoutPerBet', scope: eur, value: 1_000_000 }] })),
    ).toMatchObject({ outcome: 'APPLIED' });
    // minBet is not under notice: it may enter into force at once.
    expect(await applyConfigChange(config, change({ changeRequestId: 'cr-0012', scope: eur, entries: [{ key: 'minBet', scope: eur, value: 5 }], effectiveAtMs: Date.now() }))).toMatchObject({ outcome: 'APPLIED' });
    const ghost = { kind: 'OPERATOR', operatorId: 'demo-nobody' } as const;
    expect(await applyConfigChange(config, change({ changeRequestId: 'cr-0013', scope: ghost, entries: [{ key: 'minBet', scope: ghost, value: 5 }] }))).toEqual({ outcome: 'REJECTED', code: 'SCOPE_UNKNOWN' });
    expect((await bench.h.pool.query(`SELECT change_request_id, key FROM game_config WHERE change_request_id IS NOT NULL ORDER BY id`)).rows).toEqual([
      { change_request_id: 'cr-0011', key: 'maxBet' },
      { change_request_id: 'cr-0011', key: 'maxPayoutPerBet' },
      { change_request_id: 'cr-0012', key: 'minBet' },
    ]);
  });

  it('measures of ONE operator in its currency; its refused credits; the payment recorded once, never for the bet of another operator', async () => {
    bench = await startTwoOperatorBench();
    const { h, request, accepted } = bench;
    const pool = h.newServicePool();
    const roundId = await h.engine.openRound();
    const jane = accepted(await h.service.placeBetV2(request(EUR, JANE, roundId, 1_234)));
    accepted(await h.service.placeBetV2(request(EUR, JANE, roundId, 500, { slot: 2 })));
    accepted(await h.service.placeBetV2(request(XOF, JON, roundId, 10_000)));

    const latency = new OperatorWalletLatency({ now: () => 0 });
    for (const durationMs of [5, 7, 9, 40]) latency.onCall({ operatorId: EUR, durationMs });
    const measures = v.parse(operatorMeasuresResponseSchema, await operatorMeasures(pool, EUR, (operatorId) => latency.p95Ms(operatorId)));
    expect(measures).toMatchObject({ operatorId: EUR, currency: 'EUR', round: { roundId, betCount: 2, staked: 1_734, exposureCap: 7_500_000 }, creditsPending: 0, refusedCreditsDue: 0, walletLatencyP95Ms: 40 });
    expect(measures.round?.exposure).toBeGreaterThan(0);
    expect(await operatorMeasures(pool, XOF)).toMatchObject({ currency: 'XOF', round: { betCount: 1, staked: 10_000 }, walletLatencyP95Ms: null });
    // The single-operator measures (/ops/v1) are those of the legacy operator, in XOF: the cents of demo-eur are not added to francs.
    expect(await readMoneyMeasures(pool, 100)).toMatchObject({ operatorId: XOF, currency: 'XOF', currentRound: { roundId, stakes: 10_000, bets: 1 } });

    // The credit of Jane's gain is refused for good by the wallet of demo-eur (D-066).
    const creditTxId = deriveTxId(jane, 'CREDIT');
    bench.simulated.operators.get(EUR)?.wallet.injectFault({ call: 'credit', txId: creditTxId, times: 50, fault: { kind: 'HTTP_ERROR', status: 200, effect: 'NOT_APPLIED', body: REFUSED('DEBIT_NOT_FOUND') } });
    await h.engine.startRound();
    await h.engine.decideCashout(jane, { multiplierCents: 137 });
    await walletTxSettles(h, creditTxId, 'REFUSED');
    const owed = v.parse(refusedCreditsResponseSchema, await operatorRefusedCredits(pool, EUR));
    expect(owed.due).toMatchObject([{ betId: jane, operatorId: EUR, currency: 'EUR', amount: 1_690, status: 'DUE', walletRefusalCode: 'DEBIT_NOT_FOUND' }]);
    expect((await operatorRefusedCredits(pool, XOF)).due).toEqual([]);
    expect(await operatorMeasures(pool, EUR)).toMatchObject({ refusedCreditsDue: 1, refusedCreditsOverdue: 0 });

    // demo-xof cannot record the payment of a gain of demo-eur.
    expect(await recordOperatorRefusedCreditPayout(pool, { operatorId: XOF, betId: jane, paymentReference: 'PAY-1', recordedBy: 'u-cs-1' })).toEqual({ outcome: 'REJECTED', code: 'NOT_FOUND' });
    const recorded = await recordOperatorRefusedCreditPayout(pool, { operatorId: EUR, betId: jane, paymentReference: 'PAY-1', recordedBy: 'u-cs-1' });
    expect(recorded).toMatchObject({ outcome: 'RECORDED', refusedCredit: { status: 'PAID', paymentReference: 'PAY-1', amount: 1_690 } });
    // Replayed: the same record; another payment: refused.
    expect(await recordOperatorRefusedCreditPayout(pool, { operatorId: EUR, betId: jane, paymentReference: 'PAY-1', recordedBy: 'u-cs-1' })).toEqual(recorded);
    expect(await recordOperatorRefusedCreditPayout(pool, { operatorId: EUR, betId: jane, paymentReference: 'PAY-2', recordedBy: 'u-cs-1' })).toEqual({ outcome: 'REJECTED', code: 'ALREADY_PAID' });
    expect((await operatorRefusedCredits(pool, EUR)).due).toEqual([]);
    // No second credit was ever sent.
    expect(bench.simulated.operators.get(EUR)?.wallet.ledger.movements().filter((movement) => movement.txId === creditTxId)).toEqual([]);
  });

  it('drawParameterSchedule v2: the room\'s draw parameters, the limits of THE PLAYER\'S operator in its minor units, its announced changes only', async () => {
    bench = await startTwoOperatorBench();
    const config = await bench.configPool();
    const eur = { kind: 'OPERATOR', operatorId: EUR } as const;
    const applied = await applyConfigChange(config, change({ changeRequestId: 'cr-0020', scope: eur, entries: [{ key: 'maxBet', scope: eur, value: 20_000 }] }));
    if (applied.outcome !== 'APPLIED') throw new Error('applied expected');
    const service = new GameConfigService({ pool: bench.h.newServicePool(), events: { write: () => Promise.resolve() }, snapshots: { put: () => Promise.resolve(true) }, development: true });
    const eurSchedule = await service.scheduleOfOperator(EUR);
    expect(eurSchedule).toMatchObject({ roomId: 'main', operatorId: EUR, currency: 'EUR', currentLimits: { maxBet: 15_000, maxPayoutPerBet: 750_000, maxRoundExposure: 7_500_000 } });
    expect(eurSchedule.changes).toEqual([{ key: 'maxBet', value: 20_000, announcedAtMs: applied.announcedAtMs, effectiveAtMs: applied.effectiveAtMs }]);
    // The change of demo-eur was judged (D-072) and is not shown to a player of demo-xof.
    expect((await bench.h.pool.query(`SELECT v.verdict FROM game_config_notice_verdicts v JOIN game_config g ON g.id = v.config_id WHERE g.change_request_id = 'cr-0020'`)).rows).toEqual([{ verdict: 'ACCEPTED' }]);
    expect((await service.scheduleOfOperator(XOF)).changes).toEqual([]);
    await expect(service.scheduleOfOperator('demo-nobody')).rejects.toBeInstanceOf(UnknownOperatorError);
    // Over HTTP, through the bets service.
    const app = createBetsHttpServer(bench.h.newService({ config: service }));
    try {
      const response = await app.inject({ method: 'POST', url: '/internal/v2/config/draw-parameters', payload: JSON.stringify({ operatorId: EUR }), headers: { 'content-type': 'application/json' } });
      expect(response.statusCode).toBe(200);
      expect(JSON.parse(response.body)).toMatchObject({ operatorId: EUR, currency: 'EUR', changes: [{ key: 'maxBet', value: 20_000 }] });
      const scoped = await app.inject({ method: 'POST', url: '/internal/v2/config/draw-parameters-v2', payload: JSON.stringify({ operatorId: EUR }), headers: { 'content-type': 'application/json' } });
      expect(JSON.parse(scoped.body)).toMatchObject({ operatorId: EUR, changes: [{ key: 'maxBet', scope: 'OPERATOR', value: 20_000 }] });
      const unknown = await app.inject({ method: 'POST', url: '/internal/v2/config/draw-parameters', payload: JSON.stringify({ operatorId: 'demo-nobody' }), headers: { 'content-type': 'application/json' } });
      expect(unknown.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it('over HTTP: the routes answer their schemas; an unknown operator is a 400; without the configuration login, config/apply is a 503', async () => {
    bench = await startTwoOperatorBench();
    const pool = bench.h.newServicePool();
    const post = async (app: ReturnType<typeof createBetsHttpServer>, path: string, body: unknown) => {
      const response = await app.inject({ method: 'POST', url: path, payload: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
      return { status: response.statusCode, body: JSON.parse(response.body) as unknown };
    };
    const without = createBetsHttpServer(bench.h.service, { opsV2: { pool } });
    const config = await bench.configPool();
    const withConfig = createBetsHttpServer(bench.h.service, { opsV2: { pool, configPool: config } });
    try {
      expect(await post(without, '/ops/v2/config/apply', change({}))).toEqual({ status: 503, body: { error: 'OUTCOME_UNKNOWN' } });
      expect(await post(withConfig, '/ops/v2/config/apply', change({}))).toMatchObject({ status: 200, body: { outcome: 'APPLIED' } });
      // The example of the contract: a change of the author approved by the author is refused by the schema.
      expect(await post(withConfig, '/ops/v2/config/apply', { ...OPS_API_EXAMPLES.applyConfigChange.request, approvedBy: OPS_API_EXAMPLES.applyConfigChange.request.proposedBy })).toMatchObject({ status: 400 });
      expect(await post(without, '/ops/v2/measures', { operatorId: EUR })).toMatchObject({ status: 200, body: { operatorId: EUR, currency: 'EUR', round: null } });
      expect(await post(without, '/ops/v2/measures', { operatorId: 'demo-nobody' })).toEqual({ status: 400, body: { error: 'INVALID_REQUEST' } });
      expect(await post(without, '/ops/v2/refused-credits', { operatorId: EUR })).toMatchObject({ status: 200, body: { operatorId: EUR, due: [] } });
      expect(await post(without, '/ops/v2/refused-credits/payouts', { requestId: 'req-pay-1', operatorId: EUR, betId: '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d', paymentReference: 'PAY-1', recordedBy: 'u-cs-1' })).toEqual({
        status: 200,
        body: { outcome: 'REJECTED', code: 'NOT_FOUND' },
      });
      // The balance of a player read at ITS operator's wallet; the test of a wallet (J6-A3, D-126, D-127).
      const withWallets = createBetsHttpServer(bench.h.service, { opsV2: { pool, configPool: config, wallets: { operatorWallets: bench.wallets } } });
      try {
        expect(await post(withWallets, '/ops/v2/players/balance', { operatorId: EUR, playerId: JANE })).toMatchObject({ status: 200, body: { outcome: 'OK', operatorId: EUR, playerId: JANE, currency: 'EUR', balance: 500_000 } });
        expect(await post(withWallets, '/ops/v2/players/balance', { operatorId: EUR, playerId: 'nobody-here' })).toEqual({ status: 200, body: { outcome: 'PLAYER_NOT_FOUND' } });
        expect(await post(without, '/ops/v2/players/balance', { operatorId: EUR, playerId: JANE })).toEqual({ status: 200, body: { outcome: 'WALLET_UNAVAILABLE' } });
        const test = { requestId: 'req-test-1', operatorId: XOF, environment: 'TEST', requestedBy: 'u-ops-1' };
        expect(await post(withWallets, '/ops/v2/wallet/test', test)).toMatchObject({ status: 200, body: { operatorId: XOF, environment: 'TEST', ok: true, failure: null } });
        expect(await post(withWallets, '/ops/v2/wallet/test', { ...test, environment: 'PRODUCTION' })).toMatchObject({ status: 200, body: { ok: false, failure: 'NOT_CONFIGURED', latencyMs: null } });
        expect(await post(without, '/ops/v2/wallet/test', test)).toMatchObject({ status: 200, body: { ok: false, failure: 'NOT_CONFIGURED' } });
        expect(await post(withWallets, '/ops/v2/players/balance', { operatorId: 'demo-nobody', playerId: JANE })).toMatchObject({ status: 400 });
        // The first configuration of a new operator (D-126): seven keys at once, once; then it is a change.
        await bench.h.pool.query(`INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id, status) VALUES ('op-usd', 'USD', 'FICTITIOUS', 'US', 'USD', 'UTC', 'main', 'DRAFT')`);
        const initialize = { requestId: 'req-init-1', changeRequestId: 'cr-init-1', operatorId: 'op-usd', config: { currency: 'USD', creditAlertAfterMs: 180_000, minBet: 10, maxBet: 10_000, maxPayoutPerBet: 500_000, maxRoundExposure: 5_000_000, requestsPerSecondLimit: 10 }, proposedBy: 'u-plat-1', approvedBy: 'u-plat-2' };
        const applied = await post(withWallets, '/ops/v2/operators/config/initialize', initialize);
        expect(applied).toMatchObject({ status: 200, body: { outcome: 'APPLIED' } });
        expect(await post(withWallets, '/ops/v2/operators/config/initialize', initialize)).toEqual(applied);
        expect(await post(withWallets, '/ops/v2/operators/config/initialize', { ...initialize, changeRequestId: 'cr-init-2' })).toEqual({ status: 200, body: { outcome: 'REJECTED', code: 'ALREADY_INITIALIZED' } });
        expect(await post(withWallets, '/ops/v2/operators/config/initialize', { ...initialize, operatorId: EUR, changeRequestId: 'cr-init-3' })).toEqual({ status: 200, body: { outcome: 'REJECTED', code: 'CURRENCY_MISMATCH' } });
        expect((await bench.h.pool.query(`SELECT count(*)::int AS n FROM game_config WHERE operator_id = 'op-usd'`)).rows).toEqual([{ n: 7 }]);
        expect(await post(without, '/ops/v2/operators/config/initialize', initialize)).toMatchObject({ status: 503 });
      } finally {
        await withWallets.close();
      }
    } finally {
      await without.close();
      await withConfig.close();
    }
  });
});
