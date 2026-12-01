/**
 * Log output of the engine, injected (no `console.*`, CONVENTIONS §3).
 *
 * A context holds identifiers, states and counters only. The seed and the crash point of a
 * round never enter a log line before the round has crashed or has been voided (CONVENTIONS
 * §6): the state machine passes neither of them to a logger, at any time.
 */
export type LogContext = Readonly<Record<string, string | number | boolean | null>>;

export interface EngineLogger {
  info(event: string, context: LogContext): void;
  warn(event: string, context: LogContext): void;
  error(event: string, context: LogContext): void;
}

/** A logger that drops everything. */
export const silentLogger: EngineLogger = Object.freeze({
  info: (): void => undefined,
  warn: (): void => undefined,
  error: (): void => undefined,
});
