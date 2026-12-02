import { randomBytes } from 'node:crypto';

import type { EngineRuntime } from '@shivala/engine';
import { ManualClock, STREAM_PAYLOAD_FIELD as ENGINE_STREAM_PAYLOAD_FIELD, createEngineRuntime } from '@shivala/engine';
import type { SeedChain } from '@shivala/fairness';
import { buildSeedChain, computeCrashPoint, elapsedMsToReach } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import type { CancelBetResponse, GameConfig, GameConfigSnapshot, PlaceBetRequest, PlaceBetResponse } from '@shivala/protocol';
import { REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS, TEST_GAME_CONFIG, deriveTxId, validate } from '@shivala/protocol';
import { JON_DO_DEMO_ACCOUNT, SIMULATED_PLATFORM_API } from '@shivala/protocol/simulated';
import { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RedisEngineEventReader } from './engine-stream.js';
import { silentLogger } from './ports.js';
import { RedisBetsBroadcaster } from './publications.js';
import { RedisBetsEventSink } from './redis-events.js';
import type { BetsHarness } from './testing/harness.js';
import { TEST_SETTINGS, connectTestEngineRedis, eventually, pause, readBet, readWalletTx, startBetsHarness } from './testing/harness.js';

// ACCEPTANCE CRITERION OF THE PRODUCT OWNER (2026-12-02, D-098; PLAN J3-M0, validation 7):
// "Jon Do can bet and cash out end to end, and his balance is right to the franc."
//
// The REAL engine (`createEngineRuntime`, unmodified, on a manual clock) and the REAL bets
// service, through Redis and PostgreSQL, against the simulated Bet360: the player is the one
// named by a session token the simulated PLATFORM issued over HTTP and the simulated WALLET
// validated (`POST /session/validate`). The scenario is the table of
// docs/INTEGRATION-SIMULEE.md §B.3; the balance is read AT THE WALLET after every step, and
// counted three ways at the end. The same through a WebSocket and the gateway: J3-S1.
//
// The test plays the gateway, which does not exist yet: it asks for the token, hands the
// requests to the bets service and writes `gateway.cashout_requested`.

const PUBLIC_SALT = 'fictitious-test-salt-0001';
const OPENING = 5_000_000;
/** Past the instant a hundredth is reached, well before the next one. */
const MARGIN_MS = 0.25;
/** Shortened durations and a fast curve: 2.00x after 231 ms of the engine's clock. Test values only. */
const CONFIG: GameConfig = { ...TEST_GAME_CONFIG, bettingDurationMs: 1_200, crashedDurationMs: 150, growthRatePerMs: 0.003, syncIntervalMs: 200, betIntakeGuardMs: 50 };

function requireRedisUrl(): string {
  const url = process.env['REDIS_URL'];
  if (url === undefined || url === '') throw new Error('REDIS_URL is not set: run these tests with `npm run test:integration` (CONVENTIONS §8)');
  return url;
}

const crashPointAt = (chain: SeedChain, index: number): number => computeCrashPoint(chain.seedAt(index), PUBLIC_SALT, CONFIG.houseEdgeBps, CONFIG.maxMultiplierCents, nodeHashProvider);

/** A chain of FICTITIOUS seeds whose first rounds have the crash points the scenario needs. Deterministic. */
function findChain(accept: (crashPoints: readonly number[]) => boolean, rounds: number): SeedChain {
  for (let attempt = 0; attempt < 200_000; attempt += 1) {
    const origin = nodeHashProvider.sha256(new TextEncoder().encode(`shivala-bets-test:jon-do:${String(attempt)}`));
    const chain = buildSeedChain(Buffer.from(origin).toString('hex'), 16, { hash: nodeHashProvider });
    if (accept(Array.from({ length: rounds }, (_, index) => crashPointAt(chain, index)))) return chain;
  }
  throw new Error('no fictitious chain matches the scenario');
}

/** The engine's connection, with its broadcast redirected to a channel private to the test (Pub/Sub is shared by every logical database). */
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

describe('JON DO, END TO END — the demonstration account bets, cashes out, loses, cancels and is refunded on the real engine and the real bets service; his balance is right to the franc (J3-M0, D-098)', () => {
  let h: BetsHarness;
  let redis: Redis;
  let engineRedis: Redis;
  let reader: RedisEngineEventReader;
  let runtime: EngineRuntime | null;
  let channel: string;

  beforeEach(async () => {
    const url = requireRedisUrl();
    redis = new Redis(url, { maxRetriesPerRequest: 2 });
    redis.on('error', () => undefined);
    await redis.flushdb();
    channel = `shivala-test:bets-jon-do:${randomBytes(6).toString('hex')}`;
    engineRedis = await connectTestEngineRedis(url);
    runtime = null;
    const snapshot: GameConfigSnapshot = { configVersion: 1, config: CONFIG, chainWatermark: null, publishedAtMs: Date.now() };
    await redis.set(REDIS_KEYS.gameConfig, JSON.stringify(snapshot));
    h = await startBetsHarness({
      service: { events: new RedisBetsEventSink(redis), broadcaster: new RedisBetsBroadcaster(redis, { channel }), drainEngineEvents: () => reader.drain() },
      settings: { submissionUnansweredAlertMs: 20_000 },
    });
    reader = new RedisEngineEventReader({ redis, consumer: 'bets-it', apply: (event) => h.service.applyEngineEvent(event), settings: TEST_SETTINGS, alerts: { raise: (alert) => h.alerts.push(alert) }, logger: silentLogger });
  });

  afterEach(async () => {
    await runtime?.stop();
    await reader.stop();
    await h.close();
    await redis.flushdb();
    for (const connection of [redis, engineRedis]) connection.disconnect();
  });

  it('5 000 000 -> stake 10 000 cashed at 2.00x -> 5 010 000 -> stake 5 000 lost -> 5 005 000 -> stake 2 000 cancelled -> 5 005 000 -> stake 3 000 on a voided round -> 5 005 000; a bet sent twice is debited once; three counts agree to the franc', async () => {
    // ---------------------------------------------------------------- the session of Jon Do
    // What a client does before it connects: it asks the simulated platform for a token.
    const { method, path, responseSchema } = SIMULATED_PLATFORM_API.issueSession;
    const issued = await fetch(`${h.platformUrl}${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ playerId: JON_DO_DEMO_ACCOUNT.playerId, sessionId: null }) });
    expect(issued.status).toBe(200);
    const session = validate(responseSchema, await issued.json());
    if (!session.ok) throw new Error('the simulated platform did not answer a session');
    // What the gateway does with it: the wallet says who the token is.
    const validated = await h.walletClient.validateSession({ token: session.value.token });
    expect(validated).toEqual({ outcome: 'OK', playerId: 'sim-jon-do', currency: 'XOF', limits: {} });
    if (validated.outcome !== 'OK') throw new Error('the session should have been validated');
    /** The player of every request below comes from the validated session, never from a constant. */
    const JON = validated.playerId;

    /** The balance of Jon Do, read at the wallet over the signed HTTP API. */
    const walletBalance = async (): Promise<number> => {
      const answer = await h.walletClient.getBalance({ playerId: JON });
      if (answer.outcome !== 'OK') throw new Error(`the wallet did not give the balance: ${answer.outcome}`);
      return answer.balance;
    };
    expect(await walletBalance()).toBe(OPENING);

    // ---------------------------------------------------------------- the real engine, manual clock
    // Round 0 crashes at 3.00x or more (the cashout at 2.00x wins); round 1 crashes above
    // 1.00x (a real flight, lost); rounds 2 and 3: any.
    const chain = findChain(([first, second]) => (first ?? 0) >= 300 && (first ?? 0) <= 5_000 && (second ?? 0) >= 120 && (second ?? 0) <= 1_000, 4);
    const crashPoints = [0, 1, 2, 3].map((index) => crashPointAt(chain, index));
    const clock = new ManualClock();
    const engine = await createEngineRuntime({ redis: withPrivateBroadcast(engineRedis, channel), engineEpoch: 1, seedChain: chain, publicSalt: PUBLIC_SALT, clock });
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
    /** Runs calls to the bets service while the two services take their turns; returns the answers. */
    const drive = async <T>(calls: readonly (() => Promise<T>)[]): Promise<T[]> => {
      const answers: ({ readonly value: T } | null)[] = calls.map(() => null);
      const running = calls.map(async (call, index) => {
        answers[index] = { value: await call() };
      });
      await until(() => Promise.resolve(answers), (current) => current.every((answer) => answer !== null));
      await Promise.all(running);
      return answers.map((answer) => (answer as { readonly value: T }).value);
    };
    const roundAt = async (chainIndex: number) => (await h.pool.query<{ id: string; state: string; voided: boolean }>(`SELECT id, state, voided FROM rounds WHERE chain_index = $1`, [chainIndex])).rows[0];
    const openRoundAt = async (chainIndex: number): Promise<string> => (await until(() => roundAt(chainIndex), (row) => row?.state === 'BETTING'))?.id ?? '';
    const stateOf = (chainIndex: number) => async () => (await roundAt(chainIndex))?.state;
    const stake = (roundId: string, amount: number): PlaceBetRequest => h.placeRequest(roundId, { playerId: JON, amount });
    const betIdOf = (response: PlaceBetResponse | undefined): string => {
      if (response?.outcome !== 'ACCEPTED') throw new Error(`the bet should have been accepted, got ${String(response?.code)}`);
      return response.bet.betId;
    };
    const settled = (txId: string) => until(() => readWalletTx(h.pool, txId), (tx) => tx?.status === 'SUCCEEDED');

    // ---------------------------------------------------------------- 1. stake 10 000, cashed at 2.00x
    const round0 = await openRoundAt(0);
    // The same request sent twice at once (double click, or a client that retries), then once more.
    const request = stake(round0, 10_000);
    const twice = await drive([() => h.service.placeBet(request), () => h.service.placeBet(request)]);
    const cashedBet = betIdOf(twice[0]);
    expect(betIdOf(twice[1])).toBe(cashedBet);
    expect(betIdOf((await drive([() => h.service.placeBet(request)]))[0])).toBe(cashedBet);
    // ONE debit: one bet, one movement at the wallet, one line in `wallet_tx`.
    expect((await h.pool.query(`SELECT count(*)::int AS n FROM bets WHERE player_id = $1`, [JON])).rows).toEqual([{ n: 1 }]);
    expect(h.walletMovements(deriveTxId(cashedBet, 'DEBIT'))).toBe(1);
    expect(await readWalletTx(h.pool, deriveTxId(cashedBet, 'DEBIT'))).toMatchObject({ status: 'SUCCEEDED', amount: 10_000 });
    expect(await walletBalance()).toBe(4_990_000);

    clock.advance(CONFIG.bettingDurationMs);
    await until(stateOf(0), (state) => state === 'RUNNING');
    clock.advance(elapsedMsToReach(200, CONFIG.growthRatePerMs) + MARGIN_MS);
    await redis.xadd(REDIS_STREAMS.engineCommands, '*', ENGINE_STREAM_PAYLOAD_FIELD, JSON.stringify({ type: 'gateway.cashout_requested', requestId: 'cashout-jon-1', playerId: JON, betId: cashedBet, gatewayReceivedAtMs: Date.now() }));
    await until(() => readBet(h.pool, cashedBet), (row) => row?.status === 'CASHED');
    expect(await readBet(h.pool, cashedBet)).toEqual({ status: 'CASHED', trigger: 'CASHOUT_DECIDED', multiplier: 200, payout: 20_000 });
    expect(await settled(deriveTxId(cashedBet, 'CREDIT'))).toMatchObject({ amount: 20_000 });
    expect(await walletBalance()).toBe(5_010_000);
    clock.advance(elapsedMsToReach(crashPoints[0] ?? 0, CONFIG.growthRatePerMs) - elapsedMsToReach(200, CONFIG.growthRatePerMs) + 1);
    await until(stateOf(0), (state) => state === 'CRASHED' || state === 'SETTLED');
    clock.advance(CONFIG.crashedDurationMs);
    await until(stateOf(0), (state) => state === 'SETTLED');
    expect(await walletBalance()).toBe(5_010_000);

    // ---------------------------------------------------------------- 2. stake 5 000, lost
    const round1 = await openRoundAt(1);
    const lostBet = betIdOf((await drive([() => h.service.placeBet(stake(round1, 5_000))]))[0]);
    expect(await walletBalance()).toBe(5_005_000);
    clock.advance(CONFIG.bettingDurationMs);
    await until(stateOf(1), (state) => state === 'RUNNING');
    clock.advance(elapsedMsToReach(crashPoints[1] ?? 0, CONFIG.growthRatePerMs) + 1);
    await until(stateOf(1), (state) => state === 'CRASHED' || state === 'SETTLED');
    expect(await readBet(h.pool, lostBet)).toEqual({ status: 'LOST', trigger: 'ROUND_CRASHED', multiplier: null, payout: null });
    clock.advance(CONFIG.crashedDurationMs);
    await until(stateOf(1), (state) => state === 'SETTLED');
    expect(await readWalletTx(h.pool, deriveTxId(lostBet, 'CREDIT'))).toBeNull();
    expect(await walletBalance()).toBe(5_005_000);

    // ---------------------------------------------------------------- 3. stake 2 000, cancelled before the closing
    const round2 = await openRoundAt(2);
    const cancelledBet = betIdOf((await drive([() => h.service.placeBet(stake(round2, 2_000))]))[0]);
    expect(await walletBalance()).toBe(5_003_000);
    const [cancellation] = await drive<CancelBetResponse>([() => h.service.cancelBet({ playerId: JON, betId: cancelledBet })]);
    expect(cancellation).toMatchObject({ outcome: 'ACCEPTED' });
    expect(await settled(deriveTxId(cancelledBet, 'ROLLBACK'))).toMatchObject({ amount: 2_000 });
    expect((await readBet(h.pool, cancelledBet))?.status).toBe('CANCELLED');
    expect(await walletBalance()).toBe(5_005_000);
    // The round goes on without him, to its crash.
    clock.advance(CONFIG.bettingDurationMs);
    await until(stateOf(2), (state) => state === 'RUNNING' || state === 'CRASHED' || state === 'SETTLED');
    clock.advance(elapsedMsToReach(crashPoints[2] ?? 0, CONFIG.growthRatePerMs) + 1);
    await until(stateOf(2), (state) => state === 'CRASHED' || state === 'SETTLED');
    clock.advance(CONFIG.crashedDurationMs);
    await until(stateOf(2), (state) => state === 'SETTLED');
    expect(await walletBalance()).toBe(5_005_000);

    // ---------------------------------------------------------------- 4. stake 3 000 on a voided round
    const round3 = await openRoundAt(3);
    const refundedBet = betIdOf((await drive([() => h.service.placeBet(stake(round3, 3_000))]))[0]);
    expect(await walletBalance()).toBe(5_002_000);
    expect(await engine.abortRound()).toBe(true);
    await until(stateOf(3), (state) => state === 'SETTLED');
    expect((await roundAt(3))?.voided).toBe(true);
    expect(await readBet(h.pool, refundedBet)).toEqual({ status: 'REFUNDED', trigger: 'ROUND_VOIDED', multiplier: null, payout: null });
    expect(await settled(deriveTxId(refundedBet, 'ROLLBACK'))).toMatchObject({ amount: 3_000 });
    expect(await walletBalance()).toBe(5_005_000);

    // ---------------------------------------------------------------- the money, counted three ways
    await eventually(async () => (await h.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM wallet_tx WHERE status = 'PENDING'`)).rows[0]?.n, (n) => n === 0, 8_000);
    const sumOf = (rows: readonly { readonly type: string; readonly amount: number }[], type: string): number => rows.filter((row) => row.type === type).reduce((sum, row) => sum + row.amount, 0);
    const count = (rows: readonly { readonly type: string; readonly amount: number }[]): number => OPENING - sumOf(rows, 'DEBIT') + sumOf(rows, 'CREDIT') + sumOf(rows, 'ROLLBACK');

    // (a) the wallet itself.
    const atTheWallet = await walletBalance();
    // (b) `wallet_tx` in the database of the game: every movement of Jon Do's bets succeeded.
    const recorded = (
      await h.pool.query<{ tx_id: string; type: string; amount: string; status: string }>(
        `SELECT w.tx_id, w.type, w.amount, w.status FROM wallet_tx w JOIN bets b ON b.id = w.bet_id WHERE b.player_id = $1 ORDER BY w.tx_id`,
        [JON],
      )
    ).rows;
    expect(recorded.map((row) => row.status)).toEqual(recorded.map(() => 'SUCCEEDED'));
    const fromTheDatabase = count(recorded.map((row) => ({ type: row.type, amount: Number(row.amount) })));
    // (c) the movements the simulator applied.
    const movements = h.wallet.ledger.movements().filter((movement) => movement.playerId === JON);
    const fromTheSimulator = count(movements);

    expect({ atTheWallet, fromTheDatabase, fromTheSimulator }).toEqual({ atTheWallet: 5_005_000, fromTheDatabase: 5_005_000, fromTheSimulator: 5_005_000 });
    // The two lists are the same movements, line by line: 4 debits, 1 credit, 2 rollbacks.
    expect(recorded.map((row) => `${row.tx_id}:${row.type}:${row.amount}`).sort()).toEqual(movements.map((movement) => `${movement.txId}:${movement.type}:${String(movement.amount)}`).sort());
    expect([sumOf(movements, 'DEBIT'), sumOf(movements, 'CREDIT'), sumOf(movements, 'ROLLBACK')]).toEqual([20_000, 20_000, 5_000]);
    expect(movements.map((movement) => movement.type)).toEqual(['DEBIT', 'CREDIT', 'DEBIT', 'DEBIT', 'ROLLBACK', 'DEBIT', 'ROLLBACK']);
    expect(movements.every((movement) => !movement.appliedAfterRollback)).toBe(true);
    expect(movements.at(-1)?.balanceAfter).toBe(5_005_000);
    // No other account moved, nothing is in anomaly, and the only alert is the voided round (D-056).
    expect(h.wallet.ledger.movements()).toHaveLength(movements.length);
    expect(engine.stopReason).toBeNull();
    expect((await h.pool.query(`SELECT count(*)::int AS n FROM engine_events_applied WHERE anomaly IS NOT NULL`)).rows).toEqual([{ n: 0 }]);
    expect(h.alerts.map((alert) => alert.code)).toEqual(['ROUND_VOIDED']);
    // The token went to the wallet and nowhere else: not in Redis, not in the database of the game.
    const streams = JSON.stringify([await redis.xrange(REDIS_STREAMS.betsEvents, '-', '+'), await redis.xrange(REDIS_STREAMS.engineEvents, '-', '+'), await redis.xrange(REDIS_STREAMS.engineCommands, '-', '+')]);
    expect(streams.includes('shsim1.')).toBe(false);
  });
});
