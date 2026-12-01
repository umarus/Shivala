import { randomUUID } from 'node:crypto';

import {
  BETS_CONSUMER_GROUP,
  engineEventSchema,
  REDIS_KEYS,
  REDIS_PUBSUB_CHANNELS,
  REDIS_STREAMS,
  validate,
} from '@shivala/protocol';
import type { BetsEvent, EngineCommand, EngineEvent, GameConfigSnapshot } from '@shivala/protocol';
import { Redis } from 'ioredis';

import type { EngineRuntime } from '../engine-runtime.js';
import { connectEngineRedis } from '../redis/connection.js';
import { STREAM_PAYLOAD_FIELD } from '../redis/scripts.js';
import type { ManualClock } from './manual-clock.js';

/**
 * Support of the engine's own integration tests (`*.integration.test.ts`, real Redis). It
 * plays the neighbours of the engine: the bets service (configuration, bets, closure of the
 * rounds, consumer group on the engine events) and a gateway (cashout commands, subscription
 * to the broadcast channel). Not part of the public API of the workspace.
 */

/** The Redis logical database of the test file (CONVENTIONS §8): `REDIS_URL`, read when called. */
export function testRedisUrl(): string {
  const url = process.env['REDIS_URL'];
  if (url === undefined || url === '') {
    throw new Error('REDIS_URL is not set: run the integration tests with `npm run test:integration`');
  }
  return url;
}

/** A plain connection for the test's own reads and writes. */
export function connectTestRedis(): Redis {
  const redis = new Redis(testRedisUrl(), { maxRetriesPerRequest: 1 });
  redis.on('error', () => undefined);
  return redis;
}

/**
 * What makes the engines of ONE test file its own on a Redis server shared with the files that
 * run at the same time (D-088, rule 2; EC-55): a connection name nobody else carries, and a
 * broadcast channel nobody else publishes on. Keys and streams are isolated by the logical
 * database of the file; connection names and Pub/Sub channels are common to the whole server.
 */
export interface TestEngineIdentity {
  readonly connectionName: string;
  readonly channel: string;
}

export function createTestEngineIdentity(): TestEngineIdentity {
  const id = randomUUID();
  return { connectionName: `shivala-engine-test-${id}`, channel: `shivala-test:broadcast:${id}` };
}

/**
 * The connection of a test engine: the very settings of `connectEngineRedis`, under the name
 * of the test. With `privateChannel` (the default), the ONE argument that names the broadcast
 * channel is replaced by the channel of the test on its way to Redis: the scripts of the
 * engine are the real ones, unchanged, and what they publish reaches this test only.
 */
export async function connectTestEngineRedis(identity: TestEngineIdentity, options: { readonly privateChannel?: boolean } = {}): Promise<Redis> {
  const redis = await connectEngineRedis(testRedisUrl(), { connectionName: identity.connectionName });
  if (options.privateChannel === false) {
    return redis;
  }
  const swap = (args: unknown[]): unknown[] => args.map((arg) => (arg === REDIS_PUBSUB_CHANNELS.broadcast ? identity.channel : arg));
  return new Proxy(redis, {
    get(target, property) {
      if (property === 'eval' || property === 'evalsha') {
        const call = (target[property] as (...args: unknown[]) => unknown).bind(target);
        return (...args: unknown[]) => call(...swap(args));
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

export async function publishGameConfig(redis: Redis, snapshot: GameConfigSnapshot): Promise<void> {
  await redis.set(REDIS_KEYS.gameConfig, JSON.stringify(snapshot));
}

export async function writeBetsEvent(redis: Redis, event: BetsEvent): Promise<string | null> {
  return redis.xadd(REDIS_STREAMS.betsEvents, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(event));
}

export async function writeEngineCommand(redis: Redis, command: EngineCommand): Promise<string | null> {
  return redis.xadd(REDIS_STREAMS.engineCommands, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(command));
}

export interface StreamRecord {
  readonly id: string;
  readonly payload: string;
}

function recordsOf(items: readonly [id: string, fields: string[] | null][]): StreamRecord[] {
  return items.map(([id, fields]) => {
    const index = fields?.indexOf(STREAM_PAYLOAD_FIELD) ?? -1;
    return { id, payload: (index >= 0 ? fields?.[index + 1] : undefined) ?? '' };
  });
}

/** Every entry of a stream after `afterId` (exclusive), in stream order. */
export async function readStream(redis: Redis, stream: string, afterId = '0-0'): Promise<StreamRecord[]> {
  return recordsOf(await redis.xrange(stream, `(${afterId}`, '+'));
}

/** Parses an engine event read from Redis; fails the test when it does not match its schema. */
export function parseEngineEvent(payload: string): EngineEvent {
  const result = validate(engineEventSchema, JSON.parse(payload));
  if (!result.ok) {
    throw new Error(`engine event rejected by its schema: ${result.error.map((issue) => issue.path).join(', ')}`);
  }
  return result.value;
}

/** Every event of the engine-events stream, in stream order. */
export async function readEngineEvents(redis: Redis): Promise<EngineEvent[]> {
  return (await readStream(redis, REDIS_STREAMS.engineEvents)).map((record) => parseEngineEvent(record.payload));
}

/**
 * Stand-in for the bets service as a CONSUMER of the engine events: reads through the group
 * `bets` with acknowledgement, deduplicates by `seq`, and closes every round that ended
 * (`bets.round_closed`), as the real service does once the outcomes are recorded (D-025).
 */
export class BetsStandIn {
  readonly #redis: Redis;
  readonly #consumer: string;
  readonly #closeRounds: boolean;
  readonly #resendClosureAfterMs: number | null;
  /** Rounds closed and not settled yet: the closure written, and when (real time). */
  readonly #owed = new Map<string, { readonly closure: BetsEvent; sentAt: number }>();
  /** Events applied, each once, in the order of `seq`. */
  readonly applied: EngineEvent[] = [];
  /** Deliveries received, duplicates included. */
  deliveries = 0;
  #lastSeq: number;

  /**
   * `resendClosureAfterMs`: like the real service (D-025), writes `bets.round_closed` AGAIN,
   * that long after the last time, until `engine.round_settled` is applied — the engine that
   * read the first one may have died before it settled the round. Real time; off by default.
   */
  constructor(redis: Redis, options: { readonly consumer?: string; readonly closeRounds?: boolean; readonly lastSeq?: number; readonly resendClosureAfterMs?: number } = {}) {
    this.#redis = redis;
    this.#consumer = options.consumer ?? 'bets-1';
    this.#closeRounds = options.closeRounds ?? true;
    this.#resendClosureAfterMs = options.resendClosureAfterMs ?? null;
    this.#lastSeq = options.lastSeq ?? 0;
  }

  get lastSeq(): number {
    return this.#lastSeq;
  }

  /** Reads what was delivered and never acknowledged, then what is new. Returns the events applied. */
  async pump(options: { readonly acknowledge?: boolean } = {}): Promise<EngineEvent[]> {
    const fresh: EngineEvent[] = [];
    for (const from of ['0', '>']) {
      const reply = await this.#redis.xreadgroup('GROUP', BETS_CONSUMER_GROUP, this.#consumer, 'COUNT', 10_000, 'STREAMS', REDIS_STREAMS.engineEvents, from);
      for (const [, items] of reply ?? []) {
        for (const record of recordsOf(items)) {
          this.deliveries += 1;
          const event = parseEngineEvent(record.payload);
          if (event.seq === this.#lastSeq + 1) {
            this.#lastSeq = event.seq;
            this.applied.push(event);
            fresh.push(event);
          } else if (event.seq > this.#lastSeq + 1) {
            throw new Error(`engine event ahead of its turn: seq ${String(event.seq)} after ${String(this.#lastSeq)}`);
          }
          if (options.acknowledge !== false) {
            await this.#redis.xack(REDIS_STREAMS.engineEvents, BETS_CONSUMER_GROUP, record.id);
          }
        }
      }
    }
    if (this.#closeRounds) {
      for (const event of fresh) {
        if (event.type === 'engine.round_crashed' || event.type === 'engine.round_voided') {
          const closure: BetsEvent = {
            type: 'bets.round_closed',
            eventId: `bets.round_closed:${event.roundId}`,
            roundId: event.roundId,
            emittedAtMs: event.emittedAtMs,
            voided: event.type === 'engine.round_voided',
          };
          await writeBetsEvent(this.#redis, closure);
          this.#owed.set(event.roundId, { closure, sentAt: performance.now() });
        } else if (event.type === 'engine.round_settled') {
          this.#owed.delete(event.roundId);
        }
      }
      if (this.#resendClosureAfterMs !== null) {
        for (const owed of this.#owed.values()) {
          if (performance.now() - owed.sentAt < this.#resendClosureAfterMs) continue;
          owed.sentAt = performance.now();
          await writeBetsEvent(this.#redis, owed.closure);
        }
      }
    }
    return fresh;
  }
}

/** Collects every message published on the broadcast channel, in order, as raw text. */
export class BroadcastListener {
  readonly messages: string[] = [];
  readonly #redis: Redis;
  #markers = 0;
  readonly #id = randomUUID();
  readonly #channel: string;

  private constructor(redis: Redis, channel: string) {
    this.#redis = redis;
    this.#channel = channel;
  }

  /** Listens to `channel`: the channel of the test, or the real one in a file that runs alone. */
  static async open(channel: string = REDIS_PUBSUB_CHANNELS.broadcast): Promise<BroadcastListener> {
    const redis = connectTestRedis();
    const listener = new BroadcastListener(redis, channel);
    redis.on('message', (_channel: string, message: string) => {
      // Markers of other listeners (Pub/Sub is shared by every database of the server) are not messages.
      if (!message.startsWith('test-marker-') || message.startsWith(`test-marker-${listener.#id}-`)) listener.messages.push(message);
    });
    await redis.subscribe(channel);
    return listener;
  }

  /**
   * Waits until every message published before this call has been received: publishes a marker
   * through `publisher` and waits for it. Pub/Sub keeps the order of publication.
   */
  async sync(publisher: Redis): Promise<void> {
    this.#markers += 1;
    const marker = `test-marker-${this.#id}-${String(this.#markers)}`;
    await publisher.publish(this.#channel, marker);
    const deadline = performance.now() + 10_000;
    while (performance.now() < deadline) {
      const index = this.messages.indexOf(marker);
      if (index >= 0) {
        this.messages.splice(index, 1);
        return;
      }
      await new Promise((resolve) => setImmediate(resolve));
    }
    throw new Error('BroadcastListener.sync: the marker never arrived');
  }

  async close(): Promise<void> {
    await this.#redis.quit();
  }
}

export interface DriveRedisOptions {
  readonly runtime: EngineRuntime;
  readonly clock: ManualClock;
  readonly bets: BetsStandIn;
  readonly stepMs: number;
  /** Number of rounds to bring to `SETTLED`. */
  readonly rounds: number;
  /** Called after every step, with the events the bets stand-in applied during it. */
  readonly onStep?: (fresh: readonly EngineEvent[]) => Promise<void> | void;
  readonly maxSteps?: number;
}

/**
 * Drives a manually started runtime on a manual clock, against the real Redis, until `rounds`
 * rounds are settled: no real waiting, every step is clock + inputs + tick + writes.
 */
export async function driveRedisRounds(options: DriveRedisOptions): Promise<number> {
  const { runtime, clock, bets, stepMs, rounds } = options;
  const maxSteps = options.maxSteps ?? 5_000_000;
  let settled = 0;
  let steps = 0;
  while (settled < rounds) {
    if (steps >= maxSteps || runtime.stopReason !== null || runtime.status.phase === 'HALTED') {
      throw new Error(`driveRedisRounds: stopped after ${String(steps)} steps with ${String(settled)} rounds settled`);
    }
    clock.advance(stepMs);
    await runtime.step();
    const fresh = await bets.pump();
    settled += fresh.filter((event) => event.type === 'engine.round_settled').length;
    steps += 1;
    await options.onStep?.(fresh);
  }
  return steps;
}

/**
 * Closes a connection that is in `MONITOR` mode. The server keeps streaming the commands of
 * every database until the socket is gone: stop listening first, so that a line that arrives
 * during the close is not taken for the reply to a command.
 */
export function closeMonitor(monitor: Redis): void {
  monitor.stream.removeAllListeners('data');
  monitor.disconnect();
}
