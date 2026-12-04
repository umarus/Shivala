import { randomUUID } from 'node:crypto';

import type { ServerMessage } from '@shivala/protocol';
import { PROTOCOL_VERSION } from '@shivala/protocol';
import type { DemoAccount } from '@shivala/protocol/simulated';
import { JON_DO_DEMO_ACCOUNT, SIMULATED_SESSION_TOKEN_EXAMPLE } from '@shivala/protocol/simulated';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { movementRuleViolations, payoutOf } from './bench.js';
import type { Client, Stack } from './stack.js';
import { Books, claimsFor, fact, forgeToken, pause, placeMessage, startStack, until } from './stack.js';

// J3-S1 — MONEY THROUGH THE REAL DOOR.
//
// The engine, the bets service and the gateway run as processes from their own entry points
// (stack.ts); the simulated Bet360 is the real one. Every test below acts as a PLAYER: a token
// from `POST /sim/session`, a WebSocket, messages of the protocol. After each scenario the
// balance of every account is counted five ways, to the franc:
//   1. the tester's own books, kept from the messages a player receives;
//   2. the wallet, asked over its signed HTTP API;  3. the wallet, read in its memory;
//   4. the database, from `bets`;                    5. the database, from `wallet_tx`;
// and the LAST balance the player was shown must be that same number.
//
// EXCLUSIVE: the services broadcast on the real Pub/Sub channels.

const JON = JON_DO_DEMO_ACCOUNT.playerId;
const ACCOUNTS: readonly DemoAccount[] = [
  { playerId: 'sim-awa-k', displayName: 'Awa K', currency: 'XOF', openingBalance: 250_000 },
  { playerId: 'sim-bob', displayName: 'Bob', currency: 'XOF', openingBalance: 40_000 },
  { playerId: 'sim-petit-solde', displayName: 'Petit', currency: 'XOF', openingBalance: 500 },
  { playerId: 'sim-bloque', displayName: 'Bloque', currency: 'XOF', openingBalance: 10_000 },
  { playerId: 'sim-deux-ecrans', displayName: 'Deux Ecrans', currency: 'XOF', openingBalance: 100_000 },
  { playerId: 'sim-presse', displayName: 'Presse', currency: 'XOF', openingBalance: 100_000 },
];
const OPENING: Readonly<Record<string, number>> = Object.fromEntries([JON_DO_DEMO_ACCOUNT, ...ACCOUNTS].map((account) => [account.playerId, account.openingBalance]));

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

let stack: Stack;
/** Everything published on any Pub/Sub channel of the Redis server while the file ran. */
const published: string[] = [];
let listener: Redis;
/** Every token this file obtained or forged: none may be found anywhere at the end. */
const tokens = new Set<string>();

/** How many times `bet.cancelled` showed the balance BEFORE the refund (allowed by the protocol; counted for the report). */
let staleCancelBalances = 0;
const books = new Map<string, Books>();
const clientsOf = new Map<string, Client[]>();
const bookOf = (playerId: string): Books => {
  const existing = books.get(playerId);
  if (existing !== undefined) return existing;
  const created = new Books(OPENING[playerId] ?? 0);
  books.set(playerId, created);
  return created;
};

async function connect(playerId: string = JON): Promise<Client> {
  const client = await stack.connect(playerId);
  clientsOf.set(playerId, [...(clientsOf.get(playerId) ?? []), client]);
  return client;
}

async function token(playerId: string = JON): Promise<string> {
  const issued = await stack.issueToken(playerId);
  tokens.add(issued.token);
  return issued.token;
}

/** The next round announced to `client` from now on. */
function nextRound(client: Client): Promise<Of<'round.betting'>> {
  return client.next('round.betting', () => true, 60_000, client.received.length);
}

async function place(client: Client, roundId: string, amount: number, options: { slot?: 1 | 2; autoCashout?: number | null; requestId?: string } = {}): Promise<Of<'bet.accepted'> | Of<'bet.rejected'> | Of<'error'>> {
  const message = placeMessage(roundId, amount, options);
  const from = client.received.length;
  client.send(message);
  return until(
    `answer to bet.place ${message.requestId}: ${client.raw.slice(-3).join(' | ')}`,
    () => client.received.slice(from).find((answer): answer is Of<'bet.accepted'> | Of<'bet.rejected'> | Of<'error'> => (answer.type === 'bet.accepted' || answer.type === 'bet.rejected' || answer.type === 'error') && answer.requestId === message.requestId),
    20_000,
    5,
  );
}

async function accepted(client: Client, roundId: string, amount: number, options: { slot?: 1 | 2; autoCashout?: number | null; requestId?: string } = {}): Promise<Of<'bet.accepted'>> {
  const answer = await place(client, roundId, amount, options);
  if (answer.type !== 'bet.accepted') throw new Error(`bet not accepted: ${JSON.stringify(answer)}`);
  return answer;
}

const roundEnd = (client: Client, roundId: string): Promise<Of<'round.crashed'> | Of<'round.voided'>> =>
  until(`end of ${roundId}`, () => client.received.find((message): message is Of<'round.crashed'> | Of<'round.voided'> => (message.type === 'round.crashed' || message.type === 'round.voided') && message.roundId === roundId), 120_000, 5);

/** Nothing in flight: no bet PENDING or ACTIVE, no movement PENDING, for the bets of this file. */
async function settled(): Promise<void> {
  await until(
    'every bet and every wallet movement reached a final state',
    async () => {
      const database = await stack.database();
      return database.bets.every((bet) => bet.status !== 'PENDING' && bet.status !== 'ACTIVE') && database.walletTx.every((tx) => tx.status !== 'PENDING');
    },
    120_000,
    50,
  );
  // The last messages of the round (credit, balance) reach the clients.
  await pause(150);
}

/** THE CHECK OF EVERY SCENARIO: five counts per account, equal to the franc; the books of the wallet sound. */
async function checkMoney(label: string): Promise<Record<string, number>> {
  await settled();
  const database = await stack.database();
  const result: Record<string, number> = {};
  for (const playerId of Object.keys(OPENING)) {
    const own = bookOf(playerId);
    const clients = clientsOf.get(playerId) ?? [];
    const opening = OPENING[playerId] ?? 0;
    const wallet = stack.ledgerBalance(playerId);
    // What the screen of the player shows once he asks (PROTOCOL §5.3, §6.9: `state.sync`
    // "fait foi pour l'affichage"): his balance, and the fate of the bets of the last round.
    const live = clients.findLast((client) => client.isOpen && client.of('state.sync').length > 0);
    if (live !== undefined) {
      const from = live.received.length;
      live.send({ type: 'state.request' });
      const sync = await live.next('state.sync', () => true, 10_000, from);
      if (sync.balance !== null) expect(sync.balance, `${label} — ${playerId}: balance shown by state.sync`).toBe(wallet);
    }
    for (const client of clients) own.read(client);
    const counts = {
      own: own.balance,
      walletHttp: await stack.walletBalance(playerId),
      walletLedger: wallet,
      fromBets: database.balanceFromBets(playerId, opening),
      fromWalletTx: database.balanceFromWalletTx(playerId, opening),
    };
    expect(counts, `${label} — ${playerId}: ${JSON.stringify(counts)}`).toEqual({ own: wallet, walletHttp: wallet, walletLedger: wallet, fromBets: wallet, fromWalletTx: wallet });
    expect(own.count('ACTIVE'), `${label} — ${playerId}: a bet the player was never told the fate of`).toBe(0);
    expect(own.contradictions, `${label} — ${playerId}`).toEqual([]);
    result[playerId] = wallet;
  }
  expect(movementRuleViolations(stack.sim.wallet), label).toEqual([]);
  // A gain is the stake times the multiplier, rounded down, never above the cap (the tester's formula).
  for (const bet of database.bets) {
    if (bet.status === 'CASHED') expect(bet.payout, `${label} — payout of ${bet.id}`).toBe(payoutOf(bet.amount, bet.multiplier ?? 0, stack.config.maxPayoutPerBet));
  }
  return result;
}

beforeAll(async () => {
  stack = await startStack({ accounts: ACCOUNTS, gatewayEnv: { GATEWAY_SESSION_OPEN_TIMEOUT_MS: '1500' } });
  listener = new Redis(stack.redisUrl);
  listener.on('error', () => undefined);
  await listener.psubscribe('*');
  listener.on('pmessage', (_pattern, channel, message) => {
    published.push(`${channel} ${message}`);
  });
}, 180_000);

afterAll(async () => {
  fact(`front door: bet.cancelled showed the balance before the refund ${String(staleCancelBalances)} time(s); ${String((await stack.database().catch(() => null))?.bets.length ?? -1)} bets and ${String((await stack.database().catch(() => null))?.rounds.length ?? -1)} rounds in the database; ${String(stack.sim.wallet.ledger.movements().length)} wallet movements`);
  listener.disconnect();
  await stack.stop();
}, 60_000);

describe('J3-S1 — Jon Do through the WebSocket: the worked example of INTEGRATION-SIMULEE.md §B.3, and its balance counted five ways', () => {
  let jon: Client;

  it('opens a session: state.sync shows 5 000 000 F read at the wallet, then history.rounds; nothing moved', async () => {
    jon = await connect();
    const sync = jon.of('state.sync')[0];
    expect(sync?.balance).toBe(5_000_000);
    expect(sync?.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(sync?.bets).toEqual([]);
    await jon.next('history.rounds');
    expect(jon.received[0]?.type).toBe('state.sync');
    expect(stack.sim.wallet.ledger.movements()).toEqual([]);
    expect((await checkMoney('opening'))[JON]).toBe(5_000_000);
  });

  it('a bet of 10 000 cashed AUTOMATICALLY at 1.01x pays 10 100: debit told at once, gain told by bet.cashed, balance right', async () => {
    let cashed: Of<'bet.cashed'> | null = null;
    for (let attempt = 0; attempt < 12 && cashed === null; attempt += 1) {
      const before = (await checkMoney('before the automatic cashout'))[JON] ?? 0;
      const round = await nextRound(jon);
      const bet = await accepted(jon, round.roundId, 10_000, { autoCashout: 101 });
      // What the player is shown when the bet is taken: his balance less the stake.
      expect(bet.balance).toBe(before - 10_000);
      const end = await roundEnd(jon, round.roundId);
      if (end.type === 'round.crashed' && end.crashPoint > 101) {
        cashed = await jon.next('bet.cashed', (message) => message.betId === bet.betId);
        expect(cashed).toMatchObject({ kind: 'AUTO', multiplier: 101, payout: 10_100, roundId: round.roundId });
        expect((await checkMoney('after the automatic cashout'))[JON]).toBe(before + 100);
      } else {
        // 1.00x or 1.01x: the round crashed at or before the target. The stake is lost, nothing else.
        expect((await checkMoney('after a crash under the target'))[JON]).toBe(before - 10_000);
      }
    }
    expect(cashed, 'no round above 1.01x in twelve').not.toBeNull();
  });

  it('a MANUAL cashout pays stake x the multiplier the SERVER decided, never above the crash point; the same requestId sent three times credits once', async () => {
    let done = false;
    for (let attempt = 0; attempt < 15 && !done; attempt += 1) {
      const before = (await checkMoney('before the manual cashout'))[JON] ?? 0;
      const round = await nextRound(jon);
      const bet = await accepted(jon, round.roundId, 7_777);
      await jon.next('round.started', (message) => message.roundId === round.roundId);
      const requestId = randomUUID();
      const from = jon.received.length;
      jon.send({ type: 'bet.cashout', betId: bet.betId, requestId });
      jon.send({ type: 'bet.cashout', betId: bet.betId, requestId });
      const answer = await until('answer to bet.cashout', () => jon.received.slice(from).find((message): message is Of<'bet.cashed'> | Of<'bet.cashout_rejected'> => (message.type === 'bet.cashed' || message.type === 'bet.cashout_rejected') && message.betId === bet.betId));
      const end = await roundEnd(jon, round.roundId);
      // A third time, after the round is over.
      jon.send({ type: 'bet.cashout', betId: bet.betId, requestId });
      await pause(300);
      if (answer.type === 'bet.cashed') {
        expect(end.type).toBe('round.crashed');
        expect(answer.kind).toBe('MANUAL');
        expect(answer.multiplier).toBeGreaterThanOrEqual(100);
        expect(answer.multiplier).toBeLessThan(end.crashPoint);
        expect(answer.payout).toBe(payoutOf(7_777, answer.multiplier, stack.config.maxPayoutPerBet));
        expect((await checkMoney('after the manual cashout'))[JON]).toBe(before - 7_777 + answer.payout);
        const credits = stack.sim.wallet.ledger.movements().filter((movement) => movement.txId === `${bet.betId}:credit`);
        expect(credits).toHaveLength(1);
        // Every answer to the replayed request names the same gain.
        const answers = jon.of('bet.cashed').filter((message) => message.betId === bet.betId);
        expect(new Set(answers.map((message) => `${String(message.multiplier)}:${String(message.payout)}`)).size).toBe(1);
        done = true;
      } else {
        // The round crashed before the request was read: the stake is lost.
        expect(answer.code).toBe('CASHOUT_TOO_LATE');
        expect((await checkMoney('after a cashout that came too late'))[JON]).toBe(before - 7_777);
      }
    }
    expect(done, 'no manual cashout succeeded in fifteen rounds').toBe(true);
  });

  it('a bet of 5 000 that is not cashed is lost: one debit, no credit, and a cashout sent after the crash is refused', async () => {
    const before = (await checkMoney('before the loss'))[JON] ?? 0;
    const round = await nextRound(jon);
    const bet = await accepted(jon, round.roundId, 5_000);
    const end = await roundEnd(jon, round.roundId);
    expect(end.type).toBe('round.crashed');
    const requestId = randomUUID();
    jon.send({ type: 'bet.cashout', betId: bet.betId, requestId });
    const refusal = await jon.next('bet.cashout_rejected', (message) => message.requestId === requestId);
    expect(['CASHOUT_TOO_LATE', 'ROUND_NOT_RUNNING', 'BET_NOT_ACTIVE']).toContain(refusal.code);
    expect((await checkMoney('after the loss'))[JON]).toBe(before - 5_000);
    expect((await stack.database()).bets.find((row) => row.id === bet.betId)?.status).toBe('LOST');
  });

  it('a bet of 2 000 cancelled before the close comes back whole; cancelling it again answers the same and moves nothing', async () => {
    const before = (await checkMoney('before the cancellation'))[JON] ?? 0;
    const round = await nextRound(jon);
    const bet = await accepted(jon, round.roundId, 2_000);
    expect(bet.balance).toBe(before - 2_000);
    jon.send({ type: 'bet.cancel', betId: bet.betId });
    const cancelled = await jon.next('bet.cancelled', (message) => message.betId === bet.betId);
    // PROTOCOL §6.1, §6.9: the balance of `bet.cancelled` is the last one the wallet returned and
    // may not hold the refund yet; the refunded balance then comes with `balance.updated`.
    if (cancelled.balance !== before) {
      expect(cancelled.balance).toBe(before - 2_000);
      staleCancelBalances += 1;
    }
    const refund = await jon.next('balance.updated', (message) => message.bet.betId === bet.betId);
    expect(refund).toMatchObject({ cause: 'ROLLBACK', balance: before, bet: { status: 'CANCELLED' } });
    jon.send({ type: 'bet.cancel', betId: bet.betId });
    await until('answer to the second cancellation', () => jon.of('bet.cancelled').filter((message) => message.betId === bet.betId).length + jon.of('bet.cancel_rejected').filter((message) => message.betId === bet.betId).length >= 2);
    // A cancelled bet cannot be cashed out.
    await jon.next('round.started', (message) => message.roundId === round.roundId).catch(() => undefined);
    const requestId = randomUUID();
    jon.send({ type: 'bet.cashout', betId: bet.betId, requestId });
    await jon.next('bet.cashout_rejected', (message) => message.requestId === requestId);
    await roundEnd(jon, round.roundId);
    expect((await checkMoney('after the cancellation'))[JON]).toBe(before);
    expect(stack.sim.wallet.ledger.movements().filter((movement) => movement.txId.startsWith(bet.betId)).map((movement) => movement.type)).toEqual(['DEBIT', 'ROLLBACK']);
  });

  it('the same bet.place sent five times (same requestId) is ONE bet and ONE debit; a new request on the same slot is refused while the first holds it', async () => {
    const before = (await checkMoney('before the replays'))[JON] ?? 0;
    const round = await nextRound(jon);
    const message = placeMessage(round.roundId, 3_000, { autoCashout: 150 });
    // Four at once (the gateway lets four requests of a connection be in flight), then a fifth.
    for (let copy = 0; copy < 4; copy += 1) jon.send(message);
    await until('four answers', () => jon.received.filter((answer) => (answer.type === 'bet.accepted' || answer.type === 'bet.rejected' || answer.type === 'error') && answer.requestId === message.requestId).length >= 4);
    jon.send(message);
    await until('five answers', () => jon.received.filter((answer) => (answer.type === 'bet.accepted' || answer.type === 'bet.rejected' || answer.type === 'error') && answer.requestId === message.requestId).length >= 5);
    const answers = jon.of('bet.accepted').filter((answer) => answer.requestId === message.requestId);
    expect(answers).toHaveLength(5);
    expect(new Set(answers.map((answer) => answer.balance)).size).toBe(1);
    expect(new Set(answers.map((answer) => answer.betId)).size).toBe(1);
    const second = await place(jon, round.roundId, 3_000, { slot: 1 });
    expect(second).toMatchObject({ type: 'bet.rejected', code: 'SLOT_TAKEN' });
    const end = await roundEnd(jon, round.roundId);
    // Replayed after the round is over: still the same bet, still no second debit.
    jon.send(message);
    await pause(400);
    const database = await stack.database();
    expect(database.bets.filter((bet) => bet.requestId === message.requestId)).toHaveLength(1);
    expect(stack.sim.wallet.ledger.movements().filter((movement) => movement.txId === `${String(answers[0]?.betId)}:debit`)).toHaveLength(1);
    const won = end.type === 'round.crashed' && end.crashPoint > 150;
    const after = (await checkMoney('after the replays'))[JON] ?? 0;
    if (end.type === 'round.crashed' && end.crashPoint !== 150) expect(after).toBe(won ? before + 1_500 : before - 3_000);
  });

  it('two slots in one round: one cashed automatically, one lost; each has its own movements', async () => {
    const before = (await checkMoney('before two slots'))[JON] ?? 0;
    const round = await nextRound(jon);
    const [first, second] = await Promise.all([accepted(jon, round.roundId, 1_000, { slot: 1, autoCashout: 101 }), accepted(jon, round.roundId, 400, { slot: 2, autoCashout: 100_000 })]);
    expect(first.betId).not.toBe(second.betId);
    const end = await roundEnd(jon, round.roundId);
    const after = (await checkMoney('after two slots'))[JON] ?? 0;
    if (end.type === 'round.crashed' && end.crashPoint > 101 && end.crashPoint < 100_000) expect(after).toBe(before + 10 - 400);
  });
});

describe('J3-S1 — what a player may not do: refusals that move no money', () => {
  it('amounts and rounds the rules refuse: below the minimum, above the maximum, an unknown round, a round that is running, a round that is over', async () => {
    const jon = await connect();
    const before = (await checkMoney('before the refusals'))[JON] ?? 0;
    const round = await nextRound(jon);
    expect(await place(jon, round.roundId, stack.config.minBet - 1)).toMatchObject({ type: 'bet.rejected', code: 'AMOUNT_BELOW_MIN', betId: null });
    expect(await place(jon, round.roundId, stack.config.maxBet + 1)).toMatchObject({ type: 'bet.rejected', code: 'AMOUNT_ABOVE_MAX', betId: null });
    expect(await place(jon, 'r-does-not-exist', 1_000)).toMatchObject({ type: 'bet.rejected', code: 'ROUND_NOT_FOUND' });
    await jon.next('round.started', (message) => message.roundId === round.roundId);
    const late = await place(jon, round.roundId, 1_000);
    expect(late).toMatchObject({ type: 'bet.rejected' });
    expect(['BETTING_CLOSED', 'ROUND_NOT_FOUND']).toContain((late as Of<'bet.rejected'>).code);
    await roundEnd(jon, round.roundId);
    const over = await place(jon, round.roundId, 1_000);
    expect(['BETTING_CLOSED', 'ROUND_NOT_FOUND']).toContain((over as Of<'bet.rejected'>).code);
    expect((await checkMoney('after the refusals'))[JON]).toBe(before);
  });

  it('an account of 500 F cannot bet 1 000 (INSUFFICIENT_FUNDS, nothing debited); it bets its 500, loses, and cannot bet 100 any more', async () => {
    const petit = await connect('sim-petit-solde');
    expect(petit.of('state.sync')[0]?.balance).toBe(500);
    let round = await nextRound(petit);
    expect(await place(petit, round.roundId, 1_000)).toMatchObject({ type: 'bet.rejected', code: 'INSUFFICIENT_FUNDS' });
    expect((await checkMoney('refused for lack of funds'))['sim-petit-solde']).toBe(500);
    // FACT, for whoever reads `wallet_tx` (accounting, J5): the refused bet has a DEBIT row REFUSED and a ROLLBACK row
    // SUCCEEDED of 1 000 F, while the wallet applied NOTHING. A sum of the SUCCEEDED rows would credit 1 000 F that never moved.
    expect(stack.sim.wallet.ledger.movements().filter((movement) => movement.playerId === 'sim-petit-solde')).toEqual([]);
    expect((await stack.database()).walletTx.filter((tx) => tx.playerId === 'sim-petit-solde').map((tx) => `${tx.type}:${tx.status}:${String(tx.amount)}`)).toEqual(['DEBIT:REFUSED:1000', 'ROLLBACK:SUCCEEDED:1000']);
    round = await nextRound(petit);
    const bet = await accepted(petit, round.roundId, 500, { autoCashout: 100_000 });
    expect(bet.balance).toBe(0);
    await roundEnd(petit, round.roundId);
    round = await nextRound(petit);
    expect(await place(petit, round.roundId, 100)).toMatchObject({ type: 'bet.rejected', code: 'INSUFFICIENT_FUNDS' });
    expect((await checkMoney('an emptied account'))['sim-petit-solde']).toBe(0);
  });

  it.fails('EC-63 — a debit the wallet REFUSED should leave no rollback recorded as SUCCEEDED: `wallet_tx` says 1 000 F were given back that never left', async () => {
    // The bet of 1 000 F of the account of 500 F (previous test): the wallet refused the debit
    // (INSUFFICIENT_FUNDS) and applied nothing; the service still asks for its cancellation,
    // which the wallet answers "done, without movement" (D-051), and records it SUCCEEDED for
    // 1 000 F. No money is wrong. But whoever adds up the SUCCEEDED rows of `wallet_tx`
    // (reconciliation with Bet360, J5) finds 1 000 F more than the wallet for each refused
    // bet: in the 300-round simulation of §14.3, that is every INSUFFICIENT_FUNDS refusal.
    // The status NOT_APPLICABLE exists for a movement that had nothing to do. Minor
    // (accounting records, no money). Owner: Mariam.
    const database = await stack.database();
    const refusedDebits = new Set(database.walletTx.filter((tx) => tx.type === 'DEBIT' && tx.status === 'REFUSED').map((tx) => tx.betId));
    expect(refusedDebits.size).toBeGreaterThan(0);
    expect(database.walletTx.filter((tx) => tx.type === 'ROLLBACK' && tx.status === 'SUCCEEDED' && refusedDebits.has(tx.betId))).toEqual([]);
  });

  it("Jon Do cannot cash out, nor cancel, the bet of another player: both are refused as if the bet did not exist, and Awa's bet lives its own life", async () => {
    const jon = await connect();
    const awa = await connect('sim-awa-k');
    const before = await checkMoney('before the theft attempts');
    let stolen = false;
    for (let attempt = 0; attempt < 10 && !stolen; attempt += 1) {
      const round = await nextRound(awa);
      const hers = await accepted(awa, round.roundId, 20_000, { autoCashout: 100_000 });
      // During BETTING: Jon tries to cancel her bet (he would get nothing, she would lose her place).
      jon.send({ type: 'bet.cancel', betId: hers.betId });
      const cancelRefused = await jon.next('bet.cancel_rejected', (message) => message.betId === hers.betId);
      expect(cancelRefused.code).toBe('BET_NOT_FOUND');
      await awa.next('round.started', (message) => message.roundId === round.roundId);
      const requestId = randomUUID();
      jon.send({ type: 'bet.cashout', betId: hers.betId, requestId });
      const refused = await jon.next('bet.cashout_rejected', (message) => message.requestId === requestId);
      // Awa cashes out her own bet with the SAME requestId Jon used: his refusal must not be served to her.
      awa.send({ type: 'bet.cashout', betId: hers.betId, requestId });
      const own = await until('answer to her own cashout', () => awa.received.find((message): message is Of<'bet.cashed'> | Of<'bet.cashout_rejected'> => (message.type === 'bet.cashed' || message.type === 'bet.cashout_rejected') && message.betId === hers.betId));
      await roundEnd(awa, round.roundId);
      if (refused.code === 'BET_NOT_FOUND') stolen = true;
      else expect(['ROUND_NOT_RUNNING', 'CASHOUT_TOO_LATE']).toContain(refused.code);
      // Nothing was ever sent to Jon about her bet but his two refusals.
      expect(jon.received.filter((message) => message.type === 'bet.cashed' && message.betId === hers.betId)).toEqual([]);
      const after = await checkMoney('after a theft attempt');
      expect(after[JON]).toBe(before[JON]);
      if (own.type === 'bet.cashed') {
        expect(after['sim-awa-k']).toBe((before['sim-awa-k'] ?? 0) - 20_000 + own.payout);
        before['sim-awa-k'] = after['sim-awa-k'] ?? 0;
      } else {
        expect(after['sim-awa-k']).toBe((before['sim-awa-k'] ?? 0) - 20_000);
        before['sim-awa-k'] = after['sim-awa-k'] ?? 0;
      }
    }
    expect(stolen, 'the cashout of a foreign bet was never judged while the round ran').toBe(true);
    jon.close();
    awa.close();
  });

  it('malformed frames: each is answered INVALID_MESSAGE, none closes the session, none moves a franc', async () => {
    const jon = await connect();
    const before = await checkMoney('before the malformed frames');
    const round = await nextRound(jon);
    const good = placeMessage(round.roundId, 1_000);
    const frames: (string | Uint8Array<ArrayBuffer>)[] = [
      '',
      'not json',
      'null',
      '[]',
      '42',
      '"bet.place"',
      '{}',
      '{"type":"bet.place"}',
      '{"type":"unknown.message"}',
      '{"type":"admin.void_round","roundId":"r-1"}',
      JSON.stringify({ ...good, amount: -1_000 }),
      JSON.stringify({ ...good, amount: 1000.5 }),
      JSON.stringify({ ...good, amount: '1000' }),
      JSON.stringify({ ...good, amount: 1e30 }),
      JSON.stringify({ ...good, playerId: 'sim-awa-k' }),
      JSON.stringify({ ...good, balance: 99_000_000 }),
      JSON.stringify({ ...good, payout: 99_000_000 }),
      JSON.stringify({ ...good, slot: 3 }),
      JSON.stringify({ ...good, autoCashout: 100 }),
      JSON.stringify({ ...good, requestId: 'a b' }),
      JSON.stringify({ ...good, requestId: null }),
      `{"type":"bet.place","roundId":"${round.roundId}","slot":1,"amount":1000,"autoCashout":null,"requestId":"${randomUUID()}","__proto__":{"playerId":"sim-awa-k"}}`,
      `{"type":"bet.place","type":"bet.cashout","betId":"x","requestId":"${randomUUID()}","roundId":"${round.roundId}","slot":1,"amount":1000,"autoCashout":null}`,
      JSON.stringify({ type: 'bet.cashout', betId: { $ne: null }, requestId: randomUUID() }),
      JSON.stringify({ type: 'bet.cashout', betId: "x'; DROP TABLE bets; --", requestId: randomUUID() }),
      JSON.stringify({ type: 'bet.cancel', betId: '../../internal/v1/bets' }),
      JSON.stringify({ type: 'bet.cashed', betId: 'x', roundId: round.roundId, requestId: null, kind: 'MANUAL', multiplier: 1_000_000, payout: 99_000_000, balance: 99_000_000 }),
      JSON.stringify({ type: 'balance.updated', balance: 99_000_000 }),
      JSON.stringify({ type: 'gateway.cashout_requested', requestId: randomUUID(), playerId: 'sim-awa-k', betId: 'x', gatewayReceivedAtMs: 1 }),
      '['.repeat(5_000),
      `{"type":"state.request","a":${'{"a":'.repeat(500)}1${'}'.repeat(500)}}`,
      new Uint8Array([0, 1, 2, 255]),
      new TextEncoder().encode(JSON.stringify(good)),
    ];
    const errorsBefore = jon.of('error').length;
    for (const frame of frames) {
      jon.sendRaw(frame);
      // Under the request rate: these frames are refused for what they are.
      await pause(110);
    }
    await until(`one INVALID_MESSAGE per frame; got ${String(jon.of('error').length - errorsBefore)} of ${String(frames.length)}`, () => jon.of('error').length - errorsBefore >= frames.length);
    expect(jon.of('error').slice(errorsBefore).map((message) => message.code)).toEqual(frames.map(() => 'INVALID_MESSAGE'));
    expect(jon.foreign).toEqual([]);
    expect(jon.isOpen).toBe(true);
    // The session still works.
    const next = await nextRound(jon);
    const bet = await accepted(jon, next.roundId, 1_000);
    jon.send({ type: 'bet.cancel', betId: bet.betId });
    await jon.next('bet.cancelled', (message) => message.betId === bet.betId);
    expect(await checkMoney('after the malformed frames')).toEqual(before);
    expect((await stack.database()).bets.filter((row) => row.amount !== 1_000 && row.playerId === 'x')).toEqual([]);
    jon.close();
  });

  it('a frame larger than the gateway reads (17 KiB) closes the connection with 1009 and moves nothing; the gateway keeps serving', async () => {
    const jon = await connect();
    const before = await checkMoney('before the large frame');
    jon.sendRaw(JSON.stringify({ type: 'state.request', padding: 'x'.repeat(17 * 1024) }));
    expect((await jon.closed).code).toBe(1009);
    const again = await connect();
    expect(again.of('state.sync')[0]?.balance).toBe(before[JON]);
    again.close();
    expect(await checkMoney('after the large frame')).toEqual(before);
  });

  it('a flood of requests is refused (RATE_LIMITED), then the connection is closed with 4003; the bets that passed before are honest', async () => {
    const presse = await connect('sim-presse');
    const before = await checkMoney('before the flood');
    const round = await nextRound(presse);
    const requests = Array.from({ length: 120 }, () => placeMessage(round.roundId, 100, { slot: 1 }));
    for (const request of requests) presse.send(request);
    expect((await presse.closed).code).toBe(4003);
    expect(presse.of('error').filter((message) => message.code === 'RATE_LIMITED').length).toBeGreaterThanOrEqual(20);
    // One slot: at most one of the 120 bets was taken.
    const acceptedCount = presse.of('bet.accepted').length;
    await roundEnd(await connect('sim-presse'), round.roundId).catch(() => undefined);
    const after = await checkMoney('after the flood');
    const database = await stack.database();
    const taken = database.bets.filter((bet) => bet.playerId === 'sim-presse' && bet.roundId === round.roundId && bet.status !== 'REJECTED');
    expect(taken.length).toBeLessThanOrEqual(1);
    expect(acceptedCount).toBeLessThanOrEqual(1);
    expect((before['sim-presse'] ?? 0) - (after['sim-presse'] ?? 0)).toBe(taken.length === 1 && taken[0]?.status === 'LOST' ? 100 : 0);
  });
});

describe('J3-S1 — sessions: reconnection in the middle of a round, two screens, eviction', () => {
  it('a player who loses his connection while the round runs comes back with a fresh token, is told his bet is still ACTIVE, and cashes it out on the new connection', async () => {
    let done = false;
    for (let attempt = 0; attempt < 20 && !done; attempt += 1) {
      const first = await connect('sim-bob');
      const before = (await checkMoney('before the reconnection'))['sim-bob'] ?? 0;
      const round = await nextRound(first);
      const bet = await accepted(first, round.roundId, 1_000);
      await first.next('round.started', (message) => message.roundId === round.roundId);
      first.close();
      const second = await connect('sim-bob');
      const sync = second.of('state.sync')[0];
      const told = [...(sync?.bets ?? []), ...(sync?.previousRoundBets ?? [])].find((entry) => entry.betId === bet.betId);
      // Whatever happened while he was away, he is told about his bet.
      expect(told, 'state.sync after the reconnection does not name the bet').toBeDefined();
      if (told?.status === 'ACTIVE' && sync?.round?.state === 'RUNNING') {
        // The balance shown at the reconnection is the wallet's: the stake is out.
        expect(sync.balance).toBe(before - 1_000);
        const requestId = randomUUID();
        second.send({ type: 'bet.cashout', betId: bet.betId, requestId });
        const answer = await until('answer on the new connection', () => second.received.find((message): message is Of<'bet.cashed'> | Of<'bet.cashout_rejected'> => (message.type === 'bet.cashed' || message.type === 'bet.cashout_rejected') && message.betId === bet.betId));
        await roundEnd(second, round.roundId);
        const after = (await checkMoney('after the reconnection'))['sim-bob'] ?? 0;
        if (answer.type === 'bet.cashed') {
          expect(after).toBe(before - 1_000 + answer.payout);
          done = true;
        } else {
          expect(after).toBe(before - 1_000);
        }
      } else {
        // The round ended while he was away: his bet is LOST, and he is told so.
        expect(told?.status).toBe('LOST');
        expect((await checkMoney('came back after the crash'))['sim-bob']).toBe(before - 1_000);
      }
      second.close();
      await pause(50);
    }
    expect(done, 'never reconnected in time to cash out in twenty rounds').toBe(true);
  });

  it('the connection drops right after bet.place, before any answer: whatever became of the bet, the player who comes back is told, and pays only for a bet he can see', async () => {
    const outcomes: string[] = [];
    for (const delayMs of [0, 2, 8, 25, 80]) {
      const first = await connect('sim-bob');
      const before = (await checkMoney('before the drop'))['sim-bob'] ?? 0;
      const round = await nextRound(first);
      const message = placeMessage(round.roundId, 300);
      first.send(message);
      if (delayMs > 0) await pause(delayMs);
      first.close();
      const second = await connect('sim-bob');
      const sync = second.of('state.sync')[0];
      await roundEnd(second, round.roundId);
      await settled();
      const row = (await stack.database()).bets.find((bet) => bet.requestId === message.requestId);
      const told = [...(sync?.bets ?? []), ...(sync?.previousRoundBets ?? [])].some((entry) => entry.betId === row?.id);
      outcomes.push(`${String(delayMs)} ms: ${row === undefined ? 'no bet' : row.status}${row === undefined ? '' : told ? ', named by the first state.sync' : ', NOT named by the first state.sync'}`);
      // The proof is the count: the tester's books know only what the player was told.
      const after = (await checkMoney(`after a drop ${String(delayMs)} ms after bet.place (${outcomes.at(-1) ?? ''})`))['sim-bob'] ?? 0;
      expect(after, outcomes.at(-1)).toBe(row !== undefined && row.status === 'LOST' ? before - 300 : before);
      second.close();
      await pause(40);
    }
    fact(`drop right after bet.place: ${outcomes.join(' ; ')}`);
  }, 120_000);

  it('a second connection of the same account evicts the first (session.replaced, 4001); the bet placed on the first is cashed on the second; the evicted client coming back with its old token is refused (4002) and its replacement stays', async () => {
    const player = 'sim-deux-ecrans';
    let proven = false;
    for (let attempt = 0; attempt < 12 && !proven; attempt += 1) {
      const before = (await checkMoney('before two screens'))[player] ?? 0;
      const phoneToken = await token(player);
      const phone = await stack.open(phoneToken);
      clientsOf.set(player, [...(clientsOf.get(player) ?? []), phone]);
      await phone.next('state.sync');
      const round = await nextRound(phone);
      const bet = await accepted(phone, round.roundId, 2_500, { autoCashout: 100_000 });
      const laptop = await connect(player);
      expect((await phone.closed).code).toBe(4001);
      expect(phone.received.at(-1)).toEqual({ type: 'session.replaced', code: 'SESSION_REPLACED' });
      // The laptop is told about the bet placed on the phone.
      const sync = laptop.of('state.sync')[0];
      expect([...(sync?.bets ?? []), ...(sync?.previousRoundBets ?? [])].map((entry) => entry.betId)).toContain(bet.betId);
      // The evicted phone comes back with the token it already used: refused, and the laptop is not evicted.
      const back = await stack.open(phoneToken);
      expect((await back.closed).code).toBe(4002);
      expect(back.received).toEqual([{ type: 'error', code: 'UNAUTHENTICATED', requestId: null }]);
      expect(laptop.isOpen).toBe(true);
      // An evicted connection can send nothing more: the socket is closed.
      await laptop.next('round.started', (message) => message.roundId === round.roundId).catch(() => undefined);
      const requestId = randomUUID();
      laptop.send({ type: 'bet.cashout', betId: bet.betId, requestId });
      const answer = await until('answer on the laptop', () => laptop.received.find((message): message is Of<'bet.cashed'> | Of<'bet.cashout_rejected'> => (message.type === 'bet.cashed' || message.type === 'bet.cashout_rejected') && message.betId === bet.betId));
      await roundEnd(laptop, round.roundId);
      const after = (await checkMoney('after two screens'))[player] ?? 0;
      if (answer.type === 'bet.cashed') {
        expect(after).toBe(before - 2_500 + answer.payout);
        proven = true;
      } else {
        expect(after).toBe(before - 2_500);
      }
      expect(laptop.isOpen).toBe(true);
      laptop.close();
      await pause(50);
    }
    expect(proven).toBe(true);
  });

  it('ten connections of one account opened at once: one session survives, the nine others are closed, and nobody is left half-open', async () => {
    const player = 'sim-deux-ecrans';
    const before = await checkMoney('before ten connections');
    const opened = await Promise.all(Array.from({ length: 10 }, async () => stack.open(await token(player))));
    clientsOf.set(player, [...(clientsOf.get(player) ?? []), ...opened]);
    await until('nine of ten closed', () => opened.filter((client) => client.closedWith !== null).length >= 9, 20_000);
    await pause(6_000);
    const alive = opened.filter((client) => client.closedWith === null);
    expect(alive).toHaveLength(1);
    expect(opened.filter((client) => client.closedWith !== null).every((client) => client.closedWith?.code === 4001 || client.closedWith?.code === 4002)).toBe(true);
    // The survivor is a working session.
    const survivor = alive[0] as Client;
    survivor.send({ type: 'state.request' });
    await survivor.next('state.sync', () => true, 10_000, survivor.received.length);
    survivor.close();
    expect(await checkMoney('after ten connections')).toEqual(before);
  }, 60_000);
});

describe('J3-S1 — the session token: expired, forged, of another account, replayed; and where it may be found afterwards', () => {
  const refusedWith4002 = async (candidate: unknown, label: string, version: unknown = PROTOCOL_VERSION): Promise<void> => {
    if (typeof candidate === 'string' && candidate.length > 40) tokens.add(candidate);
    const client = await stack.open(candidate, version);
    const closed = await client.closed;
    expect(closed.code, label).toBe(4002);
    // The player is told ONE thing, whatever failed.
    expect(client.received, label).toEqual([{ type: 'error', code: 'UNAUTHENTICATED', requestId: null }]);
  };

  it('every token that is not a fresh, well-signed token of a demonstration account is refused the same way: error UNAUTHENTICATED, close 4002', async () => {
    const now = Date.now();
    const good = claimsFor(JON, 'Jon Do', now);
    const valid = forgeToken(good);
    const [prefix, payload, signature] = valid.split('.') as [string, string, string];
    const cases: Record<string, unknown> = {
      'expired ten minutes ago': forgeToken(claimsFor(JON, 'Jon Do', now - 900_000)),
      'expired one second ago': forgeToken(claimsFor(JON, 'Jon Do', now - 300_000 - 1_000)),
      'issued one minute in the future': forgeToken(claimsFor(JON, 'Jon Do', now + 60_000)),
      'a life of one day': forgeToken(claimsFor(JON, 'Jon Do', now, 86_400_000)),
      'signature of another secret': forgeToken(good, 'dev-only-not-a-secret:some-other-key-entirely:v9'),
      'signature of the wallet API key': forgeToken(good, 'dev-only-not-a-secret:shivala-simulated-wallet-api:v1'),
      'signature of an empty secret': forgeToken(good, ''),
      'last digit of the signature changed': `${prefix}.${payload}.${signature.slice(0, -1)}${signature.endsWith('0') ? '1' : '0'}`,
      'signature in upper case': `${prefix}.${payload}.${signature.toUpperCase()}`,
      'signature removed': `${prefix}.${payload}.`,
      'signature all zeros': `${prefix}.${payload}.${'0'.repeat(64)}`,
      'payload of Awa under the signature of Jon': `${prefix}.${Buffer.from(JSON.stringify({ ...good, playerId: 'sim-awa-k' })).toString('base64url')}.${signature}`,
      'balance slipped into the payload, signature kept': `${prefix}.${Buffer.from(JSON.stringify({ ...good, balance: 99_000_000 })).toString('base64url')}.${signature}`,
      'a well-signed token with one more claim': forgeToken({ ...good, balance: 99_000_000 }),
      'a well-signed token for an account that does not exist': forgeToken(claimsFor('sim-ghost', 'Ghost', now)),
      'a well-signed token for a player who is not a demonstration account': forgeToken(claimsFor('player-0001', 'Real Player', now)),
      'a well-signed token in another currency': forgeToken({ ...good, currency: 'EUR' }),
      'a well-signed token of another issuer': forgeToken({ ...good, issuer: 'bet360' }),
      'a well-signed token naming another key': forgeToken({ ...good, keyId: 'dev-sim-bet360-2' }),
      'a well-signed token naming a key that is not a simulation key': forgeToken({ ...good, keyId: 'prod-bet360-1' }),
      'a well-signed token without an expiry': forgeToken({ ...good, expiresAtMs: null }),
      'a well-signed token with a text instant': forgeToken({ ...good, issuedAtMs: String(now) }),
      'the reference token of the documentation (expired long ago)': SIMULATED_SESSION_TOKEN_EXAMPLE,
      'two parts': `${prefix}.${payload}`,
      'four parts': `${valid}.${signature}`,
      'another prefix': `shsim2.${payload}.${signature}`,
      'the prefix in upper case': `SHSIM1.${payload}.${signature}`,
      'a JWT with alg none': `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${payload}.`,
      'the player id as token': JON,
      'an empty text': '',
      'a number': 42,
      'null': null,
      'an object': { playerId: JON },
      'an array of a valid token': [valid],
      'a valid token with a space before': ` ${valid}`,
      'a valid token with a line break after': `${valid}\n`,
      'a valid token twice': `${valid}${valid}`,
      '5 000 characters': 'x'.repeat(5_000),
    };
    for (const [label, candidate] of Object.entries(cases)) await refusedWith4002(candidate, label);
    // The control: the token these cases were derived from IS accepted. (It was signed by the
    // tester with the published development key: in simulated mode anyone can — D-097.)
    tokens.add(valid);
    const control = await stack.open(valid);
    clientsOf.set(JON, [...(clientsOf.get(JON) ?? []), control]);
    expect((await control.next('state.sync')).balance).toBe(stack.ledgerBalance(JON));
    control.close();
    await pause(50);
  }, 120_000);

  it('a session.open that tries to NAME the player beside the token is refused whole; so is any first frame that is not session.open', async () => {
    const valid = await token();
    for (const frame of [
      { type: 'session.open', protocolVersion: PROTOCOL_VERSION, token: valid, playerId: 'sim-awa-k' },
      { type: 'session.open', protocolVersion: PROTOCOL_VERSION, token: valid, sessionId: 'sim-session-0001' },
      { type: 'session.open', protocolVersion: PROTOCOL_VERSION, token: valid, onBehalfOf: 'sim-awa-k' },
      { type: 'session.open', protocolVersion: PROTOCOL_VERSION },
      { type: 'state.request' },
      { type: 'bet.place', roundId: 'r-1', slot: 1, amount: 1_000, autoCashout: null, requestId: randomUUID() },
      { type: 'bet.cashout', betId: 'x', requestId: randomUUID() },
    ]) {
      const client = new (await import('./stack.js')).Client(stack.wsUrl);
      await client.opened();
      client.send(frame);
      expect((await client.closed).code, JSON.stringify(frame).slice(0, 80)).toBe(4002);
      expect(client.received).toEqual([{ type: 'error', code: 'UNAUTHENTICATED', requestId: null }]);
    }
    // The token shown in the refused frames was never consumed: it still opens ONE session, as Jon Do.
    const client = await stack.open(valid);
    clientsOf.set(JON, [...(clientsOf.get(JON) ?? []), client]);
    await client.next('state.sync');
    // A second session.open on the open session: refused, and the session stays Jon Do's.
    const awaToken = await token('sim-awa-k');
    client.send({ type: 'session.open', protocolVersion: PROTOCOL_VERSION, token: awaToken });
    await client.next('error', (message) => message.code === 'INVALID_MESSAGE');
    client.send({ type: 'state.request' });
    const sync = await client.next('state.sync', () => true, 10_000, client.received.length);
    expect(sync.balance === null || sync.balance === stack.ledgerBalance(JON)).toBe(true);
    client.close();
  });

  it('a client that says nothing is closed after the delay (4002); a client of another protocol version is closed with 4005 and its token is not read; a token in the URL is refused before any WebSocket exists', async () => {
    const { Client: Socket } = await import('./stack.js');
    const silent = new Socket(stack.wsUrl);
    await silent.opened();
    const started = Date.now();
    expect((await silent.closed).code).toBe(4002);
    expect(Date.now() - started).toBeGreaterThanOrEqual(1_400);
    expect(Date.now() - started).toBeLessThan(4_000);

    for (const version of [PROTOCOL_VERSION - 1, PROTOCOL_VERSION + 1, 1, 999]) {
      const old = await stack.open(await token(), version);
      expect((await old.closed).code, `version ${String(version)}`).toBe(4005);
      expect(old.received).toEqual([]);
    }

    const valid = await token();
    for (const url of [`${stack.wsUrl}?token=${valid}`, `${stack.wsUrl}?a=1`, `${stack.wsUrl}/`, `${stack.wsUrl.replace('/ws', '/')}`, `${stack.wsUrl.replace('/ws', '/internal/v1/bets')}`]) {
      const refused = new Socket(url);
      await expect(refused.opened(), url.replace(valid, '<token>')).rejects.toThrow();
    }
    const response = await fetch(`${stack.gatewayHttpUrl}/ws?token=${valid}`);
    expect(response.status).toBe(404);
  });

  it('a blocked account is told PLAYER_BLOCKED and closed; blocked in the middle of a session, its next bet is refused and nothing is debited', async () => {
    const player = 'sim-bloque';
    const client = await connect(player);
    stack.sim.wallet.ledger.setBlocked(player, true);
    const round = await nextRound(client);
    const refused = await place(client, round.roundId, 1_000);
    expect(refused).toMatchObject({ type: 'bet.rejected', code: 'PLAYER_BLOCKED' });
    client.close();
    await pause(50);
    const again = await stack.open(await token(player));
    expect((await again.closed).code).toBe(4002);
    expect(again.received).toEqual([{ type: 'error', code: 'PLAYER_BLOCKED', requestId: null }]);
    stack.sim.wallet.ledger.setBlocked(player, false);
    expect((await checkMoney('a blocked account'))[player]).toBe(10_000);
  });

  it('THE TOKEN LEAVES NO TRACE: not in Redis (keys, values, streams), not on any Pub/Sub channel, not in the journal of any process, not in the database', async () => {
    await settled();
    expect(tokens.size).toBeGreaterThan(30);
    // The parts that identify a token: the whole text, and its signature (the payload is public by construction).
    const needles = new Set<string>();
    for (const value of tokens) {
      needles.add(value);
      const signature = value.split('.')[2];
      if (signature !== undefined && /^[0-9a-f]{64}$/.test(signature) && !/^0+$/.test(signature)) needles.add(signature);
    }
    const haystacks: Record<string, string> = {};
    // Redis: every key of every type of the logical database of this file.
    const dump: string[] = [];
    for (const key of await stack.redis.keys('*')) {
      dump.push(key);
      const type = await stack.redis.type(key);
      if (type === 'string') dump.push((await stack.redis.get(key)) ?? '');
      else if (type === 'hash') dump.push(JSON.stringify(await stack.redis.hgetall(key)));
      else if (type === 'list') dump.push(JSON.stringify(await stack.redis.lrange(key, 0, -1)));
      else if (type === 'set') dump.push(JSON.stringify(await stack.redis.smembers(key)));
      else if (type === 'zset') dump.push(JSON.stringify(await stack.redis.zrange(key, 0, -1)));
      else if (type === 'stream') dump.push(JSON.stringify(await stack.redis.xrange(key, '-', '+')));
    }
    haystacks['redis'] = dump.join('\n');
    expect(dump.length).toBeGreaterThan(5);
    haystacks['pubsub'] = published.join('\n');
    expect(published.length).toBeGreaterThan(100);
    for (const proc of stack.procs) haystacks[`journal of ${proc.name}`] = `${haystacks[`journal of ${proc.name}`] ?? ''}${proc.output()}`;
    expect(haystacks['journal of gateway']?.length).toBeGreaterThan(10_000);
    // The database: every column of every table, as text.
    const tables = (await stack.pool.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).rows.map((row) => row.tablename);
    const rows: string[] = [];
    for (const table of tables) rows.push(JSON.stringify((await stack.pool.query(`SELECT * FROM "${table}"`)).rows));
    haystacks['database'] = rows.join('\n');

    const found: string[] = [];
    for (const [where, text] of Object.entries(haystacks)) {
      for (const needle of needles) if (text.includes(needle)) found.push(`${where}: ${needle.length === 64 ? 'a signature' : 'a whole token'}`);
      // No fragment either: the fixed prefix followed by a payload never appears.
      if (/shsim1\.[A-Za-z0-9_-]{20,}/.test(text)) found.push(`${where}: something shaped like a simulated token`);
    }
    expect(found).toEqual([]);
    // The journal of the gateway names sessions and players, which is what it is for.
    expect(haystacks['journal of gateway']).toContain('"session_opened"');
    expect(haystacks['journal of gateway']).toContain('TOKEN_SIGNATURE_INVALID');
    expect(haystacks['journal of gateway']).toContain('TOKEN_OLDER_THAN_SESSION');
  });
});

describe('J3-S1 — a round voided while players are in it (the engine is stopped in mid-round, then started again)', () => {
  it('bets ACTIVE in the interrupted round are refunded whole, a bet already cashed keeps its gain, every client stays connected and is told round.voided', async () => {
    const jon = await connect();
    const awa = await connect('sim-awa-k');
    let proven = false;
    for (let attempt = 0; attempt < 8 && !proven; attempt += 1) {
      const before = await checkMoney('before the voided round');
      const round = await nextRound(jon);
      const [stays, early] = await Promise.all([accepted(jon, round.roundId, 30_000, { autoCashout: 100_000 }), accepted(awa, round.roundId, 4_000, { autoCashout: 101 })]);
      await jon.next('round.started', (message) => message.roundId === round.roundId);
      // Awa's automatic cashout at 1.01x is decided a few milliseconds after the start.
      await pause(40);
      await stack.engine.stop('SIGTERM');
      await stack.restartEngine();
      const end = await roundEnd(jon, round.roundId);
      const after = await checkMoney('after the voided round');
      const awaCashed = awa.of('bet.cashed').find((message) => message.betId === early.betId);
      if (end.type === 'round.voided') {
        expect(end.reason).toBe('ENGINE_FAILOVER');
        // Jon: his stake is back, to the franc.
        expect(after[JON]).toBe(before[JON]);
        expect((await stack.database()).bets.find((row) => row.id === stays.betId)?.status).toBe('REFUNDED');
        // Awa: her cashout, if it was decided before the stop, stands (D-037); otherwise she is refunded.
        expect(after['sim-awa-k']).toBe((before['sim-awa-k'] ?? 0) + (awaCashed === undefined ? 0 : 40));
        expect(jon.isOpen && awa.isOpen).toBe(true);
        proven = true;
      } else {
        // The round crashed by itself before the stop took effect.
        expect(after[JON]).toBe((before[JON] ?? 0) - 30_000);
      }
    }
    expect(proven, 'no round was interrupted while it ran').toBe(true);
    // The game goes on after the takeover: a new round, a new bet.
    const round = await nextRound(jon);
    const bet = await accepted(jon, round.roundId, 1_000);
    jon.send({ type: 'bet.cancel', betId: bet.betId });
    await jon.next('bet.cancelled', (message) => message.betId === bet.betId);
    await checkMoney('after the takeover');
    jon.close();
    awa.close();
  }, 240_000);
});
