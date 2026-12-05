import { DEBITS_TO_WATCH_SQL } from '@shivala/db';
import { deriveTxId, placeBetResponseSchema, playerStateResponseSchema } from '@shivala/protocol';
import type { PlaceBetResponse } from '@shivala/protocol';
import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { BetsHarness } from './testing/harness.js';
import { OTHER_PLAYER, TEST_PLAYER, eventually, startBetsHarness } from './testing/harness.js';

// Integration (CONVENTIONS §8): real PostgreSQL, real wallet client against the simulated wallet,
// engine replaced by the in-memory double (PLAN J2-M3).

const betIdOf = (response: PlaceBetResponse): string => {
  const betId = response.outcome === 'ACCEPTED' ? response.bet.betId : response.betId;
  if (betId === null) throw new Error(`no bet was recorded: ${JSON.stringify(response)}`);
  return betId;
};

describe('bets service: placing a bet (J2-M3)', () => {
  let h: BetsHarness;

  const betRows = async (where = 'true') =>
    (await h.pool.query<{ id: string; status: string; status_trigger: string | null; slot: number; submitted: boolean }>(
      `SELECT id, status, status_trigger, slot, submitted_at IS NOT NULL AS submitted FROM bets WHERE ${where} ORDER BY created_at, id`,
    )).rows;
  const txStatus = async (betId: string, type: 'DEBIT' | 'ROLLBACK') =>
    (await h.pool.query<{ status: string; attempts: number; wallet_code: string | null }>(`SELECT status, attempts, wallet_code FROM wallet_tx WHERE tx_id = $1`, [deriveTxId(betId, type)])).rows[0] ?? null;
  const exposureOf = async (roundId: string) => Number((await h.pool.query<{ exposure: string }>(`SELECT exposure FROM round_exposure WHERE round_id = $1`, [roundId])).rows[0]?.exposure);

  beforeEach(async () => {
    h = await startBetsHarness();
  });
  afterEach(async () => {
    await h.close();
  });

  describe('debit before acceptance, engine before ACTIVE (SPEC §6, D-035)', () => {
    it('accepts a bet only once the debit succeeded AND the engine registered it', async () => {
      const roundId = await h.engine.openRound();
      h.engine.pauseReading();
      const pending = h.service.placeBet(h.placeRequest(roundId, { amount: 2_500, autoCashoutCents: 200 }));

      // Debited and handed to the engine, not accepted yet: the engine has not answered.
      const [waiting] = await eventually(() => betRows(), (rows) => rows[0]?.submitted === true);
      expect(waiting).toMatchObject({ status: 'PENDING', submitted: true });
      expect(await txStatus(waiting?.id ?? '', 'DEBIT')).toMatchObject({ status: 'SUCCEEDED' });
      expect(h.balanceOf()).toBe(97_500);
      expect(await eventually(() => h.engine.unread(), (events) => events.length === 1)).toMatchObject([{ type: 'bets.bet_placed', betId: waiting?.id, amount: 2_500, autoCashoutCents: 200, forcedCashoutCents: 200_000 }]);

      await h.engine.resumeReading();
      const response = await pending;
      expect(v.is(placeBetResponseSchema, response)).toBe(true);
      expect(response).toEqual({
        outcome: 'ACCEPTED',
        bet: { betId: waiting?.id, roundId, slot: 1, amount: 2_500, autoCashoutCents: 200, status: 'ACTIVE', cashoutMultiplierCents: null, payout: null },
        balance: 97_500,
      });
      expect(h.engine.registeredBets()).toEqual([waiting?.id]);
      expect(h.alerts).toEqual([]);
    });

    it('tells the activation listener once, after the bet became ACTIVE: where feed.bet will be published (D-053)', async () => {
      const activated: unknown[] = [];
      const service = h.newService({ activation: { onBetActive: (bet) => activated.push(bet) } });
      h.deliverEngineEventsTo(service);
      const roundId = await h.engine.openRound();
      const response = await service.placeBet(h.placeRequest(roundId, { amount: 750 }));
      expect(activated).toEqual([{ betId: betIdOf(response), roundId, playerId: TEST_PLAYER, amount: 750, operatorId: 'demo-xof', currency: 'XOF' }]);
      // A refused bet is never announced.
      h.wallet.ledger.setBalance(OTHER_PLAYER, 0);
      await service.placeBet(h.placeRequest(roundId, { playerId: OTHER_PLAYER }));
      expect(activated).toHaveLength(1);
    });

    it('replay: the same bet.place twice gives one bet, one debit, the same answer', async () => {
      const roundId = await h.engine.openRound();
      const request = h.placeRequest(roundId);
      const first = await h.service.placeBet(request);
      const second = await h.service.placeBet(request);
      expect(first.outcome).toBe('ACCEPTED');
      expect(second).toEqual(first);
      expect(await betRows()).toHaveLength(1);
      const txId = deriveTxId(betIdOf(first), 'DEBIT');
      expect(h.walletRequests('debit', txId)).toBe(1);
      expect(h.walletMovements(txId)).toBe(1);
      expect(h.balanceOf()).toBe(99_000);
      expect(h.engine.written).toHaveLength(1);
    });

    it('double click: the same requestId twice IN PARALLEL gives one bet, one debit, the same answer', async () => {
      const roundId = await h.engine.openRound();
      const request = h.placeRequest(roundId);
      const replica = h.newService();
      const answers = await Promise.all([h.service.placeBet(request), h.service.placeBet(request), replica.placeBet(request), replica.placeBet(request)]);
      expect(answers[0]?.outcome).toBe('ACCEPTED');
      for (const answer of answers) expect(answer).toMatchObject({ outcome: 'ACCEPTED', bet: (answers[0] as { bet: unknown }).bet });
      expect(await betRows()).toHaveLength(1);
      const txId = deriveTxId(betIdOf(answers[0] as PlaceBetResponse), 'DEBIT');
      expect(h.walletMovements(txId)).toBe(1);
      expect(h.wallet.ledger.movements()).toHaveLength(1);
      expect(h.balanceOf()).toBe(99_000);
    });

    it('refuses a requestId already used by another player, or with another content, and reveals nothing (D-062)', async () => {
      const roundId = await h.engine.openRound();
      const request = h.placeRequest(roundId);
      const accepted = await h.service.placeBet(request);
      expect(accepted.outcome).toBe('ACCEPTED');
      const conflict = { outcome: 'REJECTED', code: 'REQUEST_ID_CONFLICT', betId: null };
      expect(await h.service.placeBet({ ...request, playerId: OTHER_PLAYER })).toEqual({ ...conflict, balance: null });
      expect(await h.service.placeBet({ ...request, amount: 5_000 })).toMatchObject(conflict);
      expect(await h.service.placeBet({ ...request, slot: 2 })).toMatchObject(conflict);
      expect(await betRows()).toHaveLength(1);
      expect(h.wallet.ledger.movements()).toHaveLength(1);
      expect(h.balanceOf(OTHER_PLAYER)).toBe(100_000);
    });
  });

  describe('validation: nothing is recorded, nothing is debited (SPEC §5, §8)', () => {
    it.each([
      ['an amount below the minimum bet', { amount: 99 }, 'AMOUNT_BELOW_MIN'],
      ['an amount above the maximum bet', { amount: 100_001 }, 'AMOUNT_ABOVE_MAX'],
      ['an auto-cashout target above the maximum multiplier of the round', { autoCashoutCents: 100_001 }, 'AUTO_CASHOUT_OUT_OF_RANGE'],
    ] as const)('refuses %s', async (_name, overrides, code) => {
      const roundId = await h.engine.openRound();
      expect(await h.service.placeBet(h.placeRequest(roundId, overrides))).toEqual({ outcome: 'REJECTED', code, betId: null, balance: null });
      expect(await betRows()).toEqual([]);
      expect(h.wallet.receivedRequests()).toEqual([]);
    });

    it('accepts the bounds themselves: minimum bet, maximum bet, target equal to the maximum multiplier', async () => {
      const roundId = await h.engine.openRound();
      h.wallet.ledger.setBalance(TEST_PLAYER, 200_000);
      expect(await h.service.placeBet(h.placeRequest(roundId, { amount: 100, autoCashoutCents: 100_000 }))).toMatchObject({ outcome: 'ACCEPTED' });
      expect(await h.service.placeBet(h.placeRequest(roundId, { amount: 100_000, slot: 2 }))).toMatchObject({ outcome: 'ACCEPTED' });
    });

    it('refuses a round it does not know (ROUND_NOT_FOUND) and a round that is no longer in BETTING (BETTING_CLOSED)', async () => {
      expect(await h.service.placeBet(h.placeRequest('r-unknown'))).toMatchObject({ outcome: 'REJECTED', code: 'ROUND_NOT_FOUND', betId: null });
      const roundId = await h.engine.openRound();
      await h.engine.startRound();
      expect(await h.service.placeBet(h.placeRequest(roundId))).toMatchObject({ outcome: 'REJECTED', code: 'BETTING_CLOSED', betId: null });
      expect(await betRows()).toEqual([]);
      expect(h.wallet.receivedRequests()).toEqual([]);
    });

    it('starts no debit during the intake guard at the end of betting (D-035, point 5)', async () => {
      const roundId = await h.engine.openRound({ closesInMs: 150, config: { betIntakeGuardMs: 200 } });
      expect(await h.service.placeBet(h.placeRequest(roundId))).toMatchObject({ outcome: 'REJECTED', code: 'BETTING_CLOSED', betId: null });
      expect(h.wallet.receivedRequests()).toEqual([]);
    });

    it('refuses the second slot when the round offers one bet per player', async () => {
      const roundId = await h.engine.openRound({ config: { slotsPerPlayer: 1 } });
      expect(await h.service.placeBet(h.placeRequest(roundId, { slot: 2 }))).toMatchObject({ outcome: 'REJECTED', code: 'SLOT_TAKEN', betId: null });
      expect(await h.service.placeBet(h.placeRequest(roundId, { slot: 1 }))).toMatchObject({ outcome: 'ACCEPTED' });
    });
  });

  describe('slots (SPEC §5, D-054)', () => {
    it('refuses a bet on a slot held by an ACTIVE bet, and any third bet of the round', async () => {
      const roundId = await h.engine.openRound();
      expect(await h.service.placeBet(h.placeRequest(roundId, { slot: 1 }))).toMatchObject({ outcome: 'ACCEPTED' });
      expect(await h.service.placeBet(h.placeRequest(roundId, { slot: 1 }))).toMatchObject({ outcome: 'REJECTED', code: 'SLOT_TAKEN', betId: null });
      expect(await h.service.placeBet(h.placeRequest(roundId, { slot: 2 }))).toMatchObject({ outcome: 'ACCEPTED' });
      expect(await h.service.placeBet(h.placeRequest(roundId, { slot: 2 }))).toMatchObject({ outcome: 'REJECTED', code: 'SLOT_TAKEN' });
      // Another player has slots of their own.
      expect(await h.service.placeBet(h.placeRequest(roundId, { playerId: OTHER_PLAYER }))).toMatchObject({ outcome: 'ACCEPTED' });
      expect(h.wallet.ledger.movements()).toHaveLength(3);
    });

    it('two concurrent bets on the same slot, on two instances: one is accepted, the other is SLOT_TAKEN and is never debited', async () => {
      const roundId = await h.engine.openRound();
      const replica = h.newService();
      const answers = await Promise.all([h.service.placeBet(h.placeRequest(roundId)), replica.placeBet(h.placeRequest(roundId))]);
      expect(answers.map((answer) => answer.outcome).sort()).toEqual(['ACCEPTED', 'REJECTED']);
      expect(answers.find((answer) => answer.outcome === 'REJECTED')).toMatchObject({ code: 'SLOT_TAKEN', betId: null });
      expect(await betRows()).toHaveLength(1);
      expect(h.wallet.ledger.movements()).toHaveLength(1);
      expect(h.balanceOf()).toBe(99_000);
    });

    it('D-054: a bet refused for insufficient funds releases its slot; a new bet on it is accepted', async () => {
      const roundId = await h.engine.openRound();
      h.wallet.ledger.setBalance(TEST_PLAYER, 500);
      const refused = await h.service.placeBet(h.placeRequest(roundId));
      expect(refused).toMatchObject({ outcome: 'REJECTED', code: 'INSUFFICIENT_FUNDS' });
      h.wallet.ledger.setBalance(TEST_PLAYER, 5_000);
      const accepted = await h.service.placeBet(h.placeRequest(roundId));
      expect(accepted).toMatchObject({ outcome: 'ACCEPTED', balance: 4_000 });
      expect(betIdOf(accepted)).not.toBe(betIdOf(refused));
      expect((await betRows()).map((row) => row.status)).toEqual(['CANCELLED', 'ACTIVE']);
    });

    it('D-054: a cancelled bet releases its slot at once; the new bet is new (two rows, one CANCELLED) and does not wait for the rollback', async () => {
      const roundId = await h.engine.openRound();
      const first = await h.service.placeBet(h.placeRequest(roundId));
      // The rollback does not reach the wallet yet: the slot must not wait for it.
      h.wallet.injectFault({ call: 'rollback', fault: { kind: 'HOLD' } });
      expect(await h.service.cancelBet({ playerId: TEST_PLAYER, betId: betIdOf(first) })).toMatchObject({ outcome: 'ACCEPTED' });
      const second = await h.service.placeBet(h.placeRequest(roundId));
      expect(second).toMatchObject({ outcome: 'ACCEPTED' });
      expect(await txStatus(betIdOf(first), 'ROLLBACK')).toMatchObject({ status: 'PENDING' });
      expect(h.balanceOf()).toBe(98_000);
      for (const held of h.wallet.heldRequests()) h.wallet.releaseHeld(held.index);
      expect(await betRows()).toMatchObject([
        { id: betIdOf(first), status: 'CANCELLED', status_trigger: 'PLAYER_CANCELLED' },
        { id: betIdOf(second), status: 'ACTIVE' },
      ]);
      await eventually(() => txStatus(betIdOf(first), 'ROLLBACK'), (tx) => tx?.status === 'SUCCEEDED');
      expect(h.balanceOf()).toBe(99_000);
    });

    it('D-054: while a cancellation waits for the engine the bet still holds its slot (SLOT_TAKEN); once freed, one only of two simultaneous bets takes it', async () => {
      const roundId = await h.engine.openRound();
      const first = await h.service.placeBet(h.placeRequest(roundId));
      h.engine.pauseReading();
      const cancelling = h.service.cancelBet({ playerId: TEST_PLAYER, betId: betIdOf(first) });
      await eventually(() => h.engine.unread(), (events) => events.length === 1);
      expect(await h.service.placeBet(h.placeRequest(roundId))).toMatchObject({ outcome: 'REJECTED', code: 'SLOT_TAKEN' });

      await h.engine.resumeReading();
      expect(await cancelling).toMatchObject({ outcome: 'ACCEPTED', bet: { status: 'CANCELLED' } });
      const replica = h.newService();
      const answers = await Promise.all([h.service.placeBet(h.placeRequest(roundId)), replica.placeBet(h.placeRequest(roundId))]);
      expect(answers.map((answer) => answer.outcome).sort()).toEqual(['ACCEPTED', 'REJECTED']);
      expect((await betRows()).map((row) => row.status)).toEqual(['CANCELLED', 'ACTIVE']);
    });
  });

  describe('per-round exposure cap, arbitrated by the database (D-061, D-031)', () => {
    it('refuses the bet that would exceed the cap, without any debit, and frees the exposure of a cancelled bet', async () => {
      // Exposure of a bet without target: min(maxPayoutPerBet, amount x 1000.00) = 5 000 000 for 5 000 XOF and more.
      const roundId = await h.engine.openRound({ config: { maxRoundExposure: 7_000_000 } });
      const first = await h.service.placeBet(h.placeRequest(roundId, { amount: 5_000 }));
      expect(first).toMatchObject({ outcome: 'ACCEPTED' });
      expect(await exposureOf(roundId)).toBe(5_000_000);
      expect(await h.service.placeBet(h.placeRequest(roundId, { amount: 5_000, slot: 2 }))).toEqual({ outcome: 'REJECTED', code: 'ROUND_EXPOSURE_EXCEEDED', betId: null, balance: 95_000 });
      expect(h.wallet.ledger.movements()).toHaveLength(1);
      // A target lowers the exposure (Q-10): 5 000 x 2.00 = 10 000 fits.
      expect(await h.service.placeBet(h.placeRequest(roundId, { amount: 5_000, slot: 2, autoCashoutCents: 200 }))).toMatchObject({ outcome: 'ACCEPTED' });
      expect(await exposureOf(roundId)).toBe(5_010_000);

      expect(await h.service.cancelBet({ playerId: TEST_PLAYER, betId: betIdOf(first) })).toMatchObject({ outcome: 'ACCEPTED' });
      expect(await exposureOf(roundId)).toBe(10_000);
      expect(await h.service.placeBet(h.placeRequest(roundId, { amount: 5_000 }))).toMatchObject({ outcome: 'ACCEPTED' });
    });

    it('50 simultaneous bets at the edge of the cap, on two instances: the total never exceeds it, and only accepted bets are debited', async () => {
      // Each bet: 1 000 XOF with a 2.00x target = 2 000 of exposure. The cap lets 20 of them in.
      const roundId = await h.engine.openRound({ config: { maxRoundExposure: 40_000 } });
      const replica = h.newService();
      const players = Array.from({ length: 50 }, (_unused, index) => `player-cap-${String(index)}`);
      for (const player of players) h.wallet.ledger.setBalance(player, 10_000);
      const answers = await Promise.all(
        players.map((playerId, index) => (index % 2 === 0 ? h.service : replica).placeBet(h.placeRequest(roundId, { playerId, autoCashoutCents: 200 }))),
      );
      const accepted = answers.filter((answer) => answer.outcome === 'ACCEPTED');
      const refused = answers.filter((answer) => answer.outcome === 'REJECTED');
      expect(accepted).toHaveLength(20);
      expect(refused).toHaveLength(30);
      for (const answer of refused) expect(answer).toMatchObject({ code: 'ROUND_EXPOSURE_EXCEEDED', betId: null });
      expect(await exposureOf(roundId)).toBe(40_000);
      expect(await betRows(`status = 'ACTIVE'`)).toHaveLength(20);
      expect(await betRows()).toHaveLength(20);
      expect(h.wallet.ledger.movements().filter((movement) => movement.type === 'DEBIT')).toHaveLength(20);
    });
  });

  describe('state of a player (D-068)', () => {
    it('returns the bets that hold a slot in the two most recent rounds, whatever their state, with the balance', async () => {
      const oldest = await h.engine.openRound();
      await h.service.placeBet(h.placeRequest(oldest));
      await h.engine.startRound();
      const previous = await h.engine.openRound();
      const kept = await h.service.placeBet(h.placeRequest(previous, { slot: 2, amount: 300 }));
      await h.engine.startRound();
      const latest = await h.engine.openRound();
      const cancelled = await h.service.placeBet(h.placeRequest(latest, { slot: 1 }));
      await h.service.cancelBet({ playerId: TEST_PLAYER, betId: betIdOf(cancelled) });
      const current = await h.service.placeBet(h.placeRequest(latest, { slot: 1, amount: 700, autoCashoutCents: 150 }));
      await eventually(() => txStatus(betIdOf(cancelled), 'ROLLBACK'), (tx) => tx?.status === 'SUCCEEDED');

      const state = await h.service.playerState({ playerId: TEST_PLAYER });
      expect(v.is(playerStateResponseSchema, state)).toBe(true);
      expect(state).toEqual({
        playerId: TEST_PLAYER,
        bets: [
          { betId: betIdOf(current), roundId: latest, slot: 1, amount: 700, autoCashoutCents: 150, status: 'ACTIVE', cashoutMultiplierCents: null, payout: null },
          { betId: betIdOf(kept), roundId: previous, slot: 2, amount: 300, autoCashoutCents: null, status: 'ACTIVE', cashoutMultiplierCents: null, payout: null },
        ],
        balance: 98_000,
      });
      // D-073: no wallet answer was ever received for this player, so no balance is known.
      expect(await h.service.playerState({ playerId: OTHER_PLAYER })).toEqual({ playerId: OTHER_PLAYER, bets: [], balance: null });
    });

    it('D-073: never calls the wallet — the balance is the last one a wallet answer gave, or null', async () => {
      const roundId = await h.engine.openRound();
      await h.service.placeBet(h.placeRequest(roundId, { amount: 2_000 }));
      const callsBefore = h.walletCalls.length;
      const requestsBefore = h.wallet.receivedRequests().length;
      h.wallet.setUnavailable(true);
      // Wallet down: the answer is the same, and it costs no call.
      for (let i = 0; i < 5; i += 1) expect(await h.service.playerState({ playerId: TEST_PLAYER })).toMatchObject({ playerId: TEST_PLAYER, balance: 98_000 });
      expect(h.walletCalls).toHaveLength(callsBefore);
      expect(h.wallet.receivedRequests()).toHaveLength(requestsBefore);
      expect(h.walletCalls.filter((call) => call.call === 'balance')).toEqual([]);
      // A replica that never talked to the wallet for this player knows no balance.
      expect(await h.newService().playerState({ playerId: TEST_PLAYER })).toMatchObject({ balance: null });
    });
  });

  it('keeps the watch list of unresolved debits empty on the nominal path (W-5)', async () => {
    const roundId = await h.engine.openRound();
    await h.service.placeBet(h.placeRequest(roundId));
    expect((await h.pool.query(DEBITS_TO_WATCH_SQL)).rows).toEqual([]);
  });
});
