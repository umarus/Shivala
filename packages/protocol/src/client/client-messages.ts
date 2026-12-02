import * as v from 'valibot';

import { voidedRoundsRequestSchema } from '../internal/bets-api.js';
import {
  amountXofSchema,
  autoCashoutCentsSchema,
  betIdSchema,
  requestIdSchema,
  roundIdSchema,
  slotSchema,
} from '../shared/primitives.js';
import { protocolVersionSchema } from './common.js';

/**
 * Client -> server messages (SPEC §5). Strict objects: an unknown field is refused. No
 * optional field: an absent value is `null`.
 *
 * None of them carries a `playerId`: the gateway takes it from the authenticated session.
 *
 * The three `bet.*` requests move money. The three `*.request` messages (J2-Y1, D-071) only
 * read: they carry no `requestId`, move nothing, and count in the request rate limit.
 * `session.open` (version 7, J3-Y1) is the first frame of a connection: it presents the
 * session token and reads nothing, moves nothing.
 */

/** Longest session token a client may present. The same bound as the wallet contract (`SESSION_TOKEN_MAX_LENGTH`). */
export const SESSION_OPEN_TOKEN_MAX_LENGTH = 4_096;

/**
 * How long the gateway waits for `session.open` after the WebSocket is open, in milliseconds
 * (starting value; the gateway may be configured otherwise).
 */
export const SESSION_OPEN_TIMEOUT_MS = 5_000;

/**
 * Addition to SPEC §5 (version 7, J3-Y1, D-096). FIRST frame of every connection, and the only
 * way a session token reaches the gateway: never in the URL, never in a header. The client
 * sends it within `SESSION_OPEN_TIMEOUT_MS` of the opening of the WebSocket, with the version
 * of the protocol it speaks.
 *
 * - `protocolVersion` is not the one of the gateway: close `WS_CLOSE_CODES.protocolMismatch`
 *   (4005), no message; the token is not even read.
 * - the token is refused, the frame is anything else, or nothing came in time: `error` /
 *   `UNAUTHENTICATED` (or `PLAYER_BLOCKED`), then close `WS_CLOSE_CODES.unauthenticated` (4002).
 * - accepted: the gateway answers `state.sync`, then `history.rounds`. No other message is
 *   sent to the client before, and the client sends nothing else before `state.sync`.
 *
 * The token is OPAQUE for the client and for this schema (its real form is Bet360's, Q-13): a
 * non-empty text of bounded length. A token is presented once per connection: a second
 * `session.open` on an open session is answered `error` / `INVALID_MESSAGE`.
 * No `playerId`: the gateway takes the player from the verified token.
 */
export const sessionOpenMessageSchema = v.strictObject({
  type: v.literal('session.open'),
  /** `PROTOCOL_VERSION` of the client. */
  protocolVersion: protocolVersionSchema,
  /** Session token obtained from Bet360 just before this connection (a fresh one each time). Never logged. */
  token: v.pipe(v.string(), v.minLength(1), v.maxLength(SESSION_OPEN_TOKEN_MAX_LENGTH)),
});
export type SessionOpenMessage = v.InferOutput<typeof sessionOpenMessageSchema>;

/**
 * Place a bet during `BETTING`. Replayable: the same `requestId` gives the same answer. A
 * `requestId` is unique for the whole game (D-062, EC-29): the client draws it from a
 * cryptographic generator (UUID version 4).
 */
export const betPlaceMessageSchema = v.strictObject({
  type: v.literal('bet.place'),
  roundId: roundIdSchema,
  slot: slotSchema,
  /** Stake in whole XOF. */
  amount: amountXofSchema,
  /** Auto-cashout target in hundredths (at least 101 = 1.01x), or `null` for none. */
  autoCashout: v.nullable(autoCashoutCentsSchema),
  requestId: requestIdSchema,
});
export type BetPlaceMessage = v.InferOutput<typeof betPlaceMessageSchema>;

/**
 * Cancel a bet during `BETTING`.
 *
 * No `requestId`: deliberate exception to SPEC §1 (D-062, EC-28). The bet is the idempotency
 * key of the cancellation: a bet is cancelled at most once and the `txId` of its rollback is
 * derived from it. Replay rule (D-062): once the player's cancellation has succeeded, every
 * replay is answered `bet.cancelled` with the same bet and moves no money; a refusal is not
 * remembered, it reflects the state of the bet at each call; a bet that is `CANCELLED` for
 * another reason (refused bet) is answered `BET_NOT_ACTIVE`.
 */
export const betCancelMessageSchema = v.strictObject({
  type: v.literal('bet.cancel'),
  betId: betIdSchema,
});
export type BetCancelMessage = v.InferOutput<typeof betCancelMessageSchema>;

/** Cash a bet out during `RUNNING`. The engine's reception time decides (D-013). */
export const betCashoutMessageSchema = v.strictObject({
  type: v.literal('bet.cashout'),
  betId: betIdSchema,
  requestId: requestIdSchema,
});
export type BetCashoutMessage = v.InferOutput<typeof betCashoutMessageSchema>;

/**
 * Addition to SPEC §5 (J2-Y1, D-071). Ask for the complete state without reconnecting: the
 * answer is a `state.sync`, built as at connection but from the balance the bets service already
 * knows (no call to the wallet), and not followed by `history.rounds`. This is how a player who
 * stayed connected gets his personal result when a `bet.cashed` may have been lost (EC-27).
 */
export const stateRequestMessageSchema = v.strictObject({
  type: v.literal('state.request'),
});
export type StateRequestMessage = v.InferOutput<typeof stateRequestMessageSchema>;

/**
 * Addition to SPEC §5 (J2-Y1, D-071). Ask for the values in force and the announced changes
 * of the parameters bound by the notice period (D-055). Answer: `parameters.schedule`.
 */
export const parametersRequestMessageSchema = v.strictObject({
  type: v.literal('parameters.request'),
});
export type ParametersRequestMessage = v.InferOutput<typeof parametersRequestMessageSchema>;

/**
 * Addition to SPEC §5 (J2-Y1, D-071). Ask for one page of the public log of voided rounds
 * (D-056). Same fields as the internal `voidedRounds` request: `limit` (1 to 50) and the cursor
 * `beforeChainIndex` (`null` for the most recent page, then the lowest `chainIndex` of the page
 * just read). Answer: `voided.rounds`.
 */
export const voidedRequestMessageSchema = v.strictObject({
  type: v.literal('voided.request'),
  ...voidedRoundsRequestSchema.entries,
});
export type VoidedRequestMessage = v.InferOutput<typeof voidedRequestMessageSchema>;

export const clientMessageSchema = v.variant('type', [
  betPlaceMessageSchema,
  betCancelMessageSchema,
  betCashoutMessageSchema,
  stateRequestMessageSchema,
  parametersRequestMessageSchema,
  voidedRequestMessageSchema,
  sessionOpenMessageSchema,
]);
export type ClientMessage = v.InferOutput<typeof clientMessageSchema>;
export type ClientMessageType = ClientMessage['type'];
