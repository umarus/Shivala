import { randomBytes } from 'node:crypto';

import { seedDevelopmentGameConfig } from '@shivala/db';
import type { EngineRuntime } from '@shivala/engine';
import { ManualClock, createEngineRuntime } from '@shivala/engine';
import { buildSeedChain } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import type { BetsEvent, GameConfigSnapshot, ServerMessage } from '@shivala/protocol';
import { BETS_INTERNAL_API, DRAW_PARAMETER_NOTICE_MS, NOTICE_PUBLICATION_GUARD_MS, REDIS_KEYS, REDIS_PUBSUB_CHANNELS, TEST_GAME_CONFIG, drawParameterScheduleResponseSchema, gameConfigSnapshotSchema, parseServerMessage } from '@shivala/protocol';
import { Redis } from 'ioredis';
import pg from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as v from 'valibot';

import type { GameConfigServiceDependencies } from './config-service.js';
import { ConfigStartupError, GameConfigService, RedisGameConfigSnapshotStore } from './config-service.js';
import { RedisEngineEventReader } from './engine-stream.js';
import { createBetsHttpServer } from './http.js';
import type { BetsAlert } from './ports.js';
import { silentLogger } from './ports.js';
import { RedisBetsBroadcaster } from './publications.js';
import { RedisBetsEventSink, readBetsEventStream } from './redis-events.js';
import type { BetsHarness } from './testing/harness.js';
import { TEST_SETTINGS, connectTestEngineRedis, pause, startBetsHarness } from './testing/harness.js';

// Integration (CONVENTIONS §8) — PLAN J2-M5: the game configuration on a real PostgreSQL
// (commit timestamps tracked) and a real Redis, with the service connected as a login that is
// a member of `shivala_bets` only (D-075).
//
// Twenty-four hours cannot be waited for: the entry into force of a change is observed by
// moving the DATABASE clock of ONE reading forward (`clockAdvanceMs`), which is the "simulated
// clock" the plan asks for. Everything else — the insertion, the trigger, the commit instant,
// the verdict — is real.

const HOUR = 3_600_000;

function requireRedisUrl(): string {
  const url = process.env['REDIS_URL'];
  if (url === undefined || url === '') throw new Error('REDIS_URL is not set: run these tests with `npm run test:integration` (CONVENTIONS §8)');
  return url;
}

describe('game configuration: reading, notice, publication to the engine (J2-M5)', () => {
  let h: BetsHarness;
  let redis: Redis;
  let servicePool: pg.Pool;
  let alerts: BetsAlert[];
  let events: BetsEvent[];
  let announced: ServerMessage[];
  const extraPools: pg.Pool[] = [];

  /** A configuration service as a process builds it: restricted login, real Redis key; events and broadcast kept in memory. */
  const newConfig = (overrides: Partial<GameConfigServiceDependencies> = {}): GameConfigService =>
    new GameConfigService({
      pool: servicePool,
      events: { write: (event) => Promise.resolve(void events.push(event)) },
      snapshots: new RedisGameConfigSnapshotStore(redis),
      development: false,
      alerts: { raise: (alert) => alerts.push(alert) },
      broadcaster: { publish: (_audience, message) => void announced.push(message) },
      ...overrides,
    });
  const seed = () => seedDevelopmentGameConfig({ connectionString: h.databaseUrl, env: {} });
  /** Announces a change `offset` ahead of the database clock, the way the controlled insertion does. */
  const announce = async (key: string, value: unknown, offset: string): Promise<number> =>
    Number((await h.pool.query<{ id: string }>(`INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ($1, $2::jsonb, clock_timestamp() + $3::interval, 'ops: test')  RETURNING id`, [key, JSON.stringify(value), offset])).rows[0]?.id);
  /** Inserts a row the trigger of the notice would refuse: what somebody holding the owner role could do. */
  const bypass = async (key: string, value: unknown, offset: string, createdOffset = '0 seconds'): Promise<number> => {
    await h.pool.query('ALTER TABLE game_config DISABLE TRIGGER game_config_guard_insert');
    await h.pool.query('ALTER TABLE game_config DISABLE TRIGGER game_config_prompt_commit');
    try {
      const inserted = await h.pool.query<{ id: string }>(
        `INSERT INTO game_config (key, value, valid_from, changed_by, created_at) VALUES ($1, $2::jsonb, clock_timestamp() + $3::interval, 'bypass', clock_timestamp() + $4::interval) RETURNING id`,
        [key, JSON.stringify(value), offset, createdOffset],
      );
      return Number(inserted.rows[0]?.id);
    } finally {
      await h.pool.query('ALTER TABLE game_config ENABLE TRIGGER game_config_guard_insert');
      await h.pool.query('ALTER TABLE game_config ENABLE TRIGGER game_config_prompt_commit');
    }
  };
  const verdicts = async () => (await h.pool.query<{ id: number; verdict: string; reason: string }>(`SELECT config_id::int AS id, verdict, reason FROM game_config_notice_verdicts ORDER BY config_id`)).rows;
  const storedSnapshot = async (): Promise<GameConfigSnapshot | null> => {
    const raw = await redis.get(REDIS_KEYS.gameConfig);
    return raw === null ? null : v.parse(gameConfigSnapshotSchema, JSON.parse(raw));
  };
  const published = () => events.filter((event) => event.type === 'bets.config_published').map((event) => event.snapshot);
  const violations = () => alerts.filter((alert) => alert.code === 'DRAW_PARAMETER_NOTICE_VIOLATED').map((alert) => ({ configId: alert.context['configId'], reason: alert.context['reason'] }));

  beforeEach(async () => {
    h = await startBetsHarness({ background: false });
    servicePool = h.newServicePool();
    redis = new Redis(requireRedisUrl(), { maxRetriesPerRequest: 2 });
    redis.on('error', () => undefined);
    await redis.flushdb();
    alerts = [];
    events = [];
    announced = [];
  });

  afterEach(async () => {
    await Promise.all(extraPools.splice(0).map((pool) => pool.end()));
    await h.close();
    await redis.flushdb();
    redis.disconnect();
  });

  // ---------------------------------------------------------------------------
  // Start conditions
  // ---------------------------------------------------------------------------

  describe('start', () => {
    it('outside development, refuses to start when a parameter is missing, and the message names the key', async () => {
      await seed();
      const config = newConfig();
      // Every key is there: the service starts and publishes.
      expect((await config.start()).config).toEqual(TEST_GAME_CONFIG);

      // The same database without `maxRoundExposure` and `requestsPerSecondLimit`: a fresh bench.
      await h.close();
      h = await startBetsHarness({ background: false });
      servicePool = h.newServicePool();
      await h.pool.query(
        `INSERT INTO game_config (key, value, valid_from, changed_by)
         SELECT key, value::jsonb, now(), 'test' FROM jsonb_each_text($1::jsonb) AS seed (key, value) WHERE key NOT IN ('maxRoundExposure', 'requestsPerSecondLimit')`,
        [JSON.stringify(Object.fromEntries(Object.entries(TEST_GAME_CONFIG).map(([key, value]) => [key, JSON.stringify(value)])))],
      );
      await redis.flushdb();
      events = [];
      const failure = await newConfig().start().catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(ConfigStartupError);
      expect(failure).toMatchObject({ code: 'GAME_CONFIG_KEY_MISSING' });
      expect((failure as Error).message).toContain('maxRoundExposure');
      expect((failure as Error).message).toContain('requestsPerSecondLimit');
      expect((failure as Error).message).not.toContain('minBet');
      // Nothing was handed to the engine: without a snapshot it does not start either (D-030).
      expect(await storedSnapshot()).toBeNull();
      expect(events).toEqual([]);

      // In development the same database starts, on the fictitious test values, and says so.
      const warnings: string[] = [];
      const lenient = newConfig({ development: true, logger: { ...silentLogger, warn: (event, context) => void warnings.push(`${event}:${String(context['keys'] ?? context['code'])}`) } });
      expect((await lenient.start()).config).toEqual(TEST_GAME_CONFIG);
      expect(warnings).toContain('config_keys_defaulted_to_test_values:maxRoundExposure,requestsPerSecondLimit');
    });

    it('outside development, refuses to start as a superuser or as the owner of the tables; a login of shivala_bets starts (D-075)', async () => {
      await seed();
      // The administration connection of the test is a superuser.
      await expect(newConfig({ pool: h.pool }).start()).rejects.toMatchObject({ code: 'DATABASE_SUPERUSER' });
      // A login that is a member of the owner role: not a superuser, but it could disable the triggers.
      const login = `shivala_it_login_${randomBytes(8).toString('hex')}`;
      const password = randomBytes(16).toString('hex');
      await h.pool.query(`CREATE ROLE "${login}" LOGIN PASSWORD '${password}' IN ROLE shivala_owner`);
      const url = new URL(h.databaseUrl);
      url.username = login;
      url.password = password;
      const ownerPool = new pg.Pool({ connectionString: url.toString(), max: 2 });
      try {
        await expect(newConfig({ pool: ownerPool }).start()).rejects.toMatchObject({ code: 'DATABASE_TABLE_OWNER' });
      } finally {
        await ownerPool.end();
        await h.pool.query(`DROP ROLE "${login}"`);
      }
      expect(await storedSnapshot()).toBeNull();
      // Development: same sessions, the condition is logged and the service starts.
      await newConfig({ pool: h.pool, development: true }).start();
      // The login of the service passes, in the strict mode. The server tracks commit timestamps.
      expect((await servicePool.query(`SHOW track_commit_timestamp`)).rows).toEqual([{ track_commit_timestamp: 'on' }]);
      await newConfig().start();
    });
  });

  // ---------------------------------------------------------------------------
  // Publication to the engine
  // ---------------------------------------------------------------------------

  describe('publication to the engine (D-030)', () => {
    it('publishes the complete configuration at every start — Redis key, then bets.config_published — with a version that needs no memory', async () => {
      await seed();
      const snapshot = await newConfig().start();
      expect(snapshot).toMatchObject({ configVersion: 17, config: TEST_GAME_CONFIG, chainWatermark: null });
      expect(await storedSnapshot()).toEqual(snapshot);
      expect(published()).toEqual([snapshot]);

      // REPLAY — the service restarts: same version, same configuration, published again (D-030).
      const again = await newConfig().start();
      expect(again).toMatchObject({ configVersion: 17, config: TEST_GAME_CONFIG });
      expect(published()).toHaveLength(2);
      // A turn with nothing new publishes nothing.
      const config = newConfig();
      await config.start();
      expect((await config.refresh()).published).toBeNull();
      expect((await config.refresh()).published).toBeNull();
      expect(published()).toHaveLength(3);
    });

    it('carries the highest chain index recorded as the watermark of the snapshot', async () => {
      await seed();
      await h.engine.openRound();
      await h.engine.openRound().catch(() => undefined);
      const highest = Number((await h.pool.query<{ top: string }>(`SELECT max(chain_index) AS top FROM rounds`)).rows[0]?.top);
      expect((await newConfig().start()).chainWatermark).toBe(highest);
    });

    it('a late replica never puts an older configuration back in Redis', async () => {
      await seed();
      const config = newConfig();
      await config.start();
      await announce('minBet', 150, '0 seconds');
      const newer = (await config.refresh()).published;
      expect(newer).toMatchObject({ configVersion: 18, config: { minBet: 150 } });
      const store = new RedisGameConfigSnapshotStore(redis);
      expect(await store.put({ ...(newer as GameConfigSnapshot), configVersion: 17, config: TEST_GAME_CONFIG })).toBe(false);
      expect(await storedSnapshot()).toEqual(newer);
      // The same version again (a restart) is written.
      expect(await store.put(newer as GameConfigSnapshot)).toBe(true);
    });

    it('a change of a key without notice is published at once; every insertion has its audit_log line', async () => {
      await seed();
      const config = newConfig();
      await config.start();
      const id = await announce('minBet', 250, '0 seconds');
      const report = await config.refresh();
      expect(report.published).toMatchObject({ configVersion: 18, config: { minBet: 250, maxBet: 100_000 } });
      expect(report.recorded).toEqual([]);
      const { rows } = await h.pool.query<{ payload: Record<string, unknown> }>(`SELECT payload FROM audit_log WHERE action = 'game_config.inserted' ORDER BY id`);
      expect(rows).toHaveLength(17);
      expect(rows.at(-1)?.payload).toMatchObject({ configId: id, key: 'minBet', value: 250, firstOfKey: false });
    });

    it('does not publish a configuration that is incoherent as a whole: the engine keeps the previous one, an alert says so, and the next coherent one is published', async () => {
      await seed();
      const config = newConfig();
      const first = await config.start();
      await announce('minBet', 200_000, '0 seconds'); // above maxBet (100 000)
      const blocked = await config.refresh();
      expect(blocked).toMatchObject({ published: null, blocked: 'INCOHERENT' });
      expect(await storedSnapshot()).toEqual(first);
      expect(alerts.map((alert) => alert.code)).toEqual(['GAME_CONFIG_NOT_PUBLISHED']);
      await config.refresh();
      expect(alerts).toHaveLength(1);
      // A restart in that state refuses to start outside development: nothing coherent to publish.
      await expect(newConfig().start()).rejects.toMatchObject({ code: 'GAME_CONFIG_INCOHERENT' });
      await pause(5);
      await announce('minBet', 500, '0 seconds');
      expect((await config.refresh()).published).toMatchObject({ configVersion: 19, config: { minBet: 500 } });
    });
  });

  // ---------------------------------------------------------------------------
  // The 24 h notice
  // ---------------------------------------------------------------------------

  describe('24 h notice on the five bound keys (D-055, D-063, D-071, D-072)', () => {
    it('maxPayoutPerBet announced: unchanged for 24 h and listed as pending, then in force, handed to the engine 5 s later — and never twice', async () => {
      await seed();
      const config = newConfig();
      await config.start();
      const id = await announce('maxPayoutPerBet', 4_000_000, '24 hours 2 seconds');
      const row = (await h.pool.query<{ announced: string; effective: string }>(`SELECT floor(extract(epoch FROM created_at) * 1000)::bigint AS announced, floor(extract(epoch FROM valid_from) * 1000)::bigint AS effective FROM game_config WHERE id = $1`, [id])).rows[0];
      const effectiveAtMs = Number(row?.effective);
      const change = { key: 'maxPayoutPerBet', value: 4_000_000, announcedAtMs: Number(row?.announced), effectiveAtMs };

      // First reading after the commit: judged once (real commit instant), announced to the players.
      const first = await config.refresh();
      expect(first.recorded).toEqual([{ configId: id, key: 'maxPayoutPerBet', verdict: 'ACCEPTED', reason: 'NOTICE_RESPECTED' }]);
      expect(first.published).toBeNull();
      expect(first.nextChangeAtMs).toBe(effectiveAtMs + NOTICE_PUBLICATION_GUARD_MS);
      expect(announced).toEqual([{ type: 'parameters.announced', change }]);
      expect(parseServerMessage(announced[0]).ok).toBe(true);
      expect(await verdicts()).toEqual([{ id, verdict: 'ACCEPTED', reason: 'NOTICE_RESPECTED' }]);

      // Announced, not yet in force: the calendar lists it as pending, the limit is unchanged.
      const before = await config.schedule();
      expect(before.currentLimits.maxPayoutPerBet).toBe(5_000_000);
      expect(before.changes).toEqual([change]);
      expect(before.changes.every((each) => each.effectiveAtMs > before.asOfMs)).toBe(true);
      const advanceTo = (instantMs: number) => instantMs - first.asOfMs;
      expect((await config.refresh(advanceTo(effectiveAtMs - 1_000))).published).toBeNull();

      // In force on the calendar; the engine has not received it yet (5 s margin between the two clocks).
      const atEffect = await config.schedule(advanceTo(effectiveAtMs));
      expect(atEffect.currentLimits.maxPayoutPerBet).toBe(4_000_000);
      expect(atEffect.changes).toEqual([change]);
      expect((await config.refresh(advanceTo(effectiveAtMs + NOTICE_PUBLICATION_GUARD_MS - 1_000))).published).toBeNull();
      expect((await storedSnapshot())?.config.maxPayoutPerBet).toBe(5_000_000);

      // 5 s after the entry into force: the next round takes the new value.
      const after = await config.refresh(advanceTo(effectiveAtMs + NOTICE_PUBLICATION_GUARD_MS + 1_000));
      expect(after.published).toMatchObject({ configVersion: 18, config: { maxPayoutPerBet: 4_000_000, maxBet: 100_000 } });
      expect(await storedSnapshot()).toEqual(after.published);
      expect(published().map((snapshot) => snapshot.configVersion)).toEqual([17, 18]);

      // REPLAY: the same turn again publishes nothing; the verdict is not given twice; no second announcement.
      expect((await config.refresh(advanceTo(effectiveAtMs + NOTICE_PUBLICATION_GUARD_MS + 1_000))).published).toBeNull();
      expect((await newConfig().refresh()).recorded).toEqual([]);
      expect(announced).toHaveLength(1);
      expect(await verdicts()).toHaveLength(1);
      expect(alerts).toEqual([]);
    });

    it('a row inserted around the trigger with a notice of 1 h is never applied: alert, previous value kept, absent from the calendar — after a restart too', async () => {
      await seed();
      const config = newConfig();
      await config.start();
      const id = await bypass('houseEdgeBps', 9_000, '1 hour');
      const report = await config.refresh();
      expect(report.recorded).toEqual([{ configId: id, key: 'houseEdgeBps', verdict: 'REJECTED', reason: 'NOTICE_TOO_SHORT' }]);
      expect(violations()).toEqual([{ configId: id, reason: 'NOTICE_TOO_SHORT' }]);
      expect(announced).toEqual([]);
      // Well after its date: never applied, never published.
      const later = await config.refresh(48 * HOUR);
      expect(later.published).toBeNull();
      expect((await storedSnapshot())?.config.houseEdgeBps).toBe(300);
      const schedule = await config.schedule(48 * HOUR);
      expect(schedule.current.houseEdgeBps).toBe(300);
      expect(schedule.changes).toEqual([]);
      // Restart: the recorded verdict stands, and the alert is raised again while the date is still ahead.
      alerts = [];
      const restarted = newConfig();
      expect((await restarted.start()).config.houseEdgeBps).toBe(300);
      expect(violations()).toEqual([{ configId: id, reason: 'NOTICE_TOO_SHORT' }]);
      expect((await restarted.refresh(48 * HOUR)).published).toBeNull();
      expect(await verdicts()).toEqual([{ id, verdict: 'REJECTED', reason: 'NOTICE_TOO_SHORT' }]);
      // The database itself refuses to record that row as accepted.
      await expect(servicePool.query(`INSERT INTO game_config_notice_verdicts (config_id, verdict, reason, recorded_by) VALUES ($1, 'ACCEPTED', 'NOTICE_RESPECTED', 'x')`, [id])).rejects.toMatchObject({ constraint: 'game_config_notice_verdicts_accepts_full_notice' });
    });

    it('a row inserted in a transaction kept open 6 s (deferred check forced early) is never applied: the REAL commit instant betrays it', async () => {
      await seed();
      const config = newConfig();
      await config.start();
      const client = await h.pool.connect();
      let id: number;
      try {
        await client.query('BEGIN');
        id = Number((await client.query<{ id: string }>(`INSERT INTO game_config (key, value, valid_from, changed_by) VALUES ('maxBet', '50000', clock_timestamp() + interval '24 hours 30 seconds', 'held open') RETURNING id`)).rows[0]?.id);
        // The 5-second check of the database runs at commit; a session with direct SQL access runs it now, while it still passes.
        await client.query('SET CONSTRAINTS ALL IMMEDIATE');
        // Not committed: the service does not see the row, and judges nothing.
        expect((await config.refresh()).recorded).toEqual([]);
        await client.query('SELECT pg_sleep(6)');
        await client.query('COMMIT');
      } finally {
        client.release();
      }
      const gap = (await servicePool.query<{ gap_ms: string }>(`SELECT round(extract(epoch FROM pg_xact_commit_timestamp(xmin) - created_at) * 1000) AS gap_ms FROM game_config WHERE id = $1`, [id])).rows[0];
      expect(Number(gap?.gap_ms)).toBeGreaterThanOrEqual(6_000);
      const report = await config.refresh();
      expect(report.recorded).toEqual([{ configId: id, key: 'maxBet', verdict: 'REJECTED', reason: 'COMMITTED_TOO_LATE' }]);
      expect(violations()).toEqual([{ configId: id, reason: 'COMMITTED_TOO_LATE' }]);
      expect(announced).toEqual([]);
      expect((await config.refresh(30 * HOUR)).published).toBeNull();
      expect((await config.schedule(30 * HOUR)).currentLimits.maxBet).toBe(100_000);
    }, 30_000);

    it('commit timestamp gone, verdict recorded: the change stays applied after a restart; gone and no verdict: refused outside development', async () => {
      await seed();
      const config = newConfig();
      await config.start();
      const judgedId = await announce('maxRoundExposure', 40_000_000, '24 hours 1 second');
      expect((await config.refresh()).recorded).toMatchObject([{ configId: judgedId, verdict: 'ACCEPTED' }]);
      const neverRead = await announce('maxMultiplierCents', 50_000, '24 hours 1 second');

      // Restart on a server that no longer holds any commit timestamp (PostgreSQL purges them with old transactions).
      const restarted = newConfig({ commitInstantOf: () => null });
      await restarted.start();
      expect(await verdicts()).toEqual([
        { id: judgedId, verdict: 'ACCEPTED', reason: 'NOTICE_RESPECTED' },
        { id: neverRead, verdict: 'REJECTED', reason: 'COMMIT_INSTANT_UNKNOWN' },
      ]);
      const later = await restarted.refresh(25 * HOUR);
      expect(later.published).toMatchObject({ config: { maxRoundExposure: 40_000_000, maxMultiplierCents: 100_000 } });
      expect((await restarted.schedule(25 * HOUR)).currentLimits.maxRoundExposure).toBe(40_000_000);
      expect(violations()).toEqual([{ configId: neverRead, reason: 'COMMIT_INSTANT_UNKNOWN' }]);
    });

    it('re-checks the cap of four pending changes: a fifth one inserted around the trigger is rejected, and the calendar holds every pending change', async () => {
      await seed();
      const config = newConfig();
      await config.start();
      const accepted: number[] = [];
      for (let n = 1; n <= 4; n += 1) accepted.push(await announce('maxMultiplierCents', 100_000 + n, `${String(24 + n)} hours`));
      await expect(announce('maxMultiplierCents', 200_000, '40 hours')).rejects.toMatchObject({ constraint: 'game_config_pending_changes_cap' });
      const fifth = await bypass('maxMultiplierCents', 200_000, '40 hours');
      const report = await config.refresh();
      expect(report.recorded.map((each) => [each.configId, each.reason])).toEqual([...accepted.map((id) => [id, 'NOTICE_RESPECTED']), [fifth, 'PENDING_CAP_EXCEEDED']]);
      const schedule = await config.schedule();
      expect(schedule.changes.map((change) => change.value)).toEqual([100_001, 100_002, 100_003, 100_004]);
      expect((await config.refresh(60 * HOUR)).published).toMatchObject({ config: { maxMultiplierCents: 100_004 } });
    });

    it('never publishes maxBet above maxPayoutPerBet at a future instant: the change is rejected, and two changes announced together in the right order pass (D-077)', async () => {
      await seed();
      const config = newConfig();
      await config.start();
      const alone = await announce('maxBet', 6_000_000, '25 hours'); // maxPayoutPerBet stays 5 000 000
      expect((await config.refresh()).recorded).toEqual([{ configId: alone, key: 'maxBet', verdict: 'REJECTED', reason: 'LIMITS_INCOHERENT' }]);
      const cap = await announce('maxPayoutPerBet', 10_000_000, '26 hours');
      const stake = await announce('maxBet', 6_000_000, '26 hours 1 second');
      expect((await config.refresh()).recorded.map((each) => [each.configId, each.verdict])).toEqual([
        [cap, 'ACCEPTED'],
        [stake, 'ACCEPTED'],
      ]);
      // At every instant of the calendar the limits in force agree (the schema of the answer checks it).
      for (const advance of [0, 25 * HOUR + 1_000, 26 * HOUR + 500, 26 * HOUR + 2_000, 30 * HOUR]) {
        const schedule = await config.schedule(advance);
        expect(schedule.currentLimits.maxBet).toBeLessThanOrEqual(schedule.currentLimits.maxPayoutPerBet);
      }
      expect((await config.refresh(25 * HOUR + 10_000)).published).toBeNull();
      expect((await config.refresh(27 * HOUR)).published).toMatchObject({ configVersion: 19, config: { maxBet: 6_000_000, maxPayoutPerBet: 10_000_000 } });
      expect(violations()).toEqual([{ configId: alone, reason: 'LIMITS_INCOHERENT' }]);
    });

    it('the notice is exactly 24 hours for the service too: the boundary of the database and of the contract', async () => {
      await seed();
      const config = newConfig();
      await config.start();
      // created_at = database clock at the insert; valid_from 1 ms short of 24 h after it, then exactly 24 h after it.
      const short = await bypass('maxBet', 90_000, '23 hours 59 minutes 59.999 seconds');
      const exact = await bypass('maxRoundExposure', 45_000_000, '24 hours 1 millisecond');
      const report = await config.refresh();
      expect(report.recorded).toEqual([
        { configId: short, key: 'maxBet', verdict: 'REJECTED', reason: 'NOTICE_TOO_SHORT' },
        { configId: exact, key: 'maxRoundExposure', verdict: 'ACCEPTED', reason: 'NOTICE_RESPECTED' },
      ]);
      expect(DRAW_PARAMETER_NOTICE_MS).toBe(24 * HOUR);
    });
  });

  // ---------------------------------------------------------------------------
  // The route, and the real engine
  // ---------------------------------------------------------------------------

  it('serves drawParameterSchedule over HTTP, valid against the contract', async () => {
    await seed();
    const config = newConfig();
    await config.start();
    await announce('houseEdgeBps', 250, '30 hours');
    const service = h.newService({ config });
    const app = createBetsHttpServer(service);
    const baseUrl = await app.listen({ host: '127.0.0.1', port: 0 });
    try {
      const response = await fetch(`${baseUrl}${BETS_INTERNAL_API.drawParameterSchedule.path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      expect(response.status).toBe(200);
      const body = v.parse(drawParameterScheduleResponseSchema, await response.json());
      expect(body.current).toEqual({ houseEdgeBps: 300, maxMultiplierCents: 100_000 });
      expect(body.currentLimits).toEqual({ maxPayoutPerBet: 5_000_000, maxBet: 100_000, maxRoundExposure: 50_000_000 });
      expect(body.changes.map((change) => [change.key, change.value])).toEqual([['houseEdgeBps', 250]]);
      // The route judged the change before listing it: nothing unjudged is ever published.
      expect(await verdicts()).toHaveLength(1);
      const invalid = await fetch(`${baseUrl}${BETS_INTERNAL_API.drawParameterSchedule.path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"cursor":1}' });
      expect(invalid.status).toBe(400);
    } finally {
      await app.close();
    }
  });

  it('the background loop of the service reads the configuration again and publishes a change by itself', async () => {
    await seed();
    const config = newConfig();
    await config.start();
    const service = h.newService({ config, settings: { configRefreshIntervalMs: 20 } });
    service.start();
    await announce('minBet', 300, '0 seconds');
    for (let i = 0; i < 400 && published().length < 2; i += 1) await pause(10);
    expect(published().map((snapshot) => [snapshot.configVersion, snapshot.config.minBet])).toEqual([
      [17, 100],
      [18, 300],
    ]);
  });

  describe('with the REAL engine, through Redis only', () => {
    let runtime: EngineRuntime | null = null;
    let engineRedis: Redis | null = null;
    let reader: RedisEngineEventReader | null = null;

    afterEach(async () => {
      await runtime?.stop();
      await reader?.stop();
      engineRedis?.disconnect();
      runtime = null;
      reader = null;
      engineRedis = null;
    });

    /** The engine's connection, with its broadcast redirected to a channel private to the test (Pub/Sub is shared by every logical database). */
    const withPrivateBroadcast = (connection: Redis, channel: string): Redis => {
      const redirect = (args: unknown[]): unknown[] => args.map((arg) => (arg === REDIS_PUBSUB_CHANNELS.broadcast ? channel : arg));
      return new Proxy(connection, {
        get(target, property) {
          if (property === 'eval' || property === 'evalsha') {
            const call = target[property].bind(target) as (...args: unknown[]) => unknown;
            return (...args: unknown[]) => call(...redirect(args));
          }
          const value: unknown = Reflect.get(target, property, target);
          return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
        },
      });
    };

    it('a change inserted DURING a round: the round in progress keeps the old value, the next one takes the new one (minBet, no notice)', async () => {
      await seed();
      const channel = `shivala-test:bets-config:${randomBytes(6).toString('hex')}`;
      const sink = new RedisBetsEventSink(redis);
      const config = newConfig({ events: sink, broadcaster: new RedisBetsBroadcaster(redis, { channel }) });
      // The engine cannot start before the bets service published the configuration (D-030).
      engineRedis = await connectTestEngineRedis(requireRedisUrl());
      const origin = Buffer.from(nodeHashProvider.sha256(new TextEncoder().encode('shivala-bets-test:config'))).toString('hex');
      const chain = buildSeedChain(origin, 16, { hash: nodeHashProvider });
      const clock = new ManualClock();
      const engineOptions = { redis: withPrivateBroadcast(engineRedis, channel), engineEpoch: 1, seedChain: chain, publicSalt: 'fictitious-test-salt-0001', clock };
      await expect(createEngineRuntime(engineOptions)).rejects.toThrow();
      const initial = await config.start();

      const service = h.newService({ events: sink, config, drainEngineEvents: () => reader?.drain() ?? Promise.resolve(), settings: { submissionUnansweredAlertMs: 20_000 } });
      // The refused start claimed its epoch (D-059): the engine that starts now takes the next one.
      const engine = await createEngineRuntime({ ...engineOptions, engineEpoch: 2 });
      runtime = engine;
      reader = new RedisEngineEventReader({ redis, consumer: 'bets-it', apply: (event) => service.applyEngineEvent(event), settings: TEST_SETTINGS, alerts: { raise: (alert) => alerts.push(alert) }, logger: silentLogger });
      const activeReader = reader;
      await engine.startManual();
      const turn = async (): Promise<void> => {
        await engine.step();
        await activeReader.drain();
      };
      const roundAt = async (chainIndex: number) =>
        (await h.pool.query<{ id: string; state: string; config_version: number; min_bet: number }>(`SELECT id, state, config_version::int AS config_version, (config->>'minBet')::int AS min_bet FROM rounds WHERE chain_index = $1`, [chainIndex])).rows[0];
      const until = async <T>(read: () => Promise<T>, done: (value: T) => boolean, advanceMs = 0): Promise<T> => {
        for (let i = 0; i < 600; i += 1) {
          await turn();
          const value = await read();
          if (done(value)) return value;
          if (advanceMs > 0) clock.advance(advanceMs);
          else await pause(5);
        }
        throw new Error(`the two services did not get there; engine: ${JSON.stringify(engine.status)}, stop: ${String(engine.stopReason)}`);
      };
      const place = async (roundId: string, amount: number, slot: 1 | 2 = 1) => {
        let answer: Awaited<ReturnType<typeof service.placeBet>> | null = null;
        const placing = service.placeBet(h.placeRequest(roundId, { amount, slot })).then((response) => {
          answer = response;
        });
        await until(() => Promise.resolve(answer), (current) => current !== null);
        await placing;
        return answer as unknown as Awaited<ReturnType<typeof service.placeBet>>;
      };

      // Round 0 opens with the configuration read from game_config: version 17, minBet 100.
      const round0 = await until(() => roundAt(0), (row) => row?.state === 'BETTING');
      expect(round0).toMatchObject({ config_version: initial.configVersion, min_bet: 100 });

      // The change, while round 0 is taking bets. No notice for minBet: it applies to the NEXT round.
      await announce('minBet', 200, '0 seconds');
      const report = await config.refresh();
      expect(report.published).toMatchObject({ configVersion: 18, config: { minBet: 200 } });
      expect((await readBetsEventStream(redis)).map((entry) => entry.event.type)).toContain('bets.config_published');
      await turn();
      await turn();
      // The round in progress keeps the old value: a stake of 150 is accepted in it.
      expect(await roundAt(0)).toMatchObject({ state: 'BETTING', config_version: 17, min_bet: 100 });
      expect(await place(round0?.id ?? '', 150)).toMatchObject({ outcome: 'ACCEPTED', bet: { status: 'ACTIVE', amount: 150 } });

      // The round runs to its end on the engine's clock (whatever its crash point), then settles.
      const round1 = await until(() => roundAt(1), (row) => row?.state === 'BETTING', 1_000);
      expect(await roundAt(0)).toMatchObject({ state: 'SETTLED', config_version: 17, min_bet: 100 });
      // The next round takes the new value: the same stake is now below the minimum.
      expect(round1).toMatchObject({ config_version: 18, min_bet: 200 });
      expect(await place(round1?.id ?? '', 150)).toMatchObject({ outcome: 'REJECTED', code: 'AMOUNT_BELOW_MIN' });
      expect(await place(round1?.id ?? '', 200, 2)).toMatchObject({ outcome: 'ACCEPTED', bet: { status: 'ACTIVE', amount: 200 } });
      expect(alerts).toEqual([]);
      expect(engine.stopReason).toBeNull();
    }, 60_000);
  });
});
