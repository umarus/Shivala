import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import { BetsService, RedisBetsBroadcaster, RedisBetsEventSink, RedisEngineEventReader, createBetsHttpServer, silentLogger as silentBetsLogger } from '@shivala/bets';
import type { BetsAlert } from '@shivala/bets';
import { createEngineRuntime } from '@shivala/engine';
import type { EngineRuntime } from '@shivala/engine';
import { buildSeedChain, computeCrashPoint } from '@shivala/fairness';
import type { SeedChain } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import { REDIS_KEYS, REDIS_PUBSUB_CHANNELS, TEST_GAME_CONFIG, TEST_OPERATOR_GAME_CONFIGS, toOperatorPublicConfig, validate } from '@shivala/protocol';
import type { GameConfig, GameConfigSnapshot } from '@shivala/protocol';
import { JON_DO_DEMO_ACCOUNT, SIMULATED_PLATFORM_API } from '@shivala/protocol/simulated';
import type { SimulatedSessionResponse } from '@shivala/protocol/simulated';
import { HttpWalletClient, createWalletCallRecorder } from '@shivala/wallet-connector';
import type { SimulatedBet360 } from '@shivala/wallet-connector/simulated';
import { createSimulatedBet360 } from '@shivala/wallet-connector/simulated';
import { Redis } from 'ioredis';
import pg from 'pg';

import { HttpLegacyBetsClient, legacyBetsApi } from '../bets-client.js';
import { Gateway } from '../gateway.js';
import type { GatewaySettings } from '../gateway.js';
import type { LauncherSettings } from '../launcher.js';
import { createOperatorRegistry } from '../operators.js';
import { createRedisGatewayPorts } from '../redis-adapters.js';
import { createSessionVerifier } from '../session-verifier.js';
import type { GatewayAlert } from '../session-verifier.js';
import { CapturedLog } from './doubles.js';

/**
 * THE WHOLE GAME IN ONE TEST PROCESS, with nothing doubled (PLAN J3-Y2, mission of
 * 2026-12-02): the real engine (`createEngineRuntime`, real clock), the real bets service
 * behind its real internal HTTP API, the simulated Bet360 (platform and wallet, over HTTP), and
 * the real gateway — on the PostgreSQL and the Redis of the integration command.
 *
 * The engine and the bets service are mounted as libraries, as the bench of the tester does
 * (`tests/src/integration/bench.ts`): their processes are being written (J3-K2, J3-M1).
 *
 * Isolation: Redis Pub/Sub ignores logical databases, so the broadcast and the session signals
 * go through channels private to the stack; keys and streams are those of the contract, in the
 * logical database of the test file.
 */
export const PUBLIC_SALT = 'gateway-it-fictitious-public-salt';
const WALLET_KEY_ID = 'gateway-it-wallet-key';
const INTERNAL_KEY_ID = 'gateway-it';
const SIMULATION_ENV = Object.freeze({ NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' });
/** The operator of Jon Do on the simulated platform (J6-M2) and the default operator of the gateway. */
export const STACK_OPERATOR_ID = 'demo-xof';

/** A curve slow enough for a human-like cashout over a WebSocket (1.50x after 811 ms), rounds short enough for a test; betting stays open 4 s so that a bet placed over HTTP is in time on a busy machine. */
export const STACK_CONFIG: GameConfig = Object.freeze({ ...TEST_GAME_CONFIG, bettingDurationMs: 4_000, crashedDurationMs: 400, growthRatePerMs: 0.0005, syncIntervalMs: 100, betIntakeGuardMs: 50 });

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set: run these tests with \`npm run test:integration\` (CONVENTIONS §8)`);
  return value;
}

export const crashPointAt = (chain: SeedChain, index: number, config: GameConfig = STACK_CONFIG): number =>
  computeCrashPoint(chain.seedAt(index), PUBLIC_SALT, config.houseEdgeBps, config.maxMultiplierCents, nodeHashProvider);

/** A chain of FICTITIOUS seeds whose first rounds have the crash points the scenario needs. Deterministic. */
export function findChain(label: string, accept: (crashPoints: readonly number[]) => boolean, rounds: number): SeedChain {
  for (let attempt = 0; attempt < 200_000; attempt += 1) {
    const origin = createHash('sha256').update(`gateway-it fictitious chain: ${label}:${String(attempt)}`).digest('hex');
    const chain = buildSeedChain(origin, 64, { hash: nodeHashProvider });
    if (accept(Array.from({ length: rounds }, (_, index) => crashPointAt(chain, index)))) return chain;
  }
  throw new Error('no fictitious chain matches the scenario');
}

/** The engine's connection, with the ONE argument naming the broadcast channel replaced by the private channel of the stack. */
function withPrivateBroadcast(redis: Redis, channel: string): Redis {
  const swap = (args: unknown[]): unknown[] => args.map((arg) => (arg === REDIS_PUBSUB_CHANNELS.broadcast ? channel : arg));
  return new Proxy(redis, {
    get(target, property) {
      if (property === 'eval' || property === 'evalsha' || property === 'publish') {
        const call = (target[property] as (...args: unknown[]) => unknown).bind(target);
        return (...args: unknown[]) => call(...swap(args));
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

async function withAdmin<T>(use: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: process.env['INTEGRATION_ADMIN_DATABASE_URL'] ?? requireEnv('DATABASE_URL') });
  client.on('error', () => undefined);
  await client.connect();
  try {
    return await use(client);
  } finally {
    await client.end();
  }
}

export interface StackGateway {
  readonly gateway: Gateway;
  readonly url: string;
  readonly log: CapturedLog;
  readonly alerts: GatewayAlert[];
}

export interface Stack {
  readonly config: GameConfig;
  readonly redis: Redis;
  readonly pool: pg.Pool;
  readonly simulator: SimulatedBet360;
  readonly platformUrl: string;
  readonly chain: SeedChain;
  readonly gateway: StackGateway;
  readonly betsAlerts: BetsAlert[];
  /** Every message published on the two private channels, as text. */
  readonly published: string[];
  engine: EngineRuntime | null;
  /** `POST /sim/session`: what the page of Bet360 does before the game connects. */
  issueSession(playerId?: string, sessionId?: string | null): Promise<SimulatedSessionResponse>;
  /** Balance of a player read at the wallet over the signed HTTP API. */
  walletBalance(playerId?: string): Promise<number>;
  startEngine(): Promise<EngineRuntime>;
  /** One more gateway on the same Redis; `sessionsChannel` lets a test cut the signal between two gateways. */
  startGateway(options?: { readonly gatewayId?: string; readonly sessionsChannel?: string; readonly settings?: Partial<GatewaySettings>; readonly launcher?: LauncherSettings }): Promise<StackGateway>;
  close(): Promise<void>;
}

export async function startStack(options: { readonly chain?: SeedChain; readonly config?: GameConfig; readonly gatewaySettings?: Partial<GatewaySettings> } = {}): Promise<Stack> {
  const config = options.config ?? STACK_CONFIG;
  const redisUrl = requireEnv('REDIS_URL');
  const connections: Redis[] = [];
  const connect = (extra: Record<string, unknown> = {}): Redis => {
    const connection = new Redis(redisUrl, { maxRetriesPerRequest: 2, ...extra });
    connection.on('error', () => undefined);
    connections.push(connection);
    return connection;
  };
  const redis = connect();
  await redis.flushdb();

  // --- database: a clone of the migrated database of the test file ---
  const fileUrl = new URL(requireEnv('DATABASE_URL'));
  const template = decodeURIComponent(fileUrl.pathname.slice(1));
  if (!/^[a-z0-9_]{1,63}$/.test(template)) throw new Error('unexpected name of the test database');
  const name = `shivala_it_gw_${randomBytes(8).toString('hex')}`;
  await withAdmin((admin) => admin.query(`CREATE DATABASE "${name}" TEMPLATE "${template}"`));
  const databaseUrl = new URL(fileUrl);
  databaseUrl.pathname = `/${name}`;
  const pools: pg.Pool[] = [];
  const newPool = (): pg.Pool => {
    const created = new pg.Pool({ connectionString: databaseUrl.toString(), max: 6 });
    created.on('error', () => undefined);
    pools.push(created);
    return created;
  };
  const pool = newPool();

  // --- the simulated Bet360: platform (`POST /sim/session`) and wallet, one HTTP server ---
  const walletSecret = randomBytes(32);
  const simulator = createSimulatedBet360({ env: SIMULATION_ENV, keys: { [WALLET_KEY_ID]: walletSecret } });
  const { walletBaseUrl, platformUrl } = await simulator.listen();
  const walletClients: HttpWalletClient[] = [];
  const newWalletClient = (): HttpWalletClient => {
    const client = new HttpWalletClient({ baseUrl: walletBaseUrl, keyId: WALLET_KEY_ID, secret: walletSecret, observer: createWalletCallRecorder(), allowInsecureHttp: true });
    walletClients.push(client);
    return client;
  };
  const observerWallet = newWalletClient();

  // --- private channels, and what goes through them ---
  const suffix = randomBytes(6).toString('hex');
  const broadcastChannel = `shivala-test:gateway-it:broadcast:${suffix}`;
  const sessionsChannel = `shivala-test:gateway-it:sessions:${suffix}`;
  const published: string[] = [];
  const tap = connect();
  tap.on('pmessage', (_pattern: string, _channel: string, raw: string) => {
    published.push(raw);
  });
  await tap.psubscribe(`shivala-test:gateway-it:*:${suffix}*`);

  // What the configuration service does: the configuration is in Redis before the engine starts (D-030).
  const snapshot: GameConfigSnapshot = { configVersion: 1, config, chainWatermark: null, publishedAtMs: Date.now() };
  await redis.set(REDIS_KEYS.gameConfig, JSON.stringify(snapshot));

  // --- the real bets service, its reader of the engine events, its internal HTTP API ---
  const betsAlerts: BetsAlert[] = [];
  const betsRedis = connect();
  const holder: { reader: RedisEngineEventReader | null } = { reader: null };
  const betsSettings = { resubmitAfterMs: 150, debitRetryDelayMs: 20, outcomePollMs: 10, backgroundIntervalMs: 25, creditRetryInitialMs: 10, creditRetryMaxMs: 40, roundClosedResendAfterMs: 100, engineEventGapAlertMs: 2_000, engineEventReadBlockMs: 50, engineEventClaimIdleMs: 400, answerTimeoutMs: 8_000 };
  const service = new BetsService({
    pool: newPool(),
    wallet: newWalletClient(),
    events: new RedisBetsEventSink(betsRedis),
    alerts: { raise: (alert) => betsAlerts.push(alert) },
    broadcaster: new RedisBetsBroadcaster(betsRedis, { channel: broadcastChannel }),
    // R-8 is open: the format here is a test value, so that `feed.cashout` flows.
    maskPlayerName: (playerId) => `${playerId.slice(4, 7)}***`,
    drainEngineEvents: async () => {
      await holder.reader?.drain();
    },
    settings: betsSettings,
  });
  const reader = new RedisEngineEventReader({ redis: betsRedis, consumer: 'gateway-it-bets', apply: (event) => service.applyEngineEvent(event), settings: betsSettings, alerts: { raise: (alert) => betsAlerts.push(alert) }, logger: silentBetsLogger });
  holder.reader = reader;
  await reader.ensureGroup();
  await service.recover();
  service.start();
  await reader.start();
  const betsHttp = createBetsHttpServer(service);
  await betsHttp.listen({ port: 0, host: '127.0.0.1' });
  const betsBaseUrl = `http://127.0.0.1:${String((betsHttp.server.address() as AddressInfo).port)}`;

  const chain = options.chain ?? findChain('default', () => true, 1);
  const gateways: Gateway[] = [];
  const internalSecret = randomBytes(32);

  const stack: Omit<Stack, 'gateway'> & { gateway?: StackGateway } = {
    config,
    redis,
    pool,
    simulator,
    platformUrl,
    chain,
    betsAlerts,
    published,
    engine: null,

    async issueSession(playerId = JON_DO_DEMO_ACCOUNT.playerId, sessionId = null) {
      const { method, path, responseSchema } = SIMULATED_PLATFORM_API.issueSession;
      const answer = await fetch(`${platformUrl}${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ playerId, sessionId }) });
      const session = validate(responseSchema, await answer.json());
      if (answer.status !== 200 || !session.ok) throw new Error(`the simulated platform did not issue a session (HTTP ${String(answer.status)})`);
      return session.value;
    },

    async walletBalance(playerId = JON_DO_DEMO_ACCOUNT.playerId) {
      const answer = await observerWallet.getBalance({ playerId });
      if (answer.outcome !== 'OK') throw new Error(`the wallet did not give the balance: ${answer.outcome}`);
      return answer.balance;
    },

    async startEngine() {
      // The settings of the engine's own connection (a command whose reply was lost is never sent again, D-059), under another name (EC-55).
      const engineRedis = connect({ connectionName: 'gateway-it-engine', lazyConnect: true, autoResendUnfulfilledCommands: false, maxRetriesPerRequest: 0 });
      await engineRedis.connect();
      const engine = await createEngineRuntime({ redis: withPrivateBroadcast(engineRedis, broadcastChannel), engineEpoch: 1, seedChain: chain, publicSalt: PUBLIC_SALT, tickIntervalMs: 2, readBlockMs: 50 });
      await engine.start();
      stack.engine = engine;
      return engine;
    },

    async startGateway(gatewayOptions = {}) {
      const log = new CapturedLog();
      const alerts: GatewayAlert[] = [];
      const wallet = newWalletClient();
      const gateway = new Gateway({
        ...createRedisGatewayPorts({
          redis: connect(),
          subscriber: connect(),
          ...(gatewayOptions.gatewayId === undefined ? {} : { gatewayId: gatewayOptions.gatewayId }),
          channels: { broadcast: broadcastChannel, roomBroadcast: `${broadcastChannel}:room`, sessions: gatewayOptions.sessionsChannel ?? sessionsChannel },
        }),
        // The single-operator bets service (`/internal/v1/`) for the operator of Jon Do (J6-Y1).
        bets: legacyBetsApi(new HttpLegacyBetsClient({ baseUrl: betsBaseUrl, keyId: INTERNAL_KEY_ID, secret: internalSecret, timeoutMs: 10_000, logger: log }), { operatorId: STACK_OPERATOR_ID, currency: 'XOF' }),
        operators: createOperatorRegistry(
          [
            {
              operatorId: STACK_OPERATOR_ID,
              currency: 'XOF',
              live: true,
              wallet,
              verifier: createSessionVerifier({ mode: 'simulated', wallet, alerts: { raise: (alert) => alerts.push(alert) } }),
              fallbackPublicConfig: toOperatorPublicConfig(TEST_OPERATOR_GAME_CONFIGS[STACK_OPERATOR_ID]),
            },
          ],
          STACK_OPERATOR_ID,
        ),
        launcher: gatewayOptions.launcher ?? null,
        logger: log,
        settings: { allowMissingOrigin: true, ...options.gatewaySettings, ...gatewayOptions.settings },
      });
      gateways.push(gateway);
      const port = await gateway.listen(0, '127.0.0.1');
      return { gateway, url: `ws://127.0.0.1:${String(port)}/ws`, log, alerts };
    },

    async close() {
      for (const gateway of gateways) await gateway.close().catch(() => undefined);
      await stack.engine?.stop().catch(() => undefined);
      await betsHttp.close().catch(() => undefined);
      await reader.stop().catch(() => undefined);
      await service.stop().catch(() => undefined);
      for (const client of walletClients) client.close();
      await simulator.close().catch(() => undefined);
      await Promise.all(pools.map((each) => each.end().catch(() => undefined)));
      await redis.flushdb().catch(() => undefined);
      for (const connection of connections) connection.disconnect();
      await withAdmin((admin) => admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)).catch(() => undefined);
    },
  };
  stack.gateway = await stack.startGateway({ gatewayId: 'gw-it-1' });
  return stack as Stack;
}

/** Every value Redis holds in the logical database of the test, as one text: keys, strings, hashes, lists, sets, streams. */
export async function dumpRedis(redis: Redis): Promise<string> {
  const parts: unknown[] = [];
  for (const key of await redis.keys('*')) {
    const type = await redis.type(key);
    if (type === 'string') parts.push([key, await redis.get(key)]);
    else if (type === 'stream') parts.push([key, await redis.xrange(key, '-', '+')]);
    else if (type === 'hash') parts.push([key, await redis.hgetall(key)]);
    else if (type === 'list') parts.push([key, await redis.lrange(key, 0, -1)]);
    else if (type === 'set') parts.push([key, await redis.smembers(key)]);
    else if (type === 'zset') parts.push([key, await redis.zrange(key, 0, -1, 'WITHSCORES')]);
    else parts.push([key, type]);
  }
  return JSON.stringify(parts);
}
