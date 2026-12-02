import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

import type { EngineRuntime } from '@shivala/engine';
import { ManualClock, STREAM_PAYLOAD_FIELD as ENGINE_STREAM_PAYLOAD_FIELD, createEngineRuntime } from '@shivala/engine';
import type { SeedChain } from '@shivala/fairness';
import { buildSeedChain, computeCrashPoint, elapsedMsToReach } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import type { PlaceBetResponse } from '@shivala/protocol';
import { BETS_INTERNAL_API, REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS, TEST_GAME_CONFIG, deriveTxId, gameConfigSnapshotSchema, placeBetResponseSchema, playerStateResponseSchema, validate } from '@shivala/protocol';
import { JON_DO_DEMO_ACCOUNT, SIMULATED_PLATFORM_API } from '@shivala/protocol/simulated';
import { HttpWalletClient, SIMULATOR_DEV_WALLET_KEY, createWalletCallRecorder } from '@shivala/wallet-connector';
import { Redis } from 'ioredis';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as v from 'valibot';

import { BETS_HEALTH_PATH, BETS_OPS_API } from './http.js';
import { signInternalCall } from './internal-auth.js';
import type { BetsMeasures } from './metrics.js';
import { connectTestEngineRedis, eventually, pause, readBet, readWalletTx } from './testing/harness.js';

// THE PROCESSES, LAUNCHED AS THE OPERATOR LAUNCHES THEM (PLAN J3-M1; product owner, 2026-12-02:
// "donner moi la main pour que je puisse tester en tant que Jon Do").
//
// Three commands of the README, run here exactly as written, each in its own process:
//   npm run seed:demo -w @shivala/db                the demonstration game configuration
//   npm run simulator -w @shivala/wallet-connector  the simulated Bet360 (platform, wallet, Jon Do)
//   npm run start -w @shivala/bets                  the bets service
// They are configured by environment variables only, and the bets service connects with a
// login that is a member of `shivala_bets` and of nothing else (D-075), migrations verified.
//
// The REAL engine (`createEngineRuntime`, unmodified) runs in this test on a manual clock: the
// process of the engine is J3-K2 (Koffi). The test plays the gateway, which is J3-Y1 (Yao): it
// asks the platform for a token, signs its calls to the internal API (D-093) and writes
// `gateway.cashout_requested`.
//
// EXCLUSIVE (CONVENTIONS §8): the two services broadcast on the REAL Pub/Sub channel, which
// every logical database of the Redis server shares.

const REPOSITORY = fileURLToPath(new URL('../../../', import.meta.url));
const PUBLIC_SALT = 'fictitious-test-salt-0001';
const GATEWAY_KEY = { keyId: 'gateway-it', secret: new TextEncoder().encode(`fictitious-gateway-${randomBytes(24).toString('hex')}`) };
const OPS_KEY = { keyId: 'ops-it', secret: new TextEncoder().encode(`fictitious-operations-${randomBytes(24).toString('hex')}`) };
const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
/** Past the instant a hundredth is reached, well before the next one. */
const MARGIN_MS = 0.25;
/** The demonstration configuration is, on purpose, the test configuration: the seed file is checked against it below. */
const DEMO = TEST_GAME_CONFIG;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set: run these tests with \`npm run test:integration\` (CONVENTIONS §8)`);
  return value;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => {
        if (address !== null && typeof address === 'object') resolve(address.port);
        else reject(new Error('no port'));
      });
    });
  });
}

interface Launched {
  readonly child: ChildProcess;
  output(): string;
  /** Resolves with the exit code once the command ended. */
  readonly exited: Promise<number | null>;
  /** SIGTERM to the whole process group (npm, then node), as a supervisor does. */
  terminate(): void;
}

/** Runs an npm command of the README from the root of the repository, with THIS environment and nothing of the test's. */
function launch(args: readonly string[], env: Readonly<Record<string, string>>): Launched {
  const child = spawn('npm', [...args], {
    cwd: REPOSITORY,
    env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', ...env },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  const exited = new Promise<number | null>((resolve) => {
    child.once('exit', (code) => {
      resolve(code);
    });
  });
  return {
    child,
    output: () => output,
    exited,
    terminate: () => {
      if (child.pid !== undefined && child.exitCode === null) {
        try {
          process.kill(-child.pid, 'SIGTERM');
        } catch {
          // Already gone.
        }
      }
    },
  };
}

async function outputOf(launched: Launched, pattern: RegExp, timeoutMs: number): Promise<RegExpExecArray> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const match = pattern.exec(launched.output());
    if (match !== null) return match;
    if (launched.child.exitCode !== null || Date.now() > deadline) throw new Error(`the command did not print ${String(pattern)}; exit code ${String(launched.child.exitCode)}; output:\n${launched.output()}`);
    await pause(50);
  }
}

const crashPointAt = (chain: SeedChain, index: number): number => computeCrashPoint(chain.seedAt(index), PUBLIC_SALT, DEMO.houseEdgeBps, DEMO.maxMultiplierCents, nodeHashProvider);

/** A chain of FICTITIOUS seeds whose first round crashes between 3.00x and 50.00x. Deterministic. */
function findChain(): SeedChain {
  for (let attempt = 0; attempt < 200_000; attempt += 1) {
    const origin = nodeHashProvider.sha256(new TextEncoder().encode(`shivala-bets-test:process:${String(attempt)}`));
    const chain = buildSeedChain(Buffer.from(origin).toString('hex'), 16, { hash: nodeHashProvider });
    const first = crashPointAt(chain, 0);
    if (first >= 300 && first <= 5_000) return chain;
  }
  throw new Error('no fictitious chain matches the scenario');
}

describe('THE PROCESSES AS THE OPERATOR LAUNCHES THEM — demonstration configuration, simulated Bet360, bets service, and the real engine: Jon Do bets and cashes out, his balance is right to the franc (J3-M1)', () => {
  let admin: pg.Pool;
  let redis: Redis;
  let subscriber: Redis;
  let engineRedis: Redis;
  let runtime: EngineRuntime | null = null;
  let simulator: Launched | null = null;
  let bets: Launched | null = null;
  let login = '';
  let serviceDatabaseUrl = '';
  let betsUrl = '';
  let simulatorUrl = '';
  const broadcast: { audience: { kind: string; playerId?: string }; message: { type: string; [key: string]: unknown } }[] = [];

  /** A call to the bets service, signed like the gateway signs it (D-093). */
  const call = async (key: { keyId: string; secret: Uint8Array } | null, method: 'GET' | 'POST', path: string, body?: unknown): Promise<Response> => {
    const bytes = body === undefined ? new Uint8Array(0) : new TextEncoder().encode(JSON.stringify(body));
    const headers = key === null ? {} : signInternalCall({ keyId: key.keyId, secret: key.secret, method, target: path, body: bytes });
    return fetch(`${betsUrl}${path}`, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: bytes }) });
  };
  const measures = async (): Promise<BetsMeasures> => {
    const response = await call(OPS_KEY, 'GET', BETS_OPS_API.measures.path);
    expect(response.status).toBe(200);
    return (await response.json()) as BetsMeasures;
  };

  beforeAll(async () => {
    const databaseUrl = requireEnv('DATABASE_URL');
    const redisUrl = requireEnv('REDIS_URL');
    admin = new pg.Pool({ connectionString: databaseUrl, max: 4 });
    redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
    redis.on('error', () => undefined);
    await redis.flushdb();
    subscriber = new Redis(redisUrl);
    subscriber.on('error', () => undefined);
    subscriber.on('message', (_channel: string, raw: string) => {
      broadcast.push(JSON.parse(raw) as (typeof broadcast)[number]);
    });
    await subscriber.subscribe(REDIS_PUBSUB_CHANNELS.broadcast);
    engineRedis = await connectTestEngineRedis(redisUrl);

    // The login of the service: a member of `shivala_bets` only (D-075), as in a real environment.
    login = `shivala_it_login_${randomBytes(8).toString('hex')}`;
    const password = randomBytes(16).toString('hex');
    await admin.query(`CREATE ROLE "${login}" LOGIN PASSWORD '${password}' IN ROLE shivala_bets`);
    const serviceUrl = new URL(databaseUrl);
    serviceUrl.username = login;
    serviceUrl.password = password;
    serviceDatabaseUrl = serviceUrl.toString();
  }, 60_000);

  afterAll(async () => {
    await runtime?.stop();
    for (const launched of [bets, simulator]) {
      launched?.terminate();
      await launched?.exited;
    }
    await redis.flushdb();
    for (const connection of [redis, subscriber, engineRedis]) connection.disconnect();
    await admin.query(`DROP OWNED BY "${login}"`).catch(() => undefined);
    await admin.query(`DROP ROLE IF EXISTS "${login}"`).catch(() => undefined);
    await admin.end();
  }, 60_000);

  it('command 1 — `npm run seed:demo -w @shivala/db` installs the sixteen demonstration values, labelled as such; outside development with the simulated Bet360 it refuses', async () => {
    const env = { DATABASE_URL: requireEnv('DATABASE_URL') };
    const refused = launch(['run', 'seed:demo', '-w', '@shivala/db'], { ...env, NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'simulated' });
    expect(await refused.exited).toBe(1);
    expect(refused.output()).toContain('development with the simulated Bet360 only');
    expect((await admin.query(`SELECT count(*)::int AS n FROM game_config`)).rows).toEqual([{ n: 0 }]);

    const seeded = launch(['run', 'seed:demo', '-w', '@shivala/db'], { ...env, NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated' });
    expect(await seeded.exited, seeded.output()).toBe(0);
    expect(seeded.output()).toContain('16 game_config row(s) inserted (DEMONSTRATION VALUES');
    const { rows } = await admin.query<{ key: string; value: unknown; changed_by: string }>(`SELECT key, value, changed_by FROM game_config ORDER BY key`);
    expect(Object.fromEntries(rows.map((row) => [row.key, row.value]))).toEqual({ ...DEMO });
    expect(rows.every((row) => row.changed_by.startsWith('demo-seed: DEMONSTRATION VALUES - NOT PRODUCT DECISIONS'))).toBe(true);
  }, 120_000);

  it('command 2 — `npm run simulator -w @shivala/wallet-connector` serves the platform and the wallet on 127.0.0.1, with Jon Do and his 5 000 000 XOF; it never prints a token', async () => {
    const port = await freePort();
    simulator = launch(['run', 'simulator', '-w', '@shivala/wallet-connector'], { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated', WALLET_CONNECTOR_PORT: String(port) });
    simulatorUrl = (await outputOf(simulator, /Platform:\s+POST (http:\/\/127\.0\.0\.1:\d+)\/sim\/session/, 120_000))[1] ?? '';
    expect(simulatorUrl).toBe(`http://127.0.0.1:${String(port)}`);
    expect(simulator.output()).toContain('sim-jon-do ("Jon Do"), 5000000 XOF');
    expect(simulator.output()).not.toContain('shsim1.');

    // D-097: the same command refuses to start outside development, and with the simulation off.
    for (const env of [{ NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'simulated' }, { NODE_ENV: 'development' }]) {
      const refused = launch(['run', 'simulator', '-w', '@shivala/wallet-connector'], { ...env, WALLET_CONNECTOR_PORT: String(await freePort()) });
      expect(await refused.exited, JSON.stringify(env)).toBe(1);
      expect(refused.output()).toContain('SimulatedWalletForbiddenError');
    }
  }, 240_000);

  it('command 3 — `npm run start -w @shivala/bets` verifies the migrations, publishes the game configuration to the engine, then serves; it refuses to start on a configuration that must not run', async () => {
    const env = {
      NODE_ENV: 'development',
      BET360_INTEGRATION_MODE: 'simulated',
      DATABASE_URL: serviceDatabaseUrl,
      REDIS_URL: requireEnv('REDIS_URL'),
      BETS_PORT: String(await freePort()),
      BETS_MIGRATIONS: 'verify',
      BETS_INSTANCE_ID: 'bets-process-it',
      WALLET_BASE_URL: simulatorUrl,
      BETS_INTERNAL_AUTH_KEYS: `${GATEWAY_KEY.keyId}=${text(GATEWAY_KEY.secret)}`,
      BETS_OPS_AUTH_KEYS: `${OPS_KEY.keyId}=${text(OPS_KEY.secret)}`,
    };
    bets = launch(['run', 'start', '-w', '@shivala/bets'], env);
    betsUrl = (await outputOf(bets, /"event":"process_started","url":"(http:\/\/127\.0\.0\.1:\d+)"/, 180_000))[1] ?? '';
    expect(betsUrl).toBe(`http://127.0.0.1:${env.BETS_PORT}`);

    // In the order of a start: migrations verified, configuration published, THEN served.
    const events = [...bets.output().matchAll(/"event":"([a-z_0-9]+)"/g)].map((match) => match[1]);
    const order = ['process_starting', 'migrations_verified', 'game_config_published', 'process_started'].map((event) => events.indexOf(event));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // What the engine needs before it starts (D-030): the demonstration configuration, in Redis.
    const snapshot = v.parse(gameConfigSnapshotSchema, JSON.parse((await redis.get(REDIS_KEYS.gameConfig)) ?? 'null'));
    expect(snapshot.config).toEqual({ ...DEMO });
    // The consumer group of the engine events exists before any engine wrote (D-078, D-085).
    expect(JSON.stringify(await redis.xinfo('GROUPS', REDIS_STREAMS.engineEvents))).toContain('"bets"');
    // Liveness needs no key.
    expect(await (await fetch(`${betsUrl}${BETS_HEALTH_PATH}`)).json()).toEqual({ status: 'ok' });
    // Neither secret is in the output of the process.
    for (const secret of [text(GATEWAY_KEY.secret), text(OPS_KEY.secret), SIMULATOR_DEV_WALLET_KEY.secret, new URL(serviceDatabaseUrl).password]) expect(bets.output()).not.toContain(secret);

    // Refusals, on the build that just ran: exit code 2, a message that names what to fix.
    const refusals: readonly [Record<string, string>, string][] = [
      [{ ...env, NODE_ENV: 'production' }, 'SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT'],
      [{ ...env, NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'real', WALLET_BASE_URL: 'https://wallet.bet360.invalid', WALLET_KEY_ID: 'game-crash-1', WALLET_HMAC_KEY: 'fictitious-wallet-secret-0123456789abcdef', BETS_INTERNAL_AUTH_KEYS: '', BETS_OPS_AUTH_KEYS: '' }, 'INTERNAL_AUTH_SECRET_MISSING'],
      [{ ...env, DATABASE_URL: '' }, 'VARIABLE_MISSING: DATABASE_URL'],
    ];
    for (const [refusedEnv, message] of refusals) {
      const refused = launch(['run', 'start:built', '-w', '@shivala/bets'], { ...refusedEnv, BETS_PORT: String(await freePort()) });
      expect(await refused.exited, message).toBe(2);
      expect(refused.output()).toContain(`bets: refused to start: ProcessConfigError: ${message}`);
    }
  }, 300_000);

  it('the internal API is closed to a call that is not signed by its caller (D-093): 401 without detail, nothing applied', async () => {
    const path = BETS_INTERNAL_API.playerState.path;
    const body = { playerId: JON_DO_DEMO_ACCOUNT.playerId };
    const refused = async (response: Response): Promise<void> => {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'UNAUTHENTICATED' });
    };
    // Not signed; signed with a secret that is not the gateway's; a key of another caller.
    await refused(await call(null, 'POST', path, body));
    await refused(await call({ keyId: GATEWAY_KEY.keyId, secret: OPS_KEY.secret }, 'POST', path, body));
    await refused(await call(OPS_KEY, 'POST', path, body));
    await refused(await call(GATEWAY_KEY, 'GET', BETS_OPS_API.measures.path));
    await refused(await call(null, 'GET', BETS_OPS_API.refusedCredits.path));
    // A body that is not even JSON is refused for its signature first: the body is never read.
    await refused(await fetch(`${betsUrl}${path}`, { method: 'POST', body: '{"playerId":' }));
    // The same bytes replayed with the same four headers: refused the second time.
    const bytes = new TextEncoder().encode(JSON.stringify(body));
    const headers = signInternalCall({ keyId: GATEWAY_KEY.keyId, secret: GATEWAY_KEY.secret, method: 'POST', target: path, body: bytes });
    const first = await fetch(`${betsUrl}${path}`, { method: 'POST', headers, body: bytes });
    expect(first.status).toBe(200);
    expect(validate(playerStateResponseSchema, await first.json())).toMatchObject({ ok: true, value: { playerId: 'sim-jon-do', bets: [], balance: null } });
    await refused(await fetch(`${betsUrl}${path}`, { method: 'POST', headers, body: bytes }));
    // The causes are in the log of the process, and only there.
    await eventually(() => bets?.output() ?? '', (output) => ['HEADER_MISSING_OR_MALFORMED', 'SIGNATURE_INVALID', 'ROUTE_NOT_ALLOWED', 'NONCE_REPLAYED'].every((reason) => output.includes(`"event":"internal_call_refused","reason":"${reason}"`)));
    // A signed body of the wrong shape is a 400, as before.
    expect((await call(GATEWAY_KEY, 'POST', path, { player: 'x' })).status).toBe(400);
  });

  it('Jon Do: a token of the platform, a stake of 10 000 debited once, cashed at 2.00x on the real engine: 5 000 000 -> 4 990 000 -> 5 010 000, three counts agree to the franc; feed and measures follow; SIGTERM stops the service properly', async () => {
    if (bets === null) throw new Error('the bets process is not running');
    // ---------------------------------------------------------------- the session of Jon Do
    const { method, path, responseSchema } = SIMULATED_PLATFORM_API.issueSession;
    const issued = await fetch(`${simulatorUrl}${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ playerId: JON_DO_DEMO_ACCOUNT.playerId, sessionId: null }) });
    expect(issued.status).toBe(200);
    const session = validate(responseSchema, await issued.json());
    if (!session.ok) throw new Error('the simulated platform did not answer a session');
    // The wallet of the simulator, called the way the gateway will: signed with the published development key.
    const wallet = new HttpWalletClient({ baseUrl: simulatorUrl, keyId: SIMULATOR_DEV_WALLET_KEY.keyId, secret: new TextEncoder().encode(SIMULATOR_DEV_WALLET_KEY.secret), observer: createWalletCallRecorder(), allowInsecureHttp: true });
    try {
      const validated = await wallet.validateSession({ token: session.value.token });
      expect(validated).toEqual({ outcome: 'OK', playerId: 'sim-jon-do', currency: 'XOF', limits: {} });
      if (validated.outcome !== 'OK') throw new Error('the session should have been validated');
      const JON = validated.playerId;
      const walletBalance = async (): Promise<number> => {
        const answer = await wallet.getBalance({ playerId: JON });
        if (answer.outcome !== 'OK') throw new Error(`the wallet did not give the balance: ${answer.outcome}`);
        return answer.balance;
      };
      expect(await walletBalance()).toBe(5_000_000);

      // ---------------------------------------------------------------- the real engine
      // It finds the configuration the bets PROCESS published; nothing else was put in Redis.
      const chain = findChain();
      const crashPoint = crashPointAt(chain, 0);
      const clock = new ManualClock();
      const engine = await createEngineRuntime({ redis: engineRedis, engineEpoch: 1, seedChain: chain, publicSalt: PUBLIC_SALT, clock });
      runtime = engine;
      await engine.startManual();
      const until = async <T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> => {
        for (let i = 0; i < 1_500; i += 1) {
          await engine.step();
          const value = await read();
          if (done(value)) return value;
          await pause(10);
        }
        throw new Error(`the services did not get there; engine: ${JSON.stringify(engine.status)}, stop: ${String(engine.stopReason)}; bets:\n${bets?.output().slice(-3_000) ?? ''}`);
      };
      const round = async () => (await admin.query<{ id: string; state: string }>(`SELECT id, state FROM rounds WHERE chain_index = 0`)).rows[0];
      const roundId = (await until(round, (row) => row?.state === 'BETTING'))?.id ?? '';
      expect((await measures()).money).toMatchObject({ currentRound: { roundId, state: 'BETTING', exposure: 0, stakes: 0, bets: 0 }, rtpBps: null, exposureUseBps: 0 });

      // ---------------------------------------------------------------- the stake: 10 000, sent twice
      const request = { requestId: `req-jon-${randomBytes(6).toString('hex')}`, playerId: JON, roundId, slot: 1, amount: 10_000, autoCashoutCents: null };
      const answers: (PlaceBetResponse | null)[] = [null, null];
      const sending = [0, 1].map(async (index) => {
        const response = await call(GATEWAY_KEY, 'POST', BETS_INTERNAL_API.placeBet.path, request);
        expect(response.status).toBe(200);
        answers[index] = v.parse(placeBetResponseSchema, await response.json());
      });
      await until(() => Promise.resolve(answers), (current) => current.every((answer) => answer !== null));
      await Promise.all(sending);
      const [placed, again] = answers;
      if (placed?.outcome !== 'ACCEPTED' || again?.outcome !== 'ACCEPTED') throw new Error(`the bet should have been accepted: ${JSON.stringify(answers)}`);
      const betId = placed.bet.betId;
      expect(again.bet.betId).toBe(betId);
      expect((await admin.query(`SELECT count(*)::int AS n FROM bets`)).rows).toEqual([{ n: 1 }]);
      expect(await readWalletTx(admin, deriveTxId(betId, 'DEBIT'))).toMatchObject({ status: 'SUCCEEDED', amount: 10_000 });
      expect(await walletBalance()).toBe(4_990_000);
      // The measures move during the round: exposure, stake, the debit counted with its delay.
      const during = await measures();
      expect(during.money.currentRound).toMatchObject({ roundId, stakes: 10_000, bets: 1 });
      expect(during.money.currentRound?.exposure).toBeGreaterThan(0);
      expect(during.money.exposureUseBps).toBeGreaterThan(0);
      expect(during.process.wallet.calls['debit']).toEqual({ OK: 1 });
      expect(during.process.wallet.durations['debit']?.count).toBe(1);
      // What the gateway serves in `state.sync`: the bet, as the database has it.
      const state = v.parse(playerStateResponseSchema, await (await call(GATEWAY_KEY, 'POST', BETS_INTERNAL_API.playerState.path, { playerId: JON })).json());
      expect(state.bets).toMatchObject([{ betId, roundId, slot: 1, amount: 10_000, status: 'ACTIVE' }]);

      // ---------------------------------------------------------------- the cashout at 2.00x
      clock.advance(DEMO.bettingDurationMs);
      await until(round, (row) => row?.state === 'RUNNING');
      clock.advance(elapsedMsToReach(200, DEMO.growthRatePerMs) + MARGIN_MS);
      await redis.xadd(REDIS_STREAMS.engineCommands, '*', ENGINE_STREAM_PAYLOAD_FIELD, JSON.stringify({ type: 'gateway.cashout_requested', requestId: 'cashout-jon-process-1', playerId: JON, betId, gatewayReceivedAtMs: Date.now() }));
      await until(() => readBet(admin, betId), (row) => row?.status === 'CASHED');
      expect(await readBet(admin, betId)).toEqual({ status: 'CASHED', trigger: 'CASHOUT_DECIDED', multiplier: 200, payout: 20_000 });
      await until(() => readWalletTx(admin, deriveTxId(betId, 'CREDIT')), (tx) => tx?.status === 'SUCCEEDED');
      expect(await walletBalance()).toBe(5_010_000);

      // The round ends: crash, closure by the bets service, settlement by the engine.
      clock.advance(elapsedMsToReach(crashPoint, DEMO.growthRatePerMs) - elapsedMsToReach(200, DEMO.growthRatePerMs) + 1);
      await until(round, (row) => row?.state === 'CRASHED' || row?.state === 'SETTLED');
      clock.advance(DEMO.crashedDurationMs);
      await until(round, (row) => row?.state === 'SETTLED');

      // ---------------------------------------------------------------- the money, counted three ways
      const atTheWallet = await walletBalance();
      const recorded = (await admin.query<{ type: string; amount: string; status: string }>(`SELECT w.type, w.amount, w.status FROM wallet_tx w JOIN bets b ON b.id = w.bet_id WHERE b.player_id = $1 ORDER BY w.created_at`, [JON])).rows;
      expect(recorded).toEqual([
        { type: 'DEBIT', amount: '10000', status: 'SUCCEEDED' },
        { type: 'CREDIT', amount: '20000', status: 'SUCCEEDED' },
      ]);
      const fromTheDatabase = 5_000_000 - 10_000 + 20_000;
      // What the process itself counted: one debit and one credit sent, both applied.
      const after = await measures();
      expect(after.process.wallet.calls).toMatchObject({ debit: { OK: 1 }, credit: { OK: 1 } });
      expect({ atTheWallet, fromTheDatabase }).toEqual({ atTheWallet: 5_010_000, fromTheDatabase: 5_010_000 });
      // The measures after the round: stakes 10 000, payouts 20 000, RTP 200 %, nothing waiting, no alert.
      expect(after.money).toMatchObject({ window: { rounds: 1, voidedRounds: 0, stakes: 10_000, payouts: 20_000 }, rtpBps: 20_000, voidedProportionBps: 0, pendingCredits: { count: 0, amount: 0 }, refusedCredits: { due: 0 }, unresolvedDebits: 0 });
      expect(after.process.alerts).toEqual({});

      // ---------------------------------------------------------------- what the players saw (D-053)
      const fromBets = await eventually(() => broadcast.filter((entry) => ['feed.bet', 'feed.cashout', 'bet.cashed', 'balance.updated'].includes(entry.message.type)), (entries) => entries.length >= 4);
      expect(fromBets.map((entry) => [entry.message.type, entry.audience.kind])).toEqual([
        ['feed.bet', 'ALL'],
        ['bet.cashed', 'PLAYER'],
        ['feed.cashout', 'ALL'],
        ['balance.updated', 'PLAYER'],
      ]);
      // R-8, PROVISIONAL: "Jon***". The public feed never names the account.
      expect(fromBets[0]?.message).toEqual({ type: 'feed.bet', roundId, player: 'Jon***', amount: 10_000 });
      expect(fromBets[2]?.message).toEqual({ type: 'feed.cashout', roundId, player: 'Jon***', amount: 10_000, multiplier: 200, payout: 20_000 });
      expect(fromBets[1]).toMatchObject({ audience: { kind: 'PLAYER', playerId: JON }, message: { type: 'bet.cashed', betId, multiplier: 200, payout: 20_000 } });
      expect(fromBets[3]).toMatchObject({ audience: { kind: 'PLAYER', playerId: JON }, message: { type: 'balance.updated', balance: 5_010_000, cause: 'CREDIT' } });
      expect(JSON.stringify(broadcast.filter((entry) => entry.audience.kind === 'ALL'))).not.toContain(JON);
      // The token went to the wallet and nowhere else.
      expect(bets.output()).not.toContain('shsim1.');
      expect(JSON.stringify([await redis.xrange(REDIS_STREAMS.betsEvents, '-', '+'), await redis.xrange(REDIS_STREAMS.engineEvents, '-', '+')])).not.toContain('shsim1.');
      expect(engine.stopReason).toBeNull();
    } finally {
      wallet.close();
    }

    // ---------------------------------------------------------------- SIGTERM
    const stoppedAt = Date.now();
    bets.terminate();
    await bets.exited;
    // `npm` may leave before the service it launched: the service says itself when it has stopped.
    await eventually(() => bets?.output() ?? '', (output) => output.includes('"event":"process_stopped"'), 20_000);
    expect(Date.now() - stoppedAt).toBeLessThan(10_000);
    expect(bets.output()).toContain('bets: SIGTERM received, stopping');
    expect(bets.output()).not.toMatch(/"level":"error"/);
    await eventually(() => fetch(`${betsUrl}${BETS_HEALTH_PATH}`).then(() => 'serving', () => 'closed'), (state) => state === 'closed', 10_000);
    // Nothing of it is left on the Redis server: its named connections are gone.
    await eventually(async () => String(await redis.call('CLIENT', 'LIST')), (clients) => !clients.includes('shivala-bets:bets-process-it'), 10_000);
  }, 120_000);
});
