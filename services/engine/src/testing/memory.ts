import type { EngineEvent, PublicRoundSnapshot, ServerMessage } from '@shivala/protocol';

import type { EngineLogger, LogContext } from '../logger.js';
import type { EngineEvent as RoomEngineEvent, PublicRoundSnapshot as RoomPublicRoundSnapshot } from '@shivala/protocol/multi-operator';

import type { EngineOutput, OutputSink, RoomEngineOutput } from '../output.js';
import type { RoomEngineServerMessage, RoomPlayState } from '../room.js';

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

/** In-memory output sink of the engine of a room (J6-K1): the contract of `@shivala/protocol/multi-operator`. */
export class RoomMemoryOutput implements OutputSink {
  readonly outputs: RoomEngineOutput[] = [];

  write(output: RoomEngineOutput): void {
    this.outputs.push(output);
  }

  get events(): RoomEngineEvent[] {
    return this.outputs.flatMap((output) => (output.kind === 'EVENT' ? [output.event] : []));
  }

  get messages(): RoomEngineServerMessage[] {
    return this.outputs.flatMap((output) => (output.kind === 'BROADCAST' ? [output.envelope.message] : []));
  }

  get snapshots(): RoomPublicRoundSnapshot[] {
    return this.outputs.flatMap((output) => (output.kind === 'SNAPSHOT' ? [output.snapshot] : []));
  }

  get playStates(): RoomPlayState[] {
    return this.outputs.flatMap((output) => (output.kind === 'PLAY_STATE' ? [output.playState] : []));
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
