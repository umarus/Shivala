import { REDIS_KEYS, STREAM_PAYLOAD_FIELD } from '@shivala/protocol';
import { BACKOFFICE_REDIS_PREFIX, BACKOFFICE_TOTP_USED_TTL_MS, backofficeTotpUsedKey, roomPubSubChannels, roomRedisKeys, roomRedisStreams } from '@shivala/protocol/multi-operator';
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
 * Its own keys, all under `BACKOFFICE_REDIS_PREFIX` of the contract (`platform-keys.ts`, D-125):
 * - `shivala:backoffice:request:<userId>:<requestId>`: the answer of a write, for its replay (72 h);
 * - `shivala:backoffice:totp:<userId>:<step>`: a one-time code used once (2 minutes);
 * - `shivala:backoffice:invitation:<SHA-256 of the token>`: the user an invitation is for and its
 *   end (24 h); `shivala:backoffice:invitation-of:<userId>`: the SHA-256 of the user's current
 *   invitation, so that a new one replaces it (24 h) (D-120; to add to `PLATFORM_REDIS_RIGHTS`);
 * - `shivala:backoffice:enrollment:<userId>`: an enrolment started and not confirmed: the SHA-256
 *   of its invitation and its end (15 min). The pending secret itself is in the base, encrypted.
 * It also READS the presence hashes of the gateways (`shivala:gateway:presence:<gatewayId>`,
 * connections per operator) and the holder key of a player's session (connected or not).
 * Neither holds a secret: a stored answer is what the contract lets the user see.
 */
export { BACKOFFICE_REDIS_PREFIX };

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
  /** Stores an invitation by the SHA-256 of its token; the previous invitation of the user stops working. */
  saveInvitation(userId: string, tokenHash: string, expiresAtMs: number, ttlMs: number): Promise<void>;
  /** The invitation of a token's SHA-256, if it is still the user's current one. */
  readInvitation(tokenHash: string): Promise<StoredInvitation | null>;
  /** Removes an invitation (used) and the pending enrolment of its user. */
  consumeInvitation(userId: string, tokenHash: string): Promise<void>;
  savePendingEnrollment(userId: string, record: PendingEnrollment, ttlMs: number): Promise<void>;
  readPendingEnrollment(userId: string): Promise<PendingEnrollment | null>;
}

export interface StoredInvitation {
  readonly userId: string;
  readonly expiresAtMs: number;
}

export interface PendingEnrollment {
  readonly tokenHash: string;
  readonly pendingExpiresAtMs: number;
}

export const invitationKey = (tokenHash: string): string => `${BACKOFFICE_REDIS_PREFIX}invitation:${tokenHash}`;
export const invitationOfKey = (userId: string): string => `${BACKOFFICE_REDIS_PREFIX}invitation-of:${userId}`;
export const pendingEnrollmentKey = (userId: string): string => `${BACKOFFICE_REDIS_PREFIX}enrollment:${userId}`;

function parseRecord<T>(text: string | null, check: (value: Record<string, unknown>) => boolean): T | null {
  if (text === null) return null;
  try {
    const value = JSON.parse(text) as unknown;
    return typeof value === 'object' && value !== null && check(value as Record<string, unknown>) ? (value as T) : null;
  } catch {
    return null;
  }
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
      return (await redis.set(backofficeTotpUsedKey(userId, step), '1', 'PX', BACKOFFICE_TOTP_USED_TTL_MS, 'NX')) === 'OK';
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
    async saveInvitation(userId, tokenHash, expiresAtMs, ttlMs) {
      const previous = await redis.get(invitationOfKey(userId));
      const batch = redis.multi();
      if (previous !== null) batch.del(invitationKey(previous));
      batch.del(pendingEnrollmentKey(userId));
      batch.set(invitationKey(tokenHash), JSON.stringify({ userId, expiresAtMs }), 'PX', ttlMs);
      batch.set(invitationOfKey(userId), tokenHash, 'PX', ttlMs);
      await batch.exec();
    },
    async readInvitation(tokenHash) {
      const found = parseRecord<StoredInvitation>(await redis.get(invitationKey(tokenHash)), (value) => typeof value['userId'] === 'string' && typeof value['expiresAtMs'] === 'number');
      if (found === null) return null;
      // Only the user's current invitation works (a replaced one may survive in a race).
      return (await redis.get(invitationOfKey(found.userId))) === tokenHash ? found : null;
    },
    async consumeInvitation(userId, tokenHash) {
      await redis.multi().del(invitationKey(tokenHash)).del(invitationOfKey(userId)).del(pendingEnrollmentKey(userId)).exec();
    },
    async savePendingEnrollment(userId, record, ttlMs) {
      await redis.set(pendingEnrollmentKey(userId), JSON.stringify(record), 'PX', ttlMs);
    },
    async readPendingEnrollment(userId) {
      return parseRecord<PendingEnrollment>(await redis.get(pendingEnrollmentKey(userId)), (value) => typeof value['tokenHash'] === 'string' && typeof value['pendingExpiresAtMs'] === 'number');
    },
  };
}
