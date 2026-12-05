import type { BetsEvent, BroadcastAudience, GameConfig, GameConfigSnapshot, OperatorCurrency, RoomGameConfig, RoomGameConfigSnapshot, RoomId, ServerMessage } from '@shivala/protocol';
import {
  DEFAULT_ROOM_ID,
  REDIS_KEYS,
  REDIS_PUBSUB_CHANNELS,
  REDIS_STREAMS,
  ROOM_GAME_CONFIG_KEYS,
  engineEventSchema as singleEngineEventSchema,
  gameConfigSnapshotSchema,
  protocolV8,
  roomGameConfigSnapshotSchema,
  roomIdSchema,
} from '@shivala/protocol';
import type { BroadcastAudience as RoomBroadcastAudience, RoomPlayState } from '@shivala/protocol/multi-operator';
import {
  betsEventSchema as roomBetsEventSchema,
  broadcastAudienceSchema as roomBroadcastAudienceSchema,
  engineEventSchema as roomEngineEventSchema,
  roomPlayStateSchema,
  roomPubSubChannels,
  roomRedisKeys,
  roomRedisStreams,
} from '@shivala/protocol/multi-operator';
import type { Redis } from 'ioredis';
import type pg from 'pg';
import * as v from 'valibot';

import type { GameConfigSnapshotStore } from './config-service.js';
import { PUT_SNAPSHOT_LUA } from './config-service.js';
import type { DecodedEngineEvent } from './engine-stream.js';
import type { RoomCashoutDecision } from './engine-events.js';
import type { BetsBroadcaster, BetsEventSink, BetsLogger, BroadcastRouting } from './ports.js';
import { silentLogger } from './ports.js';
import { STREAM_PAYLOAD_FIELD } from './redis-events.js';

/**
 * THE ROOM MODE OF THE BETS SERVICE (J6-M3; D-101, D-102, D-107, D-118). The engine of a room
 * (J6-K1, `ENGINE_ROOM_ID=main`) speaks the contracts of `@shivala/protocol/multi-operator` on
 * the Redis names of its room; the bets service speaks them too when it is started with the
 * same variable. Nothing of the money changes: the service keeps applying single-operator
 * events in its database; this file translates at the border, both ways.
 *
 * - Engine -> bets (`decodeRoomEngineEvent`): an event of ANOTHER room is not a message (D-078);
 *   `roomId` is dropped; `engine.cashout_decided` keeps the `operatorId` it names, cross-checked
 *   with the operator of the bet (`OPERATOR_MISMATCH`, D-060); `engine.round_opened` carries the
 *   nine keys of the ROOM, completed with the legacy operator's keys of the same version so that
 *   the round is archived whole as before (the other operators' limits are read at the opening
 *   of the round in `game_config`, `findOperatorLimitsAt`).
 * - Bets -> engine (`RoomBetsEventSink`): `roomId` on every event; the operator and currency of
 *   the bet on `bets.bet_placed`, the operator on `bets.cancel_requested`; the configuration
 *   becomes `bets.room_config_published` with the nine keys of the room (D-106).
 * - Configuration for an engine that starts (`RoomConfigSnapshotStore`): `roomRedisKeys(room).roomConfig`.
 * - Broadcast (`RoomBetsBroadcaster`): the channel of the room, protocol version 8: a player is
 *   (operator, player), the feed carries the currency of its amounts (Q-36, D-117), the
 *   announcement of an operator's limit goes to that operator's players only.
 * - Pause (`roomPlayStateReader`): the state the engine of the room publishes (D-107).
 *
 * The single-operator mode (`SINGLE_OPERATOR_BETS_ROOM`) is the default and does not change.
 */

export type BetsContractMode = 'SINGLE_OPERATOR' | 'ROOM';

/** Every Redis name the bets service reads or writes for its engine. */
export interface BetsRoomNames {
  readonly engineEvents: string;
  readonly betsEvents: string;
  /** Where the configuration for an engine that starts is kept. */
  readonly config: string;
  readonly broadcast: string;
  /** `RoomPlayState` of the room; `null` in the single-operator contract (no pause there). */
  readonly playState: string | null;
}

export interface BetsRoom {
  readonly mode: BetsContractMode;
  /** `null` in the single-operator contract. */
  readonly roomId: RoomId | null;
  readonly names: BetsRoomNames;
}

export const SINGLE_OPERATOR_BETS_ROOM: BetsRoom = Object.freeze({
  mode: 'SINGLE_OPERATOR',
  roomId: null,
  names: Object.freeze({
    engineEvents: REDIS_STREAMS.engineEvents,
    betsEvents: REDIS_STREAMS.betsEvents,
    config: REDIS_KEYS.gameConfig,
    broadcast: REDIS_PUBSUB_CHANNELS.broadcast,
    playState: null,
  }),
});

/** The room `roomId` (`main` in V1, D-102). Throws `RangeError` on a malformed identifier. */
export function betsRoom(roomId: RoomId = DEFAULT_ROOM_ID): BetsRoom {
  if (!v.is(roomIdSchema, roomId)) throw new RangeError('bets room: malformed room identifier');
  const keys = roomRedisKeys(roomId);
  const streams = roomRedisStreams(roomId);
  return Object.freeze({
    mode: 'ROOM',
    roomId,
    names: Object.freeze({
      engineEvents: streams.engineEvents,
      betsEvents: streams.betsEvents,
      config: keys.roomConfig,
      broadcast: roomPubSubChannels(roomId).broadcast,
      playState: keys.playState,
    }),
  });
}

const issuesOf = (issues: readonly v.BaseIssue<unknown>[]): string => `schema: ${issues.map((issue) => (issue.path ?? []).map((item) => String(item.key)).join('.')).join(', ')}`;

// ---------------------------------------------------------------------------
// Configuration of the room (D-106)
// ---------------------------------------------------------------------------

/** The nine keys of the room, out of the whole configuration. */
export function roomPartOf(config: GameConfig): RoomGameConfig {
  return Object.fromEntries(ROOM_GAME_CONFIG_KEYS.map((key) => [key, config[key]])) as RoomGameConfig;
}

/** The snapshot handed to the engine of a room: same version, same watermark, the keys of the room only. */
export function toRoomConfigSnapshot(roomId: RoomId, snapshot: GameConfigSnapshot): RoomGameConfigSnapshot {
  return v.parse(roomGameConfigSnapshotSchema, { roomId, configVersion: snapshot.configVersion, config: roomPartOf(snapshot.config), chainWatermark: snapshot.chainWatermark, publishedAtMs: snapshot.publishedAtMs });
}

/** `roomRedisKeys(room).roomConfig`, written like the global key: never an older version over a newer one. */
export class RoomConfigSnapshotStore implements GameConfigSnapshotStore {
  readonly #redis: Redis;
  readonly #roomId: RoomId;

  constructor(redis: Redis, roomId: RoomId) {
    this.#redis = redis;
    this.#roomId = roomId;
  }

  async put(snapshot: GameConfigSnapshot): Promise<boolean> {
    const room = toRoomConfigSnapshot(this.#roomId, v.parse(gameConfigSnapshotSchema, snapshot));
    return (await this.#redis.eval(PUT_SNAPSHOT_LUA, 1, roomRedisKeys(this.#roomId).roomConfig, JSON.stringify(room), String(room.configVersion))) === 1;
  }
}

// ---------------------------------------------------------------------------
// Bets service -> engine of the room
// ---------------------------------------------------------------------------

/** The operator of a bet and its currency, or `null` for an unknown bet. */
export type BetOwnerLookup = (betId: string) => Promise<{ readonly operatorId: string; readonly currency: OperatorCurrency } | null>;

/** Reads the owner of a bet in the database (`bets.operator_id`, `bets.currency`: immutable). */
export function betOwnerFromDatabase(db: Pick<pg.Pool, 'query'>): BetOwnerLookup {
  return async (betId) => {
    const { rows } = await db.query<{ operator_id: string; currency: OperatorCurrency }>(`SELECT operator_id, currency FROM bets WHERE id = $1`, [betId]);
    const row = rows[0];
    return row === undefined ? null : { operatorId: row.operator_id, currency: row.currency };
  };
}

/** The event of the single-operator contract, as the engine of the room `roomId` reads it. Rejects for a bet it cannot find. */
export async function toRoomBetsEvent(event: BetsEvent, roomId: RoomId, owners: BetOwnerLookup): Promise<unknown> {
  switch (event.type) {
    case 'bets.config_published':
      return { type: 'bets.room_config_published', emittedAtMs: event.emittedAtMs, roomId, snapshot: toRoomConfigSnapshot(roomId, event.snapshot) };
    case 'bets.round_closed':
      return { ...event, roomId };
    case 'bets.bet_placed':
    case 'bets.cancel_requested': {
      const owner = await owners(event.betId);
      if (owner === null) throw new Error(`room mode: the bet ${event.betId} is not recorded`);
      return event.type === 'bets.bet_placed' ? { ...event, roomId, operatorId: owner.operatorId, currency: owner.currency } : { ...event, roomId, operatorId: owner.operatorId };
    }
  }
}

/** `BetsEventSink` on the bets stream of the room, multi-operator contract. */
export class RoomBetsEventSink implements BetsEventSink {
  readonly #redis: Redis;
  readonly #roomId: RoomId;
  readonly #owners: BetOwnerLookup;

  constructor(redis: Redis, roomId: RoomId, owners: BetOwnerLookup) {
    this.#redis = redis;
    this.#roomId = roomId;
    this.#owners = owners;
  }

  async write(event: BetsEvent): Promise<void> {
    const valid = v.parse(roomBetsEventSchema, await toRoomBetsEvent(event, this.#roomId, this.#owners));
    await this.#redis.xadd(roomRedisStreams(this.#roomId).betsEvents, '*', STREAM_PAYLOAD_FIELD, JSON.stringify(valid));
  }
}

// ---------------------------------------------------------------------------
// Engine of the room -> bets service
// ---------------------------------------------------------------------------

/**
 * The decoding of the events of the engine of the room `roomId` (for `RedisEngineEventReader`).
 * `wholeConfigOf(version)`: the sixteen keys of the configuration of that version as this
 * process published it (`GameConfigService.configOfVersion`), or else the last one it
 * published; `null` before the first publication.
 */
export function decodeRoomEngineEvent(roomId: RoomId, wholeConfigOf: (configVersion: number) => GameConfig | null): (payload: unknown) => DecodedEngineEvent {
  return (payload) => {
    const parsed = v.safeParse(roomEngineEventSchema, payload);
    if (!parsed.success) return { ok: false, problem: issuesOf(parsed.issues) };
    const { roomId: eventRoom, ...event } = parsed.output;
    if (eventRoom !== roomId) return { ok: false, problem: 'roomId: an event of another room' };
    let candidate: unknown = event;
    let operatorId: string | undefined;
    if (event.type === 'engine.round_opened') {
      const whole = wholeConfigOf(event.configVersion);
      if (whole === null) return { ok: false, problem: 'config: no configuration published by this service yet' };
      candidate = { ...event, config: { ...whole, ...event.config } };
    } else if (event.type === 'engine.cashout_decided') {
      const { operatorId: owner, ...decision } = event;
      operatorId = owner;
      candidate = decision;
    }
    const single = v.safeParse(singleEngineEventSchema, candidate);
    if (!single.success) return { ok: false, problem: issuesOf(single.issues) };
    if (operatorId !== undefined && single.output.type === 'engine.cashout_decided') {
      const decision: RoomCashoutDecision = { ...single.output, operatorId };
      return { ok: true, event: decision };
    }
    return { ok: true, event: single.output };
  };
}

// ---------------------------------------------------------------------------
// Broadcast of the room (protocol version 8)
// ---------------------------------------------------------------------------

/** The envelope of the room for a message of the service, or why it cannot be sent (field names only). */
export function toRoomEnvelope(audience: BroadcastAudience, message: ServerMessage, routing: BroadcastRouting | undefined): { readonly audience: RoomBroadcastAudience; readonly message: protocolV8.ServerMessage } | { readonly invalid: string } {
  let roomAudience: RoomBroadcastAudience;
  if (audience.kind === 'PLAYER') {
    if (routing === undefined) return { invalid: 'audience.operatorId' };
    roomAudience = { kind: 'PLAYER', operatorId: routing.operatorId, playerId: audience.playerId };
  } else if (message.type === 'parameters.announced' && routing !== undefined) {
    // A limit of one operator: its players only.
    roomAudience = { kind: 'OPERATOR', operatorId: routing.operatorId };
  } else {
    roomAudience = { kind: 'ALL' };
  }
  let candidate: unknown = message;
  if (message.type === 'feed.bet' || message.type === 'feed.cashout') {
    if (routing === undefined) return { invalid: 'message.currency' };
    candidate = { ...message, currency: routing.currency };
  }
  const parsed = protocolV8.parseServerMessage(candidate);
  if (!parsed.ok) return { invalid: parsed.error.issues.map((issue) => issue.path).join(',') || 'message' };
  if (!v.is(roomBroadcastAudienceSchema, roomAudience)) return { invalid: 'audience' };
  return { audience: roomAudience, message: parsed.value };
}

/** `BetsBroadcaster` on the broadcast channel of the room. Best effort, never throws (D-014). */
export class RoomBetsBroadcaster implements BetsBroadcaster {
  readonly #redis: Redis;
  readonly #channel: string;
  readonly #logger: BetsLogger;

  constructor(redis: Redis, roomId: RoomId, options: { readonly channel?: string; readonly logger?: BetsLogger } = {}) {
    this.#redis = redis;
    this.#channel = options.channel ?? roomPubSubChannels(roomId).broadcast;
    this.#logger = options.logger ?? silentLogger;
  }

  publish(audience: BroadcastAudience, message: ServerMessage, routing?: BroadcastRouting): void {
    const envelope = toRoomEnvelope(audience, message, routing);
    if ('invalid' in envelope) {
      this.#logger.error('broadcast_message_invalid', { type: message.type, fields: envelope.invalid, room: true });
      return;
    }
    this.#redis.publish(this.#channel, JSON.stringify(envelope)).catch((error: unknown) => {
      this.#logger.warn('broadcast_failed', { error: error instanceof Error ? error.name : 'unknown' });
    });
  }
}

// ---------------------------------------------------------------------------
// Pause of the room (D-107)
// ---------------------------------------------------------------------------

/**
 * The state of the room as its engine publishes it (`roomRedisKeys(room).playState`): absent
 * means never written, the room is open; an unreadable state is treated as `PAUSED` — no bet is
 * taken on a state nobody can read.
 */
export function roomPlayStateReader(redis: Pick<Redis, 'get'>, roomId: RoomId, logger: BetsLogger = silentLogger): () => Promise<RoomPlayState['state']> {
  const key = roomRedisKeys(roomId).playState;
  return async () => {
    const raw = await redis.get(key);
    if (raw === null) return 'OPEN';
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      json = null;
    }
    const parsed = v.safeParse(roomPlayStateSchema, json);
    if (parsed.success && parsed.output.roomId === roomId) return parsed.output.state;
    logger.error('room_play_state_unreadable', { roomId });
    return 'PAUSED';
  };
}
