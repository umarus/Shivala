import { PROTOCOL_VERSION } from '../net/protocol.js';
import type { ClientMessage, FeedBetMessage, FeedCashoutMessage, ServerMessage, StateSyncMessage } from '../net/protocol.js';
import type { ServerClock } from '../state/clock.js';
import { hasBetToConfirm, initialState, mayBet, playRefusal, reduce, slotOf } from '../state/store.js';
import type { ConnectionStatus, GameEvent, GameState, PendingPlace, Phase } from '../state/store.js';

/**
 * Glue between the connection and the local state (J4-I2, J4-I4): applies every message of
 * the server, sends the player's requests, and replays a request without answer WITH THE SAME
 * `requestId` (or the same `betId` for a cancellation). It takes no money decision.
 */

export interface ControllerDeps {
  /** Sends a request; `false` when the link is down (the request stays pending). */
  readonly send: (message: ClientMessage) => boolean;
  /** Drops the link and reconnects (PROTOCOL §6.8: a faulty `history.rounds`). */
  readonly reconnectNow: () => void;
  readonly clock: ServerClock;
  /** A version 4 UUID from the cryptographic generator: the ONLY source of a `requestId` (D-062, EC-49). */
  readonly newRequestId: () => string;
  readonly hashOfSeed: (seed: string) => string;
  readonly openRoundIdOf: (sync: StateSyncMessage) => string | null;
}

export type FeedMessage = FeedBetMessage | FeedCashoutMessage;

/** A pending request is replayed after this many heartbeats without answer. */
const REPLAY_AFTER_BEATS = 2;
/** After this many replays without any answer, a pending `bet.place` is given up on screen. */
const MAX_PLACE_REPLAYS = 6;
/** Heartbeats during which a bet "to confirm" is asked again before the client stops asking. */
const MAX_CONFIRM_POLLS = 20;
/** Mismatching heartbeats in a row before asking for the state (a `round.*` was missed). */
const MISMATCH_BEATS = 2;

const HEARTBEAT_STATES: Readonly<Record<Phase, readonly string[]>> = {
  BETTING: ['BETTING'],
  RUNNING: ['RUNNING'],
  CRASHED: ['CRASHED', 'SETTLED'],
  VOIDED: ['SETTLED', 'CRASHED'],
};

export class GameController {
  readonly #deps: ControllerDeps;
  #state: GameState = initialState();
  readonly #listeners = new Set<(state: GameState) => void>();
  readonly #feedListeners = new Set<(message: FeedMessage) => void>();
  /** Heartbeats seen since each pending request was last sent, by `requestId` or `betId`. */
  readonly #beatsSinceSent = new Map<string, number>();
  readonly #placeReplays = new Map<string, number>();
  /** `requestId`s already renewed once after `REQUEST_ID_CONFLICT`. */
  readonly #renewed = new Set<string>();
  #mismatchBeats = 0;
  #confirmPolls = 0;
  #outdated = false;

  constructor(deps: ControllerDeps) {
    this.#deps = deps;
  }

  get state(): GameState {
    return this.#state;
  }

  subscribe(listener: (state: GameState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  onFeed(listener: (message: FeedMessage) => void): () => void {
    this.#feedListeners.add(listener);
    return () => this.#feedListeners.delete(listener);
  }

  #dispatch(event: GameEvent): void {
    const next = reduce(this.#state, event, this.#deps);
    if (next === this.#state) return;
    this.#state = next;
    for (const listener of this.#listeners) listener(next);
  }

  #send(message: ClientMessage): boolean {
    if (this.#outdated) return false;
    return this.#deps.send(message);
  }

  // -------------------------------------------------------------------------
  // Player intents
  // -------------------------------------------------------------------------

  /**
   * Places a bet on `slot`. While betting is open the request leaves at once; otherwise the
   * bet is kept and sent when the next round opens. A second call while a request is pending
   * sends nothing (a double tap is one bet).
   */
  placeBet(slot: 1 | 2, amount: number, autoCashout: number | null): void {
    const current = slotOf(this.#state, slot);
    if (current.pendingPlace !== null) return;
    const round = this.#state.round;
    const busy = current.bet !== null && (current.bet.status === 'ACTIVE' || current.bet.status === 'PENDING');
    const play = this.#state.play;
    const willBet = mayBet(play, round !== null && !busy ? round.phase : null);
    if (!willBet) {
      // The screen offers no bet then; a bet the server would refuse is not even sent.
      const code = playRefusal(play);
      if (code !== null) this.#dispatch({ type: 'local.place_dropped', slot, code });
      return;
    }
    if (round === null || round.phase !== 'BETTING' || busy) {
      this.#dispatch({ type: 'local.queue', slot, queued: { amount, autoCashout } });
      return;
    }
    if (this.#state.connection !== 'ONLINE') return;
    this.#sendPlace(slot, { requestId: this.#deps.newRequestId(), roundId: round.roundId, amount, autoCashout });
  }

  #sendPlace(slot: 1 | 2, pending: PendingPlace): void {
    this.#dispatch({ type: 'local.place_sent', slot, pending });
    this.#beatsSinceSent.set(pending.requestId, 0);
    this.#send({ type: 'bet.place', slot, ...pending });
  }

  /** Cancels the queued bet of `slot`, or asks the server to cancel its bet of the open round. */
  cancelBet(slot: 1 | 2): void {
    const current = slotOf(this.#state, slot);
    if (current.queued !== null) {
      this.#dispatch({ type: 'local.queue', slot, queued: null });
      return;
    }
    const bet = current.bet;
    if (bet === null || bet.status !== 'ACTIVE' || current.pendingCancel || this.#state.round?.phase !== 'BETTING') return;
    this.#dispatch({ type: 'local.cancel_sent', slot });
    this.#beatsSinceSent.set(bet.betId, 0);
    this.#send({ type: 'bet.cancel', betId: bet.betId });
  }

  /** Asks to cash out. The multiplier is the server's, at the instant it receives the request. */
  cashOut(slot: 1 | 2): void {
    const current = slotOf(this.#state, slot);
    const bet = current.bet;
    if (bet === null || bet.status !== 'ACTIVE' || current.pendingCashout !== null || this.#state.round?.phase !== 'RUNNING') return;
    const requestId = this.#deps.newRequestId();
    this.#dispatch({ type: 'local.cashout_sent', slot, requestId });
    this.#beatsSinceSent.set(requestId, 0);
    this.#send({ type: 'bet.cashout', betId: bet.betId, requestId });
  }

  clearError(slot: 1 | 2): void {
    this.#dispatch({ type: 'local.clear_error', slot });
  }

  clearGlobalError(): void {
    this.#dispatch({ type: 'local.clear_global_error' });
  }

  /** Read-only requests of the fairness page. */
  requestParameters(): void {
    this.#send({ type: 'parameters.request' });
  }

  requestVoidedRounds(beforeChainIndex: number | null): void {
    this.#send({ type: 'voided.request', limit: 50, beforeChainIndex });
  }

  // -------------------------------------------------------------------------
  // Connection and messages
  // -------------------------------------------------------------------------

  handleConnectionStatus(status: ConnectionStatus): void {
    if (status !== 'ONLINE') this.#deps.clock.reset();
    this.#dispatch({ type: 'local.connection', status: this.#outdated ? 'OUTDATED' : status });
  }

  handleServerMessage(message: ServerMessage): void {
    switch (message.type) {
      case 'state.sync':
        this.#deps.clock.observe(message.serverTime);
        if (message.protocolVersion !== PROTOCOL_VERSION) {
          // PROTOCOL §3: another version. The client sends nothing more and must be reloaded.
          this.#outdated = true;
          this.#dispatch({ type: 'local.connection', status: 'OUTDATED' });
          return;
        }
        this.#dispatch(message);
        this.#mismatchBeats = 0;
        this.#replayPending(true);
        return;
      case 'sync.heartbeat':
        this.#deps.clock.observe(message.serverTime);
        this.#onHeartbeat(message.roundId, message.state);
        return;
      case 'feed.bet':
      case 'feed.cashout':
        for (const listener of this.#feedListeners) listener(message);
        return;
      case 'bet.rejected': {
        const slot = slotOf(this.#state, message.slot);
        const pending = slot.pendingPlace?.requestId === message.requestId ? slot.pendingPlace : null;
        this.#dispatch(message);
        this.#forget(message.requestId);
        if (message.code === 'REQUEST_ID_CONFLICT' && pending !== null && !this.#renewed.has(pending.requestId)) {
          // The identifier is taken by another request: the same bet leaves again with a new one (EC-49).
          const requestId = this.#deps.newRequestId();
          this.#renewed.add(requestId);
          if (this.#state.round?.roundId === pending.roundId && this.#state.round.phase === 'BETTING') {
            this.#sendPlace(message.slot, { ...pending, requestId });
          }
        }
        return;
      }
      case 'round.betting':
        this.#dispatch(message);
        this.#placeQueued();
        return;
      case 'round.crashed':
      case 'round.voided':
        this.#dispatch(message);
        // PROTOCOL §5.3: ask for the personal result without reconnecting.
        if (hasBetToConfirm(this.#state)) this.#send({ type: 'state.request' });
        return;
      case 'history.rounds':
        this.#dispatch(message);
        if (this.#state.historyFault) {
          this.#dispatch({ type: 'local.history_fault_handled' });
          this.#deps.reconnectNow();
        }
        return;
      case 'bet.accepted':
        this.#dispatch(message);
        this.#forget(message.requestId);
        return;
      case 'bet.cashed':
        this.#dispatch(message);
        if (message.requestId !== null) this.#forget(message.requestId);
        return;
      case 'bet.cashout_rejected':
        this.#dispatch(message);
        this.#forget(message.requestId);
        return;
      case 'bet.cancelled':
      case 'bet.cancel_rejected':
        this.#dispatch(message);
        this.#forget(message.betId);
        return;
      default:
        this.#dispatch(message);
    }
  }

  #forget(key: string): void {
    this.#beatsSinceSent.delete(key);
    this.#placeReplays.delete(key);
  }

  #placeQueued(): void {
    if (this.#state.connection !== 'ONLINE') return;
    const round = this.#state.round;
    if (round === null || round.phase !== 'BETTING') return;
    if (!mayBet(this.#state.play, round.phase)) return;
    for (const slot of [1, 2] as const) {
      const current = slotOf(this.#state, slot);
      if (current.queued === null || current.pendingPlace !== null || current.bet !== null) continue;
      this.#sendPlace(slot, { requestId: this.#deps.newRequestId(), roundId: round.roundId, ...current.queued });
    }
  }

  /**
   * Replays every request that has no answer: the same `bet.place` (same `requestId`, same
   * content), the same `bet.cashout`, the same `bet.cancel` (the bet is its key, D-062).
   * `force`: right after a `state.sync`; otherwise only requests silent for a while.
   */
  #replayPending(force: boolean): void {
    for (const slot of [1, 2] as const) {
      const current = slotOf(this.#state, slot);
      const due = (key: string): boolean => force || (this.#beatsSinceSent.get(key) ?? REPLAY_AFTER_BEATS) >= REPLAY_AFTER_BEATS;
      const pending = current.pendingPlace;
      if (pending !== null && due(pending.requestId)) {
        const replays = (this.#placeReplays.get(pending.requestId) ?? 0) + 1;
        if (replays > MAX_PLACE_REPLAYS) {
          this.#forget(pending.requestId);
          this.#dispatch({ type: 'local.place_dropped', slot, code: 'SERVICE_UNAVAILABLE' });
        } else if (this.#send({ type: 'bet.place', slot, ...pending })) {
          this.#placeReplays.set(pending.requestId, replays);
          this.#beatsSinceSent.set(pending.requestId, 0);
        }
      }
      const bet = current.bet;
      if (bet !== null && bet.status === 'ACTIVE') {
        if (current.pendingCashout !== null && due(current.pendingCashout) && this.#state.round?.phase === 'RUNNING') {
          if (this.#send({ type: 'bet.cashout', betId: bet.betId, requestId: current.pendingCashout })) {
            this.#beatsSinceSent.set(current.pendingCashout, 0);
          }
        }
        if (current.pendingCancel && due(bet.betId) && this.#state.round?.phase === 'BETTING') {
          if (this.#send({ type: 'bet.cancel', betId: bet.betId })) this.#beatsSinceSent.set(bet.betId, 0);
        }
      }
    }
  }

  #onHeartbeat(roundId: string | null, state: string | null): void {
    for (const [key, beats] of this.#beatsSinceSent) this.#beatsSinceSent.set(key, beats + 1);
    const round = this.#state.round;
    const matches =
      round === null ? roundId === null : round.roundId === roundId && state !== null && HEARTBEAT_STATES[round.phase].includes(state);
    this.#mismatchBeats = matches ? 0 : this.#mismatchBeats + 1;
    // One `state.request` per heartbeat at most, and never in an endless loop (PROTOCOL §6.10).
    const toConfirm = hasBetToConfirm(this.#state);
    this.#confirmPolls = toConfirm ? this.#confirmPolls + 1 : 0;
    if (this.#mismatchBeats >= MISMATCH_BEATS || (toConfirm && this.#confirmPolls <= MAX_CONFIRM_POLLS)) {
      this.#mismatchBeats = 0;
      this.#send({ type: 'state.request' });
    }
    this.#replayPending(false);
  }
}
