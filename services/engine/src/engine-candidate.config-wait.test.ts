import { REDIS_KEYS } from '@shivala/protocol';
import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';

import { CONFIG_WAIT_WARN_INTERVAL_MS, createEngineCandidate } from './engine-candidate.js';
import { SINGLE_OPERATOR_ROOM } from './room.js';
import type { EngineRoom } from './room.js';
import type { Scheduler } from './scheduler.js';
import { configSnapshot, roomConfigSnapshot, TEST_PUBLIC_SALT, TEST_ROOM, testChain } from './testing/fixtures.js';
import { ManualClock } from './testing/manual-clock.js';
import { MemoryLogger } from './testing/memory.js';

/**
 * J6-K1, seen by Inès (J6-I4): an engine of a room started before the bets service publishes
 * the configuration of the room. CHOICE: it WAITS — no lock, no epoch, no seed, no round — and
 * says so clearly, again and again, until the configuration is there. Redis is a stand-in that
 * holds keys and records every command: a waiting standby reads, it never writes.
 */

class KeysOnlyRedis {
  readonly keys = new Map<string, string>();
  readonly commands: string[] = [];

  get(key: string): Promise<string | null> {
    this.commands.push(`get ${key}`);
    return Promise.resolve(this.keys.get(key) ?? null);
  }

  exists(...keys: string[]): Promise<number> {
    this.commands.push(`exists ${keys.join(' ')}`);
    return Promise.resolve(keys.filter((key) => this.keys.has(key)).length);
  }
}

/** A scheduler driven by hand: `tick()` runs the periodic tasks once. */
class HandScheduler implements Scheduler {
  readonly #tasks: (() => void)[] = [];

  every(_intervalMs: number, task: () => void): () => void {
    this.#tasks.push(task);
    return () => undefined;
  }

  sleep(): Promise<void> {
    return Promise.resolve();
  }

  tick(): void {
    for (const task of this.#tasks) task();
  }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

function waitingCandidate(room: EngineRoom) {
  const redis = new KeysOnlyRedis();
  const clock = new ManualClock();
  const scheduler = new HandScheduler();
  const logger = new MemoryLogger();
  const candidate = createEngineCandidate({
    redis: redis as unknown as Redis,
    seedChain: testChain(64, 'config-wait'),
    publicSalt: TEST_PUBLIC_SALT,
    clock,
    scheduler,
    logger,
    room,
    holderId: 'holder-1',
  });
  const warnings = () => logger.lines.filter((line) => line.event === 'standby_without_game_config');
  return { redis, clock, scheduler, logger, candidate, warnings };
}

describe('J6-K1 — an engine without the configuration of its room waits, and says why', () => {
  it('room without configuration, the single-operator one present: waits, names the key and the event, never looks at the other contract', async () => {
    const engine = waitingCandidate(TEST_ROOM);
    engine.redis.keys.set(REDIS_KEYS.gameConfig, JSON.stringify(configSnapshot()));
    engine.candidate.start();
    await settle();
    expect(engine.candidate.role).toBe('STANDBY');
    expect(engine.warnings()).toEqual([
      {
        level: 'warn',
        event: 'standby_without_game_config',
        context: {
          holderId: 'holder-1',
          roomId: 'main',
          reason: 'MISSING',
          configKey: 'shivala:room:main:config:current',
          expectedEvent: 'bets.room_config_published',
          waitedMs: 0,
        },
      },
    ]);

    // An hour of attempts: still waiting, a warning every 30 s, and not one write.
    for (let i = 0; i < 7_200; i += 1) {
      engine.clock.advance(500);
      engine.scheduler.tick();
      await settle();
    }
    expect(engine.candidate).toMatchObject({ role: 'STANDBY', engineEpoch: null, runtime: null, holdsLock: false });
    expect(engine.warnings()).toHaveLength(3_600_000 / CONFIG_WAIT_WARN_INTERVAL_MS + 1);
    expect(engine.warnings().at(-1)?.context).toMatchObject({ waitedMs: 3_600_000 });
    // It reads the key of its room, and nothing else: not the configuration of the other contract.
    expect(new Set(engine.redis.commands)).toEqual(new Set([`get ${TEST_ROOM.names.config}`]));
  });

  it('a configuration of another room, or a malformed one, is not taken either: INVALID, with the fields', async () => {
    const engine = waitingCandidate(TEST_ROOM);
    engine.redis.keys.set(TEST_ROOM.names.config, JSON.stringify(roomConfigSnapshot({}, 1, 'other')));
    engine.candidate.start();
    await settle();
    expect(engine.candidate.role).toBe('STANDBY');
    expect(engine.warnings()[0]?.context).toMatchObject({ reason: 'INVALID', invalidFields: 'roomId' });
  });

  it('single-operator contract: same wait, its own key and event', async () => {
    const engine = waitingCandidate(SINGLE_OPERATOR_ROOM);
    engine.candidate.start();
    await settle();
    expect(engine.warnings()[0]?.context).toEqual({
      holderId: 'holder-1',
      roomId: null,
      reason: 'MISSING',
      configKey: REDIS_KEYS.gameConfig,
      expectedEvent: 'bets.config_published',
      waitedMs: 0,
    });
    await engine.candidate.stop();
    expect(engine.candidate.role).toBe('STOPPED');
  });
});
