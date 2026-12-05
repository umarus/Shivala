import * as v from 'valibot';

import { playerIdSchema } from './primitives.js';

/**
 * Operators, rooms and players of the multi-operator platform (D-101, D-102, D-118).
 *
 * - An OPERATOR is a betting site that offers the game to its players, with its own wallet,
 *   currency and limits. Bet360 Côte d'Ivoire is the operator `bet360-ci`; the platform itself
 *   is not an operator and has no `operatorId` (D-117, Q-34).
 * - A ROOM is one engine, one seed chain, one draw configuration; every player of a room sees
 *   the same race. Version 1 runs one room, `main`, shared by every operator (D-102, D-113).
 * - A PLAYER is the pair (`operatorId`, `playerId`): two operators may each have a player
 *   `12345`, they are two players.
 */

/**
 * Identifier of an operator or of a room: 1 to 32 characters among lower-case letters, digits
 * and `-`, neither first nor last a `-`. Stable, safe in a URL path, a Redis key, a file name
 * and a log; no `:`, `/` nor `.`, so that it can prefix another identifier without ambiguity.
 */
export const OPERATOR_ID_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
export const operatorIdSchema = v.pipe(v.string(), v.regex(OPERATOR_ID_PATTERN, 'operatorId: 1-32 chars of [a-z0-9-], no leading or trailing -'));
export type OperatorId = v.InferOutput<typeof operatorIdSchema>;

/** Same form as an operator identifier. */
export const ROOM_ID_PATTERN = OPERATOR_ID_PATTERN;
export const roomIdSchema = v.pipe(v.string(), v.regex(ROOM_ID_PATTERN, 'roomId: 1-32 chars of [a-z0-9-], no leading or trailing -'));
export type RoomId = v.InferOutput<typeof roomIdSchema>;

/** The one room of version 1, shared by every operator (D-102, D-113). */
export const DEFAULT_ROOM_ID = 'main';

/** A player: who, at which operator. Every multi-operator contract that names a player names both. */
export const playerRefSchema = v.strictObject({
  operatorId: operatorIdSchema,
  playerId: playerIdSchema,
});
export type PlayerRef = v.InferOutput<typeof playerRefSchema>;

/**
 * One text for a player, for maps and logs: `<operatorId>/<playerId>`. The operator identifier
 * has no `/`, so the first `/` separates the two even when the player identifier holds one.
 */
export function formatPlayerRef(player: PlayerRef): string {
  return `${player.operatorId}/${player.playerId}`;
}

/** The inverse of `formatPlayerRef`; `null` when the text is not a valid pair. */
export function parsePlayerRef(text: string): PlayerRef | null {
  const slash = text.indexOf('/');
  if (slash < 0) return null;
  const parsed = v.safeParse(playerRefSchema, { operatorId: text.slice(0, slash), playerId: text.slice(slash + 1) });
  return parsed.success ? parsed.output : null;
}
