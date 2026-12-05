import { BETS_CONSUMER_GROUP, REDIS_KEYS } from '@shivala/protocol';
import type { Redis } from 'ioredis';

import { SINGLE_OPERATOR_ROOM } from '../room.js';
import type { EngineRedisNames } from '../room.js';
import { ENGINE_CONSUMER_GROUP } from './scripts.js';

/**
 * The lock of the active engine (PLAN J3-K1; ARCHITECTURE §5; D-059 E-1): a Redis key with a
 * limited life, held by ONE engine, which renews it while it works. An engine that stops
 * renewing — killed, frozen, cut off from Redis — loses it when its life ends, and a standby
 * takes it.
 *
 * TAKING THE LOCK INCREMENTS THE EPOCH, in the same script: there is no instant at which the
 * lock has changed hands and the previous holder can still write (every write of an engine is
 * conditional on the epoch, `scripts.ts`). The lock decides WHO MAY TRY; the epoch decides who
 * can write. A holder that was frozen past the life of its lock therefore harms nothing when
 * it wakes up: its next write is refused.
 *
 * The life of the lock is a constant of the process, the same for every round: nothing about
 * a round can be read in it (SPEC §3). It is the ONLY key of the engine that expires.
 *
 * The name of the key is the one of the contract: `REDIS_KEYS.engineActiveLock` (D-091). Only
 * the account of the engine may write it, and the epoch (table of rights of D-091). The engine of
 * a room (J6-K1) holds the lock and the epoch of ITS room (`roomRedisKeys(roomId)`): `names`.
 */
export const ENGINE_ACTIVE_LOCK_KEY = REDIS_KEYS.engineActiveLock;

/**
 * KEYS: lock, epoch, bets events, engine commands, engine events.
 * ARGV: holder, life in ms, engine group, bets group.
 * Returns `{'HELD'}`, `{'EPOCH_KEY_INVALID'}` or `{'OK', epoch}`. Nothing is written unless
 * the lock is free and the epoch readable.
 */
export const ACQUIRE_LOCK_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 1 then
  return {'HELD'}
end
local current = redis.call('GET', KEYS[2])
if current and not string.match(current, '^%d+$') then
  return {'EPOCH_KEY_INVALID'}
end
redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2])
local epoch = redis.call('INCR', KEYS[2])
local function ensureGroup(stream, group)
  local reply = redis.pcall('XGROUP', 'CREATE', stream, group, '0', 'MKSTREAM')
  if type(reply) == 'table' and reply['err'] and not string.find(reply['err'], 'BUSYGROUP', 1, true) then
    return redis.error_reply(reply['err'])
  end
  return false
end
local failure = ensureGroup(KEYS[3], ARGV[3]) or ensureGroup(KEYS[4], ARGV[3]) or ensureGroup(KEYS[5], ARGV[4])
if failure then
  return failure
end
return {'OK', string.format('%d', epoch)}
`;

/** KEYS: lock. ARGV: holder, life in ms. 1 when the holder still holds the lock, whose life starts again; 0 otherwise. */
export const RENEW_LOCK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0
`;

/** KEYS: lock. ARGV: holder. Frees the lock if, and only if, this holder holds it. */
export const RELEASE_LOCK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

export type LockClaim = { readonly status: 'OK'; readonly engineEpoch: number } | { readonly status: 'HELD' | 'EPOCH_KEY_INVALID' };

/** Takes the lock if it is free; the epoch is incremented in the same atomic step and returned. */
export async function acquireActiveLock(redis: Redis, holderId: string, lifeMs: number, names: EngineRedisNames = SINGLE_OPERATOR_ROOM.names): Promise<LockClaim> {
  const reply: unknown = await redis.eval(
    ACQUIRE_LOCK_SCRIPT,
    5,
    names.engineActiveLock,
    names.engineEpoch,
    names.betsEvents,
    names.engineCommands,
    names.engineEvents,
    holderId,
    String(lifeMs),
    ENGINE_CONSUMER_GROUP,
    BETS_CONSUMER_GROUP,
  );
  if (Array.isArray(reply)) {
    const [status, epoch]: unknown[] = reply;
    if (status === 'OK' && typeof epoch === 'string' && /^\d+$/.test(epoch)) {
      return { status: 'OK', engineEpoch: Number(epoch) };
    }
    if (status === 'HELD' || status === 'EPOCH_KEY_INVALID') {
      return { status };
    }
  }
  throw new Error('unexpected reply to the lock claim');
}

/** `true` when this holder still holds the lock; its life starts again. */
export async function renewActiveLock(redis: Redis, holderId: string, lifeMs: number, names: EngineRedisNames = SINGLE_OPERATOR_ROOM.names): Promise<boolean> {
  return (await redis.eval(RENEW_LOCK_SCRIPT, 1, names.engineActiveLock, holderId, String(lifeMs))) === 1;
}

/** Frees the lock if this holder holds it. `true` when it was freed. */
export async function releaseActiveLock(redis: Redis, holderId: string, names: EngineRedisNames = SINGLE_OPERATOR_ROOM.names): Promise<boolean> {
  return (await redis.eval(RELEASE_LOCK_SCRIPT, 1, names.engineActiveLock, holderId)) === 1;
}
