import { performance } from 'node:perf_hooks';

import type { EngineEvent } from '@shivala/protocol';
import { BETS_CONSUMER_GROUP, REDIS_STREAMS, engineEventSchema } from '@shivala/protocol';
import type { Redis } from 'ioredis';
import * as v from 'valibot';

import type { EngineEventApplication } from './engine-events.js';
import type { AlertSink, BetsLogger, BetsSettings } from './ports.js';
import { payloadOfStreamEntry } from './redis-events.js';

/**
 * Reader of the durable stream engine -> bets service (`REDIS_STREAMS.engineEvents`), as the
 * engine writes it (J2-K3): one entry per event, the event as JSON in the field `payload`,
 * read through the consumer group `BETS_CONSUMER_GROUP`.
 *
 * MODE OF CONSUMPTION (the choice D-058 leaves to J2-M4; ARCHITECTURE §8.9). Every replica of
 * the service is a consumer of the SAME group, under its own consumer name. Redis hands each
 * entry to one replica; the order in which entries reach the replicas does not matter, because
 * the truth of "already applied" is the cursor in the database, never the acknowledgement:
 *
 *  - a replica sorts what it holds by `seq` and hands each event to `apply`, which classifies
 *    it by `resolveEngineEvent` under the lock of the cursor;
 *  - it acknowledges (`XACK`) only what `apply` allows: an event applied and committed, a
 *    proven redelivery, an event of a deposed epoch;
 *  - an event AHEAD of the cursor (another replica holds the one before) is neither applied nor
 *    acknowledged: it stays in the pending list of this consumer and is read again at each
 *    turn (O-3). Beyond `engineEventGapAlertMs` it raises `ENGINE_EVENT_GAP`, once per gap, and
 *    the application stays stopped at the missing position (O-9);
 *  - a `CONFLICT` is never acknowledged either: it stays pending, kept in full in the database;
 *  - entries a replica read and never acknowledged — it stopped, or it is stuck — are taken
 *    over after `engineEventClaimIdleMs` (`XAUTOCLAIM`), so no event waits for a dead reader.
 *
 * An entry that is not a valid engine event — no `payload` field, a value that is not JSON, a
 * message the schema refuses — is NOT A MESSAGE (D-078): it is never applied; it is logged
 * once (field names only), reported once (`STREAM_ENTRY_REJECTED`, D-080), acknowledged and
 * so set aside. If it stood for a position, the gap alert reports the missing event (O-9).
 *
 * The group is created by the engine when it takes its epoch, from the first event; this
 * reader creates it the same way when it starts first (`ensureGroup`).
 */

export interface EngineEventReaderOptions {
  /** Connection for the non-blocking reads and the acknowledgements. Left open by `stop()`. */
  readonly redis: Redis;
  /** Name of this replica in the consumer group: stable for a replica, distinct between replicas. */
  readonly consumer: string;
  /** Applies one event, in order (`BetsService.applyEngineEvent`). */
  readonly apply: (event: EngineEvent) => Promise<EngineEventApplication>;
  readonly settings: Pick<BetsSettings, 'engineEventGapAlertMs' | 'engineEventReadBlockMs' | 'engineEventClaimIdleMs'>;
  readonly alerts: AlertSink;
  readonly logger: BetsLogger;
  /** Most entries taken in one read. */
  readonly count?: number;
  /** J6-M3: the stream read (default `REDIS_STREAMS.engineEvents`; the engine of a room: `roomRedisStreams(room).engineEvents`). */
  readonly stream?: string;
  /**
   * J6-M3: how a payload (parsed JSON) becomes an engine event (default: `engineEventSchema` of
   * the single-operator contract). The room mode reads the multi-operator contract and refuses
   * an event of another room (`room-mode.ts`).
   */
  readonly decode?: (payload: unknown) => DecodedEngineEvent;
}

/** What `decode` makes of a payload: an event to apply, or why it is not one (field names only). */
export type DecodedEngineEvent = { readonly ok: true; readonly event: EngineEvent } | { readonly ok: false; readonly problem: string };

/** The single-operator decoding: `engineEventSchema` of the root of `@shivala/protocol`. */
export function decodeSingleOperatorEngineEvent(payload: unknown): DecodedEngineEvent {
  const parsed = v.safeParse(engineEventSchema, payload);
  if (parsed.success) return { ok: true, event: parsed.output };
  return { ok: false, problem: `schema: ${parsed.issues.map((issue) => (issue.path ?? []).map((item) => String(item.key)).join('.')).join(', ')}` };
}

export interface PumpReport {
  /** Entries looked at during this turn (pending ones included). */
  readonly read: number;
  /** Events applied and committed by this replica during this turn. */
  readonly applied: number;
  /** Entries acknowledged during this turn. */
  readonly acknowledged: number;
  /** Entries left unacknowledged: ahead of the cursor, or in conflict. */
  readonly held: number;
}

interface Entry {
  readonly id: string;
  readonly event: EngineEvent | null;
}

const DEFAULT_COUNT = 512;
const isBusyGroup = (error: unknown): boolean => error instanceof Error && error.message.includes('BUSYGROUP');

type StreamItems = readonly (readonly [id: string, fields: string[] | null])[];

export class RedisEngineEventReader {
  readonly #options: EngineEventReaderOptions;
  readonly #count: number;
  readonly #stream: string;
  readonly #decodePayload: (payload: unknown) => DecodedEngineEvent;
  /** Entries known not to be valid events: logged and reported once, even if their acknowledgement must be sent again. */
  readonly #invalid = new Set<string>();
  /** Entries in conflict already handed to `apply` (kept in the database): not applied again at each turn. */
  readonly #conflicts = new Set<string>();
  /** Since when the application has been stopped before an event ahead of the cursor. */
  #gapSince: { readonly seq: number; readonly at: number; alerted: boolean } | null = null;
  #pumping: Promise<PumpReport> | null = null;
  #again = false;
  #loop: Promise<void> | null = null;
  #blocking: Redis | null = null;
  #stopped = false;

  constructor(options: EngineEventReaderOptions) {
    this.#options = options;
    this.#count = options.count ?? DEFAULT_COUNT;
    this.#stream = options.stream ?? REDIS_STREAMS.engineEvents;
    this.#decodePayload = options.decode ?? decodeSingleOperatorEngineEvent;
  }

  /** Creates the consumer group from the first event if it does not exist yet (same call as the engine's). */
  async ensureGroup(): Promise<void> {
    try {
      await this.#options.redis.xgroup('CREATE', this.#stream, BETS_CONSUMER_GROUP, '0', 'MKSTREAM');
    } catch (error) {
      if (!isBusyGroup(error)) throw error;
    }
  }

  /**
   * One turn: takes over what dead consumers left, reads what this consumer holds and what is
   * new, applies in the order of `seq`, acknowledges what may be. Concurrent calls share a
   * turn, followed by another one. Rejects on an infrastructure failure: nothing is lost, the
   * unacknowledged entries are read again.
   */
  pump(): Promise<PumpReport> {
    if (this.#pumping !== null) {
      this.#again = true;
      return this.#pumping;
    }
    const pumping = this.#pumpOnce().finally(() => {
      this.#pumping = null;
      if (this.#again && !this.#stopped) {
        this.#again = false;
        this.pump().catch(() => undefined);
      }
    });
    this.#pumping = pumping;
    return pumping;
  }

  /** Applies everything that can be read now: turns until one applies nothing. For S-4 and for tests. */
  async drain(): Promise<void> {
    for (;;) {
      const report = await this.pump();
      if (report.applied === 0) return;
    }
  }

  /** Starts the real-time loop: a blocking read on a dedicated connection wakes the turns. */
  async start(): Promise<void> {
    if (this.#loop !== null || this.#stopped) return;
    await this.ensureGroup();
    const blocking = this.#options.redis.duplicate();
    blocking.on('error', () => undefined);
    this.#blocking = blocking;
    this.#loop = this.#readForever(blocking);
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    this.#blocking?.disconnect();
    this.#blocking = null;
    await this.#loop?.catch(() => undefined);
    await this.#pumping?.catch(() => undefined);
  }

  // -------------------------------------------------------------------------

  async #readForever(blocking: Redis): Promise<void> {
    const { settings, logger, consumer } = this.#options;
    while (!this.#stopped) {
      try {
        await this.pump();
        if (this.#stopped) return;
        // Wakes up at the first new entry; what it delivers lands in the pending list of this
        // consumer and is applied by the turn that follows.
        await blocking.xreadgroup('GROUP', BETS_CONSUMER_GROUP, consumer, 'COUNT', this.#count, 'BLOCK', this.#blockMs(settings.engineEventReadBlockMs), 'STREAMS', this.#stream, '>');
      } catch (error) {
        if (this.#stopped) return;
        logger.warn('engine_events_read_failed', { error: error instanceof Error ? error.name : 'unknown' });
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  }

  /** While events are held ahead of the cursor, the turns come faster than the blocking time. */
  #blockMs(blockMs: number): number {
    return this.#gapSince === null ? blockMs : Math.min(blockMs, 50);
  }

  async #pumpOnce(): Promise<PumpReport> {
    const { redis, consumer, settings } = this.#options;
    const stream = this.#stream;
    const entries = new Map<string, Entry>();
    const collect = (items: StreamItems | null | undefined): void => {
      for (const [id, fields] of items ?? []) if (!entries.has(id)) entries.set(id, this.#decode(id, fields));
    };

    // 1. What other consumers read and left unacknowledged for too long.
    const claimed: unknown = await redis.xautoclaim(stream, BETS_CONSUMER_GROUP, consumer, settings.engineEventClaimIdleMs, '0-0', 'COUNT', this.#count);
    if (Array.isArray(claimed) && Array.isArray(claimed[1])) collect(claimed[1] as StreamItems);
    // 2. What this consumer already holds, then what is new.
    for (const from of ['0', '>'] as const) {
      const reply = (await redis.xreadgroup('GROUP', BETS_CONSUMER_GROUP, consumer, 'COUNT', this.#count, 'STREAMS', stream, from)) as readonly (readonly [string, StreamItems])[] | null;
      for (const [, items] of reply ?? []) collect(items);
    }

    const ordered = [...entries.values()].filter((entry): entry is Entry & { event: EngineEvent } => entry.event !== null).sort((a, b) => a.event.seq - b.event.seq || a.event.engineEpoch - b.event.engineEpoch);
    // D-078: what is not a message is set aside — acknowledged, never applied.
    const acknowledge: string[] = [...entries.values()].filter((entry) => entry.event === null).map((entry) => entry.id);
    let applied = 0;
    let earliestEarly: number | null = null;
    for (const entry of ordered) {
      if (this.#conflicts.has(entry.id)) continue;
      const application = await this.#options.apply(entry.event);
      if (application.acknowledge) acknowledge.push(entry.id);
      if (application.disposition === 'APPLY') applied += 1;
      if (application.disposition === 'CONFLICT') this.#conflicts.add(entry.id);
      if (application.disposition === 'EARLY') {
        earliestEarly ??= entry.event.seq;
        // Everything after it is ahead of the cursor as well: nothing more to try this turn.
        break;
      }
    }
    if (acknowledge.length > 0) await redis.xack(stream, BETS_CONSUMER_GROUP, ...acknowledge);
    this.#watchGap(earliestEarly);
    return { read: entries.size, applied, acknowledged: acknowledge.length, held: entries.size - acknowledge.length };
  }

  /** O-9: the event before `seq` is missing. Reported once when it lasts; never skipped. */
  #watchGap(earliestEarly: number | null): void {
    if (earliestEarly === null) {
      this.#gapSince = null;
      return;
    }
    if (this.#gapSince === null || this.#gapSince.seq !== earliestEarly) {
      this.#gapSince = { seq: earliestEarly, at: performance.now(), alerted: false };
      return;
    }
    const waitingMs = Math.round(performance.now() - this.#gapSince.at);
    if (!this.#gapSince.alerted && waitingMs >= this.#options.settings.engineEventGapAlertMs) {
      this.#gapSince.alerted = true;
      this.#options.alerts.raise({ code: 'ENGINE_EVENT_GAP', context: { heldSeq: earliestEarly, waitingMs } });
    }
  }

  #decode(id: string, fields: readonly unknown[] | null): Entry {
    const payload = payloadOfStreamEntry(fields);
    let problem: string;
    if (payload === null) {
      // A claimed entry whose message was deleted from the stream comes back without fields.
      problem = 'no payload field';
    } else {
      let json: unknown;
      try {
        json = JSON.parse(payload);
      } catch {
        json = undefined;
      }
      if (json === undefined) problem = 'payload is not JSON';
      else {
        const decoded = this.#decodePayload(json);
        if (decoded.ok) return { id, event: decoded.event };
        problem = decoded.problem;
      }
    }
    if (!this.#invalid.has(id)) {
      this.#invalid.add(id);
      if (this.#invalid.size > 10_000) this.#invalid.clear();
      this.#options.logger.error('engine_event_rejected', { id, problem });
      this.#options.alerts.raise({ code: 'STREAM_ENTRY_REJECTED', context: { stream: this.#stream, id, problem } });
    }
    return { id, event: null };
  }
}
