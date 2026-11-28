import * as v from 'valibot';

import { playerIdSchema } from '../shared/primitives.js';

/**
 * Envelope of everything published on `REDIS_PUBSUB_CHANNELS.broadcast` by the engine and the
 * bets service for the gateways. The `message` is a server -> client message of
 * `packages/protocol/src/client/` (SPEC §5): the gateway forwards it as is to the audience and
 * applies no game rule.
 */
export const broadcastAudienceSchema = v.variant('kind', [
  /** Every connected player (`round.*`, `feed.*`, heartbeat). */
  v.strictObject({ kind: v.literal('ALL') }),
  /** The current session of one player (`bet.accepted`, `bet.cashed`, refusals). */
  v.strictObject({ kind: v.literal('PLAYER'), playerId: playerIdSchema }),
]);
export type BroadcastAudience = v.InferOutput<typeof broadcastAudienceSchema>;

/**
 * Builds the envelope schema for a given message schema. `@shivala/protocol` exposes the
 * factory so that the envelope can be closed over the server-message schema of J1-Y1.
 */
export function broadcastEnvelopeSchema<const TMessage extends v.GenericSchema>(messageSchema: TMessage) {
  return v.strictObject({
    audience: broadcastAudienceSchema,
    message: messageSchema,
  });
}

export interface BroadcastEnvelope<TMessage> {
  readonly audience: BroadcastAudience;
  readonly message: TMessage;
}
