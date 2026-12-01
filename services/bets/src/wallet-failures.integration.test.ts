import { performance } from 'node:perf_hooks';

import { DEBITS_TO_WATCH_SQL } from '@shivala/db';
import { ROLLBACK_DUTY_BY_DEBIT_OUTCOME, deriveTxId } from '@shivala/protocol';
import type { PlaceBetResponse } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import type { BetsHarness, BetsHarnessOptions, ObservedWalletCall } from './testing/harness.js';
import { OTHER_PLAYER, TEST_PLAYER, eventually, pause, startBetsHarness } from './testing/harness.js';

// Integration (CONVENTIONS §8): every money path against the simulated wallet, through the real
// signed HTTP client, on a real PostgreSQL. One test per row of the D-050 table for `debit` and
// `rollback`, one per outcome of ROLLBACK_DUTY_BY_DEBIT_OUTCOME, and the failures of PLAN J2-M3.

/** For the tests that need a call to time out. The acceptance path of these tests may then see one timeout more. */
const SHORT_TIMEOUT_MS = 250;
const MUTE = { kind: 'NO_RESPONSE', effect: 'NOT_APPLIED', connection: 'KEPT_OPEN' } as const;
const ANSWER_LOST_AFTER_EFFECT = { kind: 'NO_RESPONSE', effect: 'APPLIED', connection: 'KEPT_OPEN' } as const;

describe('bets service against a failing wallet (J2-M3, D-050, D-057, D-067)', () => {
  let h: BetsHarness;

  const start = async (options: BetsHarnessOptions = {}) => {
    h = await startBetsHarness(options);
    return h;
  };
  afterEach(async () => {
    await h.close();
  });

  const bets = async () =>
    (await h.pool.query<{ id: string; status: string; status_trigger: string | null }>(`SELECT id, status, status_trigger FROM bets ORDER BY created_at, id`)).rows;
  const onlyBetId = async (): Promise<string> => (await eventually(bets, (rows) => rows.length === 1))[0]?.id ?? '';
  const tx = async (betId: string, type: 'DEBIT' | 'ROLLBACK') =>
    (await h.pool.query<{ status: string; attempts: number; wallet_code: string | null }>(`SELECT status, attempts, wallet_code FROM wallet_tx WHERE tx_id = $1`, [deriveTxId(betId, type)])).rows[0] ?? null;
  const settled = (betId: string, type: 'DEBIT' | 'ROLLBACK' = 'ROLLBACK') => eventually(() => tx(betId, type), (row) => row !== null && row.status !== 'PENDING');
  const watchList = async () => (await h.pool.query<{ tx_id: string }>(DEBITS_TO_WATCH_SQL)).rows.map((row) => row.tx_id);
  const audit = async (action: string) => (await h.pool.query<{ payload: Record<string, unknown> }>(`SELECT payload FROM audit_log WHERE action = $1 ORDER BY id`, [action])).rows.map((row) => row.payload);
  const calls = (call: ObservedWalletCall['call'], betId: string) => h.walletCalls.filter((each) => each.call === call && each.txId?.startsWith(`${betId}:`) === true);
  const movements = (betId: string) => h.wallet.ledger.movements().filter((movement) => movement.txId.startsWith(`${betId}:`)).map((movement) => movement.type);
  const alertCodes = () => h.alerts.map((alert) => alert.code);
  const rejectedBetId = (response: PlaceBetResponse): string => (response.outcome === 'REJECTED' ? (response.betId ?? '') : '');

  // ---------------------------------------------------------------------------
  // Outcome UNKNOWN: timeout, answer lost, no answer until betting closes
  // ---------------------------------------------------------------------------

  describe('debit without a usable answer (outcome UNKNOWN)', () => {
    it('debit timeout: the same txId is replayed while betting is open, and the bet is accepted on one single debit', async () => {
      await start({ debitTimeoutMs: SHORT_TIMEOUT_MS });
      const roundId = await h.engine.openRound();
      h.wallet.injectFault({ call: 'debit', times: 2, fault: MUTE });
      const response = await h.service.placeBet(h.placeRequest(roundId));
      expect(response).toMatchObject({ outcome: 'ACCEPTED', bet: { status: 'ACTIVE' }, balance: 99_000 });
      const betId = await onlyBetId();
      // Two attempts met the mute wallet (a loaded machine may add a timeout of its own), the last one succeeded.
      const outcomes = calls('debit', betId).map((call) => call.outcome);
      expect(outcomes.length).toBeGreaterThanOrEqual(3);
      expect(outcomes.at(-1)).toBe('OK');
      expect(new Set(outcomes.slice(0, -1))).toEqual(new Set(['UNKNOWN']));
      expect(await tx(betId, 'DEBIT')).toEqual({ status: 'SUCCEEDED', attempts: outcomes.length, wallet_code: null });
      expect(new Set(h.wallet.receivedRequests().filter((request) => request.call === 'debit').map((request) => request.txId))).toEqual(new Set([deriveTxId(betId, 'DEBIT')]));
      expect(movements(betId)).toEqual(['DEBIT']);
      expect(h.balanceOf()).toBe(99_000);
      expect(h.alerts).toEqual([]);
    });

    it('answer lost AFTER the effect: the replay of the same txId reads the first answer; one debit, never two', async () => {
      await start({ debitTimeoutMs: SHORT_TIMEOUT_MS });
      const roundId = await h.engine.openRound();
      h.wallet.injectFault({ call: 'debit', times: 1, fault: ANSWER_LOST_AFTER_EFFECT });
      const request = h.placeRequest(roundId);
      expect(await h.service.placeBet(request)).toMatchObject({ outcome: 'ACCEPTED', balance: 99_000 });
      const betId = await onlyBetId();
      const sent = h.walletRequests('debit', deriveTxId(betId, 'DEBIT'));
      expect(sent).toBeGreaterThanOrEqual(2);
      expect(await tx(betId, 'DEBIT')).toMatchObject({ status: 'SUCCEEDED', attempts: sent });
      expect(calls('debit', betId)[0]?.outcome).toBe('UNKNOWN');
      expect(movements(betId)).toEqual(['DEBIT']);
      expect(h.balanceOf()).toBe(99_000);
      // Replay of the request itself: same answer, no further request.
      expect(await h.service.placeBet(request)).toMatchObject({ outcome: 'ACCEPTED', bet: { betId } });
      expect(h.walletRequests('debit', deriveTxId(betId, 'DEBIT'))).toBe(sent);
    });

    it('wallet mute until betting closes: refused at once (W-3), no debit afterwards (W-1), rollback after the end of the attempt (W-2) and replayed to an answer (W-4), traced and alerted (W-5)', async () => {
      const debitTimeoutMs = 600;
      await start({ debitTimeoutMs });
      const roundId = await h.engine.openRound();
      h.wallet.injectFault({ call: 'debit', times: 1_000, fault: MUTE });
      const request = h.placeRequest(roundId);
      const pending = h.service.placeBet(request);
      const betId = await onlyBetId();
      // Betting closes while an attempt is in flight.
      await eventually(() => calls('debit', betId).at(-1), (call) => call !== undefined && call.endedAt === null && performance.now() - call.startedAt < debitTimeoutMs / 3);
      await h.engine.startRound();

      // W-3: the player is refused without waiting for the wallet: the debit attempt is still in flight.
      expect(await pending).toMatchObject({ outcome: 'REJECTED', code: 'WALLET_UNAVAILABLE', betId });
      expect(calls('debit', betId).at(-1)?.endedAt).toBeNull();
      expect(calls('rollback', betId)).toEqual([]);
      expect(await bets()).toEqual([{ id: betId, status: 'CANCELLED', status_trigger: 'DEBIT_UNRESOLVED_AT_CLOSE' }]);
      expect(await tx(betId, 'DEBIT')).toMatchObject({ status: 'UNRESOLVED', wallet_code: null });
      const attemptsAtClose = calls('debit', betId).length;

      // W-2, W-4: the rollback leaves only once the debit attempt is over on our side, and settles.
      expect(await settled(betId)).toMatchObject({ status: 'SUCCEEDED' });
      const lastDebit = calls('debit', betId).at(-1);
      const firstRollback = calls('rollback', betId)[0];
      expect(lastDebit?.endedAt).not.toBeNull();
      expect(firstRollback?.startedAt).toBeGreaterThanOrEqual(lastDebit?.endedAt ?? Infinity);

      // W-1: no attempt after the close, none after the rollback; the unresolved debit is never replayed.
      await pause(debitTimeoutMs / 2);
      expect(calls('debit', betId)).toHaveLength(attemptsAtClose);
      expect(calls('rollback', betId)).toHaveLength(1);
      expect(movements(betId)).toEqual([]);
      expect(h.balanceOf()).toBe(100_000);

      // W-5: audit line, alert at the first occurrence, watch list.
      expect(await audit('debit.cancelled_unresolved')).toEqual([{ betId, playerId: TEST_PLAYER, roundId, txId: deriveTxId(betId, 'DEBIT'), amount: 1_000, cause: 'NO_ANSWER_AT_CLOSE' }]);
      expect(h.alerts.filter((alert) => alert.code === 'DEBIT_CANCELLED_UNRESOLVED')).toHaveLength(1);
      expect(await watchList()).toEqual([deriveTxId(betId, 'DEBIT')]);
      // Replay of the request: the same refusal, nothing new.
      expect(await h.service.placeBet(request)).toMatchObject({ outcome: 'REJECTED', code: 'WALLET_UNAVAILABLE', betId });
      expect(calls('debit', betId)).toHaveLength(attemptsAtClose);
    });

    it('P-3: a debit retained on the network and delivered AFTER its rollback is refused by the wallet; nothing moves, no new attempt', async () => {
      await start({ debitTimeoutMs: SHORT_TIMEOUT_MS });
      const roundId = await h.engine.openRound();
      h.wallet.injectFault({ call: 'debit', times: 1_000, fault: { kind: 'HOLD' } });
      const pending = h.service.placeBet(h.placeRequest(roundId));
      const betId = await onlyBetId();
      await eventually(() => h.wallet.heldRequests(), (held) => held.length >= 1);
      await h.engine.startRound();
      expect(await pending).toMatchObject({ outcome: 'REJECTED', code: 'WALLET_UNAVAILABLE', betId });

      // The rollback of a debit the wallet never saw succeeds without a movement, and is remembered (D-051).
      expect(await settled(betId)).toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
      expect(calls('rollback', betId)[0]?.startedAt).toBeGreaterThanOrEqual(calls('debit', betId).at(-1)?.endedAt ?? Infinity);
      expect(movements(betId)).toEqual([]);

      // The network now delivers every retained copy of the debit.
      const held = h.wallet.heldRequests();
      expect(held.length).toBeGreaterThanOrEqual(1);
      for (const request of held) {
        const answer = h.wallet.releaseHeld(request.index);
        expect(JSON.parse(answer.body)).toEqual({ outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' });
      }
      await pause(100);
      expect(movements(betId)).toEqual([]);
      expect(h.balanceOf()).toBe(100_000);
      expect(calls('debit', betId)).toHaveLength(held.length);
      expect(await tx(betId, 'DEBIT')).toMatchObject({ status: 'UNRESOLVED' });
      expect(await watchList()).toEqual([deriveTxId(betId, 'DEBIT')]);
      expect(alertCodes()).toEqual(['DEBIT_CANCELLED_UNRESOLVED']);
    });

    it('debit applied but answered after betting closed: the bet is refused, the late OK is traced, and the rollback gives the stake back once', async () => {
      await start({ debitTimeoutMs: 1_500 });
      const roundId = await h.engine.openRound();
      h.wallet.injectFault({ call: 'debit', times: 1, fault: { kind: 'DELAY', delayMs: 200 } });
      const pending = h.service.placeBet(h.placeRequest(roundId));
      const betId = await onlyBetId();
      await eventually(() => calls('debit', betId), (sent) => sent.length === 1);
      await h.engine.startRound();
      expect(await pending).toMatchObject({ outcome: 'REJECTED', code: 'WALLET_UNAVAILABLE', betId });

      expect(await settled(betId)).toMatchObject({ status: 'SUCCEEDED' });
      expect(calls('debit', betId).map((call) => call.outcome)).toEqual(['OK']);
      expect(calls('rollback', betId)[0]?.startedAt).toBeGreaterThanOrEqual(calls('debit', betId)[0]?.endedAt ?? Infinity);
      expect(movements(betId)).toEqual(['DEBIT', 'ROLLBACK']);
      expect(h.balanceOf()).toBe(100_000);
      // The debit keeps the status it was given at the close: only the reconciliation settles it (W-5).
      expect(await tx(betId, 'DEBIT')).toMatchObject({ status: 'UNRESOLVED' });
      expect(await eventually(() => audit('debit.answer_after_refusal'), (lines) => lines.length > 0)).toMatchObject([{ betId, outcome: 'OK', debitStatus: 'UNRESOLVED' }]);
      expect(await bets()).toEqual([{ id: betId, status: 'CANCELLED', status_trigger: 'DEBIT_UNRESOLVED_AT_CLOSE' }]);
    });
  });

  // ---------------------------------------------------------------------------
  // Outcome ERROR (D-067): handled as an unknown outcome
  // ---------------------------------------------------------------------------

  describe('debit rejected by the wallet (outcome ERROR, D-067)', () => {
    it('debit applied, then rejected REPLAYED_REQUEST: INTERNAL_ERROR at once, no further debit, rollback sent, balance restored, alert DEBIT_CANCELLED_UNRESOLVED', async () => {
      await start();
      const roundId = await h.engine.openRound();
      h.wallet.injectFault({ call: 'debit', times: 1, fault: { kind: 'DUPLICATE_DELIVERY' } });
      const request = h.placeRequest(roundId);
      const response = await h.service.placeBet(request);
      const betId = rejectedBetId(response);
      expect(response).toMatchObject({ outcome: 'REJECTED', code: 'INTERNAL_ERROR', betId });
      expect(betId).not.toBe('');
      expect(await bets()).toEqual([{ id: betId, status: 'CANCELLED', status_trigger: 'DEBIT_UNRESOLVED_AT_CLOSE' }]);
      expect(await tx(betId, 'DEBIT')).toEqual({ status: 'UNRESOLVED', attempts: 1, wallet_code: 'REPLAYED_REQUEST' });

      // The first copy WAS applied: only the rollback gives the stake back, once.
      expect(await settled(betId)).toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
      expect(movements(betId)).toEqual(['DEBIT', 'ROLLBACK']);
      expect(h.balanceOf()).toBe(100_000);
      expect(calls('debit', betId)).toHaveLength(1);
      expect(alertCodes()).toEqual(['DEBIT_CANCELLED_UNRESOLVED']);
      expect(await audit('debit.cancelled_unresolved')).toMatchObject([{ betId, txId: deriveTxId(betId, 'DEBIT'), amount: 1_000, cause: 'REQUEST_REJECTED', walletCode: 'REPLAYED_REQUEST' }]);
      expect(await watchList()).toEqual([deriveTxId(betId, 'DEBIT')]);

      // Replays: same refusal, no debit, no second rollback; the slot is free for a new bet (D-054).
      expect(await h.service.placeBet(request)).toMatchObject({ outcome: 'REJECTED', code: 'INTERNAL_ERROR', betId });
      await h.service.sendDueRollbacks();
      expect(calls('debit', betId)).toHaveLength(1);
      expect(calls('rollback', betId)).toHaveLength(1);
      expect(await h.service.placeBet(h.placeRequest(roundId))).toMatchObject({ outcome: 'ACCEPTED', balance: 99_000 });
    });

    it('debit rejected TX_ID_CONFLICT without effect: same handling, and the rollback too many moves nothing', async () => {
      await start();
      const roundId = await h.engine.openRound();
      h.wallet.injectFault({ call: 'debit', times: 1, fault: { kind: 'HTTP_ERROR', status: 409, effect: 'NOT_APPLIED', body: JSON.stringify({ outcome: 'ERROR', code: 'TX_ID_CONFLICT' }) } });
      const response = await h.service.placeBet(h.placeRequest(roundId));
      const betId = rejectedBetId(response);
      expect(response).toMatchObject({ outcome: 'REJECTED', code: 'INTERNAL_ERROR' });
      expect(await tx(betId, 'DEBIT')).toEqual({ status: 'UNRESOLVED', attempts: 1, wallet_code: 'TX_ID_CONFLICT' });
      expect(await settled(betId)).toMatchObject({ status: 'SUCCEEDED' });
      expect(movements(betId)).toEqual([]);
      expect(h.balanceOf()).toBe(100_000);
      expect(calls('debit', betId)).toHaveLength(1);
      expect(alertCodes()).toEqual(['DEBIT_CANCELLED_UNRESOLVED']);
    });
  });

  // ---------------------------------------------------------------------------
  // Outcome REFUSED: one test per row of D-050
  // ---------------------------------------------------------------------------

  describe('debit refused by the wallet (outcome REFUSED): no bet ACTIVE, and a safety rollback that moves nothing (D-050, D-076)', () => {
    const refusedCase = async (prepare: () => void, playerId: string, code: string, walletCode: string) => {
      const roundId = await h.engine.openRound();
      prepare();
      const balanceBefore = h.balanceOf(playerId);
      const request = h.placeRequest(roundId, { playerId });
      const response = await h.service.placeBet(request);
      const betId = rejectedBetId(response);
      expect(response).toMatchObject({ outcome: 'REJECTED', code });
      expect(await bets()).toEqual([{ id: betId, status: 'CANCELLED', status_trigger: 'DEBIT_REFUSED' }]);
      expect(await tx(betId, 'DEBIT')).toEqual({ status: 'REFUSED', attempts: 1, wallet_code: walletCode });
      // D-076, EC-50 (a): a refusal does not name its debit, so a SAFETY ROLLBACK follows it —
      // although the contract still says NEVER for a refused debit (D-067; request to Awa).
      expect(ROLLBACK_DUTY_BY_DEBIT_OUTCOME.REFUSED).toBe('NEVER');
      const rollback = await settled(betId);
      expect(['SUCCEEDED', 'NOT_APPLICABLE']).toContain(rollback?.status);
      expect(rollback?.attempts).toBe(1);
      // REPLAY of the rollback path: nothing more is sent once it is settled, and no money moved.
      await h.service.sendDueRollbacks();
      await h.service.sendDueRollbacks();
      expect(h.wallet.receivedRequests().filter((received) => received.call === 'rollback')).toHaveLength(1);
      expect(h.wallet.ledger.movements()).toEqual([]);
      expect(h.balanceOf(playerId)).toBe(balanceBefore);
      expect(h.engine.written).toEqual([]);
      // Replay: same answer, no second debit request. The wallet code never reaches the player.
      expect(await h.service.placeBet(request)).toMatchObject({ outcome: 'REJECTED', code, betId });
      expect(calls('debit', betId)).toHaveLength(1);
      if (code !== walletCode) expect(JSON.stringify(response)).not.toContain(walletCode);
      expect(await watchList()).toEqual([]);
    };

    it('INSUFFICIENT_FUNDS -> bet.rejected INSUFFICIENT_FUNDS', async () => {
      await start({ balance: 999 });
      await refusedCase(() => undefined, TEST_PLAYER, 'INSUFFICIENT_FUNDS', 'INSUFFICIENT_FUNDS');
      expect(h.alerts).toEqual([]);
    });

    it('PLAYER_BLOCKED -> bet.rejected PLAYER_BLOCKED', async () => {
      await start();
      await refusedCase(() => h.wallet.ledger.setBlocked(TEST_PLAYER, true), TEST_PLAYER, 'PLAYER_BLOCKED', 'PLAYER_BLOCKED');
      expect(h.alerts).toEqual([]);
    });

    it('PLAYER_NOT_FOUND -> bet.rejected INTERNAL_ERROR, and an alert: the wallet contradicts its own session', async () => {
      await start();
      await refusedCase(() => undefined, 'player-nobody-knows', 'INTERNAL_ERROR', 'PLAYER_NOT_FOUND');
      expect(alertCodes()).toEqual(['WALLET_DEBIT_ANOMALY']);
    });

    it('with the safety rollback switched off (the wallet repeats the txId in its refusals, Q-25): a refused debit is not rolled back (D-067)', async () => {
      await start({ balance: 999, settings: { safetyRollbackAfterRefusedDebit: false } });
      const roundId = await h.engine.openRound();
      const response = await h.service.placeBet(h.placeRequest(roundId));
      const betId = rejectedBetId(response);
      expect(response).toMatchObject({ outcome: 'REJECTED', code: 'INSUFFICIENT_FUNDS' });
      expect(await tx(betId, 'ROLLBACK')).toBeNull();
      await h.service.sendDueRollbacks();
      expect(h.wallet.receivedRequests().filter((received) => received.call === 'rollback')).toEqual([]);
    });

    it('EC-50 (a) — a REFUSAL crossed with an OK: the player whose debit WAS applied reads the refusal of the other, is refused, and gets the stake back by the safety rollback', async () => {
      // TEST_PLAYER can pay, OTHER_PLAYER cannot. The wallet (or a device in front of it) crosses the two answers.
      await start();
      h.wallet.ledger.setBalance(OTHER_PLAYER, 50);
      const roundId = await h.engine.openRound();
      h.wallet.injectFault({ call: 'debit', fault: { kind: 'CROSS_RESPONSES' }, times: 2 });
      const [rich, poor] = await Promise.all([
        h.service.placeBet(h.placeRequest(roundId, { playerId: TEST_PLAYER, amount: 6_000 })),
        h.service.placeBet(h.placeRequest(roundId, { playerId: OTHER_PLAYER, amount: 6_000 })),
      ]);
      await eventually(async () => (await h.pool.query(`SELECT 1 FROM wallet_tx WHERE status = 'PENDING'`)).rowCount, (pending) => pending === 0);

      // The defect needs the crossing to hand the refusal to the applied debit: check that it did.
      expect(rich).toMatchObject({ outcome: 'REJECTED', code: 'INSUFFICIENT_FUNDS' });
      const richBetId = rejectedBetId(rich);
      expect(movements(richBetId)).toEqual(['DEBIT', 'ROLLBACK']);
      expect(await tx(richBetId, 'DEBIT')).toMatchObject({ status: 'REFUSED', wallet_code: 'INSUFFICIENT_FUNDS' });
      expect(await tx(richBetId, 'ROLLBACK')).toMatchObject({ status: 'SUCCEEDED' });
      // A player whose bet is refused holds all its money.
      expect(h.balanceOf(TEST_PLAYER)).toBe(100_000);
      expect(h.balanceOf(OTHER_PLAYER)).toBe(50);
      expect(poor.outcome).toBe('REJECTED');
      expect((await bets()).map((bet) => bet.status)).toEqual(['CANCELLED', 'CANCELLED']);

      // REPLAY: the same rollback sent again moves nothing more.
      await h.service.sendDueRollbacks();
      await h.walletClient.rollback({ txId: deriveTxId(richBetId, 'ROLLBACK'), originalTxId: deriveTxId(richBetId, 'DEBIT'), playerId: TEST_PLAYER });
      expect(movements(richBetId)).toEqual(['DEBIT', 'ROLLBACK']);
      expect(h.balanceOf(TEST_PLAYER)).toBe(100_000);
    });

    it('the safety rollback never touches a bet that plays: an accepted bet has no rollback, and the database refuses one', async () => {
      await start();
      const roundId = await h.engine.openRound();
      const response = await h.service.placeBet(h.placeRequest(roundId));
      expect(response).toMatchObject({ outcome: 'ACCEPTED', bet: { status: 'ACTIVE' } });
      const betId = await onlyBetId();
      expect(await tx(betId, 'ROLLBACK')).toBeNull();
      // Even a defect of the service could not record it: a rollback agrees with a CANCELLED or REFUNDED bet only.
      const service = h.newServicePool();
      await expect(service.query(`INSERT INTO wallet_tx (tx_id, bet_id, type, amount) VALUES ($1, $2, 'ROLLBACK', 1000)`, [deriveTxId(betId, 'ROLLBACK'), betId])).rejects.toMatchObject({ constraint: 'wallet_tx_agrees_with_bet' });
      await h.service.sendDueRollbacks();
      expect(h.wallet.receivedRequests().filter((received) => received.call === 'rollback')).toEqual([]);
      expect(h.balanceOf()).toBe(99_000);
    });
  });

  // ---------------------------------------------------------------------------
  // Rollback: one test per row of D-050, and its replay
  // ---------------------------------------------------------------------------

  describe('rollback (D-050, W-4)', () => {
    const acceptedBet = async (): Promise<string> => {
      const roundId = await h.engine.openRound();
      const response = await h.service.placeBet(h.placeRequest(roundId));
      if (response.outcome !== 'ACCEPTED') throw new Error('the bet should have been accepted');
      return response.bet.betId;
    };

    it('cancellation: CANCELLED, balance restored; replayed, the same ACCEPTED answer and no second rollback (D-062)', async () => {
      await start();
      const betId = await acceptedBet();
      expect(h.balanceOf()).toBe(99_000);
      const first = await h.service.cancelBet({ playerId: TEST_PLAYER, betId });
      expect(first).toMatchObject({ outcome: 'ACCEPTED', bet: { betId, status: 'CANCELLED' } });
      expect(await settled(betId)).toEqual({ status: 'SUCCEEDED', attempts: 1, wallet_code: null });
      expect(h.balanceOf()).toBe(100_000);

      const replay = await h.service.cancelBet({ playerId: TEST_PLAYER, betId });
      expect(replay).toMatchObject({ outcome: 'ACCEPTED', bet: { betId, status: 'CANCELLED' }, balance: 100_000 });
      await h.service.sendDueRollbacks();
      expect(h.walletRequests('rollback', deriveTxId(betId, 'ROLLBACK'))).toBe(1);
      expect(movements(betId)).toEqual(['DEBIT', 'ROLLBACK']);
      expect(h.engine.written.filter((event) => event.type === 'bets.cancel_requested')).toHaveLength(1);
      expect(h.alerts).toEqual([]);
    });

    it('rollback whose answer is lost after the effect: replayed with the same txId until OK, one movement', async () => {
      await start({ debitTimeoutMs: SHORT_TIMEOUT_MS });
      const betId = await acceptedBet();
      h.wallet.injectFault({ call: 'rollback', times: 2, fault: ANSWER_LOST_AFTER_EFFECT });
      expect(await h.service.cancelBet({ playerId: TEST_PLAYER, betId })).toMatchObject({ outcome: 'ACCEPTED' });
      const rollback = await settled(betId);
      expect(rollback).toMatchObject({ status: 'SUCCEEDED', wallet_code: null });
      expect(rollback?.attempts).toBeGreaterThanOrEqual(3);
      expect(calls('rollback', betId).slice(0, 2).map((call) => call.outcome)).toEqual(['UNKNOWN', 'UNKNOWN']);
      expect(movements(betId)).toEqual(['DEBIT', 'ROLLBACK']);
      expect(h.balanceOf()).toBe(100_000);
    });

    it('rollback rejected by the wallet (ERROR): alert at the first occurrence, and the replays go on until an answer', async () => {
      await start();
      const betId = await acceptedBet();
      h.wallet.injectFault({ call: 'rollback', times: 2, fault: { kind: 'HTTP_ERROR', status: 401, effect: 'NOT_APPLIED', body: JSON.stringify({ outcome: 'ERROR', code: 'INVALID_SIGNATURE' }) } });
      expect(await h.service.cancelBet({ playerId: TEST_PLAYER, betId })).toMatchObject({ outcome: 'ACCEPTED' });
      expect(await settled(betId)).toMatchObject({ status: 'SUCCEEDED', attempts: 3 });
      expect(alertCodes()).toEqual(['WALLET_MOVEMENT_REFUSED']);
      expect(h.balanceOf()).toBe(100_000);
    });

    it('REFUSED / DEBIT_NOT_FOUND after a debit without outcome: nothing to cancel, outcome recorded, bet kept for the reconciliation, no alert of refusal', async () => {
      await start({ walletSettings: { unknownDebitRollback: 'DEBIT_NOT_FOUND' }, debitTimeoutMs: SHORT_TIMEOUT_MS });
      const roundId = await h.engine.openRound();
      h.wallet.injectFault({ call: 'debit', times: 1_000, fault: MUTE });
      const pending = h.service.placeBet(h.placeRequest(roundId));
      const betId = await onlyBetId();
      await eventually(() => calls('debit', betId), (sent) => sent.length >= 1);
      await h.engine.startRound();
      expect(await pending).toMatchObject({ outcome: 'REJECTED', code: 'WALLET_UNAVAILABLE' });
      expect(await settled(betId)).toEqual({ status: 'NOT_APPLICABLE', attempts: 1, wallet_code: 'DEBIT_NOT_FOUND' });
      expect(alertCodes()).toEqual(['DEBIT_CANCELLED_UNRESOLVED']);
      expect(await watchList()).toEqual([deriveTxId(betId, 'DEBIT')]);
      await pause(150);
      expect(calls('rollback', betId)).toHaveLength(1);
    });

    it('REFUSED / DEBIT_NOT_FOUND after a debit the wallet confirmed: recorded as refused, immediate alert, not replayed', async () => {
      await start();
      const betId = await acceptedBet();
      h.wallet.injectFault({ call: 'rollback', times: 1, fault: { kind: 'RAW_BODY', body: JSON.stringify({ outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' }) } });
      expect(await h.service.cancelBet({ playerId: TEST_PLAYER, betId })).toMatchObject({ outcome: 'ACCEPTED' });
      expect(await settled(betId)).toEqual({ status: 'REFUSED', attempts: 1, wallet_code: 'DEBIT_NOT_FOUND' });
      expect(alertCodes()).toEqual(['WALLET_MOVEMENT_REFUSED']);
      await pause(150);
      expect(calls('rollback', betId)).toHaveLength(1);
    });

    it('REFUSED / DEBIT_ALREADY_CREDITED: a defect of the game, recorded as refused, immediate alert', async () => {
      await start();
      const betId = await acceptedBet();
      const roundId = (await h.pool.query<{ round_id: string }>(`SELECT round_id FROM bets WHERE id = $1`, [betId])).rows[0]?.round_id ?? '';
      // The wallet holds a credit for this bet (it cannot come from this service: J2-M4 pays, later).
      h.wallet.ledger.credit({ txId: deriveTxId(betId, 'CREDIT'), playerId: TEST_PLAYER, roundId, betId, amount: 1_500 });
      expect(await h.service.cancelBet({ playerId: TEST_PLAYER, betId })).toMatchObject({ outcome: 'ACCEPTED' });
      expect(await settled(betId)).toEqual({ status: 'REFUSED', attempts: 1, wallet_code: 'DEBIT_ALREADY_CREDITED' });
      expect(alertCodes()).toEqual(['WALLET_MOVEMENT_REFUSED']);
      expect(movements(betId)).toEqual(['DEBIT', 'CREDIT']);
    });
  });
});
