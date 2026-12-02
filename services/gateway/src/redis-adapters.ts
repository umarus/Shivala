import { randomBytes } from 'node:crypto';

import { REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS, STREAM_PAYLOAD_FIELD } from '@shivala/protocol';
import type { Redis } from 'ioredis';

import type { GatewayPubSub, GatewayStore } from './gateway.js';
import { SessionRegistry } from './session-registry.js';

/**
 * The Redis side of the gateway, behind the three ports of `gateway.ts`. Names come from the
 * contract (`channels.ts`); a service never hard-codes one.
 *
 * Redis rights of the account of the gateways (D-091): read `roundSnapshot`; write
 * `engine-commands`; subscribe to `broadcast`; everything on the session names. Nothing else.
 */
export interface RedisGatewayPortsOptions {
  /** Connection for the commands. */
  readonly redis: Redis;
  /** A connection of its own for Pub/Sub: a subscribed connection sends no command. */
  readonly subscriber: Redis;
  /** Opaque identifier of this process. Default: random. */
  readonly gatewayId?: string;
  readonly holderLifeMs?: number;
  /** Default: the channels of the contract. Tests use private ones (Pub/Sub ignores logical databases). */
  readonly channels?: { readonly broadcast?: string; readonly sessions?: string };
}

export function createRedisGatewayPorts(options: RedisGatewayPortsOptions): { readonly store: GatewayStore; readonly pubsub: GatewayPubSub; readonly sessions: SessionRegistry } {
  const { redis, subscriber } = options;
  const broadcastChannel = options.channels?.broadcast ?? REDIS_PUBSUB_CHANNELS.broadcast;
  const sessions = new SessionRegistry({
    redis,
    gatewayId: options.gatewayId ?? `gw-${randomBytes(9).toString('base64url')}`,
    ...(options.holderLifeMs === undefined ? {} : { holderLifeMs: options.holderLifeMs }),
    ...(options.channels?.sessions === undefined ? {} : { channel: options.channels.sessions }),
  });
  let listener: ((channel: string, raw: string) => void) | null = null;
  return {
    sessions,
    store: {
      readRoundSnapshot: () => redis.get(REDIS_KEYS.roundSnapshot),
      async appendEngineCommand(payloadJson) {
        // No length limit on the stream (D-079): an entry is removed by the trimming procedure only.
        await redis.xadd(REDIS_STREAMS.engineCommands, '*', STREAM_PAYLOAD_FIELD, payloadJson);
      },
    },
    pubsub: {
      async subscribe(onBroadcast, onSessionSignal) {
        listener = (channel, raw): void => {
          if (channel === broadcastChannel) onBroadcast(raw);
          else if (channel === sessions.channel) onSessionSignal(raw);
        };
        subscriber.on('message', listener);
        await subscriber.subscribe(broadcastChannel, sessions.channel);
      },
      async unsubscribe() {
        if (listener !== null) subscriber.off('message', listener);
        listener = null;
        await subscriber.unsubscribe(broadcastChannel, sessions.channel);
      },
    },
  };
}
