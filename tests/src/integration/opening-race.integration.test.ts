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
/**
 * J6 (Seydou, EC-55): the betting phase was 700 ms (650 ms of intake with the guard of 50 ms).
 * Under the load of the shared machine (2 processors, load 4 to 13, four agents), the FIRST bet
 * of a series — the first database connection, the first wallet call, code not yet compiled —
 * could take longer than that and came back `BETTING_CLOSED` (refused for lateness, which no
 * replay cures), so the facts test failed for a reason that is not its subject. The race of
 * EC-54 is at the OPENING of the phase (the announcement against the bets service applying
 * `engine.round_opened`): its length does not change it. 1 500 ms, and one bet to warm the path
 * up before the counted series (below). The refusal for lateness is still reported, never
 * accepted by the assertions: it would be a failure, with the time the bet took.
 */
const CONFIG = Object.freeze({ ...FAST_CONFIG, bettingDurationMs: 1_500, crashedDurationMs: 40, maxMultiplierCents: 300 });
const ROUNDS = 12;
/** The flood measures (J3-S0, EC-57) keep the phase of 700 ms they were measured with. */
const FLOOD_CONFIG = Object.freeze({ ...CONFIG, bettingDurationMs: 700 });

describe('J2-S1 — a bet placed the instant a round is announced (EC-54)', () => {
  let bench: Bench | null = null;

  afterEach(async () => {
    await bench?.close();
    bench = null;
  });

  async function fastBets(): Promise<{ warmFirst: string; first: string[]; replayed: string[]; balance: number | null; staked: number; firstMs: number[] }> {
    bench = await startBench({ config: CONFIG, players: { [PLAYER]: 1_000_000 }, clock: 'REAL', chainLabel: 'opening-race', chainLength: 64 });
    const b = bench;
    const first: string[] = [];
    const firstMs: number[] = [];
    const replayed: string[] = [];
    let staked = 0;
    const code = (answer: PlaceBetResponse): string => (answer.outcome === 'ACCEPTED' ? 'ACCEPTED' : answer.code);
    const announcedRound = async (index: number): Promise<string> => {
      // The broadcast as a gateway receives it.
      for (;;) {
        const seen = b.tap.broadcast.filter((entry) => entry.message.type === 'round.betting')[index];
        if (seen?.message.type === 'round.betting') return seen.message.roundId;
        await pause(1);
      }
    };
    // Warm-up (J6): one bet of slot 2 on the first round, sent as it is announced, then replayed
    // past ROUND_NOT_FOUND; the counted series starts at round 1, on a path already taken once.
    // Its FIRST answer still counts for EC-54 (the very first round is where the bets service
    // starts reading the engine): never ROUND_NOT_FOUND. It alone may be refused for lateness.
    // Its stake counts in the balance check.
    const warmUp = { requestId: 'warm-up', playerId: PLAYER, roundId: await announcedRound(0), slot: 2 as const, amount: 500, autoCashoutCents: null };
    const warmSentAt = performance.now();
    let warm = await b.bets.placeBet(warmUp);
    const warmFirst = `${code(warm)} in ${String(Math.round(performance.now() - warmSentAt))} ms`;
    for (let attempt = 0; attempt < 100 && warm.outcome === 'REJECTED' && warm.code === 'ROUND_NOT_FOUND'; attempt += 1) {
      await pause(10);
      warm = await b.bets.placeBet(warmUp);
    }
    if (warm.outcome === 'ACCEPTED') staked += 500;
    for (let index = 0; index < ROUNDS; index += 1) {
      const announced = await announcedRound(index + 1);
      const request = { requestId: `fast-${String(index)}`, playerId: PLAYER, roundId: announced, slot: 1 as const, amount: 500, autoCashoutCents: null };
      const sentAt = performance.now();
      const answer = await b.bets.placeBet(request);
      firstMs.push(Math.round(performance.now() - sentAt));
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
    await b.until('the last round settles', () => b.tap.events('engine.round_settled').length >= ROUNDS + 1, 30_000);
    await b.noPendingMovement();
    return { warmFirst, first, replayed, balance: b.wallet.ledger.balanceOf(PLAYER), staked, firstMs };
  }

  it('the facts: the refusal moves no money and is not final — the same request replayed a few milliseconds later is accepted', async () => {
    const { warmFirst, first, replayed, balance, staked, firstMs } = await fastBets();
    const facts = JSON.stringify({ warmFirst, first, firstMs, replayed, balance, staked });
    process.stderr.write(`[J2-S1 EC-54] ${facts}\n`);
    expect(first.every((answer) => answer === 'ACCEPTED' || answer === 'ROUND_NOT_FOUND'), facts).toBe(true);
    expect(replayed, facts).toEqual(Array.from({ length: ROUNDS }, () => 'ACCEPTED'));
    // Every bet of this player is lost or cashed by nobody: at most its stakes are gone.
    expect(balance).toBeGreaterThanOrEqual(1_000_000 - staked);
  }, QUIET_SERVER_WAIT_MS + 60_000);

  it('EC-54 CLOSED (J2-M5) — a bet placed as soon as `round.betting` is received is never refused ROUND_NOT_FOUND', async () => {
    // J3-S0: flipped from `it.fails` by the coordinator, body unchanged; confirmed for ONE
    // bets service in the process of the caller, 12 rounds. The measure by WebSocket over
    // 1 000 rounds (D-083) stays to be done in J3-S1, and the load in J5-S4.
    const { warmFirst, first, firstMs } = await fastBets();
    expect(first.filter((answer) => answer === 'ROUND_NOT_FOUND'), JSON.stringify({ warmFirst, first, firstMs })).toEqual([]);
    expect(warmFirst.startsWith('ROUND_NOT_FOUND'), warmFirst).toBe(false);
  }, QUIET_SERVER_WAIT_MS + 60_000);

  /** One round announced; `count` bets on rounds that never existed are sent at once, and one real bet with them. */
  async function flood(label: string, count: number): Promise<{ aloneMs: number; real: string; realMs: number; floodMs: number; bogus: string[]; bets: number; debits: number[]; rollbacks: number[]; balance: number | null }> {
    bench = await startBench({ config: FLOOD_CONFIG, players: { [PLAYER]: 1_000_000 }, clock: 'REAL', chainLabel: `opening-race-${label}`, chainLength: 64 });
    const b = bench;
    const code = (answer: PlaceBetResponse): string => (answer.outcome === 'ACCEPTED' ? 'ACCEPTED' : answer.code);
    const bogus = (index: number): Promise<PlaceBetResponse> =>
      b.bets.placeBet({ requestId: `bogus-${String(index)}`, playerId: PLAYER, roundId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, slot: 1, amount: 500, autoCashoutCents: null });
    const startedAt = performance.now();
    const alone = await bogus(0);
    const aloneMs = performance.now() - startedAt;
    expect(alone).toMatchObject({ outcome: 'REJECTED', code: 'ROUND_NOT_FOUND' });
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
    const sent = Array.from({ length: count }, (_, index) => bogus(index + 1));
    const real = await b.bets.placeBet({ requestId: 'real-in-flood', playerId: PLAYER, roundId: announced, slot: 1, amount: 500, autoCashoutCents: null });
    const realMs = performance.now() - floodAt;
    const answers = await Promise.all(sent);
    const floodMs = performance.now() - floodAt;
    await b.until('the round of the real bet settles', () => b.tap.events('engine.round_settled').some((event) => event.roundId === announced), 30_000);
    await b.noPendingMovement();
    const rows = await b.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM bets`);
    const movements = b.wallet.ledger.movements();
    return {
      aloneMs: Math.round(aloneMs),
      real: code(real),
      realMs: Math.round(realMs),
      floodMs: Math.round(floodMs),
      bogus: [...new Set(answers.map(code))],
      bets: rows.rows[0]?.n ?? -1,
      debits: movements.filter((movement) => movement.type === 'DEBIT').map((movement) => movement.amount),
      rollbacks: movements.filter((movement) => movement.type === 'ROLLBACK').map((movement) => movement.amount),
      balance: b.wallet.ledger.balanceOf(PLAYER),
    };
  }

  it('J3-S0 — what the wait of D-083 costs: a bet for a round that never existed is refused ROUND_NOT_FOUND after the wait, nothing recorded nor debited for it; 150 of them at once move no money either', async () => {
    const facts = await flood('flood-150', 150);
    process.stderr.write(`[J3-S0 EC-54 flood 150] ${JSON.stringify(facts)}\n`);
    // The refusal comes after the wait (400 ms by default), not at once: the price of EC-54.
    expect(facts.aloneMs).toBeGreaterThanOrEqual(350);
    expect(facts.aloneMs).toBeLessThan(5_000);
    expect(facts.bogus).toEqual(['ROUND_NOT_FOUND']);
    // Only the real bet exists. On a loaded machine it may itself be refused (EC-57, below): then
    // whatever was debited for it came back. Never a debit for an unknown round.
    expect(facts.bets).toBeLessThanOrEqual(1);
    expect(facts.debits.length).toBeLessThanOrEqual(1);
    if (facts.real !== 'ACCEPTED') {
      expect(facts.rollbacks).toEqual(facts.debits);
      expect(facts.balance).toBe(1_000_000);
    }
  }, QUIET_SERVER_WAIT_MS + 60_000);

  it.fails('EC-57 — bets on rounds that do not exist should not slow a real bet down: with 1 000 of them sent at once, the real bet placed as the round is announced should still be accepted within 250 ms; it takes about 700 ms, or is refused WALLET_UNAVAILABLE', async () => {
    // Each bet on an unknown round keeps the service busy for the whole wait of D-083: it drains
    // the engine events and reads the database again at every poll. Measured alone on this
    // machine (2 processors, pool of 4 connections, poll of 10 ms): the real bet is answered in
    // 136 to 254 ms with 150, 585 to 729 ms with 400, 676 ms or REFUSED with 800 to 1 000 — its
    // debit is then no longer attempted before the betting phase (700 ms here) closes; refused
    // twice out of two with 150 only when the whole suite runs beside it. No money is lost
    // (asserted below); a player is delayed, then refused a valid bet, by other people's requests.
    // Owner: Mariam (J3-M1: wait on the event, not by polling; bound the waiters), Yao (J3-Y1: the
    // gateway refuses a bet on a round it did not announce, before the bets service is called).
    const facts = await flood('flood-1000', 1_000);
    process.stderr.write(`[J3-S0 EC-57 flood 1000] ${JSON.stringify(facts)}\n`);
    // Money first, whatever the answer: this part holds, and must keep holding.
    if (facts.real !== 'ACCEPTED' && (JSON.stringify(facts.rollbacks) !== JSON.stringify(facts.debits) || facts.balance !== 1_000_000)) {
      throw new Error(`EC-57 is worse than recorded: money moved for a refused bet: ${JSON.stringify(facts)}`);
    }
    expect(facts.real).toBe('ACCEPTED');
    expect(facts.realMs).toBeLessThan(250);
  }, QUIET_SERVER_WAIT_MS + 120_000);
});
