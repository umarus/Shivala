import { createHash, randomUUID } from 'node:crypto';

import { computeCrashPoint } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import type { ServerMessage } from '@shivala/protocol';
import type { DemoAccount } from '@shivala/protocol/simulated';
import { JON_DO_DEMO_ACCOUNT } from '@shivala/protocol/simulated';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { movementRuleViolations, payoutOf, walletTotals } from './bench.js';
import type { Client, Stack } from './stack.js';
import { Books, fact, pause, placeMessage, startStack, until } from './stack.js';

// J3-S1 — A SIMULATION THROUGH THE GATEWAY: several accounts play many rounds over WebSocket
// against the processes of the engine, the bets service and the gateway. Nobody here knows a
// crash point in advance. Every player does, at random (seeded): bet on one or two slots, with
// or without a target, cancel, cash out by hand, send a request twice, lose its connection in
// the middle of a round, open a second screen. From time to time the engine, then the gateway,
// then the bets service is stopped and started again in mid-round.
//
// At the end, per account: the tester's books, the wallet (HTTP and memory), the database
// (`bets`, `wallet_tx`) and the balance shown by `state.sync` — one number. And every round is
// checked against its revealed seed.
//
//   S1_ROUNDS=300 S1_PLAYERS=12 npx vitest run --config vitest.integration.exclusive.config.ts tests/src/integration/front-door-simulation
//
// Default: 25 rounds, 8 players (about a minute). Figures: `S1_FACTS_FILE`, and docs/TEST-REPORT.md §14.

const ROUNDS = Number(process.env['S1_ROUNDS'] ?? '25');
const PLAYERS = Number(process.env['S1_PLAYERS'] ?? '8');
const SEED = Number(process.env['S1_SEED'] ?? '20261202');
const SALT = 'j3-s1-fictitious-public-salt';

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

/** mulberry32: a seeded generator, so that a run can be played again. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface Seat {
  readonly playerId: string;
  readonly opening: number;
  readonly books: Books;
  readonly clients: Client[];
  client: Client;
  readonly random: () => number;
}

const accounts: DemoAccount[] = Array.from({ length: Math.max(0, PLAYERS - 1) }, (_unused, index) => ({
  playerId: `sim-p${String(index + 1).padStart(2, '0')}`,
  displayName: `Joueur ${String(index + 1)}`,
  currency: 'XOF',
  openingBalance: index === 0 ? 3_000 : 200_000 + index * 37_000,
}));
const OBSERVER: DemoAccount = { playerId: 'sim-observateur', displayName: 'Observateur', currency: 'XOF', openingBalance: 1 };

let stack: Stack;
const stats = {
  rounds: 0,
  voided: 0,
  placed: 0,
  accepted: 0,
  rejected: {} as Record<string, number>,
  errors: {} as Record<string, number>,
  cancelSent: 0,
  cashoutSent: 0,
  cashoutRejected: {} as Record<string, number>,
  replays: 0,
  reconnections: 0,
  secondScreens: 0,
  engineRestarts: 0,
  gatewayRestarts: 0,
  betsRestarts: 0,
  cashedAfterCrash: 0,
};
const bump = (bag: Record<string, number>, key: string): void => {
  bag[key] = (bag[key] ?? 0) + 1;
};

beforeAll(async () => {
  stack = await startStack({ accounts: [...accounts, OBSERVER] });
}, 180_000);

afterAll(async () => {
  await stack.stop();
}, 60_000);

async function seat(playerId: string, opening: number, index: number): Promise<Seat> {
  const client = await stack.connect(playerId);
  return { playerId, opening, books: new Books(opening), clients: [client], client, random: generator(SEED + index * 7_919) };
}

async function reconnect(player: Seat): Promise<void> {
  // The services may be restarting: an honest client asks for a fresh token and tries again.
  player.client = await until(`reconnection of ${player.playerId}`, () => stack.connect(player.playerId).catch(() => null), 60_000, 200);
  player.clients.push(player.client);
}

/** What one player does in one round. Never throws for a refusal: refusals are counted. */
async function playRound(player: Seat, round: Of<'round.betting'>): Promise<void> {
  const random = player.random;
  if (!player.client.isOpen) await reconnect(player);
  const client = player.client;
  const choice = random();
  if (choice < 0.12) return; // sits this round out
  const slots: (1 | 2)[] = choice < 0.45 ? [1, 2] : [1];
  const placed: { requestId: string; betId: string | null; amount: number; autoCashout: number | null }[] = [];
  await Promise.all(
    slots.map(async (slot) => {
      const amount = 100 * (1 + Math.floor(random() * (random() < 0.1 ? 600 : 40)));
      const kind = random();
      const autoCashout = kind < 0.4 ? null : kind < 0.7 ? 101 + Math.floor(random() * 150) : kind < 0.95 ? 200 + Math.floor(random() * 1_500) : 100_000;
      const message = placeMessage(round.roundId, amount, { slot, autoCashout });
      const from = client.received.length;
      stats.placed += 1;
      if (!client.isOpen) return;
      client.send(message);
      if (random() < 0.15) {
        stats.replays += 1;
        client.send(message);
      }
      const answer = await until(
        'answer to bet.place',
        () => client.received.slice(from).find((received): received is Of<'bet.accepted'> | Of<'bet.rejected'> | Of<'error'> => (received.type === 'bet.accepted' || received.type === 'bet.rejected' || received.type === 'error') && received.requestId === message.requestId) ?? (client.isOpen ? null : 'CLOSED'),
        20_000,
        5,
      ).catch(() => 'TIMEOUT' as const);
      if (answer === 'CLOSED' || answer === 'TIMEOUT') {
        bump(stats.errors, answer === 'CLOSED' ? 'connection closed before the answer' : 'no answer to bet.place in 20 s');
        return;
      }
      if (answer.type === 'bet.accepted') {
        stats.accepted += 1;
        placed.push({ requestId: message.requestId, betId: answer.betId, amount, autoCashout });
      } else if (answer.type === 'bet.rejected') bump(stats.rejected, answer.code);
      else bump(stats.errors, answer.code);
    }),
  );
  // During BETTING: some change their mind.
  for (const bet of placed) {
    if (bet.betId !== null && random() < 0.1 && client.isOpen) {
      stats.cancelSent += 1;
      client.send({ type: 'bet.cancel', betId: bet.betId });
      if (random() < 0.3) client.send({ type: 'bet.cancel', betId: bet.betId });
    }
  }
  const started = await until('round.started or its end', () => client.received.find((message) => (message.type === 'round.started' || message.type === 'round.crashed' || message.type === 'round.voided') && message.roundId === round.roundId) ?? (client.isOpen ? null : 'CLOSED'), 30_000, 5).catch(() => 'CLOSED' as const);
  if (started === 'CLOSED' || started.type !== 'round.started') return;

  // During RUNNING: a second screen, a lost connection, or nothing.
  const incident = random();
  if (incident < 0.05) {
    stats.reconnections += 1;
    await pause(Math.floor(random() * 200));
    player.client.close();
    await reconnect(player);
  } else if (incident < 0.08) {
    stats.secondScreens += 1;
    await pause(Math.floor(random() * 200));
    await reconnect(player);
  }
  const live = player.client;
  await Promise.all(
    placed.map(async (bet) => {
      if (bet.betId === null || random() < 0.35) return;
      await pause(Math.floor(random() * random() * 2_500));
      if (!live.isOpen) return;
      const requestId = randomUUID();
      stats.cashoutSent += 1;
      live.send({ type: 'bet.cashout', betId: bet.betId, requestId });
      if (random() < 0.2) {
        stats.replays += 1;
        live.send({ type: 'bet.cashout', betId: bet.betId, requestId });
      }
    }),
  );
}

describe(`J3-S1 — ${String(ROUNDS)} rounds, ${String(PLAYERS)} accounts, through the gateway, on the processes of the three services`, () => {
  it(
    'every account ends with the balance its own messages add up to, which is the wallet\'s and the database\'s, to the franc; every round is the one its seed commits to',
    async () => {
      const seats: Seat[] = [await seat(JON_DO_DEMO_ACCOUNT.playerId, JON_DO_DEMO_ACCOUNT.openingBalance, 0)];
      for (const [index, account] of accounts.entries()) seats.push(await seat(account.playerId, account.openingBalance, index + 1));
      let observer = await stack.connect(OBSERVER.playerId);
      const observers = [observer];
      const chaos = generator(SEED ^ 0x5eed);
      const startedAt = Date.now();

      for (let played = 0; played < ROUNDS; played += 1) {
        if (!observer.isOpen) {
          observer = await until('observer back', () => stack.connect(OBSERVER.playerId).catch(() => null), 60_000, 200);
          observers.push(observer);
        }
        const watching = observer;
        const round = await watching.next('round.betting', () => true, 90_000, watching.received.length).catch(() => null);
        if (round === null) continue;
        stats.rounds += 1;
        const turns = Promise.all(seats.map((player) => playRound(player, round).catch((error: unknown) => bump(stats.errors, `player turn failed: ${error instanceof Error ? error.message.slice(0, 80) : 'unknown'}`))));
        // A service is stopped and started again in the middle of some rounds.
        const accident = chaos();
        if (played > 3 && accident < 0.025) {
          await pause(700 + Math.floor(chaos() * 500));
          stats.engineRestarts += 1;
          await stack.restartEngine();
        } else if (played > 3 && accident < 0.04) {
          await pause(400 + Math.floor(chaos() * 800));
          stats.gatewayRestarts += 1;
          await stack.restartGateway();
        } else if (played > 3 && accident < 0.05) {
          await pause(400 + Math.floor(chaos() * 800));
          stats.betsRestarts += 1;
          await stack.restartBets();
        }
        await turns;
        // The end of the round, as told to whoever is connected; a restart may have cut everybody.
        await until('end of the round', () => watching.received.some((message) => (message.type === 'round.crashed' || message.type === 'round.voided') && message.roundId === round.roundId) || !watching.isOpen, 120_000, 10);
      }
      const durationMs = Date.now() - startedAt;

      // --- nothing in flight ---
      await until(
        'every bet and every movement final',
        async () => {
          const database = await stack.database();
          const last = database.rounds.at(-1);
          return database.bets.every((bet) => bet.status !== 'PENDING' && bet.status !== 'ACTIVE') && database.walletTx.every((tx) => tx.status !== 'PENDING') && (last === undefined || database.bets.every((bet) => bet.roundId !== last.id || last.state === 'SETTLED' || last.voided));
        },
        180_000,
        100,
      );
      await pause(300);

      // --- the count, per account ---
      const database = await stack.database();
      const discrepancies: string[] = [];
      let untold = 0;
      for (const player of seats) {
        if (!player.client.isOpen) await reconnect(player);
        // What the screen shows when the player asks: balance and fate of the last bets.
        const from = player.client.received.length;
        player.client.send({ type: 'state.request' });
        const sync = await player.client.next('state.sync', () => true, 15_000, from);
        const wallet = stack.ledgerBalance(player.playerId);
        for (const client of player.clients) player.books.read(client);
        // A bet taken while the player was cut off, and already two rounds old when he came
        // back, is named by no message (PROTOCOL §5.12): the player cannot see it. Counted, and
        // read from the database for the sum, so that the money count stays exact.
        for (const bet of database.bets.filter((row) => row.playerId === player.playerId && row.status !== 'REJECTED' && !player.books.bets.has(row.id))) {
          untold += 1;
          player.books.apply({ type: 'bet.accepted', requestId: bet.requestId, betId: bet.id, roundId: bet.roundId, slot: 1, amount: bet.amount, autoCashout: null, balance: null });
          const outcome = bet.status === 'CASHED' ? { status: 'CASHED' as const, payout: bet.payout, multiplier: bet.multiplier } : { status: bet.status as 'LOST' | 'REFUNDED' | 'CANCELLED', payout: null, multiplier: null };
          player.books.apply({ type: 'state.sync', protocolVersion: sync.protocolVersion, serverTime: sync.serverTime, round: null, bets: [], previousRoundBets: [{ betId: bet.id, roundId: bet.roundId, slot: 1, amount: bet.amount, autoCashout: null, ...outcome }], balance: null } as ServerMessage);
        }
        // A bet whose round ended while the player was away, and that is older than the previous
        // round at his return: its fate was deduced by nobody. The database says.
        for (const own of player.books.bets.values()) {
          if (own.outcome !== 'ACTIVE') continue;
          const row = database.bets.find((bet) => bet.id === own.betId);
          untold += 1;
          if (row === undefined) continue;
          own.outcome = row.status as typeof own.outcome;
          own.payout = row.payout ?? 0;
        }
        const counts = {
          own: player.books.balance,
          shown: sync.balance ?? wallet,
          walletHttp: await stack.walletBalance(player.playerId),
          walletLedger: wallet,
          fromBets: database.balanceFromBets(player.playerId, player.opening),
          fromWalletTx: database.balanceFromWalletTx(player.playerId, player.opening),
        };
        if (new Set(Object.values(counts)).size !== 1) discrepancies.push(`${player.playerId}: ${JSON.stringify(counts)}`);
        if (player.books.contradictions.length > 0) discrepancies.push(`${player.playerId}: contradictory messages ${player.books.contradictions.slice(0, 3).join('; ')}`);
      }
      expect(discrepancies).toEqual([]);
      expect(movementRuleViolations(stack.sim.wallet)).toEqual([]);

      // --- the sums ---
      const totals = walletTotals(stack.sim.wallet);
      const openingSum = seats.reduce((sum, player) => sum + player.opening, 0);
      const closingSum = seats.reduce((sum, player) => sum + stack.ledgerBalance(player.playerId), 0);
      expect(closingSum).toBe(openingSum - totals.debits + totals.credits + totals.rollbacks);
      const byStatus: Record<string, number> = {};
      for (const bet of database.bets) bump(byStatus, bet.status);
      const kept = database.bets.filter((bet) => bet.status === 'CASHED' || bet.status === 'LOST');
      const stakes = kept.reduce((sum, bet) => sum + bet.amount, 0);
      const payouts = kept.reduce((sum, bet) => sum + (bet.payout ?? 0), 0);
      expect(openingSum - closingSum).toBe(stakes - payouts);
      // The observer never bet: 1 F in, 1 F out.
      expect(stack.ledgerBalance(OBSERVER.playerId)).toBe(1);

      // --- every round is the one its seed commits to; every cashout is under its crash point ---
      const finished = [...seats.flatMap((player) => player.clients), ...observers].flatMap((client) => client.received.filter((message): message is Of<'round.crashed'> | Of<'round.voided'> => message.type === 'round.crashed' || message.type === 'round.voided'));
      const announced = new Map<string, Of<'round.betting'>>();
      for (const client of [...seats.flatMap((player) => player.clients), ...observers]) for (const message of client.of('round.betting')) announced.set(message.roundId, message);
      const ends = new Map(finished.map((message) => [message.roundId, message]));
      let verified = 0;
      for (const [roundId, end] of ends) {
        const opening = announced.get(roundId);
        if (opening === undefined) continue;
        expect(createHash('sha256').update(Buffer.from(end.seed, 'hex')).digest('hex'), roundId).toBe(opening.seedHash);
        expect(computeCrashPoint(end.seed, SALT, opening.houseEdgeBps, opening.maxMultiplierCents, nodeHashProvider), roundId).toBe(end.crashPoint);
        verified += 1;
        if (end.type === 'round.voided') stats.voided += 1;
      }
      for (const bet of database.bets) {
        if (bet.status !== 'CASHED') continue;
        const round = database.rounds.find((row) => row.id === bet.roundId);
        expect(bet.multiplier ?? 0, `cashout of ${bet.id}`).toBeLessThanOrEqual(round?.crashPoint ?? 0);
        expect(bet.payout, `payout of ${bet.id}`).toBe(payoutOf(bet.amount, bet.multiplier ?? 0, stack.config.maxPayoutPerBet));
      }
      // No LOST bet could have been an automatic win: its target was above the crash point.
      const targets = (await stack.pool.query<{ id: string; auto_cashout: string | null; crash_point: string | null }>("SELECT b.id, b.auto_cashout, r.crash_point FROM bets b JOIN rounds r ON r.id = b.round_id WHERE b.status = 'LOST'")).rows;
      for (const row of targets) if (row.auto_cashout !== null) expect(Number(row.auto_cashout), `lost bet ${row.id}`).toBeGreaterThan(Number(row.crash_point));

      for (const player of seats) {
        for (const client of player.clients) {
          const crashedAt = new Map<string, number>();
          client.received.forEach((message, index) => {
            if (message.type === 'round.crashed') crashedAt.set(message.roundId, index);
            if (message.type === 'bet.cashed' && crashedAt.has(message.roundId)) stats.cashedAfterCrash += 1;
          });
          expect(client.foreign, `${player.playerId}: a frame that is not of the protocol`).toEqual([]);
        }
      }

      fact(
        `gateway simulation: seed ${String(SEED)}, ${String(stats.rounds)} rounds played (${String(database.rounds.length)} in the database, ${String(database.rounds.filter((row) => row.voided).length)} voided), ${String(seats.length)} accounts, ${String(Math.round(durationMs / 1000))} s; ` +
          `bet.place sent ${String(stats.placed)} (+${String(stats.replays)} replays), accepted ${String(stats.accepted)}, rejected ${JSON.stringify(stats.rejected)}, errors ${JSON.stringify(stats.errors)}; ` +
          `bets in the database ${JSON.stringify(byStatus)}; cancel sent ${String(stats.cancelSent)}, cashout sent ${String(stats.cashoutSent)}; ` +
          `reconnections in mid-round ${String(stats.reconnections)}, second screens ${String(stats.secondScreens)}, restarts engine ${String(stats.engineRestarts)} gateway ${String(stats.gatewayRestarts)} bets ${String(stats.betsRestarts)}; ` +
          `wallet: debits ${String(totals.debits)} F, credits ${String(totals.credits)} F, rollbacks ${String(totals.rollbacks)} F; stakes kept ${String(stakes)} F, payouts ${String(payouts)} F, players' net ${String(closingSum - openingSum)} F; ` +
          `DISCREPANCY ${String(discrepancies.length)} account(s), 0 F; rounds verified against their seed ${String(verified)}; bets whose fate no message told the returning player ${String(untold)}; bet.cashed received after round.crashed ${String(stats.cashedAfterCrash)}`,
      );
      expect(stats.accepted).toBeGreaterThan(ROUNDS);
      expect(verified).toBeGreaterThanOrEqual(Math.floor(ROUNDS * 0.8));
    },
    ROUNDS * 30_000 + 300_000,
  );
});
