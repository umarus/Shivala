import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { GameConfig, ServerMessage, protocolV8 } from '@shivala/protocol';
import { PROTOCOL_VERSION, TEST_GAME_CONFIG, serverMessageSchema, validate } from '@shivala/protocol';
import type { DemoAccount } from '@shivala/protocol/simulated';
import { JON_DO_DEMO_ACCOUNT, SIMULATED_PLATFORM_DEV_KEY } from '@shivala/protocol/simulated';
import { HttpWalletClient, SIMULATOR_DEV_WALLET_KEY, createWalletCallRecorder } from '@shivala/wallet-connector';
import type { SimulatedBet360 } from '@shivala/wallet-connector/simulated';
import { createSimulatedBet360 } from '@shivala/wallet-connector/simulated';
import { Redis } from 'ioredis';
import pg from 'pg';

/**
 * J3-S1 — THE REAL STACK, ENTERED BY THE REAL DOOR.
 *
 * Three services run as PROCESSES, each from its own entry point (`main.ts`, the file the
 * operator's command runs), configured by environment variables only:
 *   - the bets service   services/bets/src/main.ts
 *   - the engine         services/engine/src/process/main.ts  (a candidate under the lock)
 *   - the gateway        services/gateway/src/main.ts
 * The simulated Bet360 (platform + wallet, D-096 to D-098) is the real `createSimulatedBet360`,
 * listening on a local port; it lives in the process of the test so that the test can READ its
 * ledger (the third way of counting) and add demonstration accounts besides Jon Do — the
 * command `npm run simulator` knows Jon Do only. `npm run play` itself, with the command of the
 * simulator, is exercised by `scripts`-level checks reported in docs/TEST-REPORT.md §14.
 *
 * The test talks to the game the way a player does: `POST /sim/session`, then a WebSocket to
 * the gateway. It never calls the internal API of the bets service, and writes in no stream.
 *
 * Nothing here is a double. EXCLUSIVE files only: the services broadcast on the real Pub/Sub
 * channels, which every logical database of a Redis server shares.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPOSITORY = path.resolve(here, '../../..');
const LOADER = path.join(REPOSITORY, 'tools/simulation/ts-loader.mjs');
const NODE_ARGS = ['--disable-warning=ExperimentalWarning', '--experimental-transform-types', '--conditions=@shivala/source', '--import', LOADER];

export const ENTRY = {
  bets: path.join(REPOSITORY, 'services/bets/src/main.ts'),
  engine: path.join(REPOSITORY, 'services/engine/src/process/main.ts'),
  gateway: path.join(REPOSITORY, 'services/gateway/src/main.ts'),
  simulator: path.join(REPOSITORY, 'services/wallet-connector/src/simulated/cli.ts'),
  seedChain: path.join(REPOSITORY, 'services/engine/src/process/seed-chain-main.ts'),
} as const;

/**
 * A measured fact for docs/TEST-REPORT.md: appended to the file named by `S1_FACTS_FILE`
 * (default: `shivala-j3-s1-facts.log` in the temporary directory). Never an assertion.
 */
export function fact(line: string): void {
  appendFileSync(process.env['S1_FACTS_FILE'] ?? path.join(tmpdir(), 'shivala-j3-s1-facts.log'), `${new Date().toISOString()} ${line}\n`);
}

export const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set: run these tests with \`npm run test:integration\``);
  return value;
}

export async function freePort(): Promise<number> {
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

/** A fast game: hundreds of rounds in minutes. Same rules, same limits as the demonstration. */
export const QUICK_CONFIG: GameConfig = Object.freeze({
  ...TEST_GAME_CONFIG,
  bettingDurationMs: 700,
  crashedDurationMs: 150,
  growthRatePerMs: 0.0012,
  syncIntervalMs: 250,
  betIntakeGuardMs: 60,
});

// ---------------------------------------------------------------------------
// Processes
// ---------------------------------------------------------------------------

export interface Proc {
  readonly name: string;
  readonly child: ChildProcess;
  /** Everything the process wrote, standard output and error together. */
  output(): string;
  /** The JSON lines of the output, parsed; a line that is not JSON is skipped. */
  json(): Record<string, unknown>[];
  readonly exited: Promise<number | null>;
  signal(signal: NodeJS.Signals): void;
  /** Sends the signal and waits for the end. */
  stop(signal?: NodeJS.Signals): Promise<number | null>;
  alive(): boolean;
}

/**
 * Starts an entry point on the TypeScript sources, with EXACTLY `env` (plus PATH and HOME):
 * nothing of the environment of the test leaks into the process.
 */
export function startProc(name: string, entry: string, env: Readonly<Record<string, string>>, args: readonly string[] = []): Proc {
  const child = spawn(process.execPath, [...NODE_ARGS, entry, ...args], {
    cwd: REPOSITORY,
    env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', ...env },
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
  const alive = (): boolean => child.exitCode === null && child.signalCode === null;
  return {
    name,
    child,
    output: () => output,
    json: () =>
      output.split('\n').flatMap((line) => {
        if (!line.startsWith('{')) return [];
        try {
          return [JSON.parse(line) as Record<string, unknown>];
        } catch {
          return [];
        }
      }),
    exited,
    alive,
    signal: (signal) => {
      if (alive()) child.kill(signal);
    },
    stop: async (signal = 'SIGTERM') => {
      if (alive()) child.kill(signal);
      const code = await Promise.race([exited, pause(12_000).then(() => 'TIMEOUT' as const)]);
      if (code === 'TIMEOUT') {
        child.kill('SIGKILL');
        return exited;
      }
      return code;
    },
  };
}

export async function until<T>(what: string, read: () => T | null | undefined | false | Promise<T | null | undefined | false>, timeoutMs = 15_000, everyMs = 25): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== null && value !== undefined && value !== false) return value;
    if (Date.now() > deadline) throw new Error(`timeout (${String(timeoutMs)} ms): ${what}`);
    await pause(everyMs);
  }
}

// ---------------------------------------------------------------------------
// Tokens the tester signs himself (the development key is published: D-097)
// ---------------------------------------------------------------------------

export interface TokenClaims {
  readonly issuer: string;
  readonly keyId: string;
  readonly sessionId: string;
  readonly playerId: string;
  readonly displayName: string;
  readonly currency: string;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
}

/** `shsim1.<base64url(JSON)>.<hmac-sha256 hex>` — written from docs/INTEGRATION-SIMULEE.md §B.1, not from the code under test. */
export function forgeToken(claims: object, secret: string = SIMULATED_PLATFORM_DEV_KEY.secret): string {
  const signingText = `shsim1.${Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url')}`;
  return `${signingText}.${createHmac('sha256', Buffer.from(secret, 'utf8')).update(signingText, 'ascii').digest('hex')}`;
}

export function claimsFor(playerId: string, displayName: string, issuedAtMs: number, lifeMs = 300_000, sessionId = `sim-session-${randomUUID().slice(0, 8)}`): TokenClaims {
  return { issuer: 'bet360-simulator', keyId: SIMULATED_PLATFORM_DEV_KEY.keyId, sessionId, playerId, displayName, currency: 'XOF', issuedAtMs, expiresAtMs: issuedAtMs + lifeMs };
}

// ---------------------------------------------------------------------------
// A player's client, and the tester's own books
// ---------------------------------------------------------------------------

export interface Closed {
  readonly code: number;
  readonly reason: string;
}

/** A WebSocket client that speaks the protocol as a player's browser does, and remembers everything. */
export class Client {
  readonly received: ServerMessage[] = [];
  /** Frames that are not a message of the protocol: there must be none. */
  readonly foreign: string[] = [];
  readonly raw: string[] = [];
  readonly closed: Promise<Closed>;
  closedWith: Closed | null = null;
  readonly #ws: WebSocket;
  readonly #opened: Promise<void>;

  constructor(url: string) {
    this.#ws = new WebSocket(url);
    this.#opened = new Promise((resolve, reject) => {
      this.#ws.addEventListener('open', () => {
        resolve();
      });
      this.#ws.addEventListener('error', () => {
        reject(new Error(`WebSocket to ${url}: connection failed`));
      });
    });
    this.#opened.catch(() => undefined);
    this.closed = new Promise((resolve) => {
      this.#ws.addEventListener('close', (event) => {
        this.closedWith = { code: event.code, reason: event.reason };
        resolve(this.closedWith);
      });
    });
    this.#ws.addEventListener('message', (event) => {
      const text = typeof event.data === 'string' ? event.data : '<binary>';
      this.raw.push(text);
      let decoded: unknown = null;
      try {
        decoded = JSON.parse(text);
      } catch {
        // Counted below.
      }
      const message = validate(serverMessageSchema, decoded);
      if (message.ok) this.received.push(message.value);
      else this.foreign.push(text);
    });
  }

  opened(): Promise<void> {
    return this.#opened;
  }

  sendRaw(data: string | Uint8Array<ArrayBuffer>): void {
    this.#ws.send(data);
  }

  send(message: Readonly<Record<string, unknown>>): void {
    this.#ws.send(JSON.stringify(message));
  }

  close(): void {
    this.#ws.close();
  }

  get isOpen(): boolean {
    return this.#ws.readyState === WebSocket.OPEN;
  }

  of<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] {
    return this.received.filter((message): message is Extract<ServerMessage, { type: T }> => message.type === type);
  }

  /** The first message received from position `from` on that satisfies `match`. */
  async next<T extends ServerMessage['type']>(type: T, match: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true, timeoutMs = 15_000, from = 0): Promise<Extract<ServerMessage, { type: T }>> {
    return until(
      `message ${type}${this.closedWith === null ? '' : ` (connection closed ${String(this.closedWith.code)})`}; last received: ${this.raw.slice(-4).join(' | ').slice(0, 600)}`,
      () => {
        for (let index = from; index < this.received.length; index += 1) {
          const message = this.received[index];
          if (message !== undefined && message.type === type && match(message as Extract<ServerMessage, { type: T }>)) return message as Extract<ServerMessage, { type: T }>;
        }
        return null;
      },
      timeoutMs,
      5,
    );
  }
}

/**
 * THE TESTER'S OWN BOOKS, kept from what a player is TOLD, message by message: a stake leaves
 * when `bet.accepted` arrives, comes back with `bet.cancelled` or when the round of an ACTIVE
 * bet is voided, and a gain arrives with `bet.cashed`. Nothing is read from the game to fill
 * them. They are then compared with the wallet and with the database.
 */
export interface OwnBet {
  readonly betId: string;
  readonly roundId: string;
  readonly amount: number;
  outcome: 'ACTIVE' | 'CASHED' | 'CANCELLED' | 'LOST' | 'REFUNDED';
  payout: number;
  multiplier: number | null;
}

export class Books {
  readonly bets = new Map<string, OwnBet>();
  readonly #opening: number;
  constructor(opening: number) {
    this.#opening = opening;
  }

  /** Feeds the books with every message of `client` not yet read. Idempotent per message. */
  readonly #cursor = new Map<Client, number>();
  read(client: Client): void {
    const from = this.#cursor.get(client) ?? 0;
    for (let index = from; index < client.received.length; index += 1) {
      const message = client.received[index];
      if (message === undefined) continue;
      this.apply(message);
    }
    this.#cursor.set(client, client.received.length);
  }

  /** The last balance the player was shown, in any message that carries one. */
  lastToldBalance: number | null = null;
  /** Two messages that state incompatible fates for one bet. There must be none. */
  readonly contradictions: string[] = [];

  /** Version 7 (the tester's own sockets) or 8 (the game client since J6-I7): the same fields for money. */
  apply(message: ServerMessage | protocolV8.ServerMessage): void {
    if ('balance' in message && typeof message.balance === 'number') this.lastToldBalance = message.balance;
    /** The fate of a bet as a message states it. A fate TOLD is final; a loss only DEDUCED from `round.crashed` is not (PROTOCOL §5.3, EC-27). */
    const tell = (told: { readonly betId: string; readonly roundId: string; readonly amount: number; readonly status: string; readonly payout: number | null; readonly multiplier: number | null }): void => {
      const known = this.bets.get(told.betId) ?? { betId: told.betId, roundId: told.roundId, amount: told.amount, outcome: 'ACTIVE' as const, payout: 0, multiplier: null };
      this.bets.set(told.betId, known);
      if (told.status === 'CASHED') {
        if (known.outcome === 'CASHED' && known.payout !== (told.payout ?? 0)) this.contradictions.push(`${told.betId}: cashed ${String(known.payout)} then ${String(told.payout)}`);
        if (known.outcome === 'CANCELLED' || known.outcome === 'REFUNDED') this.contradictions.push(`${told.betId}: ${known.outcome} then CASHED`);
        known.outcome = 'CASHED';
        known.payout = told.payout ?? 0;
        known.multiplier = told.multiplier;
      } else if (told.status === 'LOST' || told.status === 'REFUNDED' || told.status === 'CANCELLED') {
        if (known.outcome === 'CASHED' || ((known.outcome === 'CANCELLED' || known.outcome === 'REFUNDED') && known.outcome !== told.status)) this.contradictions.push(`${told.betId}: ${known.outcome} then ${told.status}`);
        else known.outcome = told.status;
      }
    };
    switch (message.type) {
      case 'bet.accepted':
        if (!this.bets.has(message.betId)) this.bets.set(message.betId, { betId: message.betId, roundId: message.roundId, amount: message.amount, outcome: 'ACTIVE', payout: 0, multiplier: null });
        return;
      case 'bet.cancelled': {
        const bet = this.bets.get(message.betId);
        if (bet !== undefined) tell({ ...bet, status: 'CANCELLED', payout: null, multiplier: null });
        return;
      }
      case 'bet.cashed': {
        // May arrive AFTER `round.crashed` (it waits for nothing, but travels another road).
        const bet = this.bets.get(message.betId);
        if (bet !== undefined) tell({ ...bet, status: 'CASHED', payout: message.payout, multiplier: message.multiplier });
        return;
      }
      case 'balance.updated':
        tell(message.bet);
        return;
      case 'state.sync':
        // What a player who was away is told when he comes back: the fate of his bets.
        for (const told of [...message.bets, ...message.previousRoundBets]) tell(told);
        return;
      case 'round.crashed':
        for (const bet of this.bets.values()) if (bet.roundId === message.roundId && bet.outcome === 'ACTIVE') bet.outcome = 'LOST';
        return;
      case 'round.voided':
        for (const bet of this.bets.values()) if (bet.roundId === message.roundId && bet.outcome === 'ACTIVE') bet.outcome = 'REFUNDED';
        return;
      default:
    }
  }

  /** What the balance must be if every bet still ACTIVE stays debited. */
  get balance(): number {
    let balance = this.#opening;
    for (const bet of this.bets.values()) {
      if (bet.outcome === 'CANCELLED' || bet.outcome === 'REFUNDED') continue;
      balance -= bet.amount;
      if (bet.outcome === 'CASHED') balance += bet.payout;
    }
    return balance;
  }

  count(outcome: OwnBet['outcome']): number {
    return [...this.bets.values()].filter((bet) => bet.outcome === outcome).length;
  }
}

// ---------------------------------------------------------------------------
// The stack
// ---------------------------------------------------------------------------

export interface StackOptions {
  readonly config?: GameConfig;
  /** Demonstration accounts besides Jon Do. */
  readonly accounts?: readonly DemoAccount[];
  readonly tokenLifeMs?: number;
  readonly gatewayEnv?: Readonly<Record<string, string>>;
  readonly betsEnv?: Readonly<Record<string, string>>;
  readonly engineEnv?: Readonly<Record<string, string>>;
  /** `false`: the bets service accepts unsigned calls, as `npm run play` leaves it. Default: signed (D-093). */
  readonly signedInternalCalls?: boolean;
}

export interface DatabaseBooks {
  readonly bets: { readonly id: string; readonly playerId: string; readonly roundId: string; readonly amount: number; readonly status: string; readonly payout: number | null; readonly multiplier: number | null; readonly requestId: string }[];
  /** opening - stakes of every bet that keeps its debit + payouts, from `bets`. */
  balanceFromBets(playerId: string, opening: number): number;
  /** opening - SUCCEEDED debits + SUCCEEDED credits + SUCCEEDED rollbacks, from `wallet_tx`. */
  balanceFromWalletTx(playerId: string, opening: number): number;
  readonly walletTx: { readonly txId: string; readonly betId: string; readonly playerId: string; readonly type: string; readonly amount: number; readonly status: string }[];
  readonly rounds: { readonly id: string; readonly state: string; readonly voided: boolean; readonly crashPoint: number | null; readonly chainIndex: number }[];
}

export interface Stack {
  readonly config: GameConfig;
  /** The simulated Bet360 in place; replaced by `relaunchSimulator`. */
  sim: SimulatedBet360;
  readonly platformUrl: string;
  readonly walletBaseUrl: string;
  readonly wsUrl: string;
  readonly gatewayHttpUrl: string;
  readonly betsUrl: string;
  readonly redisUrl: string;
  readonly databaseUrl: string;
  readonly redis: Redis;
  readonly pool: pg.Pool;
  readonly seedChainFile: string;
  readonly env: { readonly bets: Record<string, string>; readonly engine: Record<string, string>; readonly gateway: Record<string, string> };
  bets: Proc;
  engine: Proc;
  gateway: Proc;
  /** Every process ever started by this stack, the dead ones included (their logs are searched for secrets). */
  readonly procs: Proc[];
  /** `POST /sim/session`, as the page of Bet360 would. */
  issueToken(playerId?: string, sessionId?: string | null): Promise<{ token: string; sessionId: string; issuedAtMs: number; expiresAtMs: number }>;
  /** A fresh token, a WebSocket, `session.open`, and the `state.sync` that answers it. */
  connect(playerId?: string): Promise<Client>;
  /** A WebSocket and a `session.open` with THIS token; does not wait for an answer. */
  open(token: unknown, protocolVersion?: unknown, wsUrl?: string): Promise<Client>;
  /** Balance as the wallet answers `GET /balance` to a signed call (what the game itself can read). */
  walletBalance(playerId?: string): Promise<number>;
  /** Balance in the memory of the simulated wallet (what `npm run balance` shows). */
  ledgerBalance(playerId?: string): number;
  database(): Promise<DatabaseBooks>;
  /**
   * What `npm run play` does to the simulated Bet360 at every launch: a NEW one, with an empty
   * memory (Jon Do at his opening balance, no movement remembered), at the same address.
   */
  relaunchSimulator(): Promise<void>;
  /** A second gateway process on the same Redis, bets service and wallet. Returns its WebSocket address. */
  startSecondGateway(gatewayId: string): Promise<string>;
  restartEngine(env?: Readonly<Record<string, string>>): Promise<void>;
  restartGateway(env?: Readonly<Record<string, string>>): Promise<void>;
  restartBets(env?: Readonly<Record<string, string>>): Promise<void>;
  /** Waits for a `round.betting` announced after now and returns it, on `client`. */
  stop(): Promise<void>;
}

const INTERNAL_KEY = { keyId: 'gateway-dev', secret: 'dev-only-not-a-secret:shivala-internal-gateway:v1' };

export async function insertGameConfig(pool: pg.Pool, config: GameConfig): Promise<void> {
  // The same ordinary INSERT as db/seeds/demo-game-config.sql, with the values of the test.
  for (const [key, value] of Object.entries(config)) {
    await pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by) SELECT $1, $2::jsonb, now(), 'tester: J3-S1 test values' WHERE NOT EXISTS (SELECT 1 FROM game_config WHERE key = $1)`, [key, JSON.stringify(value)]);
  }
}

export async function startStack(options: StackOptions = {}): Promise<Stack> {
  const config = options.config ?? QUICK_CONFIG;
  const databaseUrl = requireEnv('DATABASE_URL');
  const redisUrl = requireEnv('REDIS_URL');
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
  redis.on('error', () => undefined);
  await redis.flushdb();
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 4 });
  pool.on('error', () => undefined);
  await insertGameConfig(pool, config);

  const procs: Proc[] = [];
  const scratch = mkdtempSync(path.join(tmpdir(), 'shivala-front-door-'));
  const seedChainFile = path.join(scratch, 'seed-chain.test.json');

  // --- the simulated Bet360: platform and wallet, the published development keys ---
  const simEnv = { NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' };
  const newSimulator = (): SimulatedBet360 =>
    createSimulatedBet360({
      env: simEnv,
      keys: { [SIMULATOR_DEV_WALLET_KEY.keyId]: new TextEncoder().encode(SIMULATOR_DEV_WALLET_KEY.secret) },
      accounts: [JON_DO_DEMO_ACCOUNT, ...(options.accounts ?? [])],
      ...(options.tokenLifeMs === undefined ? {} : { settings: { tokenLifeMs: options.tokenLifeMs } }),
    });
  const sim = newSimulator();
  const { walletBaseUrl, platformUrl } = await sim.listen(0);
  const walletClient = new HttpWalletClient({ baseUrl: walletBaseUrl, keyId: SIMULATOR_DEV_WALLET_KEY.keyId, secret: new TextEncoder().encode(SIMULATOR_DEV_WALLET_KEY.secret), observer: createWalletCallRecorder(), allowInsecureHttp: true });

  const betsPort = await freePort();
  const gatewayPort = await freePort();
  const betsUrl = `http://127.0.0.1:${String(betsPort)}`;
  const signed = options.signedInternalCalls ?? true;
  const displayNames = Object.fromEntries([JON_DO_DEMO_ACCOUNT, ...(options.accounts ?? [])].map((account) => [account.playerId, account.displayName]));

  const env = {
    bets: {
      NODE_ENV: 'development',
      BET360_INTEGRATION_MODE: 'simulated',
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      WALLET_BASE_URL: walletBaseUrl,
      BETS_PORT: String(betsPort),
      BETS_FEED_DISPLAY_NAMES: JSON.stringify(displayNames),
      ...(signed ? { BETS_INTERNAL_AUTH_KEYS: `${INTERNAL_KEY.keyId}=${INTERNAL_KEY.secret}` } : {}),
      ...options.betsEnv,
    } as Record<string, string>,
    engine: {
      NODE_ENV: 'development',
      REDIS_URL: redisUrl,
      PUBLIC_SALT: 'j3-s1-fictitious-public-salt',
      SEED_CHAIN_SOURCE: 'file',
      SEED_CHAIN_FILE: seedChainFile,
      ...options.engineEnv,
    } as Record<string, string>,
    gateway: {
      NODE_ENV: 'development',
      BET360_INTEGRATION_MODE: 'simulated',
      REDIS_URL: redisUrl,
      BETS_BASE_URL: betsUrl,
      WALLET_BASE_URL: walletBaseUrl,
      GATEWAY_PORT: String(gatewayPort),
      LOG_LEVEL: 'debug',
      // The whole test comes from 127.0.0.1: the limit per address is not the subject here.
      GATEWAY_MAX_CONNECTIONS_PER_ADDRESS: '400',
      ...options.gatewayEnv,
    } as Record<string, string>,
  };

  const launch = (name: string, entry: string, processEnv: Record<string, string>, args: readonly string[] = []): Proc => {
    const proc = startProc(name, entry, processEnv, args);
    procs.push(proc);
    return proc;
  };
  const startBets = async (extra: Readonly<Record<string, string>> = {}): Promise<Proc> => {
    const proc = launch('bets', ENTRY.bets, { ...env.bets, ...extra });
    await until(`bets service ready; output: ${proc.output().slice(-1500)}`, async () => proc.alive() && (await fetch(`${betsUrl}/healthz`).then((response) => response.ok, () => false)), 60_000, 100).catch((error: unknown) => {
      throw new Error(`${error instanceof Error ? error.message : 'bets'}\n${proc.output().slice(-2000)}`);
    });
    return proc;
  };
  const startEngine = async (extra: Readonly<Record<string, string>> = {}): Promise<Proc> => {
    const proc = launch('engine', ENTRY.engine, { ...env.engine, ...extra });
    return proc;
  };
  const startGateway = async (extra: Readonly<Record<string, string>> = {}): Promise<Proc> => {
    const proc = launch('gateway', ENTRY.gateway, { ...env.gateway, ...extra });
    await until('gateway ready', async () => proc.alive() && (await fetch(`http://127.0.0.1:${String(gatewayPort)}/healthz`).then((response) => response.ok, () => false)), 30_000, 100).catch((error: unknown) => {
      throw new Error(`${error instanceof Error ? error.message : 'gateway'}\n${proc.output().slice(-2000)}`);
    });
    return proc;
  };

  // The seed chain file of the demonstration command (never a chain of the test's own making).
  const chain = launch('seed-chain', ENTRY.seedChain, { NODE_ENV: 'development' }, ['--out', seedChainFile, '--length', '5000']);
  if ((await chain.exited) !== 0) throw new Error(`seed chain not created: ${chain.output()}`);

  const stack: Stack = {
    config,
    sim,
    platformUrl,
    walletBaseUrl,
    wsUrl: `ws://127.0.0.1:${String(gatewayPort)}/ws`,
    gatewayHttpUrl: `http://127.0.0.1:${String(gatewayPort)}`,
    betsUrl,
    redisUrl,
    databaseUrl,
    redis,
    pool,
    seedChainFile,
    env,
    procs,
    bets: await startBets(),
    engine: await startEngine(),
    gateway: await startGateway(),
    async issueToken(playerId = JON_DO_DEMO_ACCOUNT.playerId, sessionId = null) {
      const response = await fetch(`${platformUrl}/sim/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ playerId, sessionId }) });
      if (response.status !== 200) throw new Error(`POST /sim/session: ${String(response.status)} ${await response.text()}`);
      return (await response.json()) as { token: string; sessionId: string; issuedAtMs: number; expiresAtMs: number };
    },
    async open(token, protocolVersion = PROTOCOL_VERSION, wsUrl = stack.wsUrl) {
      const client = new Client(wsUrl);
      await client.opened();
      client.send({ type: 'session.open', protocolVersion, token });
      return client;
    },
    async connect(playerId = JON_DO_DEMO_ACCOUNT.playerId) {
      // Two clocks are compared (INTEGRATION-SIMULEE §B.1.5): a token issued in the very
      // millisecond a previous session was opened is refused; an honest client retries.
      for (let attempt = 0; ; attempt += 1) {
        const { token } = await stack.issueToken(playerId);
        const client = await stack.open(token);
        const outcome = await Promise.race([client.next('state.sync').then(() => 'OPEN' as const), client.closed.then(() => 'CLOSED' as const)]);
        if (outcome === 'OPEN') return client;
        if (attempt >= 3) throw new Error(`session refused ${String(attempt + 1)} times: close ${String(client.closedWith?.code)}; ${client.raw.join(' | ')}`);
        await pause(20);
      }
    },
    async walletBalance(playerId = JON_DO_DEMO_ACCOUNT.playerId) {
      const answer = await walletClient.getBalance({ playerId });
      if (answer.outcome !== 'OK') throw new Error(`GET /balance: ${answer.outcome}`);
      return answer.balance;
    },
    ledgerBalance(playerId = JON_DO_DEMO_ACCOUNT.playerId) {
      const balance = stack.sim.wallet.ledger.balanceOf(playerId);
      if (balance === null) throw new Error(`no account ${playerId} in the simulated wallet`);
      return balance;
    },
    async database() {
      const bets = (await pool.query<{ id: string; player_id: string; round_id: string; amount: string; status: string; payout: string | null; cashout_multiplier: string | null; request_id: string }>('SELECT id, player_id, round_id, amount, status, payout, cashout_multiplier, request_id FROM bets ORDER BY created_at, id')).rows.map((row) => ({
        id: row.id,
        playerId: row.player_id,
        roundId: row.round_id,
        amount: Number(row.amount),
        status: row.status,
        payout: row.payout === null ? null : Number(row.payout),
        multiplier: row.cashout_multiplier === null ? null : Number(row.cashout_multiplier),
        requestId: row.request_id,
      }));
      const walletTx = (await pool.query<{ tx_id: string; bet_id: string; player_id: string; type: string; amount: string; status: string }>('SELECT t.tx_id, t.bet_id, b.player_id, t.type, t.amount, t.status FROM wallet_tx t JOIN bets b ON b.id = t.bet_id ORDER BY t.tx_id')).rows.map((row) => ({
        txId: row.tx_id,
        betId: row.bet_id,
        playerId: row.player_id,
        type: row.type,
        amount: Number(row.amount),
        status: row.status,
      }));
      const rounds = (await pool.query<{ id: string; state: string; voided: boolean; crash_point: string | null; chain_index: string }>('SELECT id, state, voided, crash_point, chain_index FROM rounds ORDER BY chain_index')).rows.map((row) => ({
        id: row.id,
        state: row.state,
        voided: row.voided,
        crashPoint: row.crash_point === null ? null : Number(row.crash_point),
        chainIndex: Number(row.chain_index),
      }));
      return {
        bets,
        walletTx,
        rounds,
        balanceFromBets(playerId, opening) {
          let balance = opening;
          for (const bet of bets) {
            if (bet.playerId !== playerId) continue;
            // PENDING, ACTIVE, CASHED, LOST keep their debit; REJECTED, CANCELLED, REFUNDED do not.
            if (bet.status === 'REJECTED' || bet.status === 'CANCELLED' || bet.status === 'REFUNDED') continue;
            balance -= bet.amount;
            if (bet.status === 'CASHED') balance += bet.payout ?? 0;
          }
          return balance;
        },
        balanceFromWalletTx(playerId, opening) {
          // A ROLLBACK row is SUCCEEDED when the wallet ANSWERED the cancellation, including the
          // cancellation of a debit it never applied (D-051: "accepted without movement"). The
          // rows of `wallet_tx` therefore cannot be summed one by one: a rollback gives money
          // back only when the debit of the same bet was applied.
          const debited = new Set(walletTx.filter((tx) => tx.type === 'DEBIT' && tx.status === 'SUCCEEDED').map((tx) => tx.betId));
          let balance = opening;
          for (const tx of walletTx) {
            if (tx.playerId !== playerId || tx.status !== 'SUCCEEDED') continue;
            if (tx.type === 'DEBIT') balance -= tx.amount;
            else if (tx.type === 'CREDIT') balance += tx.amount;
            else if (debited.has(tx.betId)) balance += tx.amount;
          }
          return balance;
        },
      };
    },
    async relaunchSimulator() {
      await stack.sim.close();
      stack.sim = newSimulator();
      await stack.sim.listen(Number(new URL(walletBaseUrl).port));
    },
    async startSecondGateway(gatewayId) {
      const port = await freePort();
      const proc = launch(`gateway:${gatewayId}`, ENTRY.gateway, { ...env.gateway, GATEWAY_PORT: String(port), GATEWAY_ID: gatewayId });
      await until(`gateway ${gatewayId} ready`, async () => proc.alive() && (await fetch(`http://127.0.0.1:${String(port)}/healthz`).then((response) => response.ok, () => false)), 30_000, 100);
      return `ws://127.0.0.1:${String(port)}/ws`;
    },
    async restartEngine(extra = {}) {
      await stack.engine.stop();
      stack.engine = await startEngine(extra);
    },
    async restartGateway(extra = {}) {
      await stack.gateway.stop();
      stack.gateway = await startGateway(extra);
    },
    async restartBets(extra = {}) {
      await stack.bets.stop();
      stack.bets = await startBets(extra);
    },
    async stop() {
      // J6 (Seydou): what each process said, kept when S1_PROC_LOG_DIR names a directory — the
      // only trace of a service that stalled under load (seen once: an engine that stopped
      // opening rounds after the second one, load 12, the test saw only « a new round » time out).
      const logDir = process.env['S1_PROC_LOG_DIR'];
      if (logDir !== undefined && logDir !== '') {
        mkdirSync(logDir, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        procs.forEach((proc, index) => {
          writeFileSync(path.join(logDir, `${stamp}-${String(index)}-${proc.name}.log`), `alive at stop: ${String(proc.alive())}\n${proc.output()}`);
        });
      }
      await Promise.all(procs.filter((proc) => proc.alive()).map((proc) => proc.stop()));
      walletClient.close();
      await stack.sim.close().catch(() => undefined);
      redis.disconnect();
      await pool.end().catch(() => undefined);
      rmSync(scratch, { recursive: true, force: true });
    },
  };
  return stack;
}

/** A bet request as a client writes it. */
export function placeMessage(roundId: string, amount: number, options: { readonly slot?: 1 | 2; readonly autoCashout?: number | null; readonly requestId?: string } = {}): { type: 'bet.place'; roundId: string; slot: 1 | 2; amount: number; autoCashout: number | null; requestId: string } {
  return { type: 'bet.place', roundId, slot: options.slot ?? 1, amount, autoCashout: options.autoCashout ?? null, requestId: options.requestId ?? randomUUID() };
}

/**
 * The three ways of counting, for one player, once nothing is in flight: the tester's books,
 * the wallet (asked over HTTP and read in its memory), the database (`bets` and `wallet_tx`).
 */
export async function threeBalances(stack: Stack, books: Books, playerId: string, opening: number): Promise<{ own: number; walletHttp: number; walletLedger: number; fromBets: number; fromWalletTx: number }> {
  const database = await stack.database();
  return {
    own: books.balance,
    walletHttp: await stack.walletBalance(playerId),
    walletLedger: stack.ledgerBalance(playerId),
    fromBets: database.balanceFromBets(playerId, opening),
    fromWalletTx: database.balanceFromWalletTx(playerId, opening),
  };
}
