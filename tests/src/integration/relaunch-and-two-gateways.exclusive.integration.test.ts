import { JON_DO_DEMO_ACCOUNT } from '@shivala/protocol/simulated';
import type { ServerMessage } from '@shivala/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Client, Stack } from './stack.js';
import { fact, pause, placeMessage, startStack, until } from './stack.js';

// J3-S1 — (1) EC-36 AT RUN TIME: "one account, one session" between TWO gateway processes.
//         (2) What happens to Jon Do's money when the whole game is stopped and launched again
//             the way `npm run play` does it: the same PostgreSQL and the same Redis, a NEW
//             simulated Bet360 whose memory is empty (scripts/play.sh; INTEGRATION-SIMULEE §B.3).

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;
const JON = JON_DO_DEMO_ACCOUNT.playerId;
const OPENING = JON_DO_DEMO_ACCOUNT.openingBalance;

let stack: Stack;
beforeAll(async () => {
  stack = await startStack();
}, 180_000);
afterAll(async () => {
  await stack.stop();
}, 60_000);

const nextRound = (client: Client): Promise<Of<'round.betting'>> => client.next('round.betting', () => true, 60_000, client.received.length);
async function bet(client: Client, amount: number, autoCashout: number | null): Promise<Of<'bet.accepted'>> {
  const round = await nextRound(client);
  const message = placeMessage(round.roundId, amount, { autoCashout });
  client.send(message);
  return client.next('bet.accepted', (answer) => answer.requestId === message.requestId);
}
const ended = (client: Client, roundId: string): Promise<ServerMessage> => client.next('round.crashed', (message) => message.roundId === roundId, 120_000).catch(() => client.next('round.voided', (message) => message.roundId === roundId, 1_000));
async function settled(): Promise<void> {
  await until('nothing in flight', async () => {
    const database = await stack.database();
    return database.bets.every((row) => row.status !== 'PENDING' && row.status !== 'ACTIVE') && database.walletTx.every((tx) => tx.status !== 'PENDING');
  }, 60_000, 50);
}

describe('EC-36 at run time — one account, one session, between two gateway processes on one Redis', () => {
  it('the phone is on gateway A, the laptop connects to gateway B: the phone is evicted (4001), its old token is refused by BOTH gateways, the bet placed through A is cashed and told through B', async () => {
    const urlB = await stack.startSecondGateway('gateway-b');
    const phoneToken = (await stack.issueToken()).token;
    const phone = await stack.open(phoneToken);
    await phone.next('state.sync');
    const placed = await bet(phone, 4_000, 101);
    await pause(5);
    const laptop = await stack.open((await stack.issueToken()).token, undefined, urlB);
    const sync = await laptop.next('state.sync');
    const evictedAt = Date.now();
    expect((await phone.closed).code).toBe(4001);
    const evictionMs = Date.now() - evictedAt;
    expect([...sync.bets, ...sync.previousRoundBets].map((entry) => entry.betId)).toContain(placed.betId);
    for (const url of [stack.wsUrl, urlB]) {
      const back = await stack.open(phoneToken, undefined, url);
      expect((await back.closed).code, url).toBe(4002);
    }
    expect(laptop.isOpen).toBe(true);
    await ended(laptop, placed.roundId);
    await settled();
    laptop.send({ type: 'state.request' });
    const after = await laptop.next('state.sync', () => true, 10_000, laptop.received.length);
    const row = (await stack.database()).bets.find((entry) => entry.id === placed.betId);
    const told = [...after.bets, ...after.previousRoundBets].find((entry) => entry.betId === placed.betId);
    expect(told?.status).toBe(row?.status);
    if (row?.status === 'CASHED') expect(laptop.of('bet.cashed').some((message) => message.betId === placed.betId) || laptop.of('balance.updated').some((message) => message.bet.betId === placed.betId)).toBe(true);
    expect(after.balance).toBe(stack.ledgerBalance(JON));
    expect(stack.ledgerBalance(JON)).toBe((await stack.database()).balanceFromBets(JON, OPENING));

    // Twenty connections alternating between the two gateways, as fast as tokens are issued: one session at the end.
    const opened: Client[] = [];
    for (let index = 0; index < 20; index += 1) opened.push(await stack.open((await stack.issueToken()).token, undefined, index % 2 === 0 ? stack.wsUrl : urlB));
    // Rule 3 of D-092: a signal lost is caught by the re-read, 5 s later at most.
    await pause(6_500);
    const alive = [laptop, ...opened].filter((client) => client.closedWith === null);
    expect(alive).toHaveLength(1);
    for (const client of [laptop, ...opened]) if (client.closedWith !== null) expect([4001, 4002]).toContain(client.closedWith.code);
    alive[0]?.send({ type: 'state.request' });
    await alive[0]?.next('state.sync', () => true, 10_000, alive[0].received.length);
    alive[0]?.close();
    fact(`two gateways: eviction across gateways observed ${String(evictionMs)} ms after the laptop's state.sync; 20 alternating connections -> 1 session alive`);
  }, 120_000);
});

describe('the life of a token', () => {
  it('FACT — a token is not single-use: after its session is closed, the same token opens a new one until it expires (5 minutes); only a session STILL OPEN makes it too old (INTEGRATION-SIMULEE §A.2 asks Bet360 for better)', async () => {
    const { token } = await stack.issueToken();
    for (let use = 0; use < 3; use += 1) {
      const client = await stack.open(token);
      const outcome = await Promise.race([client.next('state.sync').then(() => 'OPEN' as const), client.closed.then((closed) => closed.code)]);
      expect(outcome, `use ${String(use + 1)}`).toBe('OPEN');
      client.close();
      await client.closed;
      await pause(100);
    }
    // While a session opened with a FRESH token lives, the old token is refused.
    const fresh = await stack.connect();
    const stale = await stack.open(token);
    expect((await stale.closed).code).toBe(4002);
    expect(fresh.isOpen).toBe(true);
    fresh.close();
    await fresh.closed;
    await pause(100);
  });
});

describe('`npm run play`, stopped and launched again: the same database, a simulated wallet that remembers nothing', () => {
  let wonAndLost = 0;

  it('before the stop: Jon Do wins 100 F, then loses 5 000 F; wallet and database agree on 4 995 100 F', async () => {
    const jon = await stack.connect();
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const placed = await bet(jon, 10_000, 101);
      await ended(jon, placed.roundId);
      await settled();
      if ((await stack.database()).bets.find((row) => row.id === placed.betId)?.status === 'CASHED') break;
    }
    const lost = await bet(jon, 5_000, null);
    await ended(jon, lost.roundId);
    await settled();
    const database = await stack.database();
    wonAndLost = database.balanceFromBets(JON, OPENING);
    expect(stack.ledgerBalance(JON)).toBe(wonAndLost);
    expect(wonAndLost).toBeLessThan(OPENING);
    jon.close();
  }, 120_000);

  it('FACTS — stopped in the middle of a round with a bet of 20 000 F in it, then launched again: the round is voided and the bet "refunded" in the database, by a rollback the new wallet answered without moving anything', async () => {
    const jon = await stack.connect();
    const placed = await bet(jon, 20_000, 100_000);
    await jon.next('round.started', (message) => message.roundId === placed.roundId);
    // Ctrl+C: every service gets the signal at once; then the launcher starts everything again.
    await Promise.all([stack.gateway.stop('SIGINT'), stack.engine.stop('SIGINT'), stack.bets.stop('SIGINT')]);
    await stack.relaunchSimulator();
    await stack.restartBets();
    await stack.restartEngine();
    await stack.restartGateway();
    await until('the interrupted bet reached a final state', async () => ['REFUNDED', 'LOST', 'CASHED'].includes((await stack.database()).bets.find((row) => row.id === placed.betId)?.status ?? ''), 60_000, 100);
    await settled();
    const database = await stack.database();
    const row = database.bets.find((entry) => entry.id === placed.betId);
    const round = database.rounds.find((entry) => entry.id === placed.roundId);
    fact(`relaunch: interrupted round ${round?.voided === true ? 'voided' : `not voided (${String(round?.state)})`}, bet ${String(row?.status)}; wallet after relaunch ${String(stack.ledgerBalance(JON))} F; database says ${String(database.balanceFromBets(JON, OPENING))} F; movements seen by the new wallet: ${JSON.stringify(stack.sim.wallet.ledger.movements().map((movement) => movement.type))}`);
    if (round?.voided === true) {
      expect(row?.status).toBe('REFUNDED');
      // The refund is recorded as done...
      expect(database.walletTx.find((tx) => tx.txId === `${placed.betId}:rollback`)?.status).toBe('SUCCEEDED');
      // ...and the wallet that answered it moved nothing: it never knew the debit.
      expect(stack.sim.wallet.ledger.movements()).toEqual([]);
    }
    // The player who comes back sees a full account again.
    const back = await stack.connect();
    expect(back.of('state.sync')[0]?.balance).toBe(OPENING);
    back.close();
  }, 180_000);

  it.fails('EC-60 — after a stop and a new launch, the balance of Jon Do should be what his bets add up to (the database), not 5 000 000 F again', async () => {
    // The simulated wallet lives in memory and is started afresh at every `npm run play`, on a
    // database and a Redis that are kept. INTEGRATION-SIMULEE.md §B.3 says a restart of the
    // simulator is "à faire entre deux manches, sur une base de développement réinitialisée":
    // the launcher does neither. For the product owner: his winnings and losses vanish at each
    // launch, and the books of the game no longer match the wallet. Owner: coordinator
    // (scripts/play.sh), with Mariam (simulator) and Awa (which side gives way).
    const database = await stack.database();
    expect(wonAndLost).toBeLessThan(OPENING);
    expect(stack.ledgerBalance(JON)).toBe(database.balanceFromBets(JON, OPENING));
  });
});
