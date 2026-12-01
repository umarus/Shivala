import type { EngineEvent } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import type { BetsHarness } from './testing/harness.js';
import { startBetsHarness } from './testing/harness.js';

// Integration (CONVENTIONS §8) — EC-54. The engine announces a round to the players in the same
// write as `engine.round_opened`; the bets service knows the round only once it has read and
// applied that event. Here the event is WRITTEN (it waits in the "stream") and not yet applied
// when the bet arrives: the situation of the fastest clients, at every round.

describe('a bet placed the instant its round is announced (EC-54)', () => {
  let h: BetsHarness;
  /** Engine events written and not yet read by the bets service, in order. */
  let stream: EngineEvent[];
  let drains: number;

  const start = async (unknownRoundWaitMs: number, background = true) => {
    stream = [];
    drains = 0;
    h = await startBetsHarness({
      background,
      settings: { unknownRoundWaitMs },
      engineDeliver: (event) => Promise.resolve(void stream.push(event)),
      service: {
        // What the reader of the stream does when asked: applies everything that can be read now.
        drainEngineEvents: async () => {
          drains += 1;
          for (let event = stream.shift(); event !== undefined; event = stream.shift()) await h.service.applyEngineEvent(event);
        },
      },
    });
  };
  afterEach(async () => {
    await h.close();
  });
  const roundCount = async () => Number((await h.pool.query<{ n: string }>(`SELECT count(*) AS n FROM rounds`)).rows[0]?.n);

  it('is accepted: the service reads the engine events it has not applied yet instead of refusing ROUND_NOT_FOUND', async () => {
    await start(400);
    const roundId = await h.engine.openRound();
    // The round is announced, its event is written, the service has not applied it.
    expect(stream.map((event) => event.type)).toEqual(['engine.round_opened']);
    expect(await roundCount()).toBe(0);
    const request = h.placeRequest(roundId);
    const answer = await h.service.placeBet(request);
    expect(answer).toMatchObject({ outcome: 'ACCEPTED', bet: { roundId, status: 'ACTIVE', amount: 1_000 } });
    expect(h.balanceOf()).toBe(99_000);
    // REPLAY of the same request: the same bet, no second debit.
    expect(await h.service.placeBet(request)).toMatchObject({ outcome: 'ACCEPTED', bet: { status: 'ACTIVE' } });
    expect(h.wallet.ledger.movements().map((movement) => movement.type)).toEqual(['DEBIT']);
    expect((await h.pool.query(`SELECT 1 FROM bets`)).rowCount).toBe(1);
  });

  it('without the wait (unknownRoundWaitMs = 0) the same bet is refused ROUND_NOT_FOUND, nothing is recorded or debited, and the replay is accepted', async () => {
    // The background loop is not started yet: it reads the stream too, and would win the race this test is about.
    await start(0, false);
    const roundId = await h.engine.openRound();
    const request = h.placeRequest(roundId);
    expect(await h.service.placeBet(request)).toEqual({ outcome: 'REJECTED', code: 'ROUND_NOT_FOUND', betId: null, balance: null });
    expect((await h.pool.query(`SELECT 1 FROM bets`)).rowCount).toBe(0);
    expect(h.wallet.receivedRequests()).toEqual([]);
    // The background loop applies the event a moment later; the same request then passes.
    h.service.start();
    await h.service.resubmitOwedBets();
    expect(await h.service.placeBet(request)).toMatchObject({ outcome: 'ACCEPTED' });
  });

  it('a round that does not exist is still refused ROUND_NOT_FOUND, after a bounded wait, without any record or debit', async () => {
    await start(120);
    await h.engine.openRound();
    const startedAt = performance.now();
    expect(await h.service.placeBet(h.placeRequest('no-such-round'))).toEqual({ outcome: 'REJECTED', code: 'ROUND_NOT_FOUND', betId: null, balance: null });
    const waitedMs = performance.now() - startedAt;
    expect(waitedMs).toBeGreaterThanOrEqual(100);
    expect(waitedMs).toBeLessThan(3_000);
    expect(drains).toBeGreaterThan(0);
    expect((await h.pool.query(`SELECT 1 FROM bets`)).rowCount).toBe(0);
    expect(h.wallet.receivedRequests()).toEqual([]);
  });
});
