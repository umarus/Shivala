import type { SeedChain } from '@shivala/fairness';
import { isDevelopmentEnvironment } from '@shivala/protocol';
import type { Redis } from 'ioredis';

import { createSystemClock } from './clock.js';
import type { Clock } from './clock.js';
import { silentLogger } from './logger.js';
import type { EngineLogger } from './logger.js';
import { DurationStats } from './metrics.js';
import type { RuntimeMetrics } from './metrics.js';
import { assertValidOutput } from './output.js';
import type { EngineOutput } from './output.js';
import { RedisEngineWriter } from './redis/engine-writer.js';
import type { WriterFailure } from './redis/engine-writer.js';
import { RedisInputReader } from './redis/input-reader.js';
import type { ReadEntry } from './redis/input-reader.js';
import { takeEpochAndReadPosition } from './redis/startup.js';
import type { StartupPosition } from './redis/startup.js';
import { SINGLE_OPERATOR_ROOM } from './room.js';
import type { EngineRoom } from './room.js';
import { createRandomRoundIdSource } from './round-ids.js';
import type { RoundIdSource } from './round-ids.js';
import { isSealed } from './interrupted-round.js';
import { RoundMachine } from './round-machine.js';
import { createSystemScheduler } from './scheduler.js';
import type { Scheduler } from './scheduler.js';
import type { MachineStatus } from './round-machine.js';
import { createChainSeedSource, EngineStartupError } from './seed-source.js';

/**
 * The engine assembled (PLAN J2-K3): the round state machine, its Redis adapters and the
 * synchronisation heartbeat. This is the only place where the pure machine meets
 * input/output; the process around it (signals, metrics, secret vault) is J3-K2, the active
 * lock and the standby are J3-K1.
 *
 * What it does, and nothing else: it reads the bets events and the cashout commands from
 * Redis and hands them to the machine; it writes what the machine lets out, each batch under
 * the condition of the epoch; it publishes the heartbeat. No SQL, no wallet, no money.
 *
 * SECRECY (SPEC §3). The runtime never holds a round: it sees the machine through `tick()`,
 * `handle()` and `status`, none of which depends on the sealed outcome. Its own timers
 * (`scheduler.ts`) are constants of the process (`tickIntervalMs`, `readBlockMs`) and the
 * public `syncIntervalMs`: no timer is ever armed for an instant of a round. It sets no expiry
 * on any key.
 */

/** Why a runtime stopped. `STOPPED`: asked to. Every other reason is a fault, and is final. */
export type RuntimeStopReason = 'STOPPED' | WriterFailure | 'INTERNAL_ERROR';

export interface EngineRuntimeOptions {
  /** Connection for the writes and the start-up reads. Left open when the runtime stops. */
  readonly redis: Redis;
  /**
   * Epoch of this engine (D-059). Supplied at start-up in J2; it must be strictly above the
   * epoch Redis holds, and starting takes it: an epoch starts one engine, once.
   */
  readonly engineEpoch: number;
  /** The seed chain (SECRET) and its public salt. The source of the chain is J3-K2. */
  readonly seedChain: SeedChain;
  readonly publicSalt: string;
  readonly clock?: Clock;
  /** Real timers of the process (polling, pause before a new read attempt). */
  readonly scheduler?: Scheduler;
  readonly logger?: EngineLogger;
  readonly roundIds?: RoundIdSource;
  /** Pace of the polling of the machine, in milliseconds. A constant: never tied to a round. */
  readonly tickIntervalMs?: number;
  /** Longest wait of one blocking read, in milliseconds. A constant as well. */
  readonly readBlockMs?: number;
  /**
   * The room this engine plays and its contract (J6-K1, `room.ts`): `engineRoom('main')` for
   * the names and contracts of `@shivala/protocol/multi-operator`. Defaults to the
   * single-operator contract of J3.
   */
  readonly room?: EngineRoom;
}

const DEFAULT_TICK_INTERVAL_MS = 10;
const DEFAULT_READ_BLOCK_MS = 1_000;
const READ_RETRY_DELAY_MS = 200;

export class EngineRuntime {
  readonly #clock: Clock;
  readonly #scheduler: Scheduler;
  readonly #logger: EngineLogger;
  readonly #machine: RoundMachine;
  readonly #writer: RedisEngineWriter;
  readonly #redis: Redis;
  readonly #tickIntervalMs: number;
  readonly #readBlockMs: number;
  readonly #position: StartupPosition;
  readonly #room: EngineRoom;

  #syncIntervalMs: number;
  #syncConfigVersion: number;
  #nextHeartbeatAt = Number.POSITIVE_INFINITY;
  #stopReason: RuntimeStopReason | null = null;
  #started = false;
  #stopPolling: (() => void) | null = null;
  #blockingRedis: Redis | null = null;
  #readLoop: Promise<void> | null = null;
  #manualReader: RedisInputReader | null = null;
  readonly #tickStats = new DurationStats();
  readonly #cashoutStats = new DurationStats();
  readonly #rejectedEntries = { BETS: 0, COMMANDS: 0 };
  readonly #stopped: Promise<RuntimeStopReason>;
  #resolveStopped: (reason: RuntimeStopReason) => void = () => undefined;

  /** Use `createEngineRuntime`: the position must be read from Redis under the epoch first. */
  constructor(options: EngineRuntimeOptions, position: StartupPosition) {
    this.#redis = options.redis;
    this.#clock = options.clock ?? createSystemClock();
    this.#scheduler = options.scheduler ?? createSystemScheduler();
    this.#logger = options.logger ?? silentLogger;
    this.#tickIntervalMs = options.tickIntervalMs ?? DEFAULT_TICK_INTERVAL_MS;
    this.#readBlockMs = options.readBlockMs ?? DEFAULT_READ_BLOCK_MS;
    this.#position = position;
    this.#room = options.room ?? SINGLE_OPERATOR_ROOM;
    this.#syncIntervalMs = position.initialConfig.config.syncIntervalMs;
    this.#syncConfigVersion = position.initialConfig.configVersion;
    this.#stopped = new Promise((resolve) => {
      this.#resolveStopped = resolve;
    });
    this.#writer = new RedisEngineWriter({
      redis: options.redis,
      engineEpoch: position.engineEpoch,
      logger: this.#logger,
      onFailure: (failure) => this.#halt(failure),
      names: this.#room.names,
    });
    const interrupted = position.interruptedRound;
    const nextIndex = firstSeedIndex(options.seedChain, position);
    this.#machine = new RoundMachine(
      {
        clock: this.#clock,
        seedSource: createChainSeedSource(options.seedChain, { publicSalt: options.publicSalt, nextIndex }),
        roundIds: options.roundIds ?? createRandomRoundIdSource(),
        output: this.#writer,
        logger: this.#logger,
      },
      {
        engineEpoch: position.engineEpoch,
        lastEventSeq: position.lastEventSeq,
        initialConfig: position.initialConfig,
        interruptedRound: interrupted,
        room: this.#room,
        initialPlayState: position.playState ?? null,
      },
    );
  }

  /** The room this engine plays (J6-K1). */
  get room(): EngineRoom {
    return this.#room;
  }

  /** Public view of the machine. Nothing in it depends on the sealed outcome of a round. */
  get status(): MachineStatus {
    return this.#machine.status;
  }

  /** Where this engine started from. */
  get position(): StartupPosition {
    return this.#position;
  }

  /** `null` while the runtime works; the reason once it has stopped. */
  get stopReason(): RuntimeStopReason | null {
    return this.#stopReason;
  }

  /** Resolves when the runtime stops, with the reason. Never rejects. */
  get stopped(): Promise<RuntimeStopReason> {
    return this.#stopped;
  }

  /** `seq` of the last event Redis confirmed for this engine, or `null` before the first one. */
  get lastWrittenSeq(): number | null {
    return this.#writer.lastWrittenSeq;
  }

  /**
   * Takes over the round the previous engine left unfinished (J3-K1), or opens the first round,
   * and starts the real-time loops: the polling of the machine every
   * `tickIntervalMs`, and the blocking read of the inputs on a dedicated connection.
   */
  async start(): Promise<void> {
    this.#open();
    const blocking = this.#redis.duplicate();
    this.#blockingRedis = blocking;
    // A dropped blocking connection is retried by the read loop; never an unhandled event.
    blocking.on('error', () => undefined);
    const reader = new RedisInputReader({ redis: blocking, logger: this.#logger, room: this.#room });
    this.#stopPolling = this.#scheduler.every(this.#tickIntervalMs, () => this.#pulse());
    this.#readLoop = this.#readForever(reader);
    await this.#writer.flush().catch(() => undefined);
  }

  /**
   * Takes over the interrupted round, or opens the first round, WITHOUT any timer or blocking read: the caller drives the runtime
   * with `step()`. For tests and simulations on a manual clock.
   */
  async startManual(): Promise<void> {
    this.#open();
    this.#manualReader = new RedisInputReader({ redis: this.#redis, logger: this.#logger, room: this.#room });
    await this.#writer.flush().catch(() => undefined);
  }

  /**
   * One turn of a manually driven runtime: delivers every input waiting in Redis, brings the
   * machine up to the present instant of the clock, and waits until everything is written.
   * Returns the number of inputs delivered.
   */
  async step(): Promise<number> {
    const reader = this.#manualReader;
    if (reader === null) {
      throw new Error('step() is for a runtime started with startManual()');
    }
    if (this.#stopReason !== null) {
      return 0;
    }
    let delivered = 0;
    for (const read of [() => reader.readPending(), () => reader.readNew(null)]) {
      let entries = await read();
      while (entries.length > 0 && this.#stopReason === null) {
        this.#deliver(entries);
        delivered += entries.length;
        await this.#writer.flush().catch(() => undefined);
        entries = await read();
      }
    }
    this.#pulse();
    await this.#writer.flush().catch(() => undefined);
    return delivered;
  }

  /**
   * The engine gives up the round in progress (`ENGINE_ABORT`, D-037) and waits until the
   * invalidation is written. Returns whether a round was voided.
   */
  async abortRound(): Promise<boolean> {
    if (this.#stopReason !== null) {
      return false;
    }
    const voided = this.#guard(() => this.#machine.abortRound()) ?? false;
    await this.#writer.flush().catch(() => undefined);
    return voided;
  }

  /**
   * What the engine measured about itself since the last call (J3-K2, D-086 point 1, D-080).
   * Durations and counters only: nothing of a round.
   */
  takeMetrics(): RuntimeMetrics {
    return { tick: this.#tickStats.drain(), cashoutDecision: this.#cashoutStats.drain(), rejectedEntries: { ...this.#rejectedEntries } };
  }

  /**
   * Lets the round in progress reach `SETTLED` and opens no other (Q-27, a setting of the
   * process: `stop()` alone is the rule in force). Resolves `true` once the machine has halted
   * with every write confirmed; `false` when `timeoutMs` passed first or the runtime stopped.
   * The caller then calls `stop()`. The wait is polled at the constant pace of the ticks.
   */
  async finishRound(timeoutMs: number): Promise<boolean> {
    if (this.#stopReason !== null || !this.#started) {
      return false;
    }
    this.#guard(() => this.#machine.requestStopAfterRound());
    const deadline = this.#clock.monotonicMs() + timeoutMs;
    while (this.#stopReason === null && this.#machine.status.phase !== 'HALTED') {
      if (this.#clock.monotonicMs() >= deadline) {
        this.#logger.warn('finish_round_timed_out', { timeoutMs });
        return false;
      }
      await this.#scheduler.sleep(this.#tickIntervalMs);
    }
    await this.#writer.flush().catch(() => undefined);
    return this.#stopReason === null;
  }

  /** Stops the loops and waits until what is queued is written. The round in progress is left as it is. */
  async stop(): Promise<void> {
    await this.#writer.flush().catch(() => undefined);
    this.#halt('STOPPED');
    await this.#readLoop;
  }

  // -------------------------------------------------------------------------

  #open(): void {
    if (this.#started) {
      throw new Error('the runtime is already started');
    }
    this.#started = true;
    this.#nextHeartbeatAt = this.#clock.monotonicMs() + this.#syncIntervalMs;
    this.#guard(() => this.#machine.start());
    this.#logger.info('engine_started', {
      roomId: this.#room.roomId,
      playState: this.#machine.status.playState,
      engineEpoch: this.#position.engineEpoch,
      lastEventSeq: this.#position.lastEventSeq,
      nextChainIndex: this.#position.nextChainIndex,
      configVersion: this.#position.initialConfig.configVersion,
      takenOver: this.#position.interruptedRound?.left ?? null,
    });
  }

  /** One polling turn: the machine, then the heartbeat when it is due. */
  #pulse(): void {
    if (this.#stopReason !== null) {
      return;
    }
    const startedAt = this.#clock.monotonicMs();
    this.#guard(() => this.#machine.tick());
    this.#heartbeat();
    this.#tickStats.record(this.#clock.monotonicMs() - startedAt);
  }

  /**
   * Synchronisation heartbeat (SPEC §5): server time and public state of the round, every
   * `syncIntervalMs` on the monotonic clock, from the start of the engine. Its instants depend
   * on nothing else.
   */
  #heartbeat(): void {
    const now = this.#clock.monotonicMs();
    if (now < this.#nextHeartbeatAt || this.#stopReason !== null) {
      return;
    }
    this.#nextHeartbeatAt += this.#syncIntervalMs;
    if (this.#nextHeartbeatAt <= now) {
      // The process was held up for more than one interval: no burst, the pace resumes from now.
      this.#nextHeartbeatAt = now + this.#syncIntervalMs;
    }
    const { roundId, roundState } = this.#machine.status;
    this.#guard(() => {
      const output: EngineOutput = {
        kind: 'BROADCAST',
        envelope: {
          audience: { kind: 'ALL' },
          message: { type: 'sync.heartbeat', serverTime: this.#clock.wallClockMs(), roundId, state: roundState },
        },
      };
      assertValidOutput(output, this.#room);
      this.#writer.write(output);
    });
  }

  /** Hands entries to the machine, synchronously, each followed by its acknowledgement. */
  #deliver(entries: readonly ReadEntry[]): void {
    // The reply of Redis that carries these entries has just arrived in this process.
    const readAt = this.#clock.monotonicMs();
    for (const entry of entries) {
      if (this.#stopReason !== null) {
        return;
      }
      const { input } = entry;
      if (input !== null) {
        // The machine takes the reception time first thing in `handle()` (D-013).
        const handled = this.#guard(() => {
          this.#machine.handle(input);
          return true;
        });
        if (handled !== true) {
          return;
        }
        if (input.type === 'gateway.cashout_requested') {
          this.#cashoutStats.record(this.#clock.monotonicMs() - readAt);
        }
        if ((input.type === 'bets.config_published' || input.type === 'bets.room_config_published') && input.snapshot.configVersion > this.#syncConfigVersion) {
          this.#syncConfigVersion = input.snapshot.configVersion;
          this.#syncIntervalMs = input.snapshot.config.syncIntervalMs;
        }
      }
      if (input === null) {
        this.#rejectedEntries[entry.stream] += 1;
      }
      this.#writer.acknowledge(entry.stream, entry.id);
    }
  }

  async #readForever(reader: RedisInputReader): Promise<void> {
    let pendingFirst = true;
    while (this.#stopReason === null) {
      try {
        const entries: ReadEntry[] = pendingFirst ? await reader.readPending() : await reader.readNew(this.#readBlockMs);
        if (this.#stopReason !== null) {
          return;
        }
        // Idle: look again at what was delivered to the engine and never acknowledged.
        pendingFirst = !pendingFirst && entries.length === 0;
        if (entries.length > 0) {
          this.#deliver(entries);
          await this.#writer.flush().catch(() => undefined);
        }
      } catch (error) {
        if (this.#stopReason !== null) {
          return;
        }
        this.#logger.warn('input_read_failed', { name: error instanceof Error ? error.name : 'unknown' });
        await this.#scheduler.sleep(READ_RETRY_DELAY_MS);
        pendingFirst = true;
      }
    }
  }

  /** Runs a call into the machine; an exception there is a bug and stops the runtime. */
  #guard<T>(call: () => T): T | undefined {
    try {
      return call();
    } catch (error) {
      // Name only: the message of an invariant error names fields, but nothing is taken for granted.
      this.#logger.error('engine_internal_error', { name: error instanceof Error ? error.name : 'unknown' });
      this.#halt('INTERNAL_ERROR');
      return undefined;
    }
  }

  #halt(reason: RuntimeStopReason): void {
    if (this.#stopReason !== null) {
      return;
    }
    this.#stopReason = reason;
    this.#stopPolling?.();
    this.#stopPolling = null;
    // Ends the blocking read at once.
    this.#blockingRedis?.disconnect();
    this.#blockingRedis = null;
    this.#logger.info('engine_stopped', { reason });
    this.#resolveStopped(reason);
  }
}

/**
 * Index of the first seed the engine takes from its chain, after checking that the chain is
 * the one in use. Throws `EngineStartupError`; no message quotes a seed.
 *
 * A round left in BETTING or RUNNING is voided by this engine, which reveals its seed: the
 * source hands that seed out first, then continues with the next index. A round whose seed is
 * already public needs none: its seed must be the one of this chain.
 */
function firstSeedIndex(seedChain: SeedChain, position: StartupPosition): number {
  const interrupted = position.interruptedRound;
  if (interrupted === null) {
    // No round to take over: the fingerprint published for the last round opened must still be
    // the one this chain gives at that index, or the chain is another one (J3-K2).
    const lastIndex = position.nextChainIndex - 1;
    const lastSeedHash = position.lastRoundSeedHash ?? null;
    if (lastSeedHash !== null && lastIndex >= 0 && (lastIndex >= seedChain.length || seedChain.seedHashAt(lastIndex) !== lastSeedHash)) {
      throw new EngineStartupError('SEED_CHAIN_MISMATCH', 'the fingerprint of the last round opened is not the one of this seed chain');
    }
    return position.nextChainIndex;
  }
  const { chainIndex } = interrupted.opened;
  if (chainIndex >= seedChain.length) {
    throw new EngineStartupError('INTERRUPTED_ROUND_SEED_MISMATCH', 'the interrupted round is beyond the end of this seed chain');
  }
  if (isSealed(interrupted)) {
    return chainIndex;
  }
  const revealed = interrupted.left === 'CRASHED' ? interrupted.crashed.seed : interrupted.voided.seed;
  if (seedChain.seedAt(chainIndex) !== revealed) {
    throw new EngineStartupError('INTERRUPTED_ROUND_SEED_MISMATCH', 'the seed revealed for the interrupted round is not the one of this seed chain');
  }
  return position.nextChainIndex;
}

/**
 * DRY RUN of the assembly (D-094 point 5, K-2): everything the constructor of `EngineRuntime`
 * checks about `position` — the seed chain and the public salt against the last round opened
 * and against the round left unfinished — with no connection, no output and no log. Throws
 * `EngineStartupError` exactly when the engine would refuse to start from that position.
 *
 * SECRECY. When the round left is still sealed, its seed is drawn here as it will be at the
 * real start; it stays inside the discarded machine, and nothing about it is returned.
 */
export function checkStartup(options: Pick<EngineRuntimeOptions, 'seedChain' | 'publicSalt' | 'room'>, position: StartupPosition): void {
  const nextIndex = firstSeedIndex(options.seedChain, position);
  new RoundMachine(
    {
      clock: { monotonicMs: () => 0, wallClockMs: () => 0 },
      seedSource: createChainSeedSource(options.seedChain, { publicSalt: options.publicSalt, nextIndex }),
      roundIds: createRandomRoundIdSource(),
      output: { write: () => undefined },
    },
    {
      engineEpoch: position.engineEpoch,
      lastEventSeq: position.lastEventSeq,
      initialConfig: position.initialConfig,
      interruptedRound: position.interruptedRound,
      room: options.room ?? SINGLE_OPERATOR_ROOM,
      initialPlayState: position.playState ?? null,
    },
  );
}

/**
 * Entry point FOR TESTS AND DEVELOPMENT ONLY: takes the SUPPLIED epoch, reads the position from
 * Redis (configuration, cursor of the events, chain cursor) and assembles the engine. Throws
 * `EngineStartupError` when the engine must not start. The caller then calls `start()` (real
 * time) or `startManual()`.
 *
 * ONE PATH TO THE ACTIVE ROLE IN OPERATION (D-094 point 4, K-1). A supplied epoch ignores the
 * active lock: an engine started this way deposes the holder of the lock without taking it,
 * and is deposed in turn by the first standby — two rounds voided for nothing. The process
 * (`process/engine-process.ts`) therefore always goes through `createEngineCandidate`, and
 * this function refuses to run unless `NODE_ENV` is `development` or `test`
 * (`SUPPLIED_EPOCH_FORBIDDEN_OUTSIDE_DEVELOPMENT`), before it touches Redis.
 */
export async function createEngineRuntime(options: EngineRuntimeOptions, environment: Readonly<Record<string, string | undefined>> = process.env): Promise<EngineRuntime> {
  if (!isDevelopmentEnvironment(environment)) {
    throw new EngineStartupError('SUPPLIED_EPOCH_FORBIDDEN_OUTSIDE_DEVELOPMENT', 'an engine with a supplied epoch is for tests: in operation the epoch is taken with the active lock (createEngineCandidate)');
  }
  const position = await takeEpochAndReadPosition(options.redis, options.engineEpoch, options.room ?? SINGLE_OPERATOR_ROOM);
  return new EngineRuntime(options, position);
}
