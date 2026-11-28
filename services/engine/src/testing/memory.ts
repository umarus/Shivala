import type { EngineEvent, PublicRoundSnapshot, ServerMessage } from '@shivala/protocol';

import type { EngineLogger, LogContext } from '../logger.js';
import type { EngineOutput, OutputSink } from '../output.js';

/** In-memory output sink: keeps every output, in order. Stand-in for the Redis adapters. */
export class MemoryOutput implements OutputSink {
  readonly outputs: EngineOutput[] = [];

  write(output: EngineOutput): void {
    this.outputs.push(output);
  }

  get events(): EngineEvent[] {
    return this.outputs.flatMap((output) => (output.kind === 'EVENT' ? [output.event] : []));
  }

  get messages(): ServerMessage[] {
    return this.outputs.flatMap((output) => (output.kind === 'BROADCAST' ? [output.envelope.message] : []));
  }

  get snapshots(): PublicRoundSnapshot[] {
    return this.outputs.flatMap((output) => (output.kind === 'SNAPSHOT' ? [output.snapshot] : []));
  }
}

export interface LogLine {
  readonly level: 'info' | 'warn' | 'error';
  readonly event: string;
  readonly context: LogContext;
}

/** In-memory logger: keeps every line, in order. */
export class MemoryLogger implements EngineLogger {
  readonly lines: LogLine[] = [];

  info(event: string, context: LogContext): void {
    this.lines.push({ level: 'info', event, context });
  }

  warn(event: string, context: LogContext): void {
    this.lines.push({ level: 'warn', event, context });
  }

  error(event: string, context: LogContext): void {
    this.lines.push({ level: 'error', event, context });
  }
}
