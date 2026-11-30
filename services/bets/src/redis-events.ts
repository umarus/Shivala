import type { BetsEvent } from '@shivala/protocol';
import { REDIS_STREAMS, betsEventSchema } from '@shivala/protocol';
import type { Redis } from 'ioredis';
import * as v from 'valibot';

import type { BetsEventSink } from './ports.js';

/**
 * `BetsEventSink` on the durable Redis stream `REDIS_STREAMS.betsEvents` (D-014).
 *
 * One entry per event, with a single field `event` that holds the event as JSON. This layout
 * is a PROPOSAL of J2-M3: the contract names the stream but not the fields of an entry, and
 * the reader (engine, J2-K3) must agree — asked of Awa and Koffi in the journal.
 *
 * An event is validated against `betsEventSchema` before it is written: nothing that the
 * contract refuses reaches the stream. `write` rejects when Redis did not confirm the append.
 */
export const BETS_EVENT_STREAM_FIELD = 'event';

export class RedisBetsEventSink implements BetsEventSink {
  readonly #redis: Redis;

  constructor(redis: Redis) {
    this.#redis = redis;
  }

  async write(event: BetsEvent): Promise<void> {
    const valid = v.parse(betsEventSchema, event);
    await this.#redis.xadd(REDIS_STREAMS.betsEvents, '*', BETS_EVENT_STREAM_FIELD, JSON.stringify(valid));
  }
}

/** Reads back the events of the stream, oldest first, from `afterId` (exclusive). For readers and tests. */
export async function readBetsEventStream(redis: Redis, afterId = '-'): Promise<readonly { readonly id: string; readonly event: BetsEvent }[]> {
  const entries = await redis.xrange(REDIS_STREAMS.betsEvents, afterId === '-' ? '-' : `(${afterId}`, '+');
  return entries.map(([id, fields]) => {
    const index = fields.indexOf(BETS_EVENT_STREAM_FIELD);
    const raw = index >= 0 && index % 2 === 0 ? fields[index + 1] : undefined;
    return { id, event: v.parse(betsEventSchema, JSON.parse(raw ?? 'null')) };
  });
}
