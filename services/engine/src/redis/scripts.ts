import { createHash } from 'node:crypto';

import { BETS_CONSUMER_GROUP, ENGINE_CONSUMER_GROUP, ENGINE_CONSUMER_NAME, STREAM_PAYLOAD_FIELD } from '@shivala/protocol';
import type { Redis } from 'ioredis';

import type { AnyEngineOutput } from '../output.js';
import { SINGLE_OPERATOR_ROOM } from '../room.js';
import type { EngineRedisNames } from '../room.js';

/**
 * The two Lua scripts through which the engine writes to Redis (PLAN J2-K3; D-058, D-059).
 *
 * EVERY write of the engine goes through `ENGINE_WRITE_SCRIPT`, and through nothing else: the
 * durable events, the cursor of the events, the chain cursor, the public state of the round,
 * the broadcast messages, the state of the room (J6-K1) and the acknowledgement of the inputs.
 * A Redis script runs alone on
 * the server: nothing can happen between its check of the epoch and its writes. An engine
 * whose epoch is no longer the one held by `REDIS_KEYS.engineEpoch` therefore writes NOTHING,
 * whatever it believes about itself (D-059, E-3; EC-32).
 *
 * No key written here ever receives a time to live, and nothing written here is derived from
 * anything but what the state machine has already let out (SPEC §3).
 *
 * NAMES (J6-K1). Every name comes from the `EngineRedisNames` of the engine's room (`room.ts`):
 * the global names of the single-operator contract by default, `shivala:room:<roomId>:…` for
 * the engine of a room. The scripts are the same for both.
 */

/**
 * Field of a stream entry that holds the message, consumer group and consumer name of the
 * engine: constants of the contract (`@shivala/protocol`, D-078), re-exported for this workspace.
 */
export { ENGINE_CONSUMER_GROUP, ENGINE_CONSUMER_NAME, STREAM_PAYLOAD_FIELD };

/** The streams the engine reads, by the code that names them in an acknowledgement. */
export type InputStreamCode = 'BETS' | 'COMMANDS';

/** The input streams of an engine whose Redis names are `names`. */
export function inputStreamsOf(names: EngineRedisNames): Readonly<Record<InputStreamCode, string>> {
  return { BETS: names.betsEvents, COMMANDS: names.engineCommands };
}

/** The input streams of the single-operator contract (the default). */
export const INPUT_STREAMS = inputStreamsOf(SINGLE_OPERATOR_ROOM.names);

/** One elementary write of the engine. A batch of them is applied entirely or not at all. */
export type WriteOp =
  | { readonly kind: 'EVENT'; readonly seq: number; readonly json: string }
  | { readonly kind: 'CHAIN_CURSOR'; readonly chainIndex: number; readonly json: string }
  | { readonly kind: 'SNAPSHOT'; readonly json: string }
  | { readonly kind: 'BROADCAST'; readonly json: string }
  /** The state of the room (engine of a room only). */
  | { readonly kind: 'PLAY_STATE'; readonly json: string }
  | { readonly kind: 'ACK'; readonly stream: InputStreamCode; readonly id: string };

/** Why a batch was refused. Nothing of a refused batch is written. */
export type WriteRejection =
  /** `REDIS_KEYS.engineEpoch` no longer holds the epoch of this engine: it is deposed. */
  | 'STALE_EPOCH'
  /** The cursor of the events is not at `seq - 1`: another writer appended, or Redis went back. */
  | 'SEQ_MISMATCH'
  /** The chain index is not above the one already written: a seed would be used twice (D-030). */
  | 'CHAIN_INDEX_NOT_INCREASING'
  | 'BAD_BATCH';

export type WriteResult = { readonly ok: true; readonly lastSeq: number } | { readonly ok: false; readonly rejection: WriteRejection };

/**
 * The keys of `ENGINE_WRITE_SCRIPT`, in its order. The eighth, the state of the room, exists for
 * the engine of a room only: without it a `PLAY_STATE` operation is refused (`BAD_BATCH`).
 *
 * KEYS ONLY: the broadcast channel is not a key and goes in ARGV (J6-K2). Redis checks the key
 * rights of an account on every name declared as a key of a script: declared there, the channel
 * would demand a key right on a name that is no key, outside the rights of D-091 and D-125.
 */
export function writeKeysOf(names: EngineRedisNames): readonly string[] {
  const keys = [names.engineEpoch, names.engineEventCursor, names.engineEvents, names.chainCursor, names.roundSnapshot, names.betsEvents, names.engineCommands];
  return names.playState === null ? keys : [...keys, names.playState];
}

/**
 * KEYS: see `writeKeysOf`. ARGV: epoch, payload field, consumer group, broadcast channel, then the operations,
 * flattened: `E seq json` | `C chainIndex json` | `S json` | `B json` | `P json` |
 * `A streamKeyIndex id`.
 *
 * First pass: the epoch, then every condition of the batch (contiguous `seq` from the cursor,
 * chain index strictly increasing). Second pass: the writes, in the order of the batch. The
 * cursor of the events advances with each append, so the stream and its cursor never disagree.
 */
export const ENGINE_WRITE_SCRIPT = `
local epoch = ARGV[1]
if redis.call('GET', KEYS[1]) ~= epoch then
  return {'STALE_EPOCH'}
end
local field = ARGV[2]
local group = ARGV[3]
local channel = ARGV[4]
local n = #ARGV

local lastSeq = 0
local cursorRaw = redis.call('GET', KEYS[2])
if cursorRaw then
  lastSeq = tonumber(cjson.decode(cursorRaw)['lastSeq'])
end
local chainIndex = -1
local chainRaw = redis.call('GET', KEYS[4])
if chainRaw then
  chainIndex = tonumber(cjson.decode(chainRaw)['chainIndex'])
end

local i = 5
local nextSeq = lastSeq
local nextChain = chainIndex
while i <= n do
  local kind = ARGV[i]
  if kind == 'E' then
    nextSeq = nextSeq + 1
    if tonumber(ARGV[i + 1]) ~= nextSeq then
      return {'SEQ_MISMATCH'}
    end
    i = i + 3
  elseif kind == 'C' then
    local index = tonumber(ARGV[i + 1])
    if index == nil or index <= nextChain then
      return {'CHAIN_INDEX_NOT_INCREASING'}
    end
    nextChain = index
    i = i + 3
  elseif kind == 'S' or kind == 'B' then
    i = i + 2
  elseif kind == 'P' then
    if #KEYS < 8 then
      return {'BAD_BATCH'}
    end
    i = i + 2
  elseif kind == 'A' then
    local key = tonumber(ARGV[i + 1])
    if key ~= 6 and key ~= 7 then
      return {'BAD_BATCH'}
    end
    i = i + 3
  else
    return {'BAD_BATCH'}
  end
end
if i ~= n + 1 then
  return {'BAD_BATCH'}
end

i = 5
while i <= n do
  local kind = ARGV[i]
  if kind == 'E' then
    redis.call('XADD', KEYS[3], '*', field, ARGV[i + 2])
    redis.call('SET', KEYS[2], '{"engineEpoch":' .. epoch .. ',"lastSeq":' .. ARGV[i + 1] .. '}')
    lastSeq = tonumber(ARGV[i + 1])
    i = i + 3
  elseif kind == 'C' then
    redis.call('SET', KEYS[4], ARGV[i + 2])
    i = i + 3
  elseif kind == 'S' then
    redis.call('SET', KEYS[5], ARGV[i + 1])
    i = i + 2
  elseif kind == 'B' then
    redis.call('PUBLISH', channel, ARGV[i + 1])
    i = i + 2
  elseif kind == 'P' then
    redis.call('SET', KEYS[8], ARGV[i + 1])
    i = i + 2
  else
    redis.call('XACK', KEYS[tonumber(ARGV[i + 1])], group, ARGV[i + 2])
    i = i + 3
  end
end
return {'OK', string.format('%d', lastSeq)}
`;

/**
 * Takes an epoch for an engine that starts (D-059, E-1). The epoch must be STRICTLY above the
 * one Redis holds: an epoch is taken once, by one engine, and taking it deposes every engine
 * that wrote under a lower one. In J2 the epoch is supplied at start-up; J3-K1 replaces the
 * supplied number by an increment under the active lock, with no change for the writes.
 *
 * The same script creates the consumer groups the engine reads through (and, if it does not
 * exist yet, the group of the bets service on the engine events, from the first event: a group
 * created later at `$` would miss every event written before it).
 *
 * KEYS: epoch, bets events, engine commands, engine events. ARGV: epoch, engine group, bets group.
 */
export const CLAIM_EPOCH_SCRIPT = `
local current = redis.call('GET', KEYS[1])
local wanted = tonumber(ARGV[1])
if current then
  local held = tonumber(current)
  if held == nil then
    return 'EPOCH_KEY_INVALID'
  end
  if held >= wanted then
    return 'EPOCH_NOT_NEWER'
  end
end
redis.call('SET', KEYS[1], ARGV[1])
local function ensureGroup(stream, group)
  local reply = redis.pcall('XGROUP', 'CREATE', stream, group, '0', 'MKSTREAM')
  if type(reply) == 'table' and reply['err'] and not string.find(reply['err'], 'BUSYGROUP', 1, true) then
    return redis.error_reply(reply['err'])
  end
  return false
end
local failure = ensureGroup(KEYS[2], ARGV[2]) or ensureGroup(KEYS[3], ARGV[2]) or ensureGroup(KEYS[4], ARGV[3])
if failure then
  return failure
end
return 'OK'
`;

export type EpochClaim = 'OK' | 'EPOCH_NOT_NEWER' | 'EPOCH_KEY_INVALID';

/** The operation that carries an output of the state machine. */
export function writeOpOf(output: AnyEngineOutput): WriteOp {
  switch (output.kind) {
    case 'EVENT':
      return { kind: 'EVENT', seq: output.event.seq, json: JSON.stringify(output.event) };
    case 'CHAIN_CURSOR':
      return { kind: 'CHAIN_CURSOR', chainIndex: output.cursor.chainIndex, json: JSON.stringify(output.cursor) };
    case 'SNAPSHOT':
      return { kind: 'SNAPSHOT', json: JSON.stringify(output.snapshot) };
    case 'BROADCAST':
      return { kind: 'BROADCAST', json: JSON.stringify(output.envelope) };
    case 'PLAY_STATE':
      return { kind: 'PLAY_STATE', json: JSON.stringify(output.playState) };
    default: {
      const unreachable: never = output;
      throw new Error(`unknown output kind: ${String(unreachable)}`);
    }
  }
}

/** Index, in `writeKeysOf` (1-based, as Lua counts), of the stream an acknowledgement names. */
const ACK_KEY_INDEX: Record<InputStreamCode, number> = { BETS: 6, COMMANDS: 7 };

/** Arguments of `ENGINE_WRITE_SCRIPT` for a batch written under `engineEpoch`. */
export function encodeWriteBatch(engineEpoch: number, ops: readonly WriteOp[], broadcastChannel: string = SINGLE_OPERATOR_ROOM.names.broadcast): string[] {
  const argv: string[] = [String(engineEpoch), STREAM_PAYLOAD_FIELD, ENGINE_CONSUMER_GROUP, broadcastChannel];
  for (const op of ops) {
    switch (op.kind) {
      case 'EVENT':
        argv.push('E', String(op.seq), op.json);
        break;
      case 'CHAIN_CURSOR':
        argv.push('C', String(op.chainIndex), op.json);
        break;
      case 'SNAPSHOT':
        argv.push('S', op.json);
        break;
      case 'BROADCAST':
        argv.push('B', op.json);
        break;
      case 'PLAY_STATE':
        argv.push('P', op.json);
        break;
      case 'ACK':
        argv.push('A', String(ACK_KEY_INDEX[op.stream]), op.id);
        break;
      default: {
        const unreachable: never = op;
        throw new Error(`unknown write operation: ${String(unreachable)}`);
      }
    }
  }
  return argv;
}

const REJECTIONS: readonly WriteRejection[] = ['STALE_EPOCH', 'SEQ_MISMATCH', 'CHAIN_INDEX_NOT_INCREASING', 'BAD_BATCH'];

/** Reads the reply of `ENGINE_WRITE_SCRIPT`. A reply that is not understood is not a success. */
export function decodeWriteReply(reply: unknown): WriteResult {
  if (Array.isArray(reply)) {
    const [status, detail]: unknown[] = reply;
    if (status === 'OK' && typeof detail === 'string' && /^\d+$/.test(detail)) {
      return { ok: true, lastSeq: Number(detail) };
    }
    const rejection = REJECTIONS.find((candidate) => candidate === status);
    if (rejection !== undefined) {
      return { ok: false, rejection };
    }
  }
  return { ok: false, rejection: 'BAD_BATCH' };
}

function sha1(script: string): string {
  return createHash('sha1').update(script).digest('hex');
}

const ENGINE_WRITE_SHA = sha1(ENGINE_WRITE_SCRIPT);

async function runScript(redis: Redis, script: string, sha: string, keys: readonly string[], argv: readonly string[]): Promise<unknown> {
  try {
    return await redis.evalsha(sha, keys.length, ...keys, ...argv);
  } catch (error) {
    // The server does not know the script yet (first call, or its script cache was emptied).
    if (error instanceof Error && error.message.startsWith('NOSCRIPT')) {
      return redis.eval(script, keys.length, ...keys, ...argv);
    }
    throw error;
  }
}

/** Applies a batch atomically, under the condition of the epoch, on the names of the engine's room. */
export async function runEngineWrite(redis: Redis, engineEpoch: number, ops: readonly WriteOp[], names: EngineRedisNames = SINGLE_OPERATOR_ROOM.names): Promise<WriteResult> {
  return decodeWriteReply(await runScript(redis, ENGINE_WRITE_SCRIPT, ENGINE_WRITE_SHA, writeKeysOf(names), encodeWriteBatch(engineEpoch, ops, names.broadcast)));
}

/** Takes `engineEpoch` if it is strictly above the epoch Redis holds; creates the consumer groups. */
export async function claimEngineEpoch(redis: Redis, engineEpoch: number, names: EngineRedisNames = SINGLE_OPERATOR_ROOM.names): Promise<EpochClaim> {
  const reply = await redis.eval(
    CLAIM_EPOCH_SCRIPT,
    4,
    names.engineEpoch,
    names.betsEvents,
    names.engineCommands,
    names.engineEvents,
    String(engineEpoch),
    ENGINE_CONSUMER_GROUP,
    BETS_CONSUMER_GROUP,
  );
  if (reply === 'OK' || reply === 'EPOCH_NOT_NEWER' || reply === 'EPOCH_KEY_INVALID') {
    return reply;
  }
  throw new Error('unexpected reply to the epoch claim');
}
