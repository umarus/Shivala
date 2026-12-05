import type { AddressInfo } from 'node:net';

import { Redis } from 'ioredis';

import type { BackofficeConfig } from './config.js';
import type { Deps } from './context.js';
import { Database } from './database.js';
import { sweepExpiredRequests } from './handlers/change-requests.js';
import { HANDLERS } from './handlers/index.js';
import { liveDashboard } from './handlers/live.js';
import type { BackofficeLogger } from './logger.js';
import { errorName } from './logger.js';
import { createBetsOps, unavailableBetsOps } from './ops-client.js';
import type { BetsOps } from './ops-client.js';
import { createBackofficeRedis } from './redis-ports.js';
import { createBackofficeServer } from './server.js';

export interface RunningBackofficeApi {
  readonly deps: Deps;
  /** `http://host:port` the server listens on. */
  readonly url: string;
  close(): Promise<void>;
}

export interface StartOptions {
  readonly config: BackofficeConfig;
  readonly logger: BackofficeLogger;
  /** Replaces the client of the bets service (tests). */
  readonly ops?: BetsOps;
  readonly nowMs?: () => number;
  /** Clock of the one-time codes (tests); default: `nowMs`. */
  readonly totpNowMs?: () => number;
  /** Expiry of the requests at two people; default every minute, `null` for never (tests). */
  readonly sweepIntervalMs?: number | null;
  /** Replaces the broadcast channel of the room (tests). */
  readonly broadcastChannel?: string;
}

/** Starts the service: database pool, Redis, HTTP server, expiry of the requests. */
export async function startBackofficeApi(options: StartOptions): Promise<RunningBackofficeApi> {
  const { config, logger } = options;
  const redis = new Redis(config.redisUrl, { connectionName: 'shivala-backoffice-api', lazyConnect: true, maxRetriesPerRequest: 2 });
  redis.on('error', (error) => logger.warn('redis_error', { error: errorName(error) }));
  await redis.connect();
  const db = new Database(config.databaseUrl);
  const deps: Deps = {
    config,
    db,
    redis: createBackofficeRedis(redis, options.broadcastChannel === undefined ? {} : { broadcastChannel: options.broadcastChannel }),
    ops: options.ops ?? (config.betsOps === null ? unavailableBetsOps : createBetsOps(config.betsOps)),
    logger,
    nowMs: options.nowMs ?? Date.now,
    totpNowMs: options.totpNowMs ?? options.nowMs ?? Date.now,
  };
  const { server, stopStreams } = createBackofficeServer(deps, HANDLERS, { dashboard: liveDashboard });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => resolve());
  });
  const address = server.address() as AddressInfo;
  const sweepMs = options.sweepIntervalMs === undefined ? 60_000 : options.sweepIntervalMs;
  const sweeper =
    sweepMs === null
      ? null
      : setInterval(() => {
          sweepExpiredRequests(deps).catch((error: unknown) => logger.warn('expiry_sweep_failed', { error: errorName(error) }));
        }, sweepMs);
  sweeper?.unref();
  logger.info('backoffice_api_started', { host: config.host, port: address.port, development: config.development, betsOps: config.betsOps !== null || options.ops !== undefined });
  return {
    deps,
    url: `http://${config.host.includes(':') ? `[${config.host}]` : config.host}:${String(address.port)}`,
    async close() {
      if (sweeper !== null) clearInterval(sweeper);
      stopStreams();
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeAllConnections();
      await closed;
      await db.close();
      await redis.quit().catch(() => undefined);
    },
  };
}
