import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { isKnownOutcome } from './contract/client.js';
import type { ConnectorHarness } from './test-support.js';
import { creditOf, debitOf, rollbackOf, startConnectorHarness, TEST_PLAYER } from './test-support.js';

// The signed HTTP client against the simulated wallet, over a local ephemeral port (J2-M2).

describe('wallet connector: money calls through HTTP (SPEC §6, contract 1.0.0-draft.2)', () => {
  let h: ConnectorHarness;
  const balance = (): number | null => h.wallet.ledger.balanceOf(TEST_PLAYER);

  beforeEach(async () => {
    h = await startConnectorHarness();
  });
  afterEach(async () => {
    await h.close();
  });

  it('replay of a debit: the same txId twice gives one movement and two identical answers', async () => {
    const first = await h.client.debit(debitOf('bet-1', 500));
    const second = await h.client.debit(debitOf('bet-1', 500));
    expect(first).toEqual({ outcome: 'OK', txId: 'bet-1:debit', balance: 9_500 });
    expect(second).toEqual(first);
    expect(balance()).toBe(9_500);
    expect(h.wallet.ledger.movements()).toHaveLength(1);
    // A replay is a new HTTP request: new nonce, new signature, same txId (WALLET-API §5, rule 7).
    const [a, b] = h.wallet.receivedRequests();
    expect(a?.txId).toBe(b?.txId);
    expect(a?.headers['x-game-nonce']).not.toBe(b?.headers['x-game-nonce']);
    expect(a?.headers['x-game-signature']).not.toBe(b?.headers['x-game-signature']);
  });

  it('replay of a credit: the same txId twice gives one movement and two identical answers', async () => {
    await h.client.debit(debitOf('bet-1', 500));
    const first = await h.client.credit(creditOf('bet-1', 1_185));
    const second = await h.client.credit(creditOf('bet-1', 1_185));
    expect(first).toEqual({ outcome: 'OK', txId: 'bet-1:credit', balance: 10_685 });
    expect(second).toEqual(first);
    expect(balance()).toBe(10_685);
    expect(h.wallet.ledger.movements().filter((movement) => movement.type === 'CREDIT')).toHaveLength(1);
  });

  it('replay of a rollback: the balance is restored once, and the two answers are identical', async () => {
    await h.client.debit(debitOf('bet-1', 500));
    const first = await h.client.rollback(rollbackOf('bet-1'));
    const second = await h.client.rollback(rollbackOf('bet-1'));
    expect(first).toEqual({ outcome: 'OK', txId: 'bet-1:rollback', originalTxId: 'bet-1:debit', balance: 10_000 });
    expect(second).toEqual(first);
    expect(balance()).toBe(10_000);
    expect(h.wallet.ledger.movements().filter((movement) => movement.type === 'ROLLBACK')).toHaveLength(1);
  });

  it('two simultaneous requests with the same txId give one movement and the same answer (WALLET-API §5, rule 4)', async () => {
    const answers = await Promise.all([h.client.debit(debitOf('bet-1', 500)), h.client.debit(debitOf('bet-1', 500)), h.client.debit(debitOf('bet-1', 500))]);
    expect(new Set(answers.map((answer) => JSON.stringify(answer)))).toEqual(new Set([JSON.stringify({ outcome: 'OK', txId: 'bet-1:debit', balance: 9_500 })]));
    expect(balance()).toBe(9_500);
  });

  it('refuses a debit beyond the balance, and moves nothing', async () => {
    const refused = await h.client.debit(debitOf('bet-1', 10_001));
    expect(refused).toEqual({ outcome: 'REFUSED', code: 'INSUFFICIENT_FUNDS' });
    expect(isKnownOutcome(refused)).toBe(true);
    expect(balance()).toBe(10_000);
    expect(await h.client.debit(debitOf('bet-2', 10_000))).toEqual({ outcome: 'OK', txId: 'bet-2:debit', balance: 0 });
  });

  it('refuses the debit of a blocked player and of an unknown player', async () => {
    expect(await h.client.debit(debitOf('bet-1', 100, 'nobody'))).toEqual({ outcome: 'REFUSED', code: 'PLAYER_NOT_FOUND' });
    h.wallet.ledger.setBlocked(TEST_PLAYER, true);
    expect(await h.client.debit(debitOf('bet-2', 100))).toEqual({ outcome: 'REFUSED', code: 'PLAYER_BLOCKED' });
    expect(balance()).toBe(10_000);
  });

  it('answers 409 TX_ID_CONFLICT to a txId already used with another content: ERROR, nothing moved', async () => {
    await h.client.debit(debitOf('bet-1', 500));
    expect(await h.client.debit(debitOf('bet-1', 900))).toEqual({ outcome: 'ERROR', code: 'TX_ID_CONFLICT' });
    expect(balance()).toBe(9_500);
    expect(h.recorder.reports().at(-1)).toMatchObject({ call: 'debit', outcome: 'ERROR', code: 'TX_ID_CONFLICT', httpStatus: 409 });
  });

  it('refuses a credit without debit, a credit after rollback and a rollback after credit, with their codes', async () => {
    expect(await h.client.credit(creditOf('bet-none', 100))).toEqual({ outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' });
    await h.client.debit(debitOf('bet-1', 500));
    await h.client.rollback(rollbackOf('bet-1'));
    expect(await h.client.credit(creditOf('bet-1', 900))).toEqual({ outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' });
    await h.client.debit(debitOf('bet-2', 500));
    await h.client.credit(creditOf('bet-2', 900));
    expect(await h.client.rollback(rollbackOf('bet-2'))).toEqual({ outcome: 'REFUSED', code: 'DEBIT_ALREADY_CREDITED' });
    expect(balance()).toBe(10_400);
  });

  it('reads a balance and validates a session token, without ever putting the token in a report', async () => {
    h.wallet.ledger.setSession('test-token-for-player-1001', TEST_PLAYER);
    expect(await h.client.getBalance({ playerId: TEST_PLAYER })).toEqual({ outcome: 'OK', balance: 10_000 });
    expect(await h.client.getBalance({ playerId: 'nobody' })).toEqual({ outcome: 'REFUSED', code: 'PLAYER_NOT_FOUND' });
    expect(await h.client.validateSession({ token: 'test-token-for-player-1001' })).toEqual({
      outcome: 'OK',
      playerId: TEST_PLAYER,
      currency: 'XOF',
      limits: {},
    });
    expect(await h.client.validateSession({ token: 'unknown-token' })).toEqual({ outcome: 'REFUSED', code: 'SESSION_INVALID' });
    const reports = JSON.stringify(h.recorder.reports());
    expect(reports).not.toContain('test-token-for-player-1001');
    expect(reports).not.toContain('unknown-token');
    // The token travels in the body, never in the URL.
    expect(h.wallet.receivedRequests().map((request) => request.target).join(' ')).not.toContain('token');
  });

  it('percent-encodes a playerId in the balance query, and the signature covers that exact target', async () => {
    const playerId = 'tel:+225/05?x=1&y#z';
    h.wallet.ledger.setBalance(playerId, 42);
    expect(await h.client.getBalance({ playerId })).toEqual({ outcome: 'OK', balance: 42 });
    expect(h.wallet.receivedRequests()[0]?.target).toBe(`/balance?playerId=${encodeURIComponent(playerId)}`);
  });

  it('works behind a base path, which is part of the signed request target', async () => {
    const prefixed = await startConnectorHarness({ basePath: '/wallet/v1' });
    try {
      expect(prefixed.baseUrl.endsWith('/wallet/v1')).toBe(true);
      expect(await prefixed.client.debit(debitOf('bet-1', 500))).toMatchObject({ outcome: 'OK', balance: 9_500 });
      expect(prefixed.wallet.receivedRequests()[0]?.target).toBe('/wallet/v1/debit');
      expect(await prefixed.client.getBalance({ playerId: TEST_PLAYER })).toEqual({ outcome: 'OK', balance: 9_500 });
    } finally {
      await prefixed.close();
    }
  });

  it('measures the delay of every call and counts the outcomes by call (SPEC §9)', async () => {
    h.wallet.injectFault({ call: 'debit', fault: { kind: 'DELAY', delayMs: 60 } });
    await h.client.debit(debitOf('bet-1', 500));
    await h.client.debit(debitOf('bet-2', 50_000));
    await h.client.getBalance({ playerId: TEST_PLAYER });
    const measures = h.recorder.measures();
    expect(measures.calls).toEqual({ debit: { OK: 1, REFUSED: 1 }, balance: { OK: 1 } });
    expect(measures.durations['debit']).toMatchObject({ count: 2 });
    expect(measures.durations['debit']?.maxMs).toBeGreaterThanOrEqual(55);
    expect(measures.durations['debit']?.totalMs).toBeGreaterThanOrEqual(measures.durations['debit']?.maxMs ?? Infinity);
    expect(h.recorder.reports()[0]).toMatchObject({ call: 'debit', txId: 'bet-1:debit', outcome: 'OK', httpStatus: 200, unknownReason: null });
  });
});
