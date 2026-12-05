import * as v from 'valibot';

import {
  betCashoutRejectedMessageSchema,
  gameStateMessageSchema,
  roomPlayStateV8Schema,
  roundBettingMessageSchema,
  roundCrashedMessageSchema,
  roundStartedMessageSchema,
  roundVoidedMessageSchema,
  syncHeartbeatMessageSchema,
} from '../../client/v8/messages.js';
import { wallClockMsSchema } from '../../shared/primitives.js';
import { broadcastAudienceSchema } from './broadcast.js';

/**
 * What the ENGINE OF A ROOM publishes on the broadcast channel of its room
 * (`roomPubSubChannels(roomId).broadcast`), as protocol version 8 messages (J6-A3, D-121; request
 * of Koffi, J6-K1 points 1 and 2). Until now the engine checked its `round.betting` field by
 * field (`validateRoomEngineMessage`): the contract holds it now.
 *
 * - `round.betting` is the version 8 one: `publicConfig` is the ROOM's (`growthRatePerMs`); the
 *   limits are each operator's and reach each player with `state.sync`.
 * - `round.started`, `round.crashed`, `round.voided`, `sync.heartbeat`: unchanged from version 7.
 * - `bet.cashout_rejected`: to ONE player (audience `PLAYER`, with its operator).
 * - `game.state` with `scope: 'ROOM'`: the CHANGE OF STATE OF THE ROOM (D-107). It is the message
 *   Koffi proposed as `room.play_state`: no internal message is added, the players' message is
 *   the signal. The engine publishes it each time it writes `roomRedisKeys(roomId).playState`
 *   (`OPEN` -> `PAUSE_REQUESTED` -> `PAUSED` -> `OPEN`), with the same `sinceMs`. A gateway that
 *   missed it reads the key (it is the source of truth; Pub/Sub may lose a message).
 */
export const ROOM_ENGINE_MESSAGE_TYPES = [
  'round.betting',
  'round.started',
  'round.crashed',
  'round.voided',
  'bet.cashout_rejected',
  'sync.heartbeat',
  'game.state',
] as const;

/** `game.state` of the room: the only scope the engine publishes. */
export const roomGameStateMessageSchema = v.strictObject({
  type: v.literal('game.state'),
  scope: v.literal('ROOM'),
  state: roomPlayStateV8Schema,
  sinceMs: wallClockMsSchema,
});
export type RoomGameStateMessage = v.InferOutput<typeof roomGameStateMessageSchema>;

export const roomEngineMessageSchema = v.variant('type', [
  roundBettingMessageSchema,
  roundStartedMessageSchema,
  roundCrashedMessageSchema,
  roundVoidedMessageSchema,
  betCashoutRejectedMessageSchema,
  syncHeartbeatMessageSchema,
  roomGameStateMessageSchema,
]);
export type RoomEngineMessage = v.InferOutput<typeof roomEngineMessageSchema>;

/**
 * An envelope the engine of a room publishes: `bet.cashout_rejected` to one player (`PLAYER`),
 * everything else to every player of the room (`ALL`). The engine never addresses an operator.
 */
export const roomEngineBroadcastSchema = v.pipe(
  v.strictObject({ audience: broadcastAudienceSchema, message: roomEngineMessageSchema }),
  v.check(
    ({ audience, message }) => (message.type === 'bet.cashout_rejected' ? audience.kind === 'PLAYER' : audience.kind === 'ALL'),
    'the engine sends bet.cashout_rejected to one player and everything else to the whole room',
  ),
);
export type RoomEngineBroadcast = v.InferOutput<typeof roomEngineBroadcastSchema>;

/**
 * Who publishes each scope of `game.state` (D-121; request of Yao, J6-Y1 point 4). All on the
 * broadcast channel of the room (`roomPubSubChannels(roomId).broadcast`), wrapped in
 * `broadcastEnvelopeSchema(gameStateMessageSchema)`; never the reason typed by the staff.
 * - `ROOM`: the engine of the room, when it writes the play state (audience `ALL`).
 * - `OPERATOR`: the back-office API, after it records a suspension or a resumption (audience
 *   `OPERATOR` with the operator; the other operators of the room receive nothing).
 * - `PLAYER`: the back-office API, after it records a block or an approved unblock (audience
 *   `PLAYER` with the operator and the player).
 * The durable source stays the database (operator, player) and the key `playState` (room): the
 * gateway reads them at each session through `playerStateV2` (D-122), so a lost message only
 * delays the banner until the next `state.sync`.
 */
export const GAME_STATE_PUBLICATION = {
  ROOM: { publisher: 'engine', audience: 'ALL' },
  OPERATOR: { publisher: 'backoffice', audience: 'OPERATOR' },
  PLAYER: { publisher: 'backoffice', audience: 'PLAYER' },
} as const satisfies Record<v.InferOutput<typeof gameStateMessageSchema>['scope'], { publisher: 'engine' | 'backoffice'; audience: v.InferOutput<typeof broadcastAudienceSchema>['kind'] }>;

/** `game.state` as published on the broadcast of a room, whatever its publisher, with the rule above. */
export const gameStateBroadcastSchema = v.pipe(
  v.strictObject({ audience: broadcastAudienceSchema, message: gameStateMessageSchema }),
  v.check(({ audience, message }) => GAME_STATE_PUBLICATION[message.scope].audience === audience.kind, 'game.state goes to the audience of its scope (ROOM: ALL, OPERATOR: OPERATOR, PLAYER: PLAYER)'),
);
export type GameStateBroadcast = v.InferOutput<typeof gameStateBroadcastSchema>;
