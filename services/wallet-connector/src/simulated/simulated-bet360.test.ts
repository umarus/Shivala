import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';

import { validate } from '@shivala/protocol';
import {
  JON_DO_DEMO_ACCOUNT,
  SIMULATED_INTEGRATION_DEFAULTS,
  SIMULATED_PLATFORM_DEV_KEY,
  SIMULATED_PLATFORM_EXAMPLES,
  SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE,
  SIMULATED_SESSION_TOKEN_EXAMPLE,
  SIMULATION_START_REFUSALS,
  buildSimulatedSessionTokenSigningText,
  simulatedIntegrationSettingsSchema,
  simulatedPlatformRefusalSchema,
  simulatedSessionResponseSchema,
} from '@shivala/protocol/simulated';
import type { DemoAccount, SimulatedIntegrationSettings, SimulatedSessionResponse, SimulatedSessionTokenClaims, SimulationStartRefusal } from '@shivala/protocol/simulated';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HttpWalletClient } from '../client/http-wallet-client.js';
import { createWalletCallRecorder } from '../client/observer.js';
import type { WalletCallRecorder } from '../client/observer.js';
import { SIMULATION_ENV, TEST_KEY_ID, creditOf, debitOf, rollbackOf } from '../test-support.js';
import { SimulatedWalletForbiddenError } from './guards.js';
import type { SimulationSigningKey } from './guards.js';
import { DEFAULT_SIMULATED_WALLET_SETTINGS, LATE_DEBIT_MODES, UNKNOWN_DEBIT_ROLLBACK_MODES } from './ledger.js';
import { createSimulatedPlatform } from './platform.js';
import { signSimulatedSessionToken, verifySimulatedSessionToken } from './session-token.js';
import { readDemoBalance } from './balance.js';
import { SIMULATOR_DEV_WALLET_KEY, SimulatorConfigError, createSimulatedBet360, startSimulatorFromEnv } from './simulated-bet360.js';
import type { SimulatedBet360, SimulatedBet360Options } from './simulated-bet360.js';
import { createSimulatedWallet, resolveSimulatedSettings } from './simulated-wallet.js';

// J3-M0 — the simulated Bet360: platform (`POST /sim/session`), session token recognised by
// `POST /session/validate`, demonstration account "Jon Do", settings P-1 to P-3, guards of
// D-097. Validation points 1 to 6 of the task sheet (docs/PLAN.md); point 7 is the integration
// test `services/bets/src/jon-do.integration.test.ts`.

const JON = JON_DO_DEMO_ACCOUNT.playerId;
const OPENING = JON_DO_DEMO_ACCOUNT.openingBalance;
const T0 = SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE.issuedAtMs;
const REFERENCE_SESSION = SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE.sessionId;
/** What a whole simulated token looks like; no source, no output may contain one. */
const WHOLE_TOKEN = /shsim1\.[A-Za-z0-9_-]{16,}\.[0-9a-f]{64}/;

interface Bench {
  readonly sim: SimulatedBet360;
  readonly platformUrl: string;
  readonly client: HttpWalletClient;
  readonly impatient: HttpWalletClient;
  readonly recorder: WalletCallRecorder;
  readonly clock: { nowMs(): number; advance(ms: number): void };
  /** `POST /sim/session` with this text as body. */
  post(body: string, headers?: Record<string, string>): Promise<{ status: number; body: unknown }>;
  /** A new login of Jon Do (or of `playerId`); requires a 200. */
  login(playerId?: string, sessionId?: string | null): Promise<SimulatedSessionResponse>;
}

const benches: { close(): Promise<void> }[] = [];
afterEach(async () => {
  await Promise.all(benches.splice(0).map((bench) => bench.close()));
});

async function start(options: Partial<SimulatedBet360Options> = {}): Promise<Bench> {
  const secret = randomBytes(32);
  let now = T0;
  const clock = {
    nowMs: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
  let sessions = 0;
  const sim = createSimulatedBet360({
    keys: { [TEST_KEY_ID]: secret },
    env: SIMULATION_ENV,
    nowMs: clock.nowMs,
    newSessionId: () => `sim-session-${String(++sessions).padStart(4, '0')}`,
    ...options,
  });
  const { walletBaseUrl, platformUrl } = await sim.listen();
  const recorder = createWalletCallRecorder();
  const newClient = (timeoutMs: number): HttpWalletClient =>
    new HttpWalletClient({
      baseUrl: walletBaseUrl,
      keyId: TEST_KEY_ID,
      secret,
      observer: recorder,
      allowInsecureHttp: true,
      nowMs: clock.nowMs,
      timeoutsMs: { sessionValidate: timeoutMs, balance: timeoutMs, debit: timeoutMs, credit: timeoutMs, rollback: timeoutMs },
    });
  const client = newClient(5_000);
  const impatient = newClient(150);
  benches.push({
    close: async () => {
      client.close();
      impatient.close();
      await sim.close();
    },
  });
  const post: Bench['post'] = async (body, headers = { 'content-type': 'application/json' }) => {
    const response = await fetch(`${platformUrl}/sim/session`, { method: 'POST', headers, body });
    return { status: response.status, body: (await response.json()) as unknown };
  };
  const login: Bench['login'] = async (playerId = JON, sessionId = null) => {
    const answer = await post(JSON.stringify({ playerId, sessionId }));
    const parsed = validate(simulatedSessionResponseSchema, answer.body);
    if (answer.status !== 200 || !parsed.ok) throw new Error(`a session token was expected, got status ${String(answer.status)}`);
    return parsed.value;
  };
  return { sim, platformUrl, client, impatient, recorder, clock, post, login };
}

/** The same token with one character of its signature changed. */
const withSignatureCharacterChanged = (token: string): string => `${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`;
const signatureOf = (token: string): string => token.slice(token.lastIndexOf('.') + 1);

describe('J3-M0 (1) — the reference token of the contract', () => {
  it('POST /sim/session, clock and session identifier fixed to the example, answers EXACTLY the reference token', async () => {
    const b = await start({ newSessionId: () => REFERENCE_SESSION });
    const answer = await b.post(JSON.stringify(SIMULATED_PLATFORM_EXAMPLES.request));
    expect(answer.status).toBe(200);
    expect(validate(simulatedSessionResponseSchema, answer.body).ok).toBe(true);
    // Compared field by field, the token by a boolean: a failure here never prints a token.
    const body = answer.body as SimulatedSessionResponse;
    expect(body.token === SIMULATED_SESSION_TOKEN_EXAMPLE).toBe(true);
    expect({ ...body, token: '' }).toEqual({ ...SIMULATED_PLATFORM_EXAMPLES.response, token: '' });
    // The renewal request of the contract gives the same token while the clock stands still: one content, one token.
    const renewed = await b.post(JSON.stringify(SIMULATED_PLATFORM_EXAMPLES.renewalRequest));
    expect((renewed.body as SimulatedSessionResponse).token === SIMULATED_SESSION_TOKEN_EXAMPLE).toBe(true);
  });

  it('signs with node:crypto what the contract fixes, and only under the key the claims name', () => {
    expect(signSimulatedSessionToken(SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE, SIMULATED_PLATFORM_DEV_KEY) === SIMULATED_SESSION_TOKEN_EXAMPLE).toBe(true);
    // The secret as bytes gives the same token as the secret as text (UTF-8).
    const asBytes = { keyId: SIMULATED_PLATFORM_DEV_KEY.keyId, secret: new TextEncoder().encode(SIMULATED_PLATFORM_DEV_KEY.secret) };
    expect(signSimulatedSessionToken(SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE, asBytes) === SIMULATED_SESSION_TOKEN_EXAMPLE).toBe(true);
    expect(() => signSimulatedSessionToken(SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE, { keyId: 'dev-sim-other', secret: SIMULATED_PLATFORM_DEV_KEY.secret })).toThrow(RangeError);
    // Accepted at every instant of its life, refused at the millisecond it expires.
    const { issuedAtMs, expiresAtMs } = SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE;
    for (const at of [issuedAtMs, issuedAtMs + 1, expiresAtMs - 1]) {
      expect(verifySimulatedSessionToken(SIMULATED_SESSION_TOKEN_EXAMPLE, SIMULATED_PLATFORM_DEV_KEY, at)).toEqual({ ok: true, claims: SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE });
    }
    expect(verifySimulatedSessionToken(SIMULATED_SESSION_TOKEN_EXAMPLE, SIMULATED_PLATFORM_DEV_KEY, expiresAtMs)).toEqual({ ok: false, code: 'SESSION_EXPIRED' });
  });
});

describe('J3-M0 (2) — the route POST /sim/session', () => {
  it('a new login opens a Bet360 session; a fresh token of a known session keeps the session and is issued later', async () => {
    const b = await start();
    const first = await b.login();
    expect(first).toMatchObject({ playerId: JON, displayName: 'Jon Do', currency: 'XOF', sessionId: 'sim-session-0001', issuedAtMs: T0, expiresAtMs: T0 + 300_000 });
    b.clock.advance(60_000);
    const fresh = await b.login(JON, first.sessionId);
    expect(fresh.sessionId).toBe(first.sessionId);
    expect(fresh.issuedAtMs).toBe(T0 + 60_000);
    expect(fresh.issuedAtMs).toBeGreaterThan(first.issuedAtMs);
    expect(fresh.token === first.token).toBe(false);
    // Another login is another Bet360 session.
    expect((await b.login()).sessionId).toBe('sim-session-0002');
    expect(b.sim.platform.openedSessions()).toBe(2);
    // No balance in the answer: the balance comes from the game.
    expect(Object.keys(first).sort()).toEqual(['currency', 'displayName', 'expiresAtMs', 'issuedAtMs', 'playerId', 'sessionId', 'token']);
  });

  it('refuses an unknown demonstration player (404), an unknown session and the session of another player (404)', async () => {
    const other: DemoAccount = { playerId: 'sim-awa-test', displayName: 'Awa T.', currency: 'XOF', openingBalance: 1_000 };
    const b = await start({ accounts: [JON_DO_DEMO_ACCOUNT, other] });
    const unknownPlayer = await b.post(JSON.stringify({ playerId: 'sim-nobody', sessionId: null }));
    expect(unknownPlayer).toEqual({ status: 404, body: { code: 'UNKNOWN_DEMO_PLAYER' } });
    expect(validate(simulatedPlatformRefusalSchema, unknownPlayer.body).ok).toBe(true);
    expect(await b.post(JSON.stringify({ playerId: JON, sessionId: 'sim-session-9999' }))).toEqual({ status: 404, body: { code: 'UNKNOWN_SESSION' } });
    const jon = await b.login();
    expect(await b.post(JSON.stringify({ playerId: other.playerId, sessionId: jon.sessionId }))).toEqual({ status: 404, body: { code: 'UNKNOWN_SESSION' } });
    // The other demonstration account gets tokens of its own, and its own balance.
    expect(await b.login(other.playerId)).toMatchObject({ playerId: other.playerId, displayName: 'Awa T.' });
    expect(b.sim.wallet.ledger.balanceOf(other.playerId)).toBe(1_000);
    expect(b.sim.platform.openedSessions()).toBe(2);
  });

  it('refuses a malformed body or an extra field with 400 INVALID_REQUEST, and opens no session', async () => {
    const b = await start();
    const invalid = { status: 400, body: { code: 'INVALID_REQUEST' } };
    const bodies = [
      '',
      'not json',
      '[]',
      'null',
      '"sim-jon-do"',
      JSON.stringify({ playerId: JON }),
      JSON.stringify({ sessionId: null }),
      JSON.stringify({ playerId: JON, sessionId: null, balance: 1 }),
      JSON.stringify({ playerId: JON, sessionId: 12 }),
      JSON.stringify({ playerId: JON, sessionId: '' }),
      // Not a demonstration account: the platform issues tokens for `sim-…` only.
      JSON.stringify({ playerId: 'player-1001', sessionId: null }),
      JSON.stringify({ playerId: JON, sessionId: null, padding: 'x'.repeat(5_000) }),
    ];
    for (const body of bodies) expect(await b.post(body), body.slice(0, 40)).toEqual(invalid);
    expect(await b.post(JSON.stringify({ playerId: JON, sessionId: null }), {})).toMatchObject({ status: 200 });
    expect(b.sim.platform.openedSessions()).toBe(1);
    // Only POST exists, and nothing else under /sim: no route resets or credits an account.
    for (const [method, path] of [['GET', '/sim/session'], ['POST', '/sim/reset'], ['POST', '/sim/accounts'], ['DELETE', '/sim/session']] as const) {
      expect((await fetch(`${b.platformUrl}${path}`, { method })).status, `${method} ${path}`).toBe(404);
    }
  });

  it('issues tokens of the configured life, and refuses a life outside 1 second to 1 hour', async () => {
    const b = await start({ settings: { tokenLifeMs: 1_000 } });
    const { issuedAtMs, expiresAtMs, token } = await b.login();
    expect(expiresAtMs - issuedAtMs).toBe(1_000);
    b.clock.advance(999);
    expect(await b.client.validateSession({ token })).toMatchObject({ outcome: 'OK' });
    b.clock.advance(1);
    expect(await b.client.validateSession({ token })).toEqual({ outcome: 'REFUSED', code: 'SESSION_EXPIRED' });
    for (const tokenLifeMs of [999, 3_600_001, 1_000.5]) {
      expect(() => createSimulatedBet360({ keys: {}, env: SIMULATION_ENV, settings: { tokenLifeMs } })).toThrow(RangeError);
      expect(() => createSimulatedPlatform({ env: SIMULATION_ENV, tokenLifeMs })).toThrow(RangeError);
    }
  });
});

describe('J3-M0 (3) — POST /session/validate recognises a simulated session token', () => {
  it('a valid token: the player of the token, XOF, and `limits` equal to the setting (P-1)', async () => {
    const b = await start();
    const { token } = await b.login();
    expect(await b.client.validateSession({ token })).toEqual({ outcome: 'OK', playerId: JON, currency: 'XOF', limits: {} });

    const sessionLimits = { dailyStakeMaxXof: 250_000, note: 'carried, never read' };
    const c = await start({ settings: { sessionLimits } });
    expect(await c.client.validateSession({ token: (await c.login()).token })).toEqual({ outcome: 'OK', playerId: JON, currency: 'XOF', limits: sessionLimits });
    // The setting can be changed while the wallet runs, like the others.
    c.sim.wallet.ledger.settings.sessionLimits = {};
    expect(await c.client.validateSession({ token: (await c.login()).token })).toMatchObject({ limits: {} });
  });

  it('SESSION_INVALID: one character of the signature changed; a field of the content changed without signing again', async () => {
    const b = await start();
    const { token, sessionId, issuedAtMs, expiresAtMs } = await b.login();
    const invalid = { outcome: 'REFUSED', code: 'SESSION_INVALID' };
    expect(await b.client.validateSession({ token: withSignatureCharacterChanged(token) })).toEqual(invalid);
    const claims = { ...SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE, sessionId, issuedAtMs, expiresAtMs };
    // Sanity: these claims are the content of the token the platform issued.
    expect(token.startsWith(`${buildSimulatedSessionTokenSigningText(claims)}.`)).toBe(true);
    for (const forged of [{ ...claims, displayName: 'Jon Dough' }, { ...claims, expiresAtMs: expiresAtMs + 1 }, { ...claims, sessionId: 'sim-session-0002' }]) {
      expect(await b.client.validateSession({ token: `${buildSimulatedSessionTokenSigningText(forged)}.${signatureOf(token)}` })).toEqual(invalid);
    }
    // Not a simulated token at all, a token cut short, a token with a fourth part.
    for (const other of ['some-opaque-token', token.slice(0, -2), `${token}.00`, 'shsim1..']) expect(await b.client.validateSession({ token: other })).toEqual(invalid);
    expect(await b.client.validateSession({ token })).toMatchObject({ outcome: 'OK' });
  });

  it('SESSION_INVALID: a good signature under another key, for a player who is not a demonstration account, or with impossible instants', async () => {
    const b = await start();
    b.sim.wallet.ledger.setBalance('player-1001', 10_000);
    const invalid = { outcome: 'REFUSED', code: 'SESSION_INVALID' };
    const claims: SimulatedSessionTokenClaims = { ...SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE };
    const otherKey: SimulationSigningKey = { keyId: 'dev-sim-other-1', secret: 'dev-only-not-a-secret:another-development-key' };
    const sign = (changed: Partial<SimulatedSessionTokenClaims>, key: SimulationSigningKey = SIMULATED_PLATFORM_DEV_KEY) =>
      signSimulatedSessionToken({ ...claims, ...changed }, key);
    expect(await b.client.validateSession({ token: sign({ keyId: otherKey.keyId }, otherKey) })).toEqual(invalid);
    // Same key identifier, another secret: the signature is wrong.
    expect(await b.client.validateSession({ token: sign({}, { keyId: claims.keyId, secret: otherKey.secret }) })).toEqual(invalid);
    // The development key is public: anyone can sign for any player. Only demonstration accounts are recognised.
    expect(await b.client.validateSession({ token: sign({ playerId: 'player-1001' }) })).toEqual(invalid);
    expect(await b.client.validateSession({ token: sign({ playerId: 'sim-nobody' }) })).toEqual(invalid);
    // Issued more than 5 seconds in the future; a life of more than one hour.
    expect(await b.client.validateSession({ token: sign({ issuedAtMs: T0 + 5_001, expiresAtMs: T0 + 300_000 }) })).toEqual(invalid);
    expect(await b.client.validateSession({ token: sign({ issuedAtMs: T0 + 5_000, expiresAtMs: T0 + 300_000 }) })).toMatchObject({ outcome: 'OK' });
    expect(await b.client.validateSession({ token: sign({ issuedAtMs: T0, expiresAtMs: T0 + 3_600_001 }) })).toEqual(invalid);
    // A wallet that knows another key than the platform that signed refuses its tokens.
    const elsewhere = createSimulatedWallet({ keys: {}, env: SIMULATION_ENV, sessionKey: otherKey });
    expect(elsewhere.ledger.validateSession({ token: sign({}) }, T0)).toEqual(invalid);
    expect(elsewhere.ledger.validateSession({ token: sign({ keyId: otherKey.keyId }, otherKey) }, T0)).toMatchObject({ outcome: 'OK', playerId: JON });
  });

  it('SESSION_EXPIRED once the clock is 5 minutes further; PLAYER_BLOCKED for a blocked account', async () => {
    const b = await start();
    const { token } = await b.login();
    b.clock.advance(299_999);
    expect(await b.client.validateSession({ token })).toMatchObject({ outcome: 'OK' });
    b.clock.advance(1);
    expect(await b.client.validateSession({ token })).toEqual({ outcome: 'REFUSED', code: 'SESSION_EXPIRED' });
    // A fresh token of the same session is accepted; the account is then blocked.
    const fresh = await b.login(JON, 'sim-session-0001');
    expect(await b.client.validateSession({ token: fresh.token })).toMatchObject({ outcome: 'OK' });
    b.sim.wallet.ledger.setBlocked(JON, true);
    expect(await b.client.validateSession({ token: fresh.token })).toEqual({ outcome: 'REFUSED', code: 'PLAYER_BLOCKED' });
    // The platform still issues: it is the wallet that knows the account is blocked.
    expect((await b.post(JSON.stringify({ playerId: JON, sessionId: null }))).status).toBe(200);
  });

  it('the test tokens of `ledger.setSession` still work beside the simulated ones', async () => {
    const b = await start();
    b.sim.wallet.ledger.setBalance('player-1001', 10_000);
    b.sim.wallet.ledger.setSession('test-token-1001', 'player-1001');
    expect(await b.client.validateSession({ token: 'test-token-1001' })).toEqual({ outcome: 'OK', playerId: 'player-1001', currency: 'XOF', limits: {} });
  });
});

describe('J3-M0 (4) — the demonstration account "Jon Do"', () => {
  it('5 000 000 at start; a creation replayed keeps the balance; a reset returns to 5 000 000 and keeps the memory of the txId', async () => {
    const b = await start();
    expect(OPENING).toBe(5_000_000);
    expect(await b.client.getBalance({ playerId: JON })).toEqual({ outcome: 'OK', balance: 5_000_000 });
    expect(b.sim.wallet.ledger.demoAccounts()).toEqual([JON_DO_DEMO_ACCOUNT]);

    const first = await b.client.debit(debitOf('bet-jon-1', 1_000, JON));
    expect(first).toEqual({ outcome: 'OK', txId: 'bet-jon-1:debit', balance: 4_999_000 });
    // The creation replayed: nothing is created, nothing is credited again.
    expect(b.sim.wallet.ensureDemoAccounts()).toEqual([]);
    expect(b.sim.wallet.ledger.ensureDemoAccount(JON_DO_DEMO_ACCOUNT)).toBe(false);
    expect(await b.client.getBalance({ playerId: JON })).toEqual({ outcome: 'OK', balance: 4_999_000 });

    b.sim.wallet.resetDemoAccount();
    expect(await b.client.getBalance({ playerId: JON })).toEqual({ outcome: 'OK', balance: 5_000_000 });
    // The debit replayed after the reset: its FIRST answer, and no second debit.
    expect(await b.client.debit(debitOf('bet-jon-1', 1_000, JON))).toEqual(first);
    expect(await b.client.getBalance({ playerId: JON })).toEqual({ outcome: 'OK', balance: 5_000_000 });
    expect(b.sim.wallet.ledger.movements()).toMatchObject([{ txId: 'bet-jon-1:debit', type: 'DEBIT', playerId: JON, amount: 1_000, balanceAfter: 4_999_000, appliedAfterRollback: false }]);
    // The same txId with another amount is still a conflict; the bet debited before the reset can still be credited.
    expect(await b.client.debit(debitOf('bet-jon-1', 2_000, JON))).toEqual({ outcome: 'ERROR', code: 'TX_ID_CONFLICT' });
    expect(await b.client.credit(creditOf('bet-jon-1', 1_500, JON))).toEqual({ outcome: 'OK', txId: 'bet-jon-1:credit', balance: 5_001_500 });
  });

  it('a wallet started again starts from 5 000 000; the reset is a function, of demonstration accounts only', async () => {
    const b = await start();
    await b.client.debit(debitOf('bet-jon-1', 1_000, JON));
    const restarted = await start();
    expect(await restarted.client.getBalance({ playerId: JON })).toEqual({ outcome: 'OK', balance: 5_000_000 });
    b.sim.wallet.ledger.setBalance('player-1001', 10);
    expect(() => b.sim.wallet.resetDemoAccount('player-1001')).toThrow(RangeError);
    expect(() => b.sim.wallet.resetDemoAccount('sim-nobody')).toThrow(RangeError);
    expect(b.sim.wallet.ledger.balanceOf('player-1001')).toBe(10);
  });

  it('the plain simulated wallet creates Jon Do too, and a malformed or doubled demonstration account is refused', () => {
    const wallet = createSimulatedWallet({ keys: {}, env: SIMULATION_ENV });
    expect(wallet.ledger.balanceOf(JON)).toBe(5_000_000);
    const none = createSimulatedWallet({ keys: {}, env: SIMULATION_ENV, accounts: [] });
    expect(none.ledger.balanceOf(JON)).toBeNull();
    for (const accounts of [
      [{ ...JON_DO_DEMO_ACCOUNT, openingBalance: 0.5 }],
      [{ ...JON_DO_DEMO_ACCOUNT, openingBalance: -1 }],
      [{ ...JON_DO_DEMO_ACCOUNT, displayName: '' }],
      [JON_DO_DEMO_ACCOUNT, JON_DO_DEMO_ACCOUNT],
    ]) {
      expect(() => createSimulatedWallet({ keys: {}, env: SIMULATION_ENV, accounts: accounts as DemoAccount[] })).toThrow(RangeError);
    }
  });
});

describe('J3-M0 (5) — guards of D-097: the simulation is never created outside development', () => {
  const DEV = SIMULATION_ENV;
  const cases: readonly [string, { env?: Record<string, string | undefined>; sessionKey?: SimulationSigningKey; accounts?: DemoAccount[] }, SimulationStartRefusal[]][] = [
    ['NODE_ENV=production', { env: { ...DEV, NODE_ENV: 'production' } }, ['NOT_A_DEVELOPMENT_ENVIRONMENT']],
    ['NODE_ENV=staging', { env: { ...DEV, NODE_ENV: 'staging' } }, ['NOT_A_DEVELOPMENT_ENVIRONMENT']],
    ['NODE_ENV absent', { env: { BET360_INTEGRATION_MODE: 'simulated' } }, ['NOT_A_DEVELOPMENT_ENVIRONMENT']],
    ['BET360_INTEGRATION_MODE absent', { env: { NODE_ENV: 'development' } }, ['SIMULATED_MODE_NOT_REQUESTED']],
    ['BET360_INTEGRATION_MODE=real', { env: { NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'real' } }, ['SIMULATED_MODE_NOT_REQUESTED']],
    ['an empty environment', { env: {} }, ['NOT_A_DEVELOPMENT_ENVIRONMENT', 'SIMULATED_MODE_NOT_REQUESTED']],
    ['a key that is not named dev-sim-…', { sessionKey: { keyId: 'bet360-session-1', secret: SIMULATED_PLATFORM_DEV_KEY.secret } }, ['KEY_ID_NOT_A_SIMULATION_KEY']],
    ['a secret that does not start with dev-only-not-a-secret', { sessionKey: { keyId: SIMULATED_PLATFORM_DEV_KEY.keyId, secret: 'fictitious-value-pasted-by-mistake-0001' } }, ['SECRET_NOT_A_DEVELOPMENT_SECRET']],
    ['an account that is not named sim-…', { accounts: [JON_DO_DEMO_ACCOUNT, { ...JON_DO_DEMO_ACCOUNT, playerId: 'player-1001' }] }, ['ACCOUNT_NOT_A_DEMO_ACCOUNT']],
  ];
  const keys = { [TEST_KEY_ID]: new Uint8Array(32).fill(7) };
  const builders = {
    'the simulated wallet': (options: (typeof cases)[number][1]) => createSimulatedWallet({ keys, env: DEV, ...options }),
    'the simulated platform': (options: (typeof cases)[number][1]) => createSimulatedPlatform({ env: DEV, ...options }),
    'the simulated Bet360 (both)': (options: (typeof cases)[number][1]) => createSimulatedBet360({ keys, env: DEV, ...options }),
  };

  for (const [name, build] of Object.entries(builders)) {
    it.each(cases)(`${name} refuses to be created with %s`, (_label, options, refusals) => {
      let thrown: unknown;
      try {
        build(options);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(SimulatedWalletForbiddenError);
      const error = thrown as SimulatedWalletForbiddenError;
      expect(error.refusals).toEqual(refusals);
      // The error names the reasons, and never quotes the secret it was given.
      for (const refusal of refusals) expect(error.message).toContain(refusal);
      expect(error.message).not.toContain('fictitious-value-pasted-by-mistake');
    });

    it(`${name} is created with the two keys of D-097, the development key and demonstration accounts`, () => {
      expect(() => build({})).not.toThrow();
      expect(() => build({ env: { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated' } })).not.toThrow();
    });
  }

  it('every reason of the contract at once: the error lists the five of them', () => {
    try {
      createSimulatedBet360({ keys, env: { NODE_ENV: 'production' }, sessionKey: { keyId: 'k', secret: 'fictitious-value' }, accounts: [{ ...JON_DO_DEMO_ACCOUNT, playerId: 'vip-1' }] });
      expect.unreachable('the simulation must not be created');
    } catch (error) {
      expect((error as SimulatedWalletForbiddenError).refusals).toEqual([...SIMULATION_START_REFUSALS]);
    }
  });

  it('without an explicit environment the platform reads the one of the process, where the simulated mode is not requested', () => {
    // vitest sets NODE_ENV=test; nothing sets BET360_INTEGRATION_MODE for the unit tests.
    expect(process.env['BET360_INTEGRATION_MODE']).toBeUndefined();
    expect(() => createSimulatedPlatform()).toThrow(SimulatedWalletForbiddenError);
    expect(() => createSimulatedBet360({ keys })).toThrow(SimulatedWalletForbiddenError);
  });

  it('listens on the loopback interface only: 127.0.0.1 answers, another address of the machine does not', async () => {
    const b = await start();
    const url = new URL(b.platformUrl);
    expect(url.hostname).toBe('127.0.0.1');
    const others = Object.values(networkInterfaces())
      .flat()
      .filter((address) => address !== undefined && address.family === 'IPv4' && !address.internal)
      .map((address) => address?.address ?? '');
    for (const address of others) {
      await expect(fetch(`http://${address}:${url.port}/sim/session`, { method: 'POST', body: '{}', signal: AbortSignal.timeout(2_000) })).rejects.toThrow();
    }
    // The server is bound to 127.0.0.1 by a constant of the contract; `listen` takes a port and nothing else.
    expect(b.sim.listen.length).toBeLessThanOrEqual(1);
    expect(b.sim.wallet.listen.length).toBeLessThanOrEqual(1);
  });

  it('starts from the environment of a developer, and refuses an environment that is not development', async () => {
    const dev = { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated', WALLET_CONNECTOR_PORT: '0' };
    const running = await startSimulatorFromEnv(dev);
    benches.push(running.simulator);
    expect(new URL(running.platformUrl).hostname).toBe('127.0.0.1');
    expect(running.walletKeyId).toBe(SIMULATOR_DEV_WALLET_KEY.keyId);
    const answer = await fetch(`${running.platformUrl}/sim/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ playerId: JON, sessionId: null }) });
    expect(validate(simulatedSessionResponseSchema, await answer.json()).ok).toBe(true);
    // The wallet API of that simulator accepts the published development key.
    const client = new HttpWalletClient({ baseUrl: running.walletBaseUrl, keyId: SIMULATOR_DEV_WALLET_KEY.keyId, secret: new TextEncoder().encode(SIMULATOR_DEV_WALLET_KEY.secret), observer: createWalletCallRecorder(), allowInsecureHttp: true });
    expect(await client.getBalance({ playerId: JON })).toEqual({ outcome: 'OK', balance: 5_000_000 });
    client.close();

    // The development tool `npm run balance`: the same balance, read with the same published key.
    const toolEnv = { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated', WALLET_BASE_URL: running.walletBaseUrl };
    expect(await readDemoBalance(toolEnv)).toEqual({ playerId: 'sim-jon-do', balance: 5_000_000 });
    expect(await readDemoBalance(toolEnv, 'sim-jon-do')).toEqual({ playerId: 'sim-jon-do', balance: 5_000_000 });
    await expect(readDemoBalance(toolEnv, 'sim-nobody')).rejects.toThrow('REFUSED PLAYER_NOT_FOUND');
    // It reads a SIMULATED wallet only, and says nothing of a key when the key is wrong.
    await expect(readDemoBalance({ ...toolEnv, NODE_ENV: 'production' })).rejects.toBeInstanceOf(SimulatorConfigError);
    await expect(readDemoBalance({ ...toolEnv, BET360_INTEGRATION_MODE: 'real' })).rejects.toBeInstanceOf(SimulatorConfigError);
    const wrongKey = await readDemoBalance({ ...toolEnv, WALLET_KEY_ID: 'game-crash-dev', WALLET_HMAC_KEY: 'fictitious-wrong-secret-0123456789abcdef' }).catch((error: unknown) => error);
    expect(wrongKey).toBeInstanceOf(Error);
    expect((wrongKey as Error).message).not.toContain('fictitious-wrong-secret');

    await expect(startSimulatorFromEnv({ ...dev, NODE_ENV: 'production' })).rejects.toBeInstanceOf(SimulatedWalletForbiddenError);
    await expect(startSimulatorFromEnv({ NODE_ENV: 'development', WALLET_CONNECTOR_PORT: '0' })).rejects.toBeInstanceOf(SimulatedWalletForbiddenError);
    await expect(startSimulatorFromEnv({ ...dev, SIM_SESSION_KEY_ID: 'bet360-live-1', SIM_SESSION_KEY_SECRET: 'fictitious-value-pasted-by-mistake-0001' })).rejects.toMatchObject({ refusals: ['KEY_ID_NOT_A_SIMULATION_KEY', 'SECRET_NOT_A_DEVELOPMENT_SECRET'] });
    await expect(startSimulatorFromEnv({ ...dev, SIM_SESSION_KEY_ID: 'dev-sim-bet360-1' })).rejects.toBeInstanceOf(SimulatorConfigError);
    await expect(startSimulatorFromEnv({ ...dev, WALLET_HMAC_KEY: 'dev-only-not-a-secret' })).rejects.toBeInstanceOf(SimulatorConfigError);
    await expect(startSimulatorFromEnv({ ...dev, WALLET_CONNECTOR_PORT: '80a' })).rejects.toBeInstanceOf(SimulatorConfigError);
    // The key of `.env.example` is the published development key.
    const explicit = await startSimulatorFromEnv({ ...dev, SIM_SESSION_KEY_ID: SIMULATED_PLATFORM_DEV_KEY.keyId, SIM_SESSION_KEY_SECRET: SIMULATED_PLATFORM_DEV_KEY.secret });
    benches.push(explicit.simulator);
    expect(explicit.simulator.platform.keyId).toBe('dev-sim-bet360-1');
  });

  it('no whole token in any output: nothing is written while tokens are issued, checked and refused, and no report of the client holds one', async () => {
    const written: string[] = [];
    const capture = (chunk: unknown): boolean => {
      written.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8'));
      return true;
    };
    const spies = [
      vi.spyOn(process.stdout, 'write').mockImplementation(capture),
      vi.spyOn(process.stderr, 'write').mockImplementation(capture),
      ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void written.push(args.map(String).join(' ')))),
    ];
    const seen = { reports: '', errors: '' };
    try {
      const b = await start();
      const { token } = await b.login();
      await b.client.validateSession({ token });
      await b.client.validateSession({ token: withSignatureCharacterChanged(token) });
      b.clock.advance(300_000);
      await b.client.validateSession({ token });
      await b.post('not json');
      seen.reports = JSON.stringify(b.recorder.reports());
      try {
        createSimulatedBet360({ keys: {}, env: {} });
      } catch (error) {
        seen.errors = String(error);
      }
      expect(WHOLE_TOKEN.test(token)).toBe(true);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    const outputs = [...written, seen.reports, seen.errors].join('\n');
    expect(outputs.includes('shsim1.')).toBe(false);
    expect(seen.reports).toContain('sessionValidate');
    expect(seen.errors).toContain('NOT_A_DEVELOPMENT_ENVIRONMENT');
  });

  it('no whole token is written in a source or a test of this workspace: they come from the contract', () => {
    const root = join(import.meta.dirname, '..');
    const files = (readdirSync(root, { recursive: true }) as string[]).filter((file) => file.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(20);
    expect(files.filter((file) => WHOLE_TOKEN.test(readFileSync(join(root, file), 'utf8')))).toEqual([]);
    expect(WHOLE_TOKEN.test(readFileSync(join(root, '..', 'README.md'), 'utf8'))).toBe(false);
  });
});

describe('J3-M0 (4, 6) — settings P-1 to P-3 come from the contract', () => {
  it('the lists of values and the defaults of the simulator are those of simulatedIntegrationSettingsSchema', () => {
    const { entries } = simulatedIntegrationSettingsSchema;
    expect([...UNKNOWN_DEBIT_ROLLBACK_MODES]).toEqual(entries.unknownDebitRollback.options);
    expect([...LATE_DEBIT_MODES]).toEqual(entries.lateDebit.options);
    expect(entries.stakeFunding.options).toEqual(['SINGLE_REAL_BALANCE']);
    const { tokenLifeMs, ...walletDefaults } = SIMULATED_INTEGRATION_DEFAULTS;
    expect(DEFAULT_SIMULATED_WALLET_SETTINGS).toEqual(walletDefaults);
    expect(tokenLifeMs).toBe(300_000);
    expect(resolveSimulatedSettings()).toEqual(SIMULATED_INTEGRATION_DEFAULTS);
    expect(createSimulatedWallet({ keys: {}, env: SIMULATION_ENV }).ledger.settings).toEqual(walletDefaults);
    expect(createSimulatedWallet({ keys: {}, env: SIMULATION_ENV, settings: { lateDebit: 'APPLIED', sessionLimits: { a: 1 } } }).ledger.settings).toEqual({ ...walletDefaults, lateDebit: 'APPLIED', sessionLimits: { a: 1 } });
  });

  it('refuses a setting the contract refuses, without quoting its value', () => {
    const bad: Record<string, unknown>[] = [
      { lateDebit: 'SOMETIMES' },
      { unknownDebitRollback: 'OK' },
      { stakeFunding: 'BONUS_FIRST' },
      { sessionLimits: [] },
      { sessionLimits: null },
      { tokenLifeMs: 10 },
      { bonusBalance: 5_000 },
    ];
    for (const settings of bad) {
      expect(() => createSimulatedWallet({ keys: {}, env: SIMULATION_ENV, settings: settings as Partial<SimulatedIntegrationSettings> }), JSON.stringify(settings)).toThrow(RangeError);
      expect(() => createSimulatedBet360({ keys: {}, env: SIMULATION_ENV, settings: settings as Partial<SimulatedIntegrationSettings> }), JSON.stringify(settings)).toThrow(RangeError);
    }
    expect(() => resolveSimulatedSettings({ stakeFunding: 'BONUS_FIRST' as 'SINGLE_REAL_BALANCE' })).toThrow(/stakeFunding/);
    expect(() => resolveSimulatedSettings({ stakeFunding: 'BONUS_FIRST' as 'SINGLE_REAL_BALANCE' })).not.toThrow(/BONUS_FIRST/);
  });

  /** EC-21 on Jon Do: the debit is held on the network, the game gives up and cancels it, the debit then reaches the wallet. */
  const lateDebitOnJonDo = async (b: Bench, stake: number) => {
    b.sim.wallet.injectFault({ call: 'debit', fault: { kind: 'HOLD' } });
    const debit = await b.impatient.debit(debitOf('bet-jon-late', stake, JON));
    const rollback = await b.client.rollback(rollbackOf('bet-jon-late', JON));
    const held = b.sim.wallet.heldRequests();
    const late = b.sim.wallet.releaseHeld(held[0]?.index ?? -1);
    return { debit, rollback, late: JSON.parse(late.body) as unknown };
  };
  /** What the game says of Jon Do's balance: the bet does not exist (debit unknown, rollback accepted). */
  const BALANCE_THE_GAME_SAYS = OPENING;

  it('P-3 by default (REFUSED): the late debit is refused and the balance of Jon Do is right', async () => {
    const b = await start();
    const { debit, rollback, late } = await lateDebitOnJonDo(b, 3_000);
    expect(debit).toEqual({ outcome: 'UNKNOWN', reason: 'TIMEOUT' });
    expect(rollback).toEqual({ outcome: 'OK', txId: 'bet-jon-late:rollback', originalTxId: 'bet-jon-late:debit', balance: OPENING });
    expect(late).toEqual({ outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' });
    expect(b.sim.wallet.ledger.balanceOf(JON)).toBe(BALANCE_THE_GAME_SAYS);
    expect(b.sim.wallet.ledger.movements()).toEqual([]);
  });

  it("P-3 set to APPLIED: Jon Do's balance is lower than what the game says by EXACTLY the stake, and the movement is marked appliedAfterRollback", async () => {
    const stake = 3_000;
    const b = await start({ settings: { lateDebit: 'APPLIED' } });
    const { debit, rollback, late } = await lateDebitOnJonDo(b, stake);
    expect(debit).toEqual({ outcome: 'UNKNOWN', reason: 'TIMEOUT' });
    expect(rollback).toMatchObject({ outcome: 'OK', balance: OPENING });
    expect(late).toEqual({ outcome: 'OK', txId: 'bet-jon-late:debit', balance: OPENING - stake });
    expect(BALANCE_THE_GAME_SAYS - (b.sim.wallet.ledger.balanceOf(JON) ?? 0)).toBe(stake);
    expect(b.sim.wallet.ledger.movements()).toMatchObject([{ txId: 'bet-jon-late:debit', type: 'DEBIT', playerId: JON, amount: stake, balanceAfter: 4_997_000, appliedAfterRollback: true }]);
    // Nothing the game can do afterwards repairs it: the rollback replayed gets its first answer.
    expect(await b.client.rollback(rollbackOf('bet-jon-late', JON))).toEqual(rollback);
    expect(b.sim.wallet.ledger.balanceOf(JON)).toBe(4_997_000);
  });

  it('P-3, other half (DEBIT_NOT_FOUND): the rollback of an unknown debit is refused and nothing is remembered', async () => {
    const b = await start({ settings: { unknownDebitRollback: 'DEBIT_NOT_FOUND' } });
    expect(await b.client.rollback(rollbackOf('bet-jon-2', JON))).toEqual({ outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' });
    expect(await b.client.debit(debitOf('bet-jon-2', 500, JON))).toMatchObject({ outcome: 'OK', balance: OPENING - 500 });
  });

  it('P-2: one balance of real money — a stake is debited from it and a gain credited to it in full', async () => {
    const b = await start();
    expect(b.sim.wallet.ledger.settings.stakeFunding).toBe('SINGLE_REAL_BALANCE');
    expect(await b.client.debit(debitOf('bet-jon-3', 10_000, JON))).toMatchObject({ outcome: 'OK', balance: 4_990_000 });
    expect(await b.client.credit(creditOf('bet-jon-3', 20_000, JON))).toMatchObject({ outcome: 'OK', balance: 5_010_000 });
    expect(await b.client.getBalance({ playerId: JON })).toEqual({ outcome: 'OK', balance: 5_010_000 });
  });
});
