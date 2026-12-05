import * as v from 'valibot';

import { embedOriginSchema, launchTicketSchema } from '../internal/multi-operator/launcher.js';
import { operatorIdSchema } from './operators.js';

/**
 * Messages between the GAME PAGE and the OPERATOR'S PAGE that frames it (`window.postMessage`),
 * for a new launch ticket when the connection of the game is lost (J6-A3, D-123; request of
 * Inès, J6-I7 point 2). A ticket serves once (D-111): reconnecting takes a new one, which only
 * the operator's server can get (`POST /operator/v1/launch`).
 *
 * Only when the launch named the origin of the operator's page (`embedOrigin` of the launch
 * request, carried by the launch URL in its query). Without it, the game asks the player to
 * launch it again from the operator's site, as today.
 *
 * Rules of the GAME:
 * 1. It posts `shivala.ticket_request` to `window.parent` with `targetOrigin` = `embedOrigin`,
 *    NEVER `'*'`. The request carries no secret (operator, reason, a nonce).
 * 2. It accepts an answer only if `event.source === window.parent`, `event.origin ===
 *    embedOrigin`, the message matches `operatorPageToGameMessageSchema`, `operatorId` is the
 *    one of its session and `nonce` the one of its pending request. Anything else is ignored,
 *    silently (no answer, no log of the content).
 * 3. One request at a time; no answer within `OPERATOR_PAGE_TICKET_TIMEOUT_MS`, a
 *    `shivala.ticket_unavailable`, or more than `OPERATOR_PAGE_TICKET_REQUESTS_PER_HOUR` requests
 *    in the hour: the game shows « relancez le jeu depuis le site de votre opérateur ».
 * 4. The ticket goes into `session.open` (`credential: TICKET`) at once, once; never stored,
 *    logged, nor put in a URL. A token (`shivala.token`) is the `postMessage` alternative of
 *    D-111 for an operator without a server call: same rules.
 * Rules of the OPERATOR'S PAGE: accept `shivala.ticket_request` only from the frame of the game
 * (`event.source` = the frame, `event.origin` = the origin of the game); answer with
 * `targetOrigin` = the origin of the game, never `'*'`.
 */
export const OPERATOR_PAGE_PROTOCOL = 1;

/** Longest wait for the answer of the operator's page. */
export const OPERATOR_PAGE_TICKET_TIMEOUT_MS = 10_000;

/** Most ticket requests of one game page in one hour (a loop of reconnections stops there). */
export const OPERATOR_PAGE_TICKET_REQUESTS_PER_HOUR = 10;

/** A nonce of the game: 16 to 64 base64url characters, new for each request. */
export const operatorPageNonceSchema = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{16,64}$/, 'nonce: 16-64 base64url chars'));

const common = {
  protocol: v.literal(OPERATOR_PAGE_PROTOCOL),
  operatorId: operatorIdSchema,
  nonce: operatorPageNonceSchema,
};

/** Game -> operator's page. */
export const gameToOperatorPageMessageSchema = v.variant('type', [
  v.strictObject({
    type: v.literal('shivala.ticket_request'),
    ...common,
    /** Why: the connection was lost (`RECONNECT`), or the ticket of the launch was refused (`REFUSED`). */
    reason: v.picklist(['RECONNECT', 'REFUSED']),
  }),
]);
export type GameToOperatorPageMessage = v.InferOutput<typeof gameToOperatorPageMessageSchema>;

/** Operator's page -> game. */
export const operatorPageToGameMessageSchema = v.variant('type', [
  v.strictObject({ type: v.literal('shivala.ticket'), ...common, ticket: launchTicketSchema }),
  v.strictObject({
    type: v.literal('shivala.token'),
    ...common,
    /** The operator's session token, opaque; same bounds as `credential.token` of `session.open` (version 8). */
    token: v.pipe(v.string(), v.minLength(1), v.maxLength(4_096)),
  }),
  v.strictObject({ type: v.literal('shivala.ticket_unavailable'), ...common }),
]);
export type OperatorPageToGameMessage = v.InferOutput<typeof operatorPageToGameMessageSchema>;

/** The origin of the operator's page, as the launch URL gives it (`embedOrigin=`), re-exported for the game client. */
export const operatorPageOriginSchema = embedOriginSchema;

/**
 * What the game may read from its launch URL (D-111, D-123): the operator (query `operator`), the
 * ticket (fragment `ticket`, once), the origin of the operator's page (query `embedOrigin`, or
 * `null`). A malformed part reads as `null`; a ticket in the QUERY is never read.
 */
export function readLaunchLocation(location: { readonly search: string; readonly hash: string }): {
  readonly operatorId: string | null;
  readonly ticket: string | null;
  readonly embedOrigin: string | null;
} {
  const query = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.startsWith('#') ? location.hash.slice(1) : location.hash);
  const operatorId = query.get('operator');
  const ticket = fragment.get('ticket');
  const embedOrigin = query.get('embedOrigin');
  return {
    operatorId: operatorId !== null && v.is(operatorIdSchema, operatorId) ? operatorId : null,
    ticket: ticket !== null && v.is(launchTicketSchema, ticket) ? ticket : null,
    embedOrigin: embedOrigin !== null && v.is(embedOriginSchema, embedOrigin) ? embedOrigin : null,
  };
}
