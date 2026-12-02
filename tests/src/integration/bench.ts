import { createHash, randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { BetsService, RedisBetsBroadcaster, RedisBetsEventSink, RedisEngineEventReader } from '@shivala/bets';
import type { BetsAlert, BetsServiceDependencies, BetsSettings } from '@shivala/bets';
import { ManualClock, createEngineRuntime } from '@shivala/engine';
import type { Clock, EngineRuntime } from '@shivala/engine';
import { buildSeedChain } from '@shivala/fairness';
import type { SeedChain } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import { REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS, TEST_GAME_CONFIG } from '@shivala/protocol';
import type { BetsEvent, EngineEvent, GameConfig, GameConfigSnapshot, ServerMessage } from '@shivala/protocol';
import { HttpWalletClient, createSimulatedWallet, createWalletCallRecorder } from '@shivala/wallet-connector';
import type { SimulatedWallet, SimulatedWalletSettings, WalletCallName, WalletCallRecorder, WalletClient } from '@shivala/wallet-connector';
import { Redis } from 'ioredis';
import pg from 'pg';

/**
 * J2-S1 — the tester's own bench (docs/TEST-REPORT.md §9). It assembles, without any double:
 *
 * - the REAL engine (`createEngineRuntime` of `@shivala/engine`), on a manual or on the real clock;
 * - one or several REAL bets services (`BetsService`, its Redis reader, its Redis sink and its
 *   Redis broadcaster) on PostgreSQL;
 * - the real signed HTTP client talking to the simulated wallet.
 *
 * The bench plays the two neighbours that do not exist yet (the gateway: it writes
 * `gateway.cashout_requested`; the configuration service of J2-M5: it publishes the
 * configuration key before the engine starts) and it OBSERVES, from outside the services:
 * every entry of the three streams, every message of the broadcast channel, every key of the
 * Redis database, the books of the simulated wallet and the tables of the database.
 *
 * It shares nothing with the benches of the developers (`services/bets/src/testing`,
 * `services/engine/src/testing/redis-harness.ts`), which it neither imports nor copies.
 */

export const PUBLIC_SALT = 'j2-s1-fictitious-public-salt';
const KEY_ID = 'j2-s1-test-key';
/** Consumer group of the engine on its two input streams (read from Redis by the bench, not imported). */
export const ENGINE_GROUP = 'engine';
/** Field of a stream entry that carries the JSON of the message (decision of 2026-11-30). */
export const PAYLOAD_FIELD = 'payload';

export const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(`${name} is not set: run these tests with \`npm run test:integration\``);
  }
  return value;
}

/** Durations short enough for hundreds of rounds, and a fast curve (2.00x after 231 ms). Test values only. */
export const FAST_CONFIG: GameConfig = Object.freeze({
  ...TEST_GAME_CONFIG,
  bettingDurationMs: 1_000,
  crashedDurationMs: 100,
  growthRatePerMs: 0.003,
  syncIntervalMs: 250,
  betIntakeGuardMs: 50,
});

/** Tunings of the bets service for tests: short pauses, nothing that changes a rule of the game. */
export const FAST_BETS_SETTINGS: BetsSettings = Object.freeze({
  resubmitAfterMs: 150,
  submissionUnansweredAlertMs: 20_000,
  debitRetryDelayMs: 20,
  debitAttemptBoundMs: 1_150,
  answerTimeoutMs: 8_000,
  outcomePollMs: 10,
  rollbackRetryInitialMs: 20,
  rollbackRetryMaxMs: 80,
  backgroundIntervalMs: 25,
  creditRetryInitialMs: 10,
  creditRetryMaxMs: 40,
  creditAlertAfterMs: null,
  roundClosedResendAfterMs: 100,
  engineEventGapAlertMs: 2_000,
  engineEventReadBlockMs: 50,
  engineEventClaimIdleMs: 400,
});

export interface StreamEntry<T> {
  readonly id: string;
  /** Raw JSON text of the payload, as stored in Redis. */
  readonly raw: string;
  readonly value: T;
  /** `performance.now()` at which the bench first read the entry. */
  readonly seenAt: number;
}

export interface BroadcastSeen {
  /** Wall clock (ms) at which the subscriber of the bench received the message. */
  readonly atMs: number;
  readonly seenAt: number;
  readonly raw: string;
  readonly audience: { readonly kind: string; readonly playerId?: string };
  readonly message: ServerMessage;
}

/** Everything the bench reads from outside the services. Refreshed by `refresh()`. */
export class Tap {
  readonly engineEvents: StreamEntry<EngineEvent>[] = [];
  readonly betsEvents: StreamEntry<BetsEvent>[] = [];
  readonly commands: StreamEntry<{ type: string; requestId: string; betId: string; playerId: string }>[] = [];
  readonly broadcast: BroadcastSeen[] = [];
  readonly #redis: Redis;
  #cursors: Record<string, string> = {};

  constructor(redis: Redis) {
    this.#redis = redis;
  }

  async #read<T>(stream: string, into: StreamEntry<T>[]): Promise<void> {
    const after = this.#cursors[stream];
    const entries = await this.#redis.xrange(stream, after === undefined ? '-' : `(${after}`, '+');
    const seenAt = performance.now();
    for (const [id, fields] of entries) {
      const index = fields.indexOf(PAYLOAD_FIELD);
      const raw = index >= 0 ? (fields[index + 1] ?? '') : '';
      into.push({ id, raw, value: JSON.parse(raw === '' ? 'null' : raw) as T, seenAt });
      this.#cursors[stream] = id;
    }
  }

  #refreshing: Promise<void> = Promise.resolve();

  /**
   * Reads what was appended since the last call. One read at a time (J3-S0): two concurrent
   * calls would start from the same cursor and record the same entries twice.
   */
  refresh(): Promise<void> {
    const once = async (): Promise<void> => {
      await Promise.all([
        this.#read(REDIS_STREAMS.engineEvents, this.engineEvents),
        this.#read(REDIS_STREAMS.betsEvents, this.betsEvents),
        this.#read(REDIS_STREAMS.engineCommands, this.commands),
      ]);
    };
    const next = this.#refreshing.then(once, once);
    this.#refreshing = next.catch(() => undefined);
    return next;
  }

  /** Engine events of one type, in stream order. */
  events<K extends EngineEvent['type']>(type: K): Extract<EngineEvent, { type: K }>[] {
    return this.engineEvents.map((entry) => entry.value).filter((event): event is Extract<EngineEvent, { type: K }> => event.type === type);
  }

  betsOf<K extends BetsEvent['type']>(type: K): Extract<BetsEvent, { type: K }>[] {
    return this.betsEvents.map((entry) => entry.value).filter((event): event is Extract<BetsEvent, { type: K }> => event.type === type);
  }
}

export interface BetsNode {
  readonly name: string;
  readonly service: BetsService;
  readonly reader: RedisEngineEventReader;
  readonly redis: Redis;
  readonly pool: pg.Pool;
  /** Stops the service and its reader, closes its connections: a clean stop. */
  stop(): Promise<void>;
}

export interface BenchOptions {
  readonly config?: GameConfig;
  /** Starting balance of every player the test names. */
  readonly players: Readonly<Record<string, number>>;
  /** `MANUAL` (default): the engine runs on a clock the test moves; `REAL`: on the system clock. */
  readonly clock?: 'MANUAL' | 'REAL';
  /** Label the fictitious seed chain is derived from: one chain per test, deterministic. */
  readonly chainLabel: string;
  readonly chainLength?: number;
  readonly walletSettings?: Partial<SimulatedWalletSettings>;
  readonly betsSettings?: Partial<BetsSettings>;
  /** Timeout of the wallet calls of the bets service, in milliseconds. */
  readonly walletTimeoutsMs?: Partial<Record<WalletCallName, number>>;
  /** Do not start an engine: the test starts its own (`startEngine`). */
  readonly withoutEngine?: boolean;
  /** Number of bets services started at once in this process (default 1; 0: none, the test starts real processes). */
  readonly betsNodes?: number;
  readonly betsOverrides?: Partial<BetsServiceDependencies>;
  /**
   * `false`: the bets services do NOT read the engine events stream themselves; the test hands
   * them the events through `courier` (out of order, duplicated, to several instances).
   */
  readonly readers?: boolean;
  /**
   * J3-S0 — `true`: the bets services connect to PostgreSQL under a LOGIN that is only a member
   * of the group role `shivala_bets` (D-075, D-085), as in production, instead of the
   * super-user of the bench. The bench itself keeps its super-user connection to OBSERVE.
   */
  readonly betsUnderRestrictedRole?: boolean;
}

export interface Bench {
  readonly config: GameConfig;
  readonly redisUrl: string;
  readonly databaseUrl: string;
  /** The URL the bets services connect with: the same, or the restricted login (`betsUnderRestrictedRole`). */
  readonly betsDatabaseUrl: string;
  /** Connection of the bench itself: observation, and the commands of the gateway it plays. */
  readonly redis: Redis;
  readonly pool: pg.Pool;
  readonly wallet: SimulatedWallet;
  readonly walletClient: WalletClient;
  readonly walletRecorder: WalletCallRecorder;
  /** What a separate process needs to reach the simulated wallet (`service-process.ts`). */
  readonly walletAccess: { readonly baseUrl: string; readonly keyId: string; readonly secretHex: string };
  readonly chain: SeedChain;
  readonly chainLabel: string;
  readonly chainLength: number;
  readonly clock: ManualClock | null;
  readonly tap: Tap;
  readonly alerts: BetsAlert[];
  /** Every line the engines and the bets services wrote to their journal, as JSON text. */
  readonly logs: { readonly from: string; readonly seenAt: number; readonly text: string }[];
  readonly channel: string;
  /** The bets services alive, in start order. `bets` is the first one. */
  readonly nodes: BetsNode[];
  readonly bets: BetsService;
  /** The engine in charge, or `null` when none runs. */
  engine: EngineRuntime | null;
  /** Delivers the engine events to the bets services when they do not read the stream (`readers: false`). */
  courier: (() => Promise<void>) | null;
  startEngine(engineEpoch: number, options?: { readonly clock?: Clock; readonly manual?: boolean }): Promise<EngineRuntime>;
  startBetsNode(name: string, overrides?: Partial<BetsServiceDependencies>): Promise<BetsNode>;
  /** One turn of what the test drives by hand: the manual engine, the readers, the taps. */
  pump(): Promise<void>;
  /** Pumps until `done()` holds. Throws with `what` after `timeoutMs`. */
  until(what: string, done: () => boolean | Promise<boolean>, timeoutMs?: number): Promise<void>;
  /** Pumps until `promise` settles, and returns its value. */
  drive<T>(promise: Promise<T>, timeoutMs?: number): Promise<T>;
  /** Pumps until the engine has consumed and acknowledged everything written to its two input streams. */
  engineIdle(): Promise<void>;
  /** Writes `gateway.cashout_requested`, as the gateway will (D-036). Returns the stream id. */
  requestCashout(input: { readonly betId: string; readonly playerId: string; readonly requestId: string }): Promise<string>;
  /** Waits until no wallet movement is left `PENDING` in the database. */
  noPendingMovement(timeoutMs?: number): Promise<void>;
  close(): Promise<void>;
}

/** The engine's connection, with the ONE argument naming the broadcast channel replaced by a channel private to the test. */
export function withPrivateBroadcast(redis: Redis, channel: string): Redis {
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

/**
 * The Redis connection handed to an engine of the bench: the very settings of
 * `connectEngineRedis` (a command whose reply was lost is never sent again, no silent retry,
 * D-059), under ANOTHER connection name. The name matters: `CLIENT LIST` and `CLIENT KILL` are
 * server-wide, and a test of the engine package kills "the" blocked connection named
 * `shivala-engine` whatever logical database it uses (EC-55): an engine of this bench running
 * at the same time in another test file would be cut by it.
 */
export async function connectBenchEngineRedis(url: string): Promise<Redis> {
  const redis = new Redis(url, { connectionName: 'j2-s1-bench-engine', lazyConnect: true, autoResendUnfulfilledCommands: false, maxRetriesPerRequest: 0 });
  redis.on('error', () => undefined);
  await redis.connect();
  return redis;
}

/**
 * J3-S0 (2026-12-02): the workaround of EC-55 is REMOVED. Until J3-CK1 a bench waited here for
 * the Redis server to be "quiet" (no connection in `MONITOR`, no engine named `shivala-engine`),
 * up to five minutes, because suites of the engine package acted on the whole server. Those
 * suites now run alone in the exclusive pass (D-088); nothing waits any more. The constant is
 * kept at 0 so that the timeout of each test still reads "what it waited for + its own time".
 */
export const QUIET_SERVER_WAIT_MS = 0;

export function fictitiousChain(label: string, length: number): SeedChain {
  const origin = createHash('sha256').update(`j2-s1 fictitious chain: ${label}`).digest('hex');
  return buildSeedChain(origin, length, { hash: nodeHashProvider });
}

export async function startBench(options: BenchOptions): Promise<Bench> {
  const config = options.config ?? FAST_CONFIG;
  const redisUrl = requireEnv('REDIS_URL');
  const connections: Redis[] = [];
  const connect = (): Redis => {
    const connection = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
    connection.on('error', () => undefined);
    connections.push(connection);
    return connection;
  };
  const redis = connect();
  await redis.flushdb();

  // --- database: a clone of the migrated database of the test file ---
  const fileUrl = new URL(requireEnv('DATABASE_URL'));
  const template = decodeURIComponent(fileUrl.pathname.slice(1));
  const name = `shivala_it_s1_${randomBytes(8).toString('hex')}`;
  if (!/^[a-z0-9_]{1,63}$/.test(template)) {
    throw new Error('unexpected name of the test database');
  }
  await withAdmin((admin) => admin.query(`CREATE DATABASE "${name}" TEMPLATE "${template}"`));
  const databaseUrl = new URL(fileUrl);
  databaseUrl.pathname = `/${name}`;
  const pools: pg.Pool[] = [];
  const newPool = (): pg.Pool => {
    // Small pools: the server allows 100 connections for every test file running at once.
    const created = new pg.Pool({ connectionString: databaseUrl.toString(), max: 4 });
    created.on('error', () => undefined);
    pools.push(created);
    return created;
  };
  const pool = newPool();
  let restrictedLogin: string | null = null;
  let betsDatabaseUrl = databaseUrl.toString();
  if (options.betsUnderRestrictedRole === true) {
    restrictedLogin = `s1_bets_${randomBytes(6).toString('hex')}`;
    const password = randomBytes(12).toString('hex');
    const login = restrictedLogin;
    await withAdmin((admin) => admin.query(`CREATE ROLE "${login}" LOGIN PASSWORD '${password}' IN ROLE shivala_bets`));
    const restricted = new URL(databaseUrl);
    restricted.username = login;
    restricted.password = password;
    betsDatabaseUrl = restricted.toString();
  }
  const newBetsPool = (): pg.Pool => {
    const created = new pg.Pool({ connectionString: betsDatabaseUrl, max: 4 });
    created.on('error', () => undefined);
    pools.push(created);
    return created;
  };

  // --- wallet ---
  const secret = randomBytes(32);
  const wallet = createSimulatedWallet({ keys: { [KEY_ID]: secret }, env: { NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' }, ...(options.walletSettings === undefined ? {} : { settings: options.walletSettings }) });
  for (const [playerId, balance] of Object.entries(options.players)) {
    wallet.ledger.setBalance(playerId, balance);
  }
  const baseUrl = await wallet.listen();
  const walletRecorder = createWalletCallRecorder();
  const walletClient = new HttpWalletClient({
    baseUrl,
    keyId: KEY_ID,
    secret,
    observer: walletRecorder,
    allowInsecureHttp: true,
    timeoutsMs: { sessionValidate: 2_000, balance: 2_000, debit: 1_000, rollback: 1_000, credit: 2_000, ...options.walletTimeoutsMs },
  });

  // --- observation ---
  const channel = `shivala-test:j2-s1:${randomBytes(6).toString('hex')}`;
  const tap = new Tap(redis);
  const subscriber = connect();
  subscriber.on('message', (_channel: string, raw: string) => {
    const envelope = JSON.parse(raw) as { audience: BroadcastSeen['audience']; message: ServerMessage };
    tap.broadcast.push({ atMs: Date.now(), seenAt: performance.now(), raw, audience: envelope.audience, message: envelope.message });
  });
  await subscriber.subscribe(channel);

  // What J2-M5 will do: the configuration is in Redis before the engine starts (D-030).
  const snapshot: GameConfigSnapshot = { configVersion: 1, config, chainWatermark: null, publishedAtMs: Date.now() };
  await redis.set(REDIS_KEYS.gameConfig, JSON.stringify(snapshot));

  const chain = fictitiousChain(options.chainLabel, options.chainLength ?? 2_048);
  const manualClock = (options.clock ?? 'MANUAL') === 'MANUAL' ? new ManualClock() : null;
  const alerts: BetsAlert[] = [];
  const logs: Bench['logs'] = [];
  const journal = (from: string) => {
    const write = (level: string) => (event: string, context: Readonly<Record<string, unknown>>): void => {
      logs.push({ from, seenAt: performance.now(), text: JSON.stringify({ level, event, ...context }) });
    };
    return { debug: write('debug'), info: write('info'), warn: write('warn'), error: write('error') };
  };
  const nodes: BetsNode[] = [];
  let manualEngine = false;
  let closed = false;

  const bench: Bench = {
    config,
    redisUrl,
    databaseUrl: databaseUrl.toString(),
    betsDatabaseUrl,
    redis,
    pool,
    wallet,
    walletClient,
    walletRecorder,
    walletAccess: { baseUrl, keyId: KEY_ID, secretHex: secret.toString('hex') },
    chain,
    chainLabel: options.chainLabel,
    chainLength: options.chainLength ?? 2_048,
    clock: manualClock,
    tap,
    alerts,
    logs,
    channel,
    nodes,
    get bets(): BetsService {
      const first = nodes[0];
      if (first === undefined) {
        throw new Error('no bets service is running');
      }
      return first.service;
    },
    engine: null,
    courier: null,

    async startEngine(engineEpoch, engineOptions = {}) {
      const engineRedis = await connectBenchEngineRedis(redisUrl);
      connections.push(engineRedis);
      const clock = engineOptions.clock ?? manualClock ?? undefined;
      const manual = engineOptions.manual ?? manualClock !== null;
      const engine = await createEngineRuntime({
        redis: withPrivateBroadcast(engineRedis, channel),
        engineEpoch,
        seedChain: chain,
        publicSalt: PUBLIC_SALT,
        logger: journal(`engine-${String(engineEpoch)}`),
        ...(clock === undefined ? {} : { clock }),
        tickIntervalMs: 2,
        readBlockMs: 50,
      });
      if (manual) {
        await engine.startManual();
      } else {
        await engine.start();
      }
      manualEngine = manual;
      bench.engine = engine;
      return engine;
    },

    async startBetsNode(nodeName, overrides = {}) {
      const nodeRedis = connect();
      const nodePool = newBetsPool();
      // The reader is created after the service (it applies through it) and used by it (drain).
      const holder: { reader: RedisEngineEventReader | null } = { reader: null };
      // On the manual clock the test decides when time passes: a request waits for its answer
      // for a minute instead of giving up after 8 s of real time.
      const settings = { ...FAST_BETS_SETTINGS, ...(manualClock === null ? {} : { answerTimeoutMs: QUIET_SERVER_WAIT_MS + 60_000 }), ...options.betsSettings, ...overrides.settings };
      const service = new BetsService({
        pool: nodePool,
        wallet: walletClient,
        events: new RedisBetsEventSink(nodeRedis),
        alerts: { raise: (alert) => alerts.push(alert) },
        logger: journal(nodeName),
        broadcaster: new RedisBetsBroadcaster(nodeRedis, { channel }),
        drainEngineEvents: async () => {
          if (options.readers === false) {
            await bench.courier?.();
          } else {
            await holder.reader?.drain();
          }
        },
        ...(manualClock === null ? {} : { clock: { nowMs: () => manualClock.wallClockMs() } }),
        ...options.betsOverrides,
        ...overrides,
        settings,
      });
      const reader = new RedisEngineEventReader({
        redis: nodeRedis,
        consumer: nodeName,
        apply: (event) => service.applyEngineEvent(event),
        settings,
        alerts: { raise: (alert) => alerts.push(alert) },
        logger: journal(`${nodeName}-reader`),
      });
      holder.reader = reader;
      await reader.ensureGroup();
      await service.recover();
      service.start();
      if (options.readers !== false) {
        await reader.start();
      }
      let stopped = false;
      const node: BetsNode = {
        name: nodeName,
        service,
        reader,
        redis: nodeRedis,
        pool: nodePool,
        stop: async () => {
          if (stopped) {
            return;
          }
          stopped = true;
          await reader.stop();
          await service.stop();
          const at = nodes.indexOf(node);
          if (at >= 0) {
            nodes.splice(at, 1);
          }
        },
      };
      nodes.push(node);
      return node;
    },

    async pump() {
      if (manualEngine && bench.engine !== null && bench.engine.stopReason === null) {
        await bench.engine.step();
      }
      if (options.readers === false) {
        await tap.refresh();
        await bench.courier?.();
      } else {
        await Promise.all(nodes.map((node) => node.reader.pump().catch(() => undefined)));
      }
      await tap.refresh();
    },

    async until(what, done, timeoutMs = 15_000) {
      const deadline = performance.now() + timeoutMs;
      for (;;) {
        await bench.pump();
        if (await done()) {
          return;
        }
        if (performance.now() > deadline) {
          throw new Error(`not reached after ${String(timeoutMs)} ms: ${what}; engine: ${JSON.stringify(bench.engine?.status ?? null)}, stop: ${String(bench.engine?.stopReason ?? null)}`);
        }
        // Not faster: every turn reads three streams, and `MONITOR`-based tests of other files see it all.
        await pause(4);
      }
    },

    async drive(promise, timeoutMs = 30_000) {
      let settled = false;
      const watched = promise.finally(() => {
        settled = true;
      });
      // The rejection, if any, is reported by the `await` below.
      watched.catch(() => undefined);
      await bench.until('a driven call settles', () => settled, timeoutMs);
      return watched;
    },

    async engineIdle() {
      await bench.until('the engine has consumed its inputs', async () => {
        for (const stream of [REDIS_STREAMS.betsEvents, REDIS_STREAMS.engineCommands]) {
          const length = await redis.xlen(stream);
          if (length === 0) {
            continue;
          }
          const groups = (await redis.xinfo('GROUPS', stream)) as unknown[][];
          const group = groups.map((fields) => Object.fromEntries(pairs(fields))).find((candidate) => candidate['name'] === ENGINE_GROUP);
          if (group === undefined || Number(group['pending']) !== 0 || Number(group['lag'] ?? 0) !== 0) {
            return false;
          }
        }
        return true;
      });
    },

    async requestCashout({ betId, playerId, requestId }) {
      const command = { type: 'gateway.cashout_requested', requestId, playerId, betId, gatewayReceivedAtMs: Date.now() };
      return (await redis.xadd(REDIS_STREAMS.engineCommands, '*', PAYLOAD_FIELD, JSON.stringify(command))) ?? '';
    },

    async noPendingMovement(timeoutMs = 20_000) {
      await bench.until(
        'no wallet movement is left PENDING',
        async () => (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM wallet_tx WHERE status = 'PENDING'`)).rows[0]?.n === 0,
        timeoutMs,
      );
    },

    async close() {
      if (closed) {
        return;
      }
      closed = true;
      await bench.engine?.stop().catch(() => undefined);
      for (const node of [...nodes]) {
        await node.stop().catch(() => undefined);
      }
      walletClient.close();
      await wallet.close();
      await Promise.all(pools.map((each) => each.end().catch(() => undefined)));
      await redis.flushdb().catch(() => undefined);
      for (const connection of connections) {
        connection.disconnect();
      }
      await withAdmin((admin) => admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`));
      if (restrictedLogin !== null) {
        const login = restrictedLogin;
        await withAdmin((admin) => admin.query(`DROP ROLE IF EXISTS "${login}"`)).catch(() => undefined);
      }
    },
  };

  const nodeCount = options.betsNodes ?? 1;
  for (let index = 0; index < nodeCount; index += 1) {
    await bench.startBetsNode(`bets-${String(index + 1)}`);
  }
  if (options.withoutEngine !== true) {
    await bench.startEngine(1);
  }
  return bench;
}

function pairs(fields: unknown[]): [string, unknown][] {
  const out: [string, unknown][] = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    out.push([String(fields[index]), fields[index + 1]]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The tester's own books
// ---------------------------------------------------------------------------

export interface WalletTotals {
  readonly debits: number;
  readonly credits: number;
  readonly rollbacks: number;
}

/** Sums of the movements the simulated wallet really applied. */
export function walletTotals(wallet: SimulatedWallet): WalletTotals {
  let debits = 0;
  let credits = 0;
  let rollbacks = 0;
  for (const movement of wallet.ledger.movements()) {
    if (movement.type === 'DEBIT') {
      debits += movement.amount;
    } else if (movement.type === 'CREDIT') {
      credits += movement.amount;
    } else {
      rollbacks += movement.amount;
    }
  }
  return { debits, credits, rollbacks };
}

/**
 * Per bet identifier, what the wallet applied. The accounting rule of the J2-S1 sheet: at most
 * one movement of each type per bet, and never a credit and a rollback together.
 */
export function movementsByBet(wallet: SimulatedWallet): Map<string, { debit: number[]; credit: number[]; rollback: number[] }> {
  const byBet = new Map<string, { debit: number[]; credit: number[]; rollback: number[] }>();
  for (const movement of wallet.ledger.movements()) {
    const separator = movement.txId.lastIndexOf(':');
    const betId = movement.txId.slice(0, separator);
    const entry = byBet.get(betId) ?? { debit: [], credit: [], rollback: [] };
    byBet.set(betId, entry);
    if (movement.type === 'DEBIT') {
      entry.debit.push(movement.amount);
    } else if (movement.type === 'CREDIT') {
      entry.credit.push(movement.amount);
    } else {
      entry.rollback.push(movement.amount);
    }
  }
  return byBet;
}

/** Violations of the per-bet accounting rule in the books of the wallet. Empty when the books are sound. */
export function movementRuleViolations(wallet: SimulatedWallet): string[] {
  const violations: string[] = [];
  for (const [betId, entry] of movementsByBet(wallet)) {
    if (entry.debit.length > 1 || entry.credit.length > 1 || entry.rollback.length > 1) {
      violations.push(`${betId}: more than one movement of a type (${JSON.stringify(entry)})`);
    }
    if (entry.credit.length > 0 && entry.rollback.length > 0) {
      violations.push(`${betId}: a credit AND a rollback`);
    }
    if (entry.debit.length === 0 && entry.credit.length > 0) {
      violations.push(`${betId}: a credit without a debit`);
    }
    if (entry.rollback.length > 0 && entry.debit.length > 0 && entry.rollback[0] !== entry.debit[0]) {
      violations.push(`${betId}: a rollback of another amount than its debit`);
    }
  }
  return violations;
}

/** The multiplier of the curve at `elapsedMs`, in hundredths, rounded down (SPEC §2, D-021). The tester's own formula. */
export function curveCentsAt(elapsedMs: number, growthRatePerMs: number): number {
  return Math.floor(100 * Math.exp(growthRatePerMs * elapsedMs));
}

/** Milliseconds after the start at which the curve reaches `cents` (the tester's own formula). */
export function instantOfCents(cents: number, growthRatePerMs: number): number {
  return Math.log(cents / 100) / growthRatePerMs;
}

/** First hundredth at which `amount x multiplier` reaches the cap (D-032): the forced cashout of a bet. */
export function forcedCentsOf(amount: number, maxPayoutPerBet: number): number {
  return Math.ceil((maxPayoutPerBet * 100) / amount);
}

/** Gain of a cashout (D-021, D-032): rounded down to the franc, never above the cap. */
export function payoutOf(amount: number, multiplierCents: number, maxPayoutPerBet: number): number {
  const exact = (BigInt(amount) * BigInt(multiplierCents)) / 100n;
  return Number(exact < BigInt(maxPayoutPerBet) ? exact : BigInt(maxPayoutPerBet));
}
