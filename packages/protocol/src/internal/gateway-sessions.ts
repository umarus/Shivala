import * as v from 'valibot';

import { playerIdSchema, wallClockMsSchema } from '../shared/primitives.js';

/**
 * "One account, one active session" across several gateway processes (SPEC §8, D-024, D-092;
 * EC-36). A second connection of an account replaces the first one, which is evicted with
 * `session.replaced` and the close code 4001. With one gateway the rule is local; with several,
 * the gateway that accepts the new connection must tell the others. This file is that contract.
 *
 * THREE NAMES, all written by the gateways and by nobody else (Redis rights: D-091):
 * - `REDIS_KEYS.sessionGeneration`: ONE integer counter for every player. Each accepted
 *   connection takes the next value: its GENERATION. Of two connections of a player, the one
 *   with the higher generation is the session; there is never a tie.
 * - `sessionOwnerKey(playerId)`: the HOLDER of the session of that player (`SessionHolder`,
 *   JSON). It is the authority. It expires (`SESSION_HOLDER_DEFAULTS.lifeMs`) and is renewed
 *   by the gateway that holds the connection.
 * - `REDIS_PUBSUB_CHANNELS.sessions`: the signal `gateway.session_opened`, best effort, which
 *   only makes the eviction immediate.
 *
 * RULES.
 * 1. ACCEPTING a connection (after `POST /session/validate` answered), in ONE atomic step
 *    (a Redis script): increment the counter, write the holder with that generation, publish
 *    the signal. Never one without the others.
 * 2. EVICTING. A gateway that receives the signal evicts every connection of that player it
 *    holds whose generation is LOWER (`sessionIsReplacedBy`), the accepting gateway included:
 *    the path is the same with one gateway or ten. The bets of the player are not touched.
 * 3. THE SIGNAL MAY BE LOST (Pub/Sub, D-014). Each gateway therefore reads the holder of each
 *    of its connections again every `recheckMs` and applies `judgeHolderReread`: a holder that
 *    is its own connection is renewed; an absent holder is written again with the SAME
 *    generation, only if still absent (`SET ... NX`; when that write fails, the holder is read
 *    and judged again at once); ANY OTHER holder of the player evicts the connection, whatever
 *    its generation. Two sessions of an account can thus coexist for `recheckMs` at most.
 *    (D-095.) A signal orders by generation, because a signal can be late; a holder READ IN
 *    REDIS is the present, and it is the authority: when it names another connection with a
 *    generation that is not higher, the counter went backwards (Redis lost its data) and the
 *    connection is evicted all the same (`EVICT_COUNTER_REGRESSED`, to be logged and counted).
 * 3b. THE COUNTER HEALS ITSELF (D-095). The script of rule 1 reads the current holder of the
 *    player and takes `nextSessionGeneration`: the incremented counter, or the generation of
 *    that holder plus one when the counter is not above it — and then writes that value back
 *    to the counter. A generation of a player thus never goes down while a holder exists.
 * 4. CLOSING a connection deletes the holder only if it still names that connection.
 * 5. NO MONEY depends on this: during the window of rule 3 both connections can send requests,
 *    and what protects the money is what protects it with one connection — the `requestId`,
 *    the two slots and the limits, all arbitrated by the database (D-061).
 *
 * SECRECY. Nothing here is about a round, and NOTHING derived from the session token is ever
 * written to Redis: a holder names a player, a gateway and a connection by opaque identifiers.
 *
 * EC-36, SECOND HALF (an evicted client that connects again with the same token would evict its
 * replacement in turn). A generation orders connections, it cannot tell two devices apart: the
 * answer is a rule of ADMISSION on the session token, `sessionMayReplaceHolder`
 * (`session-admission.ts`, D-096), applied by the same script before rule 1.
 */

/** Prefix of the key that holds the session of one player; the player identifier follows. */
export const SESSION_OWNER_KEY_PREFIX = 'shivala:session:owner:';

/** Key of the holder of the session of `playerId` (`SessionHolder`, JSON). */
export function sessionOwnerKey(playerId: string): string {
  return `${SESSION_OWNER_KEY_PREFIX}${playerId}`;
}

/**
 * Starting values, in milliseconds; the gateway may be configured otherwise, within the one
 * constraint that a holder outlives three re-reads (`lifeMs >= 3 * recheckMs`).
 */
export const SESSION_HOLDER_DEFAULTS = {
  /** Life of a holder that nobody renews: a gateway that died leaves nothing behind for longer. */
  lifeMs: 60_000,
  /** Pace of rule 3: the longest two sessions of one account can coexist when a signal is lost. */
  recheckMs: 5_000,
} as const;

/** Opaque identifier of a gateway process or of one of its connections: never a token, never an address. */
export const SESSION_PARTY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const sessionPartyIdSchema = v.pipe(v.string(), v.regex(SESSION_PARTY_ID_PATTERN, 'identifier: 1-64 chars among A-Z a-z 0-9 _ -'));

/** Rank of a connection among all the connections ever accepted: a value of `REDIS_KEYS.sessionGeneration`. */
export const sessionGenerationSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));

/** The connection that is the session of a player. Value of `sessionOwnerKey(playerId)`. */
export const sessionHolderSchema = v.strictObject({
  playerId: playerIdSchema,
  generation: sessionGenerationSchema,
  /** Gateway process that holds the connection: chosen at random when the process starts. */
  gatewayId: sessionPartyIdSchema,
  /** The connection, unique within its gateway. */
  connectionId: sessionPartyIdSchema,
  /** Wall-clock instant the connection was accepted. For the operator; it orders nothing. */
  openedAtMs: wallClockMsSchema,
});
export type SessionHolder = v.InferOutput<typeof sessionHolderSchema>;

/**
 * Signal published on `REDIS_PUBSUB_CHANNELS.sessions` when a connection is accepted: "this
 * player connected here". It carries the holder written in the same atomic step.
 */
export const gatewaySessionOpenedSchema = v.strictObject({
  type: v.literal('gateway.session_opened'),
  ...sessionHolderSchema.entries,
});
export type GatewaySessionOpened = v.InferOutput<typeof gatewaySessionOpenedSchema>;

/** Everything a gateway may read on `REDIS_PUBSUB_CHANNELS.sessions`. */
export const gatewaySessionSignalSchema = v.variant('type', [gatewaySessionOpenedSchema]);
export type GatewaySessionSignal = v.InferOutput<typeof gatewaySessionSignalSchema>;

/**
 * The whole rule of eviction (rules 2 and 3): a connection is replaced when the holder, read in
 * a signal or in Redis, is a connection of the SAME player with a HIGHER generation. An equal
 * generation is the connection itself; a lower one is a late signal, to be ignored.
 */
export function sessionIsReplacedBy(
  connection: { readonly playerId: string; readonly generation: number },
  holder: { readonly playerId: string; readonly generation: number },
): boolean {
  return holder.playerId === connection.playerId && holder.generation > connection.generation;
}

/** What identifies one connection among all: the three values a gateway wrote in the holder. */
export interface SessionConnectionIdentity {
  readonly playerId: string;
  readonly generation: number;
  readonly gatewayId: string;
  readonly connectionId: string;
}

/**
 * What a gateway does with one of its connections after reading the holder of its player again
 * (rule 3, amended by D-095):
 * - `RENEW`: the holder is this very connection; its life is extended;
 * - `REWRITE`: no holder; it is written again with the same generation, only if still absent;
 * - `EVICT`: the holder is another connection with a higher generation — the ordinary case of
 *   a lost signal;
 * - `EVICT_COUNTER_REGRESSED`: the holder is another connection whose generation is NOT higher.
 *   That cannot happen while the counter only grows: Redis lost its data. The connection is
 *   evicted all the same, and the gateway logs and counts the event.
 */
export const HOLDER_REREAD_VERDICTS = ['RENEW', 'REWRITE', 'EVICT', 'EVICT_COUNTER_REGRESSED'] as const;
export type HolderRereadVerdict = (typeof HOLDER_REREAD_VERDICTS)[number];

/**
 * Rule 3 as a function. `holder` is what was READ IN REDIS under `sessionOwnerKey(playerId)` —
 * never the content of a signal, which may be late and is judged by `sessionIsReplacedBy`.
 * Throws a `RangeError` when the holder is the one of another player: the wrong key was read,
 * a programming defect.
 */
export function judgeHolderReread(connection: SessionConnectionIdentity, holder: SessionConnectionIdentity | null): HolderRereadVerdict {
  if (holder === null) return 'REWRITE';
  if (holder.playerId !== connection.playerId) throw new RangeError('session holder: read under the key of another player');
  const isThisConnection =
    holder.generation === connection.generation && holder.gatewayId === connection.gatewayId && holder.connectionId === connection.connectionId;
  if (isThisConnection) return 'RENEW';
  return holder.generation > connection.generation ? 'EVICT' : 'EVICT_COUNTER_REGRESSED';
}

/**
 * Rule 3b: the generation of a connection being accepted. `incrementedCounter` is the value of
 * `REDIS_KEYS.sessionGeneration` after `INCR`; `holderGeneration` is the generation of the
 * current holder of the player, `null` when there is none. The result is written back to the
 * counter when it differs from `incrementedCounter`, in the same script.
 */
export function nextSessionGeneration(incrementedCounter: number, holderGeneration: number | null): number {
  for (const value of holderGeneration === null ? [incrementedCounter] : [incrementedCounter, holderGeneration]) {
    if (!Number.isSafeInteger(value) || value < 1) throw new RangeError('session generation: a positive safe integer is expected');
  }
  if (holderGeneration === null || incrementedCounter > holderGeneration) return incrementedCounter;
  if (holderGeneration === Number.MAX_SAFE_INTEGER) throw new RangeError('session generation: counter exhausted');
  return holderGeneration + 1;
}
