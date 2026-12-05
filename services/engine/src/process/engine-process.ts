import { monitorEventLoopDelay } from 'node:perf_hooks';

import type { Redis } from 'ioredis';

import { createSystemClock } from '../clock.js';
import type { Clock } from '../clock.js';
import { createEngineCandidate } from '../engine-candidate.js';
import { engineRoom } from '../room.js';
import type { CandidateStopReason, EngineCandidate } from '../engine-candidate.js';
import type { EngineLogger, LogContext } from '../logger.js';
import { connectEngineRedis } from '../redis/connection.js';
import { createSystemScheduler } from '../scheduler.js';
import type { Scheduler } from '../scheduler.js';
import { EngineStartupError } from '../seed-source.js';
import { readEngineProcessConfig } from './config.js';
import type { EngineProcessConfig, Environment, LogLevel } from './config.js';
import { LOG_LEVELS } from './config.js';
import { createJsonLogger } from './json-logger.js';
import { loadSeedChain } from './seed-chain-store.js';
import type { SeedVault } from './seed-chain-store.js';

/**
 * THE ENGINE PROCESS (PLAN J3-K2): what `npm run start -w @shivala/engine` runs.
 *
 *   environment -> configuration -> seed chain -> Redis -> CANDIDATE (`engine-candidate.ts`)
 *
 * ONE PATH TO THE ACTIVE ROLE (D-094 point 4, K-1): the process is always a candidate. It
 * waits as a standby, checks read-only that it could start, takes the active lock when it is
 * free — and the epoch with it —, takes over the round left unfinished, then plays rounds
 * until it is told to stop. An epoch is never supplied to this process.
 *
 * IT ENDS, IT DOES NOT LOOP. Whatever stops the candidate — a signal, a refusal to start, the
 * lock lost, a write refused — the process frees what it holds, says why in its log, and exits
 * with a code. Starting again is the job of whatever supervises it (the development launcher,
 * the orchestrator): an engine that failed for a reason it does not understand must not take
 * rounds over in a loop. A process that is NOT restarted leaves the game without an engine:
 * its last lines (`engine_process_exiting`, level `error` when the exit is not a clean stop)
 * are what an alert must be built on.
 *
 * SECRECY (SPEC §3). The log receives identifiers, states, counters and codes. Neither the
 * seed nor the crash point of a round is ever given to it, at any time. The measures are
 * reported at a constant pace, never at an instant of a round.
 */

export const EXIT_CODES = Object.freeze({
  /** Stopped because it was asked to (SIGTERM, SIGINT). */
  STOPPED: 0,
  /** The environment is not a valid configuration, or the seed chain could not be loaded. */
  CONFIG_REFUSED: 64,
  /** The engine must not start from what Redis holds (code in the log): a person must look. */
  STARTUP_REFUSED: 65,
  /** Redis did not answer when the process started. */
  REDIS_UNREACHABLE: 69,
  /** The engine stopped by itself: deposed, lock lost, write refused, internal error. */
  ENGINE_STOPPED: 70,
});

export interface EngineProcessDeps {
  readonly env: Environment;
  /** Receives each log line, complete, without its newline (the standard output of the process). */
  readonly writeLine: (line: string) => void;
  readonly clock?: Clock;
  readonly scheduler?: Scheduler;
  /** The secret vault; none is implemented in this repository (`SEED_CHAIN_SOURCE=vault`). */
  readonly vault?: SeedVault;
  /** Opens the Redis connection of the engine. For tests. */
  readonly connect?: (url: string) => Promise<Redis>;
}

export interface EngineProcess {
  /** A clean stop was asked (`signal`: its name, for the log). A second call stops at once. */
  requestStop(signal: string): void;
  /** Resolves with the exit code once everything is freed. Never rejects. */
  readonly exited: Promise<number>;
}

function bootstrapLevel(env: Environment): LogLevel {
  return LOG_LEVELS.find((level) => level === env['LOG_LEVEL']) ?? 'info';
}

const LOOP_DELAY_RESOLUTION_MS = 10;

function round3(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

/** The histogram of Node samples a timer of `resolution` ms: the lateness is what exceeds it. */
function latenessMs(nanoseconds: number): number {
  return Math.max(0, Math.round(nanoseconds / 1_000) / 1_000 - LOOP_DELAY_RESOLUTION_MS);
}

export function runEngineProcess(deps: EngineProcessDeps): EngineProcess {
  const clock = deps.clock ?? createSystemClock();
  const scheduler = deps.scheduler ?? createSystemScheduler();
  const logger = createJsonLogger({ write: deps.writeLine, nowMs: () => clock.wallClockMs(), level: bootstrapLevel(deps.env) });

  let stopRequested: string | null = null;
  let candidate: EngineCandidate | null = null;
  let stopMode: EngineProcessConfig['stopMode'] = 'immediate';
  let stopTimeoutMs = 0;
  let wakeUp: () => void = () => undefined;
  const stopSignal = new Promise<void>((resolve) => {
    wakeUp = resolve;
  });

  const requestStop = (signal: string): void => {
    const first = stopRequested === null;
    stopRequested ??= signal;
    // The second request does not wait for the end of a round.
    const finishRound = first && stopMode === 'after-round';
    logger.info('engine_stop_requested', { signal, stopMode: finishRound ? 'after-round' : 'immediate' });
    wakeUp();
    void candidate?.stop(finishRound ? { finishRoundTimeoutMs: stopTimeoutMs } : {});
  };

  const run = async (): Promise<number> => {
    const read = readEngineProcessConfig(deps.env);
    if (!read.ok) {
      for (const refusal of read.refusals) {
        logger.error('engine_config_refused', { code: refusal.code, variable: refusal.variable });
      }
      return EXIT_CODES.CONFIG_REFUSED;
    }
    const { config } = read;
    stopMode = config.stopMode;
    stopTimeoutMs = config.stopTimeoutMs;

    let seedChain;
    try {
      seedChain = await loadSeedChain(config.seedChain, deps.vault === undefined ? { logger } : { logger, vault: deps.vault });
    } catch (error) {
      logger.error('engine_seed_chain_refused', { code: error instanceof EngineStartupError ? error.code : 'UNKNOWN', source: config.seedChain.source });
      return EXIT_CODES.CONFIG_REFUSED;
    }
    if (stopRequested !== null) {
      return EXIT_CODES.STOPPED;
    }

    let redis: Redis;
    try {
      redis = await (deps.connect ?? connectEngineRedis)(config.redisUrl);
    } catch (error) {
      logger.error('engine_redis_unreachable', { name: error instanceof Error ? error.name : 'unknown' });
      return EXIT_CODES.REDIS_UNREACHABLE;
    }

    let stopMetrics: (() => void) | null = null;
    try {
      const created = createEngineCandidate({
        redis,
        seedChain,
        publicSalt: config.publicSalt,
        clock,
        scheduler,
        logger,
        ...(config.roomId === null ? {} : { room: engineRoom(config.roomId) }),
        ...(config.lockLifeMs === undefined ? {} : { lockLifeMs: config.lockLifeMs }),
        ...(config.lockRenewIntervalMs === undefined ? {} : { lockRenewIntervalMs: config.lockRenewIntervalMs }),
        ...(config.lockAcquireIntervalMs === undefined ? {} : { lockAcquireIntervalMs: config.lockAcquireIntervalMs }),
      });
      candidate = created;
      logger.info('engine_process_started', {
        development: config.development,
        roomId: config.roomId,
        seedChainSource: config.seedChain.source,
        stopMode: config.stopMode,
        metricsIntervalMs: config.metricsIntervalMs,
        holderId: created.holderId,
      });
      if (stopRequested === null) {
        created.start();
        stopMetrics = startMetrics(created, redis, config.metricsIntervalMs, clock, scheduler, logger);
        void created.active.then((runtime) => {
          if (runtime !== null) {
            logger.info('engine_active', { engineEpoch: created.engineEpoch, holderId: created.holderId });
          }
        });
        await Promise.race([created.stopped, stopSignal]);
      }
      if (stopRequested !== null) {
        // `requestStop` has called `stop()` on the candidate, in the mode configured: wait for
        // it. (A candidate still `IDLE` was never told, and holds nothing.)
        if (created.role !== 'IDLE') {
          await created.stopped;
        }
        return EXIT_CODES.STOPPED;
      }
      const reason: CandidateStopReason | null = created.stopReason;
      if (reason === 'STARTUP_REFUSED') {
        logger.error('engine_must_not_start', { code: created.startupErrorCode, lockTaken: created.engineEpoch !== null });
        return EXIT_CODES.STARTUP_REFUSED;
      }
      logger.error('engine_stopped_by_itself', { reason, engineEpoch: created.engineEpoch });
      return EXIT_CODES.ENGINE_STOPPED;
    } catch (error) {
      // An invalid lock setting, or a defect: never a secret in the message, only its code or name.
      logger.error('engine_process_failed', { code: error instanceof EngineStartupError ? error.code : null, name: error instanceof Error ? error.name : 'unknown' });
      await candidate?.stop().catch(() => undefined);
      return error instanceof EngineStartupError ? EXIT_CODES.CONFIG_REFUSED : EXIT_CODES.ENGINE_STOPPED;
    } finally {
      stopMetrics?.();
      redis.disconnect();
    }
  };

  const exited = run()
    .catch((error: unknown) => {
      logger.error('engine_process_failed', { code: null, name: error instanceof Error ? error.name : 'unknown' });
      return EXIT_CODES.ENGINE_STOPPED;
    })
    .then((exitCode) => {
      const context: LogContext = { exitCode, stopRequested: stopRequested !== null, role: candidate?.role ?? null, reason: candidate?.stopReason ?? null };
      if (exitCode === EXIT_CODES.STOPPED) {
        logger.info('engine_process_exiting', context);
      } else {
        // No engine comes back by itself after this line: whoever supervises the process restarts it, or alerts.
        logger.error('engine_process_exiting', context);
      }
      return exitCode;
    });

  return { requestStop, exited };
}

/**
 * The measures of the process (PLAN J3-K2; D-086 point 1, D-080, D-071), one `engine_metrics`
 * line every `intervalMs`, the same pace whatever the round:
 *
 * - `role`, `holdsLock`, `engineEpoch`: who this process is (D-094 point 5). A fleet in which
 *   no process reports `role: "ACTIVE", holdsLock: true` has NO ACTIVE ENGINE;
 * - `eventLoopDelay*`: lateness of the event loop of the process;
 * - `tick*`: duration of a polling turn of the machine (criterion: p99 <= 5 ms);
 * - `cashoutDecision*`: from the read of a cashout request to its decision (criterion: <= 50 ms);
 * - `rejectedBetsEntries`, `rejectedCommandEntries`: stream entries dropped, by stream;
 * - `clockAheadOfRedisMs`: wall clock of the engine minus the clock of the Redis server. The
 *   engine reads no database: the gap with the DATABASE clock is this one plus the gap Redis /
 *   database, which the bets service can measure (it talks to both).
 */
function startMetrics(candidate: EngineCandidate, redis: Redis, intervalMs: number, clock: Clock, scheduler: Scheduler, logger: EngineLogger): () => void {
  if (intervalMs === 0) {
    return () => undefined;
  }
  const loopDelay = monitorEventLoopDelay({ resolution: LOOP_DELAY_RESOLUTION_MS });
  loopDelay.enable();
  let busy = false;
  const report = async (): Promise<void> => {
    if (busy || candidate.role === 'STOPPED') return;
    busy = true;
    try {
      let clockAheadOfRedisMs: number | null = null;
      try {
        const before = clock.wallClockMs();
        const [seconds, microseconds] = await redis.time();
        const after = clock.wallClockMs();
        clockAheadOfRedisMs = Math.round((before + after) / 2 - (Number(seconds) * 1_000 + Number(microseconds) / 1_000));
      } catch {
        // Redis does not answer: the measure is absent, the line is written all the same.
      }
      const runtime = candidate.runtime;
      const measured = runtime?.takeMetrics() ?? null;
      logger.info('engine_metrics', {
        roomId: candidate.roomId,
        role: candidate.role,
        holdsLock: candidate.holdsLock,
        engineEpoch: candidate.engineEpoch,
        phase: runtime?.status.phase ?? null,
        playState: runtime?.status.playState ?? null,
        lastEventSeq: runtime?.status.lastEventSeq ?? null,
        eventLoopDelayP50Ms: round3(latenessMs(loopDelay.percentile(50))),
        eventLoopDelayP99Ms: round3(latenessMs(loopDelay.percentile(99))),
        eventLoopDelayMaxMs: round3(latenessMs(loopDelay.max)),
        tickCount: measured?.tick.count ?? null,
        tickP99Ms: measured?.tick.p99Ms ?? null,
        tickMaxMs: measured?.tick.maxMs ?? null,
        cashoutDecisionCount: measured?.cashoutDecision.count ?? null,
        cashoutDecisionP99Ms: measured?.cashoutDecision.p99Ms ?? null,
        cashoutDecisionMaxMs: measured?.cashoutDecision.maxMs ?? null,
        rejectedBetsEntries: measured?.rejectedEntries.BETS ?? null,
        rejectedCommandEntries: measured?.rejectedEntries.COMMANDS ?? null,
        clockAheadOfRedisMs,
      });
      loopDelay.reset();
    } finally {
      busy = false;
    }
  };
  const stop = scheduler.every(intervalMs, () => void report());
  return () => {
    stop();
    loopDelay.disable();
  };
}
