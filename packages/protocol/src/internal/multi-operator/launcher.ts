import * as v from 'valibot';

import { operatorCurrencySchema } from '../../shared/enums.js';
import { reservedMultiOperatorErrorCodeSchema } from '../../shared/error-codes.js';
import { operatorIdSchema } from '../../shared/operators.js';
import { requestIdSchema, wallClockMsSchema } from '../../shared/primitives.js';
import { INTERNAL_AUTH_SCHEME, buildInternalSigningText } from '../internal-auth.js';
import type { InternalCallSignedParts } from '../internal-auth.js';

/**
 * Launch of the game by an operator (D-111): the ONE route of the platform an operator calls.
 *
 * 1. The operator's SERVER calls `POST /operator/v1/launch`, signed with ITS key (HMAC-SHA256,
 *    same construction as the internal calls of D-093 with its own header names and first line,
 *    so that a signature made for one can never be presented to the other), with the session
 *    token it issued to its player.
 * 2. The platform checks the signature, has the token validated by THAT operator's wallet
 *    (`session/validate`: player, currency, block), and answers a launch URL that carries the
 *    public identifier of the operator and an opaque TICKET, single use, valid 60 seconds.
 * 3. The browser loads the game by that URL; the client presents the ticket in `session.open`
 *    (protocol version 8); the gateway exchanges it for a verified session. A ticket used,
 *    expired, or presented twice is refused. Reconnecting takes a new ticket.
 * Neither the operator's token nor the ticket is ever written to Redis, a log or a URL other
 * than the launch URL itself (D-096).
 */
export const OPERATOR_LAUNCH_API = {
  launch: { method: 'POST', path: '/operator/v1/launch' },
} as const;

/** First line of the signed text: distinct from `INTERNAL_AUTH_SCHEME`. */
export const OPERATOR_AUTH_SCHEME = 'shivala-operator-v1';

/** Headers of a call of an operator, in lower case. Same roles as `INTERNAL_AUTH_HEADERS`. */
export const OPERATOR_AUTH_HEADERS = {
  keyId: 'x-operator-key-id',
  timestamp: 'x-operator-timestamp',
  nonce: 'x-operator-nonce',
  signature: 'x-operator-signature',
} as const;

/**
 * The exact text an operator signs: the seven lines of `buildInternalSigningText`, the first
 * one being `OPERATOR_AUTH_SCHEME`. Same checks of every part (throws a `RangeError`).
 */
export function buildOperatorSigningText(parts: InternalCallSignedParts): string {
  const internal = buildInternalSigningText(parts);
  return `${OPERATOR_AUTH_SCHEME}${internal.slice(INTERNAL_AUTH_SCHEME.length)}`;
}

/** Life of a launch ticket. */
export const LAUNCH_TICKET_TTL_MS = 60_000;

/** A ticket: 256 random bits, base64url without padding (43 characters). */
export const LAUNCH_TICKET_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const launchTicketSchema = v.pipe(v.string(), v.regex(LAUNCH_TICKET_PATTERN, 'launch ticket: 43 base64url chars'));

/** The session token an operator issued to its player: opaque to us, printable ASCII, no space. */
export const operatorPlayerTokenSchema = v.pipe(v.string(), v.regex(/^[\x21-\x7E]{16,4096}$/, 'operator token: 16-4096 printable ASCII chars'));

/** Languages of the game screen. French in V1; English comes with the first operator who asks (BACKOFFICE.md §11). */
export const LAUNCH_LANGUAGES = ['fr', 'en'] as const;

const httpsUrlSchema = v.pipe(v.string(), v.maxLength(2_048), v.regex(/^https:\/\/[\x21-\x7E]+$/, 'an https URL'));

export const launchRequestSchema = v.strictObject({
  requestId: requestIdSchema,
  /** Must be the operator of the signing key; another value is refused (401, no detail). */
  operatorId: operatorIdSchema,
  operatorPlayerToken: operatorPlayerTokenSchema,
  language: v.picklist(LAUNCH_LANGUAGES),
  /** Where the game sends the player back (lobby of the operator). */
  returnUrl: httpsUrlSchema,
});
export type LaunchRequest = v.InferOutput<typeof launchRequestSchema>;

/** Why a launch is refused. Told to the operator's server, never with the detail of a check. */
export const LAUNCH_REFUSAL_CODES = [
  /** The wallet of the operator refused the token (unknown, expired, another player). */
  'TOKEN_REFUSED',
  /** The wallet answered another currency than the operator's (D-114). */
  'CURRENCY_MISMATCH',
  /** The operator is not in production (draft, test, closed) for this environment. */
  'OPERATOR_NOT_LIVE',
  /** The wallet blocked the player (`PLAYER_BLOCKED` of the wallet). */
  'PLAYER_BLOCKED',
] as const;

export const launchResponseSchema = v.variant('outcome', [
  v.strictObject({
    outcome: v.literal('LAUNCHED'),
    /** URL of the game with the operator's public identifier and the ticket. */
    launchUrl: httpsUrlSchema,
    currency: operatorCurrencySchema,
    ticketExpiresAtMs: wallClockMsSchema,
  }),
  v.strictObject({
    outcome: v.literal('REFUSED'),
    code: v.union([v.picklist(LAUNCH_REFUSAL_CODES), reservedMultiOperatorErrorCodeSchema]),
  }),
]);
export type LaunchResponse = v.InferOutput<typeof launchResponseSchema>;
