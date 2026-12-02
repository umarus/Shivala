import { performance } from 'node:perf_hooks';

import type { PlaceBetResponse } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { QUIET_SERVER_WAIT_MS, FAST_CONFIG, pause, startBench } from './bench.js';
import type { Bench } from './bench.js';

/**
 * J2-S1 — EC-54 (found while writing the kill tests). The engine announces a round to the
 * players (`round.betting`, broadcast) in the same write as `engine.round_opened`; the bets
 * service only knows the round once it has READ and applied that event. A bet sent in between
 * — by the fastest clients, at every round — is refused `ROUND_NOT_FOUND`.
 *
 * No money is at stake (nothing is debited, and the same request replayed a moment later is
 * accepted), but a player is refused a valid bet on a round the server has just announced.
 */

const PLAYER = 's1-fast-player';
const CONFIG = Object.freeze({ ...FAST_CONFIG, bettingDurationMs: 700, crashedDurationMs: 40, maxMultiplierCents: 300 });
const ROUNDS = 12;

describe('J2-S1 — a bet placed the instant a round is announced (EC-54)', () => {
  let bench: Bench | null = null;

  afterEach(async () => {
    await bench?.close();
    bench = null;
  });

  async function fastBets(): Promise<{ first: string[]; replayed: string[]; balance: number | null; staked: number }> {
    bench = await startBench({ config: CONFIG, players: { [PLAYER]: 1_000_000 }, clock: 'REAL', chainLabel: 'opening-race', chainLength: 64 });
    const b = bench;
    const first: string[] = [];
    const replayed: string[] = [];
    let staked = 0;
    const code = (answer: PlaceBetResponse): string => (answer.outcome === 'ACCEPTED' ? 'ACCEPTED' : answer.code);
    for (let index = 0; index < ROUNDS; index += 1) {
      // The broadcast as a gateway receives it.
      let announced: string | undefined;
      while (announced === undefined) {
        const seen = b.tap.broadcast.filter((entry) => entry.message.type === 'round.betting')[index];
        announced = seen?.message.type === 'round.betting' ? seen.message.roundId : undefined;
        if (announced === undefined) {
          await pause(1);
        }
      }
      const request = { requestId: `fast-${String(index)}`, playerId: PLAYER, roundId: announced, slot: 1 as const, amount: 500, autoCashoutCents: null };
      const answer = await b.bets.placeBet(request);
      first.push(code(answer));
      // The very same request, replayed every 10 ms until the bets service knows the round.
      let again = answer;
      for (let attempt = 0; attempt < 40 && again.outcome === 'REJECTED' && again.code === 'ROUND_NOT_FOUND'; attempt += 1) {
        await pause(10);
        again = await b.bets.placeBet(request);
      }
      replayed.push(code(again));
      if (again.outcome === 'ACCEPTED') {
        staked += 500;
      }
    }
    await b.until('the last round settles', () => b.tap.events('engine.round_settled').length >= ROUNDS, 30_000);
    await b.noPendingMovement();
    return { first, replayed, balance: b.wallet.ledger.balanceOf(PLAYER), staked };
  }

  it('the facts: the refusal moves no money and is not final — the same request replayed a few milliseconds later is accepted', async () => {
    const { first, replayed, balance, staked } = await fastBets();
    process.stderr.write(`[J2-S1 EC-54] ${JSON.stringify({ first, replayed, balance, staked })}\n`);
    expect(first.every((answer) => answer === 'ACCEPTED' || answer === 'ROUND_NOT_FOUND')).toBe(true);
    expect(replayed).toEqual(Array.from({ length: ROUNDS }, () => 'ACCEPTED'));
    // Every bet of this player is lost or cashed by nobody: at most its stakes are gone.
    expect(balance).toBeGreaterThanOrEqual(1_000_000 - staked);
  }, QUIET_SERVER_WAIT_MS + 60_000);

  it('EC-54 CLOSED (J2-M5) — a bet placed as soon as `round.betting` is received is never refused ROUND_NOT_FOUND', async () => {
    // J3-S0: flipped from `it.fails` by the coordinator, body unchanged; confirmed for ONE
    // bets service in the process of the caller, 12 rounds. The measure by WebSocket over
    // 1 000 rounds (D-083) stays to be done in J3-S1, and the load in J5-S4.
    const { first } = await fastBets();
    expect(first.filter((answer) => answer === 'ROUND_NOT_FOUND')).toEqual([]);
  }, QUIET_SERVER_WAIT_MS + 60_000);

  it('J3-S0 — what the wait of D-083 costs: a bet for a round that never existed is refused ROUND_NOT_FOUND after the wait, nothing recorded nor debited; and 150 such requests at once do not make a real bet miss its round', async () => {
    bench = await startBench({ config: CONFIG, players: { [PLAYER]: 1_000_000 }, clock: 'REAL', chainLabel: 'opening-race-flood', chainLength: 64 });
    const b = bench;
    const bogus = (index: number): Promise<PlaceBetResponse> =>
      b.bets.placeBet({ requestId: `bogus-${String(index)}`, playerId: PLAYER, roundId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, slot: 1, amount: 500, autoCashoutCents: null });
    const startedAt = performance.now();
    const alone = await bogus(0);
    const aloneMs = performance.now() - startedAt;
    expect(alone).toMatchObject({ outcome: 'REJECTED', code: 'ROUND_NOT_FOUND' });
    // The refusal comes after the wait (400 ms by default), not at once: the price of EC-54.
    expect(aloneMs).toBeGreaterThanOrEqual(350);
    expect(aloneMs).toBeLessThan(3_000);

    // A flood of unknown rounds sent the instant a round is announced, and one real bet with it.
    const before = b.tap.broadcast.filter((entry) => entry.message.type === 'round.betting').length;
    let announced: string | undefined;
    while (announced === undefined) {
      const seen = b.tap.broadcast.filter((entry) => entry.message.type === 'round.betting')[before];
      announced = seen?.message.type === 'round.betting' ? seen.message.roundId : undefined;
      if (announced === undefined) {
        await pause(1);
      }
    }
    const floodAt = performance.now();
    const flood = Array.from({ length: 150 }, (_, index) => bogus(index + 1));
    const real = await b.bets.placeBet({ requestId: 'real-in-flood', playerId: PLAYER, roundId: announced, slot: 1, amount: 500, autoCashoutCents: null });
    const realMs = performance.now() - floodAt;
    const answers = await Promise.all(flood);
    const floodMs = performance.now() - floodAt;
    process.stderr.write(`[J3-S0 EC-54 flood] ${JSON.stringify({ aloneMs: Math.round(aloneMs), real: real.outcome === 'ACCEPTED' ? 'ACCEPTED' : real.code, realMs: Math.round(realMs), floodMs: Math.round(floodMs), flood: answers.length })}\n`);
    expect(answers.every((answer) => answer.outcome === 'REJECTED' && answer.code === 'ROUND_NOT_FOUND')).toBe(true);
    expect(real.outcome === 'ACCEPTED' ? 'ACCEPTED' : real.code).toBe('ACCEPTED');
    // Nothing of the unknown rounds was recorded or debited: one bet, one debit.
    const rows = await b.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM bets`);
    expect(rows.rows[0]?.n).toBe(1);
    expect(b.wallet.ledger.movements().filter((movement) => movement.type === 'DEBIT')).toHaveLength(1);
  }, QUIET_SERVER_WAIT_MS + 60_000);
});
