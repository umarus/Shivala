import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import type { BetsEvent, BroadcastAudience, EngineEvent, PlaceBetRequest, ServerMessage } from '@shivala/protocol';
import type { SimulatedWallet, SimulatedWalletSettings, WalletCallName, WalletClient } from '@shivala/wallet-connector';
import { HttpWalletClient, createWalletCallRecorder } from '@shivala/wallet-connector';
import type { SimulatedPlatform } from '@shivala/wallet-connector/simulated';
import { createSimulatedBet360 } from '@shivala/wallet-connector/simulated';
import { Redis } from 'ioredis';
import pg from 'pg';

import type { BetsAlert, BetsEventSink, BetsSettings } from '../ports.js';
import type { BetsServiceDependencies } from '../service.js';
import { BetsService } from '../service.js';
import { EngineDouble } from './engine-double.js';

/**
 * Test bench of the bets service (integration tests, CONVENTIONS §8): the real service on a
 * real PostgreSQL, the real signed HTTP client talking to the simulated wallet on a local
 * ephemeral port, and the engine double. Not exported by the package.
 *
 * Every bench gets a database of its own, cloned from the migrated database the integration
 * command gave to the test file (`DATABASE_URL`), so that no test sees the bets, the cursor or
 * the pending rollbacks of another one. It is dropped by `close()`.
 *
 * D-075: every service of the bench connects with a login of its own that is a member of
 * `shivala_bets` and of nothing else — not with the role of `DATABASE_URL`, which owns the
 * database. What the service can do in these tests is what the role lets it do. `pool`, the
 * connection the TESTS use to prepare and to read the database, keeps the administration role.
 */

const KEY_ID = 'game-crash-test';
/** The two keys that turn the simulated Bet360 on (D-097), given explicitly: the bench never relies on the environment of the process. */
const SIMULATION_ENV = Object.freeze({ NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' });
export const TEST_PLAYER = 'player-1001';
export const OTHER_PLAYER = 'player-2002';

/**
 * Default timeout of a debit or rollback call in the tests: far above what a local call takes,
 * even on a loaded machine. A test that needs a timeout to elapse asks for a shorter one
 * (`debitTimeoutMs`) and must then tolerate one more replay than the fault it injected.
 */
export const TEST_DEBIT_TIMEOUT_MS = 1_000;

export const TEST_SETTINGS: BetsSettings = Object.freeze({
  resubmitAfterMs: 150,
  submissionUnansweredAlertMs: 400,
  debitRetryDelayMs: 20,
  debitAttemptBoundMs: TEST_DEBIT_TIMEOUT_MS + 150,
  answerTimeoutMs: 5_000,
  outcomePollMs: 10,
  rollbackRetryInitialMs: 20,
  rollbackRetryMaxMs: 80,
  backgroundIntervalMs: 25,
  creditRetryInitialMs: 10,
  creditRetryMaxMs: 40,
  creditAlertAfterMs: null,
  roundClosedResendAfterMs: 100,
  engineEventGapAlertMs: 300,
  engineEventReadBlockMs: 50,
  engineEventClaimIdleMs: 400,
  safetyRollbackAfterRefusedDebit: true,
  unknownRoundWaitMs: 0,
  configRefreshIntervalMs: 100,
});

/** One call of the service to the wallet, as seen from the service (monotonic instants). */
export interface ObservedWalletCall {
  readonly call: 'debit' | 'rollback' | 'credit' | 'balance' | 'session';
  readonly txId: string | null;
  readonly startedAt: number;
  /** `null` while the call is in flight. */
  endedAt: number | null;
  outcome: string | null;
}

export interface BetsHarnessOptions {
  readonly walletSettings?: Partial<SimulatedWalletSettings>;
  readonly settings?: Partial<BetsSettings>;
  /** Starting balance of `TEST_PLAYER` and `OTHER_PLAYER`. Default 100 000. */
  readonly balance?: number;
  /** Replaces the stream bets -> engine of the first service (default: the engine double itself). */
  readonly events?: (engine: EngineDouble) => BetsEventSink;
  /** Timeout of a debit and of a rollback call. Default `TEST_DEBIT_TIMEOUT_MS`. */
  readonly debitTimeoutMs?: number;
  /** Timeout of a credit call. Default 2 000 ms. */
  readonly creditTimeoutMs?: number;
  /** Starts the background loop of the first service. Default `true`. */
  readonly background?: boolean;
  /** Dependencies of the first service, over the defaults of the bench. */
  readonly service?: Partial<BetsServiceDependencies>;
  /**
   * Where the engine double writes its events, instead of handing them straight to the
   * service: a real Redis stream, for the tests of the reader.
   */
  readonly engineDeliver?: (event: EngineEvent) => Promise<unknown>;
  /** Wall clock of the engine double (`openedAtMs`, `crashedAtMs`, `voidedAtMs`…): rounds dated in the past (J6-M4). Default `Date.now`. */
  readonly engineNowMs?: () => number;
}

export interface BetsHarness {
  /** Administration connection of the test (fixtures, assertions). Never given to a service. */
  readonly pool: pg.Pool;
  readonly databaseUrl: string;
  /** Connection string of the services of the bench: a login that is a member of `shivala_bets` only (D-075). */
  readonly serviceDatabaseUrl: string;
  /** A pool on `serviceDatabaseUrl`, closed with the bench. */
  newServicePool(): pg.Pool;
  readonly wallet: SimulatedWallet;
  /** The simulated Bet360 platform of the same process as the wallet (D-098): it issues the session tokens of the demonstration accounts. */
  readonly platform: SimulatedPlatform;
  /** Origin that serves `POST /sim/session` (127.0.0.1). */
  readonly platformUrl: string;
  readonly walletClient: WalletClient;
  /** Calls of every service of this bench to the wallet, in the order they started. */
  readonly walletCalls: ObservedWalletCall[];
  readonly engine: EngineDouble;
  /** The first service; the engine events are delivered to it until `deliverEngineEventsTo` says otherwise. */
  readonly service: BetsService;
  /** Alerts raised by every service of this bench. */
  readonly alerts: BetsAlert[];
  /** Messages every service of this bench handed to the broadcast, in order. */
  readonly broadcasts: { readonly audience: BroadcastAudience; readonly message: ServerMessage }[];
  /** Another instance on the same database: a replica, or the service after a restart. */
  newService(overrides?: Partial<BetsServiceDependencies>): BetsService;
  deliverEngineEventsTo(service: BetsService): void;
  /** A valid `placeBet` request with a fresh `requestId`. */
  placeRequest(roundId: string, overrides?: Partial<PlaceBetRequest>): PlaceBetRequest;
  balanceOf(playerId?: string): number | null;
  /** Requests the wallet received for a `txId`, by call. */
  walletRequests(call: WalletCallName, txId: string): number;
  /** Movements the wallet really applied for a `txId`. */
  walletMovements(txId: string): number;
  close(): Promise<void>;
}

const allCalls = (ms: number): Record<WalletCallName, number> => ({ sessionValidate: ms, balance: ms, debit: ms, credit: ms, rollback: ms });

function observe(client: WalletClient, calls: ObservedWalletCall[]): WalletClient {
  const wrap = <TRequest, TResult extends { readonly outcome: string }>(
    call: ObservedWalletCall['call'],
    txIdOf: (request: TRequest) => string | null,
    send: (request: TRequest) => Promise<TResult>,
  ) => {
    return async (request: TRequest): Promise<TResult> => {
      const entry: ObservedWalletCall = { call, txId: txIdOf(request), startedAt: performance.now(), endedAt: null, outcome: null };
      calls.push(entry);
      try {
        const result = await send(request);
        entry.outcome = result.outcome;
        return result;
      } finally {
        entry.endedAt = performance.now();
      }
    };
  };
  return {
    validateSession: wrap('session', () => null, (request) => client.validateSession(request)),
    getBalance: wrap('balance', () => null, (request) => client.getBalance(request)),
    debit: wrap('debit', (request) => request.txId, (request) => client.debit(request)),
    credit: wrap('credit', (request) => request.txId, (request) => client.credit(request)),
    rollback: wrap('rollback', (request) => request.txId, (request) => client.rollback(request)),
  };
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set: run these tests with \`npm run test:integration\` (CONVENTIONS §8)`);
  return value;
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

export async function startBetsHarness(options: BetsHarnessOptions = {}): Promise<BetsHarness> {
  // --- database: a clone of the migrated database of the test file ---
  const fileUrl = new URL(requireEnv('DATABASE_URL'));
  const template = decodeURIComponent(fileUrl.pathname.slice(1));
  const name = `shivala_it_bets_${randomBytes(8).toString('hex')}`;
  if (!/^[a-z0-9_]{1,63}$/.test(template)) throw new Error('unexpected name of the test database');
  await withAdmin((admin) => admin.query(`CREATE DATABASE "${name}" TEMPLATE "${template}"`));
  const databaseUrl = new URL(fileUrl);
  databaseUrl.pathname = `/${name}`;
  // The login of the services: random name and password, created for this bench, dropped with it.
  const login = `shivala_it_login_${randomBytes(8).toString('hex')}`;
  const password = randomBytes(16).toString('hex');
  await withAdmin((admin) => admin.query(`CREATE ROLE "${login}" LOGIN PASSWORD '${password}' IN ROLE shivala_bets`));
  const serviceUrl = new URL(databaseUrl);
  serviceUrl.username = login;
  serviceUrl.password = password;
  const pools: pg.Pool[] = [];
  const newPool = (url: URL = databaseUrl): pg.Pool => {
    const pool = new pg.Pool({ connectionString: url.toString(), max: 12 });
    pool.on('error', () => undefined);
    pools.push(pool);
    return pool;
  };
  const pool = newPool();

  // --- wallet: the real client against the simulated wallet, over HTTP ---
  const secret = randomBytes(32);
  const debitTimeoutMs = options.debitTimeoutMs ?? TEST_DEBIT_TIMEOUT_MS;
  // The simulated Bet360 (wallet and platform on one local server), with the demonstration account Jon Do.
  const simulator = createSimulatedBet360({ keys: { [KEY_ID]: secret }, env: SIMULATION_ENV, ...(options.walletSettings === undefined ? {} : { settings: options.walletSettings }) });
  const wallet = simulator.wallet;
  wallet.ledger.setBalance(TEST_PLAYER, options.balance ?? 100_000);
  wallet.ledger.setBalance(OTHER_PLAYER, options.balance ?? 100_000);
  const { walletBaseUrl: baseUrl, platformUrl } = await simulator.listen();
  const httpClient = new HttpWalletClient({
    baseUrl,
    keyId: KEY_ID,
    secret,
    observer: createWalletCallRecorder(),
    allowInsecureHttp: true,
    timeoutsMs: { ...allCalls(2_000), debit: debitTimeoutMs, rollback: debitTimeoutMs, credit: options.creditTimeoutMs ?? 2_000 },
  });
  const walletCalls: ObservedWalletCall[] = [];
  const walletClient = observe(httpClient, walletCalls);

  // --- engine double and services ---
  const alerts: BetsAlert[] = [];
  const broadcasts: { readonly audience: BroadcastAudience; readonly message: ServerMessage }[] = [];
  const services: BetsService[] = [];
  let target: BetsService | null = null;
  const engine = new EngineDouble({
    ...(options.engineNowMs === undefined ? {} : { nowMs: options.engineNowMs }),
    deliver:
      options.engineDeliver ??
      (async (event) => {
        if (target === null) throw new Error('no service receives the engine events');
        await target.applyEngineEvent(event);
      }),
  });
  const newService = (overrides: Partial<BetsServiceDependencies> = {}): BetsService => {
    const service = new BetsService({
      pool: newPool(serviceUrl),
      wallet: walletClient,
      events: engine,
      alerts: { raise: (alert) => alerts.push(alert) },
      broadcaster: { publish: (audience, message) => broadcasts.push({ audience, message }) },
      drainEngineEvents: () => engine.drain(),
      ...overrides,
      settings: { ...TEST_SETTINGS, debitAttemptBoundMs: debitTimeoutMs + 150, ...options.settings, ...overrides.settings },
    });
    services.push(service);
    return service;
  };
  const service = newService({ ...options.service, ...(options.events === undefined ? {} : { events: options.events(engine) }) });
  target = service;
  if (options.background !== false) service.start();

  let requests = 0;
  return {
    pool,
    databaseUrl: databaseUrl.toString(),
    serviceDatabaseUrl: serviceUrl.toString(),
    newServicePool: () => newPool(serviceUrl),
    wallet,
    platform: simulator.platform,
    platformUrl,
    walletClient,
    walletCalls,
    engine,
    service,
    alerts,
    broadcasts,
    newService,
    deliverEngineEventsTo: (next) => {
      target = next;
    },
    placeRequest: (roundId, overrides = {}) => ({
      requestId: `req-${String(++requests)}-${randomBytes(4).toString('hex')}`,
      playerId: TEST_PLAYER,
      roundId,
      slot: 1,
      amount: 1_000,
      autoCashoutCents: null,
      ...overrides,
    }),
    balanceOf: (playerId = TEST_PLAYER) => wallet.ledger.balanceOf(playerId),
    walletRequests: (call, txId) => wallet.receivedRequests().filter((request) => request.call === call && request.txId === txId).length,
    walletMovements: (txId) => wallet.ledger.movements().filter((movement) => movement.txId === txId).length,
    close: async () => {
      await Promise.all(services.map((each) => each.stop()));
      httpClient.close();
      await wallet.close();
      await Promise.all(pools.map((each) => each.end()));
      await withAdmin(async (admin) => {
        await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
        await admin.query(`DROP ROLE IF EXISTS "${login}"`);
      });
    },
  };
}

/**
 * The Redis connection handed to a REAL engine run by a test of this package: the settings of
 * `connectEngineRedis` of `@shivala/engine` (a command whose reply was lost is never sent
 * again, no silent retry: D-059) under ANOTHER connection name. `CLIENT LIST` and `CLIENT KILL`
 * see every logical database of the server: a test of the engine package cuts "the" blocked
 * connection named `shivala-engine`, and the bench of the tester waits while one exists (EC-55).
 * An engine of our tests must be neither.
 */
export async function connectTestEngineRedis(url: string): Promise<Redis> {
  const redis = new Redis(url, { connectionName: 'bets-it-engine', lazyConnect: true, autoResendUnfulfilledCommands: false, maxRetriesPerRequest: 0 });
  redis.on('error', () => undefined);
  await redis.connect();
  return redis;
}

/** Polls `read` until `accept` holds; fails with the last value after `timeoutMs`. Real time: integration tests only. */
export async function eventually<T>(read: () => Promise<T> | T, accept: (value: T) => boolean, timeoutMs = 4_000): Promise<T> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (accept(value)) return value;
    if (performance.now() >= deadline) throw new Error(`condition not met after ${String(timeoutMs)} ms; last value: ${JSON.stringify(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

export const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** A sink that hands every event to `next` after `before` ran: to observe the database at the instant of the write. */
export function observedSink(next: BetsEventSink, before: (event: BetsEvent) => Promise<void>): BetsEventSink {
  return {
    write: async (event) => {
      await before(event);
      await next.write(event);
    },
  };
}

// ---------------------------------------------------------------------------
// Readers shared by the tests of the outcome of a round (J2-M4)
// ---------------------------------------------------------------------------

export interface BetState {
  readonly status: string;
  readonly trigger: string | null;
  readonly multiplier: number | null;
  readonly payout: number | null;
}

/** A bet as the database has it, or `null`. */
export async function readBet(pool: pg.Pool, betId: string): Promise<BetState | null> {
  const { rows } = await pool.query<{ status: string; status_trigger: string | null; cashout_multiplier: string | null; payout: string | null }>(
    `SELECT status, status_trigger, cashout_multiplier, payout FROM bets WHERE id = $1`,
    [betId],
  );
  const row = rows[0];
  if (row === undefined) return null;
  return { status: row.status, trigger: row.status_trigger, multiplier: row.cashout_multiplier === null ? null : Number(row.cashout_multiplier), payout: row.payout === null ? null : Number(row.payout) };
}

export interface WalletTxState {
  readonly status: string;
  readonly attempts: number;
  readonly amount: number;
  readonly walletCode: string | null;
}

/** A wallet movement as the database has it, or `null` when it was never recorded. */
export async function readWalletTx(pool: pg.Pool, txId: string): Promise<WalletTxState | null> {
  const { rows } = await pool.query<{ status: string; attempts: number; amount: string; wallet_code: string | null }>(`SELECT status, attempts, amount, wallet_code FROM wallet_tx WHERE tx_id = $1`, [txId]);
  const row = rows[0];
  return row === undefined ? null : { status: row.status, attempts: row.attempts, amount: Number(row.amount), walletCode: row.wallet_code };
}

/** Places a bet and requires it to be accepted (`ACTIVE`). Returns its identifier. */
export async function acceptBet(h: BetsHarness, roundId: string, overrides: Partial<PlaceBetRequest> = {}): Promise<string> {
  const response = await h.service.placeBet(h.placeRequest(roundId, overrides));
  if (response.outcome !== 'ACCEPTED') throw new Error(`the bet should have been accepted, got ${response.code}`);
  return response.bet.betId;
}

/** Waits until a wallet movement reaches `status`; returns it. */
export function walletTxSettles(h: BetsHarness, txId: string, status = 'SUCCEEDED'): Promise<WalletTxState | null> {
  return eventually(() => readWalletTx(h.pool, txId), (tx) => tx?.status === status);
}
