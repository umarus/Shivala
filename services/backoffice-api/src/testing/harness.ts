import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { computeCrashPoint } from '@shivala/fairness';
import type { BackofficeRole } from '@shivala/protocol/backoffice';
import type { ApplyConfigChangeRequest, InitializeOperatorConfigRequest, PlayerBalanceResponse, TestOperatorWalletRequest, TestOperatorWalletResponse } from '@shivala/protocol/multi-operator';
import pg from 'pg';

import { startBackofficeApi } from '../app.js';
import type { RunningBackofficeApi } from '../app.js';
import { readBackofficeConfig } from '../config.js';
import { encryptSecret, hashPassword, totpCode } from '../crypto.js';
import { PLATFORM } from '../database.js';
import { createDemoAccounts, demoSecret } from '../demo.js';
import { createJsonLogger } from '../logger.js';
import type { BetsOps } from '../ops-client.js';

/**
 * Support of the integration tests of the back-office API: a running service on an ephemeral
 * port against the database and Redis of the test file (`scripts/integration/setup-file.ts`),
 * in a room of its own (so its Redis names touch nobody else's), with a clock of the one-time
 * codes that moves 30 seconds at each code (a code is accepted once per step), a fake of the
 * bets service, and the lines of its journal kept for inspection.
 */
export const TEST_PASSWORD = 'test-password-of-the-suite';

export interface FakeBetsOps extends BetsOps {
  readonly applied: ApplyConfigChangeRequest[];
  readonly initialized: InitializeOperatorConfigRequest[];
  available: boolean;
  /** Answers of the routes of D-126; `null`: the route is not served (the API answers 503). */
  balance: PlayerBalanceResponse | null;
  walletTest: ((request: TestOperatorWalletRequest) => TestOperatorWalletResponse) | null;
}

export function fakeBetsOps(): FakeBetsOps {
  const ops: FakeBetsOps = {
    applied: [],
    initialized: [],
    available: true,
    applyConfigChange(request) {
      if (!ops.available) return Promise.resolve(null);
      ops.applied.push(request);
      return Promise.resolve({ outcome: 'APPLIED', announcedAtMs: Date.now(), effectiveAtMs: request.effectiveAtMs });
    },
    recordRefusedCreditPayout() {
      return Promise.resolve(null);
    },
    balance: null,
    walletTest: null,
    initializeOperatorConfig(request) {
      if (!ops.available) return Promise.resolve(null);
      ops.initialized.push(request);
      return Promise.resolve({ outcome: 'APPLIED', appliedAtMs: Date.now() });
    },
    playerBalance() {
      return Promise.resolve(ops.balance);
    },
    testOperatorWallet(request) {
      return Promise.resolve(ops.walletTest === null ? null : ops.walletTest(request));
    },
  };
  return ops;
}

export interface Harness {
  readonly api: RunningBackofficeApi;
  readonly roomId: string;
  /** The private broadcast channel of this harness. */
  readonly broadcastChannel: string;
  readonly ops: FakeBetsOps;
  readonly logLines: string[];
  readonly pool: pg.Pool;
  /** A fresh one-time code (the clock moves one step first). */
  code(): string;
  /** A fresh one-time code of another secret (an enrolled user's), the clock moved one step first. */
  codeOf(secret: Uint8Array): string;
  close(): Promise<void>;
}

/** `ops`: the client of the bets service to use instead of the fake (an essay against the real routes). */
export async function startHarness(options: { readonly ops?: BetsOps; /** Clock of the API (approval instants, sessions); default `Date.now`. */ readonly nowMs?: () => number } = {}): Promise<Harness> {
  // The room of the operators (`main`). Its streams and keys live in the logical database of the
  // test file; its broadcast channel, global to the server, is replaced by a private one.
  const roomId = 'main';
  const broadcastChannel = `shivala:test:backoffice:${randomBytes(6).toString('hex')}:broadcast`;
  const pool = new pg.Pool({ connectionString: process.env['DATABASE_URL'], max: 2 });
  let clock = Date.now();
  const logLines: string[] = [];
  const config = readBackofficeConfig({ ...process.env, NODE_ENV: 'test', BACKOFFICE_HTTP_PORT: '0', BACKOFFICE_AUTH_ATTEMPTS_PER_5_MIN: '100000' });
  const ops = fakeBetsOps();
  const api = await startBackofficeApi({ config, logger: createJsonLogger({ level: 'debug', write: (line) => logLines.push(line) }), ops: options.ops ?? ops, ...(options.nowMs === undefined ? {} : { nowMs: options.nowMs }), totpNowMs: () => clock, sweepIntervalMs: null, broadcastChannel });
  await createDemoAccounts(config, api.deps.db);
  return {
    api,
    roomId,
    broadcastChannel,
    ops,
    logLines,
    pool,
    code() {
      clock += 30_000;
      return totpCode(demoSecret(), clock);
    },
    codeOf(secret) {
      clock += 30_000;
      return totpCode(secret, clock);
    },
    async close() {
      await api.close();
      await pool.end();
    },
  };
}

/** A user with the demonstration secret and `TEST_PASSWORD`, created directly (no right needed). */
export async function createTestUser(harness: Harness, input: { readonly operatorId: string | null; readonly roles: readonly BackofficeRole[]; readonly exportsAllowed?: boolean }): Promise<{ userId: string; email: string }> {
  const userId = `u-test-${randomBytes(5).toString('hex')}`;
  const email = `${userId}@test.shivala.invalid`;
  const passwordHash = await hashPassword(TEST_PASSWORD, { N: 1_024, r: 8, p: 1 });
  await harness.api.deps.db.inScope(PLATFORM, async (tx) => {
    await tx.query(
      `INSERT INTO backoffice_users (id, email, display_name, operator_id, password_hash, totp_secret_ciphertext, totp_secret_key_ref, second_factor_enrolled_at, created_by)
       VALUES ($1, $2, $1, $3, $4, $5, $6, clock_timestamp(), 'test')`,
      [userId, email, input.operatorId, passwordHash, encryptSecret(demoSecret(), harness.api.deps.config.totpKey, userId), harness.api.deps.config.totpKeyRef],
    );
    for (const role of input.roles) {
      await tx.query(`INSERT INTO backoffice_role_assignments (user_id, role, operator_id, exports_allowed, granted_by) VALUES ($1, $2, $3, $4, 'test')`, [
        userId,
        role,
        input.operatorId,
        role === 'READ_ONLY' && input.exportsAllowed === true,
      ]);
    }
  });
  return { userId, email };
}

export interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly text: string;
  readonly setCookie: string | null;
}

/** A browser as the application is one: a cookie jar of one cookie, the anti-forgery value in memory. */
export class Client {
  cookie: string | null = null;
  csrf: string | null = null;
  readonly seen: string[] = [];

  constructor(
    readonly harness: Harness,
    readonly baseUrl: string = harness.api.url,
  ) {}

  async request(method: 'GET' | 'POST', path: string, options: { query?: string; body?: unknown; csrf?: boolean; headers?: Record<string, string> } = {}): Promise<Answer> {
    const headers: Record<string, string> = { accept: 'application/json', ...options.headers };
    if (this.cookie !== null) headers['cookie'] = `__Host-shivala-bo=${this.cookie}`;
    if (method === 'POST') headers['content-type'] = headers['content-type'] ?? 'application/json';
    if (method === 'POST' && options.csrf !== false && this.csrf !== null) headers['x-csrf-token'] = this.csrf;
    const response = await fetch(`${this.baseUrl}${path}${options.query === undefined || options.query === '' ? '' : `?${options.query}`}`, {
      method,
      headers,
      ...(method === 'POST' ? { body: typeof options.body === 'string' ? options.body : JSON.stringify(options.body ?? {}) } : {}),
    });
    const text = await response.text();
    const setCookie = response.headers.get('set-cookie');
    if (setCookie !== null) {
      const value = /^__Host-shivala-bo=([^;]*)/.exec(setCookie)?.[1] ?? '';
      this.cookie = value === '' ? null : value;
    }
    this.seen.push(text);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    return { status: response.status, body, text, setCookie };
  }

  get(path: string, query?: string): Promise<Answer> {
    return this.request('GET', path, query === undefined ? {} : { query });
  }

  post(path: string, body: unknown, options: { csrf?: boolean } = {}): Promise<Answer> {
    return this.request('POST', path, { body, ...options });
  }

  /** Password then code; keeps the cookie and the anti-forgery value. */
  async login(email: string, password: string = TEST_PASSWORD): Promise<Answer> {
    const first = await this.post('/bo/v1/auth/login', { email, password });
    if (first.status !== 200) return first;
    const second = await this.post('/bo/v1/auth/second-factor', { code: this.harness.code() });
    if (second.status === 200) this.csrf = (second.body as { csrf: string }).csrf;
    return second;
  }

  async reauth(): Promise<Answer> {
    return this.post('/bo/v1/auth/reauth', { code: this.harness.code() });
  }
}

export const newRequestId = (): string => randomUUID();

// ---------------------------------------------------------------------------
// Rows of money, written as the bets service would (owner of the test database)
// ---------------------------------------------------------------------------

export function testSeed(index: number): string {
  return createHash('sha256').update(`shivala-backoffice-test-seed-${String(index)}`).digest('hex');
}

export function testSeedHash(index: number): string {
  return createHash('sha256').update(Buffer.from(testSeed(index), 'hex')).digest('hex');
}

/** A round of the test room in BETTING (`finishRound` crashes it). */
export async function insertRound(harness: Harness, index: number): Promise<string> {
  const id = `${harness.roomId}-r-${String(index)}`;
  const config = { houseEdgeBps: 300, maxMultiplierCents: 100_000 };
  await harness.pool.query(
    `INSERT INTO rounds (id, room_id, chain_index, seed_hash, house_edge_bps, max_multiplier_cents, config_version, config, opened_at, closes_at)
     VALUES ($1, $2, $3, $4, $5, $6, 1, $7, clock_timestamp(), clock_timestamp() + interval '6 seconds')`,
    [id, harness.roomId, index, testSeedHash(index), config.houseEdgeBps, config.maxMultiplierCents, JSON.stringify(config)],
  );
  return id;
}

/** Crashes a round at its true crash point (or at `crashPoint`, to fake one); its active bets are lost. */
export async function finishRound(harness: Harness, index: number, crashPoint?: number): Promise<void> {
  const id = `${harness.roomId}-r-${String(index)}`;
  const truth = computeCrashPoint(testSeed(index), harness.api.deps.config.publicSalt, 300, 100_000);
  await harness.pool.query(`UPDATE rounds SET state = 'RUNNING', started_at = clock_timestamp() WHERE id = $1`, [id]);
  await harness.pool.query(`UPDATE rounds SET state = 'CRASHED', crashed_at = clock_timestamp(), seed = $2, crash_point = $3 WHERE id = $1`, [id, testSeed(index), crashPoint ?? truth]);
  await harness.pool.query(`UPDATE bets SET status = 'LOST', status_trigger = 'ROUND_CRASHED' WHERE round_id = $1 AND status = 'ACTIVE'`, [id]);
}

/** A bet of `operatorId` in `roundId`: PENDING, or debited and ACTIVE (lost at the crash), or CASHED at 2.00x. */
export async function insertBet(harness: Harness, input: { readonly id: string; readonly roundId: string; readonly operatorId: string; readonly playerId: string; readonly amount: number; readonly outcome?: 'ACTIVE' | 'CASHED' }): Promise<void> {
  const db = harness.pool;
  await db.query(
    `INSERT INTO bets (id, round_id, player_id, slot, amount, auto_cashout, forced_cashout_cents, exposure, request_id, operator_id)
     VALUES ($1, $2, $3, 1, $4, NULL, 100000, $5, $6, $7)`,
    [input.id, input.roundId, input.playerId, input.amount, input.amount * 5, `req-${input.id}`, input.operatorId],
  );
  if (input.outcome === undefined) return;
  await db.query(`INSERT INTO wallet_tx (tx_id, bet_id, type, amount) VALUES ($1, $2, 'DEBIT', $3)`, [`${input.id}:debit`, input.id, input.amount]);
  await db.query(`UPDATE wallet_tx SET status = 'SUCCEEDED', attempts = 1 WHERE tx_id = $1`, [`${input.id}:debit`]);
  await db.query(`UPDATE bets SET submitted_at = clock_timestamp() WHERE id = $1`, [input.id]);
  await db.query(`UPDATE bets SET status = 'ACTIVE', status_trigger = 'ENGINE_REGISTERED' WHERE id = $1`, [input.id]);
  if (input.outcome === 'CASHED') {
    await db.query(`UPDATE bets SET status = 'CASHED', status_trigger = 'CASHOUT_DECIDED', cashout_multiplier = 200, payout = $2 WHERE id = $1`, [input.id, input.amount * 2]);
  }
}

export { PLATFORM };
