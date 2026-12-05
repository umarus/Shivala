import { performance } from 'node:perf_hooks';

import type { RefusedCredit } from '@shivala/protocol';
import { refusedCreditSchema } from '@shivala/protocol';
import type pg from 'pg';
import * as v from 'valibot';

import type { AlertSink, BetsLogger, BetsSettings, LogContext } from './ports.js';
import type { PendingCreditRow } from './store.js';
import { countWalletTxAttempt, findPendingCredits, findRefusedCredits, inTransaction, recordWalletTxAnswer } from './store.js';
import type { BetsWallet } from './bets-wallet.js';
import { CREDIT_ANSWER_RULES, creditAnswerKey } from './wallet-outcomes.js';

/**
 * Delivery of the gains (PLAN J2-M4; SPEC §6; D-007, D-025, D-062, D-066, D-070).
 *
 * A gain exists from the transaction that makes its bet `CASHED` and records its `CREDIT` row
 * in `wallet_tx`, status `PENDING`. `wallet_tx` IS the persistent queue: a credit to send is
 * such a row, whatever happens to this process or to Redis. What relaunches the attempts — the
 * in-process loop below, or the BullMQ queue of `credit-queue.ts` — holds no gain: it is
 * rebuilt from `wallet_tx` (`CreditDispatcher.rebuild`).
 *
 * `CreditWorker.attempt` is ONE request to the wallet for one credit:
 *  - the attempt is counted in `wallet_tx.attempts` BEFORE the request is sent (D-070);
 *  - the `txId` is derived from the bet (D-034): however many times the request is sent, by
 *    however many replicas, the wallet applies one movement at most;
 *  - what the answer makes of the row is read in `CREDIT_ANSWER_RULES`, and nowhere else.
 */

export type CreditAttemptResult =
  /** The wallet gave a final answer, recorded now or earlier (possibly by another replica). */
  | 'SETTLED'
  /** No final answer: the same request is to be sent again. */
  | 'RETRY';

export interface CreditWorkerDependencies {
  readonly pool: pg.Pool;
  /** The wallet of the operator of each credit (J6-M3). */
  readonly wallet: BetsWallet;
  readonly alerts: AlertSink;
  readonly logger: BetsLogger;
  readonly settings: Pick<BetsSettings, 'creditAlertAfterMs'>;
  /** Called when the wallet applied the credit (`OK`), with the balance of that very answer. */
  readonly onDelivered?: (credit: PendingCreditRow, balance: number) => void;
}

const toContext = (entry: RefusedCredit): LogContext => ({ ...entry });

export class CreditWorker {
  readonly #deps: CreditWorkerDependencies;
  /** Credits already reported as unreadable or as pending for too long: one alert per credit and process. */
  readonly #unreadableAlerted = new Set<string>();
  readonly #lateAlerted = new Set<string>();

  constructor(deps: CreditWorkerDependencies) {
    this.#deps = deps;
  }

  /** Credits still to deliver, oldest first. */
  pending(): Promise<readonly PendingCreditRow[]> {
    return findPendingCredits(this.#deps.pool);
  }

  /** One attempt for the credit `txId`. Rejects only on an infrastructure failure of the database. */
  async attempt(txId: string): Promise<CreditAttemptResult> {
    const { pool, wallet, alerts, logger } = this.#deps;
    const [credit] = await findPendingCredits(pool, txId);
    if (credit === undefined) return 'SETTLED';
    // D-070: counted before the request leaves. `false`: settled meanwhile by another replica.
    if (!(await countWalletTxAttempt(pool, txId))) return 'SETTLED';

    const answer = await wallet.credit(credit, { txId, playerId: credit.playerId, roundId: credit.roundId, betId: credit.betId, amount: credit.amount });
    const rule = CREDIT_ANSWER_RULES[creditAnswerKey(answer)];
    const walletCode = answer.outcome === 'REFUSED' || answer.outcome === 'ERROR' ? answer.code : null;
    const context = { txId, betId: credit.betId, roundId: credit.roundId, call: 'credit', walletCode, attempts: credit.attempts + 1 };

    if (rule.creditStatus === 'PENDING') {
      let firstOccurrence: boolean;
      if (walletCode === null) {
        firstOccurrence = !this.#unreadableAlerted.has(txId);
        this.#unreadableAlerted.add(txId);
      } else {
        // The code of a rejected request is kept on the row: the alert is raised once per
        // credit, by whichever replica records the first rejection, restarts included.
        firstOccurrence = await inTransaction(pool, async (client) => {
          const { rows } = await client.query<{ wallet_code: string | null }>(`SELECT wallet_code FROM wallet_tx WHERE tx_id = $1 AND status = 'PENDING' FOR UPDATE`, [txId]);
          if (rows[0] === undefined) return false;
          await recordWalletTxAnswer(client, txId, 'PENDING', walletCode);
          return rows[0].wallet_code === null;
        });
      }
      if (firstOccurrence) for (const code of rule.alerts) alerts.raise({ code, context });
      this.#reportIfLate(credit);
      logger.warn('credit_unsettled', { ...context, outcome: answer.outcome });
      return 'RETRY';
    }

    // Final answer. The database records a refused credit in the state of the gains to pay,
    // with its deadline, in the same transaction (trigger of `wallet_tx`, D-066).
    const recorded = await recordWalletTxAnswer(pool, txId, rule.creditStatus, walletCode);
    this.#unreadableAlerted.delete(txId);
    this.#lateAlerted.delete(txId);
    if (answer.outcome === 'OK') this.#deps.onDelivered?.(credit, answer.balance);
    if (recorded && rule.alerts.length > 0) {
      const due = (await findRefusedCredits(pool, false)).find((entry) => entry.txId === txId);
      for (const code of rule.alerts) {
        // `CREDIT_REFUSED_PAYOUT_DUE` carries what customer service needs to act (`refusedCreditSchema`).
        const payload = code === 'CREDIT_REFUSED_PAYOUT_DUE' && due !== undefined && v.is(refusedCreditSchema, due) ? toContext(due) : context;
        alerts.raise({ code, context: payload });
      }
    }
    logger.info('credit_settled', { ...context, status: rule.creditStatus });
    return 'SETTLED';
  }

  /** `CREDIT_PENDING_TOO_LONG` for every credit still pending beyond its threshold (SPEC §6). Returns the credits reported now. */
  async reportLateCredits(): Promise<readonly string[]> {
    const reported: string[] = [];
    for (const credit of await this.pending()) if (this.#reportIfLate(credit)) reported.push(credit.txId);
    return reported;
  }

  #reportIfLate(credit: PendingCreditRow): boolean {
    const threshold = this.#deps.settings.creditAlertAfterMs ?? credit.alertAfterMs;
    if (credit.ageMs < threshold || this.#lateAlerted.has(credit.txId)) return false;
    this.#lateAlerted.add(credit.txId);
    this.#deps.alerts.raise({ code: 'CREDIT_PENDING_TOO_LONG', context: { txId: credit.txId, betId: credit.betId, roundId: credit.roundId, amount: credit.amount, attempts: credit.attempts, pendingMs: credit.ageMs } });
    return true;
  }
}

/**
 * What relaunches the attempts of the pending credits. It owns no gain: everything it knows
 * can be lost, `rebuild()` finds every credit to deliver again in `wallet_tx`.
 */
export interface CreditDispatcher {
  /** A credit was just recorded (transaction committed): have it sent now. Never throws. */
  schedule(txId: string): void;
  /**
   * Makes sure every `PENDING` credit of `wallet_tx` is on its way to an attempt: called at
   * start-up and by the background loop. Returns the number of credits still pending.
   */
  rebuild(): Promise<number>;
  /** Stops relaunching and waits for the attempt in flight. */
  close(): Promise<void>;
}

interface RetryState {
  nextAttemptAt: number;
  delayMs: number;
}

/**
 * In-process dispatcher: reads the pending credits in `wallet_tx` and sends those that are
 * due, one after the other, with a pause that doubles between two attempts of the same credit
 * up to `creditRetryMaxMs`, without limit of time. The pauses live in memory on purpose: after
 * a restart the first replay is immediate. Needs nothing but the database.
 */
export class LocalCreditDispatcher implements CreditDispatcher {
  readonly #worker: CreditWorker;
  readonly #settings: Pick<BetsSettings, 'creditRetryInitialMs' | 'creditRetryMaxMs'>;
  readonly #logger: BetsLogger;
  readonly #retries = new Map<string, RetryState>();
  #running: Promise<number> | null = null;
  #again = false;
  #closed = false;

  constructor(worker: CreditWorker, settings: Pick<BetsSettings, 'creditRetryInitialMs' | 'creditRetryMaxMs'>, logger: BetsLogger) {
    this.#worker = worker;
    this.#settings = settings;
    this.#logger = logger;
  }

  schedule(): void {
    this.rebuild().catch((error: unknown) => {
      this.#logger.error('credit_run_failed', { message: error instanceof Error ? error.message : 'unknown' });
    });
  }

  rebuild(): Promise<number> {
    if (this.#closed) return Promise.resolve(0);
    if (this.#running !== null) {
      this.#again = true;
      return this.#running;
    }
    const running = this.#runOnce().finally(() => {
      this.#running = null;
      if (this.#again && !this.#closed) {
        this.#again = false;
        this.schedule();
      }
    });
    this.#running = running;
    return running;
  }

  /** Forgets the pauses: the next run replays every pending credit at once. For tests and for an operator. */
  resetBackoff(): void {
    this.#retries.clear();
  }

  async close(): Promise<void> {
    this.#closed = true;
    await this.#running?.catch(() => undefined);
  }

  async #runOnce(): Promise<number> {
    const credits = await this.#worker.pending();
    let pending = credits.length;
    for (const credit of credits) {
      if (this.#closed) break;
      const retry = this.#retries.get(credit.txId);
      if (retry !== undefined && performance.now() < retry.nextAttemptAt) continue;
      if ((await this.#worker.attempt(credit.txId)) === 'SETTLED') {
        this.#retries.delete(credit.txId);
        pending -= 1;
        continue;
      }
      const next = retry ?? { nextAttemptAt: 0, delayMs: this.#settings.creditRetryInitialMs };
      next.nextAttemptAt = performance.now() + next.delayMs;
      next.delayMs = Math.min(next.delayMs * 2, this.#settings.creditRetryMaxMs);
      this.#retries.set(credit.txId, next);
    }
    return pending;
  }
}
