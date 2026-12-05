import type { ChainCursor } from '@shivala/protocol';
import type { Redis } from 'ioredis';

import type { InterruptedRound } from '../interrupted-round.js';
import { SINGLE_OPERATOR_ROOM, validateEngineEvent, validatePublicRoundSnapshot } from '../room.js';
import type { AnyEngineEvent, AnyPublicRoundSnapshot, EngineRedisNames, EngineRoom } from '../room.js';
import { EngineStartupError } from '../seed-source.js';
import { STREAM_PAYLOAD_FIELD } from './scripts.js';

/**
 * What the engine that starts finds of the last round of its predecessor (PLAN J3-K1; D-086
 * point 3; EC-52, EC-53). Two sources, written by the predecessor in the same atomic batch at
 * every transition of a round: the durable events (`REDIS_STREAMS.engineEvents`) and the
 * public state (`REDIS_KEYS.roundSnapshot`). The events say what happened; the public state
 * must say the same, and so must the chain cursor. If they disagree, Redis lost or regained
 * data: the engine does not start ("rather stop than guess"), a person decides (`RUNBOOK.md`).
 *
 * The reads happen AFTER the epoch is taken (`startup.ts`): no engine of a lower epoch can
 * write any more, so the round found here can no longer move. A round is "interrupted" by
 * that very fact, and by nothing else: nobody is left to play it.
 *
 * The streams, keys and schemas are those of the engine's room (J6-K1): single-operator by
 * default; for the engine of a room, an event or a public state of another room is unreadable.
 */

/** The transitions of a round. Every other event concerns one bet. */
const LIFECYCLE: ReadonlySet<AnyEngineEvent['type']> = new Set([
  'engine.round_opened',
  'engine.round_started',
  'engine.round_crashed',
  'engine.round_voided',
  'engine.round_settled',
]);

/** Going back from the end of the stream, the first of these two ends the reading. */
const TAIL_STOPPERS: ReadonlySet<string> = new Set(['engine.round_opened', 'engine.round_settled']);

const TAIL_PAGE_SIZE = 500;

function typeOf(payload: string): string | null {
  try {
    const value: unknown = JSON.parse(payload);
    if (typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string') {
      return value.type;
    }
  } catch {
    // Not JSON: `resolveInterruptedRound` refuses it.
  }
  return null;
}

/**
 * Reads the end of the engine events, most recent first, back to and including the first
 * `engine.round_opened` or `engine.round_settled` met: everything written about the last round
 * opened, or the proof that the last round is archived. Returns every entry when the stream
 * holds neither. Read-only (`XREVRANGE`).
 *
 * A round with thousands of bets has thousands of events: the stream is read by pages.
 */
export async function readLastRoundTail(redis: Redis, names: EngineRedisNames = SINGLE_OPERATOR_ROOM.names): Promise<string[]> {
  const tail: string[] = [];
  let end = '+';
  for (;;) {
    const page = await redis.xrevrange(names.engineEvents, end, '-', 'COUNT', TAIL_PAGE_SIZE);
    for (const [id, fields] of page) {
      const index = fields.indexOf(STREAM_PAYLOAD_FIELD);
      // An entry without a payload is not an engine event: the resolution refuses it.
      const payload = (index >= 0 && index % 2 === 0 ? fields[index + 1] : undefined) ?? '';
      tail.push(payload);
      if (TAIL_STOPPERS.has(typeOf(payload) ?? '')) {
        return tail;
      }
      end = `(${id}`;
    }
    if (page.length < TAIL_PAGE_SIZE) {
      return tail;
    }
  }
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function mismatch(detail: string): EngineStartupError {
  return new EngineStartupError('ROUND_STATE_MISMATCH', detail);
}

function parseSnapshot(raw: string | null, room: EngineRoom): AnyPublicRoundSnapshot | null {
  if (raw === null) {
    return null;
  }
  const snapshot = validatePublicRoundSnapshot(room, parseJson(raw));
  if (!snapshot.ok) {
    throw new EngineStartupError('ROUND_SNAPSHOT_INVALID', 'the public state of the round does not match its schema');
  }
  return snapshot.value;
}

/**
 * The rule, without input/output. `tail` is what `readLastRoundTail` returns. Returns the
 * round to take over, or `null` when no round is in progress. Throws `EngineStartupError`.
 * No message built here quotes a value read from Redis.
 */
export function resolveInterruptedRound(
  tail: readonly string[],
  rawSnapshot: string | null,
  chainCursor: ChainCursor | null,
  room: EngineRoom = SINGLE_OPERATOR_ROOM,
): InterruptedRound | null {
  const snapshot = parseSnapshot(rawSnapshot, room);

  const events: AnyEngineEvent[] = [];
  for (const payload of tail) {
    const event = validateEngineEvent(room, parseJson(payload));
    if (!event.ok) {
      throw new EngineStartupError('EVENT_STREAM_UNREADABLE', 'an entry of the engine events does not match its schema');
    }
    const next = events.at(-1);
    if (next !== undefined && event.value.seq !== next.seq - 1) {
      throw new EngineStartupError('EVENT_STREAM_NOT_CONTIGUOUS', 'the engine events of the last round are not numbered one by one');
    }
    events.push(event.value);
  }

  if (events.length === 0) {
    // No event left to read (new stream, or a stream emptied of its consumed entries): a
    // round in progress could not be taken over, so the public state must show none.
    if (snapshot !== null && snapshot.state !== 'SETTLED') {
      throw mismatch('the public state shows a round in progress and the engine events hold nothing about it');
    }
    return null;
  }

  const lifecycle = events.filter((event) => LIFECYCLE.has(event.type));
  const last = lifecycle[0];
  const oldest = lifecycle.at(-1);
  if (last === undefined || oldest === undefined) {
    throw new EngineStartupError('LAST_ROUND_UNREADABLE', 'the engine events hold no transition of a round: the state of the last round is unknown');
  }

  if (last.type === 'engine.round_settled') {
    // The last round is archived and no round was opened after it (the engine stopped between
    // the two, or had halted): nothing to take over.
    if (snapshot === null || snapshot.state !== 'SETTLED' || snapshot.roundId !== last.roundId || snapshot.voided !== last.voided) {
      throw mismatch('the last event archives a round and the public state does not show that round archived');
    }
    return null;
  }

  if (oldest.type !== 'engine.round_opened') {
    throw new EngineStartupError('LAST_ROUND_UNREADABLE', 'the opening of the last round is not in the engine events');
  }
  const opened = oldest;
  const { roundId } = opened;
  let started: Extract<AnyEngineEvent, { type: 'engine.round_started' }> | null = null;
  let crashed: Extract<AnyEngineEvent, { type: 'engine.round_crashed' }> | null = null;
  let voided: Extract<AnyEngineEvent, { type: 'engine.round_voided' }> | null = null;
  for (const event of lifecycle.slice(0, -1)) {
    if (event.roundId !== roundId) {
      throw new EngineStartupError('EVENT_STREAM_INCONSISTENT', 'a transition of another round follows the opening of the last round');
    }
    if (event.type === 'engine.round_started' && started === null) started = event;
    else if (event.type === 'engine.round_crashed' && crashed === null) crashed = event;
    else if (event.type === 'engine.round_voided' && voided === null) voided = event;
    else throw new EngineStartupError('EVENT_STREAM_INCONSISTENT', 'the last round has a transition twice');
  }
  if (chainCursor === null || chainCursor.chainIndex !== opened.chainIndex || chainCursor.roundId !== roundId) {
    throw mismatch('the chain cursor does not name the last round opened');
  }
  if (snapshot === null || snapshot.roundId !== roundId || snapshot.seedHash !== opened.seedHash) {
    throw mismatch('the public state does not show the last round opened');
  }

  if (voided !== null) {
    // Voided in BETTING or in RUNNING, never after a crash (D-037).
    if (crashed !== null || (voided.voidedInState === 'RUNNING') !== (started !== null) || last !== voided) {
      throw new EngineStartupError('EVENT_STREAM_INCONSISTENT', 'the invalidation of the last round does not follow from its other transitions');
    }
    if (snapshot.state !== 'SETTLED' || !snapshot.voided || snapshot.seed !== voided.seed) {
      throw mismatch('the last round is voided and the public state does not show it voided');
    }
    return { left: 'VOIDED', opened, startedAtMs: started?.startedAtMs ?? null, voided };
  }
  if (crashed !== null) {
    if (started === null || last !== crashed) {
      throw new EngineStartupError('EVENT_STREAM_INCONSISTENT', 'the crash of the last round does not follow its start');
    }
    if (snapshot.state !== 'CRASHED' || snapshot.seed !== crashed.seed || snapshot.crashPointCents !== crashed.crashPointCents) {
      throw mismatch('the last round has crashed and the public state does not show that crash');
    }
    return { left: 'CRASHED', opened, startedAtMs: started.startedAtMs, crashed };
  }
  if (started !== null) {
    if (snapshot.state !== 'RUNNING') {
      throw mismatch('the last round has started and the public state does not show it running');
    }
    return { left: 'RUNNING', opened, startedAtMs: started.startedAtMs };
  }
  if (snapshot.state !== 'BETTING') {
    throw mismatch('the last round is open to bets and the public state does not show it so');
  }
  return { left: 'BETTING', opened };
}
