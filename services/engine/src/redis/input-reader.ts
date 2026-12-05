import type { Redis } from 'ioredis';

import type { EngineLogger } from '../logger.js';
import type { AnyEngineInput } from '../output.js';
import { SINGLE_OPERATOR_ROOM, validateBetsEvent, validateEngineCommand } from '../room.js';
import type { EngineRoom } from '../room.js';
import { ENGINE_CONSUMER_GROUP, ENGINE_CONSUMER_NAME, inputStreamsOf, STREAM_PAYLOAD_FIELD } from './scripts.js';
import type { InputStreamCode } from './scripts.js';

/**
 * Reads what the engine receives through Redis (PLAN J2-K3): the durable events of the bets
 * service (`REDIS_STREAMS.betsEvents`) and the cashout commands of the gateways
 * (`REDIS_STREAMS.engineCommands`, D-036), through one consumer group, with acknowledgement.
 *
 * - Each entry is validated against its schema before the state machine sees it (CONVENTIONS
 *   §3). An entry that is not valid is logged (stream, id and field names only), acknowledged
 *   and dropped: it can never become valid.
 * - Each valid entry is handed over synchronously; the state machine takes the reception time
 *   first thing in `handle()` (D-013). Nothing asynchronous happens between the arrival of the
 *   reply of Redis in this process and that call.
 * - An entry is acknowledged in the batch that follows its answer (`RedisEngineWriter`), under
 *   the condition of the epoch: a deposed engine acknowledges nothing, and an entry it read is
 *   read again by the engine that replaced it (same consumer name, pending entries first).
 *
 * The reader waits with a constant blocking time: nothing in its pace depends on a round.
 *
 * ROOM (J6-K1). The streams and the schemas are those of the engine's room (`room.ts`): for the
 * engine of a room, the streams `shivala:room:<roomId>:…` and the contracts of
 * `@shivala/protocol/multi-operator` — pause and resume of the room included — and an entry that
 * names another room is refused like any invalid entry.
 */

export interface ReadEntry {
  readonly stream: InputStreamCode;
  readonly id: string;
  /** The validated input, or `null` when the entry is not a valid message of its stream. */
  readonly input: AnyEngineInput | null;
  /** Why the entry was refused: field paths only, never a value. */
  readonly problem: string | null;
}

const STREAM_CODES: readonly InputStreamCode[] = ['BETS', 'COMMANDS'];

function streamCodeOf(key: unknown, room: EngineRoom): InputStreamCode | null {
  const streams = inputStreamsOf(room.names);
  return STREAM_CODES.find((code) => streams[code] === key) ?? null;
}

function payloadOf(fields: unknown): string | null {
  if (!Array.isArray(fields)) return null;
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const value: unknown = fields[i + 1];
    if (fields[i] === STREAM_PAYLOAD_FIELD && typeof value === 'string') return value;
  }
  return null;
}

/** Decodes and validates one stream entry, against the contract of `room`. Pure. */
export function decodeEntry(stream: InputStreamCode, id: string, fields: unknown, room: EngineRoom = SINGLE_OPERATOR_ROOM): ReadEntry {
  const refused = (problem: string): ReadEntry => ({ stream, id, input: null, problem });
  const payload = payloadOf(fields);
  if (payload === null) {
    return refused(`no "${STREAM_PAYLOAD_FIELD}" field`);
  }
  let json: unknown;
  try {
    json = JSON.parse(payload);
  } catch {
    return refused('payload is not JSON');
  }
  const result = stream === 'BETS' ? validateBetsEvent(room, json) : validateEngineCommand(room, json);
  if (!result.ok) {
    return refused(`schema: ${result.error.map((issue) => issue.path).join(', ')}`);
  }
  return { stream, id, input: result.value, problem: null };
}

/** Decodes the reply of `XREADGROUP`: entries in the order Redis returned them. Pure. */
export function decodeReadReply(reply: unknown, room: EngineRoom = SINGLE_OPERATOR_ROOM): ReadEntry[] {
  const entries: ReadEntry[] = [];
  if (!Array.isArray(reply)) return entries;
  for (const perStream of reply) {
    if (!Array.isArray(perStream)) continue;
    const [key, items]: unknown[] = perStream;
    const stream = streamCodeOf(key, room);
    if (stream === null || !Array.isArray(items)) continue;
    for (const item of items) {
      if (!Array.isArray(item)) continue;
      const [id, fields]: unknown[] = item;
      if (typeof id !== 'string') continue;
      entries.push(decodeEntry(stream, id, fields, room));
    }
  }
  return entries;
}

export interface InputReaderOptions {
  /** Connection used for reading. With `blockMs` it must be dedicated: a blocking read holds it. */
  readonly redis: Redis;
  readonly logger: EngineLogger;
  /** Most entries taken per stream in one read. */
  readonly count?: number;
  /** The room whose streams are read (J6-K1). Defaults to the single-operator contract. */
  readonly room?: EngineRoom;
}

const DEFAULT_COUNT = 256;

export class RedisInputReader {
  readonly #redis: Redis;
  readonly #logger: EngineLogger;
  readonly #count: number;
  readonly #room: EngineRoom;

  constructor(options: InputReaderOptions) {
    this.#redis = options.redis;
    this.#logger = options.logger;
    this.#count = options.count ?? DEFAULT_COUNT;
    this.#room = options.room ?? SINGLE_OPERATOR_ROOM;
  }

  /**
   * Entries delivered to the engine earlier and never acknowledged: those a previous engine
   * read without writing its answer. Read first at start-up, and again whenever the reader is
   * idle.
   */
  async readPending(): Promise<ReadEntry[]> {
    return this.#read('0', null);
  }

  /** New entries. Waits up to `blockMs` for one when given; returns at once otherwise. */
  async readNew(blockMs: number | null): Promise<ReadEntry[]> {
    return this.#read('>', blockMs);
  }

  async #read(from: '0' | '>', blockMs: number | null): Promise<ReadEntry[]> {
    const input = inputStreamsOf(this.#room.names);
    const streams = [input.BETS, input.COMMANDS, from, from] as const;
    const reply: unknown =
      blockMs === null
        ? await this.#redis.xreadgroup('GROUP', ENGINE_CONSUMER_GROUP, ENGINE_CONSUMER_NAME, 'COUNT', this.#count, 'STREAMS', ...streams)
        : await this.#redis.xreadgroup(
            'GROUP',
            ENGINE_CONSUMER_GROUP,
            ENGINE_CONSUMER_NAME,
            'COUNT',
            this.#count,
            'BLOCK',
            blockMs,
            'STREAMS',
            ...streams,
          );
    const entries = decodeReadReply(reply, this.#room);
    for (const entry of entries) {
      if (entry.input === null) {
        this.#logger.warn('input_rejected', { stream: entry.stream, id: entry.id, problem: entry.problem });
      }
    }
    return entries;
  }
}
