import { performance } from 'node:perf_hooks';

import { deriveTxId } from '@shivala/protocol';
import type pg from 'pg';

import type { AlertSink, BetsLogger, BetsSettings } from './ports.js';
import type { PendingRollbackRow } from './store.js';
import { countWalletTxAttempt, findPendingRollbacks, recordWalletTxAnswer } from './store.js';
import type { BetsWallet } from './bets-wallet.js';
import { ROLLBACK_ANSWER_RULES, ROLLBACK_REPLAY_ALERT, rollbackAnswerKey } from './wallet-outcomes.js';

/**
 * Sends the rollbacks recorded in `wallet_tx` and replays them until the wallet gives a final
 * answer, without limit of time (SPEC §6; D-057, W-4). The database is the queue: a rollback
 * to send is a `ROLLBACK` row in status `PENDING`, so a restarted service, or another replica,
 * picks up where this one stopped. Two replicas may send the same rollback: same `txId`, one
 * movement at most (D-034), and the first recorded answer wins.
 *
 * W-2 — a rollback never overtakes the debit it cancels on our side. When the debit never
 * answered (bet refused at the close of betting), the rollback waits for the end of the
 * attempt: at once when this process ran EVERY attempt counted for the bet and knows that none
 * is running, otherwise `debitAttemptBoundMs` after the bet was refused (no attempt is counted
 * after that instant, W-1, and none lasts longer than the timeout of the call).
 */

export interface RollbackWorkerDependencies {
  readonly pool: pg.Pool;
  /** The wallet of the operator of each rollback (J6-M3). */
  readonly wallet: BetsWallet;
  readonly alerts: AlertSink;
  readonly logger: BetsLogger;
  readonly settings: Pick<BetsSettings, 'debitAttemptBoundMs' | 'rollbackRetryInitialMs' | 'rollbackRetryMaxMs'>;
  /**
   * What this process knows of the debit attempts it ran itself for a bet: how many it
   * counted, and whether one is still running. `null`: it never ran any.
   */
  readonly localDebitAttempts: (betId: string) => { readonly counted: number; readonly inFlight: boolean } | null;
  /** Called when the wallet applied a rollback (`OK`), with the balance of that very answer (display only). */
  readonly onBalance?: (operatorId: string, playerId: string, balance: number, betId: string) => void;
}

export interface RollbackRunReport {
  /** Rollbacks sent during this run. */
  readonly sent: number;
  /** Rollbacks settled during this run (final answer recorded). */
  readonly settled: number;
  /** Rollbacks still pending after this run. */
  readonly pending: number;
}

interface RetryState {
  nextAttemptAt: number;
  delayMs: number;
  alerted: boolean;
}

export class RollbackWorker {
  readonly #deps: RollbackWorkerDependencies;
  /** Pauses between attempts, per `txId`. Lost at a restart on purpose: the first replay is immediate. */
  readonly #retries = new Map<string, RetryState>();
  #running: Promise<RollbackRunReport> | null = null;
  #again = false;

  constructor(deps: RollbackWorkerDependencies) {
    this.#deps = deps;
  }

  /** Sends every rollback that is due now. Concurrent calls share one run, followed by another one. */
  run(): Promise<RollbackRunReport> {
    if (this.#running !== null) {
      this.#again = true;
      return this.#running;
    }
    const running = this.#runOnce().finally(() => {
      this.#running = null;
      if (this.#again) {
        this.#again = false;
        this.run().catch((error: unknown) => {
          this.#deps.logger.error('rollback_run_failed', { message: error instanceof Error ? error.message : 'unknown' });
        });
      }
    });
    this.#running = running;
    return running;
  }

  /** Forgets the pauses: the next run replays every pending rollback at once. For tests and for an operator. */
  resetBackoff(): void {
    this.#retries.clear();
  }

  async #runOnce(): Promise<RollbackRunReport> {
    const rollbacks = await findPendingRollbacks(this.#deps.pool);
    let sent = 0;
    let settled = 0;
    for (const rollback of rollbacks) {
      if (!this.#isDue(rollback)) continue;
      sent += 1;
      if (await this.#send(rollback)) settled += 1;
    }
    return { sent, settled, pending: rollbacks.length - settled };
  }

  #isDue(rollback: PendingRollbackRow): boolean {
    const retry = this.#retries.get(rollback.txId);
    if (retry !== undefined && performance.now() < retry.nextAttemptAt) return false;
    // W-2: only a debit that never answered may still be running somewhere on our side.
    if (rollback.debitStatus !== 'UNRESOLVED' || rollback.debitWalletCode !== null) return true;
    const local = this.#deps.localDebitAttempts(rollback.betId);
    if (local?.inFlight === true) return false;
    // Every attempt counted in the database is ours and none is running: the debit is over.
    if (local !== null && local.counted >= rollback.debitAttempts) return true;
    // Attempts of another replica, or of a previous life of this one: wait for their upper bound.
    return rollback.ageMs >= this.#deps.settings.debitAttemptBoundMs;
  }

  /** One attempt. Returns `true` when the rollback is settled. */
  async #send(rollback: PendingRollbackRow): Promise<boolean> {
    const { pool, wallet, alerts, logger } = this.#deps;
    if (!(await countWalletTxAttempt(pool, rollback.txId))) {
      return true; // settled meanwhile by another replica
    }
    const answer = await wallet.rollback(rollback, { txId: rollback.txId, originalTxId: deriveTxId(rollback.betId, 'DEBIT'), playerId: rollback.playerId });

    
    if (answer.outcome === 'OK' || answer.outcome === 'REFUSED') {
      const rule = ROLLBACK_ANSWER_RULES[rollbackAnswerKey(answer, rollback.debitStatus)];
      const code = answer.outcome === 'REFUSED' ? answer.code : null;
      const recorded = await recordWalletTxAnswer(pool, rollback.txId, rule.rollbackStatus, code);
      if (recorded && rule.alert !== null) {
        alerts.raise({ code: rule.alert, context: { txId: rollback.txId, betId: rollback.betId, call: 'rollback', walletCode: code } });
      }
      this.#retries.delete(rollback.txId);
      // After the answer is recorded: whoever is told reads the bet with its movement settled.
      if (answer.outcome === 'OK') this.#deps.onBalance?.(rollback.operatorId, rollback.playerId, answer.balance, rollback.betId);
      logger.info('rollback_settled', { txId: rollback.txId, status: rule.rollbackStatus, attempts: rollback.attempts + 1 });
      return true;
    }

    // Not settled: replayed later with the same txId, without limit of time (W-4).
    const retry = this.#retries.get(rollback.txId) ?? { nextAttemptAt: 0, delayMs: this.#deps.settings.rollbackRetryInitialMs, alerted: false };
    retry.nextAttemptAt = performance.now() + retry.delayMs;
    retry.delayMs = Math.min(retry.delayMs * 2, this.#deps.settings.rollbackRetryMaxMs);
    const rejected = answer.outcome === 'ERROR';
    const unreadable = answer.outcome === 'UNKNOWN' && answer.reason === 'INVALID_RESPONSE';
    if (rejected) {
      await recordWalletTxAnswer(pool, rollback.txId, 'PENDING', answer.code);
    }
    if ((rejected || unreadable) && !retry.alerted) {
      // D-049, D-050: alert at the first occurrence, the replays go on.
      retry.alerted = true;
      alerts.raise({ code: ROLLBACK_REPLAY_ALERT, context: { txId: rollback.txId, betId: rollback.betId, call: 'rollback', walletCode: rejected ? answer.code : null } });
    }
    this.#retries.set(rollback.txId, retry);
    logger.warn('rollback_unsettled', { txId: rollback.txId, outcome: answer.outcome, attempts: rollback.attempts + 1 });
    return false;
  }
}
