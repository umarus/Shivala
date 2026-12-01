import { randomBytes } from 'node:crypto';

import type { EngineRuntime } from '@shivala/engine';
import { ENGINE_CONSUMER_GROUP, ManualClock, STREAM_PAYLOAD_FIELD as ENGINE_STREAM_PAYLOAD_FIELD, createEngineRuntime } from '@shivala/engine';
import type { SeedChain } from '@shivala/fairness';
import { buildSeedChain, computeCrashPoint, elapsedMsToReach } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import type { GameConfig, GameConfigSnapshot, PlaceBetRequest, PlaceBetResponse } from '@shivala/protocol';
import { BETS_CONSUMER_GROUP, REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS, TEST_GAME_CONFIG, deriveTxId, parseServerMessage, recentRoundsResponseSchema, voidedRoundsResponseSchema } from '@shivala/protocol';
import { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as v from 'valibot';

import { RedisEngineEventReader } from './engine-stream.js';
import { silentLogger } from './ports.js';
import { RedisBetsBroadcaster } from './publications.js';
import { RedisBetsEventSink, STREAM_PAYLOAD_FIELD } from './redis-events.js';
import type { BetsHarness } from './testing/harness.js';
import { TEST_SETTINGS, connectTestEngineRedis, eventually, pause, readBet, readWalletTx, startBetsHarness } from './testing/harness.js';

// FIRST REAL RUN engine <-> bets (PLAN J2-M4, mission of 2026-11-30). The REAL engine of
// J2-K1/K2/K3 (`createEngineRuntime` of `@shivala/engine`: state machine, cashout arbitration,
// Redis adapters, unmodified) and the REAL bets service, talking through Redis only — the three
// durable streams, the consumer groups, the acknowledgements — with PostgreSQL and the
// simulated wallet over HTTP. Nothing here stands in for either service; the test plays the
// two neighbours that do not exist yet: the gateway (it writes `gateway.cashout_requested`)
// and the configuration of J2-M5 (it publishes `REDIS_KEYS.gameConfig` before the engine starts).
//
// ISOLATION. Redis Pub/Sub is shared by every logical database of a server (journal, Koffi,
// J2-K3): an engine that broadcasts on the real channel while another test file counts the
// messages of that channel would break it. The engine's connection is therefore wrapped so
// that the ONE argument naming the broadcast channel is replaced by a channel private to this
// test; nothing else of what the engine sends to Redis is touched.

const PUBLIC_SALT = 'fictitious-test-salt-0001';
const START_BALANCE = 1_000_000;
const ALICE = 'player-alice';
const BRUNO = 'player-bruno';
const CHLOE = 'player-chloe';
/** Past the instant a hundredth is reached, well before the next one: sums of fractional instants must not land just under it. */
const MARGIN_MS = 0.25;

/** Shortened durations (real-time scenario) and a fast curve: 2.00x after 231 ms. Test values only. */
const CONFIG: GameConfig = { ...TEST_GAME_CONFIG, bettingDurationMs: 1_200, crashedDurationMs: 150, growthRatePerMs: 0.003, syncIntervalMs: 200, betIntakeGuardMs: 50 };

function requireRedisUrl(): string {
  const url = process.env['REDIS_URL'];
  if (url === undefined || url === '') throw new Error('REDIS_URL is not set: run these tests with `npm run test:integration` (CONVENTIONS §8)');
  return url;
}

const crashPointAt = (chain: SeedChain, index: number): number => computeCrashPoint(chain.seedAt(index), PUBLIC_SALT, CONFIG.houseEdgeBps, CONFIG.maxMultiplierCents, nodeHashProvider);

/** A chain of FICTITIOUS seeds whose first rounds have the crash points the scenario needs. Deterministic. */
function findChain(label: string, accept: (crashPoints: readonly number[]) => boolean, rounds: number): SeedChain {
  for (let attempt = 0; attempt < 200_000; attempt += 1) {
    const origin = nodeHashProvider.sha256(new TextEncoder().encode(`shivala-bets-test:${label}:${String(attempt)}`));
    const chain = buildSeedChain(Buffer.from(origin).toString('hex'), 16, { hash: nodeHashProvider });
    if (accept(Array.from({ length: rounds }, (_, index) => crashPointAt(chain, index)))) return chain;
  }
  throw new Error('no fictitious chain matches the scenario');
}

/** The engine's connection, with its broadcast redirected to a channel private to the test. */
function withPrivateBroadcast(redis: Redis, channel: string): Redis {
  const redirect = (args: unknown[]): unknown[] => args.map((arg) => (arg === REDIS_PUBSUB_CHANNELS.broadcast ? channel : arg));
  return new Proxy(redis, {
    get(target, property) {
      if (property === 'eval' || property === 'evalsha') {
        const call = target[property].bind(target) as (...args: unknown[]) => unknown;
        return (...args: unknown[]) => call(...redirect(args));
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

describe('FIRST REAL RUN — the real engine and the real bets service through Redis, PostgreSQL and the simulated wallet (J2-M4)', () => {
  let h: BetsHarness;
  let redis: Redis;
  let engineRedis: Redis;
  let subscriber: Redis;
  let reader: RedisEngineEventReader;
  let runtime: EngineRuntime | null;
  let channel: string;
  const broadcast: { audience: { kind: string; playerId?: string }; message: { type: string; [key: string]: unknown } }[] = [];

  beforeEach(async () => {
    const url = requireRedisUrl();
    redis = new Redis(url, { maxRetriesPerRequest: 2 });
    redis.on('error', () => undefined);
    await redis.flushdb();
    channel = `shivala-test:bets-real-engine:${randomBytes(6).toString('hex')}`;
    broadcast.length = 0;
    subscriber = new Redis(url);
    subscriber.on('error', () => undefined);
    subscriber.on('message', (_channel: string, raw: string) => {
      broadcast.push(JSON.parse(raw) as (typeof broadcast)[number]);
    });
    await subscriber.subscribe(channel);
    engineRedis = await connectTestEngineRedis(url);
    runtime = null;

    // What J2-M5 will do: the configuration is in Redis before the engine starts (D-030).
    const snapshot: GameConfigSnapshot = { configVersion: 1, config: CONFIG, chainWatermark: null, publishedAtMs: Date.now() };
    await redis.set(REDIS_KEYS.gameConfig, JSON.stringify(snapshot));

    h = await startBetsHarness({
      balance: START_BALANCE,
      service: {
        // The real stream towards the engine, the real broadcast (on the private channel), the real reader.
        events: new RedisBetsEventSink(redis),
        broadcaster: new RedisBetsBroadcaster(redis, { channel }),
        drainEngineEvents: () => reader.drain(),
      },
      settings: { submissionUnansweredAlertMs: 20_000 },
    });
    for (const player of [ALICE, BRUNO, CHLOE]) h.wallet.ledger.setBalance(player, START_BALANCE);
    reader = new RedisEngineEventReader({ redis, consumer: 'bets-it', apply: (event) => h.service.applyEngineEvent(event), settings: TEST_SETTINGS, alerts: { raise: (alert) => h.alerts.push(alert) }, logger: silentLogger });
  });

  afterEach(async () => {
    await runtime?.stop();
    await reader.stop();
    await h.close();
    await redis.flushdb();
    for (const connection of [redis, engineRedis, subscriber]) connection.disconnect();
  });

  const bet = (roundId: string, playerId: string, amount: number, extra: Partial<PlaceBetRequest> = {}): PlaceBetRequest => h.placeRequest(roundId, { playerId, amount, ...extra });
  const betIdOf = (response: PlaceBetResponse): string => {
    if (response.outcome !== 'ACCEPTED') throw new Error(`the bet should have been accepted, got ${response.code}`);
    return response.bet.betId;
  };
  const roundRow = async (roundId: string) =>
    (await h.pool.query<{ state: string; voided: boolean; crash_point: string | null; seed: string | null; seed_hash: string; chain_index: string }>(`SELECT state, voided, crash_point, seed, seed_hash, chain_index FROM rounds WHERE id = $1`, [roundId])).rows[0];
  const roundAt = async (chainIndex: number) => (await h.pool.query<{ id: string; state: string }>(`SELECT id, state FROM rounds WHERE chain_index = $1`, [chainIndex])).rows[0];
  const pendingOf = async (stream: string, group: string): Promise<number> => Number(((await redis.xpending(stream, group)) as unknown[])[0]);
  const cashoutCommand = (betId: string, playerId: string, requestId: string) =>
    redis.xadd(REDIS_STREAMS.engineCommands, '*', ENGINE_STREAM_PAYLOAD_FIELD, JSON.stringify({ type: 'gateway.cashout_requested', requestId, playerId, betId, gatewayReceivedAtMs: Date.now() }));
  const noPendingMovement = () => eventually(async () => (await h.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM wallet_tx WHERE status = 'PENDING'`)).rows[0]?.n, (n) => n === 0, 8_000);

  it('MANUAL CLOCK — four rounds on the real engine: a full round (manual cashout, auto cashout, a lost bet), a round at 1.00x, a round voided in RUNNING, a round voided in BETTING; final balances to the franc', async () => {
    // Round 0 crashes at 3.00x or more, round 1 at exactly 1.00x; rounds 2 and 3 are voided.
    const chain = findChain('manual', ([first, second, third]) => (first ?? 0) >= 300 && (first ?? 0) <= 5_000 && second === 100 && (third ?? 0) >= 200, 3);
    const crashPoints = [0, 1, 2, 3].map((index) => crashPointAt(chain, index));
    const clock = new ManualClock();
    const engine = await createEngineRuntime({ redis: withPrivateBroadcast(engineRedis, channel), engineEpoch: 1, seedChain: chain, publicSalt: PUBLIC_SALT, clock });
    runtime = engine;
    await engine.startManual();

    /** One turn of the two services: the engine reads and writes, then the bets service applies. */
    const turn = async (): Promise<void> => {
      await engine.step();
      await reader.drain();
    };
    /** Turns until `done` holds: what the real-time loops of the two processes do by themselves. */
    const until = async <T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> => {
      for (let i = 0; i < 400; i += 1) {
        await turn();
        const value = await read();
        if (done(value)) return value;
        await pause(5);
      }
      throw new Error(`the two services did not get there; engine: ${JSON.stringify(engine.status)}, stop: ${String(engine.stopReason)}`);
    };
    const place = async (requests: readonly PlaceBetRequest[]): Promise<string[]> => {
      const answers: (PlaceBetResponse | null)[] = requests.map(() => null);
      const placing = requests.map(async (request, index) => {
        answers[index] = await h.service.placeBet(request);
      });
      await until(() => Promise.resolve(answers), (current) => current.every((answer) => answer !== null));
      await Promise.all(placing);
      return answers.map((answer) => betIdOf(answer as PlaceBetResponse));
    };
    const openRoundAt = async (chainIndex: number): Promise<string> => (await until(() => roundAt(chainIndex), (row) => row?.state === 'BETTING'))?.id ?? '';
    const stateOf = (roundId: string) => async () => (await roundRow(roundId))?.state;

    // ---------------------------------------------------------------- round 0: a full round
    const round0 = await openRoundAt(0);
    expect(await roundRow(round0)).toMatchObject({ state: 'BETTING', crash_point: null, seed: null, seed_hash: chain.seedHashAt(0) });
    const [manual, auto, loser] = await place([bet(round0, ALICE, 2_000), bet(round0, BRUNO, 1_333, { autoCashoutCents: 150 }), bet(round0, CHLOE, 700)]);
    if (manual === undefined || auto === undefined || loser === undefined) throw new Error('three bets expected');
    clock.advance(CONFIG.bettingDurationMs);
    await until(stateOf(round0), (state) => state === 'RUNNING');

    // 1.50x on the engine's clock: the automatic cashout is decided at the exact target (D-020).
    clock.advance(elapsedMsToReach(150, CONFIG.growthRatePerMs) + MARGIN_MS);
    await until(() => readBet(h.pool, auto), (row) => row?.status === 'CASHED');
    expect(await readBet(h.pool, auto)).toEqual({ status: 'CASHED', trigger: 'CASHOUT_DECIDED', multiplier: 150, payout: 1_999 });
    // The engine reaches 2.00x (and a fraction of a millisecond: 2.01x is 1.6 ms further); the
    // gateway hands it Alice's request, twice (double click).
    clock.advance(elapsedMsToReach(200, CONFIG.growthRatePerMs) - elapsedMsToReach(150, CONFIG.growthRatePerMs));
    await cashoutCommand(manual, ALICE, 'cashout-alice-1');
    await cashoutCommand(manual, ALICE, 'cashout-alice-1');
    await until(() => readBet(h.pool, manual), (row) => row?.status === 'CASHED');
    expect(await readBet(h.pool, manual)).toEqual({ status: 'CASHED', trigger: 'CASHOUT_DECIDED', multiplier: 200, payout: 4_000 });
    // SQL control while the round runs: the outcome is nowhere in the database of the bets service.
    expect(await roundRow(round0)).toMatchObject({ state: 'RUNNING', crash_point: null, seed: null });
    expect((await h.pool.query(`SELECT count(*)::int AS n FROM engine_events_applied WHERE event ? 'seed'`)).rows).toEqual([{ n: 0 }]);

    // The crash instant, then Chloe's request, too late.
    clock.advance(elapsedMsToReach(crashPoints[0] ?? 0, CONFIG.growthRatePerMs) - elapsedMsToReach(200, CONFIG.growthRatePerMs) + 1);
    await cashoutCommand(loser, CHLOE, 'cashout-chloe-late');
    await until(stateOf(round0), (state) => state === 'CRASHED' || state === 'SETTLED');
    expect(await readBet(h.pool, loser)).toEqual({ status: 'LOST', trigger: 'ROUND_CRASHED', multiplier: null, payout: null });
    clock.advance(CONFIG.crashedDurationMs);
    await until(stateOf(round0), (state) => state === 'SETTLED');
    // The archive is the outcome the chain gives, and the revealed seed is the one of the fingerprint.
    expect(await roundRow(round0)).toMatchObject({ state: 'SETTLED', voided: false, crash_point: String(crashPoints[0]), seed: chain.seedAt(0), chain_index: '0' });

    // ---------------------------------------------------------------- round 1: 1.00x
    const round1 = await openRoundAt(1);
    const lostAtOnce = await place([bet(round1, ALICE, 5_000, { autoCashoutCents: 101 }), bet(round1, BRUNO, 250), bet(round1, BRUNO, 400, { slot: 2, autoCashoutCents: 200 })]);
    clock.advance(CONFIG.bettingDurationMs);
    await until(stateOf(round1), (state) => state === 'CRASHED' || state === 'SETTLED');
    // D-022: every bet of a round at 1.00x is lost, even the lowest target.
    for (const betId of lostAtOnce) expect(await readBet(h.pool, betId)).toMatchObject({ status: 'LOST', payout: null });
    clock.advance(CONFIG.crashedDurationMs);
    await until(stateOf(round1), (state) => state === 'SETTLED');
    expect(await roundRow(round1)).toMatchObject({ crash_point: '100', seed: chain.seedAt(1), voided: false });

    // ---------------------------------------------------------------- round 2: voided in RUNNING
    const round2 = await openRoundAt(2);
    const [kept, refundedActive, refundedOther] = await place([bet(round2, ALICE, 3_000), bet(round2, BRUNO, 900), bet(round2, CHLOE, 450, { autoCashoutCents: 9_000 })]);
    if (kept === undefined || refundedActive === undefined || refundedOther === undefined) throw new Error('three bets expected');
    clock.advance(CONFIG.bettingDurationMs);
    await until(stateOf(round2), (state) => state === 'RUNNING');
    clock.advance(elapsedMsToReach(120, CONFIG.growthRatePerMs) + MARGIN_MS);
    await cashoutCommand(kept, ALICE, 'cashout-alice-2');
    await until(() => readBet(h.pool, kept), (row) => row?.status === 'CASHED');
    expect(await engine.abortRound()).toBe(true);
    await until(stateOf(round2), (state) => state === 'SETTLED');
    // SPEC §8: the cashout confirmed before the voiding stands; the active bets are refunded.
    expect(await readBet(h.pool, kept)).toEqual({ status: 'CASHED', trigger: 'CASHOUT_DECIDED', multiplier: 120, payout: 3_600 });
    for (const betId of [refundedActive, refundedOther]) expect(await readBet(h.pool, betId)).toEqual({ status: 'REFUNDED', trigger: 'ROUND_VOIDED', multiplier: null, payout: null });
    expect(await roundRow(round2)).toMatchObject({ state: 'SETTLED', voided: true, seed: chain.seedAt(2), crash_point: String(crashPoints[2]) });

    // ---------------------------------------------------------------- round 3: voided in BETTING
    const round3 = await openRoundAt(3);
    const refundedBetting = await place([bet(round3, ALICE, 10_000), bet(round3, CHLOE, 100)]);
    expect(await engine.abortRound()).toBe(true);
    await until(stateOf(round3), (state) => state === 'SETTLED');
    for (const betId of refundedBetting) expect(await readBet(h.pool, betId)).toMatchObject({ status: 'REFUNDED' });

    // ---------------------------------------------------------------- the money, to the franc
    await noPendingMovement();
    const expected = {
      [ALICE]: START_BALANCE - 2_000 + 4_000 - 5_000 - 3_000 + 3_600 - 10_000 + 10_000,
      [BRUNO]: START_BALANCE - 1_333 + 1_999 - 250 - 400 - 900 + 900,
      [CHLOE]: START_BALANCE - 700 - 450 + 450 - 100 + 100,
    };
    for (const [player, balance] of Object.entries(expected)) expect(h.balanceOf(player), player).toBe(balance);
    // One movement per txId at the wallet, and the wallet agrees with `wallet_tx` line by line.
    const movements = h.wallet.ledger.movements();
    expect(new Set(movements.map((movement) => movement.txId)).size).toBe(movements.length);
    const recorded = (await h.pool.query<{ tx_id: string; type: string; amount: string; status: string }>(`SELECT tx_id, type, amount, status FROM wallet_tx ORDER BY tx_id`)).rows;
    expect(recorded.every((row) => row.status === 'SUCCEEDED')).toBe(true);
    expect(recorded.map((row) => `${row.tx_id}:${row.amount}`).sort()).toEqual(movements.map((movement) => `${movement.txId}:${String(movement.amount)}`).sort());
    // No gain above amount x crash point in the round that crashed (integers).
    const gains = (await h.pool.query<{ amount: string; payout: string }>(`SELECT amount, payout FROM bets WHERE round_id = $1 AND status = 'CASHED'`, [round0])).rows;
    expect(gains).toHaveLength(2);
    for (const gain of gains) expect(BigInt(gain.payout) * 100n <= BigInt(gain.amount) * BigInt(crashPoints[0] ?? 0)).toBe(true);

    // ---------------------------------------------------------------- the two services agree
    expect(engine.stopReason).toBeNull();
    // Every event the engine wrote is applied, once, in order; nothing is in conflict or in anomaly.
    const cursor = (await h.pool.query<{ engine_epoch: string; last_seq: string }>(`SELECT engine_epoch, last_seq FROM engine_event_cursor`)).rows[0];
    await turn();
    expect(Number(cursor?.engine_epoch)).toBe(1);
    expect((await h.pool.query(`SELECT count(*)::int AS n FROM engine_events_applied WHERE anomaly IS NOT NULL`)).rows).toEqual([{ n: 0 }]);
    expect((await h.pool.query(`SELECT count(*)::int AS n FROM engine_event_conflicts`)).rows).toEqual([{ n: 0 }]);
    const lastWritten = engine.lastWrittenSeq ?? 0;
    expect(Number((await h.pool.query<{ last_seq: string }>(`SELECT last_seq FROM engine_event_cursor`)).rows[0]?.last_seq)).toBe(lastWritten);
    expect(await redis.xlen(REDIS_STREAMS.engineEvents)).toBe(lastWritten);
    // Both directions are acknowledged: the engine read every entry the bets service wrote
    // (field `payload`), and the bets service every event of the engine.
    expect(await pendingOf(REDIS_STREAMS.betsEvents, ENGINE_CONSUMER_GROUP)).toBe(0);
    expect(await pendingOf(REDIS_STREAMS.engineCommands, ENGINE_CONSUMER_GROUP)).toBe(0);
    expect(await pendingOf(REDIS_STREAMS.engineEvents, BETS_CONSUMER_GROUP)).toBe(0);
    for (const [, fields] of await redis.xrange(REDIS_STREAMS.betsEvents, '-', '+')) expect(fields[0]).toBe(STREAM_PAYLOAD_FIELD);
    expect(STREAM_PAYLOAD_FIELD).toBe(ENGINE_STREAM_PAYLOAD_FIELD);
    // The only alerts: one `ROUND_VOIDED` per voided round (D-056).
    expect(h.alerts.map((alert) => alert.code)).toEqual(['ROUND_VOIDED', 'ROUND_VOIDED']);

    // The routes that publish outcomes agree with the chain.
    const recent = v.parse(recentRoundsResponseSchema, await h.service.recentRounds({ limit: 50 }));
    expect(recent.rounds.map((entry) => [entry.chainIndex, entry.crashPointCents, entry.voided, entry.seed])).toEqual([3, 2, 1, 0].map((index) => [index, crashPoints[index], index >= 2, chain.seedAt(index)]));
    const voided = v.parse(voidedRoundsResponseSchema, await h.service.voidedRounds({ limit: 50, beforeChainIndex: null }));
    expect(voided.rounds.map((entry) => [entry.chainIndex, entry.reason, entry.voidedInState])).toEqual([[3, 'ENGINE_ABORT', 'BETTING'], [2, 'ENGINE_ABORT', 'RUNNING']]);
    expect(voided.totals).toEqual({ roundsRecorded: 4, roundsVoided: 2 });

    // What a gateway would relay: every message of both services is valid for the client, and
    // Alice got her two personal results, the late request its refusal from the engine.
    await eventually(() => broadcast.filter((entry) => entry.message.type === 'balance.updated').length, (count) => count === 7);
    for (const entry of broadcast) expect(parseServerMessage(entry.message).ok, entry.message.type).toBe(true);
    const toAlice = broadcast.filter((entry) => entry.audience.playerId === ALICE).map((entry) => entry.message);
    expect(toAlice.filter((message) => message.type === 'bet.cashed')).toMatchObject([
      { betId: manual, requestId: 'cashout-alice-1', kind: 'MANUAL', multiplier: 200, payout: 4_000 },
      { betId: kept, requestId: 'cashout-alice-2', kind: 'MANUAL', multiplier: 120, payout: 3_600 },
    ]);
    expect(broadcast.filter((entry) => entry.audience.playerId === BRUNO && entry.message.type === 'bet.cashed').map((entry) => entry.message)).toMatchObject([{ betId: auto, kind: 'AUTO', multiplier: 150, payout: 1_999, requestId: null }]);
    expect(broadcast.filter((entry) => entry.message.type === 'bet.cashout_rejected').map((entry) => entry.message)).toMatchObject([{ betId: loser, requestId: 'cashout-chloe-late', code: 'CASHOUT_TOO_LATE' }]);
    expect(broadcast.filter((entry) => entry.message.type === 'round.crashed')).toHaveLength(2);
    expect(broadcast.filter((entry) => entry.message.type === 'round.voided')).toHaveLength(2);
    // The bets service stayed within its own credit and rollback movements for the voided rounds.
    expect(await readWalletTx(h.pool, deriveTxId(kept, 'ROLLBACK'))).toBeNull();
  });

  it('REAL TIME — the two services left to their own loops for three rounds with shortened durations: balances to the franc, from the crash points of the chain', async () => {
    // Crash points between 1.10x and 4.00x: each round lasts less than half a second once started.
    const chain = findChain('real-time', (points) => points.every((point) => point >= 110 && point <= 400) && points.some((point) => point >= 150) && points.some((point) => point < 150), 3);
    const crashPoints = [0, 1, 2].map((index) => crashPointAt(chain, index));
    const engine = await createEngineRuntime({ redis: withPrivateBroadcast(engineRedis, channel), engineEpoch: 1, seedChain: chain, publicSalt: PUBLIC_SALT, tickIntervalMs: 5, readBlockMs: 100 });
    runtime = engine;
    await reader.start();
    await engine.start();

    const stakes = { [ALICE]: 1_000, [BRUNO]: 2_345 };
    const expected = { [ALICE]: START_BALANCE, [BRUNO]: START_BALANCE };
    const bets: { betId: string; playerId: string; chainIndex: number }[] = [];
    for (let chainIndex = 0; chainIndex < 3; chainIndex += 1) {
      const roundId = (await eventually(() => roundAt(chainIndex), (row) => row?.state === 'BETTING', 10_000))?.id ?? '';
      // Alice plays an automatic cashout at 1.50x; Bruno never cashes out.
      const [alice, bruno] = await Promise.all([h.service.placeBet(bet(roundId, ALICE, stakes[ALICE], { autoCashoutCents: 150 })), h.service.placeBet(bet(roundId, BRUNO, stakes[BRUNO]))]);
      if (alice === undefined || bruno === undefined) throw new Error('two answers expected');
      bets.push({ betId: betIdOf(alice), playerId: ALICE, chainIndex }, { betId: betIdOf(bruno), playerId: BRUNO, chainIndex });
      // D-020: the target is won when the crash point is at or above it.
      expected[ALICE] += -stakes[ALICE] + ((crashPoints[chainIndex] ?? 0) >= 150 ? Math.floor((stakes[ALICE] * 150) / 100) : 0);
      expected[BRUNO] -= stakes[BRUNO];
      await eventually(async () => (await roundRow(roundId))?.state, (state) => state === 'SETTLED', 10_000);
      expect(await roundRow(roundId)).toMatchObject({ voided: false, crash_point: String(crashPoints[chainIndex]), seed: chain.seedAt(chainIndex) });
    }
    await engine.stop();
    runtime = null;
    await noPendingMovement();

    for (const { betId, playerId, chainIndex } of bets) {
      const won = playerId === ALICE && (crashPoints[chainIndex] ?? 0) >= 150;
      expect(await readBet(h.pool, betId), `${playerId} round ${String(chainIndex)}`).toMatchObject(won ? { status: 'CASHED', multiplier: 150, payout: 1_500 } : { status: 'LOST', payout: null });
    }
    expect(h.balanceOf(ALICE)).toBe(expected[ALICE]);
    expect(h.balanceOf(BRUNO)).toBe(expected[BRUNO]);
    expect(h.alerts).toEqual([]);
    expect((await h.pool.query(`SELECT count(*)::int AS n FROM engine_events_applied WHERE anomaly IS NOT NULL`)).rows).toEqual([{ n: 0 }]);
    // The engine opened the next round only after each closure: no round was skipped.
    expect((await h.pool.query(`SELECT chain_index::int FROM rounds ORDER BY chain_index`)).rows.map((row: { chain_index: number }) => row.chain_index).slice(0, 3)).toEqual([0, 1, 2]);
  });
});
