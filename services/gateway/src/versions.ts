import {
  DEFAULT_ROOM_ID,
  PROTOCOL_VERSION as PROTOCOL_VERSION_V7,
  broadcastEnvelopeSchema as legacyEnvelopeSchema,
  parseServerMessage as parseServerMessageV7,
  protocolV8,
  publicRoundSnapshotSchema as legacySnapshotSchema,
  serverMessageSchema as legacyServerMessageSchema,
  validate,
} from '@shivala/protocol';
import type { OperatorPublicConfig, ServerMessage as ServerMessageV7 } from '@shivala/protocol';
import { broadcastEnvelopeSchema, publicRoundSnapshotSchema } from '@shivala/protocol/multi-operator';
import type { BroadcastAudience, PublicRoundSnapshot } from '@shivala/protocol/multi-operator';

/**
 * The two versions of the protocol and the two generations of the neighbours, side by side
 * (J6-Y1, transition until J6-I7 for the game client, J6-K1 and J6-M3 for the engine and the
 * bets service).
 *
 * Inside the gateway, EVERYTHING IS VERSION 8 AND MULTI-OPERATOR: a message is a version 8
 * server message, an audience names an operator, a round snapshot is the room's. This module
 * translates at the edges, renaming and copying only — nothing is computed:
 * - IN, from the single-operator engine and bets service (global Redis names, version 7
 *   messages, one operator in XOF): `upgradeLegacySnapshot`, `upgradeLegacyEnvelope`;
 * - OUT, to a client of version 7 (always a player of the default operator, in XOF):
 *   `toVersion7`.
 */

export type ServerMessageV8 = protocolV8.ServerMessage;

const legacyEnvelope = legacyEnvelopeSchema(legacyServerMessageSchema);
export const roomEnvelopeSchema = broadcastEnvelopeSchema(protocolV8.serverMessageSchema);

export interface Envelope {
  readonly audience: BroadcastAudience;
  readonly message: ServerMessageV8;
}

/** What the single-operator engine says of the limits of ITS operator (in its round configuration). */
export interface LegacyLimits {
  readonly limits: OperatorPublicConfig;
}

/** A broadcast read: the envelope (and, from the single-operator engine, the limits its round carried), or the paths of what is wrong. */
export type EnvelopeRead = { readonly envelope: Envelope; readonly limits?: OperatorPublicConfig } | { readonly invalid: readonly string[] };

/** The round snapshot of the single-operator engine, as the room snapshot it will become, plus the limits it carried. */
export function upgradeLegacySnapshot(decoded: unknown): ({ readonly snapshot: PublicRoundSnapshot } & LegacyLimits) | null {
  const legacy = validate(legacySnapshotSchema, decoded);
  if (!legacy.ok) return null;
  const { minBet, maxBet, maxPayoutPerBet, ...roomPart } = legacy.value.publicConfig;
  const snapshot = validate(publicRoundSnapshotSchema, { ...legacy.value, roomId: DEFAULT_ROOM_ID, publicConfig: roomPart });
  if (!snapshot.ok) return null;
  return { snapshot: snapshot.value, limits: { currency: 'XOF', minBet, maxBet, maxPayoutPerBet } };
}

/** A room snapshot of the multi-operator engine (J6-K1). */
export function readRoomSnapshot(decoded: unknown): PublicRoundSnapshot | null {
  const snapshot = validate(publicRoundSnapshotSchema, decoded);
  return snapshot.ok ? snapshot.value : null;
}

/**
 * An envelope of the single-operator broadcast (version 7 message, audience by player only) as
 * a version 8 envelope: the player is a player of `operatorId`, amounts are francs (XOF), the
 * round configuration loses its limits (returned apart, they are the operator's). `null` when the
 * envelope is not one of the contract.
 */
export function upgradeLegacyEnvelope(decoded: unknown, operatorId: string): EnvelopeRead {
  const legacy = validate(legacyEnvelope, decoded);
  if (!legacy.ok) return { invalid: legacy.error.map((issue) => issue.path) };
  const { audience, message } = legacy.value;
  let upgraded: unknown = message;
  let limits: OperatorPublicConfig | undefined;
  if (message.type === 'round.betting') {
    const { minBet, maxBet, maxPayoutPerBet, ...roomPart } = message.publicConfig;
    upgraded = { ...message, publicConfig: roomPart };
    limits = { currency: 'XOF', minBet, maxBet, maxPayoutPerBet };
  } else if (message.type === 'feed.bet' || message.type === 'feed.cashout') {
    upgraded = { ...message, currency: 'XOF' };
  }
  const parsed = protocolV8.parseServerMessage(upgraded);
  if (!parsed.ok) return { invalid: parsed.error.issues.map((issue) => issue.path) };
  const room: BroadcastAudience = audience.kind === 'ALL' ? { kind: 'ALL' } : { kind: 'PLAYER', operatorId, playerId: audience.playerId };
  return { envelope: { audience: room, message: parsed.value }, ...(limits === undefined ? {} : { limits }) };
}

/** An envelope of the multi-operator broadcast of a room (J6-K1, J6-M3): version 8 messages. */
export function readRoomEnvelope(decoded: unknown): EnvelopeRead {
  const envelope = validate(roomEnvelopeSchema, decoded);
  return envelope.ok ? { envelope: envelope.value } : { invalid: envelope.error.map((issue) => issue.path) };
}

const isReservedCode = (code: string): boolean => code === 'GAME_SUSPENDED' || code === 'PLAYER_EXCLUDED';

/**
 * A version 8 message as a client of version 7 reads it, or `null` when it has no version 7
 * form and is not sent to such a client:
 * - `round.betting`, `state.sync`: the limits of the operator back into `publicConfig`;
 *   `state.sync` announces `protocolVersion: 7` (and loses `displayName`, a field of version 8, D-124);
 * - `feed.*`: in francs only (a version 7 client counts in francs; a feed in another currency is
 *   not shown to it), without `currency`;
 * - `GAME_SUSPENDED`, `PLAYER_EXCLUDED`: unknown to version 7, sent as `SERVICE_UNAVAILABLE`;
 * - `game.state`: none;
 * - every other message: the same.
 * `limits` are those of the default operator (XOF), the only one a version 7 session can have.
 */
export function toVersion7(message: ServerMessageV8, limits: OperatorPublicConfig | null): ServerMessageV7 | null {
  let candidate: unknown;
  switch (message.type) {
    case 'game.state':
      return null;
    case 'feed.bet':
    case 'feed.cashout': {
      if (message.currency !== 'XOF') return null;
      const { currency: _currency, ...rest } = message;
      candidate = rest;
      break;
    }
    case 'round.betting':
      if (limits === null || limits.currency !== 'XOF') return null;
      candidate = { ...message, publicConfig: { ...message.publicConfig, minBet: limits.minBet, maxBet: limits.maxBet, maxPayoutPerBet: limits.maxPayoutPerBet } };
      break;
    case 'state.sync': {
      if (message.currency !== 'XOF') return null;
      const { currency: _currency, currencyExponent: _exponent, operatorConfig, gameState: _state, displayName: _name, ...rest } = message;
      const limits7 = { minBet: operatorConfig.minBet, maxBet: operatorConfig.maxBet, maxPayoutPerBet: operatorConfig.maxPayoutPerBet };
      candidate = { ...rest, protocolVersion: PROTOCOL_VERSION_V7, round: rest.round === null ? null : { ...rest.round, publicConfig: { ...rest.round.publicConfig, ...limits7 } } };
      break;
    }
    case 'bet.rejected':
      candidate = isReservedCode(message.code) ? { ...message, code: 'SERVICE_UNAVAILABLE' } : message;
      break;
    case 'error':
      candidate = isReservedCode(message.code) ? { ...message, code: 'SERVICE_UNAVAILABLE' } : message;
      break;
    default:
      candidate = message;
  }
  const parsed = parseServerMessageV7(candidate);
  return parsed.ok ? parsed.value : null;
}
