import { randomUUID } from 'node:crypto';

import { gameConfigSnapshotSchema, REDIS_KEYS, validate } from '@shivala/protocol';

import { createSystemClock } from './clock.js';
import type { Clock } from './clock.js';
import { EngineRuntime } from './engine-runtime.js';
import type { EngineRuntimeOptions, RuntimeStopReason } from './engine-runtime.js';
import { silentLogger } from './logger.js';
import type { EngineLogger } from './logger.js';
import { acquireActiveLock, releaseActiveLock, renewActiveLock } from './redis/active-lock.js';
import { readStartupPosition } from './redis/startup.js';
import { createSystemScheduler } from './scheduler.js';
import type { Scheduler } from './scheduler.js';
import { EngineStartupError } from './seed-source.js';

/**
 * Active engine and standby (PLAN J3-K1; ARCHITECTURE §5; D-059). Every engine process is a
 * CANDIDATE: it waits as a standby, tries to take the active lock at a regular pace, and the
 * day it gets it — the active engine was stopped, killed, frozen or cut off from Redis for
 * longer than the life of the lock — it becomes the active engine:
 *
 *   lock taken (the epoch is incremented in the same atomic step)
 *     -> position read (configuration, cursors, round left unfinished)
 *     -> the assembled engine starts: it takes the interrupted round over (`round-machine.ts`:
 *        voided if it was in BETTING or RUNNING, settled otherwise), then opens a round.
 *
 * The takeover itself is the one of every engine that starts (D-086 point 3): the lock adds
 * nothing to it but the answer to "who starts, and when".
 *
 * A candidate is active ONCE. When its engine stops (asked to, deposed, write error, lock
 * lost), the candidate is finished: it frees the lock if it still holds it and resolves
 * `stopped`. It never comes back by itself: the process around it decides (J3-K2) — an engine
 * that failed for a reason it does not understand must not take rounds over in a loop.
 *
 * TWO ACTIVE ENGINES. The lock alone would not prevent them (a holder frozen for longer than
 * the life of its lock wakes up believing it holds it). The epoch does: the standby that takes
 * the lock takes the epoch with it, and from that instant not one write of the former holder
 * lands (`scripts.ts`). The former holder learns it at its next write (`STALE_EPOCH`) or at
 * its next renewal (`LOCK_LOST`), and stops.
 *
 * SECRECY (SPEC §3). The three durations below are constants of the process. A standby holds
 * no round and reads nothing of one; it sends Redis two kinds of commands, at a constant pace:
 * the read of the configuration and the claim of the lock.
 *
 * BURNT EPOCH (D-078 point 5). The configuration is read BEFORE the lock is claimed: a
 * candidate without a valid configuration takes neither the lock nor an epoch. Any other
 * start-up refusal (cursors that disagree, a seed chain that is not the one of the interrupted
 * round...) is found after the epoch is taken: that epoch is used by nobody, which is harmless
 * (an epoch only ever needs to be higher than the previous one), and the lock is freed at once.
 */

export interface EngineCandidateOptions extends Omit<EngineRuntimeOptions, 'engineEpoch'> {
  /** Life of the lock, in milliseconds: how long a dead active engine keeps the place. */
  readonly lockLifeMs?: number;
  /** Pace at which the active engine renews the lock. Several renewals fit in one life. */
  readonly lockRenewIntervalMs?: number;
  /** Pace at which a standby tries to take the lock. */
  readonly lockAcquireIntervalMs?: number;
  /** What this candidate writes in the lock: unique per candidate. Defaults to a random identifier. */
  readonly holderId?: string;
}

/**
 * Defaults: a dead engine is replaced within `lockLifeMs + lockAcquireIntervalMs` (3.5 s), far
 * below the 10 s of ARCHITECTURE §5; two renewals may be lost before the lock is.
 */
const DEFAULT_LOCK_LIFE_MS = 3_000;
const DEFAULT_LOCK_RENEW_INTERVAL_MS = 1_000;
const DEFAULT_LOCK_ACQUIRE_INTERVAL_MS = 500;

export type CandidateRole = 'IDLE' | 'STANDBY' | 'ACTIVE' | 'STOPPED';

/**
 * Why a candidate is finished. `STOPPED`: asked to. `LOCK_LOST`: it could not keep the lock.
 * `STARTUP_REFUSED`: it took the lock and its engine must not start (see `startupErrorCode`).
 * Otherwise the reason its engine stopped.
 */
export type CandidateStopReason = RuntimeStopReason | 'LOCK_LOST' | 'STARTUP_REFUSED';

export class EngineCandidate {
  readonly #options: EngineCandidateOptions;
  readonly #clock: Clock;
  readonly #scheduler: Scheduler;
  readonly #logger: EngineLogger;
  readonly #holderId: string;
  readonly #lockLifeMs: number;
  readonly #renewIntervalMs: number;
  readonly #acquireIntervalMs: number;

  #role: CandidateRole = 'IDLE';
  #runtime: EngineRuntime | null = null;
  #engineEpoch: number | null = null;
  #stopReason: CandidateStopReason | null = null;
  #startupErrorCode: string | null = null;
  #holdsLock = false;
  #lastRenewedAt = 0;
  #attempting = false;
  #renewing = false;
  #waitingForConfig = false;
  #stopAcquiring: (() => void) | null = null;
  #stopRenewing: (() => void) | null = null;
  #finishing: Promise<void> | null = null;
  readonly #active: Promise<EngineRuntime | null>;
  #resolveActive: (runtime: EngineRuntime | null) => void = () => undefined;
  readonly #stopped: Promise<CandidateStopReason>;
  #resolveStopped: (reason: CandidateStopReason) => void = () => undefined;

  constructor(options: EngineCandidateOptions) {
    this.#options = options;
    this.#clock = options.clock ?? createSystemClock();
    this.#scheduler = options.scheduler ?? createSystemScheduler();
    this.#logger = options.logger ?? silentLogger;
    this.#holderId = options.holderId ?? randomUUID();
    this.#lockLifeMs = options.lockLifeMs ?? DEFAULT_LOCK_LIFE_MS;
    this.#renewIntervalMs = options.lockRenewIntervalMs ?? DEFAULT_LOCK_RENEW_INTERVAL_MS;
    this.#acquireIntervalMs = options.lockAcquireIntervalMs ?? DEFAULT_LOCK_ACQUIRE_INTERVAL_MS;
    for (const duration of [this.#lockLifeMs, this.#renewIntervalMs, this.#acquireIntervalMs]) {
      if (!Number.isSafeInteger(duration) || duration < 1) {
        throw new EngineStartupError('INVALID_LOCK_SETTINGS', 'the durations of the active lock must be integers >= 1 ms');
      }
    }
    if (this.#renewIntervalMs * 2 > this.#lockLifeMs) {
      throw new EngineStartupError('INVALID_LOCK_SETTINGS', 'the lock must live at least two renewal intervals');
    }
    this.#active = new Promise((resolve) => {
      this.#resolveActive = resolve;
    });
    this.#stopped = new Promise((resolve) => {
      this.#resolveStopped = resolve;
    });
  }

  get role(): CandidateRole {
    return this.#role;
  }

  /** What this candidate writes in the lock. */
  get holderId(): string {
    return this.#holderId;
  }

  /** The epoch taken with the lock, or `null` while the candidate has never held it. */
  get engineEpoch(): number | null {
    return this.#engineEpoch;
  }

  /** The engine of this candidate once it is active, `null` before. */
  get runtime(): EngineRuntime | null {
    return this.#runtime;
  }

  get stopReason(): CandidateStopReason | null {
    return this.#stopReason;
  }

  /** Code of the `EngineStartupError` behind `STARTUP_REFUSED`, or `null`. */
  get startupErrorCode(): string | null {
    return this.#startupErrorCode;
  }

  /** Resolves with the engine when this candidate becomes active; with `null` if it is finished before. Never rejects. */
  get active(): Promise<EngineRuntime | null> {
    return this.#active;
  }

  /** Resolves when the candidate is finished, with the reason. Never rejects. */
  get stopped(): Promise<CandidateStopReason> {
    return this.#stopped;
  }

  /** Becomes a standby: tries to take the lock now, then every `lockAcquireIntervalMs`. */
  start(): void {
    if (this.#role !== 'IDLE') {
      throw new Error('the candidate is already started');
    }
    this.#role = 'STANDBY';
    this.#logger.info('engine_standby', { holderId: this.#holderId });
    this.#stopAcquiring = this.#scheduler.every(this.#acquireIntervalMs, () => void this.#attempt());
    void this.#attempt();
  }

  /**
   * Stops the engine if it is active (the round in progress is left as it is: the next active
   * engine voids it, D-056 rule 3) and frees the lock, so that a standby takes over at once.
   */
  async stop(): Promise<void> {
    await this.#finish('STOPPED');
  }

  // -------------------------------------------------------------------------

  async #attempt(): Promise<void> {
    if (this.#role !== 'STANDBY' || this.#attempting) {
      return;
    }
    this.#attempting = true;
    try {
      const { redis } = this.#options;
      // The configuration first: without it the engine would not start, and the lock would be
      // taken (and an epoch with it) for nothing.
      const config = await redis.get(REDIS_KEYS.gameConfig);
      if (config === null || !validate(gameConfigSnapshotSchema, parseJson(config)).ok) {
        if (!this.#waitingForConfig) {
          this.#waitingForConfig = true;
          this.#logger.warn('standby_without_game_config', { holderId: this.#holderId });
        }
        return;
      }
      this.#waitingForConfig = false;
      const claim = await acquireActiveLock(redis, this.#holderId, this.#lockLifeMs);
      if (claim.status !== 'OK') {
        if (claim.status === 'EPOCH_KEY_INVALID') {
          this.#logger.error('engine_epoch_key_invalid', { holderId: this.#holderId });
        }
        return;
      }
      this.#holdsLock = true;
      this.#lastRenewedAt = this.#clock.monotonicMs();
      this.#engineEpoch = claim.engineEpoch;
      this.#stopAcquiring?.();
      this.#stopAcquiring = null;
      if (this.#role !== 'STANDBY') {
        // Stopped while the claim was on its way: the lock goes back at once.
        await this.#release();
        return;
      }
      this.#logger.info('engine_lock_taken', { holderId: this.#holderId, engineEpoch: claim.engineEpoch });
      // Renewed from now on: reading the position of a long round must not cost the lock.
      this.#stopRenewing = this.#scheduler.every(this.#renewIntervalMs, () => void this.#renew());

      let runtime: EngineRuntime;
      try {
        const position = await readStartupPosition(redis, claim.engineEpoch);
        runtime = new EngineRuntime({ ...this.#options, engineEpoch: claim.engineEpoch }, position);
      } catch (error) {
        this.#startupErrorCode = error instanceof EngineStartupError ? error.code : 'UNKNOWN';
        this.#logger.error('engine_startup_refused', { code: this.#startupErrorCode, engineEpoch: claim.engineEpoch });
        await this.#finish('STARTUP_REFUSED');
        return;
      }
      if (this.#role !== 'STANDBY') {
        return;
      }
      this.#runtime = runtime;
      this.#role = 'ACTIVE';
      void runtime.stopped.then((reason) => this.#finish(reason));
      await runtime.start();
      this.#resolveActive(runtime);
    } catch (error) {
      // Redis did not answer: a standby tries again at its next turn.
      this.#logger.warn('engine_lock_attempt_failed', { name: error instanceof Error ? error.name : 'unknown' });
    } finally {
      this.#attempting = false;
    }
  }

  async #renew(): Promise<void> {
    if (!this.#holdsLock || this.#renewing || this.#stopReason !== null) {
      return;
    }
    this.#renewing = true;
    try {
      if (await renewActiveLock(this.#options.redis, this.#holderId, this.#lockLifeMs)) {
        this.#lastRenewedAt = this.#clock.monotonicMs();
        return;
      }
      // The lock is gone, or another engine holds it.
      this.#holdsLock = false;
      this.#logger.error('engine_lock_lost', { holderId: this.#holderId, engineEpoch: this.#engineEpoch });
      void this.#finish('LOCK_LOST');
    } catch (error) {
      // No answer: the lock may still be ours. Once its life has passed without a renewal, it is not.
      this.#logger.warn('engine_lock_renewal_failed', { name: error instanceof Error ? error.name : 'unknown' });
      if (this.#clock.monotonicMs() - this.#lastRenewedAt >= this.#lockLifeMs) {
        this.#holdsLock = false;
        void this.#finish('LOCK_LOST');
      }
    } finally {
      this.#renewing = false;
    }
  }

  #finish(reason: CandidateStopReason): Promise<void> {
    this.#finishing ??= this.#end(reason);
    return this.#finishing;
  }

  async #end(reason: CandidateStopReason): Promise<void> {
    this.#stopReason = reason;
    this.#role = 'STOPPED';
    this.#stopAcquiring?.();
    this.#stopAcquiring = null;
    this.#stopRenewing?.();
    this.#stopRenewing = null;
    // The engine first: nothing is written once the lock is given back.
    await this.#runtime?.stop();
    await this.#release();
    this.#logger.info('engine_candidate_stopped', { reason, holderId: this.#holderId, engineEpoch: this.#engineEpoch });
    // No effect if the candidate did become active.
    this.#resolveActive(null);
    this.#resolveStopped(reason);
  }

  async #release(): Promise<void> {
    if (!this.#holdsLock) {
      return;
    }
    this.#holdsLock = false;
    // Best effort: a lock that is not freed here ends with its life.
    await releaseActiveLock(this.#options.redis, this.#holderId).catch(() => undefined);
  }
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** A candidate for the role of active engine. Call `start()`; it becomes active when it gets the lock. */
export function createEngineCandidate(options: EngineCandidateOptions): EngineCandidate {
  return new EngineCandidate(options);
}
