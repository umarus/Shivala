import { randomBytes } from 'node:crypto';

import { deriveTxId } from '@shivala/protocol';
import type { SimulatedIntegrationSettings } from '@shivala/protocol/simulated';

import { HttpWalletClient } from './client/http-wallet-client.js';
import type { HttpWalletClientOptions } from './client/http-wallet-client.js';
import { createWalletCallRecorder } from './client/observer.js';
import type { WalletCallRecorder } from './client/observer.js';
import type { WalletCallName } from './contract/api.js';
import { WALLET_CALLS, WALLET_CONTENT_TYPE } from './contract/api.js';
import type { CreditRequest, DebitRequest, RollbackRequest } from './contract/schemas.js';
import { generateWalletNonce, signWalletRequest } from './contract/signature.js';
import { createSimulatedWallet } from './simulated/simulated-wallet.js';
import type { SimulatedWallet } from './simulated/simulated-wallet.js';

/**
 * Test support of this workspace: the real HTTP client talking to the simulated wallet over a
 * local ephemeral port, both on one simulated wall clock. Not exported by the package.
 */

export const TEST_KEY_ID = 'game-crash-test';
/** The two keys that turn the simulation on (D-097), given explicitly: the tests never rely on the environment of the process. */
export const SIMULATION_ENV = Object.freeze({ NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' });
export const TEST_PLAYER = 'player-1001';
export const TEST_ROUND = 'r-000042';
/** Timeout of the `impatient` client: a test that waits for a timeout waits this long. */
export const TEST_TIMEOUT_MS = 150;
/** Timeout of the ordinary client: far above what a local call takes, even on a loaded machine. */
export const TEST_PATIENT_TIMEOUT_MS = 5_000;

const allCalls = (timeoutMs: number): Record<WalletCallName, number> => ({
  sessionValidate: timeoutMs,
  balance: timeoutMs,
  debit: timeoutMs,
  credit: timeoutMs,
  rollback: timeoutMs,
});

export interface ConnectorHarness {
  readonly wallet: SimulatedWallet;
  readonly client: HttpWalletClient;
  readonly recorder: WalletCallRecorder;
  /** A second client that gives up after `TEST_TIMEOUT_MS`, for the tests that need a timeout. */
  readonly impatient: { readonly client: HttpWalletClient; readonly recorder: WalletCallRecorder };
  readonly baseUrl: string;
  /** Random at each run, never written anywhere. */
  readonly secret: Uint8Array;
  /** Wall clock shared by the wallet and, plus its offset, by the client. */
  readonly clock: { nowMs(): number; advance(ms: number): void };
  /** Another client of the same wallet, with its own recorder. */
  newClient(overrides?: Partial<HttpWalletClientOptions>): { client: HttpWalletClient; recorder: WalletCallRecorder };
  /**
   * A raw request signed over `body` and the target of the call (or `target`), for what the
   * typed client refuses to send. `headers`, `sentBody` and `sentTarget` replace what travels
   * AFTER the signature was computed.
   */
  signedFetch(
    call: WalletCallName,
    body: string,
    change?: { headers?: Record<string, string>; target?: string; sentBody?: string; sentTarget?: string },
  ): Promise<{ status: number; body: unknown }>;
  close(): Promise<void>;
}

export interface ConnectorHarnessOptions {
  readonly settings?: Partial<SimulatedIntegrationSettings>;
  readonly timeoutsMs?: HttpWalletClientOptions['timeoutsMs'];
  readonly basePath?: string;
  /** The client clock is this far ahead of the wallet clock. */
  readonly clientClockOffsetMs?: number;
  /** Starting balance of `TEST_PLAYER`. Default 10 000. */
  readonly balance?: number;
}

export async function startConnectorHarness(options: ConnectorHarnessOptions = {}): Promise<ConnectorHarness> {
  const secret = randomBytes(32);
  let now = 1_795_000_000_000;
  const clock = {
    nowMs: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
  const wallet = createSimulatedWallet({
    keys: { [TEST_KEY_ID]: secret },
    nowMs: clock.nowMs,
    env: SIMULATION_ENV,
    ...(options.settings === undefined ? {} : { settings: options.settings }),
    ...(options.basePath === undefined ? {} : { basePath: options.basePath }),
  });
  wallet.ledger.setBalance(TEST_PLAYER, options.balance ?? 10_000);
  const baseUrl = await wallet.listen();
  const clients: HttpWalletClient[] = [];
  const clientNowMs = (): number => now + (options.clientClockOffsetMs ?? 0);

  const newClient: ConnectorHarness['newClient'] = (overrides = {}) => {
    const recorder = createWalletCallRecorder();
    const client = new HttpWalletClient({
      baseUrl,
      keyId: TEST_KEY_ID,
      secret,
      observer: recorder,
      allowInsecureHttp: true,
      nowMs: clientNowMs,
      timeoutsMs: options.timeoutsMs ?? allCalls(TEST_PATIENT_TIMEOUT_MS),
      ...overrides,
    });
    clients.push(client);
    return { client, recorder };
  };
  const { client, recorder } = newClient();
  const impatient = newClient({ timeoutsMs: allCalls(TEST_TIMEOUT_MS) });

  const signedFetch: ConnectorHarness['signedFetch'] = async (call, body, change = {}) => {
    const { method, path } = WALLET_CALLS[call];
    const url = new URL(baseUrl);
    const target = change.target ?? `${url.pathname.replace(/\/+$/, '')}${path}`;
    const bytes = new TextEncoder().encode(body);
    const headers = signWalletRequest({ keyId: TEST_KEY_ID, secret, timestampMs: clientNowMs(), nonce: generateWalletNonce(), method, requestTarget: target, body: bytes });
    const response = await fetch(new URL(change.sentTarget ?? target, url.origin), {
      method,
      headers: { ...headers, ...(method === 'POST' ? { 'content-type': WALLET_CONTENT_TYPE } : {}), ...change.headers },
      ...(method === 'POST' ? { body: change.sentBody ?? body } : {}),
    });
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      // Left as text: the test asserts on it.
    }
    return { status: response.status, body: parsed };
  };

  return {
    wallet,
    client,
    recorder,
    impatient,
    baseUrl,
    secret,
    clock,
    newClient,
    signedFetch,
    close: async () => {
      for (const each of clients) {
        each.close();
      }
      await wallet.close();
    },
  };
}

export const debitOf = (betId: string, amount: number, playerId: string = TEST_PLAYER): DebitRequest => ({
  txId: deriveTxId(betId, 'DEBIT'),
  playerId,
  roundId: TEST_ROUND,
  betId,
  amount,
});

export const creditOf = (betId: string, amount: number, playerId: string = TEST_PLAYER): CreditRequest => ({
  txId: deriveTxId(betId, 'CREDIT'),
  playerId,
  roundId: TEST_ROUND,
  betId,
  amount,
});

export const rollbackOf = (betId: string, playerId: string = TEST_PLAYER): RollbackRequest => ({
  txId: deriveTxId(betId, 'ROLLBACK'),
  originalTxId: deriveTxId(betId, 'DEBIT'),
  playerId,
});
