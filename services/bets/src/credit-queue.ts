import { parseTxId } from '@shivala/protocol';
import type { ConnectionOptions } from 'bullmq';
import { Queue, Worker } from 'bullmq';

import type { CreditDispatcher, CreditWorker } from './credits.js';
import type { BetsLogger, BetsSettings } from './ports.js';

/**
 * `CreditDispatcher` on BullMQ (D-007, SPEC §2): one job per credit to deliver, retried by
 * the queue with a pause that doubles up to `creditRetryMaxMs`, without limit of attempts.
 *
 * The queue is ONLY a relaunch mechanism. The truth is `wallet_tx`: a job holds the `txId` of
 * a credit and nothing else, an attempt reads the amount and the player in the database, and a
 * job whose credit is already settled does nothing. If Redis loses the queue, `rebuild()` puts
 * a job back for every credit still `PENDING` in `wallet_tx`; the background loop of the
 * service calls it periodically, and a restarted service calls it first.
 *
 * Several replicas may run a worker on the same queue: BullMQ gives a job to one of them, and
 * should two attempts ever overlap, the derived `txId` makes the wallet apply one movement.
 *
 * Redis must be configured never to evict keys (`maxmemory-policy noeviction`, D-007).
 */

/** Queue name (BullMQ forbids `:` in it). */
export const CREDIT_QUEUE_NAME = 'shivala-credits';

/** A job name, for the operator who reads the queue. */
const JOB_NAME = 'credit';

/** BullMQ forbids `:` in a custom job id: `<betId>:credit` becomes `credit_<betId>`. */
export function creditJobId(txId: string): string {
  const parsed = parseTxId(txId);
  if (parsed === null || parsed.type !== 'CREDIT') throw new Error('creditJobId: not the txId of a credit');
  return `credit_${parsed.betId}`;
}

class CreditNotSettledError extends Error {
  override readonly name = 'CreditNotSettledError';
}

export interface BullCreditDispatcherOptions {
  /** Connection settings of BullMQ (it opens its own connections, one of them blocking). */
  readonly connection: ConnectionOptions;
  readonly worker: CreditWorker;
  readonly settings: Pick<BetsSettings, 'creditRetryInitialMs' | 'creditRetryMaxMs'>;
  readonly logger: BetsLogger;
  /** Prefix of the keys of the queue in Redis. Default: BullMQ's (`bull`). */
  readonly prefix?: string;
  /** Credits attempted in parallel by this replica. Default 8. */
  readonly concurrency?: number;
}

export class BullCreditDispatcher implements CreditDispatcher {
  readonly #queue: Queue<{ readonly txId: string }>;
  readonly #runner: Worker<{ readonly txId: string }>;
  readonly #worker: CreditWorker;
  readonly #logger: BetsLogger;
  #closed = false;

  constructor(options: BullCreditDispatcherOptions) {
    const { settings } = options;
    this.#worker = options.worker;
    this.#logger = options.logger;
    const shared = { connection: options.connection, ...(options.prefix === undefined ? {} : { prefix: options.prefix }) };
    this.#queue = new Queue(CREDIT_QUEUE_NAME, {
      ...shared,
      defaultJobOptions: {
        // Until the wallet gives a final answer (SPEC §6): the job never fails for good.
        attempts: Number.MAX_SAFE_INTEGER,
        backoff: { type: 'custom' },
        // A settled job leaves the queue: its id is free again, which `rebuild()` relies on.
        removeOnComplete: true,
        removeOnFail: true,
      },
    });
    this.#runner = new Worker(
      CREDIT_QUEUE_NAME,
      async (job) => {
        if ((await this.#worker.attempt(job.data.txId)) !== 'SETTLED') throw new CreditNotSettledError(job.data.txId);
      },
      {
        ...shared,
        concurrency: options.concurrency ?? 8,
        settings: {
          backoffStrategy: (attemptsMade: number): number => Math.min(settings.creditRetryInitialMs * 2 ** Math.min(Math.max(attemptsMade - 1, 0), 30), settings.creditRetryMaxMs),
        },
      },
    );
    // A failed attempt is the normal path of a retry; anything else is logged, never thrown.
    this.#runner.on('failed', (job, error) => {
      if (!(error instanceof CreditNotSettledError)) this.#logger.error('credit_job_failed', { txId: job?.data.txId ?? null, error: error.name });
    });
    this.#runner.on('error', (error) => {
      this.#logger.warn('credit_queue_error', { error: error.name });
    });
    this.#queue.on('error', (error) => {
      this.#logger.warn('credit_queue_error', { error: error.name });
    });
  }

  schedule(txId: string): void {
    this.#add(txId).catch((error: unknown) => {
      // The credit is in `wallet_tx`: the next `rebuild()` queues it.
      this.#logger.warn('credit_not_queued', { txId, error: error instanceof Error ? error.name : 'unknown' });
    });
  }

  async rebuild(): Promise<number> {
    const pending = await this.#worker.pending();
    if (this.#closed) return pending.length;
    // Adding a job whose id is already in the queue does nothing: only the lost ones come back.
    for (const credit of pending) await this.#add(credit.txId);
    return pending.length;
  }

  /** Number of jobs the queue holds, whatever their state. For tests and for an operator. */
  async size(): Promise<number> {
    const counts = await this.#queue.getJobCounts('waiting', 'active', 'delayed', 'prioritized', 'waiting-children');
    return Object.values(counts).reduce((sum, count) => sum + count, 0);
  }

  /** Empties the queue by force, as a Redis that lost it would: nothing of the credits is lost, `rebuild()` restores it. For tests and for an operator. */
  async obliterate(): Promise<void> {
    await this.#queue.obliterate({ force: true });
  }

  async close(): Promise<void> {
    this.#closed = true;
    await this.#runner.close();
    await this.#queue.close();
  }

  async #add(txId: string): Promise<void> {
    if (this.#closed) return;
    await this.#queue.add(JOB_NAME, { txId }, { jobId: creditJobId(txId) });
  }
}
