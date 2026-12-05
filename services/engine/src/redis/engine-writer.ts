import type { Redis } from 'ioredis';

import type { EngineLogger } from '../logger.js';
import type { AnyEngineOutput, OutputSink } from '../output.js';
import { SINGLE_OPERATOR_ROOM } from '../room.js';
import type { EngineRedisNames } from '../room.js';
import { runEngineWrite, writeOpOf } from './scripts.js';
import type { InputStreamCode, WriteOp, WriteRejection } from './scripts.js';

/**
 * Why the writer stopped for good. After a failure nothing more is sent to Redis: the engine
 * must stop, it does not guess (D-059). A deposed engine (`STALE_EPOCH`) has written nothing
 * since the epoch changed; `WRITE_ERROR` means the outcome of one batch is unknown.
 */
export type WriterFailure = WriteRejection | 'WRITE_ERROR';

export class EngineWriteError extends Error {
  readonly failure: WriterFailure;

  constructor(failure: WriterFailure) {
    super(`engine write refused: ${failure}`);
    this.name = 'EngineWriteError';
    this.failure = failure;
  }
}

export interface EngineWriterOptions {
  readonly redis: Redis;
  readonly engineEpoch: number;
  readonly logger: EngineLogger;
  /** Called once, when the writer stops for good. */
  readonly onFailure: (failure: WriterFailure) => void;
  /** Most operations sent in one script call. A batch is atomic; a larger burst is cut. */
  readonly maxBatchOps?: number;
  /** Redis names of the engine's room (J6-K1). Defaults to the single-operator contract. */
  readonly names?: EngineRedisNames;
}

const DEFAULT_MAX_BATCH_OPS = 1_000;

/**
 * The only path from the engine to Redis for a write (PLAN J2-K3). It is the `OutputSink` of
 * the state machine: the machine stays synchronous, its outputs are queued here in the order
 * it produced them and sent in that order, one atomic batch after the other, each under the
 * condition of the epoch (`ENGINE_WRITE_SCRIPT`).
 *
 * - Everything the machine lets out during one `tick()` or one `handle()` leaves in one batch
 *   (unless it exceeds `maxBatchOps`); even then the durable event, the public state and the
 *   broadcast of a transition are written together or not at all (`cutOf`).
 * - The acknowledgement of an input is queued after the outputs that answer it: an input is
 *   never acknowledged before its answer is written.
 * - The first refusal or error is final: the queue is dropped and nothing more is sent.
 *
 * The writer adds nothing to what the machine gives it, sets no expiry, and keeps no timer: it
 * sends when there is something to send.
 */
/**
 * Where a queue longer than `maxBatchOps` is cut. A transition of a round leaves the machine
 * as one group — `[CHAIN_CURSOR] EVENT SNAPSHOT [BROADCAST]` — and is never cut in two: the
 * chain cursor goes with the opening it belongs to, and the public state (with its
 * announcement) with the event it follows. The engine that takes over after a stop reads the
 * events and the public state and relies on their saying the same thing (J3-K1, D-086 point 3).
 * Likewise the state of a room and its `game.state` (D-121): `PLAY_STATE BROADCAST`.
 */
export function cutOf(queue: readonly WriteOp[], maxBatchOps: number): number {
  let cut = Math.min(queue.length, Math.max(1, maxBatchOps));
  while (cut < queue.length) {
    const before = queue[cut - 1];
    const after = queue[cut];
    const inGroup =
      before?.kind === 'CHAIN_CURSOR' ||
      after?.kind === 'SNAPSHOT' ||
      (before?.kind === 'SNAPSHOT' && after?.kind === 'BROADCAST') ||
      (before?.kind === 'PLAY_STATE' && after?.kind === 'BROADCAST');
    if (!inGroup) {
      break;
    }
    cut += 1;
  }
  return cut;
}

export class RedisEngineWriter implements OutputSink {
  readonly #redis: Redis;
  readonly #engineEpoch: number;
  readonly #logger: EngineLogger;
  readonly #onFailure: (failure: WriterFailure) => void;
  readonly #maxBatchOps: number;
  readonly #names: EngineRedisNames;

  #queue: WriteOp[] = [];
  #draining: Promise<void> | null = null;
  #failure: WriterFailure | null = null;
  #lastWrittenSeq: number | null = null;

  constructor(options: EngineWriterOptions) {
    this.#redis = options.redis;
    this.#engineEpoch = options.engineEpoch;
    this.#logger = options.logger;
    this.#onFailure = options.onFailure;
    this.#maxBatchOps = Math.max(1, options.maxBatchOps ?? DEFAULT_MAX_BATCH_OPS);
    this.#names = options.names ?? SINGLE_OPERATOR_ROOM.names;
  }

  /** The failure that stopped the writer, or `null` while it works. */
  get failure(): WriterFailure | null {
    return this.#failure;
  }

  /** `seq` of the last event Redis confirmed, or `null` before the first one. */
  get lastWrittenSeq(): number | null {
    return this.#lastWrittenSeq;
  }

  /** Queues an output of the state machine. Synchronous; the send follows in the same turn. */
  write(output: AnyEngineOutput): void {
    this.#enqueue(writeOpOf(output));
  }

  /** Queues the acknowledgement of an input, after the outputs that answer it. */
  acknowledge(stream: InputStreamCode, id: string): void {
    this.#enqueue({ kind: 'ACK', stream, id });
  }

  /**
   * Resolves when everything queued so far is written; rejects with `EngineWriteError` if the
   * writer has failed.
   */
  async flush(): Promise<void> {
    while (this.#draining !== null) {
      await this.#draining;
    }
    if (this.#failure !== null) {
      throw new EngineWriteError(this.#failure);
    }
  }

  #enqueue(op: WriteOp): void {
    if (this.#failure !== null) {
      return;
    }
    this.#queue.push(op);
    this.#draining ??= this.#drain();
  }

  async #drain(): Promise<void> {
    // Let the caller finish its synchronous turn: one tick or one input, one batch.
    await Promise.resolve();
    try {
      while (this.#queue.length > 0 && this.#failure === null) {
        const batch = this.#queue.splice(0, cutOf(this.#queue, this.#maxBatchOps));
        const result = await runEngineWrite(this.#redis, this.#engineEpoch, batch, this.#names);
        if (!result.ok) {
          this.#fail(result.rejection);
          return;
        }
        if (batch.some((op) => op.kind === 'EVENT')) {
          this.#lastWrittenSeq = result.lastSeq;
        }
      }
    } catch (error) {
      this.#logger.error('engine_write_error', { name: error instanceof Error ? error.name : 'unknown' });
      this.#fail('WRITE_ERROR');
    } finally {
      this.#draining = null;
    }
  }

  #fail(failure: WriterFailure): void {
    if (this.#failure !== null) {
      return;
    }
    this.#failure = failure;
    this.#queue = [];
    this.#logger.error('engine_writer_stopped', { failure, engineEpoch: this.#engineEpoch });
    this.#onFailure(failure);
  }
}
