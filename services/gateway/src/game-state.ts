import { formatPlayerRef } from '@shivala/protocol';
import type { PlayerRef, protocolV8 } from '@shivala/protocol';

import type { Envelope } from './versions.js';

type RoomState = protocolV8.GameState['room'];
type OperatorState = protocolV8.GameState['operator'];

/**
 * What this gateway knows of the state of the game (D-107): the room (open, pause requested,
 * paused), each operator (active, suspended), each excluded player. Fed by the `game.state`
 * messages of the broadcast (written by the back-office API, J6-Y2, and the engine, J6-K1),
 * read to build `state.sync`, to refuse a bet early (`GAME_SUSPENDED`, `PLAYER_EXCLUDED`) and to
 * refuse a launch.
 *
 * LIMIT, said: this is memory. A gateway that starts knows nothing until the next message; the
 * bets service, which refuses the bets of a suspended operator or an excluded player itself
 * (J6-M3), stays the rule. The durable source the gateway should read at start and at each
 * `state.sync` (the operator's state and the player's block, from `playerState`) is a request to
 * Awa (journal J6-Y1). The state of the room is read in Redis when the engine writes it
 * (`roomRedisKeys(roomId).playState`, J6-K1).
 */
export class GameStateBook {
  #room: RoomState = 'OPEN';
  readonly #suspended = new Set<string>();
  readonly #excluded = new Set<string>();

  /**
   * Takes a `game.state` envelope into account. `false` (and nothing changes) when the scope of
   * the message and its audience do not agree: a suspension must go to the players of its
   * operator, never to everyone.
   */
  apply(envelope: Envelope): boolean {
    const { audience, message } = envelope;
    if (message.type !== 'game.state') return true;
    switch (message.scope) {
      case 'ROOM':
        if (audience.kind !== 'ALL') return false;
        this.#room = message.state;
        return true;
      case 'OPERATOR':
        if (audience.kind !== 'OPERATOR') return false;
        if (message.state === 'SUSPENDED') this.#suspended.add(audience.operatorId);
        else this.#suspended.delete(audience.operatorId);
        return true;
      case 'PLAYER': {
        if (audience.kind !== 'PLAYER') return false;
        const key = formatPlayerRef(audience);
        if (message.state === 'EXCLUDED') this.#excluded.add(key);
        else this.#excluded.delete(key);
        return true;
      }
    }
  }

  operatorState(operatorId: string): OperatorState {
    return this.#suspended.has(operatorId) ? 'SUSPENDED' : 'ACTIVE';
  }

  isExcluded(player: PlayerRef): boolean {
    return this.#excluded.has(formatPlayerRef(player));
  }

  /** The three levels for one player; `room` overrides what the broadcast said when the engine's own record was read. */
  forPlayer(player: PlayerRef, room: RoomState | null = null): protocolV8.GameState {
    return { room: room ?? this.#room, operator: this.operatorState(player.operatorId), player: this.isExcluded(player) ? 'EXCLUDED' : 'ACTIVE' };
  }

  /** The code a new bet of this player is refused with as far as the gateway knows, or `null`. */
  refusalFor(player: PlayerRef): 'GAME_SUSPENDED' | 'PLAYER_EXCLUDED' | null {
    if (this.operatorState(player.operatorId) === 'SUSPENDED') return 'GAME_SUSPENDED';
    return this.isExcluded(player) ? 'PLAYER_EXCLUDED' : null;
  }
}
