import { buildSeedChain, computeCrashPoint, elapsedMsToReach, multiplierCentsAt } from '@shivala/fairness';
import type { SeedChain } from '@shivala/fairness';
import { CURRENCY_EXPONENTS, DRAW_PARAMETER_NOTICE_MS, TEST_GAME_CONFIG, TEST_OPERATOR_GAME_CONFIGS, WS_CLOSE_CODES } from '@shivala/protocol';
import type { GameConfig, HistoryRound, VoidedRound } from '@shivala/protocol';

import { payoutAt } from '../format/units.js';
import { GAME_STATE_OPEN, parseClientMessage, parseServerMessage, PROTOCOL_VERSION } from '../net/protocol.js';
import type {
  CashoutKind,
  ClientMessage,
  ErrorCode,
  OperatorPublicConfig,
  PlayState,
  PlayerBet,
  ServerMessage,
  StateSyncMessage,
} from '../net/protocol.js';

type BetRejectionCode = Extract<ServerMessage, { type: 'bet.rejected' }>['code'];

/** One change of the state of the game, as the back-office would make it (D-107). */
export type PlayChange =
  | { readonly scope: 'ROOM'; readonly state: PlayState['room'] }
  | { readonly scope: 'OPERATOR'; readonly state: PlayState['operator'] }
  | { readonly scope: 'PLAYER'; readonly state: PlayState['player'] };

/** The two simulated operators of J6-M2 the scripted server can play for. */
export type ScriptedOperatorId = keyof typeof TEST_OPERATOR_GAME_CONFIGS;
export const SCRIPTED_OPERATOR_IDS = Object.keys(TEST_OPERATOR_GAME_CONFIGS) as ScriptedOperatorId[];

/**
 * SCRIPTED DEVELOPMENT SERVER (J4-I1, protocol version 8 since J6-I7). A fake game that speaks exactly the client protocol:
 * every frame it receives goes through `parseClientMessage`, every message it emits is checked
 * with `parseServerMessage` before leaving. It plays rounds in a loop on a real TEST seed
 * chain (so the fairness page verifies them), keeps ONE demonstration account with play money,
 * and answers bets, cancellations and cashouts with the rules of docs/GAME-RULES.md.
 *
 * It is a development tool: no persistence, no wallet, no security. It has no I/O either
 * (clock and timers are injected), so the same code runs under tests with a fake clock and
 * behind the WebSocket wrapper of `dev-server/main.ts`.
 */

export interface ScriptedDeps {
  /** Wall clock, in milliseconds since the Unix epoch. */
  readonly now: () => number;
  readonly setTimeout: (callback: () => void, ms: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
}

/** SHA-256 of the text "shivala-test-origin-seed-NOT-FOR-PRODUCTION" (vectors of `@shivala/fairness`). */
export const SCRIPTED_ORIGIN_SEED = '4a2fcd74d477fd1b3112cf3de245eb115856d8de57d656ecc6614ef1f27b7fa3';
export const SCRIPTED_PUBLIC_SALT = 'shivala-test-public-salt-v1';
export const SCRIPTED_OPENING_BALANCE = 5_000_000;
/** Opening balance of each simulated operator's demonstration account, in minor units (J6-M2). */
export const SCRIPTED_OPENING_BALANCES: Readonly<Record<ScriptedOperatorId, number>> = { 'demo-xof': 5_000_000, 'demo-eur': 500_000 };
/** Stake step of the fake players of the feed, in minor units: 250 F, 0,50 €. */
const BOT_STEP: Readonly<Record<ScriptedOperatorId, number>> = { 'demo-xof': 250, 'demo-eur': 50 };

export interface ScriptedOptions {
  /** The operator the server plays for: currency and limits of `TEST_OPERATOR_GAME_CONFIGS` (default `demo-xof`, XOF). */
  readonly operatorId?: ScriptedOperatorId;
  readonly originSeed?: string;
  readonly chainLength?: number;
  readonly publicSalt?: string;
  readonly config?: GameConfig;
  readonly openingBalance?: number;
  /** Rounds presented as already played when the server starts (history strip, fairness page). */
  readonly pastRounds?: number;
  /** Delay between `bet.cashed` and the `balance.updated` that carries the credited balance. */
  readonly creditDelayMs?: number;
  /** Voids one round out of this many, 2,5 s into the race (0: never). */
  readonly voidEvery?: number;
  /** Emits a public feed of other (fake) players. */
  readonly bots?: boolean;
  /**
   * TEST HOOK: crash points imposed on the next rounds, in hundredths, instead of the draw.
   * Such rounds do not verify on the fairness page; never set outside tests and scenarios.
   */
  readonly forcedCrashPoints?: readonly number[];
}

export interface ScriptedPeer {
  send(message: ServerMessage): void;
  close(code: number): void;
}

export interface ScriptedSession {
  /** A text frame received from the client. */
  receive(frame: unknown): void;
  /** The client went away. */
  disconnect(): void;
}

type RoundState = 'BETTING' | 'RUNNING' | 'CRASHED' | 'VOIDED';

interface Round {
  readonly roundId: string;
  readonly chainIndex: number;
  readonly seed: string;
  readonly seedHash: string;
  readonly crashPoint: number;
  readonly openedAtMs: number;
  readonly closesAt: number;
  readonly voidPlanned: boolean;
  state: RoundState;
  startedAt: number | null;
}

interface Bet {
  readonly betId: string;
  readonly roundId: string;
  readonly slot: 1 | 2;
  readonly amount: number;
  readonly autoCashout: number | null;
  status: PlayerBet['status'];
  multiplier: number | null;
  payout: number | null;
  cancelledByPlayer: boolean;
}

const VOID_AFTER_MS = 2_500;
const BOT_NAMES = ['K***i', 'A***a', 'M***m', 'Y***o', 'S***u', 'F***a', 'D***o', 'B***e', 'N***a', 'O***r', 'T***é', 'I***s'];

/** Small deterministic generator for the fake public feed. Not a security use. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export class ScriptedGame {
  readonly #deps: ScriptedDeps;
  readonly #config: GameConfig;
  readonly #operatorId: ScriptedOperatorId;
  /** Currency and limits of the operator (minor units): what `state.sync.operatorConfig` carries. */
  readonly #limits: OperatorPublicConfig;
  readonly #chain: SeedChain;
  readonly #publicSalt: string;
  readonly #creditDelayMs: number;
  readonly #voidEvery: number;
  readonly #bots: boolean;
  readonly #forced: number[];
  readonly #timers = new Set<unknown>();
  readonly #bets = new Map<string, Bet>();
  /** Answer given to each `bet.place`, by `requestId`, with the content it answered. */
  readonly #placeAnswers = new Map<string, { content: string; answer: ServerMessage }>();
  readonly #archive: HistoryRound[] = [];
  readonly #voided: VoidedRound[] = [];
  #peer: ScriptedPeer | null = null;
  #round: Round | null = null;
  #previousRoundId: string | null = null;
  #nextIndex: number;
  #balance: number;
  #betCounter = 0;
  #running = false;
  /** State of the game (D-107): pause of the room, suspension of the operator, exclusion of the player. */
  #play: PlayState = GAME_STATE_OPEN;

  constructor(deps: ScriptedDeps, options: ScriptedOptions = {}) {
    this.#deps = deps;
    this.#config = options.config ?? TEST_GAME_CONFIG;
    this.#operatorId = options.operatorId ?? 'demo-xof';
    const operator = TEST_OPERATOR_GAME_CONFIGS[this.#operatorId];
    // The XOF operator keeps the limits of the configuration (unchanged single-currency behaviour).
    this.#limits =
      operator.currency === 'XOF'
        ? { currency: 'XOF', minBet: this.#config.minBet, maxBet: this.#config.maxBet, maxPayoutPerBet: this.#config.maxPayoutPerBet }
        : { currency: operator.currency, minBet: operator.minBet, maxBet: operator.maxBet, maxPayoutPerBet: operator.maxPayoutPerBet };
    this.#chain = buildSeedChain(options.originSeed ?? SCRIPTED_ORIGIN_SEED, options.chainLength ?? 20_000);
    this.#publicSalt = options.publicSalt ?? SCRIPTED_PUBLIC_SALT;
    this.#creditDelayMs = options.creditDelayMs ?? 150;
    this.#voidEvery = options.voidEvery ?? 0;
    this.#bots = options.bots ?? false;
    this.#forced = [...(options.forcedCrashPoints ?? [])];
    this.#balance = options.openingBalance ?? SCRIPTED_OPENING_BALANCES[this.#operatorId];
    const past = Math.min(options.pastRounds ?? 0, this.#chain.length - 1);
    const now = Math.floor(deps.now());
    for (let index = 0; index < past; index += 1) {
      const seed = this.#chain.seedAt(index);
      this.#archive.unshift({
        roundId: roundIdOf(index),
        chainIndex: index,
        seedHash: this.#chain.seedHashAt(index),
        openedAtMs: now - (past - index) * 20_000,
        houseEdgeBps: this.#config.houseEdgeBps,
        maxMultiplierCents: this.#config.maxMultiplierCents,
        seed,
        voided: false,
        crashPoint: this.#draw(seed),
      });
    }
    this.#nextIndex = past;
  }

  get balance(): number {
    return this.#balance;
  }

  get publicSalt(): string {
    return this.#publicSalt;
  }

  get operatorId(): ScriptedOperatorId {
    return this.#operatorId;
  }

  get play(): PlayState {
    return this.#play;
  }

  /**
   * What the back-office would do (D-107), for demonstrations and tests: pause or resume the room
   * (the pause takes effect at the end of the round in progress), suspend or reactivate the
   * operator, exclude or allow the player. Sends `game.state`; nothing else changes for bets
   * already accepted.
   */
  setPlayState(change: PlayChange): void {
    const previous = this.#play;
    if (change.scope === 'ROOM') {
      const wanted = change.state;
      if (wanted === 'OPEN') {
        this.#play = { ...this.#play, room: 'OPEN' };
        this.#sendPlay('ROOM', 'OPEN');
        // A paused room opens its next round at once.
        if (previous.room === 'PAUSED' && this.#running) this.#openRound();
        return;
      }
      if (previous.room !== 'OPEN') return;
      const settled = this.#round === null || this.#round.state === 'CRASHED' || this.#round.state === 'VOIDED';
      this.#play = { ...this.#play, room: 'PAUSE_REQUESTED' };
      this.#sendPlay('ROOM', 'PAUSE_REQUESTED');
      if (settled) this.#pauseNow();
      return;
    }
    if (change.scope === 'OPERATOR') this.#play = { ...this.#play, operator: change.state };
    else this.#play = { ...this.#play, player: change.state };
    this.#broadcast({ type: 'game.state', ...change, sinceMs: this.#now() });
  }

  #sendPlay(scope: 'ROOM', state: PlayState['room']): void {
    this.#broadcast({ type: 'game.state', scope, state, sinceMs: this.#now() });
  }

  #pauseNow(): void {
    this.#play = { ...this.#play, room: 'PAUSED' };
    this.#sendPlay('ROOM', 'PAUSED');
  }

  /** Called where a new round would open: in pause, none opens. */
  #nextRound(): void {
    if (this.#play.room === 'PAUSE_REQUESTED') {
      this.#pauseNow();
      return;
    }
    if (this.#play.room === 'PAUSED') return;
    this.#openRound();
  }

  /** Identifier and state of the round in progress, for logs and tests. */
  get currentRound(): { readonly roundId: string; readonly state: RoundState; readonly crashPoint: number } | null {
    return this.#round === null ? null : { roundId: this.#round.roundId, state: this.#round.state, crashPoint: this.#round.crashPoint };
  }

  start(): void {
    if (this.#running) return;
    this.#running = true;
    this.#openRound();
    this.#beat();
  }

  stop(): void {
    this.#running = false;
    for (const timer of this.#timers) this.#deps.clearTimeout(timer);
    this.#timers.clear();
  }

  /**
   * A client is authenticated and connected. One account, one session (R-6): a second
   * connection replaces the first, which receives `session.replaced` then the close 4001.
   */
  connect(peer: ScriptedPeer): ScriptedSession {
    const evicted = this.#peer;
    if (evicted !== null) {
      this.#emit(evicted, { type: 'session.replaced', code: 'SESSION_REPLACED' });
      evicted.close(WS_CLOSE_CODES.sessionReplaced);
    }
    this.#peer = peer;
    const sync = this.#stateSync();
    this.#emit(peer, sync);
    const open = this.#round !== null && (this.#round.state === 'BETTING' || this.#round.state === 'RUNNING') ? this.#round.roundId : null;
    this.#emit(peer, { type: 'history.rounds', openRoundId: open, rounds: this.#archive.slice(0, 50) });
    return {
      receive: (frame) => {
        if (this.#peer === peer) this.#receive(peer, frame);
      },
      disconnect: () => {
        if (this.#peer === peer) this.#peer = null;
      },
    };
  }

  // -------------------------------------------------------------------------
  // Plumbing
  // -------------------------------------------------------------------------

  /** Wall clock in WHOLE milliseconds, as every time of the protocol. */
  #now(): number {
    return Math.floor(this.#deps.now());
  }

  #draw(seed: string): number {
    return computeCrashPoint(seed, this.#publicSalt, this.#config.houseEdgeBps, this.#config.maxMultiplierCents);
  }

  #later(ms: number, callback: () => void): void {
    const handle: unknown = this.#deps.setTimeout(() => {
      this.#timers.delete(handle);
      if (this.#running) callback();
    }, Math.max(0, ms));
    this.#timers.add(handle);
  }

  /** Validates a message against the protocol, then sends it. A refusal is a defect of this server. */
  #emit(peer: ScriptedPeer | null, message: ServerMessage): void {
    const checked = parseServerMessage(message);
    if (!checked.ok) {
      const where = checked.error.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ');
      throw new Error(`scripted server: refusing to emit an invalid ${message.type} (${where})`);
    }
    peer?.send(checked.value);
  }

  #broadcast(message: ServerMessage): void {
    this.#emit(this.#peer, message);
  }

  #publicBet(bet: Bet): PlayerBet {
    return {
      betId: bet.betId,
      roundId: bet.roundId,
      slot: bet.slot,
      amount: bet.amount,
      autoCashout: bet.autoCashout,
      status: bet.status,
      multiplier: bet.multiplier,
      payout: bet.payout,
    };
  }

  #betsOf(roundId: string | null): PlayerBet[] {
    if (roundId === null) return [];
    return [...this.#bets.values()]
      .filter((bet) => bet.roundId === roundId && bet.status !== 'CANCELLED')
      .sort((a, b) => a.slot - b.slot)
      .map((bet) => this.#publicBet(bet));
  }

  #stateSync(): StateSyncMessage {
    const round = this.#round;
    const base = {
      type: 'state.sync' as const,
      protocolVersion: PROTOCOL_VERSION,
      serverTime: this.#now(),
      previousRoundBets: this.#betsOf(this.#previousRoundId),
      balance: this.#balance,
      currency: this.#limits.currency,
      currencyExponent: CURRENCY_EXPONENTS[this.#limits.currency],
      operatorConfig: this.#limits,
      gameState: this.#play,
    };
    if (round === null) return { ...base, round: null, bets: [] };
    const live = {
      roundId: round.roundId,
      seedHash: round.seedHash,
      houseEdgeBps: this.#config.houseEdgeBps,
      maxMultiplierCents: this.#config.maxMultiplierCents,
      publicConfig: { growthRatePerMs: this.#config.growthRatePerMs },
      openedAtMs: round.openedAtMs,
    };
    const bets = this.#betsOf(round.roundId);
    switch (round.state) {
      case 'BETTING':
        return { ...base, bets, round: { state: 'BETTING', ...live, closesAt: round.closesAt } };
      case 'RUNNING':
        return { ...base, bets, round: { state: 'RUNNING', ...live, startedAt: round.startedAt ?? round.closesAt } };
      case 'CRASHED':
        return {
          ...base,
          bets,
          round: { state: 'CRASHED', ...live, startedAt: round.startedAt ?? round.closesAt, crashPoint: round.crashPoint, seed: round.seed },
        };
      case 'VOIDED':
        return {
          ...base,
          bets,
          round: { state: 'SETTLED', ...live, startedAt: round.startedAt, voided: true, crashPoint: round.crashPoint, seed: round.seed },
        };
    }
  }

  // -------------------------------------------------------------------------
  // Rounds
  // -------------------------------------------------------------------------

  #beat(): void {
    const round = this.#round;
    this.#broadcast({
      type: 'sync.heartbeat',
      serverTime: this.#now(),
      roundId: round?.roundId ?? null,
      state: round === null ? null : round.state === 'VOIDED' ? 'SETTLED' : round.state,
    });
    this.#later(this.#config.syncIntervalMs, () => this.#beat());
  }

  #openRound(): void {
    const index = this.#nextIndex % this.#chain.length;
    this.#nextIndex += 1;
    const seed = this.#chain.seedAt(index);
    const now = this.#now();
    // Forget bets older than the round that just ended.
    for (const [betId, bet] of this.#bets) {
      if (bet.roundId !== this.#round?.roundId) this.#bets.delete(betId);
    }
    this.#previousRoundId = this.#round?.roundId ?? null;
    const round: Round = {
      roundId: roundIdOf(index),
      chainIndex: index,
      seed,
      seedHash: this.#chain.seedHashAt(index),
      crashPoint: this.#forced.shift() ?? this.#draw(seed),
      openedAtMs: now,
      closesAt: now + this.#config.bettingDurationMs,
      voidPlanned: this.#voidEvery > 0 && (index + 1) % this.#voidEvery === 0,
      state: 'BETTING',
      startedAt: null,
    };
    this.#round = round;
    this.#broadcast({
      type: 'round.betting',
      roundId: round.roundId,
      seedHash: round.seedHash,
      houseEdgeBps: this.#config.houseEdgeBps,
      maxMultiplierCents: this.#config.maxMultiplierCents,
      publicConfig: { growthRatePerMs: this.#config.growthRatePerMs },
      openedAtMs: round.openedAtMs,
      closesAt: round.closesAt,
    });
    if (this.#bots) this.#scheduleBotBets(round);
    this.#later(this.#config.bettingDurationMs, () => this.#startRound(round));
  }

  #startRound(round: Round): void {
    if (this.#round !== round || round.state !== 'BETTING') return;
    round.state = 'RUNNING';
    round.startedAt = this.#now();
    this.#broadcast({ type: 'round.started', roundId: round.roundId, startedAt: round.startedAt });
    const growth = this.#config.growthRatePerMs;
    const crashDelay = elapsedMsToReach(round.crashPoint, growth);
    // Automatic and forced cashouts are decided by the server at the exact target (SPEC §8).
    for (const bet of this.#bets.values()) {
      if (bet.roundId !== round.roundId || bet.status !== 'ACTIVE') continue;
      const forced = this.#forcedCashout(bet, round);
      if (forced !== null) {
        this.#later(elapsedMsToReach(forced.multiplier, growth), () => {
          if (bet.status === 'ACTIVE' && round.state === 'RUNNING') this.#cash(bet, forced.multiplier, forced.kind, null);
        });
      }
    }
    if (round.voidPlanned && crashDelay > VOID_AFTER_MS) {
      this.#later(VOID_AFTER_MS, () => this.#voidRound(round));
    }
    this.#later(crashDelay, () => this.#crashRound(round));
  }

  /** The cashout the server will decide by itself for this bet, if the race lasts long enough. */
  #forcedCashout(bet: Bet, round: Round): { multiplier: number; kind: CashoutKind } | null {
    const cap = this.#limits.maxPayoutPerBet;
    let best: { multiplier: number; kind: CashoutKind } | null = null;
    if (bet.autoCashout !== null) best = { multiplier: bet.autoCashout, kind: 'AUTO' };
    // Smallest multiplier at which amount x multiplier reaches the maximum payout per bet.
    let low = 100;
    let high = this.#config.maxMultiplierCents;
    if (payoutAt(bet.amount, high, Number.MAX_SAFE_INTEGER) >= cap) {
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (payoutAt(bet.amount, middle, Number.MAX_SAFE_INTEGER) >= cap) high = middle;
        else low = middle + 1;
      }
      if (best === null || low < best.multiplier) best = { multiplier: low, kind: 'MAX_PAYOUT' };
    }
    if (round.crashPoint >= this.#config.maxMultiplierCents && (best === null || best.multiplier >= round.crashPoint)) {
      best = { multiplier: this.#config.maxMultiplierCents, kind: 'MAX_MULTIPLIER' };
    }
    // R-2: an automatic cashout is won when the crash point is at or above its target.
    return best !== null && best.multiplier <= round.crashPoint ? best : null;
  }

  #crashRound(round: Round): void {
    if (this.#round !== round || round.state !== 'RUNNING') return;
    for (const bet of this.#bets.values()) {
      if (bet.roundId !== round.roundId || bet.status !== 'ACTIVE') continue;
      const forced = this.#forcedCashout(bet, round);
      if (forced !== null) this.#cash(bet, forced.multiplier, forced.kind, null);
      else bet.status = 'LOST';
    }
    round.state = 'CRASHED';
    this.#broadcast({ type: 'round.crashed', roundId: round.roundId, crashPoint: round.crashPoint, seed: round.seed });
    this.#archiveRound(round, false);
    this.#later(this.#config.crashedDurationMs, () => this.#nextRound());
  }

  #voidRound(round: Round): void {
    if (this.#round !== round || round.state !== 'RUNNING') return;
    round.state = 'VOIDED';
    this.#broadcast({
      type: 'round.voided',
      roundId: round.roundId,
      reason: 'ENGINE_ABORT',
      voidedInState: 'RUNNING',
      crashPoint: round.crashPoint,
      seed: round.seed,
    });
    this.#archiveRound(round, true);
    this.#voided.unshift({
      roundId: round.roundId,
      chainIndex: round.chainIndex,
      seedHash: round.seedHash,
      houseEdgeBps: this.#config.houseEdgeBps,
      maxMultiplierCents: this.#config.maxMultiplierCents,
      reason: 'ENGINE_ABORT',
      voidedInState: 'RUNNING',
      voidedAtMs: this.#now(),
      seed: round.seed,
      crashPoint: round.crashPoint,
    });
    for (const bet of this.#bets.values()) {
      if (bet.roundId !== round.roundId || bet.status !== 'ACTIVE') continue;
      bet.status = 'REFUNDED';
      this.#later(this.#creditDelayMs, () => {
        this.#balance += bet.amount;
        this.#broadcast({ type: 'balance.updated', balance: this.#balance, cause: 'ROLLBACK', bet: this.#publicBet(bet) });
      });
    }
    this.#later(this.#config.crashedDurationMs, () => this.#nextRound());
  }

  #archiveRound(round: Round, voided: boolean): void {
    this.#archive.unshift({
      roundId: round.roundId,
      chainIndex: round.chainIndex,
      seedHash: round.seedHash,
      openedAtMs: round.openedAtMs,
      houseEdgeBps: this.#config.houseEdgeBps,
      maxMultiplierCents: this.#config.maxMultiplierCents,
      seed: round.seed,
      voided,
      crashPoint: round.crashPoint,
    });
    this.#archive.length = Math.min(this.#archive.length, 50);
  }

  #cash(bet: Bet, multiplier: number, kind: CashoutKind, requestId: string | null): void {
    const payout = payoutAt(bet.amount, multiplier, this.#limits.maxPayoutPerBet);
    bet.status = 'CASHED';
    bet.multiplier = multiplier;
    bet.payout = payout;
    // As on the real stack, `bet.cashed` carries the balance BEFORE the credit (PROTOCOL §5.11);
    // the credited balance follows in `balance.updated`.
    this.#broadcast({ type: 'bet.cashed', betId: bet.betId, roundId: bet.roundId, requestId, kind, multiplier, payout, balance: this.#balance });
    this.#broadcast({ type: 'feed.cashout', roundId: bet.roundId, player: 'J***o', currency: this.#limits.currency, amount: bet.amount, multiplier, payout });
    this.#later(this.#creditDelayMs, () => {
      this.#balance += payout;
      this.#broadcast({ type: 'balance.updated', balance: this.#balance, cause: 'CREDIT', bet: this.#publicBet(bet) });
    });
  }

  #scheduleBotBets(round: Round): void {
    const random = mulberry32(round.chainIndex + 1);
    const count = 3 + Math.floor(random() * 5);
    const growth = this.#config.growthRatePerMs;
    for (let i = 0; i < count; i += 1) {
      const player = BOT_NAMES[Math.floor(random() * BOT_NAMES.length)] ?? 'A***a';
      const amount = (1 + Math.floor(random() * 40)) * BOT_STEP[this.#operatorId];
      const target = 110 + Math.floor(random() * random() * 900);
      const betAt = 300 + random() * (this.#config.bettingDurationMs - 800);
      this.#later(betAt, () => {
        if (round.state === 'BETTING') this.#broadcast({ type: 'feed.bet', roundId: round.roundId, player, currency: this.#limits.currency, amount });
      });
      if (target <= round.crashPoint) {
        this.#later(this.#config.bettingDurationMs + elapsedMsToReach(target, growth), () => {
          if (round.state !== 'RUNNING') return;
          const payout = payoutAt(amount, target, this.#limits.maxPayoutPerBet);
          this.#broadcast({ type: 'feed.cashout', roundId: round.roundId, player, currency: this.#limits.currency, amount, multiplier: target, payout });
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Requests of the client
  // -------------------------------------------------------------------------

  #receive(peer: ScriptedPeer, frame: unknown): void {
    const parsed = parseClientMessage(frame);
    if (!parsed.ok) {
      this.#emit(peer, { type: 'error', code: 'INVALID_MESSAGE', requestId: parsed.error.requestId });
      return;
    }
    const message = parsed.value;
    switch (message.type) {
      case 'bet.place':
        this.#emit(peer, this.#place(message));
        return;
      case 'bet.cancel':
        this.#emit(peer, this.#cancel(message.betId));
        return;
      case 'bet.cashout':
        this.#cashout(peer, message.betId, message.requestId);
        return;
      case 'state.request':
        this.#emit(peer, this.#stateSync());
        return;
      case 'parameters.request':
        this.#emit(peer, this.#schedule());
        return;
      case 'voided.request': {
        const open = this.#round !== null && (this.#round.state === 'BETTING' || this.#round.state === 'RUNNING') ? this.#round.roundId : null;
        const before = message.beforeChainIndex;
        const rounds = this.#voided.filter((entry) => before === null || entry.chainIndex < before).slice(0, message.limit);
        this.#emit(peer, {
          type: 'voided.rounds',
          openRoundId: open,
          beforeChainIndex: before,
          rounds,
          totals: { roundsRecorded: Math.max(this.#nextIndex - (open === null ? 0 : 1), this.#voided.length), roundsVoided: this.#voided.length },
        });
        return;
      }
    }
  }

  #schedule(): ServerMessage {
    return {
      type: 'parameters.schedule',
      asOfMs: this.#now(),
      noticeMs: DRAW_PARAMETER_NOTICE_MS,
      current: { houseEdgeBps: this.#config.houseEdgeBps, maxMultiplierCents: this.#config.maxMultiplierCents },
      currentLimits: {
        maxPayoutPerBet: this.#limits.maxPayoutPerBet,
        maxBet: this.#limits.maxBet,
        maxRoundExposure: this.#limits.currency === 'XOF' ? this.#config.maxRoundExposure : TEST_OPERATOR_GAME_CONFIGS[this.#operatorId].maxRoundExposure,
      },
      pending: [],
      applied: [],
    };
  }

  #place(message: Extract<ClientMessage, { type: 'bet.place' }>): ServerMessage {
    const content = JSON.stringify([message.roundId, message.slot, message.amount, message.autoCashout]);
    const known = this.#placeAnswers.get(message.requestId);
    const refuse = (code: BetRejectionCode): ServerMessage => ({
      type: 'bet.rejected',
      requestId: message.requestId,
      roundId: message.roundId,
      slot: message.slot,
      code,
      betId: null,
      balance: this.#balance,
    });
    if (known !== undefined) {
      // Idempotence (PROTOCOL §2.3): the same request gets the same answer, without a second effect.
      return known.content === content ? known.answer : refuse('REQUEST_ID_CONFLICT');
    }
    const answer = this.#decidePlace(message, refuse);
    this.#placeAnswers.set(message.requestId, { content, answer });
    return answer;
  }

  #decidePlace(message: Extract<ClientMessage, { type: 'bet.place' }>, refuse: (code: BetRejectionCode) => ServerMessage): ServerMessage {
    const round = this.#round;
    if (round === null || round.roundId !== message.roundId) {
      return refuse(this.#archive.some((entry) => entry.roundId === message.roundId) ? 'BETTING_CLOSED' : 'ROUND_NOT_FOUND');
    }
    if (round.state !== 'BETTING') return refuse('BETTING_CLOSED');
    const taken = [...this.#bets.values()].some(
      (bet) => bet.roundId === round.roundId && bet.slot === message.slot && bet.status !== 'CANCELLED',
    );
    if (taken) return refuse('SLOT_TAKEN');
    // D-107: refused before anything else of the bet, as the gateway does.
    if (this.#play.player === 'EXCLUDED') return refuse('PLAYER_EXCLUDED');
    if (this.#play.operator === 'SUSPENDED') return refuse('GAME_SUSPENDED');
    if (message.amount < this.#limits.minBet) return refuse('AMOUNT_BELOW_MIN');
    if (message.amount > this.#limits.maxBet) return refuse('AMOUNT_ABOVE_MAX');
    if (message.autoCashout !== null && message.autoCashout > this.#config.maxMultiplierCents) return refuse('AUTO_CASHOUT_OUT_OF_RANGE');
    if (message.amount > this.#balance) return refuse('INSUFFICIENT_FUNDS');
    this.#balance -= message.amount;
    this.#betCounter += 1;
    const bet: Bet = {
      betId: `b-${String(this.#betCounter).padStart(6, '0')}`,
      roundId: round.roundId,
      slot: message.slot,
      amount: message.amount,
      autoCashout: message.autoCashout,
      status: 'ACTIVE',
      multiplier: null,
      payout: null,
      cancelledByPlayer: false,
    };
    this.#bets.set(bet.betId, bet);
    this.#later(0, () => this.#broadcast({ type: 'feed.bet', roundId: round.roundId, player: 'J***o', currency: this.#limits.currency, amount: bet.amount }));
    return {
      type: 'bet.accepted',
      requestId: message.requestId,
      betId: bet.betId,
      roundId: bet.roundId,
      slot: bet.slot,
      amount: bet.amount,
      autoCashout: bet.autoCashout,
      balance: this.#balance,
    };
  }

  #cancel(betId: string): ServerMessage {
    const bet = this.#bets.get(betId);
    const refuse = (code: ErrorCode & ('BETTING_CLOSED' | 'BET_NOT_FOUND' | 'BET_NOT_ACTIVE')): ServerMessage => ({
      type: 'bet.cancel_rejected',
      betId,
      code,
    });
    if (bet === undefined) return refuse('BET_NOT_FOUND');
    // Replaying a successful cancellation answers `bet.cancelled` again, with no second refund (D-062).
    if (bet.cancelledByPlayer) return { type: 'bet.cancelled', betId, roundId: bet.roundId, balance: this.#balance };
    if (bet.status !== 'ACTIVE') return refuse('BET_NOT_ACTIVE');
    if (this.#round === null || this.#round.roundId !== bet.roundId || this.#round.state !== 'BETTING') return refuse('BETTING_CLOSED');
    bet.status = 'CANCELLED';
    bet.cancelledByPlayer = true;
    this.#balance += bet.amount;
    return { type: 'bet.cancelled', betId, roundId: bet.roundId, balance: this.#balance };
  }

  #cashout(peer: ScriptedPeer, betId: string, requestId: string): void {
    const refuse = (code: 'BET_NOT_FOUND' | 'BET_NOT_ACTIVE' | 'ROUND_NOT_RUNNING' | 'CASHOUT_TOO_LATE'): void => {
      this.#emit(peer, { type: 'bet.cashout_rejected', betId, requestId, code });
    };
    const bet = this.#bets.get(betId);
    if (bet === undefined) return refuse('BET_NOT_FOUND');
    const round = this.#round;
    if (round !== null && round.roundId === bet.roundId && round.state === 'RUNNING' && round.startedAt !== null) {
      const elapsed = this.#now() - round.startedAt;
      // The reception time decides (SPEC §8): at or after the crash instant, the round ends first.
      if (elapsed >= elapsedMsToReach(round.crashPoint, this.#config.growthRatePerMs)) this.#crashRound(round);
    }
    if (bet.status === 'CASHED') {
      // One decision per bet (D-036): a replay gets the confirmed cashout again, never a second payout.
      this.#emit(peer, {
        type: 'bet.cashed',
        betId,
        roundId: bet.roundId,
        requestId,
        kind: 'MANUAL',
        multiplier: bet.multiplier ?? 100,
        payout: bet.payout ?? 1,
        balance: this.#balance,
      });
      return;
    }
    if (round === null || round.roundId !== bet.roundId) return refuse(bet.status === 'LOST' ? 'CASHOUT_TOO_LATE' : 'BET_NOT_ACTIVE');
    if (round.state === 'CRASHED') return refuse(bet.status === 'LOST' ? 'CASHOUT_TOO_LATE' : 'BET_NOT_ACTIVE');
    if (round.state !== 'RUNNING' || round.startedAt === null) return refuse('ROUND_NOT_RUNNING');
    if (bet.status !== 'ACTIVE') return refuse('BET_NOT_ACTIVE');
    const multiplier = multiplierCentsAt(this.#now() - round.startedAt, this.#config.growthRatePerMs);
    this.#cash(bet, Math.min(multiplier, round.crashPoint), 'MANUAL', requestId);
  }
}

function roundIdOf(chainIndex: number): string {
  return `r-${String(chainIndex + 1).padStart(6, '0')}`;
}
