import { protocolV8 } from '@shivala/protocol';

/**
 * THE protocol of the game client: version 8 (J6-I7, docs/PROTOCOL.md §9). Every file of the
 * client takes its message types and its parser from here, never from the root of
 * `@shivala/protocol` (which still exports version 7 until J6-A2).
 *
 * Messages that keep their version 7 form (bets of the player, history, parameters...) are the
 * very same schemas in version 8: their types are re-exported from the root unchanged; their
 * amounts are read in MINOR units of the currency of the session.
 */

export const PROTOCOL_VERSION = protocolV8.PROTOCOL_VERSION;
export const parseServerMessage = protocolV8.parseServerMessage;
export const parseClientMessage = protocolV8.parseClientMessage;
export const openRoundIdOf = protocolV8.openRoundIdOf;
export const gameStateAllowsBets = protocolV8.gameStateAllowsBets;
export const GAME_STATE_OPEN = protocolV8.GAME_STATE_OPEN;
export const ERROR_CODES = protocolV8.ERROR_CODES_V8;

export type ClientMessage = protocolV8.ClientMessage;
export type ServerMessage = protocolV8.ServerMessage;
export type StateSyncMessage = protocolV8.StateSyncMessage;
export type SyncRound = protocolV8.SyncRound;
export type FeedBetMessage = protocolV8.FeedBetMessage;
export type FeedCashoutMessage = protocolV8.FeedCashoutMessage;
export type GameStateMessage = protocolV8.GameStateMessage;
export type SessionOpenMessage = protocolV8.SessionOpenMessage;
export type SessionCredential = protocolV8.SessionCredential;
/** A code a version 8 player may read: those of version 7, `GAME_SUSPENDED` and `PLAYER_EXCLUDED`. */
export type ErrorCode = protocolV8.ErrorCodeV8;
/** The state of the game for this player (room, operator, player), D-107. */
export type PlayState = protocolV8.GameState;
/** The public configuration of a round in version 8: the room's only (`growthRatePerMs`). */
export type RoundPublicConfig = SyncRound['publicConfig'];
/** The public configuration of the player's operator: currency and limits in minor units. */
export type OperatorPublicConfig = StateSyncMessage['operatorConfig'];
export type Currency = StateSyncMessage['currency'];

export type {
  CashoutKind,
  HistoryRoundsMessage,
  ParametersScheduleMessage,
  PlayerBet,
  ProtocolParseError,
  VoidedRoundsMessage,
  WsReconnectPolicy,
} from '@shivala/protocol';
