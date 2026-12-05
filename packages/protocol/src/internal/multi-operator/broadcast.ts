import * as v from 'valibot';

import { operatorIdSchema } from '../../shared/operators.js';
import { playerIdSchema } from '../../shared/primitives.js';

/**
 * Audience of a message published on the broadcast channel of a room (`roomPubSubChannels`).
 * The channel is per room, so `ALL` means every player of the room, whatever its operator: the
 * public feed is common (Q-36, D-117), masked names, no operator name, each amount with its
 * currency. `OPERATOR` reaches the players of one operator (its suspension, D-107). `PLAYER`
 * reaches the session of one player of one operator.
 */
export const broadcastAudienceSchema = v.variant('kind', [
  v.strictObject({ kind: v.literal('ALL') }),
  v.strictObject({ kind: v.literal('OPERATOR'), operatorId: operatorIdSchema }),
  v.strictObject({ kind: v.literal('PLAYER'), operatorId: operatorIdSchema, playerId: playerIdSchema }),
]);
export type BroadcastAudience = v.InferOutput<typeof broadcastAudienceSchema>;

/** The envelope, closed over a message schema (the server messages of protocol version 8). */
export function broadcastEnvelopeSchema<const TMessage extends v.GenericSchema>(messageSchema: TMessage) {
  return v.strictObject({ audience: broadcastAudienceSchema, message: messageSchema });
}
