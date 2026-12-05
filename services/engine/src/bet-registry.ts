import type { BetsBetPlaced } from '@shivala/protocol';
import type { BetsBetPlaced as RoomBetsBetPlaced } from '@shivala/protocol/multi-operator';

/**
 * In-memory registry of the bets of the current round (ARCHITECTURE §5.1), fed by the bets
 * service through `bets.bet_placed` and `bets.cancel_requested`.
 *
 * Indexed by `betId` only: the engine enforces no uniqueness per player and slot (D-054);
 * after a withdrawal, another bet of the same player on the same slot registers normally.
 *
 * It lets the machine answer each submission exactly once (D-035), count the bets at the
 * start of the run, and decide each cashout once: a bet is `ACTIVE` until it is withdrawn or
 * cashed out (manual, automatic at `autoCashoutCents`, forced at `forcedCashoutCents`, or at
 * the maximum multiplier: J2-K2).
 */
export interface RegisteredBet {
  readonly betId: string;
  /**
   * Operator of the player (engine of a room, D-101): a bet is owned by the couple (operator,
   * player). `null` (or absent) in the single-operator contract, where a player is named by `playerId` alone.
   */
  readonly operatorId?: string | null;
  readonly playerId: string;
  readonly slot: 1 | 2;
  /**
   * Stake: an integer opaque to the engine (XOF in the single-operator contract, minor units of
   * the operator's currency in a room, D-114). The engine does no money arithmetic with it
   * (ARCHITECTURE §8.4).
   */
  readonly amount: number;
  readonly autoCashoutCents: number | null;
  readonly forcedCashoutCents: number;
}

export type RegisteredBetStatus = 'ACTIVE' | 'UNREGISTERED' | 'CASHED';

export type UnregisterOutcome = 'UNREGISTERED' | 'BET_NOT_FOUND' | 'BET_NOT_ACTIVE';

interface Entry {
  readonly bet: RegisteredBet;
  status: RegisteredBetStatus;
}

export class BetRegistry {
  readonly #entries = new Map<string, Entry>();
  #activeCount = 0;

  /** Registers a bet. Returns `false`, and changes nothing, when the `betId` is already known. */
  register(placed: BetsBetPlaced | RoomBetsBetPlaced): boolean {
    if (this.#entries.has(placed.betId)) {
      return false;
    }
    const bet: RegisteredBet = Object.freeze({
      betId: placed.betId,
      ...('operatorId' in placed ? { operatorId: placed.operatorId } : {}),
      playerId: placed.playerId,
      slot: placed.slot,
      amount: placed.amount,
      autoCashoutCents: placed.autoCashoutCents,
      forcedCashoutCents: placed.forcedCashoutCents,
    });
    this.#entries.set(bet.betId, { bet, status: 'ACTIVE' });
    this.#activeCount += 1;
    return true;
  }

  /**
   * Withdraws an active bet of the player (`operatorId`, `playerId`). A bet of another player —
   * or of the same identifier at another operator — is reported as not found.
   */
  unregister(betId: string, playerId: string, operatorId: string | null = null): UnregisterOutcome {
    const entry = this.#entries.get(betId);
    if (entry === undefined || !isOwnedBy(entry.bet, playerId, operatorId)) {
      return 'BET_NOT_FOUND';
    }
    if (entry.status !== 'ACTIVE') {
      return 'BET_NOT_ACTIVE';
    }
    entry.status = 'UNREGISTERED';
    this.#activeCount -= 1;
    return 'UNREGISTERED';
  }

  /** Marks an active bet as cashed out. Returns `false` when the bet is unknown or not active. */
  markCashed(betId: string): boolean {
    const entry = this.#entries.get(betId);
    if (entry === undefined || entry.status !== 'ACTIVE') {
      return false;
    }
    entry.status = 'CASHED';
    this.#activeCount -= 1;
    return true;
  }

  get(betId: string): RegisteredBet | undefined {
    return this.#entries.get(betId)?.bet;
  }

  statusOf(betId: string): RegisteredBetStatus | undefined {
    return this.#entries.get(betId)?.status;
  }

  /** Number of bets that play: registered and neither withdrawn nor cashed out. */
  get activeCount(): number {
    return this.#activeCount;
  }

  /** The active bets, in registration order. */
  activeBets(): readonly RegisteredBet[] {
    const active: RegisteredBet[] = [];
    for (const entry of this.#entries.values()) {
      if (entry.status === 'ACTIVE') {
        active.push(entry.bet);
      }
    }
    return active;
  }

  clear(): void {
    this.#entries.clear();
    this.#activeCount = 0;
  }
}

/** Whether the bet belongs to the player (`operatorId`, `playerId`): both must match (D-101). */
export function isOwnedBy(bet: RegisteredBet, playerId: string, operatorId: string | null): boolean {
  return bet.playerId === playerId && (bet.operatorId ?? null) === operatorId;
}
