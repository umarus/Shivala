/**
 * Journal of the gateway: one JSON object per line on the standard output.
 *
 * WHAT NEVER GOES IN A LINE: a session token (D-096), a secret, a signature, the content of a
 * message of a player. A context holds identifiers and stable codes only; the callers of this
 * module are the ones that keep that promise, and `gateway.secrecy.test.ts` checks it.
 */
export type LogContext = Readonly<Record<string, string | number | boolean | null | undefined>>;

export interface GatewayLogger {
  debug(event: string, context?: LogContext): void;
  info(event: string, context?: LogContext): void;
  warn(event: string, context?: LogContext): void;
  error(event: string, context?: LogContext): void;
}

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export const silentLogger: GatewayLogger = Object.freeze({
  debug: (): void => undefined,
  info: (): void => undefined,
  warn: (): void => undefined,
  error: (): void => undefined,
});

export interface JsonLoggerOptions {
  /** Lowest level written. Default `info`. */
  readonly level?: LogLevel;
  /** Where a line goes. Default: the standard output of the process. */
  readonly write?: (line: string) => void;
  /** Wall clock of the `ts` field. */
  readonly nowMs?: () => number;
  /** Fields added to every line (`gatewayId`). */
  readonly base?: LogContext;
}

export function createJsonLogger(options: JsonLoggerOptions = {}): GatewayLogger {
  const threshold = LOG_LEVELS.indexOf(options.level ?? 'info');
  const write = options.write ?? ((line: string): void => void process.stdout.write(`${line}\n`));
  const nowMs = options.nowMs ?? ((): number => Date.now());
  const at =
    (level: LogLevel) =>
    (event: string, context: LogContext = {}): void => {
      if (LOG_LEVELS.indexOf(level) < threshold) return;
      write(JSON.stringify({ ts: new Date(nowMs()).toISOString(), level, service: 'gateway', event, ...options.base, ...context }));
    };
  return { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
}

/** Name of an error, for a log line: never its message, which may quote a value. */
export function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown';
}
