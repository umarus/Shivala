import type * as v from 'valibot';

import { CLIENT_MESSAGE_CATALOG as V7_CLIENT, SERVER_MESSAGE_CATALOG as V7_SERVER } from '../catalog.js';
import {
  betPlaceMessageSchema,
  betRejectedMessageSchema,
  errorMessageSchema,
  feedBetMessageSchema,
  feedCashoutMessageSchema,
  gameStateMessageSchema,
  roundBettingMessageSchema,
  sessionOpenMessageSchema,
  stateSyncMessageSchema,
} from './messages.js';
import type { ClientMessageType, ServerMessageType } from './messages.js';

/**
 * Version 8 as data: the catalogues of version 7, with the schemas of version 8 where a message
 * changed (`changedIn8`), and the one new message, `game.state`.
 */

export interface ClientMessageDescriptorV8 {
  readonly type: ClientMessageType;
  readonly schema: v.GenericSchema;
  readonly inSpec: boolean;
  readonly movesMoney: boolean;
  /** `true` when the message differs from its version 7 form. */
  readonly changedIn8: boolean;
}

/**
 * `ALL`: every player of the room, whatever its operator. `PLAYER`: the session of one player.
 * `BY_SCOPE`: `game.state`, whose `scope` says it (`ROOM` -> all, `OPERATOR` -> the players of
 * one operator, `PLAYER` -> one player).
 */
export type ServerAudienceV8 = 'ALL' | 'PLAYER' | 'BY_SCOPE';

export interface ServerMessageDescriptorV8 {
  readonly type: ServerMessageType;
  readonly schema: v.GenericSchema;
  readonly audience: ServerAudienceV8;
  readonly inSpec: boolean;
  readonly mayCarryOutcome: boolean;
  readonly changedIn8: boolean;
}

const CLIENT_CHANGES: Readonly<Partial<Record<ClientMessageType, v.GenericSchema>>> = {
  'bet.place': betPlaceMessageSchema,
  'session.open': sessionOpenMessageSchema,
};

const SERVER_CHANGES: Readonly<Partial<Record<ServerMessageType, v.GenericSchema>>> = {
  'round.betting': roundBettingMessageSchema,
  'feed.bet': feedBetMessageSchema,
  'feed.cashout': feedCashoutMessageSchema,
  'bet.rejected': betRejectedMessageSchema,
  'state.sync': stateSyncMessageSchema,
  error: errorMessageSchema,
};

export const CLIENT_MESSAGE_CATALOG: readonly ClientMessageDescriptorV8[] = V7_CLIENT.map((descriptor) => {
  const changed = CLIENT_CHANGES[descriptor.type];
  return { ...descriptor, schema: changed ?? descriptor.schema, changedIn8: changed !== undefined };
});

export const SERVER_MESSAGE_CATALOG: readonly ServerMessageDescriptorV8[] = [
  ...V7_SERVER.map((descriptor) => {
    const changed = SERVER_CHANGES[descriptor.type];
    return { ...descriptor, schema: changed ?? descriptor.schema, changedIn8: changed !== undefined };
  }),
  { type: 'game.state', schema: gameStateMessageSchema, audience: 'BY_SCOPE', inSpec: false, mayCarryOutcome: false, changedIn8: true },
];

export const CLIENT_MESSAGE_TYPES: readonly ClientMessageType[] = CLIENT_MESSAGE_CATALOG.map((descriptor) => descriptor.type);
export const SERVER_MESSAGE_TYPES: readonly ServerMessageType[] = SERVER_MESSAGE_CATALOG.map((descriptor) => descriptor.type);
