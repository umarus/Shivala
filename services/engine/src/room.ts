import {
  betsEventSchema as singleBetsEventSchema,
  broadcastEnvelopeSchema as singleBroadcastEnvelopeSchema,
  DEFAULT_ROOM_ID,
  engineCommandSchema as singleEngineCommandSchema,
  engineEventSchema as singleEngineEventSchema,
  gameConfigSnapshotSchema,
  publicRoundSnapshotSchema as singlePublicRoundSnapshotSchema,
  REDIS_KEYS,
  REDIS_PUBSUB_CHANNELS,
  REDIS_STREAMS,
  roomGameConfigSnapshotSchema,
  roomIdSchema,
  roomPublicConfigSchema,
  roundBettingMessageSchema,
  serverMessageSchema,
  TEST_GAME_CONFIG,
  toPublicGameConfig,
  toRoomPublicConfig,
  validate,
} from '@shivala/protocol';
import type {
  BetsEvent as SingleBetsEvent,
  BroadcastEnvelope as SingleBroadcastEnvelope,
  EngineCommand as SingleEngineCommand,
  EngineEvent as SingleEngineEvent,
  GameConfig,
  PublicGameConfig,
  PublicRoundSnapshot as SinglePublicRoundSnapshot,
  RoomGameConfig,
  RoomId,
  RoomPublicConfig,
  RoundBettingMessage,
  ServerMessage,
  ValidationIssue,
} from '@shivala/protocol';
import {
  betsEventSchema as roomBetsEventSchema,
  broadcastAudienceSchema as roomBroadcastAudienceSchema,
  engineCommandSchema as roomEngineCommandSchema,
  engineEventSchema as roomEngineEventSchema,
  publicRoundSnapshotSchema as roomPublicRoundSnapshotSchema,
  roomPlayStateSchema,
  roomPubSubChannels,
  roomRedisKeys,
  roomRedisStreams,
} from '@shivala/protocol/multi-operator';
import type {
  BetsEvent as RoomBetsEvent,
  BroadcastAudience as RoomBroadcastAudience,
  EngineCommand as RoomEngineCommand,
  EngineEvent as RoomEngineEvent,
  PublicRoundSnapshot as RoomPublicRoundSnapshot,
  RoomPlayState,
} from '@shivala/protocol/multi-operator';

/**
 * THE ROOM OF AN ENGINE (J6-K1; D-101, D-102, D-107, D-118). One engine plays one room: one
 * seed chain, one configuration of the draw, one round at a time, shared by every operator.
 * The engine knows neither players' operators' limits nor currencies: it receives the
 * configuration of its ROOM and, for each bet, an opaque amount and a forced-cashout threshold.
 *
 * TWO CONTRACTS, ONE ENGINE, while the services migrate one by one (D-118):
 *
 * - `SINGLE_OPERATOR` (the default, unchanged since J3): the global Redis names (`REDIS_KEYS`,
 *   `REDIS_STREAMS`, `REDIS_PUBSUB_CHANNELS`), the contracts of the root of `@shivala/protocol`,
 *   the global configuration (`bets.config_published`, sixteen keys). No pause: the commands
 *   stream of that contract carries cashout requests only.
 * - `ROOM` (opt-in: `ENGINE_ROOM_ID`): the names of the room (`roomRedisKeys`,
 *   `roomRedisStreams`, `roomPubSubChannels`), the contracts of `@shivala/protocol/multi-operator`
 *   (`roomId` in every event and public state, `operatorId` with every player), the
 *   configuration of the room only (`bets.room_config_published`), `publicConfig` reduced to the
 *   room, and the pause and resume of the room (`ops.room_*`, public `RoomPlayState`).
 *
 * The single-operator contract goes at the end of J6 (J6-A2): the day the bets service and the
 * gateway read the names of the room, the process is started with `ENGINE_ROOM_ID=main`, then
 * that becomes the default.
 */

type Checked<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: readonly ValidationIssue[] };

export type EngineContractMode = 'SINGLE_OPERATOR' | 'ROOM';

/** Every Redis name the engine reads or writes. */
export interface EngineRedisNames {
  readonly engineEpoch: string;
  readonly engineEventCursor: string;
  readonly chainCursor: string;
  readonly roundSnapshot: string;
  /** Where the bets service publishes the configuration the engine reads at start-up. */
  readonly config: string;
  readonly engineActiveLock: string;
  /** `RoomPlayState` of the room; `null` in the single-operator contract (no pause there). */
  readonly playState: string | null;
  readonly engineEvents: string;
  readonly betsEvents: string;
  readonly engineCommands: string;
  readonly broadcast: string;
}

export interface EngineRoom {
  readonly mode: EngineContractMode;
  /** The room this engine plays; `null` in the single-operator contract. */
  readonly roomId: RoomId | null;
  readonly names: EngineRedisNames;
}

/** The contract of J3, unchanged: global names, root contracts. The default everywhere. */
export const SINGLE_OPERATOR_ROOM: EngineRoom = Object.freeze({
  mode: 'SINGLE_OPERATOR',
  roomId: null,
  names: Object.freeze({
    engineEpoch: REDIS_KEYS.engineEpoch,
    engineEventCursor: REDIS_KEYS.engineEventCursor,
    chainCursor: REDIS_KEYS.chainCursor,
    roundSnapshot: REDIS_KEYS.roundSnapshot,
    config: REDIS_KEYS.gameConfig,
    engineActiveLock: REDIS_KEYS.engineActiveLock,
    playState: null,
    engineEvents: REDIS_STREAMS.engineEvents,
    betsEvents: REDIS_STREAMS.betsEvents,
    engineCommands: REDIS_STREAMS.engineCommands,
    broadcast: REDIS_PUBSUB_CHANNELS.broadcast,
  }),
});

/** The room `roomId` (D-102: `main` in V1). Throws `RangeError` for a malformed identifier. */
export function engineRoom(roomId: RoomId = DEFAULT_ROOM_ID): EngineRoom {
  if (!validate(roomIdSchema, roomId).ok) {
    throw new RangeError('engine room: malformed room identifier');
  }
  const keys = roomRedisKeys(roomId);
  const streams = roomRedisStreams(roomId);
  return Object.freeze({
    mode: 'ROOM',
    roomId,
    names: Object.freeze({
      engineEpoch: keys.engineEpoch,
      engineEventCursor: keys.engineEventCursor,
      chainCursor: keys.chainCursor,
      roundSnapshot: keys.roundSnapshot,
      config: keys.roomConfig,
      engineActiveLock: keys.engineActiveLock,
      playState: keys.playState,
      engineEvents: streams.engineEvents,
      betsEvents: streams.betsEvents,
      engineCommands: streams.engineCommands,
      broadcast: roomPubSubChannels(roomId).broadcast,
    }),
  });
}

// ---------------------------------------------------------------------------
// Types of both contracts
// ---------------------------------------------------------------------------

/** What the machine needs of a configuration: the keys of the room (D-106). A `GameConfig` is one. */
export type RoundConfig = RoomGameConfig;

/** A configuration snapshot as the machine keeps it, whatever the contract. */
export interface ConfigSnapshotView {
  readonly configVersion: number;
  readonly config: RoundConfig;
  readonly chainWatermark: number | null;
  readonly publishedAtMs: number;
}

export type AnyEngineEvent = SingleEngineEvent | RoomEngineEvent;
export type AnyBetsEvent = SingleBetsEvent | RoomBetsEvent;
export type AnyEngineCommand = SingleEngineCommand | RoomEngineCommand;
export type AnyPublicRoundSnapshot = SinglePublicRoundSnapshot | RoomPublicRoundSnapshot;
export type AnyPublicConfig = PublicGameConfig | RoomPublicConfig;

/**
 * The messages the engine of a room publishes on the broadcast channel of its room: those of
 * the single-operator engine, with `round.betting` carrying the public configuration of the
 * ROOM (`roomPublicConfigSchema`, D-111). PROPOSED to Awa and Yao for protocol version 8, which
 * does not exist yet (J6-Y1): the gateway of the room reads these. Checked here field by field
 * (`validateRoomEngineMessage`) until the contract holds the schema.
 */
export type RoomRoundBettingMessage = Omit<RoundBettingMessage, 'publicConfig'> & { readonly publicConfig: RoomPublicConfig };
export type RoomEngineServerMessage =
  | RoomRoundBettingMessage
  | Extract<ServerMessage, { type: 'round.started' | 'round.crashed' | 'round.voided' | 'bet.cashout_rejected' | 'sync.heartbeat' }>;
export type RoomBroadcastEnvelope = { readonly audience: RoomBroadcastAudience; readonly message: RoomEngineServerMessage };
export type AnyBroadcastEnvelope = SingleBroadcastEnvelope<ServerMessage> | RoomBroadcastEnvelope;

/** Stands for the public configuration of the single-operator contract while the other fields of a `round.betting` of a room are checked. */
const PLACEHOLDER_PUBLIC_GAME_CONFIG = toPublicGameConfig(TEST_GAME_CONFIG);
const singleBroadcastSchema = singleBroadcastEnvelopeSchema(serverMessageSchema);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A message the engine of a room may publish (see `RoomEngineServerMessage`). */
export function validateRoomEngineMessage(input: unknown): Checked<RoomEngineServerMessage> {
  if (!isRecord(input)) {
    return { ok: false, error: [{ path: '', message: 'not a message' }] };
  }
  if (input['type'] !== 'round.betting') {
    const message = validate(serverMessageSchema, input);
    if (!message.ok) return message;
    const { value } = message;
    switch (value.type) {
      case 'round.started':
      case 'round.crashed':
      case 'round.voided':
      case 'bet.cashout_rejected':
      case 'sync.heartbeat':
        return { ok: true, value };
      default:
        return { ok: false, error: [{ path: 'type', message: 'not a message of the engine of a room' }] };
    }
  }
  const publicConfig = validate(roomPublicConfigSchema, input['publicConfig']);
  if (!publicConfig.ok) {
    return { ok: false, error: publicConfig.error.map((issue) => ({ ...issue, path: issue.path === '' ? 'publicConfig' : `publicConfig.${issue.path}` })) };
  }
  const rest = validate(roundBettingMessageSchema, { ...input, publicConfig: PLACEHOLDER_PUBLIC_GAME_CONFIG });
  if (!rest.ok) {
    return rest;
  }
  return { ok: true, value: { ...rest.value, publicConfig: publicConfig.value } };
}

export type { RoomPlayState };

// ---------------------------------------------------------------------------
// Schemas of each contract
// ---------------------------------------------------------------------------

/** `roomId` of a message must be the engine's own: a message of another room is refused (D-118). */
function sameRoom<T>(room: EngineRoom, result: Checked<T>, roomIdOf: (value: T) => string): Checked<T> {
  if (!result.ok || room.roomId === null || roomIdOf(result.value) === room.roomId) {
    return result;
  }
  return { ok: false, error: [{ path: 'roomId', message: 'not the room of this engine' }] };
}

/** An engine event of the contract of `room` (read back from the stream at start-up). */
export function validateEngineEvent(room: EngineRoom, input: unknown): Checked<AnyEngineEvent> {
  if (room.mode === 'SINGLE_OPERATOR') return validate(singleEngineEventSchema, input);
  return sameRoom(room, validate(roomEngineEventSchema, input), (event) => event.roomId);
}

/** The public state of the round, in the contract of `room`. */
export function validatePublicRoundSnapshot(room: EngineRoom, input: unknown): Checked<AnyPublicRoundSnapshot> {
  if (room.mode === 'SINGLE_OPERATOR') return validate(singlePublicRoundSnapshotSchema, input);
  return sameRoom(room, validate(roomPublicRoundSnapshotSchema, input), (snapshot) => snapshot.roomId);
}

/** The configuration the bets service published for the engine (key `names.config`). */
export function validateConfigSnapshot(room: EngineRoom, input: unknown): Checked<ConfigSnapshotView> {
  if (room.mode === 'SINGLE_OPERATOR') return validate(gameConfigSnapshotSchema, input);
  return sameRoom(room, validate(roomGameConfigSnapshotSchema, input), (snapshot) => snapshot.roomId);
}

/** An entry of the bets stream of `room`. */
export function validateBetsEvent(room: EngineRoom, input: unknown): Checked<AnyBetsEvent> {
  if (room.mode === 'SINGLE_OPERATOR') return validate(singleBetsEventSchema, input);
  return sameRoom(room, validate(roomBetsEventSchema, input), (event) => event.roomId);
}

/** An entry of the commands stream of `room`. */
export function validateEngineCommand(room: EngineRoom, input: unknown): Checked<AnyEngineCommand> {
  if (room.mode === 'SINGLE_OPERATOR') return validate(singleEngineCommandSchema, input);
  return sameRoom(room, validate(roomEngineCommandSchema, input), (command) => command.roomId);
}

/** A broadcast envelope of the contract of `room`. */
export function validateBroadcast(room: EngineRoom, input: unknown): Checked<AnyBroadcastEnvelope> {
  if (room.mode === 'SINGLE_OPERATOR') return validate(singleBroadcastSchema, input);
  if (!isRecord(input) || Object.keys(input).some((key) => key !== 'audience' && key !== 'message')) {
    return { ok: false, error: [{ path: '', message: 'an envelope holds an audience and a message' }] };
  }
  const audience = validate(roomBroadcastAudienceSchema, input['audience']);
  if (!audience.ok) {
    return { ok: false, error: audience.error.map((issue) => ({ ...issue, path: issue.path === '' ? 'audience' : `audience.${issue.path}` })) };
  }
  const message = validateRoomEngineMessage(input['message']);
  if (!message.ok) {
    return { ok: false, error: message.error.map((issue) => ({ ...issue, path: issue.path === '' ? 'message' : `message.${issue.path}` })) };
  }
  return { ok: true, value: { audience: audience.value, message: message.value } };
}

/** The state of the room; only in the contract of a room. */
export function validatePlayState(room: EngineRoom, input: unknown): Checked<RoomPlayState> {
  if (room.mode === 'SINGLE_OPERATOR') {
    return { ok: false, error: [{ path: '', message: 'no play state in the single-operator contract' }] };
  }
  return sameRoom(room, validate(roomPlayStateSchema, input), (state) => state.roomId);
}

/**
 * The public part of the configuration a round publishes (D-046): the whole public game
 * configuration in the single-operator contract, the growth rate only for a room (the limits
 * are each operator's, sent by the gateway). The ONLY way the engine builds one.
 */
export function publicConfigOf(room: EngineRoom, config: RoundConfig): AnyPublicConfig {
  if (room.mode === 'ROOM') {
    return toRoomPublicConfig(config);
  }
  // Single-operator contract: the configuration received is the whole `GameConfig`, checked
  // by `gameConfigSnapshotSchema` when it arrived (`validateConfigSnapshot`) and again with
  // every output (`assertValidOutput`), which refuses a public configuration without its limits.
  return toPublicGameConfig(config as GameConfig);
}

/**
 * The event of a room built from the event of the machine (J6-K1): `roomId`, and for a cashout
 * decision the operator of the bet (D-101). Checked against `@shivala/protocol/multi-operator`
 * before it leaves (`assertValidOutput`).
 */
export function toRoomEvent(event: SingleEngineEvent, roomId: RoomId, operatorId: string | null): RoomEngineEvent {
  if (event.type === 'engine.cashout_decided') {
    if (operatorId === null) {
      throw new RangeError('a cashout decision of a room names the operator of the bet');
    }
    return { ...event, roomId, operatorId };
  }
  return { ...event, roomId };
}
