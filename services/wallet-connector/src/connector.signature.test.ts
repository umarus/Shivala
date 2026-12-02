import { createHash, createHmac, randomBytes } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { WALLET_NONCE_RETENTION_MS, WALLET_SIGNATURE_MAX_SKEW_MS } from './contract/signature.js';
import { createSimulatedWallet, SimulatedWalletForbiddenError } from './simulated/simulated-wallet.js';
import type { ConnectorHarness } from './test-support.js';
import { debitOf, rollbackOf, startConnectorHarness, TEST_KEY_ID, TEST_PLAYER } from './test-support.js';

// Signature, timestamp window and nonce memory of the simulated wallet (WALLET-API §7), and
// what the real client sends (J2-M2).

const ERROR = (code: string) => ({ outcome: 'ERROR', code });
const rejected = (status: number, code: string) => ({ status, body: JSON.stringify({ outcome: 'ERROR', code }) });

describe('wallet connector: signed requests (WALLET-API §7)', () => {
  let h: ConnectorHarness;
  const balance = (): number | null => h.wallet.ledger.balanceOf(TEST_PLAYER);

  beforeEach(async () => {
    h = await startConnectorHarness();
  });
  afterEach(async () => {
    await h.close();
  });

  it('signs every request as the document says: seven lines, HMAC-SHA256, recomputed here independently', async () => {
    await h.client.debit(debitOf('bet-1', 500));
    await h.client.getBalance({ playerId: TEST_PLAYER });
    for (const request of h.wallet.receivedRequests()) {
      const text = [
        'v1',
        request.headers['x-game-key-id'],
        request.headers['x-game-timestamp'],
        request.headers['x-game-nonce'],
        request.method,
        request.target,
        createHash('sha256').update(request.body).digest('hex'),
      ].join('\n');
      expect(request.headers['x-game-signature']).toBe(`v1=${createHmac('sha256', h.secret).update(text, 'utf8').digest('hex')}`);
      expect(request.headers['x-game-key-id']).toBe(TEST_KEY_ID);
      expect(request.headers['x-game-timestamp']).toBe(String(h.clock.nowMs()));
    }
    const [debit, read] = h.wallet.receivedRequests();
    expect(debit?.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(JSON.parse(Buffer.from(debit?.body ?? []).toString('utf8'))).toEqual(debitOf('bet-1', 500));
    expect(read?.body.byteLength).toBe(0);
  });

  it('refuses a badly signed request: wrong secret, unknown key — ERROR / INVALID_SIGNATURE, nothing moved', async () => {
    const wrongSecret = h.newClient({ secret: randomBytes(32) });
    expect(await wrongSecret.client.debit(debitOf('bet-1', 500))).toEqual(ERROR('INVALID_SIGNATURE'));
    expect(wrongSecret.recorder.reports().at(-1)).toMatchObject({ outcome: 'ERROR', code: 'INVALID_SIGNATURE', httpStatus: 401 });
    const unknownKey = h.newClient({ keyId: 'some-other-key' });
    expect(await unknownKey.client.debit(debitOf('bet-1', 500))).toEqual(ERROR('INVALID_SIGNATURE'));
    expect(balance()).toBe(10_000);
    // A rejected request is not remembered: the same txId, well signed, succeeds.
    expect(await h.client.debit(debitOf('bet-1', 500))).toMatchObject({ outcome: 'OK' });
  });

  it('refuses a request whose body, target or headers were altered after signing', async () => {
    const body = JSON.stringify(debitOf('bet-1', 500));
    const invalidSignature = { status: 401, body: ERROR('INVALID_SIGNATURE') };
    // Signed for an amount of 500, sent with an amount of 5.
    expect(await h.signedFetch('debit', body, { sentBody: body.replace('"amount":500', '"amount":5') })).toEqual(invalidSignature);
    // Signed as a debit, sent to /credit; signed for one player, sent for another.
    expect(await h.signedFetch('debit', body, { sentTarget: '/credit' })).toEqual(invalidSignature);
    expect(await h.signedFetch('balance', '', { target: '/balance?playerId=player-1001', sentTarget: '/balance?playerId=player-2' })).toEqual(invalidSignature);
    for (const headers of [
      { 'x-game-timestamp': String(h.clock.nowMs() + 1) },
      { 'x-game-nonce': 'A'.repeat(22) },
      { 'x-game-key-id': 'other' },
      { 'x-game-signature': `v1=${'0'.repeat(64)}` },
      { 'x-game-signature': 'nonsense' },
    ]) {
      expect(await h.signedFetch('debit', JSON.stringify(debitOf('bet-2', 500)), { headers }), JSON.stringify(headers)).toEqual({
        status: 401,
        body: ERROR('INVALID_SIGNATURE'),
      });
    }
    expect(balance()).toBe(10_000);
    expect(h.wallet.ledger.movements()).toEqual([]);
    // The untouched request is accepted.
    expect(await h.signedFetch('debit', body)).toEqual({ status: 200, body: { outcome: 'OK', txId: 'bet-1:debit', balance: 9_500 } });
  });

  it('refuses a well signed request that does not match the contract: 400 INVALID_REQUEST, strict objects', async () => {
    const valid = debitOf('bet-1', 500);
    for (const body of [
      JSON.stringify({ ...valid, extra: true }),
      JSON.stringify({ ...valid, amount: 0 }),
      JSON.stringify({ ...valid, amount: 10.5 }),
      JSON.stringify({ ...valid, amount: '500' }),
      JSON.stringify({ ...valid, txId: 'bet-other:debit' }),
      JSON.stringify({ txId: valid.txId, playerId: valid.playerId }),
      '{not json',
    ]) {
      expect(await h.signedFetch('debit', body), body).toEqual({ status: 400, body: ERROR('INVALID_REQUEST') });
    }
    expect(await h.signedFetch('debit', JSON.stringify(valid), { headers: { 'content-type': 'text/plain' } })).toMatchObject({ status: 400 });
    expect(await h.signedFetch('balance', '', { target: '/balance?playerId=player-1001&debug=1' })).toMatchObject({ status: 400 });
    expect(await h.signedFetch('balance', '', { target: '/balance' })).toMatchObject({ status: 400 });
    expect(balance()).toBe(10_000);
  });

  it('refuses a timestamp outside the 30 s window: ERROR / REQUEST_EXPIRED', async () => {
    const late = await startConnectorHarness({ clientClockOffsetMs: -(WALLET_SIGNATURE_MAX_SKEW_MS + 1) });
    const early = await startConnectorHarness({ clientClockOffsetMs: WALLET_SIGNATURE_MAX_SKEW_MS + 1 });
    const edge = await startConnectorHarness({ clientClockOffsetMs: WALLET_SIGNATURE_MAX_SKEW_MS });
    try {
      expect(await late.client.debit(debitOf('bet-1', 500))).toEqual(ERROR('REQUEST_EXPIRED'));
      expect(await early.client.debit(debitOf('bet-1', 500))).toEqual(ERROR('REQUEST_EXPIRED'));
      expect(await edge.client.debit(debitOf('bet-1', 500))).toMatchObject({ outcome: 'OK' });
      expect(late.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(10_000);
    } finally {
      await Promise.all([late.close(), early.close(), edge.close()]);
    }
  });
});

describe('wallet connector: nonce memory of the simulated wallet (REPLAYED_REQUEST, gap EC-37)', () => {
  it('refuses the same nonce twice: the request delivered again byte for byte is REPLAYED_REQUEST and moves nothing', async () => {
    const h = await startConnectorHarness();
    try {
      await h.client.debit(debitOf('bet-1', 500));
      expect(h.wallet.replayReceived(0)).toEqual(rejected(401, 'REPLAYED_REQUEST'));
      expect(h.wallet.replayReceived(0)).toEqual(rejected(401, 'REPLAYED_REQUEST'));
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(9_500);
      expect(h.wallet.ledger.movements()).toHaveLength(1);
      // Through the client too: a nonce generator stuck on one value.
      const stuck = h.newClient({ generateNonce: () => 'stuck-nonce-0123456789' });
      expect(await stuck.client.getBalance({ playerId: TEST_PLAYER })).toMatchObject({ outcome: 'OK' });
      expect(await stuck.client.getBalance({ playerId: TEST_PLAYER })).toEqual(ERROR('REPLAYED_REQUEST'));
    } finally {
      await h.close();
    }
  });

  it('still refuses the nonce 59 s after its first reception, while the timestamp is still acceptable', async () => {
    // The client clock runs 30 s ahead: its request stays inside the window for 60 s.
    const h = await startConnectorHarness({ clientClockOffsetMs: WALLET_SIGNATURE_MAX_SKEW_MS });
    try {
      expect(await h.client.debit(debitOf('bet-1', 500))).toMatchObject({ outcome: 'OK' });
      h.clock.advance(59_000);
      expect(h.wallet.replayReceived(0)).toEqual(rejected(401, 'REPLAYED_REQUEST'));
      h.clock.advance(1_000);
      expect(h.wallet.replayReceived(0)).toEqual(rejected(401, 'REPLAYED_REQUEST'));
      // Past the window the timestamp alone refuses it: the nonce memory outlived its validity.
      h.clock.advance(1);
      expect(h.wallet.replayReceived(0)).toEqual(rejected(401, 'REQUEST_EXPIRED'));
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(9_500);
    } finally {
      await h.close();
    }
  });

  it('keeps a nonce at least 90 s after its first reception, then forgets it', async () => {
    const h = await startConnectorHarness();
    try {
      expect(WALLET_NONCE_RETENTION_MS).toBe(90_000);
      await h.client.getBalance({ playerId: TEST_PLAYER });
      h.clock.advance(WALLET_NONCE_RETENTION_MS - 1);
      await h.client.getBalance({ playerId: TEST_PLAYER });
      expect(h.wallet.rememberedNonces()).toBe(2);
      h.clock.advance(1);
      await h.client.getBalance({ playerId: TEST_PLAYER });
      // The first one is exactly 90 s old: forgotten. The two others remain.
      expect(h.wallet.rememberedNonces()).toBe(2);
    } finally {
      await h.close();
    }
  });

  it('GAP EC-50 (b): a debit duplicated on the network is applied, yet the caller reads ERROR / REPLAYED_REQUEST', async () => {
    const h = await startConnectorHarness();
    try {
      h.wallet.injectFault({ call: 'debit', fault: { kind: 'DUPLICATE_DELIVERY' } });
      // The first copy was processed, the caller got the answer to the second.
      expect(await h.client.debit(debitOf('bet-1', 500))).toEqual(ERROR('REPLAYED_REQUEST'));
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(9_500);
      // "Nothing was done" would be wrong here. Replaying the txId tells the truth, once.
      expect(await h.client.debit(debitOf('bet-1', 500))).toEqual({ outcome: 'OK', txId: 'bet-1:debit', balance: 9_500 });
      expect(h.wallet.ledger.movements()).toHaveLength(1);
    } finally {
      await h.close();
    }
  });
});

describe('a rejected debit is not "nothing was done" (J2-M2 addition J2-A1; D-067, EC-50)', () => {
  it('debit applied whose caller only reads REPLAYED_REQUEST: the outcome is ERROR, and a rollback gives the stake back once', async () => {
    const h = await startConnectorHarness();
    try {
      h.wallet.injectFault({ call: 'debit', fault: { kind: 'DUPLICATE_DELIVERY' } });
      expect(await h.client.debit(debitOf('bet-1', 500))).toEqual(ERROR('REPLAYED_REQUEST'));
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(9_500);

      // The caller treats the rejection as an unknown outcome (D-067): it rolls back, and replays.
      const rollback = { outcome: 'OK', txId: 'bet-1:rollback', originalTxId: 'bet-1:debit', balance: 10_000 };
      expect(await h.client.rollback(rollbackOf('bet-1'))).toEqual(rollback);
      expect(await h.client.rollback(rollbackOf('bet-1'))).toEqual(rollback);
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(10_000);
      expect(h.wallet.ledger.movements().map((movement) => movement.type)).toEqual(['DEBIT', 'ROLLBACK']);
      // Replaying the debit afterwards returns its first answer and moves nothing.
      expect(await h.client.debit(debitOf('bet-1', 500))).toMatchObject({ outcome: 'OK' });
      expect(h.wallet.ledger.balanceOf(TEST_PLAYER)).toBe(10_000);
    } finally {
      await h.close();
    }
  });

  it('a rejection whose code contradicts its HTTP status is an unknown outcome, reported as such (EC-50 c)', async () => {
    const h = await startConnectorHarness();
    try {
      const forged = JSON.stringify({ outcome: 'ERROR', code: 'REPLAYED_REQUEST' });
      h.wallet.injectFault({ call: 'debit', fault: { kind: 'HTTP_ERROR', status: 409, effect: 'NOT_APPLIED', body: forged } });
      expect(await h.client.debit(debitOf('bet-1', 500))).toEqual({ outcome: 'UNKNOWN', reason: 'INVALID_RESPONSE' });
      expect(h.recorder.reports().at(-1)).toMatchObject({ httpStatus: 409, invalidResponseCause: 'STATUS_CODE_MISMATCH', immediateAlert: false });
    } finally {
      await h.close();
    }
  });
});

describe('simulated wallet: for tests and development only', () => {
  it('refuses to start outside development, and reads the environment of the process when none is given (D-097)', () => {
    const keys = { [TEST_KEY_ID]: randomBytes(32) };
    expect(() => createSimulatedWallet({ keys, env: { NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'simulated' } })).toThrow(SimulatedWalletForbiddenError);
    const previous = { nodeEnv: process.env['NODE_ENV'], mode: process.env['BET360_INTEGRATION_MODE'] };
    const restore = (name: string, value: string | undefined): void => {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    };
    try {
      process.env['NODE_ENV'] = 'production';
      process.env['BET360_INTEGRATION_MODE'] = 'simulated';
      expect(() => createSimulatedWallet({ keys })).toThrow(SimulatedWalletForbiddenError);
      process.env['NODE_ENV'] = 'test';
      delete process.env['BET360_INTEGRATION_MODE'];
      // The simulation is never a default: a development environment is not enough.
      expect(() => createSimulatedWallet({ keys })).toThrow(SimulatedWalletForbiddenError);
      process.env['BET360_INTEGRATION_MODE'] = 'simulated';
      expect(() => createSimulatedWallet({ keys })).not.toThrow();
    } finally {
      restore('NODE_ENV', previous.nodeEnv);
      restore('BET360_INTEGRATION_MODE', previous.mode);
    }
    expect(() => createSimulatedWallet({ keys, env: { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated' } })).not.toThrow();
  });

  it('exposes no HTTP route to drive it: faults and balances are set by function calls only', async () => {
    const h = await startConnectorHarness();
    try {
      for (const path of ['/faults', '/control', '/players', '/admin', '/held']) {
        const response = await fetch(`${h.baseUrl}${path}`, { method: 'POST', body: '{}' });
        expect(response.status, path).toBe(404);
      }
    } finally {
      await h.close();
    }
  });

  it('refuses a fault rule that would serve no request, and a release or a replay of an unknown request', async () => {
    const h = await startConnectorHarness();
    try {
      expect(() => h.wallet.injectFault({ times: 0, fault: { kind: 'HOLD' } })).toThrow(RangeError);
      expect(() => h.wallet.releaseHeld(3)).toThrow(RangeError);
      expect(() => h.wallet.replayReceived(3)).toThrow(RangeError);
      h.wallet.injectFault({ times: 5, fault: { kind: 'HTTP_ERROR', status: 500, effect: 'NOT_APPLIED' } });
      h.wallet.clearFaults();
      expect(await h.client.getBalance({ playerId: TEST_PLAYER })).toMatchObject({ outcome: 'OK' });
    } finally {
      await h.close();
    }
  });

  it('applies a fault to the matching txId only, for the number of requests asked', async () => {
    const h = await startConnectorHarness();
    try {
      h.wallet.injectFault({ call: 'debit', txId: 'bet-2:debit', times: 2, fault: { kind: 'HTTP_ERROR', status: 503, effect: 'NOT_APPLIED' } });
      expect(await h.client.debit(debitOf('bet-1', 100))).toMatchObject({ outcome: 'OK' });
      expect(await h.client.debit(debitOf('bet-2', 100))).toMatchObject({ outcome: 'UNKNOWN' });
      expect(await h.client.debit(debitOf('bet-2', 100))).toMatchObject({ outcome: 'UNKNOWN' });
      expect(await h.client.debit(debitOf('bet-2', 100))).toMatchObject({ outcome: 'OK', balance: 9_800 });
    } finally {
      await h.close();
    }
  });
});
