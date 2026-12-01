import { REDIS_KEYS, REDIS_STREAMS } from '@shivala/protocol';
import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createEngineRuntime } from '../engine-runtime.js';
import { createSequentialRoundIdSource } from '../round-ids.js';
import { configSnapshot, TEST_PUBLIC_SALT, testChain } from '../testing/fixtures.js';
import { ManualClock } from '../testing/manual-clock.js';
import { closeMonitor, connectTestEngineRedis, connectTestRedis, createTestEngineIdentity, publishGameConfig, testRedisUrl } from '../testing/redis-harness.js';

/**
 * The one test of the adapters that watches the server with `MONITOR` (PLAN J2-K3, D-030).
 * `MONITOR` reports the commands of EVERY logical database: this suite belongs to the file
 * that runs alone (`engine-redis.exclusive.integration.test.ts`; D-088, J3-CK1).
 */

const IDENTITY = createTestEngineIdentity();

let admin: Redis;
const opened: Redis[] = [];

// One outer block per suite: its hooks must not apply to the other suites of the file.
describe('engine on Redis / order of the writes, seen from the server', () => {
  beforeEach(async () => {
    admin = connectTestRedis();
    opened.push(admin);
    await admin.flushdb();
    await publishGameConfig(admin, configSnapshot());
  });

  afterEach(() => {
    for (const redis of opened.splice(0)) {
      redis.disconnect();
    }
  });

  async function startEngine(): Promise<void> {
    const redis = await connectTestEngineRedis(IDENTITY, { privateChannel: false });
    opened.push(redis);
    const runtime = await createEngineRuntime({
      redis,
      engineEpoch: 1,
      seedChain: testChain(200),
      publicSalt: TEST_PUBLIC_SALT,
      clock: new ManualClock(),
      roundIds: createSequentialRoundIdSource('r', 1),
    });
    await runtime.startManual();
  }

  it('the chain cursor is written before the round is announced, in one atomic batch with the opening (D-030)', async () => {
    const base = connectTestRedis();
    const monitor = await base.monitor();
    opened.push(base);
    const database = new URL(testRedisUrl()).pathname.slice(1);
    const commands: string[][] = [];
    monitor.on('monitor', (_time: string, args: string[], source: string, db: string) => {
      if (source === 'lua' && String(db) === database) commands.push(args);
    });
    await startEngine();
    await admin.echo('sync');
    await new Promise((resolve) => setTimeout(resolve, 50));
    closeMonitor(monitor);
    const written = commands.map((args) => `${String(args[0]).toUpperCase()} ${String(args[1])}`);
    const cursorAt = written.indexOf(`SET ${REDIS_KEYS.chainCursor}`);
    const openedAt = written.indexOf(`XADD ${REDIS_STREAMS.engineEvents}`);
    expect(cursorAt).toBeGreaterThanOrEqual(0);
    expect(openedAt).toBeGreaterThan(cursorAt);
    expect(written.indexOf(`SET ${REDIS_KEYS.roundSnapshot}`)).toBeGreaterThan(openedAt);
  });
});
