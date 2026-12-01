import type { BetsEvent } from '@shivala/protocol';
import { REDIS_STREAMS, deriveEventId, deriveTxId, owesBetPlacedEvent } from '@shivala/protocol';
import type { WalletClient } from '@shivala/wallet-connector';
import { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { orderingStateOf } from './engine-events.js';
import type { BetsEventSink } from './ports.js';
import { RedisBetsEventSink, readBetsEventStream } from './redis-events.js';
import type { EngineDouble } from './testing/engine-double.js';
import type { BetsHarness } from './testing/harness.js';
import { TEST_PLAYER, TEST_SETTINGS, eventually, pause, startBetsHarness } from './testing/harness.js';

// Integration (CONVENTIONS §8): real PostgreSQL AND real Redis. The stream bets -> engine is the
// real Redis stream (`RedisBetsEventSink`); a reader hands its entries, in order, to the engine
// double. Proves the order of the two writes of a submission (D-064, S-1 to S-7), the recovery
// after a stop of the service, and the cancellation at the very end of the betting window.

/** What the database says of a bet at the instant one of its events is read from the stream. */
interface Sighting {
  readonly betId: string;
  readonly status: string | null;
  readonly marked: boolean;
  readonly debit: string | null;
}

const eventIdOf = (event: BetsEvent): string | null => ('eventId' in event ? event.eventId : null);

describe('bets service: submission to the engine through the Redis stream (J2-M3, D-064)', () => {
  let h: BetsHarness;
  let redis: Redis;
  /** `bets.bet_placed` entries as the reader saw them, with the state of the database at that instant. */
  let sightings: Sighting[];
  let stream: { sink: BetsEventSink; stopWrites(): void; pauseReader(): void; resumeReader(): Promise<void>; read(): Promise<void> };

  /** The Redis stream, and the single reader that feeds the engine double from it. */
  const redisStream = (engine: EngineDouble) => {
    const sink = new RedisBetsEventSink(redis);
    let lastId = '-';
    let reading = true;
    let down = false;
    let chain: Promise<unknown> = Promise.resolve();
    const read = (): Promise<void> => {
      const run = chain.then(async () => {
        for (const entry of await readBetsEventStream(redis, lastId)) {
          lastId = entry.id;
          if (entry.event.type === 'bets.bet_placed') {
            const { rows } = await h.pool.query<{ status: string; marked: boolean; debit: string | null }>(
              `SELECT b.status, b.submitted_at IS NOT NULL AS marked, (SELECT status FROM wallet_tx WHERE tx_id = b.id || ':debit') AS debit FROM bets b WHERE b.id = $1`,
              [entry.event.betId],
            );
            sightings.push({ betId: entry.event.betId, status: rows[0]?.status ?? null, marked: rows[0]?.marked ?? false, debit: rows[0]?.debit ?? null });
          }
          await engine.write(entry.event);
        }
      });
      chain = run.catch(() => undefined);
      return run;
    };
    stream = {
      sink: {
        write: async (event: BetsEvent) => {
          if (down) throw new Error('service stopped before the write to the stream (simulated)');
          await sink.write(event);
          if (reading) await read();
        },
      },
      stopWrites: () => {
        down = true;
      },
      pauseReader: () => {
        reading = false;
      },
      resumeReader: () => {
        reading = true;
        return read();
      },
      read,
    };
    return stream.sink;
  };

  const start = async (options: Parameters<typeof startBetsHarness>[0] = {}) => {
    h = await startBetsHarness({ ...options, events: redisStream });
    return h;
  };
  const streamEntries = async () => (await readBetsEventStream(redis)).map((entry) => entry.event);
  const bet = async (betId: string) =>
    (await h.pool.query<{ status: string; status_trigger: string | null; submitted: boolean }>(`SELECT status, status_trigger, submitted_at IS NOT NULL AS submitted FROM bets WHERE id = $1`, [betId])).rows[0] ?? null;
  const onlyBetId = async (): Promise<string> => (await eventually(async () => (await h.pool.query<{ id: string }>(`SELECT id FROM bets`)).rows, (rows) => rows.length === 1))[0]?.id ?? '';
  const txStatus = async (betId: string, type: 'DEBIT' | 'ROLLBACK') => (await h.pool.query<{ status: string }>(`SELECT status FROM wallet_tx WHERE tx_id = $1`, [deriveTxId(betId, type)])).rows[0]?.status ?? null;
  const movements = (betId: string) => h.wallet.ledger.movements().filter((movement) => movement.txId.startsWith(`${betId}:`)).map((movement) => movement.type);
  const engineAnswers = (betId: string) => h.engine.emitted.filter((event) => 'betId' in event && event.betId === betId).map((event) => event.type);

  beforeEach(async () => {
    redis = new Redis(process.env['REDIS_URL'] ?? '', { maxRetriesPerRequest: 1 });
    await redis.del(REDIS_STREAMS.betsEvents);
    sightings = [];
  });
  afterEach(async () => {
    await h.close();
    redis.disconnect();
  });

  it('never writes bets.bet_placed before the mark is committed: order observed on the database and on the stream (S-1, S-2)', async () => {
    // No re-emission during this test: each event is in the stream exactly once.
    await start({ settings: { resubmitAfterMs: 60_000 } });
    const roundId = await h.engine.openRound();
    const players = Array.from({ length: 12 }, (_unused, index) => `player-order-${String(index)}`);
    for (const player of players) h.wallet.ledger.setBalance(player, 5_000);
    const replica = h.newService({ events: stream.sink });
    const answers = await Promise.all(players.map((playerId, index) => (index % 2 === 0 ? h.service : replica).placeBet(h.placeRequest(roundId, { playerId }))));
    expect(answers.every((answer) => answer.outcome === 'ACCEPTED')).toBe(true);

    // Every event the reader took from the stream found its bet marked, debited, in the database.
    expect(sightings).toHaveLength(12);
    for (const sighting of sightings) expect(sighting).toMatchObject({ marked: true, debit: 'SUCCEEDED' });
    const written = await streamEntries();
    expect(written.map((event) => event.type)).toEqual(Array.from({ length: 12 }, () => 'bets.bet_placed'));
    expect(new Set(written.map(eventIdOf)).size).toBe(12);
    // And the other way round: no bet is marked without a successful debit.
    const { rows } = await h.pool.query(`SELECT 1 FROM bets b WHERE b.submitted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM wallet_tx w WHERE w.bet_id = b.id AND w.type = 'DEBIT' AND w.status = 'SUCCEEDED')`);
    expect(rows).toEqual([]);
  });

  describe('service stopped between the write to the database and the event (S-4)', () => {
    /** A bet marked "submitted" whose event never reached the stream, and a service that is gone. */
    const stopBetweenTheTwoWrites = async () => {
      await start({ settings: { answerTimeoutMs: 300 }, background: false });
      const roundId = await h.engine.openRound();
      stream.stopWrites();
      const request = h.placeRequest(roundId);
      await expect(h.service.placeBet(request)).rejects.toMatchObject({ name: 'OutcomeUnknownError' });
      await h.service.stop();
      const betId = await onlyBetId();
      // Database: debited and marked. Stream: nothing. The engine never saw the bet.
      expect(await bet(betId)).toEqual({ status: 'PENDING', status_trigger: null, submitted: true });
      expect(await txStatus(betId, 'DEBIT')).toBe('SUCCEEDED');
      expect(await streamEntries()).toEqual([]);
      expect(h.engine.written).toEqual([]);
      expect(h.balanceOf()).toBe(99_000);
      return { roundId, request, betId };
    };

    const restart = () => {
      const restarted = h.newService({ events: redisStream(h.engine) });
      h.deliverEngineEventsTo(restarted);
      return restarted;
    };

    it('restart while betting is open: the event is written, the bet plays, the replayed request is accepted, one debit', async () => {
      const { request, betId, roundId } = await stopBetweenTheTwoWrites();
      const restarted = restart();
      await restarted.recover();

      expect(await streamEntries()).toMatchObject([{ type: 'bets.bet_placed', eventId: deriveEventId('bets.bet_placed', roundId, betId), betId }]);
      expect(sightings).toEqual([{ betId, status: 'PENDING', marked: true, debit: 'SUCCEEDED' }]);
      expect(await bet(betId)).toMatchObject({ status: 'ACTIVE', status_trigger: 'ENGINE_REGISTERED' });
      expect(await restarted.placeBet(request)).toMatchObject({ outcome: 'ACCEPTED', bet: { betId, status: 'ACTIVE' } });
      expect(h.engine.registeredBets()).toEqual([betId]);
      expect(movements(betId)).toEqual(['DEBIT']);
      expect(h.walletRequests('debit', deriveTxId(betId, 'DEBIT'))).toBe(1);
      expect(h.balanceOf()).toBe(99_000);
      // The engine closes with the bet in its registry: the two counts agree.
      await h.engine.startRound();
      expect(h.alerts).toEqual([]);
    });

    it('restart after betting closed: the event is still written, the engine refuses the bet, CANCELLED, balance restored', async () => {
      const { request, betId } = await stopBetweenTheTwoWrites();
      // The engine starts the round while the service is down; the event is applied at the restart.
      const restarted = restart();
      await h.engine.startRound();
      // O-6: the start leaves a submitted bet alone, the answer of the engine decides.
      expect(await bet(betId)).toEqual({ status: 'PENDING', status_trigger: null, submitted: true });
      expect(owesBetPlacedEvent(orderingStateOf({ status: 'PENDING', submitted: true }))).toBe(true);

      await restarted.recover();
      expect(await streamEntries()).toMatchObject([{ type: 'bets.bet_placed', betId }]);
      expect(engineAnswers(betId)).toEqual(['engine.bet_refused']);
      expect(await bet(betId)).toMatchObject({ status: 'CANCELLED', status_trigger: 'ENGINE_REFUSED' });
      await eventually(() => txStatus(betId, 'ROLLBACK'), (status) => status === 'SUCCEEDED');
      expect(movements(betId)).toEqual(['DEBIT', 'ROLLBACK']);
      expect(h.balanceOf()).toBe(100_000);
      expect(await restarted.placeBet(request)).toMatchObject({ outcome: 'REJECTED', code: 'BETTING_CLOSED', betId });
      expect(h.engine.registeredBets()).toEqual([]);
      // A bet that left the state "owes its event" is never emitted again.
      expect(await restarted.resubmitOwedBets(0)).toEqual([]);
      expect(await streamEntries()).toHaveLength(1);
      expect(h.alerts).toEqual([]);
    });

    it('service stopped right after the debit was applied, before anything was recorded: the restart replays the same txId and the bet plays on ONE debit', async () => {
      const roundId = await (await start({ background: false })).engine.openRound();
      // The first life of the service dies while it reads the answer of the wallet.
      const dying: WalletClient = {
        ...h.walletClient,
        debit: async (request) => {
          await h.walletClient.debit(request);
          throw new Error('process killed after the debit (simulated)');
        },
      };
      const firstLife = h.newService({ wallet: dying, events: stream.sink, settings: { answerTimeoutMs: 200 } });
      const request = h.placeRequest(roundId);
      await expect(firstLife.placeBet(request)).rejects.toMatchObject({ name: 'OutcomeUnknownError' });
      await firstLife.stop();
      const betId = await onlyBetId();
      expect(await bet(betId)).toEqual({ status: 'PENDING', status_trigger: null, submitted: false });
      expect(await txStatus(betId, 'DEBIT')).toBe('PENDING');
      expect(movements(betId)).toEqual(['DEBIT']);

      await h.service.recover();
      expect(await h.service.placeBet(request)).toMatchObject({ outcome: 'ACCEPTED', bet: { betId, status: 'ACTIVE' } });
      expect(movements(betId)).toEqual(['DEBIT']);
      expect(h.walletRequests('debit', deriveTxId(betId, 'DEBIT'))).toBe(2);
      expect(h.balanceOf()).toBe(99_000);
      expect(sightings).toEqual([{ betId, status: 'PENDING', marked: true, debit: 'SUCCEEDED' }]);
    });
  });

  describe('re-emission while the engine has not answered (S-4, S-5, S-7)', () => {
    it('writes the event again every resubmitAfterMs, with the same eventId; the engine answers once and the bet becomes ACTIVE once', async () => {
      await start();
      const roundId = await h.engine.openRound();
      stream.pauseReader();
      const pending = h.service.placeBet(h.placeRequest(roundId));
      const betId = await onlyBetId();
      const entries = await eventually(streamEntries, (events) => events.length >= 3);
      expect(new Set(entries.map(eventIdOf))).toEqual(new Set([deriveEventId('bets.bet_placed', roundId, betId)]));
      // Spaced: not one write per turn of the background loop.
      const lastSent = async () => Number((await h.pool.query<{ ms: string }>(`SELECT extract(epoch FROM submission_last_sent_at - submitted_at) * 1000 AS ms FROM bets WHERE id = $1`, [betId])).rows[0]?.ms);
      expect(await lastSent()).toBeGreaterThanOrEqual(TEST_SETTINGS.resubmitAfterMs);

      await stream.resumeReader();
      expect(await pending).toMatchObject({ outcome: 'ACCEPTED', bet: { betId } });
      expect(engineAnswers(betId)).toEqual(['engine.bet_registered']);
      expect(h.engine.written.length).toBeGreaterThanOrEqual(3);
      // Answered: never emitted again.
      const count = (await streamEntries()).length;
      await pause(TEST_SETTINGS.resubmitAfterMs * 2);
      expect(await streamEntries()).toHaveLength(count);
      expect(movements(betId)).toEqual(['DEBIT']);
    });

    it('raises BET_SUBMISSION_UNANSWERED once when a submitted bet stays without an answer beyond the threshold (S-7)', async () => {
      await start({ settings: { answerTimeoutMs: 200 } });
      const roundId = await h.engine.openRound();
      stream.pauseReader();
      const request = h.placeRequest(roundId);
      await expect(h.service.placeBet(request)).rejects.toMatchObject({ name: 'OutcomeUnknownError' });
      const betId = await onlyBetId();
      expect(h.alerts).toEqual([]);
      await eventually(() => h.alerts, (alerts) => alerts.length >= 1);
      await pause(TEST_SETTINGS.backgroundIntervalMs * 4);
      expect(h.alerts).toMatchObject([{ code: 'BET_SUBMISSION_UNANSWERED', context: { betId, roundId } }]);
      expect(h.alerts[0]?.context['waitingMs']).toBeGreaterThanOrEqual(TEST_SETTINGS.submissionUnansweredAlertMs);

      // The engine is alive after all: it answers, and the replayed request gets the answer.
      await stream.resumeReader();
      expect(await h.service.placeBet(request)).toMatchObject({ outcome: 'ACCEPTED', bet: { betId } });
    });

    it('a bet submitted but read by the engine after the start: the start leaves it alone (O-6), the engine refuses it, CANCELLED and refunded', async () => {
      await start();
      const roundId = await h.engine.openRound();
      stream.pauseReader();
      const pending = h.service.placeBet(h.placeRequest(roundId));
      const betId = await onlyBetId();
      await eventually(streamEntries, (events) => events.length >= 1);
      await h.engine.startRound();
      expect(await bet(betId)).toEqual({ status: 'PENDING', status_trigger: null, submitted: true });
      expect(await txStatus(betId, 'ROLLBACK')).toBeNull();

      await stream.resumeReader();
      expect(await pending).toMatchObject({ outcome: 'REJECTED', code: 'BETTING_CLOSED', betId });
      expect(await bet(betId)).toMatchObject({ status: 'CANCELLED', status_trigger: 'ENGINE_REFUSED' });
      await eventually(() => txStatus(betId, 'ROLLBACK'), (status) => status === 'SUCCEEDED');
      expect(engineAnswers(betId)).toEqual(['engine.bet_refused']);
      expect(movements(betId)).toEqual(['DEBIT', 'ROLLBACK']);
      expect(h.balanceOf()).toBe(100_000);
      expect(h.alerts).toEqual([]);
    });
  });

  describe('cancellation (ARCHITECTURE §8.3, D-062)', () => {
    const accepted = async () => {
      const roundId = await h.engine.openRound();
      const response = await h.service.placeBet(h.placeRequest(roundId));
      if (response.outcome !== 'ACCEPTED') throw new Error('the bet should have been accepted');
      return { roundId, betId: response.bet.betId };
    };

    it('at the very end of the window, read by the engine AFTER the close: refused BETTING_CLOSED, the bet plays, no rollback', async () => {
      await start();
      const { betId } = await accepted();
      stream.pauseReader();
      const cancelling = h.service.cancelBet({ playerId: TEST_PLAYER, betId });
      await eventually(streamEntries, (events) => events.some((event) => event.type === 'bets.cancel_requested'));
      // The engine closes betting on its own clock before it reads the cancellation.
      await h.engine.startRound();
      await stream.resumeReader();

      expect(await cancelling).toEqual({ outcome: 'REJECTED', code: 'BETTING_CLOSED' });
      expect(engineAnswers(betId)).toEqual(['engine.bet_registered', 'engine.cancel_refused']);
      expect(await bet(betId)).toMatchObject({ status: 'ACTIVE' });
      expect(await txStatus(betId, 'ROLLBACK')).toBeNull();
      expect(movements(betId)).toEqual(['DEBIT']);
      expect(h.balanceOf()).toBe(99_000);
      expect(h.engine.registeredBets()).toEqual([betId]);
      // Replay after the close: answered from the state of the round, the engine is not asked again.
      expect(await h.service.cancelBet({ playerId: TEST_PLAYER, betId })).toEqual({ outcome: 'REJECTED', code: 'BETTING_CLOSED' });
      expect((await streamEntries()).filter((event) => event.type === 'bets.cancel_requested')).toHaveLength(1);
      expect(h.alerts).toEqual([]);
    });

    it('at the very end of the window, read by the engine BEFORE the close: cancelled, refunded once, and the start counts no bet', async () => {
      await start();
      const { betId } = await accepted();
      stream.pauseReader();
      const cancelling = h.service.cancelBet({ playerId: TEST_PLAYER, betId });
      const replayed = h.service.cancelBet({ playerId: TEST_PLAYER, betId });
      await eventually(streamEntries, (events) => events.filter((event) => event.type === 'bets.cancel_requested').length === 2);
      // The engine reads the cancellation (twice: the player clicked twice), then closes betting.
      await stream.resumeReader();
      await h.engine.startRound();

      const answer = { outcome: 'ACCEPTED', bet: { betId, status: 'CANCELLED' } };
      expect(await cancelling).toMatchObject(answer);
      expect(await replayed).toMatchObject(answer);
      expect(await bet(betId)).toMatchObject({ status: 'CANCELLED', status_trigger: 'PLAYER_CANCELLED' });
      await eventually(() => txStatus(betId, 'ROLLBACK'), (status) => status === 'SUCCEEDED');
      expect(movements(betId)).toEqual(['DEBIT', 'ROLLBACK']);
      expect(h.walletRequests('rollback', deriveTxId(betId, 'ROLLBACK'))).toBe(1);
      expect(h.balanceOf()).toBe(100_000);
      expect(h.engine.registeredBets()).toEqual([]);
      // No REGISTERED_BET_COUNT_MISMATCH: the engine and the database agree on zero bet.
      expect(h.alerts).toEqual([]);
      // After the close a replay still answers ACCEPTED (D-062), without any new event or rollback.
      expect(await h.service.cancelBet({ playerId: TEST_PLAYER, betId })).toMatchObject(answer);
      expect(h.walletRequests('rollback', deriveTxId(betId, 'ROLLBACK'))).toBe(1);
    });

    it('refuses to cancel an unknown bet, the bet of another player, a bet that is not ACTIVE, and any bet once betting is closed', async () => {
      await start();
      const { betId, roundId } = await accepted();
      expect(await h.service.cancelBet({ playerId: TEST_PLAYER, betId: 'no-such-bet' })).toEqual({ outcome: 'REJECTED', code: 'BET_NOT_FOUND' });
      expect(await h.service.cancelBet({ playerId: 'player-2002', betId })).toEqual({ outcome: 'REJECTED', code: 'BET_NOT_FOUND' });

      // A bet refused by the wallet is CANCELLED for another reason than the player: BET_NOT_ACTIVE (D-062).
      h.wallet.ledger.setBalance('player-poor', 10);
      const refused = await h.service.placeBet(h.placeRequest(roundId, { playerId: 'player-poor' }));
      const refusedBetId = refused.outcome === 'REJECTED' ? (refused.betId ?? '') : '';
      expect(await h.service.cancelBet({ playerId: 'player-poor', betId: refusedBetId })).toEqual({ outcome: 'REJECTED', code: 'BET_NOT_ACTIVE' });

      // A bet still PENDING (the engine has not registered it): not cancellable yet.
      stream.pauseReader();
      const pending = h.service.placeBet(h.placeRequest(roundId, { slot: 2 }));
      const pendingBetId = (await eventually(async () => (await h.pool.query<{ id: string }>(`SELECT id FROM bets WHERE slot = 2`)).rows, (rows) => rows.length === 1))[0]?.id ?? '';
      expect(await h.service.cancelBet({ playerId: TEST_PLAYER, betId: pendingBetId })).toEqual({ outcome: 'REJECTED', code: 'BET_NOT_ACTIVE' });
      await stream.resumeReader();
      await pending;

      const cancelRequests = async () => (await streamEntries()).filter((event) => event.type === 'bets.cancel_requested').length;
      expect(await cancelRequests()).toBe(0);
      await h.engine.startRound();
      expect(await h.service.cancelBet({ playerId: TEST_PLAYER, betId })).toEqual({ outcome: 'REJECTED', code: 'BETTING_CLOSED' });
      expect(await cancelRequests()).toBe(0);
      // The only rollback sent is the safety rollback of the bet the wallet refused (D-076): no cancellation produced one.
      expect(h.wallet.receivedRequests().filter((request) => request.call === 'rollback').map((request) => request.txId)).toEqual([`${refusedBetId}:rollback`]);
    });
  });
});
