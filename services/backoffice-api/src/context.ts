import type { BackofficeConfig } from './config.js';
import type { Database } from './database.js';
import type { BackofficeLogger } from './logger.js';
import type { BetsOps } from './ops-client.js';
import type { BackofficeRedis } from './redis-ports.js';

/** What every part of the service is given (no global state: the tests build their own). */
export interface Deps {
  readonly config: BackofficeConfig;
  readonly db: Database;
  readonly redis: BackofficeRedis;
  readonly ops: BetsOps;
  readonly logger: BackofficeLogger;
  /** Wall clock (one-time codes, answers' `asOfMs`). Instants written in the base are the base's. */
  readonly nowMs: () => number;
  /** Clock of the one-time codes: the wall clock, except in the tests (a code is good once per step). */
  readonly totpNowMs: () => number;
}
