import { BETS_INTERNAL_API, cancelBetResponseSchema, placeBetResponseSchema, playerStateResponseSchema } from '@shivala/protocol';
import type { FastifyInstance } from 'fastify';
import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createBetsHttpServer } from './http.js';
import type { BetsHarness } from './testing/harness.js';
import { TEST_PLAYER, eventually, startBetsHarness } from './testing/harness.js';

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
});
