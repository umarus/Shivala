import { nodeHashProvider } from '@shivala/fairness/node';
import type { HashProvider } from '@shivala/fairness';
import {
  chainIndexSchema,
  deriveEventId,
  engineEpochSchema,
  engineEventCursorSchema,
  gameConfigSnapshotSchema,
  roundIdSchema,
  seedHashSchema,
  seedSchema,
  validate,
} from '@shivala/protocol';
import type {
  BetsBetPlaced,
  BetsCancelRequested,
  BetsConfigPublished,
  BetsRoundClosed,
  EngineEvent,
  GameConfig,
  GameConfigSnapshot,
  GatewayCashoutRequested,
  PublicRoundSnapshot,
  RoundState,
  RoundVoidReason,
  ServerMessage,
} from '@shivala/protocol';

import { BetRegistry } from './bet-registry.js';
import type { Clock } from './clock.js';
import { silentLogger } from './logger.js';
import type { EngineLogger } from './logger.js';
import { assertValidOutput } from './output.js';
import type { EngineInput, EngineOutput, OutputSink } from './output.js';
import { drawRound } from './round-draw.js';
import type { RoundIdSource } from './round-ids.js';
import { Round } from './round.js';
import { EngineStartupError } from './seed-source.js';
import type { SeedSource } from './seed-source.js';

/**
 * State machine of the rounds (PLAN J2-K1; SPEC §3, §4, §8).
 *
 *     BETTING --(betting window elapsed)--> RUNNING --(crash instant)--> CRASHED
 *        |                                     |                           |
 *        +------------- voided ----------------+        (crashedDurationMs elapsed AND
 *                          |                             bets.round_closed received)
 *                          v                                               v
 *                  SETTLED (voided) <------ bets.round_closed ------   SETTLED --> next round
 *
 * Pure and deterministic: time, seeds, identifiers, outputs and logs are injected; the
 * machine touches neither Redis, nor a database, nor the network, and moves no money. It is
 * driven by two calls only:
 *
 * - `tick()`: brings the round up to the present instant of the injected clock;
 * - `handle(input)`: takes the reception time first, brings the round up to it, then applies
 *   the input (event of the bets service or command of a gateway).
 *
 * Transitions happen at their exact instant on the monotonic clock, however late the tick
 * that notices them: the run starts `bettingDurationMs` after the opening, the crash instant
 * is `elapsedMsToReach(crashPoint)` after the start, and events carry those instants.
 *
 * SECRECY (SPEC §3). The seed and the crash point are sealed in the round (`RoundSecret`) and
 * leave the machine through `engine.round_crashed`, `engine.round_voided` and what follows
 * them, never earlier. In particular the machine exposes NO deadline of the run: no "next
 * wake-up", no planned duration. Whoever drives it must poll `tick()` at a pace that does not
 * depend on the round. The next round is created only after the current one has revealed its
 * seed (D-062).
 */

export interface RoundMachineDeps {
  readonly clock: Clock;
  readonly seedSource: SeedSource;
  readonly roundIds: RoundIdSource;
  readonly output: OutputSink;
  readonly logger?: EngineLogger;
  /** Hashing implementation of the draw. Defaults to `node:crypto`. */
  readonly hash?: HashProvider;
}

export interface RoundMachineOptions {
  /** Epoch of this engine (D-059). Supplied at start-up in J2; taken with the lock in J3-K1. */
  readonly engineEpoch: number;
  /** `seq` of the last event already written to the stream (D-058); 0 for a new stream. */
  readonly lastEventSeq: number;
  /** Game configuration known at start-up (D-030). Without a valid one the engine does not start. */
  readonly initialConfig: GameConfigSnapshot;
}

/** Why the machine stopped creating rounds. A halt happens between two rounds only. */
export type HaltCode =
  | 'SEED_CHAIN_EXHAUSTED'
  | 'SEED_SOURCE_INVALID'
  | 'CHAIN_INDEX_NOT_INCREASING'
  | 'CHAIN_INDEX_NOT_ABOVE_WATERMARK'
  | 'ROUND_ID_INVALID'
  | 'SEED_FINGERPRINT_MISMATCH'
  | 'DRAW_REJECTED';

/**
 * - `IDLE`: not started. `HALTED`: stopped, see `haltCode`.
 * - `BETTING`, `RUNNING`, `CRASHED`: the state of the current round.
 * - `VOIDED`: the current round was voided and waits for `bets.round_closed`; its public state
 *   is `SETTLED` with the void marker (D-037).
 */
export type MachinePhase = 'IDLE' | 'BETTING' | 'RUNNING' | 'CRASHED' | 'VOIDED' | 'HALTED';

/** Public view of the machine: nothing in it depends on the sealed outcome of the round. */
export interface MachineStatus {
  readonly phase: MachinePhase;
  readonly roundId: string | null;
  readonly roundState: RoundState | null;
  readonly engineEpoch: number;
  readonly lastEventSeq: number;
  readonly configVersion: number;
  readonly registeredBetCount: number;
  readonly haltCode: HaltCode | null;
  /** Cashout requests received and left undecided: arbitration is J2-K2. */
  readonly unarbitratedCashoutRequests: number;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
}

export class RoundMachine {
  readonly #clock: Clock;
  readonly #seedSource: SeedSource;
  readonly #roundIds: RoundIdSource;
  readonly #output: OutputSink;
  readonly #logger: EngineLogger;
  readonly #hash: HashProvider;
  readonly #engineEpoch: number;

  #seq: number;
  #config: GameConfigSnapshot;
  #chainWatermark: number | null;
  #phase: MachinePhase = 'IDLE';
  #haltCode: HaltCode | null = null;
  #round: Round | null = null;
  #lastChainIndex: number | null = null;
  readonly #registry = new BetRegistry();
  /** `eventId` of the round-scoped inputs already answered in the current round. */
  readonly #answeredInputs = new Set<string>();
  #unarbitratedCashoutRequests = 0;

  // Present instant of the call in progress, on both clocks.
  #nowMs = Number.NEGATIVE_INFINITY;
  #wallNowMs = 0;

  // Instants of the current round on the monotonic clock.
  #bettingClosesAt = 0;
  #runStartedAt = 0;
  #crashedAt = 0;
  /** Reception instant of `bets.round_closed` for the current round, or `null`. */
  #closedAt: number | null = null;

  constructor(deps: RoundMachineDeps, options: RoundMachineOptions) {
    const epoch = validate(engineEpochSchema, options.engineEpoch);
    const cursor = validate(engineEventCursorSchema, { engineEpoch: 0, lastSeq: options.lastEventSeq });
    if (!epoch.ok || !cursor.ok) {
      throw new EngineStartupError('INVALID_ENGINE_POSITION', 'engineEpoch must be an integer >= 1 and lastEventSeq an integer >= 0');
    }
    const config = validate(gameConfigSnapshotSchema, options.initialConfig);
    if (!config.ok) {
      throw new EngineStartupError(
        'INVALID_GAME_CONFIG',
        `the game configuration snapshot is not valid: ${config.error.map((issue) => issue.path).join(', ')}`,
      );
    }
    this.#clock = deps.clock;
    this.#seedSource = deps.seedSource;
    this.#roundIds = deps.roundIds;
    this.#output = deps.output;
    this.#logger = deps.logger ?? silentLogger;
    this.#hash = deps.hash ?? nodeHashProvider;
    this.#engineEpoch = epoch.value;
    this.#seq = cursor.value.lastSeq;
    this.#config = deepFreeze(structuredClone(config.value));
    this.#chainWatermark = config.value.chainWatermark;
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /** Opens the first round. Returns `false` when the machine was already started. */
  start(): boolean {
    if (this.#phase !== 'IDLE') {
      return false;
    }
    this.#readClocks();
    this.#openRound(this.#nowMs);
    return true;
  }

  /** Brings the round up to the present instant. Call it at a pace independent of the round. */
  tick(): void {
    this.#readClocks();
    this.#advance();
  }

  /**
   * Applies an input. The reception time is taken first, before anything else (D-013), and the
   * round is brought up to that instant before the input is looked at: a bet read at or after
   * the closing instant is refused (D-035), and nothing is ever answered about a round the
   * machine has not itself seen crash.
   */
  handle(input: EngineInput): void {
    this.#readClocks();
    this.#advance();
    switch (input.type) {
      case 'bets.bet_placed':
        this.#onBetPlaced(input);
        break;
      case 'bets.cancel_requested':
        this.#onCancelRequested(input);
        break;
      case 'bets.round_closed':
        this.#onRoundClosed(input);
        break;
      case 'bets.config_published':
        this.#onConfigPublished(input);
        break;
      case 'gateway.cashout_requested':
        this.#onCashoutRequested(input);
        break;
      default: {
        const unreachable: never = input;
        throw new Error(`unknown engine input: ${String(unreachable)}`);
      }
    }
    this.#advance();
  }

  /**
   * The engine gives up the current round (`ENGINE_ABORT`, D-037): for instance it can no
   * longer guarantee that its decisions are delivered. Possible in `BETTING` and `RUNNING`
   * only; once a round has crashed its result stands. Returns whether a round was voided.
   *
   * This is a call of the engine process itself, not a command: no message can void a round
   * (D-056). The takeover of an interrupted round by a standby (`ENGINE_FAILOVER`) is J3-K1.
   */
  abortRound(): boolean {
    this.#readClocks();
    this.#advance();
    if (this.#phase !== 'BETTING' && this.#phase !== 'RUNNING') {
      return false;
    }
    this.#voidRound('ENGINE_ABORT');
    return true;
  }

  get status(): MachineStatus {
    const live = this.#liveRound();
    return {
      phase: this.#phase,
      roundId: live?.roundId ?? null,
      roundState: live?.state ?? null,
      engineEpoch: this.#engineEpoch,
      lastEventSeq: this.#seq,
      configVersion: this.#config.configVersion,
      registeredBetCount: this.#registry.activeCount,
      haltCode: this.#haltCode,
      unarbitratedCashoutRequests: this.#unarbitratedCashoutRequests,
    };
  }

  /**
   * Public state of the current round, as plain data (the content of
   * `REDIS_KEYS.roundSnapshot`), or `null`. The round object itself never leaves the machine:
   * nothing reachable from outside can be asked about its outcome.
   */
  get roundSnapshot(): PublicRoundSnapshot | null {
    return this.#liveRound()?.snapshot() ?? null;
  }

  toJSON(): MachineStatus {
    return this.status;
  }

  // -------------------------------------------------------------------------
  // Time
  // -------------------------------------------------------------------------

  #readClocks(): void {
    const monotonic = this.#clock.monotonicMs();
    if (!Number.isFinite(monotonic)) {
      throw new Error('the monotonic clock returned a non-finite value');
    }
    // A monotonic clock never goes back; hold the last instant if an injected one does.
    this.#nowMs = Math.max(this.#nowMs, monotonic);
    this.#wallNowMs = this.#clock.wallClockMs();
  }

  /** Wall-clock time of an instant of the monotonic clock, for display and archive. */
  #wallAt(instantMs: number): number {
    return Math.max(0, Math.round(this.#wallNowMs - (this.#nowMs - instantMs)));
  }

  /** Runs every transition that is due at the present instant, each at its own instant. */
  #advance(): void {
    const now = this.#nowMs;
    for (;;) {
      const round = this.#round;
      switch (this.#phase) {
        case 'IDLE':
        case 'HALTED':
          return;
        case 'BETTING':
          if (round === null || now < this.#bettingClosesAt) return;
          this.#startRun(round);
          break;
        case 'RUNNING':
          // The only question ever asked about the outcome, with the real elapsed time.
          // J2-K2 hooks in here, before the crash: thresholds (AUTO, MAX_PAYOUT) reached.
          if (round === null || !round.hasCrashedBy(now - this.#runStartedAt)) return;
          this.#crash(round);
          break;
        case 'CRASHED': {
          if (round === null || this.#closedAt === null) return;
          const due = this.#crashedAt + round.config.crashedDurationMs;
          if (now < due) return;
          this.#settle(round, Math.max(due, this.#closedAt));
          break;
        }
        case 'VOIDED':
          if (round === null || this.#closedAt === null) return;
          this.#settle(round, this.#closedAt);
          break;
        default: {
          const unreachable: never = this.#phase;
          throw new Error(`unknown machine phase: ${String(unreachable)}`);
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Transitions
  // -------------------------------------------------------------------------

  #openRound(at: number): void {
    this.#round = null;
    this.#registry.clear();
    this.#answeredInputs.clear();
    this.#closedAt = null;

    // The configuration of the round is frozen BEFORE the draw (ARCHITECTURE §8.6).
    const snapshot = this.#config;
    const config: GameConfig = snapshot.config;

    const seed = this.#seedSource.next();
    if (seed === null) {
      return this.#halt('SEED_CHAIN_EXHAUSTED');
    }
    if (
      !validate(chainIndexSchema, seed.chainIndex).ok ||
      !validate(seedSchema, seed.seed).ok ||
      !validate(seedHashSchema, seed.seedHash).ok
    ) {
      return this.#halt('SEED_SOURCE_INVALID');
    }
    // A chain index is never used twice: a reused seed would make the round predictable (D-030).
    if (this.#lastChainIndex !== null && seed.chainIndex <= this.#lastChainIndex) {
      return this.#halt('CHAIN_INDEX_NOT_INCREASING');
    }
    if (this.#chainWatermark !== null && seed.chainIndex <= this.#chainWatermark) {
      return this.#halt('CHAIN_INDEX_NOT_ABOVE_WATERMARK');
    }
    // The identifier comes from a source that knows nothing of the round (D-062, EC-26).
    const roundId = this.#roundIds.next();
    if (!validate(roundIdSchema, roundId).ok) {
      return this.#halt('ROUND_ID_INVALID');
    }
    const draw = drawRound(config, seed, this.#seedSource.publicSalt, this.#hash);
    if (!draw.ok) {
      return this.#halt(draw.error);
    }

    const openedAtMs = this.#wallAt(at);
    const round = new Round(
      {
        roundId,
        chainIndex: seed.chainIndex,
        configVersion: snapshot.configVersion,
        config,
        published: draw.value.published,
        openedAtMs,
        closesAtMs: openedAtMs + config.bettingDurationMs,
      },
      draw.value.secret,
    );
    this.#round = round;
    this.#lastChainIndex = seed.chainIndex;
    this.#bettingClosesAt = at + config.bettingDurationMs;
    this.#phase = 'BETTING';

    // The chain cursor is written before the round is announced (D-030).
    this.#write({
      kind: 'CHAIN_CURSOR',
      cursor: { chainIndex: round.chainIndex, roundId, updatedAtMs: this.#wallNowMs },
    });
    this.#emit({
      type: 'engine.round_opened',
      ...this.#header('engine.round_opened', roundId),
      chainIndex: round.chainIndex,
      seedHash: round.published.seedHash,
      openedAtMs: round.openedAtMs,
      closesAtMs: round.closesAtMs,
      configVersion: round.configVersion,
      config: round.config,
    });
    this.#write({ kind: 'SNAPSHOT', snapshot: round.snapshot() });
    this.#broadcastAll({
      type: 'round.betting',
      roundId,
      seedHash: round.published.seedHash,
      houseEdgeBps: round.published.houseEdgeBps,
      maxMultiplierCents: round.published.maxMultiplierCents,
      publicConfig: round.published.publicConfig,
      // Same value as `engine.round_opened.openedAtMs` and the public snapshot (PROTOCOL §5.1,
      // version 4): the wall-clock instant the round was created, taken BEFORE its draw.
      openedAtMs: round.openedAtMs,
      closesAt: round.closesAtMs,
    });
    this.#logger.info('round_opened', { roundId, chainIndex: round.chainIndex, configVersion: round.configVersion });
  }

  /** Betting closes at an instant of the engine's clock and waits for nobody (D-035). */
  #startRun(round: Round): void {
    const at = this.#bettingClosesAt;
    const startedAtMs = this.#wallAt(at);
    const registeredBetCount = this.#registry.activeCount;
    round.markStarted(startedAtMs);
    this.#runStartedAt = at;
    this.#phase = 'RUNNING';

    this.#emit({
      type: 'engine.round_started',
      ...this.#header('engine.round_started', round.roundId),
      startedAtMs,
      registeredBetCount,
    });
    this.#write({ kind: 'SNAPSHOT', snapshot: round.snapshot() });
    this.#broadcastAll({ type: 'round.started', roundId: round.roundId, startedAt: startedAtMs });
    this.#logger.info('round_started', { roundId: round.roundId, registeredBetCount });
  }

  #crash(round: Round): void {
    const outcome = round.markCrashed((revealed) => this.#wallAt(this.#runStartedAt + revealed.crashElapsedMs));
    this.#crashedAt = this.#runStartedAt + outcome.crashElapsedMs;
    this.#closedAt = null;
    this.#phase = 'CRASHED';
    const crashedAtMs = this.#wallAt(this.#crashedAt);

    // R-1 (D-019): a round that reaches the maximum multiplier cashes out every bet still
    // active at that multiplier. The decisions precede the crash in the stream (D-062).
    const maxMultiplierCents = round.published.maxMultiplierCents;
    let forcedCashouts = 0;
    if (outcome.crashPointCents === maxMultiplierCents) {
      for (const bet of this.#registry.activeBets()) {
        this.#registry.markCashed(bet.betId);
        this.#emit({
          type: 'engine.cashout_decided',
          ...this.#header('engine.cashout_decided', round.roundId, bet.betId),
          betId: bet.betId,
          playerId: bet.playerId,
          kind: 'MAX_MULTIPLIER',
          multiplierCents: maxMultiplierCents,
          elapsedMs: outcome.crashElapsedMs,
          requestId: null,
        });
        forcedCashouts += 1;
      }
    }

    this.#emit({
      type: 'engine.round_crashed',
      ...this.#header('engine.round_crashed', round.roundId),
      crashPointCents: outcome.crashPointCents,
      seed: outcome.seed,
      crashedAtMs,
      elapsedMs: outcome.crashElapsedMs,
    });
    this.#write({ kind: 'SNAPSHOT', snapshot: round.snapshot() });
    this.#broadcastAll({
      type: 'round.crashed',
      roundId: round.roundId,
      crashPoint: outcome.crashPointCents,
      seed: outcome.seed,
    });
    this.#logger.info('round_crashed', { roundId: round.roundId, forcedCashouts });
  }

  #voidRound(reason: RoundVoidReason): void {
    const round = this.#round;
    if (round === null || (this.#phase !== 'BETTING' && this.#phase !== 'RUNNING')) {
      return;
    }
    const voidedInState = this.#phase;
    const voidedAtMs = this.#wallAt(this.#nowMs);
    const outcome = round.markVoided(voidedAtMs);
    this.#closedAt = null;
    this.#phase = 'VOIDED';

    this.#emit({
      type: 'engine.round_voided',
      ...this.#header('engine.round_voided', round.roundId),
      reason,
      voidedInState,
      crashPointCents: outcome.crashPointCents,
      seed: outcome.seed,
      voidedAtMs,
    });
    this.#write({ kind: 'SNAPSHOT', snapshot: round.snapshot() });
    this.#broadcastAll({
      type: 'round.voided',
      roundId: round.roundId,
      reason,
      voidedInState,
      crashPoint: outcome.crashPointCents,
      seed: outcome.seed,
    });
    this.#logger.warn('round_voided', { roundId: round.roundId, reason, voidedInState });
  }

  /** `SETTLED` (D-025), then the next round at the same instant. */
  #settle(round: Round, at: number): void {
    const settledAtMs = this.#wallAt(at);
    round.markSettled(settledAtMs);
    this.#emit({
      type: 'engine.round_settled',
      ...this.#header('engine.round_settled', round.roundId),
      voided: round.voided,
      settledAtMs,
    });
    this.#write({ kind: 'SNAPSHOT', snapshot: round.snapshot() });
    this.#logger.info('round_settled', { roundId: round.roundId, voided: round.voided });
    this.#openRound(at);
  }

  #halt(code: HaltCode): void {
    this.#phase = 'HALTED';
    this.#haltCode = code;
    this.#logger.error('engine_halted', { code });
  }

  // -------------------------------------------------------------------------
  // Inputs
  // -------------------------------------------------------------------------

  /** Exactly one answer to each submission (D-035): registered if read during `BETTING`. */
  #onBetPlaced(input: BetsBetPlaced): void {
    const round = this.#liveRound();
    if (round === null || input.roundId !== round.roundId) {
      this.#emit({
        type: 'engine.bet_refused',
        ...this.#header('engine.bet_refused', input.roundId, input.betId),
        betId: input.betId,
        code: 'ROUND_NOT_FOUND',
      });
      return;
    }
    if (this.#alreadyAnswered(input.eventId, round.roundId)) {
      return;
    }
    if (this.#phase !== 'BETTING') {
      this.#emit({
        type: 'engine.bet_refused',
        ...this.#header('engine.bet_refused', round.roundId, input.betId),
        betId: input.betId,
        code: 'BETTING_CLOSED',
      });
      return;
    }
    if (!this.#registry.register(input)) {
      // Same betId under another eventId: the first submission was answered; say nothing more.
      this.#logger.warn('duplicate_bet_ignored', { roundId: round.roundId, betId: input.betId });
      return;
    }
    this.#emit({
      type: 'engine.bet_registered',
      ...this.#header('engine.bet_registered', round.roundId, input.betId),
      betId: input.betId,
    });
  }

  /** Exactly one answer to each cancellation request: withdrawn if read during `BETTING`. */
  #onCancelRequested(input: BetsCancelRequested): void {
    const round = this.#liveRound();
    const refuse = (code: 'BETTING_CLOSED' | 'BET_NOT_FOUND' | 'BET_NOT_ACTIVE'): void => {
      this.#emit({
        type: 'engine.cancel_refused',
        ...this.#header('engine.cancel_refused', input.roundId, input.betId),
        betId: input.betId,
        code,
      });
    };
    if (round === null || input.roundId !== round.roundId) {
      return refuse('BETTING_CLOSED');
    }
    if (this.#alreadyAnswered(input.eventId, round.roundId)) {
      return;
    }
    if (this.#phase !== 'BETTING') {
      return refuse('BETTING_CLOSED');
    }
    const outcome = this.#registry.unregister(input.betId, input.playerId);
    if (outcome !== 'UNREGISTERED') {
      return refuse(outcome);
    }
    this.#emit({
      type: 'engine.bet_unregistered',
      ...this.#header('engine.bet_unregistered', round.roundId, input.betId),
      betId: input.betId,
    });
  }

  /** The bets service recorded every outcome of the round (D-025): `SETTLED` may follow. */
  #onRoundClosed(input: BetsRoundClosed): void {
    const round = this.#liveRound();
    const expected = this.#phase === 'CRASHED' || this.#phase === 'VOIDED';
    if (round === null || input.roundId !== round.roundId || !expected || input.voided !== round.voided) {
      // Not the closure this machine is waiting for: it changes nothing, and it is not guessed.
      this.#logger.warn('round_closed_ignored', { roundId: input.roundId, voided: input.voided, phase: this.#phase });
      return;
    }
    this.#closedAt ??= this.#nowMs;
  }

  /** A newer configuration applies to the next round created, never to the current one (D-030). */
  #onConfigPublished(input: BetsConfigPublished): void {
    const { snapshot } = input;
    if (snapshot.chainWatermark !== null && (this.#chainWatermark === null || snapshot.chainWatermark > this.#chainWatermark)) {
      this.#chainWatermark = snapshot.chainWatermark;
    }
    if (snapshot.configVersion <= this.#config.configVersion) {
      return;
    }
    this.#config = deepFreeze(structuredClone(snapshot));
    this.#logger.info('config_received', { configVersion: snapshot.configVersion });
  }

  /**
   * Cashout arbitration is J2-K2 (reception time, multiplier, refusal after the crash instant,
   * idempotence). Until then a request is counted and left undecided: no decision and no
   * refusal is emitted, so that nothing half-arbitrated can be mistaken for the rule.
   */
  #onCashoutRequested(input: GatewayCashoutRequested): void {
    this.#unarbitratedCashoutRequests += 1;
    this.#logger.warn('cashout_request_not_arbitrated', { betId: input.betId, requestId: input.requestId });
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /** The round in progress: `null` before the start and once the machine is halted. */
  #liveRound(): Round | null {
    return this.#phase === 'IDLE' || this.#phase === 'HALTED' ? null : this.#round;
  }

  #alreadyAnswered(eventId: string, roundId: string): boolean {
    if (this.#answeredInputs.has(eventId)) {
      this.#logger.info('duplicate_input_ignored', { roundId, eventId });
      return true;
    }
    this.#answeredInputs.add(eventId);
    return false;
  }

  #header(
    type: EngineEvent['type'],
    roundId: string,
    betId?: string,
  ): { eventId: string; roundId: string; emittedAtMs: number; engineEpoch: number; seq: number } {
    return {
      eventId: deriveEventId(type, roundId, betId),
      roundId,
      emittedAtMs: this.#wallNowMs,
      engineEpoch: this.#engineEpoch,
      seq: this.#seq + 1,
    };
  }

  /** Durable event: numbered without gap, in the order it is written (D-058). */
  #emit(event: EngineEvent): void {
    this.#write({ kind: 'EVENT', event });
    this.#seq = event.seq;
  }

  #broadcastAll(message: ServerMessage): void {
    this.#write({ kind: 'BROADCAST', envelope: { audience: { kind: 'ALL' }, message } });
  }

  #write(output: EngineOutput): void {
    assertValidOutput(output);
    this.#output.write(output);
  }
}
