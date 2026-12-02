import { BETS_INTERNAL_API, cancelBetResponseSchema, deriveTxId, placeBetResponseSchema, playerStateResponseSchema, recentRoundsResponseSchema, refusedCreditsReportSchema } from '@shivala/protocol';
import type { FastifyInstance } from 'fastify';
import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { BETS_HEALTH_PATH, BETS_OPS_API, createBetsHttpServer } from './http.js';
import type { InternalAuthKey } from './internal-auth.js';
import { InternalCallVerifier, signInternalCall } from './internal-auth.js';
import type { BetsMeasures } from './metrics.js';
import { readBetsMeasures } from './metrics.js';
import type { BetsHarness } from './testing/harness.js';
import { TEST_PLAYER, acceptBet, eventually, startBetsHarness, walletTxSettles } from './testing/harness.js';

// Integration (CONVENTIONS §8): the internal HTTP API on a real socket, against the schemas of
// `@shivala/protocol` (ARCHITECTURE §8.7).

describe('bets service: internal HTTP API gateway -> bets (J2-M3)', () => {
  let h: BetsHarness;
  let app: FastifyInstance;
  let baseUrl: string;

  const post = async (path: string, body: unknown, raw = false) => {
    const response = await fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw ? String(body) : JSON.stringify(body) });
    return { status: response.status, body: (await response.json()) as unknown };
  };

  beforeEach(async () => {
    h = await startBetsHarness();
    app = createBetsHttpServer(h.service);
    baseUrl = await app.listen({ host: '127.0.0.1', port: 0 });
  });
  afterEach(async () => {
    await app.close();
    await h.close();
  });

  it('places, reads and cancels a bet: every 200 answer is valid against its schema', async () => {
    const roundId = await h.engine.openRound();
    const request = h.placeRequest(roundId, { amount: 4_000, autoCashoutCents: 250 });
    const placed = await post(BETS_INTERNAL_API.placeBet.path, request);
    expect(placed.status).toBe(200);
    const accepted = v.parse(placeBetResponseSchema, placed.body);
    expect(accepted).toMatchObject({ outcome: 'ACCEPTED', bet: { roundId, slot: 1, amount: 4_000, autoCashoutCents: 250, status: 'ACTIVE' }, balance: 96_000 });
    const betId = accepted.outcome === 'ACCEPTED' ? accepted.bet.betId : '';
    // Replay over HTTP: the first answer.
    expect((await post(BETS_INTERNAL_API.placeBet.path, request)).body).toEqual(placed.body);

    const state = await post(BETS_INTERNAL_API.playerState.path, { playerId: TEST_PLAYER });
    expect(state.status).toBe(200);
    expect(v.parse(playerStateResponseSchema, state.body)).toMatchObject({ playerId: TEST_PLAYER, bets: [{ betId, status: 'ACTIVE' }], balance: 96_000 });

    const cancelled = await post(BETS_INTERNAL_API.cancelBet.path, { playerId: TEST_PLAYER, betId });
    expect(cancelled.status).toBe(200);
    expect(v.parse(cancelBetResponseSchema, cancelled.body)).toMatchObject({ outcome: 'ACCEPTED', bet: { betId, status: 'CANCELLED' } });
    expect((await post(BETS_INTERNAL_API.cancelBet.path, { playerId: TEST_PLAYER, betId })).body).toMatchObject({ outcome: 'ACCEPTED', bet: { betId } });
    await eventually(() => h.balanceOf(), (balance) => balance === 100_000);
    // D-073: the balance of the state is the one of the last wallet answer (here the rollback), never a call of its own.
    const state2 = await eventually(async () => v.parse(playerStateResponseSchema, (await post(BETS_INTERNAL_API.playerState.path, { playerId: TEST_PLAYER })).body), (body) => body.balance === 100_000);
    expect(state2).toMatchObject({ bets: [], balance: 100_000 });
  });

  it('answers an expected refusal with 200 and a stable code, never with an HTTP error', async () => {
    const refused = await post(BETS_INTERNAL_API.placeBet.path, h.placeRequest('r-unknown'));
    expect(refused).toEqual({ status: 200, body: { outcome: 'REJECTED', code: 'ROUND_NOT_FOUND', betId: null, balance: null } });
    expect(await post(BETS_INTERNAL_API.cancelBet.path, { playerId: TEST_PLAYER, betId: 'no-such-bet' })).toEqual({ status: 200, body: { outcome: 'REJECTED', code: 'BET_NOT_FOUND' } });
  });

  it('refuses with 400 a body that does not match the schema of the route, and records nothing', async () => {
    const roundId = await h.engine.openRound();
    const valid = h.placeRequest(roundId);
    const invalid: unknown[] = [
      { ...valid, amount: 0 },
      { ...valid, amount: 10.5 },
      { ...valid, slot: 3 },
      { ...valid, autoCashoutCents: 100 },
      { ...valid, unexpected: true },
      { requestId: valid.requestId },
      [],
    ];
    for (const body of invalid) {
      expect(await post(BETS_INTERNAL_API.placeBet.path, body), JSON.stringify(body)).toEqual({ status: 400, body: { error: 'INVALID_REQUEST' } });
    }
    expect(await post(BETS_INTERNAL_API.placeBet.path, '{not json', true)).toEqual({ status: 400, body: { error: 'INVALID_REQUEST' } });
    expect(await post(BETS_INTERNAL_API.cancelBet.path, { playerId: TEST_PLAYER })).toMatchObject({ status: 400 });
    expect(await post(BETS_INTERNAL_API.playerState.path, {})).toMatchObject({ status: 400 });
    expect((await h.pool.query(`SELECT 1 FROM bets`)).rows).toEqual([]);
    expect(h.wallet.receivedRequests()).toEqual([]);
  });

  it('answers 503 while the outcome is unknown; the same request replayed then gets the answer of the same bet', async () => {
    const roundId = await h.engine.openRound();
    h.engine.pauseReading();
    const request = h.placeRequest(roundId);
    // A replica that gives up waiting early, behind its own HTTP server.
    const impatient = createBetsHttpServer(h.newService({ settings: { answerTimeoutMs: 300 } }));
    const impatientUrl = await impatient.listen({ host: '127.0.0.1', port: 0 });
    try {
      const response = await fetch(`${impatientUrl}${BETS_INTERNAL_API.placeBet.path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
      expect({ status: response.status, body: await response.json() }).toEqual({ status: 503, body: { error: 'OUTCOME_UNKNOWN' } });
    } finally {
      await impatient.close();
    }
    await h.engine.resumeReading();
    const replayed = await post(BETS_INTERNAL_API.placeBet.path, request);
    expect(replayed.status).toBe(200);
    expect(replayed.body).toMatchObject({ outcome: 'ACCEPTED', bet: { status: 'ACTIVE' } });
    expect(h.wallet.ledger.movements()).toHaveLength(1);
    expect((await h.pool.query(`SELECT 1 FROM bets`)).rows).toHaveLength(1);
  });

  it('answers 500 without any internal detail when the service fails, and 404 on an unknown route', async () => {
    const roundId = await h.engine.openRound();
    await h.pool.query('SELECT 1');
    const broken = createBetsHttpServer({
      placeBet: () => Promise.reject(new Error('connection to 10.0.0.7 refused: password authentication failed')),
    } as unknown as Parameters<typeof createBetsHttpServer>[0]);
    const brokenUrl = await broken.listen({ host: '127.0.0.1', port: 0 });
    try {
      const response = await fetch(`${brokenUrl}${BETS_INTERNAL_API.placeBet.path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(h.placeRequest(roundId)) });
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: 'INTERNAL_ERROR' });
    } finally {
      await broken.close();
    }
    // A path the contract does not know.
    expect((await post('/internal/v1/no-such-route', {})).status).toBe(404);
    // `drawParameterSchedule` (J2-M5) is served; this bench plugs no configuration: 500, without detail.
    const unplugged = await post(BETS_INTERNAL_API.drawParameterSchedule.path, {});
    expect({ status: unplugged.status, body: unplugged.body }).toEqual({ status: 500, body: { error: 'INTERNAL_ERROR' } });
  });

  // ---------------------------------------------------------------------------
  // J3-M1: authenticated calls (D-093), several instances, operations routes, measures
  // ---------------------------------------------------------------------------

  describe('authenticated server, as the process builds it (J3-M1)', () => {
    const paths = (api: Readonly<Record<string, { readonly path: string }>>): string[] => Object.values(api).map((route) => route.path);
    const GATEWAY: InternalAuthKey = { keyId: 'gateway-it', secret: new TextEncoder().encode('fictitious-gateway-secret-0123456789abcdef'), caller: 'gateway', routes: paths(BETS_INTERNAL_API) };
    const OPS: InternalAuthKey = { keyId: 'ops-it', secret: new TextEncoder().encode('fictitious-operations-secret-0123456789abc'), caller: 'operations', routes: paths(BETS_OPS_API) };
    const servers: FastifyInstance[] = [];
    const logged: { event: string; context: unknown }[] = [];

    /** One more replica: its own service on the same database, its own server, its own memory of nonces. */
    const replica = async (service = h.newService()): Promise<string> => {
      const server = createBetsHttpServer(service, {
        auth: new InternalCallVerifier({ keys: [GATEWAY, OPS] }),
        logger: { info: () => undefined, warn: (event, context) => logged.push({ event, context }), error: (event, context) => logged.push({ event, context }) },
        measures: () => readBetsMeasures({ pool: h.newServicePool(), instanceId: 'bets-it', startedAtMs: 0, wallet: () => ({ calls: {}, durations: {}, ignoredFields: {}, immediateAlerts: 0 }), alerts: () => ({}) }),
      });
      servers.push(server);
      return server.listen({ host: '127.0.0.1', port: 0 });
    };
    const signed = async (url: string, key: InternalAuthKey | null, method: 'GET' | 'POST', path: string, body?: unknown) => {
      const bytes = body === undefined ? new Uint8Array(0) : new TextEncoder().encode(JSON.stringify(body));
      const response = await fetch(`${url}${path}`, { method, headers: key === null ? {} : signInternalCall({ keyId: key.keyId, secret: key.secret, method, target: path, body: bytes }), ...(body === undefined ? {} : { body: bytes }) });
      return { status: response.status, body: (await response.json()) as unknown };
    };

    afterEach(async () => {
      await Promise.all(servers.splice(0).map((server) => server.close()));
      logged.length = 0;
    });

    it('two instances receive the same request, replayed: ONE bet, one debit, the same answer from both; the state of the player they serve is the content of the database', async () => {
      const [first, second] = [await replica(h.service), await replica()];
      const roundId = await h.engine.openRound();
      const request = h.placeRequest(roundId, { amount: 2_500, slot: 2 });
      const answers = await Promise.all([first, second, first, second].map((url) => signed(url ?? '', GATEWAY, 'POST', BETS_INTERNAL_API.placeBet.path, request)));
      expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 200]);
      const accepted = v.parse(placeBetResponseSchema, answers[0]?.body);
      if (accepted.outcome !== 'ACCEPTED') throw new Error('the bet should have been accepted');
      for (const answer of answers) expect(v.parse(placeBetResponseSchema, answer.body)).toMatchObject({ outcome: 'ACCEPTED', bet: { betId: accepted.bet.betId, amount: 2_500, slot: 2, status: 'ACTIVE' } });
      expect((await h.pool.query(`SELECT id, status, amount::int, slot::int FROM bets`)).rows).toEqual([{ id: accepted.bet.betId, status: 'ACTIVE', amount: 2_500, slot: 2 }]);
      expect(h.walletMovements(deriveTxId(accepted.bet.betId, 'DEBIT'))).toBe(1);
      expect(h.balanceOf()).toBe(97_500);

      // The state of the player, from either instance: exactly the rows of the database.
      const inDatabase = (await h.pool.query<{ id: string; round_id: string; slot: number; amount: string; status: string }>(`SELECT id, round_id, slot::int, amount, status FROM bets WHERE player_id = $1`, [TEST_PLAYER])).rows;
      for (const url of [first, second]) {
        const state = v.parse(playerStateResponseSchema, (await signed(url ?? '', GATEWAY, 'POST', BETS_INTERNAL_API.playerState.path, { playerId: TEST_PLAYER })).body);
        expect(state.bets.map((bet) => ({ id: bet.betId, round_id: bet.roundId, slot: bet.slot, amount: String(bet.amount), status: bet.status }))).toEqual(inDatabase);
      }
      // The history holds stopped rounds only: the round in progress is not in it (EC-25).
      const history = v.parse(recentRoundsResponseSchema, (await signed(second ?? '', GATEWAY, 'POST', BETS_INTERNAL_API.recentRounds.path, { limit: 10 })).body);
      expect(history.rounds).toEqual([]);
    });

    it('refuses with 401, without detail and before the body is read, a call that is not signed, signed by another, or replayed; the liveness probe needs no key', async () => {
      const url = await replica(h.service);
      const roundId = await h.engine.openRound();
      const request = h.placeRequest(roundId);
      const unauthenticated = { status: 401, body: { error: 'UNAUTHENTICATED' } };
      expect(await signed(url, null, 'POST', BETS_INTERNAL_API.placeBet.path, request)).toEqual(unauthenticated);
      expect(await signed(url, { ...GATEWAY, secret: OPS.secret }, 'POST', BETS_INTERNAL_API.placeBet.path, request)).toEqual(unauthenticated);
      expect(await signed(url, OPS, 'POST', BETS_INTERNAL_API.placeBet.path, request)).toEqual(unauthenticated);
      // Signed for ANOTHER body: a stake changed on the way is not the stake that was signed.
      const bytes = new TextEncoder().encode(JSON.stringify(request));
      const headers = signInternalCall({ keyId: GATEWAY.keyId, secret: GATEWAY.secret, method: 'POST', target: BETS_INTERNAL_API.placeBet.path, body: bytes });
      const tampered = await fetch(`${url}${BETS_INTERNAL_API.placeBet.path}`, { method: 'POST', headers, body: JSON.stringify({ ...request, amount: 90_000 }) });
      expect(tampered.status).toBe(401);
      // Nothing was applied by any of them.
      expect((await h.pool.query(`SELECT 1 FROM bets`)).rows).toEqual([]);
      expect(h.wallet.ledger.movements()).toEqual([]);
      // The call as signed is accepted once; the very same bytes and headers again are refused.
      expect((await fetch(`${url}${BETS_INTERNAL_API.placeBet.path}`, { method: 'POST', headers, body: bytes })).status).toBe(200);
      expect((await fetch(`${url}${BETS_INTERNAL_API.placeBet.path}`, { method: 'POST', headers, body: bytes })).status).toBe(401);
      expect((await h.pool.query(`SELECT 1 FROM bets`)).rows).toHaveLength(1);
      // The cause is in the log, by its code; neither a secret nor a signature is.
      expect(logged.filter((line) => line.event === 'internal_call_refused').map((line) => (line.context as { reason: string }).reason)).toEqual(['HEADER_MISSING_OR_MALFORMED', 'SIGNATURE_INVALID', 'ROUTE_NOT_ALLOWED', 'SIGNATURE_INVALID', 'NONCE_REPLAYED']);
      expect(JSON.stringify(logged)).not.toContain(String(headers['x-shivala-signature']));
      expect(JSON.stringify(logged)).not.toContain('fictitious-');
      const health = await fetch(`${url}${BETS_HEALTH_PATH}`);
      expect([health.status, await health.json()]).toEqual([200, { status: 'ok' }]);
    });

    it('operations (D-066): customer service reads the gains to pay by hand and records a payment, once; a key of the gateway cannot', async () => {
      const url = await replica(h.service);
      const roundId = await h.engine.openRound();
      const betId = await acceptBet(h, roundId, { amount: 5_000 });
      await h.engine.startRound();
      const creditTxId = deriveTxId(betId, 'CREDIT');
      h.wallet.injectFault({ call: 'credit', txId: creditTxId, times: 50, fault: { kind: 'HTTP_ERROR', status: 200, effect: 'NOT_APPLIED', body: JSON.stringify({ outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' }) } });
      await h.engine.decideCashout(betId, { multiplierCents: 137 });
      await walletTxSettles(h, creditTxId, 'REFUSED');

      expect((await signed(url, GATEWAY, 'GET', BETS_OPS_API.refusedCredits.path)).status).toBe(401);
      const report = await signed(url, OPS, 'GET', BETS_OPS_API.refusedCredits.path);
      expect(report.status).toBe(200);
      expect(v.parse(refusedCreditsReportSchema, report.body)).toMatchObject({ due: [{ betId, txId: creditTxId, amount: 6_850, walletRefusalCode: 'DEBIT_NOT_FOUND', status: 'DUE' }], totals: { due: 1, overdue: 0, paid: 0 } });
      const measured = (await signed(url, OPS, 'GET', BETS_OPS_API.measures.path)).body as BetsMeasures;
      expect(measured.money.refusedCredits).toEqual({ due: 1, dueAmount: 6_850, overdue: 0 });

      const payment = { txId: creditTxId, paidBy: 'customer-service:agent-7', paymentReference: 'BET360-PAY-000123' };
      expect((await signed(url, GATEWAY, 'POST', BETS_OPS_API.recordRefusedCreditPayout.path, payment)).status).toBe(401);
      expect((await signed(url, OPS, 'POST', BETS_OPS_API.recordRefusedCreditPayout.path, { ...payment, amount: 1 })).status).toBe(400);
      const paid = await signed(url, OPS, 'POST', BETS_OPS_API.recordRefusedCreditPayout.path, payment);
      expect(paid).toMatchObject({ status: 200, body: { txId: creditTxId } });
      // Recorded once: a second record of the same gain, or of a gain that is not owed, is a 409.
      expect(await signed(url, OPS, 'POST', BETS_OPS_API.recordRefusedCreditPayout.path, payment)).toEqual({ status: 409, body: { error: 'NOT_OWED' } });
      expect(await signed(url, OPS, 'POST', BETS_OPS_API.recordRefusedCreditPayout.path, { ...payment, txId: 'no-such-bet:credit' })).toEqual({ status: 409, body: { error: 'NOT_OWED' } });
      expect(v.parse(refusedCreditsReportSchema, (await signed(url, OPS, 'GET', BETS_OPS_API.refusedCredits.path)).body)).toMatchObject({ due: [], totals: { due: 0, paid: 1 } });
      // No second credit was issued by the game (D-066).
      expect(h.wallet.ledger.movements().filter((movement) => movement.type === 'CREDIT')).toEqual([]);
    });

    it('the measures are exposed and move during a round: exposure, stakes, cancelled bets, then RTP, voided proportion and credits waiting', async () => {
      const url = await replica(h.service);
      const read = async (): Promise<BetsMeasures['money']> => ((await signed(url, OPS, 'GET', BETS_OPS_API.measures.path)).body as BetsMeasures).money;
      expect(await read()).toMatchObject({ currentRound: null, rtpBps: null, voidedProportionBps: null, exposureUseBps: null, window: { rounds: 0 } });

      // Round 1: two stakes, one cancelled; one cashed at 3.00x, the round crashes.
      const first = await h.engine.openRound();
      expect(await read()).toMatchObject({ currentRound: { roundId: first, state: 'BETTING', exposure: 0, stakes: 0, bets: 0 }, exposureUseBps: 0 });
      const cashed = await acceptBet(h, first, { amount: 2_000, slot: 1, autoCashoutCents: 300 });
      const cancelled = await acceptBet(h, first, { amount: 1_000, slot: 2 });
      // Exposure of a bet (D-031): 2 000 at its target of 3.00x, and 1 000 at the maximum multiplier of 1 000.00x.
      const open = await read();
      expect(open.currentRound).toMatchObject({ stakes: 3_000, bets: 2, cancelledBets: 0, exposure: 6_000 + 1_000_000 });
      expect(open.exposureUseBps).toBe(Math.floor(((6_000 + 1_000_000) * 10_000) / 50_000_000));
      expect(await h.service.cancelBet({ playerId: TEST_PLAYER, betId: cancelled })).toMatchObject({ outcome: 'ACCEPTED' });
      expect((await read()).currentRound).toMatchObject({ stakes: 2_000, bets: 1, cancelledBets: 1, maxCancelledBetsOfOnePlayer: 1, exposure: 6_000 });
      await h.engine.startRound();
      // The credit of the gain waits while the wallet does not answer: it shows in the measures.
      h.wallet.injectFault({ call: 'credit', times: 1_000, fault: { kind: 'NO_RESPONSE', effect: 'NOT_APPLIED', connection: 'CLOSED' } });
      await h.engine.decideCashout(cashed, { multiplierCents: 300, kind: 'AUTO' });
      await eventually(read, (money) => money.pendingCredits.count === 1);
      expect((await read()).pendingCredits).toMatchObject({ count: 1, amount: 6_000 });
      await h.engine.crashRound(450);
      await eventually(read, (money) => money.window.rounds === 1);
      expect(await read()).toMatchObject({ window: { rounds: 1, voidedRounds: 0, stakes: 2_000, payouts: 6_000 }, rtpBps: 30_000, voidedProportionBps: 0, voidedRoundsTotal: 0 });
      h.wallet.clearFaults();
      await walletTxSettles(h, deriveTxId(cashed, 'CREDIT'));
      expect((await read()).pendingCredits).toEqual({ count: 0, amount: 0, oldestAgeMs: null });

      // Round 2: a stake lost. RTP over the two rounds: 6 000 paid for 5 000 staked.
      await eventually(async () => (await h.pool.query<{ state: string }>(`SELECT state FROM rounds WHERE id = $1`, [first])).rows[0]?.state, (state) => state === 'SETTLED');
      const second = await h.engine.openRound();
      await acceptBet(h, second, { amount: 3_000 });
      await h.engine.startRound();
      await h.engine.crashRound(120);
      await eventually(read, (money) => money.window.rounds === 2);
      expect(await read()).toMatchObject({ window: { rounds: 2, stakes: 5_000, payouts: 6_000 }, rtpBps: 12_000 });

      // Round 3: voided. One round in three; its refunded stake is not a settled stake.
      await eventually(async () => (await h.pool.query<{ state: string }>(`SELECT state FROM rounds WHERE id = $1`, [second])).rows[0]?.state, (state) => state === 'SETTLED');
      const third = await h.engine.openRound();
      await acceptBet(h, third, { amount: 4_000 });
      await h.engine.voidRound();
      await eventually(read, (money) => money.voidedRoundsTotal === 1);
      expect(await read()).toMatchObject({ window: { rounds: 3, voidedRounds: 1, stakes: 5_000, payouts: 6_000 }, rtpBps: 12_000, voidedProportionBps: 3_333, unresolvedDebits: 0 });
    });
  });
});
