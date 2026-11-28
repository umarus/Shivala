import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { WALLET_CALL_TIMEOUTS_MS } from '../contract/api.js';
import { debitOf, rollbackOf, startConnectorHarness, TEST_PLAYER } from '../test-support.js';
import { HttpWalletClient, WalletClientConfigError, WalletRequestError } from './http-wallet-client.js';
import { createWalletCallRecorder } from './observer.js';

// What the client refuses before any byte leaves, and its report port (J2-M2).

const options = () => ({ baseUrl: 'https://wallet.invalid', keyId: 'game-crash-test', secret: randomBytes(32), observer: createWalletCallRecorder() });

describe('HttpWalletClient: configuration', () => {
  it('refuses plain http unless explicitly allowed, a malformed URL, credentials, a query', () => {
    expect(() => new HttpWalletClient({ ...options(), baseUrl: 'http://localhost:8082' })).toThrow(WalletClientConfigError);
    expect(() => new HttpWalletClient({ ...options(), baseUrl: 'http://localhost:8082', allowInsecureHttp: true })).not.toThrow();
    expect(() => new HttpWalletClient({ ...options(), baseUrl: 'ftp://wallet.invalid' })).toThrow(WalletClientConfigError);
    expect(() => new HttpWalletClient({ ...options(), baseUrl: 'not a url' })).toThrow(WalletClientConfigError);
    expect(() => new HttpWalletClient({ ...options(), baseUrl: 'https://user:pass@wallet.invalid' })).toThrow(WalletClientConfigError);
    expect(() => new HttpWalletClient({ ...options(), baseUrl: 'https://wallet.invalid/?x=1' })).toThrow(WalletClientConfigError);
    expect(() => new HttpWalletClient(options())).not.toThrow();
  });

  it('refuses a short secret, a malformed key id and a timeout that is not a positive integer, without echoing the secret', () => {
    const shortSecret = randomBytes(16);
    let message = '';
    try {
      new HttpWalletClient({ ...options(), secret: shortSecret });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('at least 32 bytes');
    expect(message).not.toContain(shortSecret.toString('hex'));
    expect(message).not.toContain(shortSecret.toString('base64'));
    expect(() => new HttpWalletClient({ ...options(), keyId: 'bad key' })).toThrow(WalletClientConfigError);
    for (const debit of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => new HttpWalletClient({ ...options(), timeoutsMs: { debit } }), String(debit)).toThrow(WalletClientConfigError);
    }
  });

  it('uses the timeouts of the contract by default', () => {
    expect(WALLET_CALL_TIMEOUTS_MS).toEqual({ sessionValidate: 2_000, balance: 1_000, debit: 1_500, credit: 3_000, rollback: 3_000 });
  });
});

describe('HttpWalletClient: a request that does not match the contract is never sent', () => {
  it('rejects with WalletRequestError for a txId not derived from the bet, a bad amount, an unknown field', async () => {
    const h = await startConnectorHarness();
    try {
      const valid = debitOf('bet-1', 500);
      const attempts: (() => Promise<unknown>)[] = [
        () => h.client.debit({ ...valid, txId: 'bet-2:debit' }),
        () => h.client.debit({ ...valid, txId: 'bet-1:credit' }),
        () => h.client.debit({ ...valid, amount: 0 }),
        () => h.client.debit({ ...valid, amount: 12.5 }),
        () => h.client.debit({ ...valid, amount: Number.MAX_SAFE_INTEGER + 1 }),
        () => h.client.debit({ ...valid, extra: 1 } as typeof valid),
        () => h.client.credit({ ...valid }),
        () => h.client.rollback({ ...rollbackOf('bet-1'), originalTxId: 'bet-9:debit' }),
        () => h.client.getBalance({ playerId: 'with space' }),
        () => h.client.validateSession({ token: '' }),
      ];
      for (const attempt of attempts) {
        await expect(attempt()).rejects.toBeInstanceOf(WalletRequestError);
      }
      expect(h.wallet.receivedRequests()).toEqual([]);
      expect(h.recorder.reports()).toEqual([]);
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(10_000);
    } finally {
      await h.close();
    }
  });

  it('names the faulty field and never echoes a rejected value', async () => {
    const h = await startConnectorHarness();
    try {
      const token = 'x'.repeat(5_000);
      let error: unknown;
      try {
        await h.client.validateSession({ token });
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(WalletRequestError);
      const message = error instanceof Error ? error.message : '';
      expect(message).toContain('token');
      expect(message).not.toContain('xxxxxxxx');
      expect(error).toMatchObject({ call: 'sessionValidate' });
    } finally {
      await h.close();
    }
  });
});

describe('HttpWalletClient: report port', () => {
  it('returns the outcome to the caller even when the observer throws', async () => {
    const h = await startConnectorHarness();
    try {
      const { client } = h.newClient({
        observer: {
          onCall: () => {
            throw new Error('journal is down');
          },
        },
      });
      expect(await client.debit(debitOf('bet-1', 500))).toEqual({ outcome: 'OK', txId: 'bet-1:debit', balance: 9_500 });
    } finally {
      await h.close();
    }
  });

  it('keeps a bounded number of reports and counts every one of them', () => {
    const recorder = createWalletCallRecorder(2);
    for (const durationMs of [5, 9, 7]) {
      recorder.onCall({
        call: 'credit',
        txId: 'bet-1:credit',
        outcome: 'UNKNOWN',
        code: null,
        unknownReason: 'TIMEOUT',
        invalidResponseCause: null,
        httpStatus: null,
        durationMs,
        ignoredFields: [],
        immediateAlert: false,
      });
    }
    expect(recorder.reports()).toHaveLength(2);
    expect(recorder.measures()).toEqual({
      calls: { credit: { 'UNKNOWN:TIMEOUT': 3 } },
      durations: { credit: { count: 3, totalMs: 21, maxMs: 9 } },
      ignoredFields: {},
      immediateAlerts: 0,
    });
  });
});
