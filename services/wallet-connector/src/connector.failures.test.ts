import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WALLET_RESPONSE_MAX_BYTES } from './client/http-wallet-client.js';
import { isKnownOutcome } from './contract/client.js';
import type { ConnectorHarness } from './test-support.js';
import { creditOf, debitOf, rollbackOf, startConnectorHarness, TEST_PATIENT_TIMEOUT_MS, TEST_PLAYER, TEST_TIMEOUT_MS } from './test-support.js';

// Failures the tests inject in the simulated wallet, seen through the real HTTP client (J2-M2).

const UNKNOWN = (reason: string) => ({ outcome: 'UNKNOWN', reason });

describe('wallet connector: unknown outcomes are neither a success nor a failure (CONVENTIONS §7)', () => {
  let h: ConnectorHarness;
  const balance = (): number | null => h.wallet.ledger.balanceOf(TEST_PLAYER);
  const lastReport = () => h.recorder.reports().at(-1);

  beforeEach(async () => {
    h = await startConnectorHarness();
  });
  afterEach(async () => {
    await h.close();
  });

  it('returns UNKNOWN / TIMEOUT when no answer comes, and has closed its connection before returning (D-057, W-2)', async () => {
    // A first call leaves one keep-alive connection open.
    await h.impatient.client.getBalance({ playerId: TEST_PLAYER });
    expect(h.wallet.openConnections()).toBe(1);

    h.wallet.injectFault({ call: 'debit', fault: { kind: 'NO_RESPONSE', effect: 'NOT_APPLIED', connection: 'KEPT_OPEN' } });
    const startedAt = performance.now();
    const result = await h.impatient.client.debit(debitOf('bet-1', 500));
    const elapsedMs = performance.now() - startedAt;

    expect(result).toEqual(UNKNOWN('TIMEOUT'));
    expect(isKnownOutcome(result)).toBe(false);
    expect(elapsedMs).toBeGreaterThanOrEqual(TEST_TIMEOUT_MS - 5);
    expect(elapsedMs).toBeLessThan(TEST_PATIENT_TIMEOUT_MS);
    expect(h.impatient.recorder.reports().at(-1)).toMatchObject({ outcome: 'UNKNOWN', unknownReason: 'TIMEOUT', httpStatus: null, immediateAlert: false });
    expect(h.impatient.recorder.reports().at(-1)?.durationMs).toBeGreaterThanOrEqual(TEST_TIMEOUT_MS - 5);
    // The wallet kept the socket open; it is the client that destroyed it. The server learns
    // it one turn of its event loop later.
    await vi.waitFor(() => {
      expect(h.wallet.openConnections()).toBe(0);
    });
    expect(balance()).toBe(10_000);
  });

  it('answer lost AFTER the effect, then replay of the same txId: the balance is debited once', async () => {
    h.wallet.injectFault({ call: 'debit', fault: { kind: 'NO_RESPONSE', effect: 'APPLIED', connection: 'KEPT_OPEN' } });
    expect(await h.impatient.client.debit(debitOf('bet-1', 500))).toEqual(UNKNOWN('TIMEOUT'));
    expect(balance()).toBe(9_500);
    const replay = await h.client.debit(debitOf('bet-1', 500));
    expect(replay).toEqual({ outcome: 'OK', txId: 'bet-1:debit', balance: 9_500 });
    expect(balance()).toBe(9_500);
    expect(h.wallet.ledger.movements()).toHaveLength(1);
  });

  it('connection cut after the effect: UNKNOWN / NETWORK_ERROR, and the replayed credit pays once', async () => {
    await h.client.debit(debitOf('bet-1', 500));
    h.wallet.injectFault({ call: 'credit', fault: { kind: 'NO_RESPONSE', effect: 'APPLIED', connection: 'CUT' } });
    expect(await h.client.credit(creditOf('bet-1', 1_185))).toEqual(UNKNOWN('NETWORK_ERROR'));
    expect(await h.client.credit(creditOf('bet-1', 1_185))).toEqual({ outcome: 'OK', txId: 'bet-1:credit', balance: 10_685 });
    expect(balance()).toBe(10_685);
  });

  it('rollback whose answer is lost, replayed: the stake comes back once', async () => {
    await h.client.debit(debitOf('bet-1', 500));
    h.wallet.injectFault({ call: 'rollback', fault: { kind: 'HTTP_ERROR', status: 502, effect: 'APPLIED' } });
    expect(await h.client.rollback(rollbackOf('bet-1'))).toEqual(UNKNOWN('HTTP_ERROR'));
    expect(await h.client.rollback(rollbackOf('bet-1'))).toMatchObject({ outcome: 'OK', balance: 10_000 });
    expect(balance()).toBe(10_000);
  });

  it.each([500, 503, 429, 404, 302])('reads HTTP %i as UNKNOWN / HTTP_ERROR, whatever its body', async (status) => {
    h.wallet.injectFault({ call: 'debit', fault: { kind: 'HTTP_ERROR', status, effect: 'NOT_APPLIED', body: JSON.stringify({ outcome: 'OK', txId: 'bet-1:debit', balance: 1 }) } });
    expect(await h.client.debit(debitOf('bet-1', 500))).toEqual(UNKNOWN('HTTP_ERROR'));
    expect(lastReport()).toMatchObject({ httpStatus: status, immediateAlert: false });
    expect(balance()).toBe(10_000);
  });

  it('reads a rejected request (forged 409 here) as ERROR: a known outcome, nothing remembered by the wallet', async () => {
    h.wallet.injectFault({ call: 'debit', fault: { kind: 'HTTP_ERROR', status: 409, effect: 'NOT_APPLIED', body: JSON.stringify({ outcome: 'ERROR', code: 'TX_ID_CONFLICT' }) } });
    expect(await h.client.debit(debitOf('bet-1', 500))).toEqual({ outcome: 'ERROR', code: 'TX_ID_CONFLICT' });
    expect(await h.client.debit(debitOf('bet-1', 500))).toMatchObject({ outcome: 'OK' });
  });

  it('total unavailability: every call is UNKNOWN / NETWORK_ERROR, then works again', async () => {
    h.wallet.setUnavailable(true);
    expect(await h.client.debit(debitOf('bet-1', 500))).toEqual(UNKNOWN('NETWORK_ERROR'));
    expect(await h.client.getBalance({ playerId: TEST_PLAYER })).toEqual(UNKNOWN('NETWORK_ERROR'));
    expect(await h.client.validateSession({ token: 'any-token' })).toEqual(UNKNOWN('NETWORK_ERROR'));
    expect(balance()).toBe(10_000);
    h.wallet.setUnavailable(false);
    expect(await h.client.debit(debitOf('bet-1', 500))).toMatchObject({ outcome: 'OK', balance: 9_500 });
  });

  it('wallet process gone (connection refused): UNKNOWN / NETWORK_ERROR', async () => {
    const other = await startConnectorHarness();
    await other.wallet.close();
    expect(await other.client.credit(creditOf('bet-1', 100))).toEqual(UNKNOWN('NETWORK_ERROR'));
    await other.close();
  });

  it('latency below the timeout is only latency: the call succeeds', async () => {
    h.wallet.injectFault({ call: 'debit', fault: { kind: 'DELAY', delayMs: 40 } });
    expect(await h.client.debit(debitOf('bet-1', 500))).toMatchObject({ outcome: 'OK' });
    h.wallet.injectFault({ call: 'debit', fault: { kind: 'DELAY', delayMs: TEST_TIMEOUT_MS + 100 } });
    // Above the timeout the debit is applied all the same, after the client gave up.
    expect(await h.impatient.client.debit(debitOf('bet-2', 500))).toEqual(UNKNOWN('TIMEOUT'));
    await vi.waitFor(() => {
      expect(balance()).toBe(9_000);
    });
  });
});

describe('wallet connector: answers are read by readWalletResponse (D-049, gap EC-31)', () => {
  let h: ConnectorHarness;
  const balance = (): number | null => h.wallet.ledger.balanceOf(TEST_PLAYER);
  const lastReport = () => h.recorder.reports().at(-1);

  beforeEach(async () => {
    h = await startConnectorHarness();
  });
  afterEach(async () => {
    await h.close();
  });

  it('an OK answer with unknown fields is OK: fields dropped, their names reported and counted, no replay needed', async () => {
    h.wallet.injectFault({ times: 2, fault: { kind: 'EXTRA_FIELDS', fields: { bonusBalance: 4_200, traceId: 'trace-secret-value' } } });
    const result = await h.client.debit(debitOf('bet-1', 500));
    expect(result).toEqual({ outcome: 'OK', txId: 'bet-1:debit', balance: 9_500 });
    expect(lastReport()).toMatchObject({ outcome: 'OK', ignoredFields: ['bonusBalance', 'traceId'], immediateAlert: false });
    await h.client.credit(creditOf('bet-1', 700));
    expect(h.recorder.measures().ignoredFields).toEqual({ bonusBalance: 2, traceId: 2 });
    // Names only: a value of an unknown field never reaches the journal.
    expect(JSON.stringify(h.recorder.reports())).not.toContain('trace-secret-value');
  });

  it('an OK answer without `balance` is UNKNOWN / INVALID_RESPONSE, never a success, and alerts at once on a money call', async () => {
    h.wallet.injectFault({ call: 'debit', fault: { kind: 'MISSING_FIELD', field: 'balance' } });
    const result = await h.client.debit(debitOf('bet-1', 500));
    expect(result).toEqual(UNKNOWN('INVALID_RESPONSE'));
    expect(isKnownOutcome(result)).toBe(false);
    expect(lastReport()).toMatchObject({
      unknownReason: 'INVALID_RESPONSE',
      invalidResponseCause: 'SCHEMA_MISMATCH',
      httpStatus: 200,
      immediateAlert: true,
    });
    expect(h.recorder.measures().immediateAlerts).toBe(1);
    // The caller can tell it from a timeout, and replays the same txId: one debit.
    expect(await h.client.debit(debitOf('bet-1', 500))).toMatchObject({ outcome: 'OK', balance: 9_500 });
    expect(balance()).toBe(9_500);
  });

  it('an OK answer that echoes another txId is UNKNOWN / INVALID_RESPONSE, with an immediate alert', async () => {
    h.wallet.injectFault({ call: 'credit', fault: { kind: 'WRONG_TX_ID', txId: 'another-bet:credit' } });
    await h.client.debit(debitOf('bet-1', 500));
    expect(await h.client.credit(creditOf('bet-1', 900))).toEqual(UNKNOWN('INVALID_RESPONSE'));
    expect(lastReport()).toMatchObject({ invalidResponseCause: 'ECHO_MISMATCH', immediateAlert: true });
    h.wallet.injectFault({ call: 'rollback', fault: { kind: 'EXTRA_FIELDS', fields: { originalTxId: 'another-bet:debit' } } });
    await h.client.debit(debitOf('bet-2', 500));
    expect(await h.client.rollback(rollbackOf('bet-2'))).toEqual(UNKNOWN('INVALID_RESPONSE'));
    expect(lastReport()).toMatchObject({ invalidResponseCause: 'ECHO_MISMATCH', immediateAlert: true });
  });

  it('a body that is not JSON, or cut because it is too large, is UNKNOWN / INVALID_RESPONSE', async () => {
    h.wallet.injectFault({ call: 'debit', fault: { kind: 'RAW_BODY', body: '<html>bad gateway</html>' } });
    expect(await h.client.debit(debitOf('bet-1', 500))).toEqual(UNKNOWN('INVALID_RESPONSE'));
    expect(lastReport()).toMatchObject({ invalidResponseCause: 'NOT_JSON', immediateAlert: true });

    const huge = JSON.stringify({ outcome: 'OK', txId: 'bet-2:debit', balance: 9_000, padding: 'x'.repeat(WALLET_RESPONSE_MAX_BYTES) });
    h.wallet.injectFault({ call: 'debit', fault: { kind: 'RAW_BODY', body: huge } });
    expect(await h.client.debit(debitOf('bet-2', 500))).toEqual(UNKNOWN('INVALID_RESPONSE'));
    expect(lastReport()).toMatchObject({ invalidResponseCause: 'NOT_JSON' });

    // Display calls: unreadable too, but no immediate alert (no money at stake).
    h.wallet.injectFault({ call: 'balance', fault: { kind: 'MISSING_FIELD', field: 'balance' } });
    expect(await h.client.getBalance({ playerId: TEST_PLAYER })).toEqual(UNKNOWN('INVALID_RESPONSE'));
    expect(lastReport()).toMatchObject({ immediateAlert: false });
  });

  it('two crossed OK answers are both UNKNOWN: neither bet is confirmed by the answer of the other', async () => {
    h.wallet.injectFault({ call: 'debit', times: 2, fault: { kind: 'CROSS_RESPONSES' } });
    const [first, second] = await Promise.all([h.client.debit(debitOf('bet-1', 500)), h.client.debit(debitOf('bet-2', 300))]);
    expect(first).toEqual(UNKNOWN('INVALID_RESPONSE'));
    expect(second).toEqual(UNKNOWN('INVALID_RESPONSE'));
    expect(h.recorder.reports().map((report) => report.invalidResponseCause)).toEqual(['ECHO_MISMATCH', 'ECHO_MISMATCH']);
    expect(h.recorder.measures().immediateAlerts).toBe(2);
    // Both debits were applied; the replays bring each bet its own first answer, with no new movement.
    expect(balance()).toBe(9_200);
    const replays = await Promise.all([h.client.debit(debitOf('bet-1', 500)), h.client.debit(debitOf('bet-2', 300))]);
    expect(replays.map((replay) => (replay.outcome === 'OK' ? replay.txId : replay.outcome))).toEqual(['bet-1:debit', 'bet-2:debit']);
    expect(balance()).toBe(9_200);
    expect(h.wallet.ledger.movements()).toHaveLength(2);
  });

  it('OPEN GAP EC-50 (a): a crossed REFUSAL names no movement, so the debited bet reads the refusal of the other', async () => {
    // bet-1 fits the balance and IS debited; bet-2 exceeds it and is refused. Answers crossed.
    h.wallet.injectFault({ call: 'debit', times: 2, fault: { kind: 'CROSS_RESPONSES' } });
    const [debited, refused] = await Promise.all([h.client.debit(debitOf('bet-1', 500)), h.client.debit(debitOf('bet-2', 50_000))]);
    // The refused bet is protected by the echo check...
    expect(refused).toEqual(UNKNOWN('INVALID_RESPONSE'));
    // ...the debited one is not: the contract gives a refusal nothing to compare (P-13). This
    // test states the gap; the day refusals echo their txId, it must be turned around.
    expect(debited).toEqual({ outcome: 'REFUSED', code: 'INSUFFICIENT_FUNDS' });
    expect(balance()).toBe(9_500);
    expect(h.wallet.ledger.movements().map((movement) => movement.txId)).toEqual(['bet-1:debit']);
  });
});

describe('wallet connector: a debit delivered after its rollback (D-051, D-057, gap EC-21)', () => {
  const holdThenCancel = async (h: ConnectorHarness) => {
    h.wallet.injectFault({ call: 'debit', fault: { kind: 'HOLD' } });
    const debit = await h.impatient.client.debit(debitOf('bet-1', 500));
    const held = h.wallet.heldRequests();
    const rollback = await h.client.rollback(rollbackOf('bet-1'));
    return { debit, held, rollback };
  };

  it('default mode: debit held, rollback OK without movement, debit delivered -> DEBIT_ROLLED_BACK, balance intact', async () => {
    const h = await startConnectorHarness();
    try {
      const { debit, held, rollback } = await holdThenCancel(h);
      expect(debit).toEqual(UNKNOWN('TIMEOUT'));
      expect(held.map((request) => request.txId)).toEqual(['bet-1:debit']);
      expect(rollback).toEqual({ outcome: 'OK', txId: 'bet-1:rollback', originalTxId: 'bet-1:debit', balance: 10_000 });

      const late = h.wallet.releaseHeld(held[0]?.index ?? -1);
      expect(late).toEqual({ status: 200, body: JSON.stringify({ outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' }) });
      expect(h.wallet.heldRequests()).toEqual([]);
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(10_000);
      expect(h.wallet.ledger.movements()).toEqual([]);
      // The same late debit, replayed, gets the same refusal; the rollback, replayed, the same OK.
      expect(await h.client.debit(debitOf('bet-1', 500))).toEqual({ outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' });
      expect(await h.client.rollback(rollbackOf('bet-1'))).toEqual(rollback);
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(10_000);
    } finally {
      await h.close();
    }
  });

  it('mode "late debit applied": the same scenario debits the wallet balance — the discrepancy reconciliation must find', async () => {
    const h = await startConnectorHarness({ settings: { lateDebit: 'APPLIED' } });
    try {
      const { held, rollback } = await holdThenCancel(h);
      expect(rollback).toMatchObject({ outcome: 'OK', balance: 10_000 });
      const late = h.wallet.releaseHeld(held[0]?.index ?? -1);
      expect(late).toEqual({ status: 200, body: JSON.stringify({ outcome: 'OK', txId: 'bet-1:debit', balance: 9_500 }) });
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(9_500);
      expect(h.wallet.ledger.movements()).toMatchObject([
        { txId: 'bet-1:debit', type: 'DEBIT', playerId: TEST_PLAYER, amount: 500, balanceAfter: 9_500, appliedAfterRollback: true },
      ]);
    } finally {
      await h.close();
    }
  });

  it('mode DEBIT_NOT_FOUND: the rollback is refused, nothing is remembered, and the held debit is applied when delivered', async () => {
    const h = await startConnectorHarness({ settings: { unknownDebitRollback: 'DEBIT_NOT_FOUND' } });
    try {
      const { held, rollback } = await holdThenCancel(h);
      expect(rollback).toEqual({ outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' });
      const late = h.wallet.releaseHeld(held[0]?.index ?? -1);
      expect(late).toMatchObject({ status: 200, body: JSON.stringify({ outcome: 'OK', txId: 'bet-1:debit', balance: 9_500 }) });
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(9_500);
      expect(h.wallet.ledger.movements()).toMatchObject([{ type: 'DEBIT', appliedAfterRollback: false }]);
    } finally {
      await h.close();
    }
  });

  it('debit lost before the wallet, cancelled, then replayed by mistake: refused, balance intact (default mode)', async () => {
    const h = await startConnectorHarness();
    try {
      h.wallet.injectFault({ call: 'debit', fault: { kind: 'NO_RESPONSE', effect: 'NOT_APPLIED', connection: 'KEPT_OPEN' } });
      expect(await h.impatient.client.debit(debitOf('bet-1', 500))).toEqual(UNKNOWN('TIMEOUT'));
      expect(await h.client.rollback(rollbackOf('bet-1'))).toMatchObject({ outcome: 'OK', balance: 10_000 });
      expect(await h.client.debit(debitOf('bet-1', 500))).toEqual({ outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' });
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(10_000);
    } finally {
      await h.close();
    }
  });

  it('debit applied but unanswered, cancelled: the rollback gives the stake back, and the replayed debit moves nothing', async () => {
    const h = await startConnectorHarness();
    try {
      h.wallet.injectFault({ call: 'debit', fault: { kind: 'NO_RESPONSE', effect: 'APPLIED', connection: 'KEPT_OPEN' } });
      expect(await h.impatient.client.debit(debitOf('bet-1', 500))).toEqual(UNKNOWN('TIMEOUT'));
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(9_500);
      expect(await h.client.rollback(rollbackOf('bet-1'))).toMatchObject({ outcome: 'OK', balance: 10_000 });
      expect(await h.client.debit(debitOf('bet-1', 500))).toEqual({ outcome: 'OK', txId: 'bet-1:debit', balance: 9_500 });
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(10_000);
    } finally {
      await h.close();
    }
  });

  it('a held debit delivered more than 30 s after it was signed is rejected by its timestamp, in every mode', async () => {
    const h = await startConnectorHarness({ settings: { lateDebit: 'APPLIED' } });
    try {
      const { held } = await holdThenCancel(h);
      h.clock.advance(30_001);
      expect(h.wallet.releaseHeld(held[0]?.index ?? -1)).toEqual({ status: 401, body: JSON.stringify({ outcome: 'ERROR', code: 'REQUEST_EXPIRED' }) });
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(10_000);
    } finally {
      await h.close();
    }
  });
});
