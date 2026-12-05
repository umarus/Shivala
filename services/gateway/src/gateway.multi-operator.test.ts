import { ROUND_SNAPSHOT_EXAMPLES, SERVER_MESSAGE_EXAMPLES, TEST_OPERATOR_GAME_CONFIGS, WS_CLOSE_CODES, protocolV8, toOperatorPublicConfig, validate } from '@shivala/protocol';
import { ROOM_PLAY_STATE_EXAMPLE, ROUND_SNAPSHOT_EXAMPLES as ROOM_SNAPSHOTS, gatewayCashoutRequestedSchema } from '@shivala/protocol/multi-operator';
import { afterEach, describe, expect, it } from 'vitest';

import type { TestClient, TestGateway } from './testing/doubles.js';
import {
  EUR_OPERATOR,
  FakeBetsV2,
  FakeWallet,
  JON,
  TableVerifier,
  TestClientV8,
  XOF_OPERATOR,
  connectPlayer,
  connectV8,
  eventually,
  freshToken,
  pause,
  startTestGateway,
  testOperators,
  tokenSession,
} from './testing/doubles.js';
import { MemoryHub } from './testing/memory.js';

// J6-Y1 — the multi-operator gateway, seen from WebSocket clients of version 8 (and 7): a player
// is (operator, identifier); each receives the currency, the limits and the state of HIS
// operator; the feed is common, with the currency of each amount; a suspension reaches the
// players of its operator only. Services are doubles: `FakeBetsV2` is the multi-operator bets
// service (J6-M3), `TableVerifier` the tokens of `demo-eur`.

const open: TestGateway[] = [];
const clients: (TestClient | TestClientV8)[] = [];
const all = (message: unknown) => ({ audience: { kind: 'ALL' }, message });
const toOperator = (operatorId: string, message: unknown) => ({ audience: { kind: 'OPERATOR', operatorId }, message });
const toPlayer = (operatorId: string, playerId: string, message: unknown) => ({ audience: { kind: 'PLAYER', operatorId, playerId }, message });

afterEach(async () => {
  for (const each of clients.splice(0)) each.terminate();
  for (const each of open.splice(0)) await each.close();
});

interface TwoOperators {
  readonly g: TestGateway;
  readonly bets: FakeBetsV2;
  readonly eurVerifier: TableVerifier;
  readonly eurWallet: FakeWallet;
}

/** A gateway serving `demo-xof` (simulated tokens) and `demo-eur` (a table of tokens), on the multi-operator bets API. */
async function twoOperators(options: { readonly hub?: MemoryHub; readonly gatewayId?: string } = {}): Promise<TwoOperators> {
  const bets = new FakeBetsV2();
  const eurVerifier = new TableVerifier();
  const eurWallet = new FakeWallet();
  eurWallet.balance = 500_000;
  const wallet = new FakeWallet();
  const g = await startTestGateway({ ...options, wallet, betsApi: bets, operators: testOperators(wallet, [], { eur: { wallet: eurWallet, verifier: eurVerifier } }) });
  open.push(g);
  return { g, bets, eurVerifier, eurWallet };
}

/** A version 8 player of `operatorId` with identifier `playerId`, connected and synchronised. */
async function v8Player(setup: TwoOperators, operatorId: string, playerId: string, issuedAtMs = Date.now()): Promise<{ readonly client: TestClientV8; readonly sync: protocolV8.StateSyncMessage }> {
  let token: string;
  if (operatorId === EUR_OPERATOR) {
    token = `eur-token-${playerId}-${String(issuedAtMs)}`;
    setup.eurVerifier.sessions.set(token, tokenSession(playerId, 'EUR', {}, issuedAtMs));
  } else {
    token = freshToken({ playerId, sessionId: `sim-session-${playerId}` }, issuedAtMs);
  }
  const connected = await connectV8(setup.g.url, operatorId, token);
  clients.push(connected.client);
  await connected.client.next('history.rounds');
  return connected;
}

describe('version 8: a session of an operator, its currency, its limits, its state', () => {
  it('a player of demo-eur receives the currency EUR, its exponent 2 and the limits of demo-eur IN CENTS, never those of demo-xof; a player of demo-xof the reverse', async () => {
    const setup = await twoOperators();
    setup.bets.balances.set(`${EUR_OPERATOR}/12345`, 498_766);
    const eur = await v8Player(setup, EUR_OPERATOR, '12345');
    const xof = await v8Player(setup, XOF_OPERATOR, '12345');
    expect(eur.sync).toMatchObject({ protocolVersion: 8, currency: 'EUR', currencyExponent: 2, operatorConfig: toOperatorPublicConfig(TEST_OPERATOR_GAME_CONFIGS['demo-eur']), gameState: protocolV8.GAME_STATE_OPEN });
    expect(eur.sync.operatorConfig).toEqual({ currency: 'EUR', minBet: 10, maxBet: 15_000, maxPayoutPerBet: 750_000 });
    expect(xof.sync).toMatchObject({ currency: 'XOF', currencyExponent: 0, operatorConfig: { currency: 'XOF', minBet: 100, maxBet: 100_000, maxPayoutPerBet: 5_000_000 } });
    // The balance of the first state.sync is read at the wallet OF THE PLAYER'S OPERATOR (D-073).
    expect(eur.sync.balance).toBe(500_000);
    expect(setup.eurWallet.balanceReads).toEqual(['12345']);
    expect(setup.g.wallet.balanceReads).toEqual(['12345']);
    // The bets service was asked for each player with HIS operator.
    expect(setup.bets.calls.filter((call) => call.route === 'playerState').map((call) => call.body)).toEqual([
      { operatorId: EUR_OPERATOR, playerId: '12345' },
      { operatorId: XOF_OPERATOR, playerId: '12345' },
    ]);
    // state.request: the same configuration, from the bets service (no wallet), still the operator's own.
    eur.client.send({ type: 'state.request' });
    const again = await eur.client.next('state.sync');
    expect(again).toMatchObject({ currency: 'EUR', operatorConfig: { maxBet: 15_000 }, balance: 498_766 });
    expect(eur.client.invalid).toEqual([]);
  });

  it('TWO PLAYERS 12345 of demo-xof and demo-eur connected at once do not evict each other; a second connection of ONE of them evicts that one only', async () => {
    const hub = new MemoryHub();
    const setupA = await twoOperators({ hub, gatewayId: 'gw-a' });
    const setupB = await twoOperators({ hub, gatewayId: 'gw-b' });
    const xof = await v8Player(setupA, XOF_OPERATOR, '12345', Date.now() - 2_000);
    const eur = await v8Player(setupB, EUR_OPERATOR, '12345', Date.now() - 2_000);
    await pause(250);
    expect(xof.client.closeCode).toBeNull();
    expect(eur.client.closeCode).toBeNull();
    expect([...hub.holders.keys()].sort()).toEqual([`${EUR_OPERATOR}/12345`, `${XOF_OPERATOR}/12345`]);
    expect(hub.holderOf({ operatorId: EUR_OPERATOR, playerId: '12345' })?.holder).toMatchObject({ operatorId: EUR_OPERATOR, playerId: '12345', gatewayId: 'gw-b' });
    // The same player of demo-eur connects again, on the OTHER gateway: only the demo-eur session goes.
    const eurAgain = await v8Player(setupA, EUR_OPERATOR, '12345');
    expect(await eur.client.closed()).toBe(WS_CLOSE_CODES.sessionReplaced);
    await pause(250);
    expect(xof.client.closeCode).toBeNull();
    expect(eurAgain.client.closeCode).toBeNull();
    expect(setupA.g.gateway.measures().sessionsByOperator).toEqual({ [XOF_OPERATOR]: 1, [EUR_OPERATOR]: 1 });
    expect(setupB.g.gateway.measures().sessionsByOperator).toEqual({});
  });

  it('a version 7 client (the game client until J6-I7) is a player of the default operator, in XOF, and reads version 7 only', async () => {
    const setup = await twoOperators();
    const old = await connectPlayer(setup.g.url, JON);
    clients.push(old);
    const sync = old.received[0];
    expect(sync).toMatchObject({ type: 'state.sync', protocolVersion: 7, balance: 5_000_000 });
    expect(Object.keys(sync ?? {})).not.toContain('currency');
    expect(setup.bets.calls.find((call) => call.route === 'playerState')?.body).toEqual({ operatorId: XOF_OPERATOR, playerId: JON });
    expect(setup.g.gateway.measures().sessionsByVersion).toEqual({ '7': 1 });
  });

  it('refuses, as every refusal (UNAUTHENTICATED, 4002): an unknown operator, a token of another currency than the operator, a malformed version 8 frame; the token reached no other operator', async () => {
    const setup = await twoOperators();
    const attempt = async (frame: unknown): Promise<TestClientV8> => {
      const client = new TestClientV8(setup.g.url);
      clients.push(client);
      await client.opened();
      client.send(frame);
      expect(await client.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
      expect(client.received).toEqual([{ type: 'error', code: 'UNAUTHENTICATED', requestId: null }]);
      return client;
    };
    await attempt({ type: 'session.open', protocolVersion: 8, operatorId: 'tiers-inconnu', credential: { kind: 'TOKEN', token: 'whatever-token-0001' } });
    setup.eurVerifier.sessions.set('eur-token-in-xof', tokenSession('p-9', 'XOF'));
    await attempt({ type: 'session.open', protocolVersion: 8, operatorId: EUR_OPERATOR, credential: { kind: 'TOKEN', token: 'eur-token-in-xof' } });
    await attempt({ type: 'session.open', protocolVersion: 8, operatorId: EUR_OPERATOR, credential: { kind: 'TICKET', ticket: 'not-a-ticket' } });
    await attempt({ type: 'session.open', protocolVersion: 8, credential: { kind: 'TOKEN', token: 'eur-token-in-xof' } });
    expect(setup.g.log.of('session_refused').map((line) => line['reason'])).toEqual(['OPERATOR_UNKNOWN', 'CURRENCY_MISMATCH', 'TOKEN_MALFORMED', 'TOKEN_MALFORMED']);
    // The token presented for demo-eur went to the verifier of demo-eur only.
    expect(setup.g.wallet.validated).toEqual([]);
    expect(setup.g.log.text()).not.toContain('eur-token-in-xof');
  });
});

describe('version 8: the suspension of an operator, the exclusion of a player, the pause of the room (D-107)', () => {
  it('SUSPENSION OF demo-xof: its players receive game.state, those of demo-eur nothing; a bet of demo-xof is refused GAME_SUSPENDED without reaching the bets service, a bet of demo-eur goes through', async () => {
    const setup = await twoOperators();
    setup.g.hub.snapshot = JSON.stringify(ROUND_SNAPSHOT_EXAMPLES.BETTING);
    const xof = await v8Player(setup, XOF_OPERATOR, '12345');
    const eur = await v8Player(setup, EUR_OPERATOR, '12345');
    const suspended = { type: 'game.state', scope: 'OPERATOR', state: 'SUSPENDED', sinceMs: Date.now() };
    setup.g.hub.publishRoom(toOperator(XOF_OPERATOR, suspended));
    expect(await xof.client.next('game.state')).toEqual(suspended);
    await pause(100);
    expect(eur.client.types()).not.toContain('game.state');

    const bet = (client: TestClientV8, requestId: string): void => {
      client.send({ type: 'bet.place', roundId: ROUND_SNAPSHOT_EXAMPLES.BETTING.roundId, slot: 1, amount: 1_234, autoCashout: null, requestId });
    };
    bet(xof.client, 'req-xof-suspended');
    expect(await xof.client.next('bet.rejected')).toMatchObject({ requestId: 'req-xof-suspended', code: 'GAME_SUSPENDED', betId: null });
    bet(eur.client, 'req-eur-active');
    expect(await eur.client.next('bet.accepted')).toMatchObject({ requestId: 'req-eur-active', amount: 1_234 });
    expect(setup.bets.calls.filter((call) => call.route === 'placeBet').map((call) => call.body)).toEqual([
      { requestId: 'req-eur-active', operatorId: EUR_OPERATOR, playerId: '12345', roundId: ROUND_SNAPSHOT_EXAMPLES.BETTING.roundId, slot: 1, currency: 'EUR', amount: 1_234, autoCashoutCents: null },
    ]);
    // state.sync says it too; and the end of the suspension.
    xof.client.send({ type: 'state.request' });
    expect((await xof.client.next('state.sync')).gameState).toEqual({ room: 'OPEN', operator: 'SUSPENDED', player: 'ACTIVE' });
    setup.g.hub.publishRoom(toOperator(XOF_OPERATOR, { ...suspended, state: 'ACTIVE' }));
    await xof.client.next('game.state');
    bet(xof.client, 'req-xof-active-again');
    expect(await xof.client.next('bet.accepted')).toMatchObject({ requestId: 'req-xof-active-again' });
  });

  it('a version 7 client of the suspended operator receives no game.state (version 7 has none) and its refused bet reads SERVICE_UNAVAILABLE', async () => {
    const setup = await twoOperators();
    setup.g.hub.snapshot = JSON.stringify(ROUND_SNAPSHOT_EXAMPLES.BETTING);
    const old = await connectPlayer(setup.g.url, JON);
    clients.push(old);
    await old.next('history.rounds');
    setup.g.hub.publishRoom(toOperator(XOF_OPERATOR, { type: 'game.state', scope: 'OPERATOR', state: 'SUSPENDED', sinceMs: Date.now() }));
    await eventually('the suspension is known', () => setup.g.log.of('game_state_forwarded').length === 1);
    old.send({ type: 'bet.place', roundId: ROUND_SNAPSHOT_EXAMPLES.BETTING.roundId, slot: 1, amount: 1_000, autoCashout: null, requestId: 'req-old-client' });
    expect(await old.next('bet.rejected')).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(old.types()).not.toContain('game.state');
    expect(old.invalid).toEqual([]);
  });

  it('EXCLUSION of one player: he alone receives it, and his new bets are refused PLAYER_EXCLUDED; his namesake at the other operator bets', async () => {
    const setup = await twoOperators();
    setup.g.hub.snapshot = JSON.stringify(ROUND_SNAPSHOT_EXAMPLES.BETTING);
    const xof = await v8Player(setup, XOF_OPERATOR, '12345');
    const eur = await v8Player(setup, EUR_OPERATOR, '12345');
    setup.g.hub.publishRoom(toPlayer(EUR_OPERATOR, '12345', { type: 'game.state', scope: 'PLAYER', state: 'EXCLUDED', sinceMs: Date.now() }));
    await eur.client.next('game.state');
    await pause(80);
    expect(xof.client.types()).not.toContain('game.state');
    eur.client.send({ type: 'bet.place', roundId: ROUND_SNAPSHOT_EXAMPLES.BETTING.roundId, slot: 2, amount: 10, autoCashout: null, requestId: 'req-excluded' });
    expect(await eur.client.next('bet.rejected')).toMatchObject({ code: 'PLAYER_EXCLUDED' });
    xof.client.send({ type: 'bet.place', roundId: ROUND_SNAPSHOT_EXAMPLES.BETTING.roundId, slot: 2, amount: 100, autoCashout: null, requestId: 'req-namesake' });
    expect(await xof.client.next('bet.accepted')).toMatchObject({ requestId: 'req-namesake' });
  });

  it('a game.state whose audience does not match its scope (a suspension sent to everyone) is dropped and logged, never forwarded', async () => {
    const setup = await twoOperators();
    const xof = await v8Player(setup, XOF_OPERATOR, 'p-1');
    setup.g.hub.publishRoom(all({ type: 'game.state', scope: 'OPERATOR', state: 'SUSPENDED', sinceMs: Date.now() }));
    await eventually('the envelope is refused', () => setup.g.log.of('broadcast_invalid').length === 1);
    expect(xof.client.types()).not.toContain('game.state');
  });

  it('the pause of the room: game.state to everyone, and state.sync reads the state the engine wrote in Redis', async () => {
    const setup = await twoOperators();
    const eur = await v8Player(setup, EUR_OPERATOR, 'p-2');
    setup.g.hub.publishRoom(all({ type: 'game.state', scope: 'ROOM', state: 'PAUSE_REQUESTED', sinceMs: Date.now() }));
    expect(await eur.client.next('game.state')).toMatchObject({ scope: 'ROOM', state: 'PAUSE_REQUESTED' });
    setup.g.hub.roomPlayState = JSON.stringify({ ...ROOM_PLAY_STATE_EXAMPLE, state: 'PAUSED' });
    eur.client.send({ type: 'state.request' });
    expect((await eur.client.next('state.sync')).gameState).toEqual({ room: 'PAUSED', operator: 'ACTIVE', player: 'ACTIVE' });
  });
});

describe('version 8: the common feed of the room, and the two generations of the engine', () => {
  it('the feed carries the currency of each amount: a version 8 client sees francs and cents; a version 7 client sees the francs only, without currency', async () => {
    const setup = await twoOperators();
    const eur = await v8Player(setup, EUR_OPERATOR, 'p-3');
    const old = await connectPlayer(setup.g.url, JON);
    clients.push(old);
    await old.next('history.rounds');
    const inCents = protocolV8.SERVER_MESSAGE_EXAMPLES['feed.cashout'];
    const inFrancs = protocolV8.SERVER_MESSAGE_EXAMPLES['feed.bet'];
    setup.g.hub.publishRoom(all(inCents));
    setup.g.hub.publishRoom(all(inFrancs));
    expect(await eur.client.next('feed.cashout')).toEqual(inCents);
    expect(await eur.client.next('feed.bet')).toEqual(inFrancs);
    const { currency: _currency, ...francsV7 } = inFrancs;
    expect(await old.next('feed.bet')).toEqual(francsV7);
    await pause(80);
    expect(old.types()).not.toContain('feed.cashout');
    expect(old.invalid).toEqual([]);
  });

  it('SINGLE-OPERATOR ENGINE (before J6-K1): its round.betting reaches a version 8 client with the room configuration only, and a version 7 client unchanged; its feed in francs gets its currency', async () => {
    const setup = await twoOperators();
    const eur = await v8Player(setup, EUR_OPERATOR, 'p-4');
    const old = await connectPlayer(setup.g.url, JON);
    clients.push(old);
    await old.next('history.rounds');
    setup.g.hub.publish(all(SERVER_MESSAGE_EXAMPLES['round.betting']));
    setup.g.hub.publish(all(SERVER_MESSAGE_EXAMPLES['feed.bet']));
    const betting = await eur.client.next('round.betting');
    expect(betting.publicConfig).toEqual({ growthRatePerMs: SERVER_MESSAGE_EXAMPLES['round.betting'].publicConfig.growthRatePerMs });
    expect(await eur.client.next('feed.bet')).toEqual({ ...SERVER_MESSAGE_EXAMPLES['feed.bet'], currency: 'XOF' });
    expect(await old.next('round.betting')).toEqual(SERVER_MESSAGE_EXAMPLES['round.betting']);
    expect(await old.next('feed.bet')).toEqual(SERVER_MESSAGE_EXAMPLES['feed.bet']);
  });

  it('MULTI-OPERATOR ENGINE (J6-K1): the room snapshot is read first, and a cashout goes to the commands stream of the room with the operator of the player', async () => {
    const setup = await twoOperators();
    setup.g.hub.roomSnapshot = JSON.stringify(ROOM_SNAPSHOTS.RUNNING);
    setup.g.hub.snapshot = JSON.stringify(ROUND_SNAPSHOT_EXAMPLES.BETTING);
    const eur = await v8Player(setup, EUR_OPERATOR, 'p-5');
    expect(eur.sync.round).toMatchObject({ state: 'RUNNING', roundId: ROOM_SNAPSHOTS.RUNNING.roundId, publicConfig: ROOM_SNAPSHOTS.RUNNING.publicConfig });
    eur.client.send({ type: 'bet.cashout', betId: 'bet-eur-1', requestId: 'req-cashout-eur' });
    await eventually('the command is written', () => setup.g.hub.roomCommands.length === 1);
    const command = validate(gatewayCashoutRequestedSchema, JSON.parse(setup.g.hub.roomCommands[0] ?? ''));
    expect(command.ok && command.value).toMatchObject({ roomId: 'main', operatorId: EUR_OPERATOR, playerId: 'p-5', betId: 'bet-eur-1', requestId: 'req-cashout-eur' });
    expect(setup.g.hub.commands).toEqual([]);
  });

  it('with the single-operator engine, a cashout of another operator than the default one cannot be written: SERVICE_UNAVAILABLE, nothing in any stream', async () => {
    const setup = await twoOperators();
    setup.g.hub.snapshot = JSON.stringify(ROUND_SNAPSHOT_EXAMPLES.RUNNING);
    const eur = await v8Player(setup, EUR_OPERATOR, 'p-6');
    eur.client.send({ type: 'bet.cashout', betId: 'bet-eur-2', requestId: 'req-cashout-legacy' });
    expect(await eur.client.next('error')).toEqual({ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: 'req-cashout-legacy' });
    expect(setup.g.hub.commands).toEqual([]);
    expect(setup.g.hub.roomCommands).toEqual([]);
  });

  it('an answer of the bets service in another currency than the session is never relayed (routing mistake between operators)', async () => {
    const setup = await twoOperators();
    setup.g.hub.snapshot = JSON.stringify(ROUND_SNAPSHOT_EXAMPLES.BETTING);
    const eur = await v8Player(setup, EUR_OPERATOR, 'p-7');
    setup.bets.onPlace = (request) => ({ ok: true, value: { outcome: 'ACCEPTED', bet: { betId: 'b-1', roundId: request.roundId, slot: request.slot, currency: 'XOF', amount: request.amount, autoCashoutCents: null, status: 'ACTIVE', cashoutMultiplierCents: null, payout: null }, balance: null } });
    eur.client.send({ type: 'bet.place', roundId: ROUND_SNAPSHOT_EXAMPLES.BETTING.roundId, slot: 1, amount: 50, autoCashout: null, requestId: 'req-wrong-currency' });
    expect(await eur.client.next('error')).toEqual({ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: 'req-wrong-currency' });
    setup.bets.onState = (player) => ({ ok: true, value: { operatorId: player.operatorId, playerId: player.playerId, currency: 'XOF', bets: [], balance: null } });
    eur.client.send({ type: 'state.request' });
    expect(await eur.client.next('error')).toEqual({ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: null });
    expect(setup.g.log.of('bets_answer_of_another_operator').map((line) => line['route'])).toEqual(['placeBet', 'playerState']);
  });
});
