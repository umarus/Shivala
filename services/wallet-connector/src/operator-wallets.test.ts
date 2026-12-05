import { createHash, createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { performance } from 'node:perf_hooks';

import { deriveTxId, validate } from '@shivala/protocol';
import { OPERATOR_AUTH_HEADERS, buildOperatorSigningText, launchRequestSchema } from '@shivala/protocol/multi-operator';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createOperatorWalletCallRecorder, createOperatorWallets, listOperatorWalletsRefusals, OperatorWalletsConfigError, readOperatorWalletConfigs, WalletCurrencyError, WalletOperatorUnknownError } from './client/operator-wallets.js';
import type { OperatorWalletCallRecorder, OperatorWalletConfig, OperatorWallets } from './client/operator-wallets.js';
import { WalletRequestError } from './client/http-wallet-client.js';
import { WALLET_CALLS_V1_1, WALLET_CONTENT_TYPE } from './contract/api.js';
import type { CreditRequestV11, DebitRequestV11, RollbackRequestV11 } from './contract/schemas-v1-1.js';
import { generateWalletNonce, signWalletRequest, verifyWalletSignature } from './contract/signature.js';
import { SIMULATOR_DEV_OPERATOR_WALLET_KEYS } from './dev-wallet-key.js';
import { SimulatedWalletForbiddenError } from './simulated/guards.js';
import { DEMO_OPERATORS, JANE_DOE_EUR_DEMO_ACCOUNT, SIMULATOR_DEV_OPERATOR_LAUNCHER_KEYS, createSimulatedOperators, startSimulatedOperatorsFromEnv } from './simulated/simulated-operators.js';
import type { SimulatedOperator, SimulatedOperators } from './simulated/simulated-operators.js';
import { SIMULATION_ENV } from './test-support.js';

// J6-M2: one wallet per operator, chosen by `operatorId`, contract 1.1; the two simulated
// demonstration operators, each on its own local server. Real HTTP over ephemeral ports.

const XOF = 'demo-xof';
const EUR = 'demo-eur';
const JON = 'sim-jon-do';
const JANE = JANE_DOE_EUR_DEMO_ACCOUNT.playerId;
const ROUND = 'r-000042';
const PATIENT_MS = 5_000;

const debit = (betId: string, amount: number, playerId: string, currency: 'XOF' | 'EUR'): DebitRequestV11 => ({ txId: deriveTxId(betId, 'DEBIT'), playerId, roundId: ROUND, betId, amount, currency });
const credit = (betId: string, amount: number, playerId: string, currency: 'XOF' | 'EUR'): CreditRequestV11 => ({ txId: deriveTxId(betId, 'CREDIT'), playerId, roundId: ROUND, betId, amount, currency });
const rollback = (betId: string, playerId: string, currency: 'XOF' | 'EUR'): RollbackRequestV11 => ({ txId: deriveTxId(betId, 'ROLLBACK'), originalTxId: deriveTxId(betId, 'DEBIT'), playerId, currency });
const allCalls = (ms: number) => ({ sessionValidate: ms, balance: ms, debit: ms, credit: ms, rollback: ms });

interface Platform {
  readonly simulated: SimulatedOperators;
  readonly xof: SimulatedOperator;
  readonly eur: SimulatedOperator;
  readonly configs: readonly OperatorWalletConfig[];
  readonly wallets: OperatorWallets;
  readonly recorder: OperatorWalletCallRecorder;
}

async function startPlatform(overrides: Partial<Record<string, Partial<OperatorWalletConfig>>> = {}): Promise<Platform> {
  const simulated = createSimulatedOperators({ env: SIMULATION_ENV });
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
      timeoutsMs: allCalls(PATIENT_MS),
      ...overrides[spec.operatorId],
    }),
  );
  const recorder = createOperatorWalletCallRecorder();
  const wallets = createOperatorWallets({ operators: configs, observer: recorder, env: SIMULATION_ENV });
  const xof = simulated.operators.get(XOF);
  const eur = simulated.operators.get(EUR);
  if (xof === undefined || eur === undefined) throw new Error('the two demonstration operators');
  return { simulated, xof, eur, configs, wallets, recorder };
}

describe('J6-M2 — one wallet per operator, chosen by operatorId (contract 1.1)', () => {
  let p: Platform;
  beforeEach(async () => {
    p = await startPlatform();
  });
  afterEach(async () => {
    p.wallets.close();
    await p.simulated.close();
  });

  it('the two demonstration operators: Jon Do with 5 000 000 F at demo-xof, Jane Doe with 5 000,00 € (500000 cents) at demo-eur', async () => {
    expect(await p.wallets.getBalance(XOF, { playerId: JON })).toEqual({ outcome: 'OK', balance: 5_000_000, currency: 'XOF' });
    expect(await p.wallets.getBalance(EUR, { playerId: JANE })).toEqual({ outcome: 'OK', balance: 500_000, currency: 'EUR' });
    // Each wallet knows its own players only.
    expect(await p.wallets.getBalance(XOF, { playerId: JANE })).toEqual({ outcome: 'REFUSED', code: 'PLAYER_NOT_FOUND' });
    expect(p.wallets.operatorIds).toEqual([XOF, EUR]);
  });

  it('a debit of A goes to the URL of A, signed with the key of A, never to B', async () => {
    expect(await p.wallets.debit(XOF, debit('bet-a', 2_500, JON, 'XOF'))).toEqual({ outcome: 'OK', txId: 'bet-a:debit', balance: 4_997_500, currency: 'XOF' });
    const [received, ...others] = p.xof.wallet.receivedRequests();
    expect(others).toEqual([]);
    expect(p.eur.wallet.receivedRequests()).toEqual([]);
    const keyOf = (operatorId: string) => DEMO_OPERATORS.find((spec) => spec.operatorId === operatorId)?.walletKey;
    expect(received?.headers['x-game-key-id']).toBe(keyOf(XOF)?.keyId);
    const verify = (operatorId: string) =>
      received === undefined
        ? null
        : verifyWalletSignature({
            headers: received.headers,
            method: received.method,
            requestTarget: received.target,
            body: received.body,
            resolveSecret: () => new TextEncoder().encode(keyOf(operatorId)?.secret ?? ''),
            nowMs: Date.now(),
            maxSkewMs: 30_000,
          }).ok;
    expect(verify(XOF)).toBe(true);
    expect(verify(EUR)).toBe(false);
    expect(JSON.parse(Buffer.from(received?.body ?? new Uint8Array()).toString('utf8'))).toMatchObject({ amount: 2_500, currency: 'XOF' });
  });

  it('an answer of B to a request of A is unreadable: another txId, or another currency, is never a success', async () => {
    const answerOfB = await p.wallets.debit(EUR, debit('bet-b', 100, JANE, 'EUR'));
    expect(answerOfB).toMatchObject({ outcome: 'OK', currency: 'EUR' });
    // The wallet of A answers with what B answered (crossed routes, a proxy that mixed them up).
    p.xof.wallet.injectFault({ call: 'debit', fault: { kind: 'RAW_BODY', body: JSON.stringify(answerOfB) } });
    expect(await p.wallets.debit(XOF, debit('bet-a', 100, JON, 'XOF'))).toEqual({ outcome: 'UNKNOWN', reason: 'INVALID_RESPONSE' });
    // Same txId, but in the currency of B.
    p.xof.wallet.injectFault({ call: 'debit', fault: { kind: 'EXTRA_FIELDS', fields: { currency: 'EUR' } } });
    expect(await p.wallets.debit(XOF, debit('bet-a2', 100, JON, 'XOF'))).toEqual({ outcome: 'UNKNOWN', reason: 'INVALID_RESPONSE' });
    const reports = p.recorder.reports().filter((report) => report.operatorId === XOF && report.call === 'debit');
    expect(reports.map((report) => [report.invalidResponseCause, report.immediateAlert])).toEqual([
      ['ECHO_MISMATCH', true],
      ['ECHO_MISMATCH', true],
    ]);
  });

  it('a debit of 1 cent (0,01 €) goes through and is found, to the cent, in the simulated balance; credit and rollback too', async () => {
    expect(await p.wallets.debit(EUR, debit('cent', 1, JANE, 'EUR'))).toEqual({ outcome: 'OK', txId: 'cent:debit', balance: 499_999, currency: 'EUR' });
    expect(p.eur.balanceOf(JANE)).toBe(499_999);
    expect(p.eur.wallet.ledger.movements()).toMatchObject([{ type: 'DEBIT', amount: 1, balanceAfter: 499_999 }]);
    // 0,01 € at 1,37x: 1 cent (rounded down to the cent, D-114).
    expect(await p.wallets.credit(EUR, credit('cent', 1, JANE, 'EUR'))).toMatchObject({ outcome: 'OK', balance: 500_000 });
    expect(await p.wallets.debit(EUR, debit('back', 1_234, JANE, 'EUR'))).toMatchObject({ outcome: 'OK', balance: 498_766 });
    expect(await p.wallets.rollback(EUR, rollback('back', JANE, 'EUR'))).toMatchObject({ outcome: 'OK', balance: 500_000, currency: 'EUR' });
    expect(p.eur.balanceOf(JANE)).toBe(500_000);
  });

  it('a session of demo-eur whose session/validate answers XOF is refused', async () => {
    const session = p.eur.issueSession(JANE);
    expect(session).toMatchObject({ operatorId: EUR, currency: 'EUR' });
    const token = session?.token ?? '';
    expect(await p.wallets.validateSession(EUR, { token })).toMatchObject({ outcome: 'OK', playerId: JANE, currency: 'EUR' });
    p.eur.wallet.injectFault({ call: 'sessionValidate', fault: { kind: 'EXTRA_FIELDS', fields: { currency: 'XOF' } } });
    expect(await p.wallets.validateSession(EUR, { token })).toEqual({ outcome: 'CURRENCY_MISMATCH', expected: 'EUR', received: 'XOF' });
    // The token of an operator means nothing at another.
    expect(await p.wallets.validateSession(XOF, { token })).toEqual({ outcome: 'REFUSED', code: 'SESSION_INVALID' });
  });

  it('D-124 — session/validate 1.1 gives the nickname of the account (optional); a malformed one is ignored, the session stays valid', async () => {
    const token = p.eur.issueSession(JANE)?.token ?? '';
    expect(await p.wallets.validateSession(EUR, { token })).toEqual({ outcome: 'OK', playerId: JANE, currency: 'EUR', limits: {}, displayName: 'Jane Doe' });
    for (const displayName of ['', ' Jane', 'x'.repeat(33), 'Jane\u0007', 42]) {
      p.eur.wallet.injectFault({ call: 'sessionValidate', fault: { kind: 'EXTRA_FIELDS', fields: { displayName } } });
      const answer = await p.wallets.validateSession(EUR, { token });
      expect(answer, JSON.stringify(displayName)).toEqual({ outcome: 'OK', playerId: JANE, currency: 'EUR', limits: {} });
    }
  });

  it('no call without an operator: an unknown operator, a movement in another currency, nothing is sent', async () => {
    for (const operatorId of ['', 'demo-usd', 'DEMO-XOF']) {
      await expect(p.wallets.debit(operatorId, debit('bet-x', 100, JON, 'XOF'))).rejects.toBeInstanceOf(WalletOperatorUnknownError);
    }
    await expect(p.wallets.debit(XOF, debit('bet-x', 100, JON, 'EUR'))).rejects.toBeInstanceOf(WalletCurrencyError);
    await expect(p.wallets.credit(EUR, credit('bet-x', 100, JANE, 'XOF'))).rejects.toBeInstanceOf(WalletCurrencyError);
    await expect(p.wallets.rollback(EUR, rollback('bet-x', JANE, 'XOF'))).rejects.toBeInstanceOf(WalletCurrencyError);
    // A decimal amount, a missing currency: refused by the contract before anything is sent.
    await expect(p.wallets.debit(EUR, { ...debit('bet-x', 100, JANE, 'EUR'), amount: 12.34 })).rejects.toBeInstanceOf(WalletRequestError);
    const { currency: _currency, ...withoutCurrency } = debit('bet-x', 100, JANE, 'EUR');
    await expect(p.wallets.debit(EUR, withoutCurrency as DebitRequestV11)).rejects.toBeInstanceOf(WalletRequestError);
    expect(p.xof.wallet.receivedRequests()).toEqual([]);
    expect(p.eur.wallet.receivedRequests()).toEqual([]);
  });

  it('the simulated wallet refuses a movement in another currency than its own, and moves nothing (contract 1.1)', async () => {
    const config = p.configs.find((each) => each.operatorId === EUR);
    const url = new URL(config?.baseUrl ?? '');
    const send = async (body: unknown, call: 'debit' | 'credit' | 'rollback' = 'debit') => {
      const { method, path } = WALLET_CALLS_V1_1[call];
      const target = `${url.pathname}${path}`;
      const bytes = new TextEncoder().encode(JSON.stringify(body));
      const headers = signWalletRequest({ keyId: config?.keyId ?? '', secret: config?.secret ?? new Uint8Array(), timestampMs: Date.now(), nonce: generateWalletNonce(), method, requestTarget: target, body: bytes });
      const response = await fetch(new URL(target, url.origin), { method, headers: { ...headers, 'content-type': WALLET_CONTENT_TYPE }, body: bytes });
      return { status: response.status, body: (await response.json()) as unknown };
    };
    expect(await send(debit('raw-1', 100, JANE, 'XOF'))).toEqual({ status: 400, body: { outcome: 'ERROR', code: 'INVALID_REQUEST' } });
    const { currency: _currency, ...withoutCurrency } = debit('raw-2', 100, JANE, 'EUR');
    expect(await send(withoutCurrency)).toEqual({ status: 400, body: { outcome: 'ERROR', code: 'INVALID_REQUEST' } });
    expect(await send({ ...debit('raw-3', 100, JANE, 'EUR'), amount: 1.5 })).toEqual({ status: 400, body: { outcome: 'ERROR', code: 'INVALID_REQUEST' } });
    expect(p.eur.balanceOf(JANE)).toBe(500_000);
    // J6-M5: credit and rollback alike — a real debit of 12,34 €, then a credit and a rollback in XOF or without currency.
    expect(await send(debit('raw-4', 1_234, JANE, 'EUR'))).toMatchObject({ status: 200, body: { outcome: 'OK', balance: 498_766, currency: 'EUR' } });
    const rejected = { status: 400, body: { outcome: 'ERROR', code: 'INVALID_REQUEST' } };
    expect(await send(credit('raw-4', 1_690, JANE, 'XOF'), 'credit')).toEqual(rejected);
    const { currency: _creditCurrency, ...creditWithoutCurrency } = credit('raw-4', 1_690, JANE, 'EUR');
    expect(await send(creditWithoutCurrency, 'credit')).toEqual(rejected);
    expect(await send({ ...credit('raw-4', 1_690, JANE, 'EUR'), amount: 16.9 }, 'credit')).toEqual(rejected);
    const rollback = { txId: 'raw-4:rollback', originalTxId: 'raw-4:debit', playerId: JANE };
    expect(await send({ ...rollback, currency: 'USD' }, 'rollback')).toEqual(rejected);
    expect(await send(rollback, 'rollback')).toEqual(rejected);
    expect(p.eur.balanceOf(JANE)).toBe(498_766);
    // Nothing was remembered: the same txIds, in the right currency, still apply.
    expect(await send(credit('raw-4', 1_690, JANE, 'EUR'), 'credit')).toMatchObject({ status: 200, body: { outcome: 'OK', balance: 500_456, currency: 'EUR' } });
  });

  it('measures are kept per operator', async () => {
    await p.wallets.debit(XOF, debit('m-1', 100, JON, 'XOF'));
    await p.wallets.debit(EUR, debit('m-2', 100, JANE, 'EUR'));
    await p.wallets.debit(EUR, debit('m-3', 100, JANE, 'EUR'));
    const measures = p.recorder.measures();
    expect(measures[XOF]?.calls).toEqual({ debit: { OK: 1 } });
    expect(measures[EUR]?.calls).toEqual({ debit: { OK: 2 } });
  });
});

describe('J6-M2 — a failure of the wallet of A delays no call of B', () => {
  let p: Platform;
  beforeEach(async () => {
    // A holds few connections and waits long: the worst case for a shared pool.
    p = await startPlatform({ [XOF]: { maxSockets: 1, timeoutsMs: allCalls(3_000) } });
  });
  afterEach(async () => {
    p.wallets.close();
    await p.simulated.close();
  });

  it('while every call to A hangs, twenty calls to B answer at once', async () => {
    p.xof.wallet.injectFault({ call: 'debit', times: 5, fault: { kind: 'NO_RESPONSE', effect: 'NOT_APPLIED', connection: 'KEPT_OPEN' } });
    const hanging = Array.from({ length: 5 }, (_, index) => p.wallets.debit(XOF, debit(`hang-${String(index)}`, 100, JON, 'XOF')));
    const started = performance.now();
    const durations: number[] = [];
    await Promise.all(
      Array.from({ length: 20 }, async (_, index) => {
        const begin = performance.now();
        const result = await p.wallets.debit(EUR, debit(`fast-${String(index)}`, 1, JANE, 'EUR'));
        durations.push(performance.now() - begin);
        expect(result).toMatchObject({ outcome: 'OK' });
      }),
    );
    // Far below the 3 s that A makes its callers wait.
    expect(performance.now() - started).toBeLessThan(1_500);
    expect(Math.max(...durations)).toBeLessThan(1_500);
    for (const result of await Promise.all(hanging)) expect(result).toEqual({ outcome: 'UNKNOWN', reason: 'TIMEOUT' });
    expect(p.eur.balanceOf(JANE)).toBe(500_000 - 20);
  }, 20_000);

  it('A cut off: B answers', async () => {
    p.xof.wallet.setUnavailable(true);
    const [a, b] = await Promise.all([p.wallets.getBalance(XOF, { playerId: JON }), p.wallets.getBalance(EUR, { playerId: JANE })]);
    expect(a).toEqual({ outcome: 'UNKNOWN', reason: 'NETWORK_ERROR' });
    expect(b).toEqual({ outcome: 'OK', balance: 500_000, currency: 'EUR' });
  });
});

describe('J6-M2 — the wallets refuse to start outside development when a key is missing or shared', () => {
  const base = (operatorId: string, secret: string | null, keyId: string | null = `key-${operatorId}`): OperatorWalletConfig => ({
    operatorId,
    currency: 'XOF',
    active: true,
    baseUrl: 'https://wallet.example',
    keyId,
    secret: secret === null ? null : new TextEncoder().encode(secret),
  });
  const PRODUCTION = { NODE_ENV: 'production' };
  const secretA = 'a'.repeat(32);
  const secretB = 'b'.repeat(32);

  it('an active operator without its key, two operators with one secret or one key identifier, a development secret: refused', () => {
    expect(listOperatorWalletsRefusals([base('op-a', secretA), base('op-b', secretB)], PRODUCTION)).toEqual([]);
    expect(listOperatorWalletsRefusals([base('op-a', null)], PRODUCTION)).toEqual(['op-a: active without its wallet key']);
    expect(listOperatorWalletsRefusals([base('op-a', secretA), base('op-b', secretA)], PRODUCTION)).toEqual(['op-a and op-b: one secret for two operators']);
    expect(listOperatorWalletsRefusals([base('op-a', secretA, 'k'), base('op-b', secretB, 'k')], PRODUCTION)).toEqual(['op-a and op-b: one key identifier for two operators']);
    expect(listOperatorWalletsRefusals([base('op-a', `dev-only-not-a-secret:${secretA}`)], PRODUCTION)).toEqual(['op-a: a development secret outside development']);
    expect(listOperatorWalletsRefusals([base('op-a', secretA), base('op-a', secretB)], PRODUCTION)).toContain('op-a: configured twice');
    // An inactive operator needs no key, and has no client.
    expect(listOperatorWalletsRefusals([{ ...base('op-a', null), active: false }], PRODUCTION)).toEqual([]);
    // In development, a secret shared by two simulated operators does not stop the developer; a missing key does.
    expect(listOperatorWalletsRefusals([base('op-a', secretA), base('op-b', secretA)], SIMULATION_ENV)).toEqual([]);
    expect(listOperatorWalletsRefusals([base('op-a', null)], SIMULATION_ENV)).toEqual(['op-a: active without its wallet key']);
  });

  it('createOperatorWallets throws before building any client, and names no secret', () => {
    let error: unknown;
    try {
      createOperatorWallets({ operators: [base('op-a', secretA), base('op-b', secretA)], observer: createOperatorWalletCallRecorder(), env: PRODUCTION });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(OperatorWalletsConfigError);
    expect(String(error)).not.toContain(secretA);
    const wallets = createOperatorWallets({ operators: [{ ...base('op-a', null), active: false }, base('op-b', secretB)], observer: createOperatorWalletCallRecorder(), env: PRODUCTION });
    expect(wallets.operatorIds).toEqual(['op-b']);
    expect(() => wallets.of('op-a')).toThrow(WalletOperatorUnknownError);
    wallets.close();
  });

  it('reads the wallets from the environment; in development only, the demonstration operators default to their published keys', () => {
    const env = {
      ...SIMULATION_ENV,
      WALLET_OPERATORS: 'demo-xof,demo-eur',
      WALLET_DEMO_XOF_CURRENCY: 'XOF',
      WALLET_DEMO_XOF_BASE_URL: 'http://127.0.0.1:8090/wallet/v1',
      WALLET_DEMO_EUR_CURRENCY: 'EUR',
      WALLET_DEMO_EUR_BASE_URL: 'http://127.0.0.1:8091/wallet/v1',
    };
    const configs = readOperatorWalletConfigs(env);
    expect(configs.map((config) => [config.operatorId, config.currency, config.keyId])).toEqual([
      [XOF, 'XOF', SIMULATOR_DEV_OPERATOR_WALLET_KEYS[XOF].keyId],
      [EUR, 'EUR', SIMULATOR_DEV_OPERATOR_WALLET_KEYS[EUR].keyId],
    ]);
    expect(listOperatorWalletsRefusals(configs, env)).toEqual([]);
    const production = { ...env, NODE_ENV: 'production', WALLET_DEMO_XOF_BASE_URL: 'https://x.example', WALLET_DEMO_EUR_BASE_URL: 'https://e.example' };
    expect(listOperatorWalletsRefusals(readOperatorWalletConfigs(production), production)).toEqual(['demo-xof: active without its wallet key', 'demo-eur: active without its wallet key']);
    expect(() => readOperatorWalletConfigs({ ...env, WALLET_DEMO_EUR_CURRENCY: 'XAF' })).toThrow(OperatorWalletsConfigError);
    expect(() => readOperatorWalletConfigs({ NODE_ENV: 'development' })).toThrow(OperatorWalletsConfigError);
  });
});

describe('J6-M2 — the simulated launcher (D-111) and the guards of D-097', () => {
  it('the server of a simulated operator launches the game: a token, then POST /operator/v1/launch signed with ITS launcher key', async () => {
    const seen: { keyId: string | undefined; verified: boolean; verifiedWithOther: boolean; operatorId: unknown; session: unknown }[] = [];
    let wallets: OperatorWallets | undefined;
    // A double of the platform's launcher: checks the signature as the gateway will, and the token at the operator's wallet.
    const launcher = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        void (async () => {
          const body = Buffer.concat(chunks);
          const header = (name: string): string | undefined => (typeof request.headers[name] === 'string' ? request.headers[name] : undefined);
          const keyId = header(OPERATOR_AUTH_HEADERS.keyId);
          const sign = (secret: string) =>
            `v1=${createHmac('sha256', secret)
              .update(
                buildOperatorSigningText({
                  keyId: keyId ?? '',
                  timestampMs: Number(header(OPERATOR_AUTH_HEADERS.timestamp)),
                  nonce: header(OPERATOR_AUTH_HEADERS.nonce) ?? '',
                  method: request.method ?? '',
                  target: request.url ?? '',
                  bodySha256Hex: createHash('sha256').update(body).digest('hex'),
                }),
              )
              .digest('hex')}`;
          const parsed = validate(launchRequestSchema, JSON.parse(body.toString('utf8')) as unknown);
          const operatorId = parsed.ok ? parsed.value.operatorId : null;
          const session = parsed.ok && wallets !== undefined ? await wallets.validateSession(parsed.value.operatorId, { token: parsed.value.operatorPlayerToken }) : null;
          seen.push({
            keyId,
            verified: header(OPERATOR_AUTH_HEADERS.signature) === sign(SIMULATOR_DEV_OPERATOR_LAUNCHER_KEYS[EUR].secret),
            verifiedWithOther: header(OPERATOR_AUTH_HEADERS.signature) === sign(SIMULATOR_DEV_OPERATOR_LAUNCHER_KEYS[XOF].secret),
            operatorId,
            session,
          });
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ outcome: 'LAUNCHED', launchUrl: `https://game.example/play?operator=${String(operatorId)}#t`, currency: 'EUR', ticketExpiresAtMs: Date.now() + 60_000 }));
        })();
      });
    });
    await new Promise<void>((resolve) => launcher.listen(0, '127.0.0.1', resolve));
    const launcherUrl = `http://127.0.0.1:${String((launcher.address() as AddressInfo).port)}/operator/v1/launch`;
    const simulated = createSimulatedOperators({ env: SIMULATION_ENV, launcherUrl });
    try {
      const addresses = await simulated.listen();
      wallets = createOperatorWallets({
        env: SIMULATION_ENV,
        observer: createOperatorWalletCallRecorder(),
        operators: DEMO_OPERATORS.map((spec) => ({
          operatorId: spec.operatorId,
          currency: spec.currency,
          active: true,
          baseUrl: addresses.get(spec.operatorId)?.walletBaseUrl ?? '',
          keyId: spec.walletKey.keyId,
          secret: new TextEncoder().encode(spec.walletKey.secret),
          allowInsecureHttp: true,
        })),
      });
      // Through the route of the operator's site, as its page would.
      const response = await fetch(new URL('/sim/launch', addresses.get(EUR)?.origin), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ playerId: JANE }) });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ outcome: 'LAUNCHED', currency: 'EUR' });
      expect(seen).toEqual([
        { keyId: SIMULATOR_DEV_OPERATOR_LAUNCHER_KEYS[EUR].keyId, verified: true, verifiedWithOther: false, operatorId: EUR, session: { outcome: 'OK', playerId: JANE, currency: 'EUR', limits: {}, displayName: 'Jane Doe' } },
      ]);
      expect(await simulated.operators.get(EUR)?.launch({ playerId: 'sim-nobody' })).toEqual({ kind: 'FAILED', reason: 'UNKNOWN_PLAYER', status: null });
    } finally {
      wallets?.close();
      await simulated.close();
      await new Promise((resolve) => launcher.close(resolve));
    }
  });

  it('refuses to start outside development, with a secret that is not a development secret, or a player that is not sim-…', () => {
    for (const env of [{ NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'simulated' }, { NODE_ENV: 'development' }, {}]) {
      expect(() => createSimulatedOperators({ env }), JSON.stringify(env)).toThrow(SimulatedWalletForbiddenError);
    }
    const [xof] = DEMO_OPERATORS;
    if (xof === undefined) throw new Error('demo-xof');
    expect(() => createSimulatedOperators({ env: SIMULATION_ENV, specs: [{ ...xof, walletKey: { keyId: 'k', secret: 'x'.repeat(40) } }] })).toThrow(SimulatedWalletForbiddenError);
    expect(() => createSimulatedOperators({ env: SIMULATION_ENV, specs: [{ ...xof, accounts: [{ playerId: 'real-player', displayName: 'R', openingBalance: 1 }] }] })).toThrow(SimulatedWalletForbiddenError);
    expect(() => createSimulatedOperators({ env: SIMULATION_ENV, specs: [xof, xof] })).toThrow(RangeError);
  });
});

describe('J6-M2 — the demonstration operators started from the environment', () => {
  it('listens where the environment says, and refuses outside development', async () => {
    const { simulated, addresses } = await startSimulatedOperatorsFromEnv({ ...SIMULATION_ENV, SIM_OPERATOR_DEMO_XOF_PORT: '0', SIM_OPERATOR_DEMO_EUR_PORT: '0' });
    try {
      expect([...addresses.keys()]).toEqual([XOF, EUR]);
      const env = {
        ...SIMULATION_ENV,
        WALLET_OPERATORS: 'demo-xof,demo-eur',
        WALLET_DEMO_XOF_CURRENCY: 'XOF',
        WALLET_DEMO_XOF_BASE_URL: addresses.get(XOF)?.walletBaseUrl,
        WALLET_DEMO_EUR_CURRENCY: 'EUR',
        WALLET_DEMO_EUR_BASE_URL: addresses.get(EUR)?.walletBaseUrl,
      };
      const wallets = createOperatorWallets({ operators: readOperatorWalletConfigs(env), observer: createOperatorWalletCallRecorder(), env });
      try {
        expect(await wallets.getBalance(EUR, { playerId: JANE })).toEqual({ outcome: 'OK', balance: 500_000, currency: 'EUR' });
        expect(await wallets.getBalance(XOF, { playerId: JON })).toEqual({ outcome: 'OK', balance: 5_000_000, currency: 'XOF' });
      } finally {
        wallets.close();
      }
    } finally {
      await simulated.close();
    }
    await expect(startSimulatedOperatorsFromEnv({ NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'simulated' })).rejects.toBeInstanceOf(SimulatedWalletForbiddenError);
    await expect(startSimulatedOperatorsFromEnv({ ...SIMULATION_ENV, SIM_OPERATOR_DEMO_XOF_PORT: 'x' })).rejects.toBeInstanceOf(RangeError);
  });
});
