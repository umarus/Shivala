import * as v from 'valibot';

import { roomIdSchema } from '../../shared/operators.js';
import type { PlayerRef, RoomId } from '../../shared/operators.js';
import { requestIdSchema, wallClockMsSchema } from '../../shared/primitives.js';
import { userIdSchema } from './identifiers.js';

/**
 * Redis names of the multi-operator platform (D-102, D-118).
 *
 * Everything that belongs to ONE ROOM (its engine, its seed chain, its round, its streams, its
 * broadcast) is under `shivala:room:<roomId>:`. A room identifier has no `:` (`ROOM_ID_PATTERN`),
 * so two rooms never share a name. What belongs to the platform (the counter of connections,
 * the signal between gateways, the session of a player) stays outside the rooms: a player of
 * any room has one session.
 *
 * These names REPLACE the global names of `REDIS_KEYS`, `REDIS_STREAMS` and
 * `REDIS_PUBSUB_CHANNELS` for the room `main` when the engine, the bets service and the gateway
 * migrate (J6-K1, J6-M3, J6-Y1); development data is wiped at that moment. The rights of D-091
 * do not change: the lock and the epoch of a room are written by the engine account alone.
 *
 * Not seen by the frozen list of `tests/src/contracts/secrecy.test.ts`, which reads the root of
 * the package only: to be reviewed by the tester in J6-S1 (D-118).
 */
export const ROOM_REDIS_PREFIX = 'shivala:room:';

const roomPrefix = (roomId: RoomId): string => {
  if (!v.is(roomIdSchema, roomId)) throw new RangeError('room Redis name: malformed room identifier');
  return `${ROOM_REDIS_PREFIX}${roomId}:`;
};

/** Keys of one room. Same meaning, writer and rights as the global keys they replace. */
export function roomRedisKeys(roomId: RoomId) {
  const prefix = roomPrefix(roomId);
  return {
    /** `PublicRoundSnapshot` of this entry. Written by the active engine of the room. */
    roundSnapshot: `${prefix}round:current`,
    /** `RoomGameConfigSnapshot`. Written by the bets service. */
    roomConfig: `${prefix}config:current`,
    /** `ChainCursor`. Written by the active engine of the room. */
    chainCursor: `${prefix}engine:chain-cursor`,
    /** Epoch of the active engine of the room (D-059). Engine account only (D-091). */
    engineEpoch: `${prefix}engine:epoch`,
    /** `EngineEventCursor` (D-058). */
    engineEventCursor: `${prefix}engine:event-cursor`,
    /** Lock of the active engine of the room (D-091). Engine account only. */
    engineActiveLock: `${prefix}engine:active-lock`,
    /** `RoomPlayState`: open, pause requested, paused (D-107). Written by the active engine of the room. */
    playState: `${prefix}play-state`,
  } as const;
}

/** Durable streams of one room. Same consumer groups as today (`STREAM_CONSUMER_GROUPS`). */
export function roomRedisStreams(roomId: RoomId) {
  const prefix = roomPrefix(roomId);
  return {
    engineEvents: `${prefix}stream:engine-events`,
    betsEvents: `${prefix}stream:bets-events`,
    /** Gateways and back-office -> engine: cashout requests, pause and resume of the room. */
    engineCommands: `${prefix}stream:engine-commands`,
  } as const;
}

/** Pub/Sub of one room: what its players see (`round.*`, `feed.*`, messages to one player). */
export function roomPubSubChannels(roomId: RoomId) {
  return { broadcast: `${roomPrefix(roomId)}pubsub:broadcast` } as const;
}

/**
 * Prefix of the key that holds the session of one player of one operator; `<operatorId>:<playerId>`
 * follows. Distinct from the single-operator prefix (`SESSION_OWNER_KEY_PREFIX`), so that the two
 * families never collide while the gateway migrates.
 */
export const SESSION_OWNER_KEY_PREFIX = 'shivala:session:player:';

/** Key of the holder of the session of a player (`SessionHolder` of this entry, JSON). */
export function sessionOwnerKey(player: PlayerRef): string {
  return `${SESSION_OWNER_KEY_PREFIX}${player.operatorId}:${player.playerId}`;
}

/**
 * State of a room, public (D-107; pause at the end of the round: recommendation of Q-27,
 * PROVISIONAL while Q-27 is open).
 * - `OPEN`: rounds follow one another.
 * - `PAUSE_REQUESTED`: the round in progress goes to its end; no round opens after it.
 * - `PAUSED`: no round in progress, none opens until `ops.room_resume_requested`.
 */
export const ROOM_PLAY_STATES = ['OPEN', 'PAUSE_REQUESTED', 'PAUSED'] as const;
export const roomPlayStateValueSchema = v.picklist(ROOM_PLAY_STATES);

export const roomPlayStateSchema = v.strictObject({
  roomId: roomIdSchema,
  state: roomPlayStateValueSchema,
  /** Wall clock of the engine when the state was entered. */
  sinceMs: wallClockMsSchema,
  /** `requestId` of the command that led here, or `null` for the state a room starts in. */
  requestId: v.nullable(requestIdSchema),
  /** The back-office user who asked, or `null`. Never a name: an opaque identifier. */
  requestedBy: v.nullable(userIdSchema),
});
export type RoomPlayState = v.InferOutput<typeof roomPlayStateSchema>;
