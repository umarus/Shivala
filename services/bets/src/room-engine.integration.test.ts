import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { DEMO_OPERATORS_SEED_FILE } from '@shivala/db';
import type { EngineRuntime } from '@shivala/engine';
import { ENGINE_CONSUMER_GROUP, ManualClock, STREAM_PAYLOAD_FIELD as ENGINE_STREAM_PAYLOAD_FIELD, createEngineRuntime, engineRoom } from '@shivala/engine';
import type { SeedChain } from '@shivala/fairness';
import { buildSeedChain, computeCrashPoint, elapsedMsToReach } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import { BETS_CONSUMER_GROUP, deriveTxId, protocolV8 } from '@shivala/protocol';
import type { PlaceBetRequest as MultiOperatorPlaceBetRequest, PlaceBetResponse as MultiOperatorPlaceBetResponse } from '@shivala/protocol/multi-operator';
import { broadcastAudienceSchema, roomPubSubChannels, roomRedisKeys, roomRedisStreams } from '@shivala/protocol/multi-operator';
import { createOperatorWalletCallRecorder, createOperatorWallets } from '@shivala/wallet-connector';
import type { OperatorWalletConfig, OperatorWallets } from '@shivala/wallet-connector';
import { DEMO_OPERATORS, JANE_DOE_EUR_DEMO_ACCOUNT, createSimulatedOperators } from '@shivala/wallet-connector/simulated';
import type { SimulatedOperators } from '@shivala/wallet-connector/simulated';
import { Redis } from 'ioredis';
import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GameConfigService } from './config-service.js';
import { RedisEngineEventReader } from './engine-stream.js';
import { silentLogger } from './ports.js';
import { RoomBetsBroadcaster, RoomBetsEventSink, RoomConfigSnapshotStore, betOwnerFromDatabase, decodeRoomEngineEvent, roomPlayStateReader } from './room-mode.js';
import type { BetsHarness } from './testing/harness.js';
import { TEST_SETTINGS, connectTestEngineRedis, eventually, pause, startBetsHarness } from './testing/harness.js';

// J6-M3 — END TO END WITH TWO OPERATORS AND THE REAL ENGINE OF THE ROOM (validation of the task).
// The REAL engine of J6-K1 in room mode (`engineRoom('main')`: names `shivala:room:main:…`,
// contracts of `@shivala/protocol/multi-operator`), the REAL bets service in room mode
// (`room-mode.ts`), its REAL configuration service publishing the configuration of the room,
// PostgreSQL, and the two simulated operators of contract 1.1 on their own servers: `demo-xof`
// (Jon Do, XOF) and `demo-eur` (Jane Doe, EUR in cents). Nothing stands in for a service; the
// test plays the gateway (it writes `gateway.cashout_requested` with the operator) and drives
// the engine's clock (manual clock).
//
// ISOLATION: the broadcast of the room is redirected to a channel private to the test (Pub/Sub
// is shared by every logical database of the server).

const ROOM = 'main';
const XOF = 'demo-xof';
const EUR = 'demo-eur';
const JON = 'sim-jon-do';
const JANE = JANE_DOE_EUR_DEMO_ACCOUNT.playerId;
const PUBLIC_SALT = 'fictitious-test-salt-room-0001';
const SIMULATION_ENV = Object.freeze({ NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' });
const MARGIN_MS = 0.25;
/** TEST VALUES of the room: short durations, a fast curve (2.00x after 231 ms). */
const ROOM_CONFIG = { bettingDurationMs: 1_200, crashedDurationMs: 150, growthRatePerMs: 0.003, houseEdgeBps: 300, slotsPerPlayer: 2, syncIntervalMs: 200, betIntakeGuardMs: 50, engineFailoverMaxMs: 10_000, maxMultiplierCents: 100_000 };
/** TEST VALUES of demo-xof: its maxBet (12 000 F) is BELOW the maxBet of demo-eur (15 000 cents), as the number of minor units goes. */
const XOF_CONFIG = { currency: '"XOF"', creditAlertAfterMs: 180_000, minBet: 100, maxBet: 12_000, maxPayoutPerBet: 5_000_000, maxRoundExposure: 50_000_000, requestsPerSecondLimit: 10 };

function requireRedisUrl(): string {
  const url = process.env['REDIS_URL'];
  if (url === undefined || url === '') throw new Error('REDIS_URL is not set: run these tests with `npm run test:integration` (CONVENTIONS §8)');
  return url;
}

const crashPointAt = (chain: SeedChain, index: number): number => computeCrashPoint(chain.seedAt(index), PUBLIC_SALT, ROOM_CONFIG.houseEdgeBps, ROOM_CONFIG.maxMultiplierCents, nodeHashProvider);

function findChain(accept: (crashPoints: readonly number[]) => boolean, rounds: number): SeedChain {
  for (let attempt = 0; attempt < 200_000; attempt += 1) {
    const origin = nodeHashProvider.sha256(new TextEncoder().encode(`shivala-bets-room-test:${String(attempt)}`));
    const chain = buildSeedChain(Buffer.from(origin).toString('hex'), 16, { hash: nodeHashProvider });
    if (accept(Array.from({ length: rounds }, (_, index) => crashPointAt(chain, index)))) return chain;
  }
  throw new Error('no fictitious chain matches the scenario');
}

/** The engine's connection, with the broadcast of the room redirected to a channel private to the test. */
function withPrivateBroadcast(redis: Redis, from: string, to: string): Redis {
  const redirect = (args: unknown[]): unknown[] => args.map((arg) => (arg === from ? to : arg));
  return new Proxy(redis, {
    get(target, property) {
      if (property === 'eval' || property === 'evalsha' || property === 'publish') {
        const call = target[property].bind(target) as (...args: unknown[]) => unknown;
        return (...args: unknown[]) => call(...redirect(args));
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

describe('J6-M3 — two operators, XOF and EUR in cents, in the same rounds of the REAL engine of the room `main`', () => {
  let h: BetsHarness;
  let redis: Redis;
  let engineRedis: Redis;
  let subscriber: Redis;
  let reader: RedisEngineEventReader;
  let runtime: EngineRuntime | null;
  let simulated: SimulatedOperators;
  let wallets: OperatorWallets;
  let gameConfig: GameConfigService;
  let channel: string;
  const broadcast: { audience: Record<string, string>; message: { type: string; [key: string]: unknown } }[] = [];

  beforeEach(async () => {
    const url = requireRedisUrl();
    redis = new Redis(url, { maxRetriesPerRequest: 2 });
    redis.on('error', () => undefined);
    await redis.flushdb();
    channel = `shivala-test:bets-room-engine:${randomBytes(6).toString('hex')}`;
    broadcast.length = 0;
    subscriber = new Redis(url);
    subscriber.on('error', () => undefined);
    subscriber.on('message', (_channel: string, raw: string) => {
      broadcast.push(JSON.parse(raw) as (typeof broadcast)[number]);
    });
    await subscriber.subscribe(channel);
    engineRedis = await connectTestEngineRedis(url);
    runtime = null;

    simulated = createSimulatedOperators({ env: SIMULATION_ENV });
    const addresses = await simulated.listen();
    const configs = DEMO_OPERATORS.map(
      (spec): OperatorWalletConfig => ({
        operatorId: spec.operatorId,
        currency: spec.currency,
        active: true,
        baseUrl: addresses.get(spec.operatorId)?.walletBaseUrl ?? '',
        keyId: spec.walletKey.keyId,
        secret: new TextEncoder().encode(spec.walletKey.secret),
        allowInsecureHttp: true,
        timeoutsMs: { sessionValidate: 5_000, balance: 5_000, debit: 1_000, credit: 2_000, rollback: 1_000 },
      }),
    );
    wallets = createOperatorWallets({ operators: configs, observer: createOperatorWalletCallRecorder(), env: SIMULATION_ENV });

    // The harness gives the bench its database; the services of the room are plugged in below.
    let pending: RoomBetsEventSink | null = null;
    h = await startBetsHarness({
      background: false,
      service: { operatorWallets: wallets },
      // The engine answers at each turn of the test only: a loaded machine must not read as an unanswered submission.
      settings: { submissionUnansweredAlertMs: 20_000 },
      events: () => ({ write: (event) => (pending === null ? Promise.reject(new Error('not yet')) : pending.write(event)) }),
    });
    await h.service.stop();
    // The configuration: the room `main`, demo-xof (above), demo-eur (seed of the demonstration, minBet lowered to one cent).
    for (const [key, value] of Object.entries(ROOM_CONFIG)) await h.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by, room_id) VALUES ($1, $2, clock_timestamp(), 'test J6-M3', $3)`, [key, JSON.stringify(value), ROOM]);
    for (const [key, value] of Object.entries(XOF_CONFIG)) await h.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by, operator_id) VALUES ($1, $2, clock_timestamp(), 'test J6-M3', $3)`, [key, typeof value === 'string' ? value : JSON.stringify(value), XOF]);
    await h.pool.query(await readFile(DEMO_OPERATORS_SEED_FILE, 'utf8'));
    await h.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by, operator_id) VALUES ('minBet', '1', clock_timestamp(), 'test J6-M3', $1)`, [EUR]);

    const servicePool = h.newServicePool();
    const events = new RoomBetsEventSink(redis, ROOM, betOwnerFromDatabase(servicePool));
    pending = events;
    const broadcaster = new RoomBetsBroadcaster(redis, ROOM, { channel });
    gameConfig = new GameConfigService({ pool: servicePool, events, snapshots: new RoomConfigSnapshotStore(redis, ROOM), development: true, broadcaster });
    await gameConfig.start();
    const service = h.newService({
      operatorWallets: wallets,
      events,
      broadcaster,
      config: gameConfig,
      roomPlayState: roomPlayStateReader(redis, ROOM),
      maskPlayerName: (playerId) => (playerId === JON ? 'Jon***' : playerId === JANE ? 'Jan***' : null),
      drainEngineEvents: () => reader.drain(),
    });
    h.deliverEngineEventsTo(service);
    service.start();
    reader = new RedisEngineEventReader({
      redis,
      consumer: 'bets-room-it',
      apply: (event) => service.applyEngineEvent(event),
      settings: TEST_SETTINGS,
      alerts: { raise: (alert) => h.alerts.push(alert) },
      logger: silentLogger,
      stream: roomRedisStreams(ROOM).engineEvents,
      decode: decodeRoomEngineEvent(ROOM, (version) => gameConfig.configOfVersion(version) ?? gameConfig.current?.config ?? null),
    });
    await reader.ensureGroup();
    roomService = service;
  });

  let roomService: Awaited<ReturnType<BetsHarness['newService']>>;

  afterEach(async () => {
    await runtime?.stop();
    await reader.stop();
    await h.close();
    wallets.close();
    await simulated.close();
    await redis.flushdb();
    for (const connection of [redis, engineRedis, subscriber]) connection.disconnect();
  });

  it('two operators bet in the same rounds; limits, cents, 1.37x and the target, a voided round, a blocked player, replays; balances to the minor unit', async () => {
    // Round 1 (chain index 1) crashes between 2.00x and 5.00x: the target 2.00x is reached, a bet without cashout is lost.
    const chain = findChain(([, second]) => (second ?? 0) >= 210 && (second ?? 0) <= 500, 2);
    const clock = new ManualClock();
    const engine = await createEngineRuntime({
      redis: withPrivateBroadcast(engineRedis, roomPubSubChannels(ROOM).broadcast, channel),
      engineEpoch: 1,
      seedChain: chain,
      publicSalt: PUBLIC_SALT,
      clock,
      room: engineRoom(ROOM),
    });
    runtime = engine;
    await engine.startManual();

    const turn = async (): Promise<void> => {
      await engine.step();
      await reader.drain();
    };
    const until = async <T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> => {
      for (let i = 0; i < 400; i += 1) {
        await turn();
        const value = await read();
        if (done(value)) return value;
        await pause(5);
      }
      throw new Error(`the two services did not get there; engine: ${JSON.stringify(engine.status)}, stop: ${String(engine.stopReason)}`);
    };
    let count = 0;
    const request = (operatorId: string, playerId: string, roundId: string, amount: number, extra: Partial<MultiOperatorPlaceBetRequest> = {}): MultiOperatorPlaceBetRequest => ({
      requestId: `req-room-${String(++count)}`,
      operatorId,
      playerId,
      roundId,
      slot: 1,
      currency: operatorId === EUR ? 'EUR' : 'XOF',
      amount,
      autoCashoutCents: null,
      ...extra,
    });
    const place = async (requests: readonly MultiOperatorPlaceBetRequest[]): Promise<MultiOperatorPlaceBetResponse[]> => {
      const answers: (MultiOperatorPlaceBetResponse | null)[] = requests.map(() => null);
      const placing = requests.map(async (each, index) => {
        answers[index] = await roomService.placeBetV2(each);
      });
      await until(() => Promise.resolve(answers), (current) => current.every((answer) => answer !== null));
      await Promise.all(placing);
      return answers as MultiOperatorPlaceBetResponse[];
    };
    const idOf = (answer: MultiOperatorPlaceBetResponse | undefined): string => {
      if (answer?.outcome !== 'ACCEPTED') throw new Error(`the bet should have been accepted, got ${JSON.stringify(answer)}`);
      return answer.bet.betId;
    };
    const roundAt = async (chainIndex: number) => (await h.pool.query<{ id: string; state: string; room_id: string }>(`SELECT id, state, room_id FROM rounds WHERE chain_index = $1`, [chainIndex])).rows[0];
    const openRoundAt = async (chainIndex: number): Promise<string> => (await until(() => roundAt(chainIndex), (row) => row?.state === 'BETTING'))?.id ?? '';
    const stateOf = (roundId: string) => async () => (await h.pool.query<{ state: string }>(`SELECT state FROM rounds WHERE id = $1`, [roundId])).rows[0]?.state;
    const balanceOf = (operatorId: string, playerId: string): number | null => simulated.operators.get(operatorId)?.balanceOf(playerId) ?? null;
    const cashoutCommand = (operatorId: string, playerId: string, betId: string, requestId: string) =>
      redis.xadd(roomRedisStreams(ROOM).engineCommands, '*', ENGINE_STREAM_PAYLOAD_FIELD, JSON.stringify({ type: 'gateway.cashout_requested', requestId, playerId, betId, gatewayReceivedAtMs: Date.now(), roomId: ROOM, operatorId }));
    const payoutOf = async (betId: string) => (await h.pool.query<{ status: string; payout: string | null; multiplier: number | null }>(`SELECT status, payout, cashout_multiplier::int AS multiplier FROM bets WHERE id = $1`, [betId])).rows[0];
    const noPendingMovement = () => eventually(async () => (await h.pool.query(`SELECT 1 FROM wallet_tx WHERE status = 'PENDING'`)).rowCount, (rows) => rows === 0, 8_000);

    // The engine started from the configuration of the room the bets service published (D-030 per room).
    expect(JSON.parse((await redis.get(roomRedisKeys(ROOM).roomConfig)) ?? 'null')).toMatchObject({ roomId: ROOM, config: ROOM_CONFIG });

    // ------------------------------------------------ round 0: limits of each operator, then voided
    const round0 = await openRoundAt(0);
    expect((await roundAt(0))?.room_id).toBe(ROOM);
    // 12 001 is above the maxBet of demo-xof (12 000 F) and below the maxBet of demo-eur (15 000 cents).
    const [jonAbove, jonVoided, janeCent, janeUnder] = await place([
      request(XOF, JON, round0, 12_001),
      request(XOF, JON, round0, 3_000),
      request(EUR, JANE, round0, 1), // 0,01 €
      request(EUR, JANE, round0, 12_001, { slot: 2 }), // 120,01 €
    ]);
    expect(jonAbove).toMatchObject({ outcome: 'REJECTED', code: 'AMOUNT_ABOVE_MAX', betId: null });
    const voidedBets = [idOf(jonVoided), idOf(janeCent), idOf(janeUnder)];
    expect(janeCent).toMatchObject({ bet: { currency: 'EUR', amount: 1 } });
    expect(await engine.abortRound()).toBe(true);
    await until(stateOf(round0), (state) => state === 'SETTLED');
    for (const betId of voidedBets) expect(await payoutOf(betId)).toMatchObject({ status: 'REFUNDED' });
    await noPendingMovement();
    expect(balanceOf(XOF, JON)).toBe(5_000_000);
    expect(balanceOf(EUR, JANE)).toBe(500_000);

    // ------------------------------------------------ round 1: the same round for both operators
    const round1 = await openRoundAt(1);
    const janeRequest = request(EUR, JANE, round1, 1_234); // 12,34 €
    const [jonManualAnswer, jonAutoAnswer, janeManualAnswer, janeLostAnswer] = await place([
      request(XOF, JON, round1, 10_000),
      request(XOF, JON, round1, 2_500, { slot: 2, autoCashoutCents: 200 }),
      janeRequest,
      request(EUR, JANE, round1, 500, { slot: 2 }), // 5,00 €
    ]);
    const [jonManual, jonAuto, janeManual, janeLost] = [idOf(jonManualAnswer), idOf(jonAutoAnswer), idOf(janeManualAnswer), idOf(janeLostAnswer)];
    // The engine received each bet with its operator and its currency.
    const placed = (await redis.xrange(roomRedisStreams(ROOM).betsEvents, '-', '+')).map(([, fields]) => JSON.parse(String(fields[1])) as { type: string; betId?: string; operatorId?: string; currency?: string });
    expect(placed.find((event) => event.betId === janeManual)).toMatchObject({ type: 'bets.bet_placed', roomId: ROOM, operatorId: EUR, currency: 'EUR', amount: 1_234 });
    // Jane is blocked by the staff of demo-eur while her bets play: they go to the end and are paid.
    await h.pool.query(`INSERT INTO player_blocks (operator_id, player_id, blocked, reason, user_id, request_id) VALUES ($1, $2, true, 'test J6-M3', 'staff-1', 'block-jane-room')`, [EUR, JANE]);

    clock.advance(ROOM_CONFIG.bettingDurationMs);
    await until(stateOf(round1), (state) => state === 'RUNNING');
    clock.advance(elapsedMsToReach(137, ROOM_CONFIG.growthRatePerMs) + MARGIN_MS);
    await cashoutCommand(XOF, JON, jonManual, 'cashout-jon-137');
    await cashoutCommand(EUR, JANE, janeManual, 'cashout-jane-137');
    // A request that names the wrong operator for Jon's bet is refused by the engine, never decided.
    await cashoutCommand(EUR, JON, jonAuto, 'cashout-wrong-operator');
    await until(async () => [await payoutOf(jonManual), await payoutOf(janeManual)], (rows) => rows.every((row) => row?.status === 'CASHED'));
    clock.advance(elapsedMsToReach(200, ROOM_CONFIG.growthRatePerMs) - elapsedMsToReach(137, ROOM_CONFIG.growthRatePerMs));
    await until(() => payoutOf(jonAuto), (row) => row?.status === 'CASHED');
    clock.advance(elapsedMsToReach(crashPointAt(chain, 1), ROOM_CONFIG.growthRatePerMs) - elapsedMsToReach(200, ROOM_CONFIG.growthRatePerMs) + 1);
    await until(stateOf(round1), (state) => state === 'CRASHED' || state === 'SETTLED');
    clock.advance(ROOM_CONFIG.crashedDurationMs);
    await until(stateOf(round1), (state) => state === 'SETTLED');
    await noPendingMovement();

    expect(await payoutOf(jonManual)).toEqual({ status: 'CASHED', multiplier: 137, payout: '13700' });
    expect(await payoutOf(jonAuto)).toEqual({ status: 'CASHED', multiplier: 200, payout: '5000' });
    // 12,34 € x 1,37 = 16,9058 €: rounded down to the cent, 16,90 €.
    expect(await payoutOf(janeManual)).toEqual({ status: 'CASHED', multiplier: 137, payout: '1690' });
    expect(await payoutOf(janeLost)).toMatchObject({ status: 'LOST', payout: null });

    // ------------------------------------------------ round 2: the blocked player bets no more
    const round2 = await openRoundAt(2);
    expect(await roomService.placeBetV2(request(EUR, JANE, round2, 100))).toMatchObject({ outcome: 'REJECTED', code: 'PLAYER_EXCLUDED', betId: null });
    // A currency that is not the operator's: refused before anything is recorded.
    await expect(roomService.placeBetV2(request(XOF, JON, round2, 1_000, { currency: 'EUR' }))).rejects.toThrow();

    // ------------------------------------------------ replays: no second movement
    const movementsBefore = [...simulated.operators.values()].map((operator) => operator.wallet.ledger.movements().length);
    expect(await roomService.placeBetV2(janeRequest)).toMatchObject({ outcome: 'ACCEPTED', bet: { betId: janeManual } });
    const { rows } = await h.pool.query<{ tx_id: string; bet_id: string; type: string; amount: string; operator_id: string; currency: 'XOF' | 'EUR'; player_id: string; round_id: string }>(
      `SELECT w.tx_id, w.bet_id, w.type, w.amount, w.operator_id, w.currency, b.player_id, b.round_id FROM wallet_tx w JOIN bets b ON b.id = w.bet_id WHERE w.status = 'SUCCEEDED'`,
    );
    for (const row of rows) {
      const common = { playerId: row.player_id, currency: row.currency };
      const movement = { ...common, txId: row.tx_id, roundId: row.round_id, betId: row.bet_id, amount: Number(row.amount) };
      const answer =
        row.type === 'DEBIT'
          ? await wallets.debit(row.operator_id, movement)
          : row.type === 'CREDIT'
            ? await wallets.credit(row.operator_id, movement)
            : await wallets.rollback(row.operator_id, { ...common, txId: row.tx_id, originalTxId: deriveTxId(row.bet_id, 'DEBIT') });
      expect(answer.outcome, row.tx_id).toBe('OK');
    }
    expect([...simulated.operators.values()].map((operator) => operator.wallet.ledger.movements().length)).toEqual(movementsBefore);

    // ------------------------------------------------ the money, to the minor unit, operator by operator
    const fromWalletTx = async (operatorId: string, playerId: string, opening: number): Promise<number> => {
      const found = await h.pool.query<{ type: string; amount: string }>(
        `SELECT w.type, w.amount FROM wallet_tx w JOIN bets b ON b.id = w.bet_id
          WHERE w.operator_id = $1 AND b.player_id = $2 AND w.status = 'SUCCEEDED'
            AND (w.type <> 'ROLLBACK' OR EXISTS (SELECT 1 FROM wallet_tx d WHERE d.tx_id = w.bet_id || ':debit' AND d.status = 'SUCCEEDED'))`,
        [operatorId, playerId],
      );
      return found.rows.reduce((sum, row) => sum + (row.type === 'DEBIT' ? -Number(row.amount) : Number(row.amount)), opening);
    };
    expect(balanceOf(XOF, JON)).toBe(await fromWalletTx(XOF, JON, 5_000_000));
    expect(balanceOf(EUR, JANE)).toBe(await fromWalletTx(EUR, JANE, 500_000));
    // 5 000 000 - 10 000 + 13 700 - 2 500 + 5 000
    expect(balanceOf(XOF, JON)).toBe(5_006_200);
    // 500 000 - 1 234 + 1 690 - 500 = 499 956 cents: 4 999,56 €.
    expect(balanceOf(EUR, JANE)).toBe(499_956);
    expect(simulated.operators.get(XOF)?.wallet.ledger.movements().every((movement) => movement.playerId === JON)).toBe(true);
    expect(simulated.operators.get(EUR)?.wallet.ledger.movements().every((movement) => movement.playerId === JANE)).toBe(true);
    expect((await h.pool.query(`SELECT operator_id, currency FROM round_exposure WHERE round_id = $1 ORDER BY operator_id`, [round1])).rows).toEqual([
      { operator_id: EUR, currency: 'EUR' },
      { operator_id: XOF, currency: 'XOF' },
    ]);

    // ------------------------------------------------ the two services agree
    expect(engine.stopReason).toBeNull();
    await turn();
    expect((await h.pool.query(`SELECT count(*)::int AS n FROM engine_events_applied WHERE anomaly IS NOT NULL`)).rows).toEqual([{ n: 0 }]);
    expect((await h.pool.query(`SELECT count(*)::int AS n FROM engine_event_conflicts`)).rows).toEqual([{ n: 0 }]);
    expect(Number((await h.pool.query<{ last_seq: string }>(`SELECT last_seq FROM engine_event_cursor`)).rows[0]?.last_seq)).toBe(engine.lastWrittenSeq ?? -1);
    expect(Number(((await redis.xpending(roomRedisStreams(ROOM).betsEvents, ENGINE_CONSUMER_GROUP)) as unknown[])[0])).toBe(0);
    expect(Number(((await redis.xpending(roomRedisStreams(ROOM).engineEvents, BETS_CONSUMER_GROUP)) as unknown[])[0])).toBe(0);
    expect(h.alerts.map((alert) => alert.code)).toEqual(['ROUND_VOIDED']);

    // ------------------------------------------------ what the gateways of the room receive (protocol version 8)
    await eventually(() => broadcast.filter((entry) => entry.message.type === 'balance.updated').length, (n) => n >= 6);
    for (const entry of broadcast) {
      expect(protocolV8.parseServerMessage(entry.message).ok, entry.message.type).toBe(true);
      expect(v.is(broadcastAudienceSchema, entry.audience), entry.message.type).toBe(true);
    }
    expect(broadcast.filter((entry) => entry.message.type === 'bet.cashed').map((entry) => [entry.audience, entry.message['payout']])).toEqual(
      expect.arrayContaining([
        [{ kind: 'PLAYER', operatorId: XOF, playerId: JON }, 13_700],
        [{ kind: 'PLAYER', operatorId: EUR, playerId: JANE }, 1_690],
        [{ kind: 'PLAYER', operatorId: XOF, playerId: JON }, 5_000],
      ]),
    );
    // The feed of the room is common to both operators, masked names, each amount with its currency (Q-36, D-117).
    expect(broadcast.filter((entry) => entry.message.type === 'feed.cashout').map((entry) => [entry.audience['kind'], entry.message['player'], entry.message['currency'], entry.message['payout']])).toEqual(
      expect.arrayContaining([
        ['ALL', 'Jon***', 'XOF', 13_700],
        ['ALL', 'Jan***', 'EUR', 1_690],
      ]),
    );
    expect(broadcast.some((entry) => entry.message.type === 'feed.bet' && entry.message['currency'] === 'EUR' && entry.message['amount'] === 1)).toBe(true);
    expect(broadcast.filter((entry) => entry.message.type === 'bet.cashout_rejected').map((entry) => entry.message['requestId'])).toContain('cashout-wrong-operator');
  });

  it('a pause requested on the room refuses new bets (GAME_SUSPENDED) through the state its engine publishes', async () => {
    const chain = findChain(() => true, 1);
    const engine = await createEngineRuntime({ redis: withPrivateBroadcast(engineRedis, roomPubSubChannels(ROOM).broadcast, channel), engineEpoch: 1, seedChain: chain, publicSalt: PUBLIC_SALT, clock: new ManualClock(), room: engineRoom(ROOM) });
    runtime = engine;
    await engine.startManual();
    let roundId = '';
    for (let i = 0; i < 200 && roundId === ''; i += 1) {
      await engine.step();
      await reader.drain();
      roundId = (await h.pool.query<{ id: string }>(`SELECT id FROM rounds WHERE state = 'BETTING'`)).rows[0]?.id ?? '';
    }
    await redis.xadd(
      roomRedisStreams(ROOM).engineCommands,
      '*',
      ENGINE_STREAM_PAYLOAD_FIELD,
      JSON.stringify({ type: 'ops.room_pause_requested', requestId: 'b6a1c7e2-1f0d-4c3b-9a8e-7d6c5b4a3f21', roomId: ROOM, requestedBy: 'u-ops-0001', reason: 'test J6-M3', requestedAtMs: Date.now() }),
    );
    await eventually(async () => {
      await engine.step();
      return redis.get(roomRedisKeys(ROOM).playState);
    }, (raw) => raw !== null && raw.includes('PAUSE_REQUESTED'));
    expect(await roomService.placeBetV2({ requestId: 'req-paused', operatorId: XOF, playerId: JON, roundId, slot: 1, currency: 'XOF', amount: 1_000, autoCashoutCents: null })).toMatchObject({ outcome: 'REJECTED', code: 'GAME_SUSPENDED' });
    expect(balanceOf(XOF)).toBe(5_000_000);
    // The round in progress goes to its end (voided here): the bets service closes it on the bets
    // stream of the room (`bets.round_closed`, roomId, voided), and only then is the room PAUSED.
    expect(await engine.abortRound()).toBe(true);
    await eventually(async () => {
      await engine.step();
      await reader.drain();
      return redis.get(roomRedisKeys(ROOM).playState);
    }, (raw) => raw !== null && raw.includes('"PAUSED"'), 10_000);
    const closures = (await redis.xrange(roomRedisStreams(ROOM).betsEvents, '-', '+')).map(([, fields]) => JSON.parse(String(fields[1])) as { type: string; roomId?: string; roundId?: string; voided?: boolean }).filter((event) => event.type === 'bets.round_closed');
    expect(closures).toEqual([expect.objectContaining({ roomId: ROOM, roundId, voided: true })]);
    expect(await roomService.placeBetV2({ requestId: 'req-paused-2', operatorId: XOF, playerId: JON, roundId, slot: 1, currency: 'XOF', amount: 1_000, autoCashoutCents: null })).toMatchObject({ outcome: 'REJECTED', code: 'GAME_SUSPENDED' });

    function balanceOf(operatorId: string): number | null {
      return simulated.operators.get(operatorId)?.balanceOf(JON) ?? null;
    }
  });
});
