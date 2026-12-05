import { protocolV8 } from '@shivala/protocol';
import type { PlayerRef } from '@shivala/protocol';
import type { DrawParameterScheduleResponseV2, PlayerStateResponseV2 } from '@shivala/protocol/multi-operator';
import { afterEach, describe, expect, it } from 'vitest';

import type { BetsCallResult } from './bets-client.js';
import type { TestClientV8, TestGateway } from './testing/doubles.js';
import { FakeBetsV2, FakeWallet, XOF_OPERATOR, connectV8, freshToken, startTestGateway, testOperators } from './testing/doubles.js';

// J6-A3 (D-122) — the gateway reads `playerStateV2` (limits of the operator and state of the
// game, durable in the bets service) and `drawParameterScheduleV2` (limits in force) when the
// bets service serves them; a `NOT_SERVED` (its 404) puts it back on the routes of J6-Y1, once.

const open: TestGateway[] = [];
const clients: TestClientV8[] = [];
afterEach(async () => {
  for (const each of clients.splice(0)) each.terminate();
  for (const each of open.splice(0)) await each.close();
});

const NOT_SERVED = { ok: false, reason: 'NOT_SERVED' } as const;

class FakeBetsWithV2 extends FakeBetsV2 {
  stateV2: ((player: PlayerRef) => BetsCallResult<PlayerStateResponseV2>) | null = null;
  scheduleV2: ((operatorId: string) => BetsCallResult<DrawParameterScheduleResponseV2>) | null = null;

  playerStateV2(player: PlayerRef): Promise<BetsCallResult<PlayerStateResponseV2>> {
    this.calls.push({ route: 'playerStateV2', body: player });
    return Promise.resolve(this.stateV2 === null ? NOT_SERVED : this.stateV2(player));
  }

  drawParameterScheduleV2(operatorId: string): Promise<BetsCallResult<DrawParameterScheduleResponseV2>> {
    this.calls.push({ route: 'drawParameterScheduleV2', body: { operatorId } });
    return Promise.resolve(this.scheduleV2 === null ? NOT_SERVED : this.scheduleV2(operatorId));
  }
}

async function setUp(bets: FakeBetsWithV2): Promise<TestGateway> {
  const wallet = new FakeWallet();
  const g = await startTestGateway({ wallet, betsApi: bets, operators: testOperators(wallet, []) });
  open.push(g);
  return g;
}

async function sync(g: TestGateway, playerId: string): Promise<protocolV8.StateSyncMessage> {
  const connected = await connectV8(g.url, XOF_OPERATOR, freshToken({ playerId, sessionId: `sim-session-${playerId}` }));
  clients.push(connected.client);
  return connected.sync;
}

describe('J6-A3 — playerState v2 and drawParameterSchedule v2 of the bets service', () => {
  it('playerStateV2 served: state.sync carries the limits and the state of the operator and the player as the bets service keeps them; the room as the gateway reads it', async () => {
    const bets = new FakeBetsWithV2();
    bets.stateV2 = (player) => ({
      ok: true,
      value: {
        operatorId: player.operatorId,
        playerId: player.playerId,
        currency: 'XOF',
        bets: [],
        balance: null,
        roomId: 'main',
        operatorConfig: { currency: 'XOF', minBet: 200, maxBet: 80_000, maxPayoutPerBet: 4_000_000 },
        gameState: { room: 'PAUSED', operator: 'SUSPENDED', player: 'ACTIVE' },
      },
    });
    const g = await setUp(bets);
    const message = await sync(g, 'p-v2');
    expect(message.operatorConfig).toEqual({ currency: 'XOF', minBet: 200, maxBet: 80_000, maxPayoutPerBet: 4_000_000 });
    expect(message.gameState).toEqual({ room: 'OPEN', operator: 'SUSPENDED', player: 'ACTIVE' });
    expect(bets.calls.map((call) => call.route)).not.toContain('playerState');
  });

  it('not served: back to playerState, the schedule v2 refreshing maxBet and maxPayoutPerBet; each missing route asked once only', async () => {
    const bets = new FakeBetsWithV2();
    bets.scheduleV2 = (operatorId) => ({
      ok: true,
      value: {
        asOfMs: Date.now(),
        roomId: 'main',
        operatorId,
        currency: 'XOF',
        current: { houseEdgeBps: 300, maxMultiplierCents: 100_000 },
        currentLimits: { maxBet: 90_000, maxPayoutPerBet: 4_500_000, maxRoundExposure: 50_000_000 },
        changes: [],
      },
    });
    const g = await setUp(bets);
    const first = await sync(g, 'p-1');
    expect(first.operatorConfig).toEqual({ currency: 'XOF', minBet: 100, maxBet: 90_000, maxPayoutPerBet: 4_500_000 });
    expect(first.gameState).toEqual(protocolV8.GAME_STATE_OPEN);
    bets.scheduleV2 = null;
    await sync(g, 'p-2');
    await sync(g, 'p-3');
    const routes = bets.calls.map((call) => call.route);
    expect(routes.filter((route) => route === 'playerStateV2')).toHaveLength(1);
    expect(routes.filter((route) => route === 'playerState')).toHaveLength(3);
    // Served at the first sync, NOT_SERVED at the second, not asked at the third.
    expect(routes.filter((route) => route === 'drawParameterScheduleV2')).toHaveLength(2);
    expect(g.log.of('bets_route_not_served').map((line) => line['route'])).toEqual(['playerStateV2', 'drawParameterScheduleV2']);
  });

  it('a refusal of playerStateV2 other than NOT_SERVED (a key not yet allowed on it: 401) falls back for that call, and asks again the next time', async () => {
    const bets = new FakeBetsWithV2();
    bets.stateV2 = () => ({ ok: false, reason: 'HTTP_ERROR' });
    const g = await setUp(bets);
    await sync(g, 'p-a');
    await sync(g, 'p-b');
    const routes = bets.calls.map((call) => call.route);
    expect(routes.filter((route) => route === 'playerStateV2')).toHaveLength(2);
    expect(routes.filter((route) => route === 'playerState')).toHaveLength(2);
  });
});
