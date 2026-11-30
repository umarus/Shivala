import { randomUUID } from 'node:crypto';

import { REDIS_KEYS, REDIS_STREAMS } from '@shivala/protocol';
import type { Redis } from 'ioredis';

import { ENGINE_CONNECTION_NAME } from '../redis/connection.js';
import { closeMonitor, connectTestRedis, testRedisUrl } from './redis-harness.js';

/**
 * Sees EVERYTHING that happens in the Redis database of a test, from outside the engine
 * (PLAN J2-K3, validation of the secrecy of the crash point):
 *
 * - every command the server executes, with all its arguments (`MONITOR`), including each
 *   command run from inside a Lua script;
 * - every message published on any channel (`PSUBSCRIBE *`);
 * - the whole content of the database: every key, its type, its time to live, its value, and
 *   every entry of every stream.
 *
 * `capture()` returns what happened since the previous call, once it is certain that nothing
 * is still on its way. Not part of the public API of the workspace.
 */

export interface MonitoredCommand {
  /** `lua` for a command run by a script, otherwise the address of the client connection. */
  readonly source: string;
  /** Command name first, lower-cased; then its arguments exactly as the server received them. */
  readonly args: readonly string[];
}

export interface DumpedKey {
  readonly name: string;
  readonly type: string;
  /** Remaining time to live in milliseconds; -1 when the key never expires. */
  readonly pttlMs: number;
  /** Value of a string key; `null` for any other type. */
  readonly value: string | null;
}

export interface DumpedEntry {
  readonly stream: string;
  readonly id: string;
  readonly fields: readonly string[];
}

export interface Capture {
  readonly commands: readonly MonitoredCommand[];
  readonly messages: readonly { readonly channel: string; readonly message: string }[];
  readonly keys: readonly DumpedKey[];
  /** Entries added to any stream since the previous capture, in stream order. */
  readonly newEntries: readonly DumpedEntry[];
}

/** Pub/Sub is shared by every database of the server: each observer has its own marker channel. */
const MARKER_CHANNEL_PREFIX = 'shivala-test:observer-marker:';
const MARKER_TIMEOUT_MS = 10_000;

function addressOf(clientInfo: string): string {
  return /(?:^|\s)addr=(\S+)/.exec(clientInfo)?.[1] ?? '';
}

export class RedisObserver {
  readonly #admin: Redis;
  readonly #base: Redis;
  readonly #monitor: Redis;
  readonly #subscriber: Redis;
  readonly #ownSources = new Set<string>();
  readonly #markerChannel = `${MARKER_CHANNEL_PREFIX}${randomUUID()}`;
  #commands: MonitoredCommand[] = [];
  #messages: { channel: string; message: string }[] = [];
  #markers = 0;
  #monitorMarker = 0;
  #messageMarker = 0;
  readonly #lastEntryId = new Map<string, string>();
  readonly #entryCount = new Map<string, number>();

  private constructor(admin: Redis, base: Redis, monitor: Redis, subscriber: Redis) {
    this.#admin = admin;
    this.#base = base;
    this.#monitor = monitor;
    this.#subscriber = subscriber;
  }

  static async open(): Promise<RedisObserver> {
    const admin = connectTestRedis();
    const base = connectTestRedis();
    const subscriber = connectTestRedis();
    const monitor = await base.monitor();
    const observer = new RedisObserver(admin, base, monitor, subscriber);
    const database = new URL(testRedisUrl()).pathname.slice(1) || '0';
    observer.#ownSources.add(addressOf(String(await admin.client('INFO'))));
    monitor.on('monitor', (_time: string, args: string[], source: string, db: string) => {
      if (String(db) !== database) return;
      const [name = '', ...rest] = args;
      if (observer.#ownSources.has(source)) {
        if (name.toLowerCase() === 'publish' && rest[0] === observer.#markerChannel) observer.#monitorMarker = Number(rest[1]);
        return;
      }
      observer.#commands.push({ source, args: [name.toLowerCase(), ...rest] });
    });
    subscriber.on('pmessage', (_pattern: string, channel: string, message: string) => {
      if (channel === observer.#markerChannel) observer.#messageMarker = Number(message);
      else if (!channel.startsWith(MARKER_CHANNEL_PREFIX)) observer.#messages.push({ channel, message });
    });
    await subscriber.psubscribe('*');
    await observer.capture();
    return observer;
  }

  /** Forgets the streams seen so far: call it after the database was flushed. */
  reset(): void {
    this.#lastEntryId.clear();
    this.#entryCount.clear();
  }

  /** Addresses of the connections the engine opened (they carry its connection name). */
  async engineSources(): Promise<Set<string>> {
    const list = String(await this.#admin.client('LIST'));
    return new Set(
      list
        .split('\n')
        .filter((line) => new RegExp(`(?:^|\\s)name=${ENGINE_CONNECTION_NAME}(?:\\s|$)`).test(line))
        .map(addressOf),
    );
  }

  /** Everything since the previous capture: commands, messages, and the database as it stands. */
  async capture(): Promise<Capture> {
    this.#markers += 1;
    const marker = this.#markers;
    await this.#admin.publish(this.#markerChannel, String(marker));
    const deadline = performance.now() + MARKER_TIMEOUT_MS;
    while (this.#monitorMarker < marker || this.#messageMarker < marker) {
      if (performance.now() > deadline) throw new Error('RedisObserver: the marker never came back');
      await new Promise((resolve) => setImmediate(resolve));
    }
    const commands = this.#commands;
    const messages = this.#messages;
    this.#commands = [];
    this.#messages = [];

    const names = (await this.#admin.keys('*')).sort();
    const described = this.#admin.pipeline();
    for (const name of names) described.type(name).pttl(name);
    const meta = (await described.exec()) ?? [];
    const contents = this.#admin.pipeline();
    const keys: { name: string; type: string; pttlMs: number }[] = names.map((name, index) => ({
      name,
      type: String(meta[index * 2]?.[1]),
      pttlMs: Number(meta[index * 2 + 1]?.[1]),
    }));
    for (const key of keys) {
      if (key.type === 'string') contents.get(key.name);
      else if (key.type === 'stream') contents.xrange(key.name, `(${this.#lastEntryId.get(key.name) ?? '0-0'}`, '+').xlen(key.name);
      else contents.dump(key.name);
    }
    const read = (await contents.exec()) ?? [];
    const dumped: DumpedKey[] = [];
    const newEntries: DumpedEntry[] = [];
    let cursor = 0;
    for (const key of keys) {
      const reply: unknown = read[cursor]?.[1];
      cursor += 1;
      if (key.type === 'string') {
        dumped.push({ ...key, value: typeof reply === 'string' ? reply : null });
        continue;
      }
      dumped.push({ ...key, value: null });
      if (key.type !== 'stream') continue;
      const length = Number(read[cursor]?.[1]);
      cursor += 1;
      const items = Array.isArray(reply) ? reply : [];
      for (const item of items) {
        if (!Array.isArray(item)) continue;
        const [id, fields]: unknown[] = item;
        if (typeof id !== 'string') continue;
        newEntries.push({ stream: key.name, id, fields: Array.isArray(fields) ? fields.map(String) : [] });
        this.#lastEntryId.set(key.name, id);
      }
      const seen = (this.#entryCount.get(key.name) ?? 0) + items.length;
      this.#entryCount.set(key.name, seen);
      // A stream is only ever appended to: nothing was removed or rewritten behind our back.
      if (seen !== length) throw new Error(`RedisObserver: stream ${key.name} holds ${String(length)} entries, ${String(seen)} seen`);
    }
    return { commands, messages, keys: dumped, newEntries };
  }

  async close(): Promise<void> {
    closeMonitor(this.#monitor);
    for (const redis of [this.#base, this.#subscriber, this.#admin]) redis.disconnect();
    await Promise.resolve();
  }
}

/** The keys and streams the engine and its neighbours may create: anything else is unexpected. */
export const KNOWN_REDIS_NAMES: ReadonlySet<string> = new Set([...Object.values(REDIS_KEYS), ...Object.values(REDIS_STREAMS)]);
