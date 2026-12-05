import * as v from 'valibot';

import { requestIdSchema } from '../../shared/primitives.js';
import { userIdSchema } from './identifiers.js';
import { LAUNCH_TICKET_TTL_MS } from './launcher.js';

/**
 * Redis names of the PLATFORM outside the rooms (J6-A3, D-125; requests of Yao, J6-Y1 point 2
 * and J6-Y2 point 5): the launch tickets, the presence of the gateways, the keys of the
 * back-office API. The names are those the services already use: writing them here changes no
 * code. Every family has ONE writer; the rights of D-091 extend to them (`PLATFORM_REDIS_RIGHTS`).
 *
 * None holds a secret in clear: a ticket is kept by its SHA-256 only, a presence hash holds
 * counts, a replayed answer of the back-office never carries a token or a code (D-120).
 * Not seen by the frozen list of `tests/src/contracts/secrecy.test.ts` (root only): to be
 * reviewed by the tester in J6-S1, with the room names (D-118).
 */

const sha256HexSchema = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/, '64 lowercase hex chars'));
/** A gateway or connection identifier, as in `sessionHolderSchema` (no `:`). */
const partyIdSchema = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{1,64}$/, '1-64 chars of [A-Za-z0-9_-]'));

const checked = <T>(schema: v.GenericSchema<T>, value: T, what: string): T => {
  if (!v.is(schema, value)) throw new RangeError(`platform Redis name: malformed ${what}`);
  return value;
};

/** A launch ticket, by the SHA-256 of the ticket (hex): value = the verified session, JSON. */
export const LAUNCH_TICKET_KEY_PREFIX = 'shivala:launch-ticket:';
export function launchTicketKey(ticketSha256Hex: string): string {
  return `${LAUNCH_TICKET_KEY_PREFIX}${checked(sha256HexSchema, ticketSha256Hex, 'ticket digest')}`;
}

/**
 * Presence of one gateway for the live screen (A1): a HASH, field = `operatorId`, value = the
 * number of sessions open on this gateway (decimal text). Replaced every
 * `GATEWAY_PRESENCE_INTERVAL_MS`, lives `GATEWAY_PRESENCE_TTL_MS`: a stopped gateway leaves the
 * sum by itself. Counts only: no player, no session, no token.
 */
export const GATEWAY_PRESENCE_KEY_PREFIX = 'shivala:gateway:presence:';
export const GATEWAY_PRESENCE_INTERVAL_MS = 5_000;
export const GATEWAY_PRESENCE_TTL_MS = 15_000;
export function gatewayPresenceKey(gatewayId: string): string {
  return `${GATEWAY_PRESENCE_KEY_PREFIX}${checked(partyIdSchema, gatewayId, 'gateway identifier')}`;
}

/** Everything the back-office API keeps in Redis is under this prefix, and nothing else is. */
export const BACKOFFICE_REDIS_PREFIX = 'shivala:backoffice:';

/** The answer of a write of the back-office, for its replay by `requestId` (one user, 72 hours). */
export const BACKOFFICE_REPLAY_TTL_MS = 72 * 60 * 60 * 1_000;
export function backofficeReplayKey(userId: string, requestId: string): string {
  return `${BACKOFFICE_REDIS_PREFIX}request:${checked(userIdSchema, userId, 'user identifier')}:${checked(requestIdSchema, requestId, 'request identifier')}`;
}

/** A one-time code already used by a user at a TOTP step (a code serves once per step), 2 minutes. */
export const BACKOFFICE_TOTP_USED_TTL_MS = 2 * 60 * 1_000;
export function backofficeTotpUsedKey(userId: string, step: number): string {
  if (!Number.isSafeInteger(step) || step < 0) throw new RangeError('platform Redis name: malformed TOTP step');
  return `${BACKOFFICE_REDIS_PREFIX}totp:${checked(userIdSchema, userId, 'user identifier')}:${String(step)}`;
}

export type RedisAccount = 'engine' | 'bets' | 'gateway' | 'backoffice';

/**
 * Who writes and who reads each family (D-091 extended, D-125). A Redis account that is not a
 * writer of a family has no write right on it (ACL by key pattern in production, RUNBOOK).
 */
export const PLATFORM_REDIS_RIGHTS = {
  launchTicket: { pattern: `${LAUNCH_TICKET_KEY_PREFIX}*`, writers: ['gateway'], readers: ['gateway'], ttlMs: LAUNCH_TICKET_TTL_MS },
  gatewayPresence: { pattern: `${GATEWAY_PRESENCE_KEY_PREFIX}*`, writers: ['gateway'], readers: ['gateway', 'backoffice'], ttlMs: GATEWAY_PRESENCE_TTL_MS },
  backofficeReplay: { pattern: `${BACKOFFICE_REDIS_PREFIX}request:*`, writers: ['backoffice'], readers: ['backoffice'], ttlMs: BACKOFFICE_REPLAY_TTL_MS },
  backofficeTotpUsed: { pattern: `${BACKOFFICE_REDIS_PREFIX}totp:*`, writers: ['backoffice'], readers: ['backoffice'], ttlMs: BACKOFFICE_TOTP_USED_TTL_MS },
} as const satisfies Record<string, { pattern: string; writers: readonly RedisAccount[]; readers: readonly RedisAccount[]; ttlMs: number }>;
