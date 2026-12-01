import {
  broadcastEnvelopeSchema,
  chainCursorSchema,
  engineEventSchema,
  publicRoundSnapshotSchema,
  serverMessageSchema,
  validate,
} from '@shivala/protocol';
import type {
  BetsEvent,
  BroadcastEnvelope,
  ChainCursor,
  EngineCommand,
  EngineEvent,
  PublicRoundSnapshot,
  ServerMessage,
} from '@shivala/protocol';

/**
 * Everything the state machine sends out, as ONE ordered sequence. The order is part of the
 * contract: the chain cursor is written before the round it belongs to is announced (D-030),
 * a `MAX_MULTIPLIER` cashout decision precedes the crash of its round (D-019, D-062).
 *
 * - `CHAIN_CURSOR`: position in the seed chain (`REDIS_KEYS.chainCursor`).
 * - `EVENT`: durable event for the bets service (`REDIS_STREAMS.engineEvents`), numbered with
 *   `engineEpoch` and `seq` (D-058, D-059).
 * - `SNAPSHOT`: public state of the round (`REDIS_KEYS.roundSnapshot`), for `state.sync`.
 * - `BROADCAST`: a ready-made server -> client message (`REDIS_PUBSUB_CHANNELS.broadcast`).
 *
 * The Redis adapter that carries these outputs is `redis/engine-writer.ts` (J2-K3).
 */
export type EngineOutput =
  | { readonly kind: 'CHAIN_CURSOR'; readonly cursor: ChainCursor }
  | { readonly kind: 'EVENT'; readonly event: EngineEvent }
  | { readonly kind: 'SNAPSHOT'; readonly snapshot: PublicRoundSnapshot }
  | { readonly kind: 'BROADCAST'; readonly envelope: BroadcastEnvelope<ServerMessage> };

/** Where the outputs go. Injected; synchronous, so that the machine stays pure and ordered. */
export interface OutputSink {
  write(output: EngineOutput): void;
}

/**
 * What the state machine receives: the durable events of the bets service and the commands of
 * the gateways. The adapter that reads them (J2-K3) validates each one against its schema
 * before it hands it over, and calls `RoundMachine.handle` synchronously for each: the
 * machine takes the reception time first thing (D-013).
 */
export type EngineInput = BetsEvent | EngineCommand;

/** A programming error of the engine: an output that does not match its contract. */
export class EngineInvariantError extends Error {
  constructor(what: string, paths: readonly string[]) {
    // Paths only, never the issue messages: a message could quote the faulty value.
    super(`engine output rejected by its schema: ${what} [${paths.join(', ')}]`);
    this.name = 'EngineInvariantError';
  }
}

const broadcastSchema = broadcastEnvelopeSchema(serverMessageSchema);

/**
 * Validates an output against its contract before it leaves the machine (D-053 for the
 * broadcast messages). Throws `EngineInvariantError` on a mismatch: that is a bug, never an
 * expected situation.
 */
export function assertValidOutput(output: EngineOutput): void {
  switch (output.kind) {
    case 'CHAIN_CURSOR':
      return check('chain cursor', validate(chainCursorSchema, output.cursor));
    case 'EVENT':
      return check(output.event.type, validate(engineEventSchema, output.event));
    case 'SNAPSHOT':
      return check(`snapshot ${output.snapshot.state}`, validate(publicRoundSnapshotSchema, output.snapshot));
    case 'BROADCAST':
      return check(output.envelope.message.type, validate(broadcastSchema, output.envelope));
    default: {
      const unreachable: never = output;
      throw new EngineInvariantError('unknown output kind', [String(unreachable)]);
    }
  }
}

function check(what: string, result: { readonly ok: true } | { readonly ok: false; readonly error: readonly { readonly path: string }[] }): void {
  if (!result.ok) {
    throw new EngineInvariantError(
      what,
      result.error.map((issue) => issue.path),
    );
  }
}
