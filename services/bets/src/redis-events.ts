import type { BetsEvent } from '@shivala/protocol';
import { REDIS_STREAMS, betsEventSchema } from '@shivala/protocol';
import type { Redis } from 'ioredis';
import * as v from 'valibot';

import type { BetsEventSink } from './ports.js';

/**
 * `BetsEventSink` on the durable Redis stream `REDIS_STREAMS.betsEvents` (D-014).
 *
 * One entry per message, with a single field `payload` that holds the message as JSON: the
 * layout of the three streams, as the engine writes and reads it (`STREAM_PAYLOAD_FIELD` of
 * `@shivala/engine`; decision of the coordinator of 2026-11-30, to be recorded in
 * `@shivala/protocol` by Awa). The same field is read on the engine events (`engine-stream.ts`).
 *
 * An event is validated against `betsEventSchema` before it is written: nothing that the
 * contract refuses reaches the stream. `write` rejects when Redis did not confirm the append.
 */
export const STREAM_PAYLOAD_FIELD = 'payload';
/** Former name of the constant (J2-M3). Same value as `STREAM_PAYLOAD_FIELD`. */
export const BETS_EVENT_STREAM_FIELD = STREAM_PAYLOAD_FIELD;

/** The payload of a stream entry (`[field, value, field, value...]`), or `null` when it has none. */
export function payloadOfStreamEntry(fields: readonly unknown[] | null | undefined): string | null {
  if (fields === null || fields === undefined) return null;
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const value = fields[i + 1];
    if (fields[i] === STREAM_PAYLOAD_FIELD && typeof value === 'string') return value;
  }
  return null;
}

export class RedisBetsEventSink implements BetsEventSink {
  readonly #redis: Redis;

  constructor(redis: Redis) {
    this.#redis = redis;
  }

  async write(event: BetsEvent): Promise<void> {
    const valid = v.parse(betsEventSchema, event);
    await this.#redis.xadd(REDIS_STREAMS.betsEvents, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(valid));
  }
}

/** Reads back the events of the stream, oldest first, from `afterId` (exclusive). For readers and tests. */
export async function readBetsEventStream(redis: Redis, afterId = '-'): Promise<readonly { readonly id: string; readonly event: BetsEvent }[]> {
  const entries = await redis.xrange(REDIS_STREAMS.betsEvents, afterId === '-' ? '-' : `(${afterId}`, '+');
  return entries.map(([id, fields]) => ({ id, event: v.parse(betsEventSchema, JSON.parse(payloadOfStreamEntry(fields) ?? 'null')) }));
}
