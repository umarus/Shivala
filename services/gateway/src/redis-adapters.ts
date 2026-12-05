import { randomBytes } from 'node:crypto';

import { DEFAULT_ROOM_ID, REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS, STREAM_PAYLOAD_FIELD } from '@shivala/protocol';
import { LAUNCH_TICKET_KEY_PREFIX, launchTicketKey, roomPubSubChannels, roomRedisKeys, roomRedisStreams } from '@shivala/protocol/multi-operator';
import type { Redis } from 'ioredis';

import type { EngineGeneration, GatewayPubSub, GatewayStore } from './gateway.js';
import type { TicketStore } from './launcher.js';
import { SessionRegistry } from './session-registry.js';

/**
 * The Redis side of the gateway, behind the ports of `gateway.ts` and `launcher.ts`. Names come
 * from the contract (`channels.ts`, and `rooms.ts` of the multi-operator entry); a service never
 * hard-codes one — with ONE exception, said below.
 *
 * Two generations side by side (J6-Y1, until J6-K1 and J6-M3 are integrated): the names of the
 * room `main` (`roomRedisKeys`, `roomRedisStreams`, `roomPubSubChannels`) and the global names
 * of the single-operator engine. The gateway reads both snapshots in ONE `MGET`, listens to both
 * broadcast channels, and writes a cashout command to the stream of the engine that runs.
 *
 * Redis rights of the account of the gateways (D-091), for the multi-operator platform: read the
 * round snapshot and the play state of the room; write the engine commands stream of the room;
 * subscribe to the broadcast of the room; everything on the session names; and the launch
 * tickets (below). Nothing else.
 *
 * The launch tickets: `launchTicketKey` of the contract (`platform-keys.ts`, D-125), the SHA-256
 * of a ticket (64 hexadecimal characters) after `LAUNCH_TICKET_KEY_PREFIX`; written and read by
 * the gateways only (`PLATFORM_REDIS_RIGHTS.launchTicket`). NEVER A TICKET: its digest only, and
 * the verified session (no token, no secret), for 60 seconds, deleted at its first use (`GETDEL`).
 */
export { LAUNCH_TICKET_KEY_PREFIX };

export interface RedisGatewayPortsOptions {
  /** Connection for the commands. */
  readonly redis: Redis;
  /** A connection of its own for Pub/Sub: a subscribed connection sends no command. */
  readonly subscriber: Redis;
  /** Opaque identifier of this process. Default: random. */
  readonly gatewayId?: string;
  readonly holderLifeMs?: number;
  /** Default: the channels of the contract. Tests use private ones (Pub/Sub ignores logical databases). */
  readonly channels?: { readonly broadcast?: string; readonly roomBroadcast?: string; readonly sessions?: string };
}

export function createRedisGatewayPorts(options: RedisGatewayPortsOptions): { readonly store: GatewayStore; readonly pubsub: GatewayPubSub; readonly sessions: SessionRegistry; readonly tickets: TicketStore } {
  const { redis, subscriber } = options;
  const room = roomRedisKeys(DEFAULT_ROOM_ID);
  const legacyBroadcast = options.channels?.broadcast ?? REDIS_PUBSUB_CHANNELS.broadcast;
  const roomBroadcast = options.channels?.roomBroadcast ?? roomPubSubChannels(DEFAULT_ROOM_ID).broadcast;
  const sessions = new SessionRegistry({
    redis,
    gatewayId: options.gatewayId ?? `gw-${randomBytes(9).toString('base64url')}`,
    ...(options.holderLifeMs === undefined ? {} : { holderLifeMs: options.holderLifeMs }),
    ...(options.channels?.sessions === undefined ? {} : { channel: options.channels.sessions }),
  });
  const commandsStream = (target: EngineGeneration): string => (target === 'ROOM' ? roomRedisStreams(DEFAULT_ROOM_ID).engineCommands : REDIS_STREAMS.engineCommands);
  let listener: ((channel: string, raw: string) => void) | null = null;
  return {
    sessions,
    tickets: createRedisTicketStore(redis),
    store: {
      async readPublicState() {
        const [roomSnapshot = null, legacySnapshot = null, roomPlayState = null] = await redis.mget(room.roundSnapshot, REDIS_KEYS.roundSnapshot, room.playState);
        return { roomSnapshot, legacySnapshot, roomPlayState };
      },
      async appendEngineCommand(target, payloadJson) {
        // No length limit on the stream (D-079): an entry is removed by the trimming procedure only.
        await redis.xadd(commandsStream(target), '*', STREAM_PAYLOAD_FIELD, payloadJson);
      },
    },
    pubsub: {
      async subscribe(onBroadcast, onSessionSignal) {
        listener = (channel, raw): void => {
          if (channel === roomBroadcast) onBroadcast(raw, 'ROOM');
          else if (channel === legacyBroadcast) onBroadcast(raw, 'LEGACY');
          else if (channel === sessions.channel) onSessionSignal(raw);
        };
        subscriber.on('message', listener);
        await subscriber.subscribe(roomBroadcast, legacyBroadcast, sessions.channel);
      },
      async unsubscribe() {
        if (listener !== null) subscriber.off('message', listener);
        listener = null;
        await subscriber.unsubscribe(roomBroadcast, legacyBroadcast, sessions.channel);
      },
    },
  };
}

const DIGEST_PATTERN = /^[0-9a-f]{64}$/;

/** Launch tickets in Redis: the digest as the key, the record as the value, `PX` the life, `GETDEL` to use one. */
export function createRedisTicketStore(redis: Redis, prefix: string = LAUNCH_TICKET_KEY_PREFIX): TicketStore {
  const key = (digest: string): string => {
    if (!DIGEST_PATTERN.test(digest)) throw new RangeError('ticket store: a SHA-256 in lower-case hexadecimal is expected');
    return prefix === LAUNCH_TICKET_KEY_PREFIX ? launchTicketKey(digest) : `${prefix}${digest}`;
  };
  return {
    async put(digest, recordJson, ttlMs) {
      // NX: a digest is never written twice (256 random bits: it would be a defect).
      const written = await redis.set(key(digest), recordJson, 'PX', ttlMs, 'NX');
      if (written !== 'OK') throw new Error('ticket store: the digest already exists');
    },
    take: (digest) => redis.getdel(key(digest)),
  };
}
