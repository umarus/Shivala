import { REDIS_KEYS, STREAM_PAYLOAD_FIELD } from '@shivala/protocol';
import { roomPubSubChannels, roomRedisKeys, roomRedisStreams } from '@shivala/protocol/multi-operator';
import type { Redis } from 'ioredis';

/**
 * What the back-office API reads and writes in Redis (BACKOFFICE.md §7.1: it never subscribes
 * to Redis for the live screen; it reads the public state and writes the durable commands).
 *
 * Rights of its Redis account (D-091), for the deployment: READ the round snapshot and the play
 * state of the room; WRITE (XADD) the engine commands stream of the room (pause, resume);
 * PUBLISH on the broadcast channel of the room (`game.state` of an operator or a player);
 * everything under `shivala:backoffice:` (its own keys, below). Nothing else: never the lock,
 * the epoch or the chain cursor of an engine.
 *
 * Its own keys (to add to the contract, request to Awa in the journal):
 * - `shivala:backoffice:request:<userId>:<requestId>`: the answer of a write, for its replay (72 h);
 * - `shivala:backoffice:totp:<userId>:<step>`: a one-time code used once (2 minutes).
 * It also READS the presence hashes of the gateways (`shivala:gateway:presence:<gatewayId>`,
 * connections per operator) and the holder key of a player's session (connected or not).
 * Neither holds a secret: a stored answer is what the contract lets the user see.
 */
export const BACKOFFICE_REDIS_PREFIX = 'shivala:backoffice:';

export interface RoomReading {
  /** `PublicRoundSnapshot` of the room, or of the single-operator engine while it runs (JSON text). */
  readonly snapshot: string | null;
  readonly playState: string | null;
}

export interface BackofficeRedis {
  readRoom(roomId: string): Promise<RoomReading>;
  appendEngineCommand(roomId: string, commandJson: string): Promise<void>;
  publishBroadcast(roomId: string, envelopeJson: string): Promise<void>;
  /** `true` the first time a (user, step) is claimed: a one-time code is accepted once. */
  claimTotpStep(userId: string, step: number): Promise<boolean>;
  /** Idempotency of the writes: see `idempotency.ts`. */
  reserveRequest(key: string, recordJson: string, ttlMs: number): Promise<string | null>;
  completeRequest(key: string, recordJson: string, ttlMs: number): Promise<void>;
  releaseRequest(key: string): Promise<void>;
  /** Sum per operator of the connection counts the gateways publish (one hash per gateway, expiring). */
  readPresence(prefix: string): Promise<Map<string, number>>;
  exists(key: string): Promise<boolean>;
}

/** `broadcastChannel`: replaces the channel of the room (tests: Pub/Sub ignores the logical databases). */
export function createBackofficeRedis(redis: Redis, options: { readonly broadcastChannel?: string } = {}): BackofficeRedis {
  return {
    async readRoom(roomId) {
      const keys = roomRedisKeys(roomId);
      const [room = null, legacy = null, playState = null] = await redis.mget(keys.roundSnapshot, REDIS_KEYS.roundSnapshot, keys.playState);
      return { snapshot: room ?? legacy, playState };
    },
    async appendEngineCommand(roomId, commandJson) {
      await redis.xadd(roomRedisStreams(roomId).engineCommands, '*', STREAM_PAYLOAD_FIELD, commandJson);
    },
    async publishBroadcast(roomId, envelopeJson) {
      await redis.publish(options.broadcastChannel ?? roomPubSubChannels(roomId).broadcast, envelopeJson);
    },
    async claimTotpStep(userId, step) {
      return (await redis.set(`${BACKOFFICE_REDIS_PREFIX}totp:${userId}:${String(step)}`, '1', 'PX', 120_000, 'NX')) === 'OK';
    },
    async reserveRequest(key, recordJson, ttlMs) {
      const written = await redis.set(key, recordJson, 'PX', ttlMs, 'NX');
      return written === 'OK' ? null : ((await redis.get(key)) ?? null);
    },
    async completeRequest(key, recordJson, ttlMs) {
      await redis.set(key, recordJson, 'PX', ttlMs);
    },
    async releaseRequest(key) {
      await redis.del(key);
    },
    async readPresence(prefix) {
      const totals = new Map<string, number>();
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
        cursor = next;
        for (const key of keys) {
          for (const [operatorId, count] of Object.entries(await redis.hgetall(key))) {
            const value = Number(count);
            if (Number.isSafeInteger(value) && value >= 0) totals.set(operatorId, (totals.get(operatorId) ?? 0) + value);
          }
        }
      } while (cursor !== '0');
      return totals;
    },
    async exists(key) {
      return (await redis.exists(key)) === 1;
    },
  };
}
