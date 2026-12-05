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

/**
 * A page URL of the launch (D-123): `https`, or `http` on the LOOPBACK only (`127.0.0.1`,
 * `localhost`, `[::1]`, any port), for the development page of Vite. The contract admits the
 * second form; refusing it outside development is the gateway's configuration (D-097).
 */
export const LAUNCH_LOOPBACK_URL_PATTERN = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?(\/[\x21-\x7E]*)?$/;
export const launchPageUrlSchema = v.pipe(
  v.string(),
  v.maxLength(2_048),
  v.check((url) => /^https:\/\/[\x21-\x7E]+$/.test(url) || LAUNCH_LOOPBACK_URL_PATTERN.test(url), 'an https URL, or http on the loopback (development)'),
);

/**
 * The origin of the operator's page that frames the game (D-123): scheme, host, port; no path.
 * Given in the launch request when the operator's page can hand a new ticket to the game
 * (`OPERATOR_PAGE_MESSAGES`); the launch URL carries it in its query (`embedOrigin=`).
 */
export const embedOriginSchema = v.pipe(
  v.string(),
  v.maxLength(256),
  v.check(
    (origin) => /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(origin) || /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/.test(origin),
    'an https origin (scheme, host, port), or http on the loopback (development)',
  ),
);

/** Query parameter of the launch URL that names the origin of the operator's page (D-123). */
export const LAUNCH_URL_EMBED_ORIGIN_PARAM = 'embedOrigin';

/** `true` when the QUERY of a URL (what a server receives) carries no `ticket` parameter. */
export function launchUrlQueryHasNoTicket(url: string): boolean {
  const hashAt = url.indexOf('#');
  return !/[?&]ticket=/.test(hashAt < 0 ? url : url.slice(0, hashAt));
}

/**
 * `true` when the ticket of a launch URL is in its fragment (`#ticket=<43 chars>`) and nowhere
 * before it: what the gateway produces and checks in its tests. The schema enforces the second
 * half only (`launchUrlQueryHasNoTicket`): a double of the launcher may answer a URL without a
 * real ticket.
 */
export function launchUrlKeepsTicketInFragment(url: string): boolean {
  const hashAt = url.indexOf('#');
  if (hashAt < 0) return false;
  return !/[?&]ticket=/.test(url.slice(0, hashAt)) && /^ticket=[A-Za-z0-9_-]{43}(&|$)/.test(url.slice(hashAt + 1));
}

/**
 * Prefix of the value of `x-operator-signature`: `v1=` then 64 lowercase hex characters, exactly
 * like the internal calls (`INTERNAL_AUTH_SIGNATURE_PREFIX`, D-093). Confirmed for Mariam (J6-A3).
 */
export const OPERATOR_AUTH_SIGNATURE_PREFIX = 'v1=';
export const OPERATOR_AUTH_SIGNATURE_PATTERN = /^v1=[0-9a-f]{64}$/;

export const launchRequestSchema = v.strictObject({
  requestId: requestIdSchema,
  /** Must be the operator of the signing key; another value is refused (401, no detail). */
  operatorId: operatorIdSchema,
  operatorPlayerToken: operatorPlayerTokenSchema,
  language: v.picklist(LAUNCH_LANGUAGES),
  /** Where the game sends the player back (lobby of the operator). Loopback `http` admitted for development (D-123). */
  returnUrl: launchPageUrlSchema,
  /**
   * Optional (J6-A3, D-123): origin of the operator's page that frames the game. Given, the game
   * may ask that page for a new ticket when its connection is lost (`OPERATOR_PAGE_MESSAGES`);
   * absent, the game asks the player to launch it again from the operator's site.
   */
  embedOrigin: v.optional(embedOriginSchema),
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
    /**
     * URL of the game: `<game page>?operator=<operatorId>[&embedOrigin=<origin>]#ticket=<ticket>`.
     * The ticket is in the FRAGMENT, which a browser sends to no server (D-123); never in the
     * query. Loopback `http` admitted for development.
     */
    launchUrl: v.pipe(launchPageUrlSchema, v.check(launchUrlQueryHasNoTicket, 'the ticket of a launch URL is never in its query: it is in the fragment (#ticket=)')),
    currency: operatorCurrencySchema,
    ticketExpiresAtMs: wallClockMsSchema,
  }),
  v.strictObject({
    outcome: v.literal('REFUSED'),
    code: v.union([v.picklist(LAUNCH_REFUSAL_CODES), reservedMultiOperatorErrorCodeSchema]),
  }),
]);
export type LaunchResponse = v.InferOutput<typeof launchResponseSchema>;
