import { randomBytes } from 'node:crypto';

import { deriveTxId } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { BullCreditDispatcher, creditJobId } from './credit-queue.js';
import { silentLogger } from './ports.js';
import type { BetsHarness, BetsHarnessOptions } from './testing/harness.js';
import { TEST_SETTINGS, acceptBet, eventually, pause, readBet, readWalletTx, startBetsHarness, walletTxSettles } from './testing/harness.js';

// Integration (CONVENTIONS §8), PLAN J2-M4, D-007: the BullMQ queue that relaunches the
// credits, on a real Redis, with the real service on a real PostgreSQL and the simulated
// wallet. The queue holds no gain: `wallet_tx` does, and the queue is rebuilt from it.

const START_BALANCE = 100_000;

function bullConnection(): { host: string; port: number; db: number; maxRetriesPerRequest: null } {
  const raw = process.env['REDIS_URL'];
  if (raw === undefined || raw === '') throw new Error('REDIS_URL is not set: run these tests with `npm run test:integration` (CONVENTIONS §8)');
  const url = new URL(raw);
  return { host: url.hostname, port: Number(url.port || 6379), db: Number(url.pathname.slice(1) || 0), maxRetriesPerRequest: null };
}

describe('bets service: the BullMQ queue of the credits is only a relaunch mechanism (J2-M4; D-007)', () => {
  let h: BetsHarness | undefined;
  let dispatchers: BullCreditDispatcher[] = [];
  const start = async (options: BetsHarnessOptions = {}): Promise<BetsHarness> => {
    const prefix = `bull-it-${randomBytes(6).toString('hex')}`;
    dispatchers = [];
    h = await startBetsHarness({
      ...options,
      service: {
        creditDispatcher: (worker) => {
          const dispatcher = new BullCreditDispatcher({ connection: bullConnection(), worker, settings: TEST_SETTINGS, logger: silentLogger, prefix });
          dispatchers.push(dispatcher);
          return dispatcher;
        },
      },
    });
    return h;
  };
  afterEach(async () => {
    for (const dispatcher of dispatchers) await dispatcher.obliterate().catch(() => undefined);
    await h?.close();
    h = undefined;
  });

  /** Bets accepted and cashed in a round; the wallet goes down between the debits and the decisions when asked. */
  const cashedBets = async (h: BetsHarness, stakes: readonly number[], multiplierCents: number, walletDown: boolean): Promise<string[]> => {
    const roundId = await h.engine.openRound();
    const bets: string[] = [];
    for (const [index, amount] of stakes.entries()) {
      const playerId = `queue-player-${String(index)}`;
      h.wallet.ledger.setBalance(playerId, START_BALANCE);
      bets.push(await acceptBet(h, roundId, { amount, playerId }));
    }
    await h.engine.startRound();
    if (walletDown) h.wallet.setUnavailable(true);
    for (const betId of bets) await h.engine.decideCashout(betId, { multiplierCents });
    return bets;
  };
  const creditMovements = (h: BetsHarness, betId: string) => h.wallet.ledger.movements().filter((movement) => movement.txId === deriveTxId(betId, 'CREDIT'));

  it('derives a job id BullMQ accepts from the txId of a credit, and from nothing else', () => {
    expect(creditJobId('b-7:credit')).toBe('credit_b-7');
    expect(() => creditJobId('b-7:debit')).toThrow();
    expect(() => creditJobId('not-a-tx-id')).toThrow();
  });

  it('a credit that fails ten times then succeeds, relaunched by the queue: paid once, attempts = 11', async () => {
    const h = await start({ background: false });
    const roundId = await h.engine.openRound();
    const betId = await acceptBet(h, roundId, { amount: 1_000 });
    await h.engine.startRound();
    const creditTxId = deriveTxId(betId, 'CREDIT');
    h.wallet.injectFault({ call: 'credit', txId: creditTxId, times: 10, fault: { kind: 'HTTP_ERROR', status: 503, effect: 'NOT_APPLIED' } });
    await h.engine.decideCashout(betId, { multiplierCents: 137 });

    expect(await walletTxSettles(h, creditTxId)).toEqual({ status: 'SUCCEEDED', attempts: 11, amount: 1_370, walletCode: null });
    expect(h.walletRequests('credit', creditTxId)).toBe(11);
    expect(creditMovements(h, betId)).toHaveLength(1);
    expect(h.balanceOf()).toBe(START_BALANCE - 1_000 + 1_370);
    // Settled: the job left the queue.
    await eventually(() => dispatchers[0]?.size() ?? Promise.resolve(-1), (size) => size === 0);
  });

  it('the queue is emptied by force while the wallet is down: nothing is relaunched any more, until it is rebuilt from wallet_tx — then every gain is paid, once', async () => {
    const h = await start({ background: false, creditTimeoutMs: 150 });
    const stakes = [1_000, 2_500, 333];
    const bets = await cashedBets(h, stakes, 210, true);
    const dispatcher = dispatchers[0];
    if (dispatcher === undefined) throw new Error('no dispatcher');
    for (const betId of bets) await eventually(async () => (await readWalletTx(h.pool, deriveTxId(betId, 'CREDIT')))?.attempts ?? 0, (attempts) => attempts >= 2);
    expect(await dispatcher.size()).toBe(3);

    // Redis loses the queue.
    await dispatcher.obliterate();
    expect(await dispatcher.size()).toBe(0);
    await pause(250);
    const attemptsLost = await Promise.all(bets.map(async (betId) => (await readWalletTx(h.pool, deriveTxId(betId, 'CREDIT')))?.attempts));
    h.wallet.setUnavailable(false);
    await pause(250);
    // Nothing relaunches the credits: the wallet is back and nobody calls it.
    expect(await Promise.all(bets.map(async (betId) => (await readWalletTx(h.pool, deriveTxId(betId, 'CREDIT')))?.attempts))).toEqual(attemptsLost);
    for (const betId of bets) expect(await readWalletTx(h.pool, deriveTxId(betId, 'CREDIT'))).toMatchObject({ status: 'PENDING' });
    // The gains are not lost: they are in the database.
    for (const betId of bets) expect(await readBet(h.pool, betId)).toMatchObject({ status: 'CASHED' });

    // Rebuilt from `wallet_tx`.
    expect(await h.service.rebuildCreditQueue()).toBe(3);
    for (const betId of bets) expect(await walletTxSettles(h, deriveTxId(betId, 'CREDIT'))).toMatchObject({ status: 'SUCCEEDED' });
    for (const [index, betId] of bets.entries()) {
      expect(creditMovements(h, betId)).toHaveLength(1);
      const stake = stakes[index] ?? 0;
      expect(h.balanceOf(`queue-player-${String(index)}`)).toBe(START_BALANCE - stake + Math.floor((stake * 210) / 100));
    }
    // Rebuilding again, with nothing pending, queues nothing.
    expect(await h.service.rebuildCreditQueue()).toBe(0);
    await eventually(() => dispatcher.size(), (size) => size === 0);
  });

  it('the background loop of a running service rebuilds a lost queue by itself, and a restarted service rebuilds it first', async () => {
    const h = await start({ creditTimeoutMs: 150 });
    const bets = await cashedBets(h, [700, 900], 300, true);
    const dispatcher = dispatchers[0];
    if (dispatcher === undefined) throw new Error('no dispatcher');
    await eventually(() => dispatcher.size(), (size) => size === 2);
    await dispatcher.obliterate();
    // The loop puts the two jobs back without anyone asking.
    await eventually(() => dispatcher.size(), (size) => size === 2);
    await h.service.stop();
    await dispatcher.obliterate().catch(() => undefined);

    h.wallet.setUnavailable(false);
    const restarted = h.newService({
      creditDispatcher: (worker) => {
        const next = new BullCreditDispatcher({ connection: bullConnection(), worker, settings: TEST_SETTINGS, logger: silentLogger, prefix: `bull-it-${randomBytes(6).toString('hex')}` });
        dispatchers.push(next);
        return next;
      },
    });
    await restarted.recover();
    for (const betId of bets) {
      expect(await walletTxSettles(h, deriveTxId(betId, 'CREDIT'))).toMatchObject({ status: 'SUCCEEDED' });
      expect(creditMovements(h, betId)).toHaveLength(1);
    }
  });
});
