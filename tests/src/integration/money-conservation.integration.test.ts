import { afterEach, describe, expect, it } from 'vitest';

import { createTestPrng } from '../fairness/prng.js';
import { QUIET_SERVER_WAIT_MS, FAST_CONFIG, startBench } from './bench.js';
import type { Bench } from './bench.js';
import { Player } from './play.js';
import { checkBooks } from './verify.js';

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

    const check = await checkBooks(b, player, start, CONFIG);
    expect(check.problems).toEqual([]);
    expect(PLAYERS.reduce((sum, id) => sum + (START_BALANCE - (b.wallet.ledger.balanceOf(id) ?? 0)), 0)).toBe(check.houseExpected);
    const walletTx = await b.pool.query<{ type: string; status: string; n: number }>(`SELECT type, status, count(*)::int AS n FROM wallet_tx GROUP BY type, status ORDER BY type, status`);
    // Without any fault of the wallet, every movement succeeded.
    expect(walletTx.rows.filter((row) => row.status !== 'SUCCEEDED')).toEqual([]);

    // The scenario really exercised what it claims (not a vacuous pass).
    const stats = player.stats;
    // Volumes of the run, quoted in docs/TEST-REPORT.md.
    process.stderr.write(`[J2-S1 money] ${JSON.stringify({ seed: SEED, ...stats, house: check.houseExpected, walletTotals: check.totals, alerts: check.alerts })}\n`);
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
  }, QUIET_SERVER_WAIT_MS + 60_000 + ROUNDS * 3_000);
});
