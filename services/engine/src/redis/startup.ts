import { chainCursorSchema, engineEpochSchema, engineEventCursorSchema, validate } from '@shivala/protocol';
import type { ChainCursor } from '@shivala/protocol';
import type { Redis } from 'ioredis';

import type { InterruptedRound } from '../interrupted-round.js';
import { SINGLE_OPERATOR_ROOM, validateConfigSnapshot, validateEngineEvent, validatePlayState, validatePublicRoundSnapshot } from '../room.js';
import type { ConfigSnapshotView, EngineRoom, RoomPlayState } from '../room.js';
import { EngineStartupError } from '../seed-source.js';
import { readLastRoundTail, resolveInterruptedRound } from './recovery.js';
import { claimEngineEpoch, STREAM_PAYLOAD_FIELD } from './scripts.js';

/**
 * Where an engine that starts stands (PLAN J2-K3; D-030, D-058, D-059): the configuration it
 * received, the number of the last event written, and the next seed of the chain. Everything
 * comes from Redis: the engine reads no database (D-030).
 *
 * "Rather stop than guess": every inconsistency is an `EngineStartupError` with a stable code,
 * and the engine does not start. The procedure for a person is J5-K1 (`RUNBOOK.md`).
 *
 * ROOM (J6-K1). Names and schemas are those of the engine's room (`room.ts`): the global
 * configuration and names by default; for the engine of a room, the configuration of the room
 * (`roomRedisKeys(roomId).roomConfig`) and its state, open or paused (`playState`).
 */

/** What is read from Redis, as raw as it comes. */
export interface RawStartupState {
  readonly gameConfig: string | null;
  readonly eventCursor: string | null;
  readonly chainCursor: string | null;
  /** Number of entries in `REDIS_STREAMS.engineEvents`. */
  readonly eventStreamLength: number;
  /** Payload of the last entry of `REDIS_STREAMS.engineEvents`, or `null` when it is empty. */
  readonly lastEventPayload: string | null;
  /** Content of `REDIS_KEYS.roundSnapshot`, or `null`. */
  readonly roundSnapshot: string | null;
  /** End of `REDIS_STREAMS.engineEvents`, most recent first: what `readLastRoundTail` returns. */
  readonly lastRoundTail: readonly string[];
  /** Content of the state of the room (engine of a room only), or `null` / absent. */
  readonly playState?: string | null;
}

export interface StartupPosition {
  readonly engineEpoch: number;
  /** `seq` of the last event written; the engine continues at `lastEventSeq + 1` (D-058). */
  readonly lastEventSeq: number;
  /** Index of the next seed to use: the chain cursor plus one, or 0 for a chain never used. */
  readonly nextChainIndex: number;
  readonly initialConfig: ConfigSnapshotView;
  /**
   * The round the previous engine left unfinished, which this engine takes over before it
   * opens a round of its own (J3-K1, D-086 point 3); `null` when no round is in progress.
   * Public facts only.
   */
  readonly interruptedRound: InterruptedRound | null;
  /**
   * Fingerprint published for the last round opened (the one the chain cursor names), read from
   * the public state; `null` or absent when no round was ever opened. The engine that starts
   * checks its seed chain against it (`SEED_CHAIN_MISMATCH`): a chain that is not the one in
   * use would break the sequence of fingerprints without anybody noticing (J3-K2).
   */
  readonly lastRoundSeedHash?: string | null;
  /**
   * State of the room the previous engine left (J6-K1): a room paused stays paused, a pause
   * requested is honoured at the end of the round taken over. `null` or absent: never written
   * (the room is open), or the single-operator contract.
   */
  readonly playState?: RoomPlayState | null;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** The rule, without input/output. Throws `EngineStartupError`. */
export function resolveStartupPosition(engineEpoch: number, raw: RawStartupState, room: EngineRoom = SINGLE_OPERATOR_ROOM): StartupPosition {
  if (!validate(engineEpochSchema, engineEpoch).ok) {
    throw new EngineStartupError('INVALID_ENGINE_EPOCH', 'engineEpoch must be an integer >= 1');
  }

  // Configuration (D-030): without a valid snapshot the engine does not start.
  if (raw.gameConfig === null) {
    throw new EngineStartupError('GAME_CONFIG_MISSING', 'no game configuration in Redis: the bets service publishes it');
  }
  const config = validateConfigSnapshot(room, parseJson(raw.gameConfig));
  if (!config.ok) {
    throw new EngineStartupError('GAME_CONFIG_INVALID', `fields: ${config.error.map((issue) => issue.path).join(', ')}`);
  }
  const watermark = config.value.chainWatermark;

  // Cursor of the events (D-058): absent while rounds exist, the engine does not start.
  let lastEventSeq = 0;
  if (raw.eventCursor === null) {
    if (raw.eventStreamLength > 0 || raw.chainCursor !== null || watermark !== null) {
      throw new EngineStartupError('EVENT_CURSOR_MISSING', 'rounds exist but the cursor of the engine events is absent');
    }
  } else {
    const cursor = validate(engineEventCursorSchema, parseJson(raw.eventCursor));
    if (!cursor.ok) {
      throw new EngineStartupError('EVENT_CURSOR_INVALID', 'the cursor of the engine events does not match its schema');
    }
    if (cursor.value.engineEpoch >= engineEpoch) {
      throw new EngineStartupError('EVENT_CURSOR_FROM_NEWER_EPOCH', 'the last event was written under an epoch that is not below this one');
    }
    lastEventSeq = cursor.value.lastSeq;
  }
  // The stream and its cursor advance together: if they disagree, Redis lost or regained data.
  if (raw.lastEventPayload !== null) {
    const last = validateEngineEvent(room, parseJson(raw.lastEventPayload));
    if (!last.ok || last.value.seq !== lastEventSeq) {
      throw new EngineStartupError('EVENT_CURSOR_STREAM_MISMATCH', 'the last event of the stream is not the one the cursor names');
    }
  }

  // Position in the chain (D-030): an index is never used twice.
  let nextChainIndex = 0;
  let chainCursor: ChainCursor | null = null;
  if (raw.chainCursor === null) {
    if (watermark !== null || lastEventSeq > 0) {
      throw new EngineStartupError('CHAIN_CURSOR_MISSING', 'rounds exist but the chain cursor is absent');
    }
  } else {
    const cursor = validate(chainCursorSchema, parseJson(raw.chainCursor));
    if (!cursor.ok) {
      throw new EngineStartupError('CHAIN_CURSOR_INVALID', 'the chain cursor does not match its schema');
    }
    if (watermark !== null && cursor.value.chainIndex < watermark) {
      throw new EngineStartupError('CHAIN_CURSOR_BEHIND_WATERMARK', 'the chain cursor is below the highest chain index the bets service recorded');
    }
    nextChainIndex = cursor.value.chainIndex + 1;
    chainCursor = cursor.value;
  }

  // The round the previous engine left unfinished (J3-K1): read from its events, and checked
  // against the public state and the chain cursor it wrote in the same batches.
  const interruptedRound = resolveInterruptedRound(raw.lastRoundTail, raw.roundSnapshot, chainCursor, room);

  // The fingerprint of the last round opened: what the seed chain of this engine must reproduce.
  let lastRoundSeedHash: string | null = null;
  if (chainCursor !== null && raw.roundSnapshot !== null) {
    const snapshot = validatePublicRoundSnapshot(room, parseJson(raw.roundSnapshot));
    if (snapshot.ok && snapshot.value.roundId === chainCursor.roundId) {
      lastRoundSeedHash = snapshot.value.seedHash;
    }
  }

  // The state of the room (J6-K1): never guessed — unreadable, the engine does not start.
  let playState: RoomPlayState | null = null;
  if (room.mode === 'ROOM' && raw.playState !== undefined && raw.playState !== null) {
    const state = validatePlayState(room, parseJson(raw.playState));
    if (!state.ok) {
      throw new EngineStartupError('PLAY_STATE_INVALID', 'the state of the room does not match its schema or names another room');
    }
    playState = state.value;
  }

  const position = { engineEpoch, lastEventSeq, nextChainIndex, initialConfig: config.value, interruptedRound, lastRoundSeedHash };
  return room.mode === 'ROOM' ? { ...position, playState } : position;
}

function lastPayloadOf(reply: unknown): string | null {
  if (!Array.isArray(reply)) return null;
  const [entry]: unknown[] = reply;
  if (!Array.isArray(entry)) return null;
  const [, fields]: unknown[] = entry;
  if (!Array.isArray(fields)) return null;
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const value: unknown = fields[i + 1];
    if (fields[i] === STREAM_PAYLOAD_FIELD && typeof value === 'string') return value;
  }
  // An entry without a payload is not an engine event: the comparison with the cursor fails.
  return '';
}

/**
 * Reads the position of an engine whose epoch is ALREADY the one Redis holds: taken just
 * before by `claimEngineEpoch` (epoch supplied) or with the active lock (`active-lock.ts`).
 * The order matters: once the epoch is taken, no engine of a lower epoch can write any more,
 * so what is read here cannot move underneath — the round found unfinished is interrupted for
 * good, and nobody else can be playing it.
 */
export async function readStartupPosition(redis: Redis, engineEpoch: number, room: EngineRoom = SINGLE_OPERATOR_ROOM): Promise<StartupPosition> {
  return resolveStartupPosition(engineEpoch, await readRawStartupState(redis, room), room);
}

async function readRawStartupState(redis: Redis, room: EngineRoom): Promise<RawStartupState> {
  const { names } = room;
  const [gameConfig, eventCursor, chainCursor, eventStreamLength, lastEntry, roundSnapshot, lastRoundTail, playState] = await Promise.all([
    redis.get(names.config),
    redis.get(names.engineEventCursor),
    redis.get(names.chainCursor),
    redis.xlen(names.engineEvents),
    redis.xrevrange(names.engineEvents, '+', '-', 'COUNT', 1),
    redis.get(names.roundSnapshot),
    readLastRoundTail(redis, names),
    names.playState === null ? Promise.resolve(null) : redis.get(names.playState),
  ]);
  return { gameConfig, eventCursor, chainCursor, eventStreamLength, lastEventPayload: lastPayloadOf(lastEntry), roundSnapshot, lastRoundTail, playState };
}

/**
 * `STILL`: nothing was written to the engine events while the position was read, so what was
 * read is one consistent view, and `position` is where an engine that took the NEXT epoch now
 * would start. `MOVING`: an engine wrote meanwhile; what was read proves nothing either way.
 */
export type StartupProbe = { readonly status: 'STILL'; readonly position: StartupPosition } | { readonly status: 'MOVING' };

/**
 * DRY RUN of the start-up, READ-ONLY (D-094 point 5, K-2): everything `readStartupPosition`
 * will check once the epoch is taken, checked BEFORE it is taken, under the epoch this engine
 * would get. A candidate that would refuse to start must not take the lock: taking it deposes
 * the engine in place, and nobody would be left to play.
 *
 * The reads are not one snapshot. The cursor of the engine events is therefore read before and
 * after them: every transition of a round advances it in the batch that writes the event, the
 * public state and the chain cursor (`scripts.ts`), and it never goes back. Unchanged, nothing
 * moved in between. Throws `EngineStartupError` when the engine would refuse to start.
 */
export async function probeStartupPosition(redis: Redis, room: EngineRoom = SINGLE_OPERATOR_ROOM): Promise<StartupProbe> {
  const { names } = room;
  const [epoch, cursorBefore] = await Promise.all([redis.get(names.engineEpoch), redis.get(names.engineEventCursor)]);
  const raw = await readRawStartupState(redis, room);
  const cursorAfter = await redis.get(names.engineEventCursor);
  if (cursorBefore !== cursorAfter || raw.eventCursor !== cursorBefore) {
    return { status: 'MOVING' };
  }
  if (epoch !== null && !/^\d{1,15}$/.test(epoch)) {
    throw new EngineStartupError('EPOCH_KEY_INVALID', 'the epoch Redis holds is not a number');
  }
  return { status: 'STILL', position: resolveStartupPosition(Number(epoch ?? '0') + 1, raw, room) };
}

/** Takes the supplied epoch (it must be strictly above the one Redis holds), then reads the position. */
export async function takeEpochAndReadPosition(redis: Redis, engineEpoch: number, room: EngineRoom = SINGLE_OPERATOR_ROOM): Promise<StartupPosition> {
  if (!validate(engineEpochSchema, engineEpoch).ok) {
    throw new EngineStartupError('INVALID_ENGINE_EPOCH', 'engineEpoch must be an integer >= 1');
  }
  const claim = await claimEngineEpoch(redis, engineEpoch, room.names);
  if (claim !== 'OK') {
    throw new EngineStartupError(claim, 'the epoch of an engine that starts must be above the epoch Redis holds (D-059)');
  }
  return readStartupPosition(redis, engineEpoch, room);
}
