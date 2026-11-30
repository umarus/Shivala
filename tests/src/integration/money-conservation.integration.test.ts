import { afterEach, describe, expect, it } from 'vitest';

import { createTestPrng } from '../fairness/prng.js';
import { FAST_CONFIG, forcedCentsOf, movementRuleViolations, movementsByBet, startBench, walletTotals } from './bench.js';
import type { Bench } from './bench.js';
import { Player } from './play.js';
import type { ModelBet } from './play.js';

/**
 * J2-S1 (a), (b) — conservation of money on the REAL engine and the REAL bets service, through
 * Redis, PostgreSQL and the simulated wallet, over many random rounds on a manual clock.
 *
 * The tester keeps its own books (`play.ts`): what each player staked and what each bet must be
 * worth according to the REVEALED seed and the tester's oracle. Those books are compared, to
 * the franc, with the balances of the simulated wallet, and bet by bet with the database and
 * with the movements the wallet applied.
 *
 * Number of rounds: `SHIVALA_S1_ROUNDS` (default 60, so that `npm run test:integration` stays
 * short). The volumes of docs/TEST-REPORT.md §9 come from longer runs of this very file.
 */

const ROUNDS = Number(process.env['SHIVALA_S1_ROUNDS'] ?? '60');
const SEED = Number(process.env['SHIVALA_S1_SEED'] ?? '20261130');
const PLAYERS = ['s1-awa', 's1-binta', 's1-cheikh', 's1-dior', 's1-elimane'] as const;
const START_BALANCE = 2_000_000_000;

/**
 * Caps made reachable (test values): the maximum payout is reached by the largest stakes at
 * 2.50x, the maximum multiplier (20x) by about one round in twenty, and the cap of a round is
 * low enough to refuse bets now and then.
 */
const CONFIG = Object.freeze({
  ...FAST_CONFIG,
  minBet: 100,
  maxBet: 20_000,
  maxPayoutPerBet: 50_000,
  maxMultiplierCents: 2_000,
  maxRoundExposure: 260_000,
});

interface BetRow {
  id: string;
  status: string;
  amount: string;
  cashout_multiplier: string | null;
  payout: string | null;
  exposure: string;
  forced_cashout_cents: string;
}

describe('J2-S1 (a)(b) — conservation of money over random rounds: real engine, real bets service, Redis, PostgreSQL, simulated wallet', () => {
  let bench: Bench | null = null;

  afterEach(async () => {
    await bench?.close();
    bench = null;
  });

  it(`${String(ROUNDS)} random rounds, 5 players, 2 slots each, automatic targets, manual cashouts at random instants, cancellations, replays, voided rounds: every player holds exactly what the tester's books say`, async () => {
    const start = Object.fromEntries(PLAYERS.map((player) => [player, START_BALANCE]));
    bench = await startBench({ config: CONFIG, players: start, chainLabel: `money-${String(SEED)}`, chainLength: ROUNDS + 8 });
    const b = bench;
    const player = new Player(b, { players: PLAYERS, prng: createTestPrng(SEED), voidProbability: 0.08 });

    for (let round = 0; round < ROUNDS; round += 1) {
      await player.playRound();
    }
    await b.noPendingMovement(60_000);
    await b.pump();

    // ------------------------------------------------------------------ the model itself
    expect(player.problems).toEqual([]);
    const bets: ModelBet[] = player.rounds.flatMap((round) => round.bets);
    const byId = new Map(bets.filter((bet) => bet.betId !== null).map((bet) => [bet.betId as string, bet]));

    // ------------------------------------------------------------------ bet by bet: database
    const rows = (await b.pool.query<BetRow>(`SELECT id, status, amount, cashout_multiplier, payout, exposure, forced_cashout_cents FROM bets`)).rows;
    const rowById = new Map(rows.map((row) => [row.id, row]));
    const mismatches: string[] = [];
    for (const bet of bets) {
      const expected = bet.expected;
      if (expected === null) {
        mismatches.push(`${bet.requestId}: never judged`);
        continue;
      }
      if (expected.ambiguous) {
        continue;
      }
      const row = bet.betId === null ? undefined : rowById.get(bet.betId);
      if (expected.status === 'REJECTED') {
        // A refused placement leaves no bet that holds a slot or money.
        if (row !== undefined && !['CANCELLED'].includes(row.status)) {
          mismatches.push(`${bet.requestId}: refused (${String(bet.rejectionCode)}) but its row is ${row.status}`);
        }
        continue;
      }
      if (row === undefined) {
        mismatches.push(`${bet.requestId}: accepted but no row`);
        continue;
      }
      if (row.status !== expected.status) {
        mismatches.push(`${String(bet.betId)}: database ${row.status}, model ${expected.status} (${JSON.stringify(bet)})`);
        continue;
      }
      if (expected.status === 'CASHED' && (Number(row.cashout_multiplier) !== expected.multiplierCents || Number(row.payout) !== expected.payout)) {
        mismatches.push(`${String(bet.betId)}: cashed at ${String(row.cashout_multiplier)} for ${String(row.payout)}, model ${String(expected.multiplierCents)} for ${String(expected.payout)} (${JSON.stringify(bet)})`);
      }
      if (Number(row.forced_cashout_cents) !== forcedCentsOf(bet.amount, CONFIG.maxPayoutPerBet)) {
        mismatches.push(`${String(bet.betId)}: forced cashout ${row.forced_cashout_cents}, model ${String(forcedCentsOf(bet.amount, CONFIG.maxPayoutPerBet))}`);
      }
    }
    expect(mismatches).toEqual([]);

    // ------------------------------------------------------------------ (b) bounds, on what the services recorded
    const crashOf = new Map(player.rounds.map((round) => [round.roundId, round]));
    const boundViolations: string[] = [];
    for (const decision of b.tap.events('engine.cashout_decided')) {
      const round = crashOf.get(decision.roundId);
      const bet = byId.get(decision.betId);
      if (round === undefined || bet === undefined || round.crashPointCents === null) {
        boundViolations.push(`decision for an unknown bet or round: ${JSON.stringify(decision)}`);
        continue;
      }
      // No cashout above the crash point, none decided at or after the crash instant.
      if (decision.multiplierCents > round.crashPointCents) {
        boundViolations.push(`${decision.betId}: cashed at ${String(decision.multiplierCents)} above the crash point ${String(round.crashPointCents)}`);
      }
      const crashElapsed = Math.log(round.crashPointCents / 100) / CONFIG.growthRatePerMs;
      if (decision.kind === 'MANUAL' && decision.elapsedMs >= crashElapsed) {
        boundViolations.push(`${decision.betId}: manual cashout decided ${String(decision.elapsedMs)} ms into a run that crashed after ${String(crashElapsed)} ms`);
      }
      if (decision.multiplierCents > CONFIG.maxMultiplierCents) {
        boundViolations.push(`${decision.betId}: above the maximum multiplier`);
      }
    }
    const decisionsPerBet = new Map<string, number>();
    for (const decision of b.tap.events('engine.cashout_decided')) {
      decisionsPerBet.set(decision.betId, (decisionsPerBet.get(decision.betId) ?? 0) + 1);
    }
    expect([...decisionsPerBet.values()].filter((count) => count !== 1)).toEqual([]);
    for (const row of rows) {
      const bet = byId.get(row.id);
      if (row.status !== 'CASHED' || bet === undefined) {
        continue;
      }
      const round = crashOf.get(bet.roundId);
      const payout = Number(row.payout);
      if (payout > CONFIG.maxPayoutPerBet) {
        boundViolations.push(`${row.id}: paid ${String(payout)} above the maximum payout`);
      }
      // gain <= stake x crash point, in exact integers
      if (round?.crashPointCents !== null && round !== undefined && BigInt(payout) * 100n > BigInt(row.amount) * BigInt(round.crashPointCents)) {
        boundViolations.push(`${row.id}: paid ${String(payout)}, more than ${row.amount} x ${String(round.crashPointCents)} / 100`);
      }
      if (BigInt(payout) !== (BigInt(row.amount) * BigInt(row.cashout_multiplier ?? '0')) / 100n && payout !== CONFIG.maxPayoutPerBet) {
        boundViolations.push(`${row.id}: payout ${String(payout)} is neither floor(amount x multiplier / 100) nor the cap`);
      }
    }
    // Cap of a round (SPEC §8, D-031, D-061): sum of the exposures of the bets that hold a slot.
    for (const round of player.rounds) {
      let exposure = 0;
      for (const bet of round.bets) {
        if (bet.accepted && !bet.cancelled) {
          const atTarget = Math.floor((bet.amount * Math.min(bet.autoCashoutCents ?? CONFIG.maxMultiplierCents, CONFIG.maxMultiplierCents)) / 100);
          exposure += Math.max(bet.amount, Math.min(atTarget, CONFIG.maxPayoutPerBet));
        }
      }
      if (exposure > CONFIG.maxRoundExposure) {
        boundViolations.push(`round ${String(round.index)}: exposure ${String(exposure)} above the cap ${String(CONFIG.maxRoundExposure)}`);
      }
    }
    expect(boundViolations).toEqual([]);

    // ------------------------------------------------------------------ the books of the wallet
    expect(movementRuleViolations(b.wallet)).toEqual([]);
    const movements = movementsByBet(b.wallet);
    const movementMismatches: string[] = [];
    for (const bet of bets) {
      const expected = bet.expected;
      if (expected === null || expected.ambiguous || bet.betId === null) {
        continue;
      }
      const applied = movements.get(bet.betId) ?? { debit: [], credit: [], rollback: [] };
      const wanted =
        expected.status === 'CASHED'
          ? { debit: [bet.amount], credit: expected.payout > 0 ? [expected.payout] : [], rollback: [] }
          : expected.status === 'LOST'
            ? { debit: [bet.amount], credit: [], rollback: [] }
            : expected.status === 'REJECTED'
              ? null
              : { debit: [bet.amount], credit: [], rollback: [bet.amount] };
      if (wanted === null) {
        // Refused: either nothing moved, or a debit and its rollback.
        const net = applied.debit.reduce((sum, amount) => sum + amount, 0) - applied.rollback.reduce((sum, amount) => sum + amount, 0);
        if (net !== 0 || applied.credit.length > 0) {
          movementMismatches.push(`${bet.betId}: refused placement left ${JSON.stringify(applied)}`);
        }
      } else if (JSON.stringify(applied) !== JSON.stringify(wanted)) {
        movementMismatches.push(`${bet.betId} (${expected.status}): wallet ${JSON.stringify(applied)}, model ${JSON.stringify(wanted)}`);
      }
    }
    expect(movementMismatches).toEqual([]);
    // No movement for a bet the test never placed.
    expect([...movements.keys()].filter((betId) => !rowById.has(betId))).toEqual([]);

    // ------------------------------------------------------------------ player by player, to the franc
    const expectedBalances = player.expectedBalances(start);
    const actualBalances = Object.fromEntries(PLAYERS.map((id) => [id, b.wallet.ledger.balanceOf(id)]));
    expect(bets.filter((bet) => bet.expected?.ambiguous === true).map((bet) => JSON.stringify(bet))).toEqual([]);
    expect(actualBalances).toEqual(expectedBalances);

    // ------------------------------------------------------------------ the house
    const totals = walletTotals(b.wallet);
    const houseExpected = player.stats.staked - player.stats.paid;
    expect(totals.debits - totals.credits - totals.rollbacks).toBe(houseExpected);
    expect(PLAYERS.reduce((sum, id) => sum + (START_BALANCE - (b.wallet.ledger.balanceOf(id) ?? 0)), 0)).toBe(houseExpected);

    // ------------------------------------------------------------------ nothing left hanging
    const leftovers = await b.pool.query<{ status: string; n: number }>(`SELECT status, count(*)::int AS n FROM bets WHERE status IN ('PENDING', 'ACTIVE') GROUP BY status`);
    expect(leftovers.rows).toEqual([]);
    const unsettled = await b.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM rounds WHERE state <> 'SETTLED'`);
    // The round the engine has just opened after the last one played is the only one not settled.
    expect(unsettled.rows[0]?.n).toBeLessThanOrEqual(1);
    const walletTx = await b.pool.query<{ type: string; status: string; n: number }>(`SELECT type, status, count(*)::int AS n FROM wallet_tx GROUP BY type, status ORDER BY type, status`);
    expect(walletTx.rows.filter((row) => !['SUCCEEDED', 'REFUSED', 'NOT_APPLICABLE'].includes(row.status))).toEqual([]);

    // The scenario really exercised what it claims (not a vacuous pass).
    const stats = player.stats;
    // Volumes of the run, quoted in docs/TEST-REPORT.md.
    process.stderr.write(`[J2-S1 money] ${JSON.stringify({ seed: SEED, ...stats, house: houseExpected, walletTotals: totals, alerts: countBy(b.alerts.map((alert) => alert.code)) })}\n`);
    expect(stats.accepted).toBeGreaterThan(ROUNDS * 4);
    expect(stats.cancelled).toBeGreaterThan(0);
    expect(stats.cashed['MANUAL'] ?? 0).toBeGreaterThan(0);
    expect(stats.cashed['AUTO'] ?? 0).toBeGreaterThan(0);
    expect(stats.lost).toBeGreaterThan(0);
    if (ROUNDS >= 60) {
      expect(stats.cashed['MAX_PAYOUT'] ?? 0).toBeGreaterThan(0);
      expect(stats.voidedRounds).toBeGreaterThan(0);
      expect(stats.refunded).toBeGreaterThan(0);
    }
  }, 60_000 + ROUNDS * 3_000);
});

function countBy(values: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) {
    counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
}
