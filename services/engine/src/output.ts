import { chainCursorSchema, validate } from '@shivala/protocol';
import type {
  BetsEvent,
  BroadcastEnvelope,
  ChainCursor,
  EngineCommand,
  EngineEvent,
  PublicRoundSnapshot,
  ServerMessage,
} from '@shivala/protocol';
import type {
  BetsEvent as RoomBetsEvent,
  EngineCommand as RoomEngineCommand,
  EngineEvent as RoomEngineEvent,
  PublicRoundSnapshot as RoomPublicRoundSnapshot,
} from '@shivala/protocol/multi-operator';

import { SINGLE_OPERATOR_ROOM, validateBroadcast, validateEngineEvent, validatePlayState, validatePublicRoundSnapshot } from './room.js';
import type { EngineRoom, RoomBroadcastEnvelope, RoomPlayState } from './room.js';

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
 * - `PLAY_STATE` (engine of a room only, J6-K1): the state of the room, open or paused
 *   (`roomRedisKeys(roomId).playState`, D-107).
 *
 * `EngineOutput` is the single-operator contract (the default); `RoomEngineOutput` the contract
 * of a room (`room.ts`): the same outputs, with `roomId`, and the state of the room.
 *
 * The Redis adapter that carries these outputs is `redis/engine-writer.ts` (J2-K3).
 */
export type EngineOutput =
  | { readonly kind: 'CHAIN_CURSOR'; readonly cursor: ChainCursor }
  | { readonly kind: 'EVENT'; readonly event: EngineEvent }
  | { readonly kind: 'SNAPSHOT'; readonly snapshot: PublicRoundSnapshot }
  | { readonly kind: 'BROADCAST'; readonly envelope: BroadcastEnvelope<ServerMessage> };

export type RoomEngineOutput =
  | { readonly kind: 'CHAIN_CURSOR'; readonly cursor: ChainCursor }
  | { readonly kind: 'EVENT'; readonly event: RoomEngineEvent }
  | { readonly kind: 'SNAPSHOT'; readonly snapshot: RoomPublicRoundSnapshot }
  | { readonly kind: 'BROADCAST'; readonly envelope: RoomBroadcastEnvelope }
  | { readonly kind: 'PLAY_STATE'; readonly playState: RoomPlayState };

export type AnyEngineOutput = EngineOutput | RoomEngineOutput;

/** Where the outputs go. Injected; synchronous, so that the machine stays pure and ordered. */
export interface OutputSink {
  write(output: AnyEngineOutput): void;
}

/**
 * What the state machine receives: the durable events of the bets service and the commands of
 * the gateways. The adapter that reads them (J2-K3) validates each one against its schema
 * before it hands it over, and calls `RoundMachine.handle` synchronously for each: the
 * machine takes the reception time first thing (D-013).
 */
export type EngineInput = BetsEvent | EngineCommand;
/** What the engine of a room receives (`@shivala/protocol/multi-operator`), pause and resume included. */
export type RoomEngineInput = RoomBetsEvent | RoomEngineCommand;
export type AnyEngineInput = EngineInput | RoomEngineInput;

/** A programming error of the engine: an output that does not match its contract. */
export class EngineInvariantError extends Error {
  constructor(what: string, paths: readonly string[]) {
    // Paths only, never the issue messages: a message could quote the faulty value.
    super(`engine output rejected by its schema: ${what} [${paths.join(', ')}]`);
    this.name = 'EngineInvariantError';
  }
}

/**
 * Validates an output against its contract — the one of `room`, single-operator by default —
 * before it leaves the machine (D-053 for the broadcast messages). Throws `EngineInvariantError`
 * on a mismatch: that is a bug, never an expected situation.
 */
export function assertValidOutput(output: AnyEngineOutput, room: EngineRoom = SINGLE_OPERATOR_ROOM): void {
  switch (output.kind) {
    case 'CHAIN_CURSOR':
      return check('chain cursor', validate(chainCursorSchema, output.cursor));
    case 'EVENT':
      return check(output.event.type, validateEngineEvent(room, output.event));
    case 'SNAPSHOT':
      return check(`snapshot ${output.snapshot.state}`, validatePublicRoundSnapshot(room, output.snapshot));
    case 'BROADCAST':
      return check(output.envelope.message.type, validateBroadcast(room, output.envelope));
    case 'PLAY_STATE':
      return check(`play state ${output.playState.state}`, validatePlayState(room, output.playState));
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
