import { DB_LEGACY_OPERATOR_ID, applyMigrations, readMigrationStatus } from '@shivala/db';
import { HttpWalletClient, createOperatorWalletCallRecorder, createOperatorWallets, createWalletCallRecorder, readOperatorWalletConfigs } from '@shivala/wallet-connector';
import type { OperatorWallets } from '@shivala/wallet-connector';
import { roomRedisStreams } from '@shivala/protocol/multi-operator';
import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import pg from 'pg';

import { GameConfigService, RedisGameConfigSnapshotStore } from './config-service.js';
import { BullCreditDispatcher } from './credit-queue.js';
import { RedisEngineEventReader } from './engine-stream.js';
import { createFeedNameMasker } from './feed.js';
import { createBetsHttpServer } from './http.js';
import { InternalCallVerifier } from './internal-auth.js';
import { OperatorWalletLatency } from './ops-v2.js';
import { startReportsCloser } from './reports/index.js';
import { AlertCounter, readBetsMeasures } from './metrics.js';
import type { BetsMeasures } from './metrics.js';
import type { BetsLogger, BetsSettings, LogContext } from './ports.js';
import { DEFAULT_BETS_SETTINGS } from './ports.js';
import type { BetsProcessConfig } from './process-config.js';
import { ProcessConfigError, readBetsProcessConfig } from './process-config.js';
import { RedisBetsBroadcaster } from './publications.js';
import { RedisBetsEventSink } from './redis-events.js';
import { RoomBetsBroadcaster, RoomBetsEventSink, RoomConfigSnapshotStore, betOwnerFromDatabase, decodeRoomEngineEvent, roomPlayStateReader } from './room-mode.js';
import { BetsService } from './service.js';

/**
 * THE PROCESS of the bets service (PLAN J3-M1): everything J2 built, assembled into a program
 * that starts, serves and stops. No state of the game is kept in memory: several processes
 * run on the same database and the same Redis (replicas).
 *
 * ORDER OF A START — each step must hold before the next one:
 *  1. the environment is read and judged (`readBetsProcessConfig`): nothing is opened on a
 *     configuration that must not run;
 *  2. the migrations are applied (development) or verified (elsewhere): the process never
 *     serves on a schema that is not the one of its code;
 *  3. `config.start()`: the start conditions of D-072 and D-075, then the game configuration
 *     is handed to the engine, which cannot start without it (D-030, D-085);
 *  4. the consumer group of the engine events is created BEFORE `recover()` (D-078, D-085):
 *     `recover()` re-emits `bets.bet_placed`, and the answers of the engine must not be
 *     written to a stream nobody is registered on;
 *  5. `recover()`: what the previous life of the service owes (events, debits, rollbacks,
 *     credits, closures);
 *  6. the background loop and the reader of the engine events start;
 *  7. the internal API listens — last: no request is served before the service can answer.
 *
 * A STOP (`stop()`, SIGTERM) goes the other way: the server stops accepting and finishes the
 * requests in flight, the reader stops, the service waits for what it has in flight, the
 * connections close. Nothing that is worth money is lost by a stop, graceful or not: every
 * duty is in the database and is taken up again by `recover()`.
 */

export const LOG_LEVELS = ['info', 'warn', 'error', 'silent'] as const;

/** One JSON object per line: instant, level, service, event, then the context (identifiers, codes, counters: never a secret). */
export function createJsonLineLogger(write: (line: string) => void, level: (typeof LOG_LEVELS)[number], instanceId: string): BetsLogger {
  const threshold = LOG_LEVELS.indexOf(level);
  const log = (at: 'info' | 'warn' | 'error') => (event: string, context: LogContext) => {
    if (LOG_LEVELS.indexOf(at) < threshold) return;
    write(`${JSON.stringify({ ts: new Date().toISOString(), level: at, service: 'bets', instance: instanceId, event, ...context })}\n`);
  };
  return { info: log('info'), warn: log('warn'), error: log('error') };
}

/** The schema of the database is not the one of this code: a migration is pending, modified or missing. */
export class MigrationsNotAppliedError extends Error {
  override readonly name = 'MigrationsNotAppliedError';
}

export interface BetsProcessOptions {
  /** Where the log lines go. Default: the standard output. */
  readonly write?: (line: string) => void;
  /** Tunings over the defaults. For the tests: an operator has no variable for them. */
  readonly settings?: Partial<BetsSettings>;
}

export interface BetsProcess {
  readonly config: BetsProcessConfig;
  /** `http://host:port` the internal API listens on. */
  readonly url: string;
  readonly service: BetsService;
  measures(): Promise<BetsMeasures>;
  /** Graceful stop. Idempotent. */
  stop(): Promise<void>;
}

const describe = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

async function prepareSchema(config: BetsProcessConfig, logger: BetsLogger): Promise<void> {
  if (config.migrations === 'apply') {
    const applied = await applyMigrations({ connectionString: config.databaseUrl });
    logger.info('migrations_applied', { count: applied.length });
    return;
  }
  const pending = (await readMigrationStatus({ connectionString: config.databaseUrl })).filter((entry) => entry.state !== 'applied');
  if (pending.length > 0) {
    throw new MigrationsNotAppliedError(
      `the database schema is not the one of this code (${pending.map((entry) => `${entry.fileName}: ${entry.state}`).join(', ')}): apply the migrations with \`npm run migrate -w @shivala/db\` before starting`,
    );
  }
  logger.info('migrations_verified', {});
}

export async function startBetsProcess(env: Readonly<Record<string, string | undefined>>, options: BetsProcessOptions = {}): Promise<BetsProcess> {
  // 1. The environment.
  const config = readBetsProcessConfig(env);
  const logger = createJsonLineLogger(options.write ?? ((line) => void process.stdout.write(line)), config.logLevel, config.instanceId);
  const startedAtMs = Date.now();
  logger.info('process_starting', { nodeEnv: env['NODE_ENV'] ?? null, integrationMode: config.integrationMode, migrations: config.migrations, creditQueue: config.creditQueue, authenticated: config.internalAuthKeys.length > 0 });
  if (config.integrationMode === 'simulated') logger.warn('simulated_bet360', { note: 'SIMULATED Bet360 wallet, play money, development only (D-097)' });
  if (config.internalAuthKeys.length === 0) logger.warn('internal_api_not_authenticated', { note: 'development only: set BETS_INTERNAL_AUTH_KEYS (D-093)' });

  const closers: (() => Promise<unknown>)[] = [];
  const closeAll = async (): Promise<void> => {
    for (const close of closers.reverse()) {
      await close().catch((error: unknown) => {
        logger.warn('close_failed', { error: describe(error) });
      });
    }
    closers.length = 0;
  };

  try {
    // 2. The schema.
    await prepareSchema(config, logger);

    const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 20 });
    pool.on('error', (error) => {
      logger.warn('database_connection_error', { error: error.name });
    });
    closers.push(() => pool.end());

    const redis = new Redis(config.redisUrl, { connectionName: `shivala-bets:${config.instanceId}`, maxRetriesPerRequest: 2 });
    redis.on('error', (error) => {
      logger.warn('redis_connection_error', { error: error.name });
    });
    closers.push(async () => {
      redis.disconnect();
    });

    const walletRecorder = createWalletCallRecorder();
    // J6-M3: the delay of the calls to each operator's wallet over the last minute (`/ops/v2/measures`).
    const latency = new OperatorWalletLatency();
    const wallet = new HttpWalletClient({
      baseUrl: config.wallet.baseUrl,
      keyId: config.wallet.keyId,
      secret: config.wallet.secret,
      observer: {
        onCall: (report) => {
          walletRecorder.onCall(report);
          latency.onCall({ operatorId: DB_LEGACY_OPERATOR_ID, durationMs: report.durationMs });
        },
      },
      allowInsecureHttp: config.wallet.allowInsecureHttp,
    });
    closers.push(async () => {
      wallet.close();
    });
    // J6-M3: one wallet per operator (contract 1.1) when `WALLET_OPERATORS` names them
    // (`readOperatorWalletConfigs` of @shivala/wallet-connector); the client above keeps serving
    // the legacy operator when it is not in that list.
    const operatorWalletRecorder = createOperatorWalletCallRecorder();
    let operatorWallets: OperatorWallets | null = null;
    if (env['WALLET_OPERATORS'] !== undefined && env['WALLET_OPERATORS'] !== '') {
      const opened = createOperatorWallets({
        operators: readOperatorWalletConfigs(env),
        observer: {
          onCall: (report) => {
            operatorWalletRecorder.onCall(report);
            latency.onCall(report);
          },
        },
        env,
      });
      operatorWallets = opened;
      closers.push(async () => {
        opened.close();
      });
      logger.info('operator_wallets', { operators: opened.operatorIds.join(',') });
    }

    // An alert is a line of the log at level `error`, marked `alert`, and a counter of the measures.
    // Routing it to a person (pager, dashboard) is the deployment's job (J5).
    const alerts = new AlertCounter({ raise: (alert) => logger.error('alert', { ...alert.context, alert: alert.code }) });
    const settings: Required<BetsSettings> = { ...DEFAULT_BETS_SETTINGS, ...options.settings };
    // J6-M3: the room mode (`ENGINE_ROOM_ID=main`) speaks the multi-operator contracts on the Redis names of the room.
    const roomId = config.roomId;
    const events = roomId === null ? new RedisBetsEventSink(redis) : new RoomBetsEventSink(redis, roomId, betOwnerFromDatabase(pool));
    const broadcaster = roomId === null ? new RedisBetsBroadcaster(redis, { logger }) : new RoomBetsBroadcaster(redis, roomId, { logger });
    if (roomId !== null) logger.info('room_mode', { roomId });

    // 3. The game configuration: start conditions, then publication to the engine.
    const snapshots = roomId === null ? new RedisGameConfigSnapshotStore(redis) : new RoomConfigSnapshotStore(redis, roomId);
    const gameConfig = new GameConfigService({ pool, events, snapshots, development: config.development, alerts, logger, broadcaster });
    const snapshot = await gameConfig.start();
    logger.info('game_config_published', { configVersion: snapshot.configVersion });

    let reader: RedisEngineEventReader | null = null;
    const service = new BetsService({
      pool,
      wallet,
      events,
      alerts,
      logger,
      settings,
      broadcaster,
      config: gameConfig,
      ...(operatorWallets === null ? {} : { operatorWallets }),
      maskPlayerName: createFeedNameMasker(config.feed.displayNames, config.feed.visibleChars),
      drainEngineEvents: async () => {
        await reader?.drain();
      },
      ...(roomId === null ? {} : { roomPlayState: roomPlayStateReader(redis, roomId, logger) }),
      ...(config.creditQueue === 'bullmq' ? { creditDispatcher: (worker) => new BullCreditDispatcher({ connection: { url: config.redisUrl }, worker, settings, logger }) } : {}),
    });
    closers.push(() => service.stop());
    reader = new RedisEngineEventReader({
      redis,
      consumer: config.instanceId,
      apply: (event) => service.applyEngineEvent(event),
      settings,
      alerts,
      logger,
      ...(roomId === null
        ? {}
        : {
            stream: roomRedisStreams(roomId).engineEvents,
            decode: decodeRoomEngineEvent(roomId, (version) => gameConfig.configOfVersion(version) ?? gameConfig.current?.config ?? null),
          }),
    });
    const startedReader = reader;
    closers.push(() => startedReader.stop());

    // 4. The consumer group, BEFORE recover() (D-078, D-085).
    await reader.ensureGroup();
    // 5. What the previous life of the service owes.
    await service.recover();
    // 6. The loops.
    service.start();
    await reader.start();

    // 7. The internal API, last.
    const measures = (): Promise<BetsMeasures> => readBetsMeasures({ pool, instanceId: config.instanceId, startedAtMs, wallet: () => walletRecorder.measures(), alerts: () => alerts.counts() });
    // J6-M3: `/ops/v2/config/apply` writes under `shivala_config`, with a login of its own (D-033, D-075).
    let configPool: pg.Pool | undefined;
    if (config.configDatabaseUrl !== null) {
      const opened = new pg.Pool({ connectionString: config.configDatabaseUrl, max: 2 });
      opened.on('error', (error) => {
        logger.warn('database_connection_error', { error: error.name, pool: 'config' });
      });
      configPool = opened;
      closers.push(() => opened.end());
    }
    const server: FastifyInstance = createBetsHttpServer(service, {
      logger,
      measures,
      opsV2: {
        pool,
        latencyP95Ms: (operatorId) => latency.p95Ms(operatorId),
        wallets: { legacy: { operatorId: DB_LEGACY_OPERATOR_ID, client: wallet }, environment: config.development ? 'TEST' : 'PRODUCTION', ...(operatorWallets === null ? {} : { operatorWallets }) },
        ...(configPool === undefined ? {} : { configPool }),
      },
      ...(config.internalAuthKeys.length === 0 ? {} : { auth: new InternalCallVerifier({ keys: config.internalAuthKeys }) }),
    });
    closers.push(() => server.close());

    // J6-M4: the accounting days are closed 2 hours after their end, the complete months get their statement.
    const stopCloser = startReportsCloser({
      db: pool,
      onClosed: ({ operatorId, day }) => {
        logger.info('accounting_day_closed', { operatorId, day });
      },
      onIssued: ({ operatorId, month }) => {
        logger.info('monthly_statement_issued', { operatorId, month });
      },
      // Reserved in the contract (D-118): logged as an alert until the code enters OPERATIONAL_ALERTS.
      onMismatch: (mismatch) => {
        logger.error('alert', { alert: 'DAILY_CLOSE_RECOMPUTE_MISMATCH', operatorId: mismatch.operatorId, day: mismatch.day, closeFingerprint: mismatch.closeFingerprint, recomputedFingerprint: mismatch.recomputedFingerprint });
      },
      onError: (error) => {
        logger.warn('reports_closer_failed', { error: describe(error) });
      },
    });
    closers.push(stopCloser);
    await server.listen({ host: config.host, port: config.port });
    const address = server.server.address();
    const port = address !== null && typeof address === 'object' ? address.port : config.port;
    const url = `http://${config.host.includes(':') ? `[${config.host}]` : config.host}:${String(port)}`;
    logger.info('process_started', { url, consumer: config.instanceId });

    let stopping: Promise<void> | null = null;
    return {
      config,
      url,
      service,
      measures,
      stop: () => {
        stopping ??= (async () => {
          logger.info('process_stopping', {});
          await closeAll();
          logger.info('process_stopped', {});
        })();
        return stopping;
      },
    };
  } catch (error) {
    logger.error('process_start_failed', { error: error instanceof ProcessConfigError ? error.code : describe(error) });
    await closeAll();
    throw error;
  }
}
