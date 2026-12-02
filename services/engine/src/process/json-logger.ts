import { isoTimestamp } from '../clock.js';
import type { EngineLogger, LogContext } from '../logger.js';
import type { LogLevel } from './config.js';

/**
 * The log of the engine process: ONE JSON OBJECT PER LINE (PLAN J3-K2, CONVENTIONS §3).
 *
 *   {"ts":"2026-12-02T12:00:00.000Z","level":"info","service":"engine","event":"round_opened",...}
 *
 * It adds nothing to what it is given but the time, the level and the name of the service. The
 * engine hands a logger identifiers, states, counters and codes only (`logger.ts`): the seed
 * and the crash point of a round never reach this file, before or after the round has ended.
 * A context key can never overwrite `ts`, `level`, `service` or `event`.
 */

const RANK: Readonly<Record<LogLevel, number>> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface JsonLoggerOptions {
  /** Receives one complete line, without the final newline. */
  readonly write: (line: string) => void;
  /** Wall-clock time in milliseconds: the injected clock of the process (display only). */
  readonly nowMs: () => number;
  readonly level: LogLevel;
}

export function createJsonLogger(options: JsonLoggerOptions): EngineLogger {
  const threshold = RANK[options.level];
  const emit = (level: 'info' | 'warn' | 'error', event: string, context: LogContext): void => {
    if (RANK[level] < threshold) {
      return;
    }
    const line = { ...context, ts: isoTimestamp(options.nowMs()), level, service: 'engine', event };
    // Head first, for people who read the lines; the context cannot shadow the four head fields.
    options.write(JSON.stringify(line, ['ts', 'level', 'service', 'event', ...Object.keys(context).filter((key) => !(key in HEAD))]));
  };
  return Object.freeze({
    info: (event: string, context: LogContext): void => emit('info', event, context),
    warn: (event: string, context: LogContext): void => emit('warn', event, context),
    error: (event: string, context: LogContext): void => emit('error', event, context),
  });
}

const HEAD = { ts: true, level: true, service: true, event: true } as const;
