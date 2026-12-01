import {
  chainCursorSchema,
  engineEpochSchema,
  engineEventCursorSchema,
  engineEventSchema,
  gameConfigSnapshotSchema,
  REDIS_KEYS,
  REDIS_STREAMS,
  validate,
} from '@shivala/protocol';
import type { ChainCursor, GameConfigSnapshot } from '@shivala/protocol';
import type { Redis } from 'ioredis';

import type { InterruptedRound } from '../interrupted-round.js';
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
}

export interface StartupPosition {
  readonly engineEpoch: number;
  /** `seq` of the last event written; the engine continues at `lastEventSeq + 1` (D-058). */
  readonly lastEventSeq: number;
  /** Index of the next seed to use: the chain cursor plus one, or 0 for a chain never used. */
  readonly nextChainIndex: number;
  readonly initialConfig: GameConfigSnapshot;
  /**
   * The round the previous engine left unfinished, which this engine takes over before it
   * opens a round of its own (J3-K1, D-086 point 3); `null` when no round is in progress.
   * Public facts only.
   */
  readonly interruptedRound: InterruptedRound | null;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** The rule, without input/output. Throws `EngineStartupError`. */
export function resolveStartupPosition(engineEpoch: number, raw: RawStartupState): StartupPosition {
  if (!validate(engineEpochSchema, engineEpoch).ok) {
    throw new EngineStartupError('INVALID_ENGINE_EPOCH', 'engineEpoch must be an integer >= 1');
  }

  // Configuration (D-030): without a valid snapshot the engine does not start.
  if (raw.gameConfig === null) {
    throw new EngineStartupError('GAME_CONFIG_MISSING', 'no game configuration in Redis: the bets service publishes it');
  }
  const config = validate(gameConfigSnapshotSchema, parseJson(raw.gameConfig));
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
    const last = validate(engineEventSchema, parseJson(raw.lastEventPayload));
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
  const interruptedRound = resolveInterruptedRound(raw.lastRoundTail, raw.roundSnapshot, chainCursor);

  return { engineEpoch, lastEventSeq, nextChainIndex, initialConfig: config.value, interruptedRound };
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
export async function readStartupPosition(redis: Redis, engineEpoch: number): Promise<StartupPosition> {
  const [gameConfig, eventCursor, chainCursor, eventStreamLength, lastEntry, roundSnapshot, lastRoundTail] = await Promise.all([
    redis.get(REDIS_KEYS.gameConfig),
    redis.get(REDIS_KEYS.engineEventCursor),
    redis.get(REDIS_KEYS.chainCursor),
    redis.xlen(REDIS_STREAMS.engineEvents),
    redis.xrevrange(REDIS_STREAMS.engineEvents, '+', '-', 'COUNT', 1),
    redis.get(REDIS_KEYS.roundSnapshot),
    readLastRoundTail(redis),
  ]);
  return resolveStartupPosition(engineEpoch, {
    gameConfig,
    eventCursor,
    chainCursor,
    eventStreamLength,
    lastEventPayload: lastPayloadOf(lastEntry),
    roundSnapshot,
    lastRoundTail,
  });
}

/** Takes the supplied epoch (it must be strictly above the one Redis holds), then reads the position. */
export async function takeEpochAndReadPosition(redis: Redis, engineEpoch: number): Promise<StartupPosition> {
  if (!validate(engineEpochSchema, engineEpoch).ok) {
    throw new EngineStartupError('INVALID_ENGINE_EPOCH', 'engineEpoch must be an integer >= 1');
  }
  const claim = await claimEngineEpoch(redis, engineEpoch);
  if (claim !== 'OK') {
    throw new EngineStartupError(claim, 'the epoch of an engine that starts must be above the epoch Redis holds (D-059)');
  }
  return readStartupPosition(redis, engineEpoch);
}
