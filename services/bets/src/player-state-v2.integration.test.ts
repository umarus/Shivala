import { BETS_API_ADDITION_EXAMPLES, BETS_INTERNAL_API_ADDITIONS, playerStateResponseSchemaV2 } from '@shivala/protocol/multi-operator';
import type { FastifyInstance } from 'fastify';
import * as v from 'valibot';
import { afterEach, describe, expect, it } from 'vitest';

import { BETS_GATEWAY_PATHS, BETS_OPS_PATHS, createBetsHttpServer } from './http.js';
import type { InternalAuthKey } from './internal-auth.js';
import { InternalCallVerifier, signInternalCall } from './internal-auth.js';
import { readBetsProcessConfig } from './process-config.js';
import { OperatorNotConfiguredError, BetRequestInvalidError } from './service.js';
import type { TwoOperatorBench } from './testing/two-operators.js';
import { EUR, JANE, JON, XOF, startTwoOperatorBench } from './testing/two-operators.js';

// J6-A3 (D-122) — `playerStateV2` (`/internal/v2/players/state-v2`), on a real PostgreSQL with
// the two demonstration operators, and over a real HTTP server with the keys of the gateway as
// the process reads them.

const PATH = BETS_INTERNAL_API_ADDITIONS.playerStateV2.path;
const EUR_LIMITS = { currency: 'EUR', minBet: 1, maxBet: 15_000, maxPayoutPerBet: 750_000 } as const;

describe('J6-A3 — playerState v2: the bets, the room, the limits of the operator and the state of the game, from the database', () => {
  let bench: TwoOperatorBench;
  const servers: FastifyInstance[] = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.close()));
    await bench.close();
  });

  const roundState = async (roundId: string, state: string): Promise<void> => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      await bench.h.engine.drain();
      const { rows } = await bench.h.pool.query<{ state: string }>(`SELECT state FROM rounds WHERE id = $1`, [roundId]);
      if (rows[0]?.state === state) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`round ${roundId} never reached ${state}`);
  };

  it('the fields of v1, the room of the operator, ITS limits in its minor units, and the state of the game at its three levels', async () => {
    bench = await startTwoOperatorBench();
    const { h, request, accepted } = bench;
    const roundId = await h.engine.openRound();
    const bet = accepted(await h.service.placeBetV2(request(EUR, JANE, roundId, 1_234)));
    accepted(await h.service.placeBetV2(request(XOF, JON, roundId, 10_000)));

    const jane = v.parse(playerStateResponseSchemaV2, await h.service.playerStateWithGame({ operatorId: EUR, playerId: JANE }));
    expect(jane).toEqual({
      ...(await h.service.playerStateV2({ operatorId: EUR, playerId: JANE })),
      roomId: 'main',
      operatorConfig: EUR_LIMITS,
      gameState: { room: 'OPEN', operator: 'ACTIVE', player: 'ACTIVE' },
    });
    expect(jane.bets).toMatchObject([{ betId: bet, currency: 'EUR', amount: 1_234 }]);
    // Jon of demo-xof: his operator's limits, in francs; never those of demo-eur.
    const jon = await h.service.playerStateWithGame({ operatorId: XOF, playerId: JON });
    expect(jon).toMatchObject({ currency: 'XOF', roomId: 'main', operatorConfig: { currency: 'XOF' }, bets: [{ amount: 10_000, currency: 'XOF' }] });
    expect(jon.operatorConfig).not.toEqual(EUR_LIMITS);
    // Jane is not a player of demo-xof: no bet there, the limits of demo-xof.
    expect(await h.service.playerStateWithGame({ operatorId: XOF, playerId: JANE })).toMatchObject({ bets: [], operatorConfig: jon.operatorConfig });
  });

  it('limits: those of the round in BETTING (in force when it opened); between rounds, those in force now (D-030)', async () => {
    bench = await startTwoOperatorBench();
    const { h } = bench;
    const roundId = await h.engine.openRound();
    await roundState(roundId, 'BETTING');
    // minBet is not under notice: a change may enter into force at once, here during betting.
    await h.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by, operator_id) VALUES ('minBet', '5', clock_timestamp(), 'test J6-A3', $1)`, [EUR]);
    const state = () => h.service.playerStateWithGame({ operatorId: EUR, playerId: JANE });
    // The bet placed now is judged with the limits of the round: minBet 1 still.
    expect((await state()).operatorConfig).toEqual(EUR_LIMITS);
    await h.engine.startRound();
    await roundState(roundId, 'RUNNING');
    // No round takes bets: the next one opens with minBet 5.
    expect((await state()).operatorConfig).toEqual({ ...EUR_LIMITS, minBet: 5 });
  });

  it('gameState: the paused room (as the engine publishes it), the suspended operator, the blocked player; never the reason', async () => {
    bench = await startTwoOperatorBench();
    const { h } = bench;
    // A round takes bets: the legacy operator (demo-xof) has its limits from it on this bench.
    await h.engine.openRound();
    await h.pool.query(`INSERT INTO game_state_events (operator_id, event, reason, user_id, request_id) VALUES ($1, 'OPERATOR_SUSPENDED', 'reason J6-A3', 'staff-1', 'suspend-eur')`, [EUR]);
    await h.pool.query(`INSERT INTO player_blocks (operator_id, player_id, blocked, reason, user_id, request_id) VALUES ($1, $2, true, 'reason J6-A3', 'staff-1', 'block-jane')`, [EUR, JANE]);
    const eur = await h.service.playerStateWithGame({ operatorId: EUR, playerId: JANE });
    expect(eur.gameState).toEqual({ room: 'OPEN', operator: 'SUSPENDED', player: 'EXCLUDED' });
    expect(JSON.stringify(eur)).not.toContain('reason J6-A3');
    expect(JSON.stringify(eur)).not.toContain('staff-1');
    // The block is of demo-eur only; the suspension too.
    expect((await h.service.playerStateWithGame({ operatorId: XOF, playerId: JANE })).gameState).toEqual({ room: 'OPEN', operator: 'ACTIVE', player: 'ACTIVE' });
    for (const room of ['PAUSE_REQUESTED', 'PAUSED'] as const) {
      const paused = h.newService({ roomPlayState: () => Promise.resolve(room) });
      expect((await paused.playerStateWithGame({ operatorId: XOF, playerId: JON })).gameState).toEqual({ room, operator: 'ACTIVE', player: 'ACTIVE' });
    }
  });

  it('an unknown operator is refused (400); an operator created but not yet configured has no limit: 503, never invented limits', async () => {
    bench = await startTwoOperatorBench();
    const { h } = bench;
    // Between rounds, demo-xof (legacy) has no row of its own on this bench: no limit, no answer.
    await expect(h.service.playerStateWithGame({ operatorId: XOF, playerId: JON })).rejects.toBeInstanceOf(OperatorNotConfiguredError);
    await h.engine.openRound();
    await expect(h.service.playerStateWithGame({ operatorId: 'demo-nobody', playerId: JANE })).rejects.toBeInstanceOf(BetRequestInvalidError);
    await h.pool.query(`INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id, status, demonstration) VALUES ('demo-draft', 'Brouillon', 'DEMONSTRATION - FICTITIOUS', 'SN', 'XOF', 'Africa/Dakar', 'main', 'DRAFT', true)`);
    await expect(h.service.playerStateWithGame({ operatorId: 'demo-draft', playerId: JANE })).rejects.toBeInstanceOf(OperatorNotConfiguredError);
  });

  it('over HTTP with the keys of the gateway as the process reads them: 200 and the contract\'s shape (no more 401); a key of operations is refused; 400 and 503 without detail', async () => {
    bench = await startTwoOperatorBench();
    const { h } = bench;
    const secret = 'fictitious-gateway-secret-0123456789abcdef';
    const opsSecret = 'fictitious-operations-secret-0123456789abc';
    const config = readBetsProcessConfig({
      NODE_ENV: 'development',
      BET360_INTEGRATION_MODE: 'simulated',
      DATABASE_URL: h.serviceDatabaseUrl,
      REDIS_URL: 'redis://127.0.0.1:6379',
      BETS_INTERNAL_AUTH_KEYS: `gateway-1=${secret}`,
      BETS_OPS_AUTH_KEYS: `ops-1=${opsSecret}`,
    });
    const [gateway, ops] = config.internalAuthKeys as [InternalAuthKey, InternalAuthKey];
    expect(gateway.routes).toContain(PATH);
    expect(BETS_GATEWAY_PATHS).toEqual(expect.arrayContaining(Object.values(BETS_INTERNAL_API_ADDITIONS).map((route) => route.path)));
    expect(BETS_OPS_PATHS).not.toContain(PATH);

    const server = createBetsHttpServer(h.service, { auth: new InternalCallVerifier({ keys: config.internalAuthKeys }) });
    servers.push(server);
    const url = await server.listen({ host: '127.0.0.1', port: 0 });
    const post = async (key: InternalAuthKey, body: unknown) => {
      const bytes = new TextEncoder().encode(JSON.stringify(body));
      const response = await fetch(`${url}${PATH}`, { method: 'POST', headers: signInternalCall({ keyId: key.keyId, secret: key.secret, method: 'POST', target: PATH, body: bytes }), body: bytes });
      return { status: response.status, body: (await response.json()) as unknown };
    };

    const answered = await post(gateway, BETS_API_ADDITION_EXAMPLES.playerStateV2.request);
    expect(answered.status).toBe(200);
    expect(v.parse(playerStateResponseSchemaV2, answered.body)).toMatchObject({ operatorId: EUR, playerId: BETS_API_ADDITION_EXAMPLES.playerStateV2.request.playerId, roomId: 'main', operatorConfig: EUR_LIMITS, gameState: { room: 'OPEN', operator: 'ACTIVE', player: 'ACTIVE' } });
    expect(await post(ops, BETS_API_ADDITION_EXAMPLES.playerStateV2.request)).toEqual({ status: 401, body: { error: 'UNAUTHENTICATED' } });
    expect(await post(gateway, { operatorId: 'demo-nobody', playerId: JANE })).toEqual({ status: 400, body: { error: 'INVALID_REQUEST' } });
    expect((await post(gateway, { operatorId: EUR })).status).toBe(400);
    await h.pool.query(`INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id, status, demonstration) VALUES ('demo-draft', 'Brouillon', 'DEMONSTRATION - FICTITIOUS', 'SN', 'XOF', 'Africa/Dakar', 'main', 'DRAFT', true)`);
    expect(await post(gateway, { operatorId: 'demo-draft', playerId: JANE })).toEqual({ status: 503, body: { error: 'OUTCOME_UNKNOWN' } });
  });
});
