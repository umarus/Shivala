import { payoutAt } from '../format/units.js';
import { gameStateAllowsBets } from '../net/protocol.js';
import type {
  CashoutKind,
  Currency,
  ErrorCode,
  GameStateMessage,
  HistoryRoundsMessage,
  OperatorPublicConfig,
  PlayState,
  PlayerBet,
  RoundPublicConfig,
  ServerMessage,
  StateSyncMessage,
  SyncRound,
} from '../net/protocol.js';

/**
 * Local state of the game screen. It is derived ONLY from the messages of the server, plus a
 * few local marks that say "a request was sent and has no answer yet". Pure: `reduce` has no
 * clock, no network and no randomness, so a scripted sequence of messages always gives the
 * same state (J4-I2).
 *
 * The client decides nothing about money: a balance is the last one a message carried, a payout
 * is the one of `bet.cashed`, and a bet is lost or won only when the server says so (or when
 * PROTOCOL §5.3 allows the deduction).
 */

export type ConnectionStatus =
  /** Getting a token or waiting for the first `state.sync`. */
  | 'CONNECTING'
  | 'ONLINE'
  /** The connection dropped; a new attempt is scheduled. */
  | 'RECONNECTING'
  /** Close 4001: the account is open elsewhere. Waits for the player. */
  | 'REPLACED'
  /** The server speaks another protocol, or sent a message this client cannot validate. */
  | 'OUTDATED'
  /** The launch ticket was used and the link is lost: the game must be relaunched from the operator's site (D-111). */
  | 'RELAUNCH';

export type Phase = 'BETTING' | 'RUNNING' | 'CRASHED' | 'VOIDED';

export interface RoundView {
  readonly roundId: string;
  readonly seedHash: string;
  readonly houseEdgeBps: number;
  readonly maxMultiplierCents: number;
  /** The room's (version 8): the growth rate of the curve. The limits are the operator's (`money`). */
  readonly publicConfig: RoundPublicConfig;
  readonly openedAtMs: number;
  readonly phase: Phase;
  /** Indicative end of betting (server time), known while `BETTING`. */
  readonly closesAt: number | null;
  /** Start of the climb (server time), or `null` before it (or voided before it). */
  readonly startedAt: number | null;
  /** Hundredths. `null` until the server reveals it. */
  readonly crashPoint: number | null;
  readonly seed: string | null;
}

/**
 * Status of a bet as the screen shows it. The four first ones are the server's. `TO_CONFIRM`:
 * the round is over and a cashout may have been confirmed without this client seeing it
 * (PROTOCOL §5.3). `REFUNDING`: the round was voided, the refund is on its way (§6.4).
 */
export type SlotBetStatus = 'PENDING' | 'ACTIVE' | 'CASHED' | 'LOST' | 'REFUNDED' | 'TO_CONFIRM' | 'REFUNDING';

export interface SlotBet {
  readonly betId: string;
  readonly roundId: string;
  readonly slot: 1 | 2;
  readonly amount: number;
  readonly autoCashout: number | null;
  readonly status: SlotBetStatus;
  readonly multiplier: number | null;
  readonly payout: number | null;
  readonly kind: CashoutKind | null;
}

export interface PendingPlace {
  readonly requestId: string;
  readonly roundId: string;
  readonly amount: number;
  readonly autoCashout: number | null;
}

export interface QueuedBet {
  readonly amount: number;
  readonly autoCashout: number | null;
}

export interface SlotState {
  /** Bet of the current round on this slot. */
  readonly bet: SlotBet | null;
  /** Bet of an earlier round whose outcome is still worth showing. */
  readonly previous: SlotBet | null;
  /** A `bet.place` was sent and has no answer yet. */
  readonly pendingPlace: PendingPlace | null;
  /** A `bet.cancel` was sent and has no answer yet: the bet still holds the slot (D-054). */
  readonly pendingCancel: boolean;
  /** `requestId` of a `bet.cashout` without answer, or `null`. */
  readonly pendingCashout: string | null;
  /** Bet the player asked to place as soon as the next round opens (local convenience). */
  readonly queued: QueuedBet | null;
  /** Last refusal about this slot, until the next action. */
  readonly error: ErrorCode | null;
}

export interface HistoryEntry {
  readonly roundId: string;
  /** Rank in the seed chain when the server gave it (`history.rounds`), else `null`. */
  readonly chainIndex: number | null;
  readonly seedHash: string;
  readonly seed: string;
  readonly crashPoint: number;
  readonly houseEdgeBps: number;
  readonly maxMultiplierCents: number;
  readonly openedAtMs: number;
  readonly voided: boolean;
}

export const HISTORY_KEPT = 50;

/** The money of the session, as the last `state.sync` gave it (protocol version 8, D-114). */
export interface SessionMoney {
  readonly currency: Currency;
  /** ISO 4217 exponent: an amount on the wire is `minor`, the player reads `minor / 10^exponent`. */
  readonly exponent: number;
  /** Limits of the player's operator, in minor units of `currency`. */
  readonly limits: OperatorPublicConfig;
}

export interface GameState {
  readonly connection: ConnectionStatus;
  readonly round: RoundView | null;
  /** Last balance a message of the server carried, or `null` when none did yet. */
  readonly balance: number | null;
  /** Currency, exponent and limits of the session, or `null` before the first `state.sync`. */
  readonly money: SessionMoney | null;
  /** State of the game for this player (room, operator, player), or `null` before the first `state.sync`. */
  readonly play: PlayState | null;
  readonly slots: readonly [SlotState, SlotState];
  /** Finished rounds, most recent first. */
  readonly history: readonly HistoryEntry[];
  /** Last error that concerns no slot in particular. */
  readonly globalError: ErrorCode | null;
  /** `openRoundIdOf` of the last `state.sync`, to check the `history.rounds` that follows it. */
  readonly lastSyncOpenRoundId: string | null;
  /** A received list broke a rule of PROTOCOL §6.8: the client must reconnect. */
  readonly historyFault: boolean;
}

export type LocalEvent =
  | { readonly type: 'local.connection'; readonly status: ConnectionStatus }
  | { readonly type: 'local.place_sent'; readonly slot: 1 | 2; readonly pending: PendingPlace }
  | { readonly type: 'local.place_dropped'; readonly slot: 1 | 2; readonly code: ErrorCode }
  | { readonly type: 'local.cancel_sent'; readonly slot: 1 | 2 }
  | { readonly type: 'local.cashout_sent'; readonly slot: 1 | 2; readonly requestId: string }
  | { readonly type: 'local.queue'; readonly slot: 1 | 2; readonly queued: QueuedBet | null }
  | { readonly type: 'local.clear_error'; readonly slot: 1 | 2 }
  | { readonly type: 'local.clear_global_error' }
  | { readonly type: 'local.history_fault_handled' };

export type GameEvent = ServerMessage | LocalEvent;

const EMPTY_SLOT: SlotState = {
  bet: null,
  previous: null,
  pendingPlace: null,
  pendingCancel: false,
  pendingCashout: null,
  queued: null,
  error: null,
};

export function initialState(): GameState {
  return {
    connection: 'CONNECTING',
    round: null,
    balance: null,
    money: null,
    play: null,
    slots: [EMPTY_SLOT, EMPTY_SLOT],
    history: [],
    globalError: null,
    lastSyncOpenRoundId: null,
    historyFault: false,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const slotIndex = (slot: 1 | 2): 0 | 1 => (slot === 1 ? 0 : 1);

function withSlot(state: GameState, slot: 1 | 2, change: (current: SlotState) => SlotState): GameState {
  const index = slotIndex(slot);
  const slots: [SlotState, SlotState] = [state.slots[0], state.slots[1]];
  slots[index] = change(slots[index]);
  return { ...state, slots };
}

function mapSlots(state: GameState, change: (current: SlotState, slot: 1 | 2) => SlotState): GameState {
  return { ...state, slots: [change(state.slots[0], 1), change(state.slots[1], 2)] };
}

function withBalance(state: GameState, balance: number | null): GameState {
  // A `null` balance never replaces the one on screen (PROTOCOL §5.12).
  return balance === null ? state : { ...state, balance };
}

/** Where a bet lives on screen: current bet or previous bet of one of the two slots. */
function findBet(state: GameState, betId: string): { slot: 1 | 2; where: 'bet' | 'previous' } | null {
  for (const slot of [1, 2] as const) {
    const current = state.slots[slotIndex(slot)];
    if (current.bet?.betId === betId) return { slot, where: 'bet' };
    if (current.previous?.betId === betId) return { slot, where: 'previous' };
  }
  return null;
}

function updateBet(state: GameState, betId: string, change: (bet: SlotBet) => SlotBet): GameState {
  const found = findBet(state, betId);
  if (found === null) return state;
  return withSlot(state, found.slot, (current) => {
    const bet = current[found.where];
    return bet === null ? current : { ...current, [found.where]: change(bet) };
  });
}

function toRoundView(round: SyncRound): RoundView {
  const base = {
    roundId: round.roundId,
    seedHash: round.seedHash,
    houseEdgeBps: round.houseEdgeBps,
    maxMultiplierCents: round.maxMultiplierCents,
    publicConfig: round.publicConfig,
    openedAtMs: round.openedAtMs,
  };
  switch (round.state) {
    case 'BETTING':
      return { ...base, phase: 'BETTING', closesAt: round.closesAt, startedAt: null, crashPoint: null, seed: null };
    case 'RUNNING':
      return { ...base, phase: 'RUNNING', closesAt: null, startedAt: round.startedAt, crashPoint: null, seed: null };
    case 'CRASHED':
      return { ...base, phase: 'CRASHED', closesAt: null, startedAt: round.startedAt, crashPoint: round.crashPoint, seed: round.seed };
    case 'SETTLED':
      return {
        ...base,
        phase: round.voided ? 'VOIDED' : 'CRASHED',
        closesAt: null,
        startedAt: round.startedAt,
        crashPoint: round.crashPoint,
        seed: round.seed,
      };
  }
}

/**
 * A bet of `state.sync` as the screen shows it. A status may be late on the round, never ahead
 * (PROTOCOL §5.12): a bet still `ACTIVE` or `PENDING` in a finished round is "to confirm" (or
 * "refunding" in a voided one), and the client asks again.
 */
function fromServerBet(bet: PlayerBet, phase: Phase | 'UNKNOWN', known: SlotBet | null): SlotBet | null {
  if (bet.status === 'CANCELLED') return null;
  let status: SlotBetStatus = bet.status;
  if (bet.status === 'ACTIVE' || bet.status === 'PENDING') {
    if (phase === 'CRASHED' || phase === 'UNKNOWN') status = 'TO_CONFIRM';
    else if (phase === 'VOIDED') status = 'REFUNDING';
  }
  return {
    betId: bet.betId,
    roundId: bet.roundId,
    slot: bet.slot,
    amount: bet.amount,
    autoCashout: bet.autoCashout,
    status,
    multiplier: bet.multiplier,
    payout: bet.payout,
    kind: known?.betId === bet.betId ? known.kind : null,
  };
}

/**
 * PROTOCOL §5.3: at `round.crashed`, a bet the client believes active is lost, EXCEPT when a
 * cashout may have been confirmed without the client seeing it. Then it is "to confirm".
 */
export function statusAtCrash(
  bet: SlotBet,
  cashoutSent: boolean,
  crashPoint: number,
  round: Pick<RoundView, 'maxMultiplierCents'>,
  /** `maxPayoutPerBet` of the player's operator, or `null` when unknown (then nothing is deduced). */
  maxPayoutPerBet: number | null,
): SlotBetStatus {
  if (bet.status !== 'ACTIVE' && bet.status !== 'PENDING') return bet.status;
  if (bet.status === 'PENDING') return 'TO_CONFIRM';
  if (cashoutSent) return 'TO_CONFIRM';
  if (bet.autoCashout !== null && bet.autoCashout <= crashPoint) return 'TO_CONFIRM';
  if (crashPoint >= round.maxMultiplierCents) return 'TO_CONFIRM';
  if (maxPayoutPerBet === null) return 'TO_CONFIRM';
  if (payoutAt(bet.amount, crashPoint, maxPayoutPerBet) >= maxPayoutPerBet) return 'TO_CONFIRM';
  return 'LOST';
}

function pushHistory(history: readonly HistoryEntry[], round: RoundView, crashPoint: number, seed: string, voided: boolean): readonly HistoryEntry[] {
  if (history.some((entry) => entry.roundId === round.roundId)) return history;
  const latest = history[0];
  // The rank is the server's when it gave one for the round just before; never invented otherwise.
  const chainIndex = latest !== undefined && latest.chainIndex !== null && latest.seed === round.seedHash ? latest.chainIndex + 1 : null;
  const entry: HistoryEntry = {
    roundId: round.roundId,
    chainIndex,
    seedHash: round.seedHash,
    seed,
    crashPoint,
    houseEdgeBps: round.houseEdgeBps,
    maxMultiplierCents: round.maxMultiplierCents,
    openedAtMs: round.openedAtMs,
    voided,
  };
  return [entry, ...history].slice(0, HISTORY_KEPT);
}

const isOver = (status: SlotBetStatus): boolean => status !== 'ACTIVE' && status !== 'PENDING';

// ---------------------------------------------------------------------------
// Messages of the server
// ---------------------------------------------------------------------------

function applyStateSync(state: GameState, sync: StateSyncMessage, openRoundId: string | null): GameState {
  const round = sync.round === null ? null : toRoundView(sync.round);
  const next = mapSlots(state, (current, slot) => {
    const serverBet = sync.bets.find((bet) => bet.slot === slot) ?? null;
    const serverPrevious = sync.previousRoundBets.find((bet) => bet.slot === slot) ?? null;
    const bet = serverBet === null || round === null ? null : fromServerBet(serverBet, round.phase, current.bet);
    // The round of `previousRoundBets` is not `round` and its state is not published: a bet
    // still active there cannot be called lost by this client.
    const previousKnown = current.previous ?? current.bet;
    let previous = serverPrevious === null ? current.previous : fromServerBet(serverPrevious, 'UNKNOWN', previousKnown);
    if (serverPrevious === null && current.bet !== null && bet?.betId !== current.bet.betId && current.bet.roundId !== round?.roundId) {
      // The bet on screen belongs to a round the server no longer lists: keep what was known.
      previous = isOver(current.bet.status) ? current.bet : { ...current.bet, status: 'TO_CONFIRM' };
    }
    // A request whose bet the sync lists got its answer; otherwise it stays pending and the
    // controller replays it with the same `requestId` (D-068).
    const pendingRoundId = current.pendingPlace?.roundId;
    const placed = [serverBet, serverPrevious].some((listed) => listed !== null && listed.roundId === pendingRoundId);
    const stillActive = bet !== null && (bet.status === 'ACTIVE' || bet.status === 'PENDING');
    return {
      ...current,
      bet,
      previous,
      pendingPlace: placed ? null : current.pendingPlace,
      pendingCancel: stillActive && round?.phase === 'BETTING' ? current.pendingCancel : false,
      pendingCashout: stillActive && round?.phase === 'RUNNING' ? current.pendingCashout : null,
    };
  });
  const money: SessionMoney = { currency: sync.currency, exponent: sync.currencyExponent, limits: sync.operatorConfig };
  return withPlay(withBalance({ ...next, round, money, lastSyncOpenRoundId: openRoundId }, sync.balance), sync.gameState);
}

/** The code that says why this player may not bet now, or `null` (a paused room has no code: no round opens). */
export function playRefusal(play: PlayState | null): ErrorCode | null {
  if (play === null) return null;
  if (play.player === 'EXCLUDED') return 'PLAYER_EXCLUDED';
  if (play.operator === 'SUSPENDED') return 'GAME_SUSPENDED';
  return null;
}

/**
 * A new state of the game. When it no longer allows bets, a bet kept for the next round is
 * dropped (it would be refused): with its code for a suspension or an exclusion, silently for a
 * pause (the screen says the game is paused). Bets already accepted are untouched (D-107).
 */
function withPlay(state: GameState, play: PlayState): GameState {
  const next = { ...state, play };
  if (gameStateAllowsBets(play)) return next;
  const code = playRefusal(play);
  return mapSlots(next, (current) => (current.queued === null ? current : { ...current, queued: null, error: code }));
}

function applyGameState(state: GameState, message: GameStateMessage): GameState {
  // Before the first `state.sync` the other levels are unknown: that `state.sync` carries all three.
  if (state.play === null) return state;
  switch (message.scope) {
    case 'ROOM':
      return withPlay(state, { ...state.play, room: message.state });
    case 'OPERATOR':
      return withPlay(state, { ...state.play, operator: message.state });
    case 'PLAYER':
      return withPlay(state, { ...state.play, player: message.state });
  }
}

function applyHistory(state: GameState, message: HistoryRoundsMessage, hashOfSeed: (seed: string) => string): GameState {
  // PROTOCOL §6.8, rules 3 and 4: the list must name the round this client knows to be open,
  // and must hold neither that round nor the one after it under another name.
  const open = state.round !== null && (state.round.phase === 'BETTING' || state.round.phase === 'RUNNING') ? state.round : null;
  const faulty =
    message.openRoundId !== state.lastSyncOpenRoundId ||
    (open !== null &&
      message.rounds.some(
        (entry) => entry.roundId === open.roundId || entry.seedHash === open.seedHash || hashOfSeed(entry.seedHash) === open.seedHash,
      ));
  if (faulty) return { ...state, historyFault: true };
  const history: HistoryEntry[] = message.rounds.map((entry) => ({
    roundId: entry.roundId,
    chainIndex: entry.chainIndex,
    seedHash: entry.seedHash,
    seed: entry.seed,
    crashPoint: entry.crashPoint,
    houseEdgeBps: entry.houseEdgeBps,
    maxMultiplierCents: entry.maxMultiplierCents,
    openedAtMs: entry.openedAtMs,
    voided: entry.voided,
  }));
  return { ...state, history: history.slice(0, HISTORY_KEPT) };
}

export interface ReduceDeps {
  /** SHA-256 of a seed given in hexadecimal, in hexadecimal (`seedHash` of `@shivala/fairness`). */
  readonly hashOfSeed: (seed: string) => string;
  /** `openRoundIdOf` of `@shivala/protocol`. */
  readonly openRoundIdOf: (sync: StateSyncMessage) => string | null;
}

export function reduce(state: GameState, event: GameEvent, deps: ReduceDeps): GameState {
  switch (event.type) {
    // ----- local marks -----
    case 'local.connection':
      return { ...state, connection: event.status };
    case 'local.place_sent':
      return withSlot(state, event.slot, (current) => ({ ...current, pendingPlace: event.pending, queued: null, error: null }));
    case 'local.place_dropped':
      return withSlot(state, event.slot, (current) => ({ ...current, pendingPlace: null, error: event.code }));
    case 'local.cancel_sent':
      return withSlot(state, event.slot, (current) => ({ ...current, pendingCancel: true, error: null }));
    case 'local.cashout_sent':
      return withSlot(state, event.slot, (current) => ({ ...current, pendingCashout: event.requestId, error: null }));
    case 'local.queue':
      return withSlot(state, event.slot, (current) => ({ ...current, queued: event.queued, error: null }));
    case 'local.clear_error':
      return withSlot(state, event.slot, (current) => ({ ...current, error: null }));
    case 'local.clear_global_error':
      return { ...state, globalError: null };
    case 'local.history_fault_handled':
      return { ...state, historyFault: false };

    // ----- rounds -----
    case 'round.betting': {
      const round: RoundView = {
        roundId: event.roundId,
        seedHash: event.seedHash,
        houseEdgeBps: event.houseEdgeBps,
        maxMultiplierCents: event.maxMultiplierCents,
        publicConfig: event.publicConfig,
        openedAtMs: event.openedAtMs,
        phase: 'BETTING',
        closesAt: event.closesAt,
        startedAt: null,
        crashPoint: null,
        seed: null,
      };
      const next = mapSlots(state, (current) => {
        if (current.bet === null || current.bet.roundId === event.roundId) return current;
        // The bet of the round that just ended becomes "the previous one". A bet this client
        // still believes active never saw the end of its round: its fate is to confirm.
        const previous: SlotBet = isOver(current.bet.status) ? current.bet : { ...current.bet, status: 'TO_CONFIRM' };
        return { ...current, bet: null, previous, pendingCancel: false, pendingCashout: null };
      });
      return { ...next, round };
    }
    case 'round.started': {
      if (state.round === null || state.round.roundId !== event.roundId) return state;
      return { ...state, round: { ...state.round, phase: 'RUNNING', closesAt: null, startedAt: event.startedAt } };
    }
    case 'round.crashed': {
      const round = state.round;
      if (round === null || round.roundId !== event.roundId) return state;
      const next = mapSlots(state, (current) => {
        if (current.bet === null || current.bet.roundId !== event.roundId) return current;
        const status = statusAtCrash(current.bet, current.pendingCashout !== null, event.crashPoint, round, state.money?.limits.maxPayoutPerBet ?? null);
        return { ...current, bet: { ...current.bet, status }, pendingCancel: false };
      });
      return {
        ...next,
        round: { ...round, phase: 'CRASHED', closesAt: null, crashPoint: event.crashPoint, seed: event.seed },
        history: pushHistory(state.history, round, event.crashPoint, event.seed, false),
      };
    }
    case 'round.voided': {
      const round = state.round;
      if (round === null || round.roundId !== event.roundId) return state;
      const next = mapSlots(state, (current) => {
        if (current.bet === null || current.bet.roundId !== event.roundId) return current;
        const status: SlotBetStatus = isOver(current.bet.status) ? current.bet.status : 'REFUNDING';
        return { ...current, bet: { ...current.bet, status }, pendingCancel: false, pendingCashout: null };
      });
      return {
        ...next,
        round: { ...round, phase: 'VOIDED', closesAt: null, crashPoint: event.crashPoint, seed: event.seed },
        history: pushHistory(state.history, round, event.crashPoint, event.seed, true),
      };
    }

    // ----- bets of the player -----
    case 'bet.accepted': {
      const bet: SlotBet = {
        betId: event.betId,
        roundId: event.roundId,
        slot: event.slot,
        amount: event.amount,
        // The target shown is the one the server accepted, not what was typed (D-045).
        autoCashout: event.autoCashout,
        status: 'ACTIVE',
        multiplier: null,
        payout: null,
        kind: null,
      };
      const next = withSlot(state, event.slot, (current) => {
        const pendingPlace = current.pendingPlace?.requestId === event.requestId ? null : current.pendingPlace;
        if (state.round !== null && state.round.roundId === event.roundId) {
          const late = state.round.phase === 'CRASHED' || state.round.phase === 'VOIDED';
          return { ...current, bet: late ? { ...bet, status: 'TO_CONFIRM' } : bet, pendingPlace, error: null };
        }
        // Answer of a replayed request for a round that is no longer the current one.
        return { ...current, previous: { ...bet, status: 'TO_CONFIRM' }, pendingPlace, error: null };
      });
      return withBalance(next, event.balance);
    }
    case 'bet.rejected': {
      const next = withSlot(state, event.slot, (current) => {
        if (current.pendingPlace?.requestId !== event.requestId) return current;
        return { ...current, pendingPlace: null, error: event.code };
      });
      return withBalance(next, event.balance);
    }
    case 'bet.cashed': {
      const next = updateBet(state, event.betId, (bet) => ({
        ...bet,
        status: 'CASHED',
        // The payout shown is the one of the server, never a local computation (J4-I4).
        multiplier: event.multiplier,
        payout: event.payout,
        kind: event.kind,
      }));
      const found = findBet(next, event.betId);
      const cleared = found === null ? next : withSlot(next, found.slot, (current) => ({ ...current, pendingCashout: null, error: null }));
      // `balance` here is the last balance known, never increased by the payout (PROTOCOL §5.11).
      return withBalance(cleared, event.balance);
    }
    case 'bet.cancelled': {
      const found = findBet(state, event.betId);
      if (found === null) return withBalance(state, event.balance);
      const next = withSlot(state, found.slot, (current) => ({ ...current, [found.where]: null, pendingCancel: false, error: null }));
      return withBalance(next, event.balance);
    }
    case 'bet.cancel_rejected': {
      const found = findBet(state, event.betId);
      if (found === null) return state;
      return withSlot(state, found.slot, (current) => ({ ...current, pendingCancel: false, error: event.code }));
    }
    case 'bet.cashout_rejected': {
      const found = findBet(state, event.betId);
      if (found === null) return state;
      return withSlot(state, found.slot, (current) => {
        if (current.pendingCashout !== event.requestId) return current;
        return { ...current, pendingCashout: null, error: event.code };
      });
    }
    case 'balance.updated': {
      const serverBet = event.bet;
      let next = state;
      if (serverBet.status === 'CANCELLED') {
        const found = findBet(state, serverBet.betId);
        if (found !== null) next = withSlot(state, found.slot, (current) => ({ ...current, [found.where]: null, pendingCancel: false }));
      } else {
        next = updateBet(state, serverBet.betId, (bet) => ({
          ...bet,
          status: serverBet.status === 'CASHED' ? 'CASHED' : serverBet.status === 'REFUNDED' ? 'REFUNDED' : bet.status,
          multiplier: serverBet.multiplier,
          payout: serverBet.payout,
        }));
      }
      return { ...next, balance: event.balance };
    }

    // ----- state and session -----
    case 'state.sync':
      return applyStateSync(state, event, deps.openRoundIdOf(event));
    case 'history.rounds':
      return applyHistory(state, event, deps.hashOfSeed);
    case 'game.state':
      return applyGameState(state, event);
    case 'error': {
      if (event.requestId !== null) {
        for (const slot of [1, 2] as const) {
          const current = state.slots[slotIndex(slot)];
          if (current.pendingPlace?.requestId === event.requestId || current.pendingCashout === event.requestId) {
            // `SERVICE_UNAVAILABLE`: the outcome is unknown, the request stays pending and is replayed.
            if (event.code === 'SERVICE_UNAVAILABLE' || event.code === 'RATE_LIMITED') return { ...state, globalError: event.code };
            return withSlot(state, slot, (value) => ({
              ...value,
              pendingPlace: value.pendingPlace?.requestId === event.requestId ? null : value.pendingPlace,
              pendingCashout: value.pendingCashout === event.requestId ? null : value.pendingCashout,
              error: event.code,
            }));
          }
        }
      }
      return { ...state, globalError: event.code };
    }
    case 'session.replaced':
      return { ...state, connection: 'REPLACED' };

    // ----- messages that do not change this state -----
    case 'sync.heartbeat':
    case 'feed.bet':
    case 'feed.cashout':
    case 'parameters.announced':
    case 'parameters.schedule':
    case 'voided.rounds':
      return state;
  }
}

/**
 * `true` when a new bet may be sent or kept for the next round (D-107): never while the room is
 * paused, the operator suspended or the player excluded; and, while a pause is requested, only
 * in the round still open (no round opens after it).
 */
export function mayBet(play: PlayState | null, phase: Phase | null): boolean {
  if (play === null) return true;
  if (!gameStateAllowsBets(play)) return false;
  return play.room !== 'PAUSE_REQUESTED' || phase === 'BETTING';
}

/** State of one of the two bet slots. */
export function slotOf(state: GameState, slot: 1 | 2): SlotState {
  return state.slots[slotIndex(slot)];
}

/** True while some bet on screen waits for the server to say what became of it. */
export function hasBetToConfirm(state: GameState): boolean {
  return state.slots.some(
    (slot) =>
      slot.bet?.status === 'TO_CONFIRM' ||
      slot.bet?.status === 'REFUNDING' ||
      slot.previous?.status === 'TO_CONFIRM' ||
      slot.previous?.status === 'REFUNDING',
  );
}
