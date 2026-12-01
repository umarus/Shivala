import type { GameConfig } from '@shivala/protocol';

import { forcedCentsOf, movementRuleViolations, movementsByBet, walletTotals } from './bench.js';
import type { Bench, WalletTotals } from './bench.js';
import type { ModelBet, Player } from './play.js';

/**
 * J2-S1 — the comparison of the tester's books (`play.ts`) with everything the services
 * recorded: database rows, engine decisions, movements and balances of the simulated wallet.
 * Returns every disagreement as text; an empty list means the books agree to the franc.
 */

interface BetRow {
  id: string;
  status: string;
  amount: string;
  cashout_multiplier: string | null;
  payout: string | null;
  forced_cashout_cents: string;
}

export interface BookCheck {
  readonly problems: string[];
  readonly totals: WalletTotals;
  /** What the house must have kept according to the model: stakes of played bets minus gains. */
  readonly houseExpected: number;
  readonly alerts: Record<string, number>;
}

export function countBy(values: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) {
    counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
}

/** The exposure of a bet for the cap of a round (SPEC §8, D-031), recomputed by the tester. */
export function exposureOf(amount: number, autoCashoutCents: number | null, config: GameConfig): number {
  const ceiling = Math.min(autoCashoutCents ?? config.maxMultiplierCents, config.maxMultiplierCents);
  const atCeiling = Number((BigInt(amount) * BigInt(ceiling)) / 100n);
  return Math.max(amount, Math.min(atCeiling, config.maxPayoutPerBet));
}

export interface BookCheckOptions {
  /**
   * `true` when faults were injected in the wallet: a placement the service ACCEPTED must still
   * have exactly one debit, but a refused one may have left a debit and its rollback.
   */
  readonly faults?: boolean;
}

export async function checkBooks(bench: Bench, player: Player, start: Readonly<Record<string, number>>, config: GameConfig): Promise<BookCheck> {
  const problems: string[] = [...player.problems];
  const bets: ModelBet[] = player.rounds.flatMap((round) => round.bets);
  const byId = new Map(bets.filter((bet) => bet.betId !== null).map((bet) => [bet.betId as string, bet]));
  const roundOf = new Map(player.rounds.map((round) => [round.roundId, round]));

  for (const bet of bets) {
    if (bet.expected?.ambiguous === true) {
      problems.push(`the model could not judge ${JSON.stringify(bet)}`);
    }
  }

  // --- bet by bet: the database ---
  const rows = (await bench.pool.query<BetRow>(`SELECT id, status, amount, cashout_multiplier, payout, forced_cashout_cents FROM bets`)).rows;
  const rowById = new Map(rows.map((row) => [row.id, row]));
  for (const bet of bets) {
    const expected = bet.expected;
    if (expected === null) {
      problems.push(`${bet.requestId}: never judged`);
      continue;
    }
    const row = bet.betId === null ? undefined : rowById.get(bet.betId);
    if (expected.status === 'REJECTED') {
      // A refused placement leaves no bet that holds a slot or money.
      if (row !== undefined && row.status !== 'CANCELLED') {
        problems.push(`${bet.requestId}: refused (${String(bet.rejectionCode)}) but its row is ${row.status}`);
      }
      continue;
    }
    if (row === undefined) {
      problems.push(`${bet.requestId}: accepted but no row`);
      continue;
    }
    if (row.status !== expected.status) {
      problems.push(`${String(bet.betId)}: database ${row.status}, model ${expected.status} (${JSON.stringify(bet)})`);
      continue;
    }
    if (expected.status === 'CASHED' && (Number(row.cashout_multiplier) !== expected.multiplierCents || Number(row.payout) !== expected.payout)) {
      problems.push(`${String(bet.betId)}: cashed at ${String(row.cashout_multiplier)} for ${String(row.payout)}, model ${String(expected.multiplierCents)} for ${String(expected.payout)} (${JSON.stringify(bet)})`);
    }
    if (Number(row.forced_cashout_cents) !== forcedCentsOf(bet.amount, config.maxPayoutPerBet)) {
      problems.push(`${String(bet.betId)}: forced cashout ${row.forced_cashout_cents}, model ${String(forcedCentsOf(bet.amount, config.maxPayoutPerBet))}`);
    }
  }

  // --- (b) bounds, on what the services recorded ---
  const decisionsPerBet = new Map<string, number>();
  for (const decision of bench.tap.events('engine.cashout_decided')) {
    decisionsPerBet.set(decision.betId, (decisionsPerBet.get(decision.betId) ?? 0) + 1);
    const round = roundOf.get(decision.roundId);
    const bet = byId.get(decision.betId);
    if (round === undefined || bet === undefined || round.crashPointCents === null) {
      problems.push(`decision for an unknown bet or round: ${JSON.stringify(decision)}`);
      continue;
    }
    // No cashout above the crash point, none decided at or after the crash instant.
    if (decision.multiplierCents > round.crashPointCents) {
      problems.push(`${decision.betId}: cashed at ${String(decision.multiplierCents)} above the crash point ${String(round.crashPointCents)}`);
    }
    const crashElapsed = Math.log(round.crashPointCents / 100) / config.growthRatePerMs;
    if (decision.kind === 'MANUAL' && decision.elapsedMs >= crashElapsed) {
      problems.push(`${decision.betId}: manual cashout decided ${String(decision.elapsedMs)} ms into a run that crashed after ${String(crashElapsed)} ms`);
    }
    if (decision.multiplierCents > config.maxMultiplierCents) {
      problems.push(`${decision.betId}: above the maximum multiplier`);
    }
  }
  for (const [betId, count] of decisionsPerBet) {
    if (count !== 1) {
      problems.push(`${betId}: ${String(count)} cashout decisions`);
    }
  }
  for (const row of rows) {
    const bet = byId.get(row.id);
    if (bet === undefined) {
      problems.push(`${row.id}: a bet the test never placed`);
      continue;
    }
    if (row.status !== 'CASHED') {
      continue;
    }
    const round = roundOf.get(bet.roundId);
    const payout = BigInt(row.payout ?? '0');
    if (payout > BigInt(config.maxPayoutPerBet)) {
      problems.push(`${row.id}: paid ${String(payout)} above the maximum payout`);
    }
    // gain <= stake x crash point, in exact integers
    if (round !== undefined && round.crashPointCents !== null && payout * 100n > BigInt(row.amount) * BigInt(round.crashPointCents)) {
      problems.push(`${row.id}: paid ${String(payout)}, more than ${row.amount} x ${String(round.crashPointCents)} / 100`);
    }
    if (payout !== (BigInt(row.amount) * BigInt(row.cashout_multiplier ?? '0')) / 100n && payout !== BigInt(config.maxPayoutPerBet)) {
      problems.push(`${row.id}: payout ${String(payout)} is neither floor(amount x multiplier / 100) nor the cap`);
    }
  }
  // Cap of a round (SPEC §8, D-031, D-061): sum of the exposures of the bets that hold a slot.
  for (const round of player.rounds) {
    const exposure = round.bets.filter((bet) => bet.accepted && !bet.cancelled).reduce((sum, bet) => sum + exposureOf(bet.amount, bet.autoCashoutCents, round.config), 0);
    if (exposure > round.config.maxRoundExposure) {
      problems.push(`round ${String(round.index)}: exposure ${String(exposure)} above the cap ${String(round.config.maxRoundExposure)}`);
    }
  }

  // --- the books of the wallet ---
  problems.push(...movementRuleViolations(bench.wallet));
  const movements = movementsByBet(bench.wallet);
  for (const bet of bets) {
    const expected = bet.expected;
    if (expected === null || bet.betId === null) {
      continue;
    }
    const applied = movements.get(bet.betId) ?? { debit: [], credit: [], rollback: [] };
    if (expected.status === 'REJECTED') {
      // Refused: either nothing moved, or a debit and its rollback. Never a credit.
      const net = applied.debit.reduce((sum, amount) => sum + amount, 0) - applied.rollback.reduce((sum, amount) => sum + amount, 0);
      if (net !== 0 || applied.credit.length > 0) {
        problems.push(`${bet.betId}: refused placement (${String(bet.rejectionCode)}) left ${JSON.stringify(applied)} in the wallet`);
      }
      continue;
    }
    const wanted =
      expected.status === 'CASHED'
        ? { debit: [bet.amount], credit: expected.payout > 0 ? [expected.payout] : [], rollback: [] }
        : expected.status === 'LOST'
          ? { debit: [bet.amount], credit: [], rollback: [] }
          : { debit: [bet.amount], credit: [], rollback: [bet.amount] };
    if (JSON.stringify(applied) !== JSON.stringify(wanted)) {
      problems.push(`${bet.betId} (${expected.status}): wallet ${JSON.stringify(applied)}, model ${JSON.stringify(wanted)}`);
    }
  }
  for (const betId of movements.keys()) {
    if (!rowById.has(betId)) {
      problems.push(`${betId}: the wallet moved money for a bet the database does not know`);
    }
  }

  // --- player by player, to the franc ---
  const expectedBalances = player.expectedBalances(start);
  for (const [playerId, expectedBalance] of Object.entries(expectedBalances)) {
    const actual = bench.wallet.ledger.balanceOf(playerId);
    if (actual !== expectedBalance) {
      problems.push(`${playerId}: the wallet holds ${String(actual)}, the tester's books say ${String(expectedBalance)} (difference ${String((actual ?? 0) - expectedBalance)})`);
    }
  }

  // --- the house ---
  const totals = walletTotals(bench.wallet);
  const houseExpected = player.stats.staked - player.stats.paid;
  if (totals.debits - totals.credits - totals.rollbacks !== houseExpected) {
    problems.push(`debits - credits - rollbacks = ${String(totals.debits - totals.credits - totals.rollbacks)}, the house must have kept ${String(houseExpected)}`);
  }

  // --- nothing left hanging ---
  const leftovers = await bench.pool.query<{ status: string; n: number }>(`SELECT status, count(*)::int AS n FROM bets WHERE status IN ('PENDING', 'ACTIVE') GROUP BY status`);
  // The round the engine has just opened after the last one played has no bet of the test.
  if (leftovers.rows.length > 0) {
    problems.push(`bets left unresolved: ${JSON.stringify(leftovers.rows)}`);
  }
  const unsettled = await bench.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM rounds WHERE state <> 'SETTLED'`);
  if ((unsettled.rows[0]?.n ?? 0) > 1) {
    problems.push(`${String(unsettled.rows[0]?.n)} rounds are not settled (at most the one just opened may be)`);
  }
  const walletTx = await bench.pool.query<{ type: string; status: string; n: number }>(`SELECT type, status, count(*)::int AS n FROM wallet_tx GROUP BY type, status ORDER BY type, status`);
  const open = walletTx.rows.filter((row) => row.status === 'PENDING');
  if (open.length > 0) {
    problems.push(`wallet movements left PENDING: ${JSON.stringify(open)}`);
  }

  return { problems, totals, houseExpected, alerts: countBy(bench.alerts.map((alert) => alert.code)) };
}
