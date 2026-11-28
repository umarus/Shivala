import * as v from 'valibot';

import type { BetId, RoundId } from '../shared/primitives.js';

/**
 * Identifier of an internal event, used by the consumer to ignore an event it has already
 * processed. It is derived from what the event is about, never drawn at random: a producer
 * that restarts and emits the same fact again emits the same `eventId`.
 *
 *     <type>:<roundId>            one such event per round   (engine.round_started:r-42)
 *     <type>:<roundId>:<betId>    one such event per bet     (engine.cashout_decided:r-42:b-7)
 */
export const EVENT_ID_PATTERN = /^[a-z_.]{1,48}(:[A-Za-z0-9_-]{1,64}){1,2}$/;

export const eventIdSchema = v.pipe(
  v.string(),
  v.regex(EVENT_ID_PATTERN, 'eventId: <type>:<roundId>[:<betId>]'),
);
export type EventId = v.InferOutput<typeof eventIdSchema>;

/** The single place where the identifier of a round-scoped or bet-scoped event is built. */
export function deriveEventId(type: string, roundId: RoundId, betId?: BetId): EventId {
  return betId === undefined ? `${type}:${roundId}` : `${type}:${roundId}:${betId}`;
}
