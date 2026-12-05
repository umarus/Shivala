import * as v from 'valibot';

import { operatorCurrencySchema } from '../../shared/enums.js';
import { operatorIdSchema } from '../../shared/operators.js';
import { playerIdSchema, wallClockMsSchema } from '../../shared/primitives.js';
import { sessionHolderSchema as singleOperatorSessionHolderSchema } from '../gateway-sessions.js';
import { displayNameSchema, platformSessionIdSchema } from '../session-admission.js';

/**
 * Sessions of the multi-operator platform (D-101, D-111). Same rules as the single-operator
 * contract (`gateway-sessions.ts`, `session-admission.ts`: D-092, D-095, D-096), with ONE change:
 * a player is (`operatorId`, `playerId`). Two players `12345` of two operators never evict each
 * other; their sessions are under two keys (`sessionOwnerKey` of this entry).
 */

/**
 * What the gateway holds for a connection once the launch ticket (or the token) is verified:
 * the operator that launched the session, the player at that operator, the currency of that
 * operator (XOF, EUR or USD), the rest as today.
 */
export const verifiedSessionSchema = v.pipe(
  v.strictObject({
    operatorId: operatorIdSchema,
    playerId: playerIdSchema,
    displayName: displayNameSchema,
    /** The currency of the operator; the gateway refuses a session whose wallet answered another one. */
    currency: operatorCurrencySchema,
    /** Session of the player at the operator (one login): opaque, never a credential. */
    sessionId: platformSessionIdSchema,
    issuedAtMs: wallClockMsSchema,
    expiresAtMs: wallClockMsSchema,
  }),
  v.check((session) => session.expiresAtMs > session.issuedAtMs, 'a session token expires after it is issued'),
);
export type VerifiedSession = v.InferOutput<typeof verifiedSessionSchema>;

/** The connection that is the session of a player. Value of `sessionOwnerKey(player)`. */
export const sessionHolderSchema = v.strictObject({
  operatorId: operatorIdSchema,
  ...singleOperatorSessionHolderSchema.entries,
});
export type SessionHolder = v.InferOutput<typeof sessionHolderSchema>;

/** "This player of this operator connected here", on the platform-wide sessions channel. */
export const gatewaySessionOpenedSchema = v.strictObject({
  type: v.literal('gateway.session_opened'),
  ...sessionHolderSchema.entries,
});
export type GatewaySessionOpened = v.InferOutput<typeof gatewaySessionOpenedSchema>;

export const gatewaySessionSignalSchema = v.variant('type', [gatewaySessionOpenedSchema]);
export type GatewaySessionSignal = v.InferOutput<typeof gatewaySessionSignalSchema>;

/** The eviction rule of D-092, for a pair (operator, player): same player means same operator AND same identifier. */
export function sessionIsReplacedBy(
  connection: { readonly operatorId: string; readonly playerId: string; readonly generation: number },
  holder: { readonly operatorId: string; readonly playerId: string; readonly generation: number },
): boolean {
  return holder.operatorId === connection.operatorId && holder.playerId === connection.playerId && holder.generation > connection.generation;
}

/**
 * The name a player is shown under when his operator gives none (J6-A3, D-124). The pseudo is the
 * operator's (`displayName` of `session/validate` 1.1, optional): the platform never invents one
 * from the player's identifier, and never shows that identifier. The masked form in the public
 * feed is R-8's (open).
 */
export const DISPLAY_NAME_FALLBACK = 'Joueur';
