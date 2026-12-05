import { deriveTxId } from '@shivala/protocol';
import type { PlayerId, TxId } from '@shivala/protocol';
import { SIMULATED_INTEGRATION_DEFAULTS } from '@shivala/protocol/simulated';
import type { DemoAccount, SimulatedIntegrationSettings } from '@shivala/protocol/simulated';

import type {
  BalanceRequest,
  BalanceResponse,
  CreditRequest,
  CreditResponse,
  DebitRequest,
  DebitResponse,
  RollbackRequest,
  RollbackResponse,
  SessionValidateRequest,
  SessionValidateResponse,
} from '../contract/schemas.js';

/**
 * Books of the simulated wallet: balances, sessions, and the memory of every `txId` (SPEC §6,
 * docs/WALLET-API.md §3 and §5). Pure and synchronous: no HTTP, no clock of its own, no
 * randomness. The HTTP layer (`simulated-wallet.ts`) checks signatures and shapes; this file
 * decides what a well-formed request does to the money.
 *
 * FOR TESTS AND DEVELOPMENT ONLY. Balances live in memory and vanish with the process.
 */

/**
 * D-051 — what the wallet answers to the rollback of a debit it never applied (never received,
 * or refused).
 * - `OK_WITHOUT_MOVEMENT` (default, what the game asks of the real wallet): `OK`, no movement,
 *   and the rollback is REMEMBERED: the debit can never be applied afterwards.
 * - `DEBIT_NOT_FOUND`: refusal, and nothing is remembered: a debit that arrives later is an
 *   ordinary debit.
 */
export const UNKNOWN_DEBIT_ROLLBACK_MODES = ['OK_WITHOUT_MOVEMENT', 'DEBIT_NOT_FOUND'] as const;
export type UnknownDebitRollbackMode = (typeof UNKNOWN_DEBIT_ROLLBACK_MODES)[number];

/**
 * D-051 — what happens to a debit that reaches the wallet AFTER a remembered rollback.
 * - `REFUSED` (default): `REFUSED` / `DEBIT_ROLLED_BACK`, no movement.
 * - `APPLIED`: the debit is applied although it was cancelled. The game cannot be right
 *   against such a wallet; this mode exists so that the reconciliation tests have a real
 *   discrepancy to find (J3-M2, J5-S3).
 */
export const LATE_DEBIT_MODES = ['REFUSED', 'APPLIED'] as const;
export type LateDebitMode = (typeof LATE_DEBIT_MODES)[number];

/**
 * The provisional answers of the simulator to P-1, P-2 and P-3 (D-098): the settings of the
 * contract `simulatedIntegrationSettingsSchema`, less the life of a token, which belongs to
 * the platform. Their values and defaults are those of the contract (a test proves it).
 */
export interface SimulatedWalletSettings {
  /** P-3, first half (D-051). */
  unknownDebitRollback: UnknownDebitRollbackMode;
  /** P-3, second half (D-051, gap EC-21). */
  lateDebit: LateDebitMode;
  /** P-1 — the object returned as `limits` by `POST /session/validate`. The game carries it and reads no field of it. */
  sessionLimits: SimulatedIntegrationSettings['sessionLimits'];
  /** P-2 — one balance of real money: a stake is debited from it, a gain credited to it in full. The only value. */
  stakeFunding: SimulatedIntegrationSettings['stakeFunding'];
}

export const DEFAULT_SIMULATED_WALLET_SETTINGS: Readonly<SimulatedWalletSettings> = Object.freeze({
  unknownDebitRollback: SIMULATED_INTEGRATION_DEFAULTS.unknownDebitRollback,
  lateDebit: SIMULATED_INTEGRATION_DEFAULTS.lateDebit,
  sessionLimits: SIMULATED_INTEGRATION_DEFAULTS.sessionLimits,
  stakeFunding: SIMULATED_INTEGRATION_DEFAULTS.stakeFunding,
});

/**
 * What the ledger asks about a token it did not register itself: the player a valid simulated
 * session token names, or the refusal of `POST /session/validate`. Given by the simulated
 * wallet (`session-token.ts`); the ledger holds no cryptography.
 */
export type SessionTokenReader = (
  token: string,
  nowMs: number,
) => { readonly ok: true; readonly playerId: PlayerId } | { readonly ok: false; readonly code: 'SESSION_INVALID' | 'SESSION_EXPIRED' };

/** One movement actually applied to a balance. What a reconciliation would read. */
export interface SimulatedMovement {
  readonly txId: TxId;
  readonly type: 'DEBIT' | 'CREDIT' | 'ROLLBACK';
  readonly playerId: PlayerId;
  /** Positive integer of XOF. A debit lowers the balance; a credit and a rollback raise it. */
  readonly amount: number;
  readonly balanceAfter: number;
  /** `true` for a debit applied although its rollback had been remembered (`lateDebit: 'APPLIED'`). */
  readonly appliedAfterRollback: boolean;
  /** Wall-clock instant the movement was applied, Unix ms (the clock given to the ledger). For the reconciliation (J3-M2). */
  readonly appliedAtMs: number;
}

/** Final answer of a money call, or `CONFLICT` when the `txId` was seen with another content. */
export type LedgerAnswer<TResponse> = { readonly kind: 'ANSWER'; readonly response: TResponse } | { readonly kind: 'TX_ID_CONFLICT' };

interface Player {
  balance: number;
  blocked: boolean;
}

interface Session {
  readonly playerId: PlayerId;
  /** Wall-clock instant after which the token is expired, or `null` when it never expires. */
  readonly expiresAtMs: number | null;
}

interface AppliedDebit {
  readonly playerId: PlayerId;
  readonly amount: number;
  rolledBack: boolean;
  credited: boolean;
}

interface RememberedAnswer {
  readonly fingerprint: string;
  readonly response: unknown;
}

const assertAmount = (amount: number, label: string): void => {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new RangeError(`simulated wallet: ${label} must be a non-negative integer of XOF`);
  }
};

/** Same content, same text: keys sorted, so that field order never makes two requests differ. */
const fingerprintOf = (request: Readonly<Record<string, unknown>>): string =>
  JSON.stringify(Object.keys(request).sort().map((key) => [key, request[key]]));

export class SimulatedWalletLedger {
  readonly settings: SimulatedWalletSettings;
  readonly #players = new Map<PlayerId, Player>();
  readonly #sessions = new Map<string, Session>();
  /** First final answer of every `txId` (WALLET-API §5, rules 1 and 2). */
  readonly #answers = new Map<TxId, RememberedAnswer>();
  /** Debits that moved money, by their `txId`. */
  readonly #debits = new Map<TxId, AppliedDebit>();
  /** Debit `txId`s whose rollback was remembered although no debit was applied (D-051). */
  readonly #cancelledBeforeApplied = new Set<TxId>();
  readonly #movements: SimulatedMovement[] = [];
  /** Demonstration accounts (D-098), by player: what `ensureDemoAccount` created or found. */
  readonly #demoAccounts = new Map<PlayerId, DemoAccount>();
  readonly #readSessionToken: SessionTokenReader | null;
  readonly #nowMs: () => number;

  /** `nowMs`: the wall clock that dates the movements (J3-M2); given by the HTTP layer or the test. */
  constructor(
    settings: Readonly<Partial<SimulatedWalletSettings>> = DEFAULT_SIMULATED_WALLET_SETTINGS,
    readSessionToken: SessionTokenReader | null = null,
    nowMs: () => number = () => Date.now(),
  ) {
    this.settings = { ...DEFAULT_SIMULATED_WALLET_SETTINGS, ...settings };
    this.#readSessionToken = readSessionToken;
    this.#nowMs = nowMs;
  }

  // --- Demonstration accounts (D-098) ---------------------------------------

  /**
   * Creation of a demonstration account, IDEMPOTENT: an account that does not exist is created
   * with its opening balance; an account that exists keeps its balance. Returns `true` when it
   * created the account.
   */
  ensureDemoAccount(account: DemoAccount): boolean {
    assertAmount(account.openingBalance, 'opening balance');
    this.#demoAccounts.set(account.playerId, { ...account });
    if (this.#players.has(account.playerId)) {
      return false;
    }
    this.#players.set(account.playerId, { balance: account.openingBalance, blocked: false });
    return true;
  }

  /**
   * Reset of a demonstration account: its balance returns to the opening balance. THE MEMORY
   * OF THE `txId` IS KEPT: a movement replayed afterwards still receives its first answer and
   * moves nothing. The list of movements is kept too; the reset itself is not a movement.
   */
  resetDemoAccount(playerId: PlayerId): void {
    const account = this.#demoAccounts.get(playerId);
    const player = this.#players.get(playerId);
    if (account === undefined || player === undefined) {
      throw new RangeError('simulated wallet: not a demonstration account');
    }
    player.balance = account.openingBalance;
  }

  demoAccounts(): readonly DemoAccount[] {
    return [...this.#demoAccounts.values()].map((account) => ({ ...account }));
  }

  // --- Test control: players and sessions -----------------------------------

  /** Creates a player, or replaces its balance. */
  setBalance(playerId: PlayerId, balance: number): void {
    assertAmount(balance, 'balance');
    const player = this.#players.get(playerId);
    if (player === undefined) {
      this.#players.set(playerId, { balance, blocked: false });
    } else {
      player.balance = balance;
    }
  }

  setBlocked(playerId: PlayerId, blocked: boolean): void {
    const player = this.#players.get(playerId);
    if (player === undefined) {
      throw new RangeError('simulated wallet: unknown player');
    }
    player.blocked = blocked;
  }

  /** Balance of a player, or `null` when the wallet does not know it. */
  balanceOf(playerId: PlayerId): number | null {
    return this.#players.get(playerId)?.balance ?? null;
  }

  /** Registers a test session token. `expiresAtMs: null` never expires. */
  setSession(token: string, playerId: PlayerId, expiresAtMs: number | null = null): void {
    this.#sessions.set(token, { playerId, expiresAtMs });
  }

  revokeSession(token: string): void {
    this.#sessions.delete(token);
  }

  /** Every movement applied to a balance, in order. Refusals and replays are not movements. */
  movements(): readonly SimulatedMovement[] {
    return [...this.#movements];
  }

  /**
   * J3-M2 — a movement DELETED BY HAND from the books, as a careless operator of a real wallet
   * could: the balance is left as it is, only the line of the statement disappears. Exists for
   * the reconciliation tests (the discrepancy must be found and named). Returns `true` when a
   * movement of that `txId` was removed.
   */
  deleteMovementByHand(txId: TxId): boolean {
    const index = this.#movements.findIndex((movement) => movement.txId === txId);
    if (index < 0) return false;
    this.#movements.splice(index, 1);
    return true;
  }

  // --- The five calls --------------------------------------------------------

  validateSession(request: SessionValidateRequest, nowMs: number): SessionValidateResponse {
    const session = this.#sessions.get(request.token);
    let playerId: PlayerId;
    if (session !== undefined) {
      // A token registered by a test (`setSession`).
      if (session.expiresAtMs !== null && nowMs >= session.expiresAtMs) {
        return { outcome: 'REFUSED', code: 'SESSION_EXPIRED' };
      }
      playerId = session.playerId;
    } else {
      // A token of the simulated platform (D-096): signed, alive, and of a demonstration account.
      const read = this.#readSessionToken?.(request.token, nowMs) ?? ({ ok: false, code: 'SESSION_INVALID' } as const);
      if (!read.ok) {
        return { outcome: 'REFUSED', code: read.code };
      }
      if (!this.#demoAccounts.has(read.playerId)) {
        return { outcome: 'REFUSED', code: 'SESSION_INVALID' };
      }
      playerId = read.playerId;
    }
    const player = this.#players.get(playerId);
    if (player === undefined) {
      return { outcome: 'REFUSED', code: 'SESSION_INVALID' };
    }
    if (player.blocked) {
      return { outcome: 'REFUSED', code: 'PLAYER_BLOCKED' };
    }
    return { outcome: 'OK', playerId, currency: 'XOF', limits: this.settings.sessionLimits };
  }

  balance(request: BalanceRequest): BalanceResponse {
    const player = this.#players.get(request.playerId);
    return player === undefined ? { outcome: 'REFUSED', code: 'PLAYER_NOT_FOUND' } : { outcome: 'OK', balance: player.balance };
  }

  debit(request: DebitRequest): LedgerAnswer<DebitResponse> {
    return this.#once(request.txId, request, () => {
      const lateAfterRollback = this.#cancelledBeforeApplied.has(request.txId);
      if (lateAfterRollback && this.settings.lateDebit === 'REFUSED') {
        return { outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' };
      }
      const player = this.#players.get(request.playerId);
      if (player === undefined) {
        return { outcome: 'REFUSED', code: 'PLAYER_NOT_FOUND' };
      }
      if (player.blocked) {
        return { outcome: 'REFUSED', code: 'PLAYER_BLOCKED' };
      }
      if (player.balance < request.amount) {
        return { outcome: 'REFUSED', code: 'INSUFFICIENT_FUNDS' };
      }
      player.balance -= request.amount;
      this.#debits.set(request.txId, { playerId: request.playerId, amount: request.amount, rolledBack: false, credited: false });
      this.#record(request.txId, 'DEBIT', request.playerId, request.amount, player.balance, lateAfterRollback);
      return { outcome: 'OK', txId: request.txId, balance: player.balance };
    });
  }

  credit(request: CreditRequest): LedgerAnswer<CreditResponse> {
    return this.#once(request.txId, request, () => {
      const debitTxId = deriveTxId(request.betId, 'DEBIT');
      const debit = this.#debits.get(debitTxId);
      const player = this.#players.get(request.playerId);
      // The bet is what ties a credit to its debit: same bet, same player.
      if (debit === undefined || debit.playerId !== request.playerId || player === undefined) {
        return this.#cancelledBeforeApplied.has(debitTxId)
          ? { outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' }
          : { outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' };
      }
      if (debit.rolledBack) {
        return { outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' };
      }
      // Always accepted for a debited bet, whatever the state of the player now (SPEC §6).
      player.balance += request.amount;
      debit.credited = true;
      this.#record(request.txId, 'CREDIT', request.playerId, request.amount, player.balance, false);
      return { outcome: 'OK', txId: request.txId, balance: player.balance };
    });
  }

  rollback(request: RollbackRequest): LedgerAnswer<RollbackResponse> {
    return this.#once(request.txId, request, () => {
      const player = this.#players.get(request.playerId);
      const debit = this.#debits.get(request.originalTxId);
      if (player === undefined || (debit !== undefined && debit.playerId !== request.playerId)) {
        return { outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' };
      }
      if (debit === undefined) {
        // Never received, or refused (D-051). `txId` already answered are handled by `#once`.
        if (this.settings.unknownDebitRollback === 'DEBIT_NOT_FOUND') {
          return { outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' };
        }
        this.#cancelledBeforeApplied.add(request.originalTxId);
        // A refused debit stays refused if replayed; a debit never seen will be refused or
        // applied by `debit`, according to `lateDebit`.
        return { outcome: 'OK', txId: request.txId, originalTxId: request.originalTxId, balance: player.balance };
      }
      if (debit.credited) {
        return { outcome: 'REFUSED', code: 'DEBIT_ALREADY_CREDITED' };
      }
      player.balance += debit.amount;
      debit.rolledBack = true;
      this.#record(request.txId, 'ROLLBACK', request.playerId, debit.amount, player.balance, false);
      return { outcome: 'OK', txId: request.txId, originalTxId: request.originalTxId, balance: player.balance };
    });
  }

  /**
   * Idempotence by `txId` (WALLET-API §5): the first final answer is remembered with the
   * content of its request and returned as is to any replay, without any movement. The same
   * `txId` with another content is a conflict and changes nothing.
   */
  #once<TResponse>(txId: TxId, request: Readonly<Record<string, unknown>>, apply: () => TResponse): LedgerAnswer<TResponse> {
    const fingerprint = fingerprintOf(request);
    const remembered = this.#answers.get(txId);
    if (remembered !== undefined) {
      return remembered.fingerprint === fingerprint
        ? { kind: 'ANSWER', response: remembered.response as TResponse }
        : { kind: 'TX_ID_CONFLICT' };
    }
    const response = apply();
    this.#answers.set(txId, { fingerprint, response });
    return { kind: 'ANSWER', response };
  }

  #record(txId: TxId, type: SimulatedMovement['type'], playerId: PlayerId, amount: number, balanceAfter: number, appliedAfterRollback: boolean): void {
    this.#movements.push({ txId, type, playerId, amount, balanceAfter, appliedAfterRollback, appliedAtMs: this.#nowMs() });
  }
}
