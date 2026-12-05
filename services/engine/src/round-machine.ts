import { nodeHashProvider } from '@shivala/fairness/node';
import type { HashProvider } from '@shivala/fairness';
import {
  chainIndexSchema,
  deriveEventId,
  engineEpochSchema,
  engineEventCursorSchema,
  roundIdSchema,
  seedHashSchema,
  seedSchema,
  validate,
} from '@shivala/protocol';
import type {
  BetsBetPlaced,
  BetsCancelRequested,
  BetsRoundClosed,
  CashoutKind,
  CashoutRejectionCode,
  ChainCursor,
  EngineEvent,
  GameConfig,
  GatewayCashoutRequested,
  RoundState,
  RoundVoidReason,
  ServerMessage,
} from '@shivala/protocol';
import type {
  BetsBetPlaced as RoomBetsBetPlaced,
  BetsCancelRequested as RoomBetsCancelRequested,
  BetsEvent as RoomBetsEvent,
  GatewayCashoutRequested as RoomGatewayCashoutRequested,
  OpsRoomPauseRequested,
  OpsRoomResumeRequested,
  RoomPlayState,
} from '@shivala/protocol/multi-operator';

import { BetRegistry, isOwnedBy } from './bet-registry.js';
import type { RegisteredBet } from './bet-registry.js';
import { buildCashoutSchedule } from './cashout-schedule.js';
import type { ScheduledCashout } from './cashout-schedule.js';
import type { Clock } from './clock.js';
import { silentLogger } from './logger.js';
import type { EngineLogger } from './logger.js';
import { isSealed } from './interrupted-round.js';
import type { InterruptedRound } from './interrupted-round.js';
import { assertValidOutput, EngineInvariantError } from './output.js';
import type { AnyEngineInput, AnyEngineOutput, OutputSink } from './output.js';
import { roomGameStateMessage, SINGLE_OPERATOR_ROOM, toRoomEvent, validateConfigSnapshot, validatePlayState } from './room.js';
import type { AnyBroadcastEnvelope, AnyEngineEvent, AnyPublicRoundSnapshot, ConfigSnapshotView, EngineRoom, RoomEngineServerMessage } from './room.js';
import { drawRound } from './round-draw.js';
import type { RoundIdSource } from './round-ids.js';
import { Round } from './round.js';
import { EngineStartupError } from './seed-source.js';
import type { RoundSeed, SeedSource } from './seed-source.js';

/**
 * State machine of the rounds and arbiter of the cashouts (PLAN J2-K1, J2-K2; SPEC §3, §4, §8).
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
 * CASHOUTS (D-013, ARCHITECTURE §8.4). The engine alone decides them, and it moves no money: a
 * decision is an `engine.cashout_decided` event carrying a multiplier, nothing else.
 *
 * - Manual: the time that counts is the reception time, taken first thing in `handle()`. The
 *   multiplier is the curve at that time, rounded down to the hundredth (D-021). A request
 *   received at or after the crash instant is refused, `CASHOUT_TOO_LATE`, and that refusal is
 *   only ever sent once the machine has itself emitted the crash.
 * - Automatic and forced: each bet has one threshold (`cashout-schedule.ts`); the decision is
 *   taken at the exact multiplier of the threshold, as soon as a tick or an input finds that
 *   the curve has reached it, whoever is or is not connected. A threshold equal to the crash
 *   point is won (D-020); in a round at 1.00x nothing is (D-022).
 * - At the maximum multiplier every bet still active is cashed out (D-019).
 * - One decision per bet. A request replayed with the same `requestId` gets the same answer.
 *
 * Every multiplier of a decision comes out of the sealed round (`RoundSecret.cashoutCentsAt`,
 * `RoundSecret.reachesThreshold`) or of its revealed outcome: none can exceed the crash point.
 *
 * SECRECY (SPEC §3). The seed and the crash point are sealed in the round (`RoundSecret`) and
 * leave the machine through `engine.round_crashed`, `engine.round_voided` and what follows
 * them, never earlier. In particular the machine exposes NO deadline of the run: no "next
 * wake-up", no planned duration. Whoever drives it must poll `tick()` at a pace that does not
 * depend on the round. The next round is created only after the current one has revealed its
 * seed (D-062).
 *
 * TAKEOVER (J3-K1; SPEC §8 "Pannes"; D-037, D-059 E-4, D-086 point 3). A machine built with
 * `interruptedRound` does not open a round when it starts: it first deals with the round its
 * predecessor left unfinished.
 *
 * - Left in `BETTING` or `RUNNING`: the FIRST event of this machine voids it (`ENGINE_FAILOVER`,
 *   `voidedInState` = the state left), which reveals its seed; then it waits for
 *   `bets.round_closed`, settles it, and opens the next round at the next chain index.
 * - Left in `CRASHED`: the result stands; the machine waits for `bets.round_closed` (and for
 *   what is left of `crashedDurationMs`) and settles it.
 * - Left voided and not settled: the machine waits for `bets.round_closed` and settles it.
 *
 * The machine knows nothing of the bets of that round (they were in the memory of the stopped
 * engine): a bet or a cancellation read for it is refused `BETTING_CLOSED`. While the round
 * taken over is the live round, EVERY cashout request gets the same refusal, which speaks of
 * the round and not of the bet (D-094 point 3): `ROUND_NOT_RUNNING` when it was left in
 * `BETTING`, in `RUNNING` or already voided, `CASHOUT_TOO_LATE` when it was left in `CRASHED`.
 * The state of that round is public by then: the answer reveals nothing. A cashout decision
 * WRITTEN before the stop stands; one that was only in memory never existed. The money follows
 * from the events, in the bets service.
 *
 * PAUSE OF THE ROOM (J6-K1, D-107; the end-of-round rule is the recommendation of Q-27,
 * PROVISIONAL while Q-27 is open). Engine of a room only. `ops.room_pause_requested` lets the
 * round in progress go to `SETTLED` exactly as it would have (state `PAUSE_REQUESTED`), then the
 * machine opens no round and draws no seed (phase and state `PAUSED`) until
 * `ops.room_resume_requested`, which opens the next round at the next chain index (a resume
 * received before the end of the round simply cancels the pause). A command replayed with the
 * same `requestId` has one effect; a pause of a paused room, a resume of an open room, none.
 * The state of the room is public (`PLAY_STATE` output): it names the state, the instant, the
 * request and its author, nothing about a round. The engine that takes over reads it back: a
 * room paused stays paused, a pause requested is honoured at the end of the round taken over.
 *
 * STOP AFTER THE ROUND (Q-27, not decided: a setting of the process, off by default).
 * `requestStopAfterRound()` lets the round in progress reach `SETTLED` and opens no other: the
 * machine halts with `STOP_REQUESTED`. Nothing about the round changes, and nothing is
 * announced before its settlement.
 *
 * The seed revealed by the takeover is the seed of the interrupted round and of no other: it
 * is the one seed drawn before `start()`, at the chain index of the opening event of that
 * round, and the fingerprint published at that opening must be its own.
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
  /**
   * Configuration known at start-up (D-030): the global `GameConfigSnapshot` in the
   * single-operator contract, the `RoomGameConfigSnapshot` of the room otherwise. Without a
   * valid one the engine does not start.
   */
  readonly initialConfig: ConfigSnapshotView;
  /** The contract and room of this engine (J6-K1). Defaults to the single-operator contract. */
  readonly room?: EngineRoom;
  /**
   * State of the room the previous engine left (`RoomPlayState`), engine of a room only; `null`
   * or absent: the room is open and this machine publishes it so.
   */
  readonly initialPlayState?: RoomPlayState | null;
  /**
   * The round the previous engine left unfinished (J3-K1, D-086 point 3): `start()` takes it
   * over instead of opening a round. When it was left in `BETTING` or `RUNNING`, the seed
   * source must hand out the seed of THAT round first (`nextIndex` = its chain index).
   */
  readonly interruptedRound?: InterruptedRound | null;
}

/** Why the machine stopped creating rounds. A halt happens between two rounds only. */
export type HaltCode =
  | 'SEED_CHAIN_EXHAUSTED'
  | 'SEED_SOURCE_INVALID'
  | 'CHAIN_INDEX_NOT_INCREASING'
  | 'CHAIN_INDEX_NOT_ABOVE_WATERMARK'
  | 'ROUND_ID_INVALID'
  | 'SEED_FINGERPRINT_MISMATCH'
  | 'DRAW_REJECTED'
  /** The room has no valid state (J6-K1): the start-up checks prevent it. */
  | 'PLAY_STATE_INVALID'
  /** Not a fault: `requestStopAfterRound()` was called, and the round in progress is settled. */
  | 'STOP_REQUESTED';

/**
 * - `IDLE`: not started. `HALTED`: stopped, see `haltCode`.
 * - `BETTING`, `RUNNING`, `CRASHED`: the state of the current round.
 * - `VOIDED`: the current round was voided and waits for `bets.round_closed`; its public state
 *   is `SETTLED` with the void marker (D-037).
 * - `PAUSED`: the room is paused (J6-K1): no round in progress, none opens until it resumes.
 */
export type MachinePhase = 'IDLE' | 'BETTING' | 'RUNNING' | 'CRASHED' | 'VOIDED' | 'PAUSED' | 'HALTED';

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
  /** The room of the engine, `null` in the single-operator contract. */
  readonly roomId: string | null;
  /** State of the room (J6-K1); always `OPEN` in the single-operator contract. */
  readonly playState: RoomPlayState['state'];
}

/** What a cashout request was answered: decided, or refused with a code. */
type CashoutAnswer = 'DECIDED' | CashoutRejectionCode;

/** Answers kept per round for replayed inputs; beyond these bounds the oldest knowledge is dropped. */
const MAX_REMEMBERED_CASHOUT_ANSWERS = 200_000;
const MAX_REMEMBERED_FOREIGN_REFUSALS = 10_000;
/** `requestId` of the pause and resume commands already applied by this machine. */
const MAX_REMEMBERED_PLAY_REQUESTS = 10_000;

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
  readonly #room: EngineRoom;

  #seq: number;
  #config: ConfigSnapshotView;
  /** State of the room (J6-K1); `null` in the single-operator contract, which has no pause. */
  #playState: RoomPlayState | null = null;
  /** Whether the state of the room still has to be published (the key was absent at start-up). */
  #playStateUnpublished = false;
  readonly #playRequests = new Set<string>();
  #chainWatermark: number | null;
  #phase: MachinePhase = 'IDLE';
  #haltCode: HaltCode | null = null;
  #round: Round | null = null;
  #lastChainIndex: number | null = null;
  readonly #registry = new BetRegistry();
  /** `eventId` of the round-scoped inputs already answered in the current round. */
  readonly #answeredInputs = new Set<string>();
  /** `bets.bet_placed` of another round already refused (D-064, S-5: one answer per bet). */
  readonly #foreignRefusals = new Set<string>();
  /** Answer given to each cashout request of the current round, by player, bet and `requestId`. */
  readonly #cashoutAnswers = new Map<string, CashoutAnswer>();
  /** The round to take over at `start()`, rebuilt and sealed at construction; `null` otherwise. */
  #takeover: { readonly left: InterruptedRound['left']; readonly round: Round; readonly crashedAtMs: number } | null = null;
  /** State in which the live round was left by the previous engine; `null` for a round of this machine. */
  #takenOverLeft: InterruptedRound['left'] | null = null;
  /** Set by `requestStopAfterRound()`: no round is opened after the next settlement. */
  #stopAfterRound = false;
  /** Thresholds of the bets of the run, in the order the curve reaches them, and the next one. */
  #schedule: ScheduledCashout[] = [];
  #scheduleNext = 0;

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
    const room = options.room ?? SINGLE_OPERATOR_ROOM;
    const config = validateConfigSnapshot(room, options.initialConfig);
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
    this.#room = room;
    this.#seq = cursor.value.lastSeq;
    this.#config = deepFreeze(structuredClone(config.value));
    this.#chainWatermark = config.value.chainWatermark;
    if (room.roomId !== null) {
      const initial = options.initialPlayState ?? null;
      if (initial !== null && !validatePlayState(room, initial).ok) {
        throw new EngineStartupError('PLAY_STATE_INVALID', 'the state of the room does not match its schema or names another room');
      }
      // Until `start()` reads the clocks, a room without a state is open since an unknown instant.
      this.#playState = initial === null ? null : deepFreeze(structuredClone(initial));
      this.#playStateUnpublished = initial === null;
    }
    if (options.interruptedRound !== undefined && options.interruptedRound !== null) {
      this.#takeover = this.#rebuild(options.interruptedRound);
    }
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * Takes over the round the previous engine left unfinished, if there is one; otherwise opens
   * the first round. Returns `false` when the machine was already started.
   */
  start(): boolean {
    if (this.#phase !== 'IDLE') {
      return false;
    }
    this.#readClocks();
    if (this.#room.roomId !== null && this.#playState === null) {
      this.#playState = this.#playStateOf('OPEN', null, null);
    }
    const takeover = this.#takeover;
    this.#takeover = null;
    if (takeover !== null) {
      // A pause requested or in force waits for the end of the round taken over (`#settle`).
      this.#takeOver(takeover);
    } else if (this.#playState !== null && this.#playState.state !== 'OPEN') {
      // The room was paused, or its pause requested, by the previous engine: no round, no seed.
      this.#enterPaused(this.#nowMs);
    } else {
      this.#openRound(this.#nowMs);
    }
    if (this.#playStateUnpublished && this.#playState !== null) {
      this.#publishPlayState(this.#playState);
    }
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
  handle(input: AnyEngineInput): void {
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
      case 'bets.room_config_published':
        this.#onConfigPublished(input.snapshot);
        break;
      case 'gateway.cashout_requested':
        this.#onCashoutRequested(input);
        break;
      case 'ops.room_pause_requested':
        this.#onPauseRequested(input);
        break;
      case 'ops.room_resume_requested':
        this.#onResumeRequested(input);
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
   * (D-056). The round an engine left unfinished is voided by its successor (`ENGINE_FAILOVER`).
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

  /**
   * Asks the machine to open no other round: the round in progress goes on to `SETTLED` exactly
   * as it would have, then the machine halts (`STOP_REQUESTED`). Without a round in progress it
   * halts at once. Returns whether the machine is halted already.
   */
  requestStopAfterRound(): boolean {
    this.#stopAfterRound = true;
    if (this.#phase === 'IDLE' || this.#phase === 'PAUSED') {
      this.#halt('STOP_REQUESTED');
    }
    return this.#phase === 'HALTED';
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
      roomId: this.#room.roomId,
      playState: this.#playState?.state ?? 'OPEN',
    };
  }

  /** State of the room, public (J6-K1); `null` in the single-operator contract and before `start()`. */
  get playState(): RoomPlayState | null {
    return this.#playState;
  }

  /**
   * Public state of the current round, as plain data (the content of
   * `REDIS_KEYS.roundSnapshot`), or `null`. The round object itself never leaves the machine:
   * nothing reachable from outside can be asked about its outcome.
   */
  get roundSnapshot(): AnyPublicRoundSnapshot | null {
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
        case 'PAUSED':
        case 'HALTED':
          return;
        case 'BETTING':
          if (round === null || now < this.#bettingClosesAt) return;
          this.#startRun(round);
          break;
        case 'RUNNING': {
          if (round === null) return;
          // Every question asked about the outcome is asked with the real elapsed time.
          const elapsedMs = now - this.#runStartedAt;
          // Thresholds first: a decision precedes the crash of its round in the stream.
          this.#decideReachedThresholds(round, elapsedMs);
          if (!round.hasCrashedBy(elapsedMs)) return;
          this.#crash(round);
          break;
        }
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
    this.#takenOverLeft = null;
    this.#registry.clear();
    this.#answeredInputs.clear();
    this.#cashoutAnswers.clear();
    this.#schedule = [];
    this.#scheduleNext = 0;
    this.#closedAt = null;

    // The configuration of the round is frozen BEFORE the draw (ARCHITECTURE §8.6).
    const snapshot = this.#config;
    const { config } = snapshot;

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
    const draw = drawRound(config, seed, this.#seedSource.publicSalt, this.#hash, this.#room);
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
        roomId: this.#room.roomId,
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
      // The configuration as received and checked (`validateConfigSnapshot`): the global one in
      // the single-operator contract, the room's in a room — which `assertValidOutput` checks
      // again, against the schema of the contract, before the event leaves.
      config: round.config as GameConfig,
    });
    this.#write({ kind: 'SNAPSHOT', snapshot: round.snapshot() });
    const announced = {
      type: 'round.betting' as const,
      roundId,
      seedHash: round.published.seedHash,
      houseEdgeBps: round.published.houseEdgeBps,
      maxMultiplierCents: round.published.maxMultiplierCents,
      // Same value as `engine.round_opened.openedAtMs` and the public snapshot (PROTOCOL §5.1,
      // version 4): the wall-clock instant the round was created, taken BEFORE its draw.
      openedAtMs: round.openedAtMs,
      closesAt: round.closesAtMs,
    };
    const { publicConfig } = round.published;
    // The whole public configuration (single-operator contract), or the room's only (J6-K1).
    this.#broadcastAll('minBet' in publicConfig ? { ...announced, publicConfig } : { ...announced, publicConfig });
    this.#logger.info('round_opened', { roundId, chainIndex: round.chainIndex, configVersion: round.configVersion });
  }

  /**
   * Rebuilds the round the previous engine left unfinished, from the public facts of its
   * events. Runs at construction: an engine whose chain or salt is not the one that round was
   * drawn with does not start. Throws `EngineStartupError`; no message quotes a seed.
   */
  #rebuild(interrupted: InterruptedRound): { readonly left: InterruptedRound['left']; readonly round: Round; readonly crashedAtMs: number } {
    const { opened } = interrupted;
    let roundSeed: RoundSeed;
    if (isSealed(interrupted)) {
      // The one seed taken before `start()`: the seed of the interrupted round, still secret.
      const next = this.#seedSource.next();
      if (next === null || next.chainIndex !== opened.chainIndex || next.seedHash !== opened.seedHash) {
        throw new EngineStartupError('INTERRUPTED_ROUND_SEED_MISMATCH', 'the seed source does not hand out the seed of the interrupted round');
      }
      roundSeed = next;
    } else {
      // Already revealed by the stopped engine: public.
      const seed = interrupted.left === 'CRASHED' ? interrupted.crashed.seed : interrupted.voided.seed;
      roundSeed = { chainIndex: opened.chainIndex, seedHash: opened.seedHash, seed };
    }
    // The same draw as at the opening, with the configuration frozen for that round.
    const draw = drawRound(opened.config, roundSeed, this.#seedSource.publicSalt, this.#hash, this.#room);
    if (!draw.ok) {
      throw new EngineStartupError(`INTERRUPTED_ROUND_${draw.error}`, 'the interrupted round cannot be drawn again from its seed');
    }
    const round = new Round(
      {
        roundId: opened.roundId,
        chainIndex: opened.chainIndex,
        configVersion: opened.configVersion,
        config: deepFreeze(structuredClone(opened.config)),
        published: draw.value.published,
        openedAtMs: opened.openedAtMs,
        closesAtMs: opened.closesAtMs,
        roomId: this.#room.roomId,
      },
      draw.value.secret,
    );
    let crashedAtMs = 0;
    switch (interrupted.left) {
      case 'BETTING':
        break;
      case 'RUNNING':
        round.markStarted(interrupted.startedAtMs);
        break;
      case 'CRASHED': {
        round.markStarted(interrupted.startedAtMs);
        crashedAtMs = interrupted.crashed.crashedAtMs;
        const outcome = round.markCrashed(() => crashedAtMs);
        if (outcome.crashPointCents !== interrupted.crashed.crashPointCents) {
          throw new EngineStartupError('INTERRUPTED_ROUND_OUTCOME_MISMATCH', 'the crash point written for the interrupted round is not the one of its seed under this salt');
        }
        break;
      }
      case 'VOIDED': {
        if (interrupted.startedAtMs !== null) {
          round.markStarted(interrupted.startedAtMs);
        }
        const outcome = round.markVoided(interrupted.voided.voidedAtMs);
        if (outcome.crashPointCents !== interrupted.voided.crashPointCents) {
          throw new EngineStartupError('INTERRUPTED_ROUND_OUTCOME_MISMATCH', 'the crash point written for the interrupted round is not the one of its seed under this salt');
        }
        break;
      }
      default: {
        const unreachable: never = interrupted;
        throw new Error(`unknown interrupted round: ${String(unreachable)}`);
      }
    }
    return { left: interrupted.left, round, crashedAtMs };
  }

  /**
   * First act of an engine that takes over (D-059 E-4, D-086 point 3). A round left in
   * `BETTING` or `RUNNING` is voided here and now: this is the first event of this engine.
   * A round whose outcome is already written is left as it is and waits for its settlement.
   */
  #takeOver(takeover: { readonly left: InterruptedRound['left']; readonly round: Round; readonly crashedAtMs: number }): void {
    const { left, round } = takeover;
    this.#round = round;
    this.#lastChainIndex = round.chainIndex;
    this.#closedAt = null;
    this.#takenOverLeft = left;
    this.#logger.warn('round_taken_over', { roundId: round.roundId, chainIndex: round.chainIndex, left });
    switch (left) {
      case 'BETTING':
      case 'RUNNING':
        this.#phase = left;
        this.#voidRound('ENGINE_FAILOVER');
        break;
      case 'CRASHED':
        this.#phase = 'CRASHED';
        // What is left of `crashedDurationMs`, counted from the crash on the wall clock: the
        // monotonic clock of the stopped engine is gone. Never in the future.
        this.#crashedAt = this.#nowMs - Math.max(0, this.#wallNowMs - takeover.crashedAtMs);
        break;
      case 'VOIDED':
        this.#phase = 'VOIDED';
        break;
      default: {
        const unreachable: never = left;
        throw new Error(`unknown state of an interrupted round: ${String(unreachable)}`);
      }
    }
  }

  /** Betting closes at an instant of the engine's clock and waits for nobody (D-035). */
  #startRun(round: Round): void {
    const at = this.#bettingClosesAt;
    const startedAtMs = this.#wallAt(at);
    const registeredBetCount = this.#registry.activeCount;
    round.markStarted(startedAtMs);
    this.#runStartedAt = at;
    this.#phase = 'RUNNING';
    // Betting is closed: the bets of the run and their thresholds are known (public data).
    this.#schedule = buildCashoutSchedule(this.#registry.activeBets(), round.config.growthRatePerMs);
    this.#scheduleNext = 0;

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

  /**
   * Automatic and forced cashouts (SPEC §8, D-020, D-032): decides every threshold the curve
   * has reached `elapsedMs` after the start, in the order it reached them, each at its exact
   * multiplier. The sealed round says whether the run was still alive at that multiplier.
   */
  #decideReachedThresholds(round: Round, elapsedMs: number): void {
    const schedule = this.#schedule;
    let decided = 0;
    while (this.#scheduleNext < schedule.length) {
      const entry = schedule[this.#scheduleNext];
      if (entry === undefined || entry.reachElapsedMs > elapsedMs) break;
      this.#scheduleNext += 1;
      if (this.#registry.statusOf(entry.bet.betId) !== 'ACTIVE') continue;
      // `false` here means the round crashed below the threshold: the bet stays active and is lost.
      if (!round.reachesThreshold(entry.multiplierCents, elapsedMs)) continue;
      this.#decideCashout(round, entry.bet, entry.kind, entry.multiplierCents, entry.reachElapsedMs, null);
      decided += 1;
    }
    if (decided > 0) {
      this.#logger.info('threshold_cashouts_decided', { roundId: round.roundId, decided });
    }
  }

  /** The single place a cashout decision is written: one per bet, never undone. */
  #decideCashout(
    round: Round,
    bet: RegisteredBet,
    kind: CashoutKind,
    multiplierCents: number,
    elapsedMs: number,
    requestId: string | null,
  ): void {
    if (!this.#registry.markCashed(bet.betId)) {
      throw new EngineInvariantError('engine.cashout_decided', ['bet not active']);
    }
    this.#emit({
      type: 'engine.cashout_decided',
      ...this.#header('engine.cashout_decided', round.roundId, bet.betId),
      betId: bet.betId,
      playerId: bet.playerId,
      kind,
      multiplierCents,
      elapsedMs,
      requestId,
    }, bet.operatorId);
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
        this.#decideCashout(round, bet, 'MAX_MULTIPLIER', maxMultiplierCents, outcome.crashElapsedMs, null);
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
    if (this.#stopAfterRound) {
      this.#round = null;
      this.#takenOverLeft = null;
      this.#halt('STOP_REQUESTED');
      return;
    }
    if (this.#playState !== null && this.#playState.state !== 'OPEN') {
      // The pause asked during the round takes effect now, once the round is archived.
      this.#enterPaused(at);
      return;
    }
    this.#openRound(at);
  }

  /**
   * No round in progress and none opens (J6-K1): the seed source is not touched. The public
   * state of the last round stays as it is (archived, its seed revealed).
   */
  #enterPaused(at: number): void {
    this.#round = null;
    this.#takenOverLeft = null;
    this.#registry.clear();
    this.#answeredInputs.clear();
    this.#cashoutAnswers.clear();
    this.#schedule = [];
    this.#scheduleNext = 0;
    this.#closedAt = null;
    this.#phase = 'PAUSED';
    const state = this.#playState;
    if (state !== null && state.state !== 'PAUSED') {
      // Same request and author: the pause that led here; the instant is the end of the round.
      this.#setPlayState(this.#playStateOf('PAUSED', state.requestId, state.requestedBy, this.#wallAt(at)));
    }
    this.#logger.info('room_paused', { roomId: this.#room.roomId, requestId: state?.requestId ?? null });
  }

  #halt(code: HaltCode): void {
    this.#phase = 'HALTED';
    this.#haltCode = code;
    if (code === 'STOP_REQUESTED') {
      this.#logger.info('engine_halted', { code });
    } else {
      this.#logger.error('engine_halted', { code });
    }
  }

  // -------------------------------------------------------------------------
  // Inputs
  // -------------------------------------------------------------------------

  /** Exactly one answer to each submission (D-035): registered if read during `BETTING`. */
  #onBetPlaced(input: BetsBetPlaced | RoomBetsBetPlaced): void {
    const round = this.#liveRound();
    if (round === null || input.roundId !== round.roundId) {
      // One answer per bet (D-064, S-5): a submission of another round read again is not refused twice.
      if (this.#foreignRefusals.has(input.eventId)) {
        this.#logger.info('duplicate_input_ignored', { roundId: input.roundId, eventId: input.eventId });
        return;
      }
      if (this.#foreignRefusals.size >= MAX_REMEMBERED_FOREIGN_REFUSALS) {
        this.#foreignRefusals.clear();
      }
      this.#foreignRefusals.add(input.eventId);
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
  #onCancelRequested(input: BetsCancelRequested | RoomBetsCancelRequested): void {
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
    const outcome = this.#registry.unregister(input.betId, input.playerId, operatorOf(input));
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
  #onRoundClosed(input: BetsRoundClosed | Extract<RoomBetsEvent, { type: 'bets.round_closed' }>): void {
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
  #onConfigPublished(snapshot: ConfigSnapshotView): void {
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
   * Manual cashout (D-013, SPEC §8). `handle()` took the reception time and brought the round
   * up to it before this is called: every threshold reached by then is decided, and a round
   * whose crash instant is reached has crashed, visibly.
   *
   * One answer per request: replayed with the same `requestId`, a request gets the answer it
   * got the first time — no second decision, and the same refusal again.
   */
  #onCashoutRequested(input: GatewayCashoutRequested | RoomGatewayCashoutRequested): void {
    const key = `${operatorOf(input) ?? ''}\u0000${input.playerId}\u0000${input.betId}\u0000${input.requestId}`;
    const previous = this.#cashoutAnswers.get(key);
    if (previous !== undefined) {
      this.#logger.info('cashout_request_replayed', { betId: input.betId, requestId: input.requestId });
      if (previous !== 'DECIDED') {
        this.#rejectCashout(input, previous);
      }
      return;
    }
    const answer = this.#arbitrateCashout(input);
    if (answer !== 'DECIDED') {
      this.#rejectCashout(input, answer);
    }
    if (this.#cashoutAnswers.size < MAX_REMEMBERED_CASHOUT_ANSWERS) {
      this.#cashoutAnswers.set(key, answer);
    }
  }

  #arbitrateCashout(input: GatewayCashoutRequested | RoomGatewayCashoutRequested): CashoutAnswer {
    const round = this.#liveRound();
    // A round taken over: its bets are unknown here, and its state is public. One answer for
    // every request, about the round (D-094 point 3).
    if (round !== null && this.#takenOverLeft !== null) {
      return this.#takenOverLeft === 'CRASHED' ? 'CASHOUT_TOO_LATE' : 'ROUND_NOT_RUNNING';
    }
    const bet = this.#registry.get(input.betId);
    // Unknown bet and bet of another player are not distinguished, on purpose.
    if (round === null || bet === undefined || !isOwnedBy(bet, input.playerId, operatorOf(input))) {
      return 'BET_NOT_FOUND';
    }
    if (this.#registry.statusOf(bet.betId) !== 'ACTIVE') {
      return 'BET_NOT_ACTIVE';
    }
    switch (this.#phase) {
      case 'BETTING':
      case 'VOIDED':
        return 'ROUND_NOT_RUNNING';
      case 'CRASHED':
        // The machine has emitted the crash already: this refusal announces nothing (PROTOCOL §6.3).
        return 'CASHOUT_TOO_LATE';
      case 'RUNNING': {
        const elapsedMs = this.#nowMs - this.#runStartedAt;
        const multiplierCents = round.cashoutCentsAt(elapsedMs);
        if (multiplierCents === null) {
          // `#advance` crashes the round as soon as its crash instant is reached.
          throw new EngineInvariantError('cashout arbitration', ['round still RUNNING at its crash instant']);
        }
        this.#decideCashout(round, bet, 'MANUAL', multiplierCents, elapsedMs, input.requestId);
        this.#logger.info('cashout_decided', { roundId: round.roundId, betId: bet.betId, requestId: input.requestId });
        return 'DECIDED';
      }
      case 'IDLE':
      case 'PAUSED':
      case 'HALTED':
        return 'BET_NOT_FOUND';
      default: {
        const unreachable: never = this.#phase;
        throw new Error(`unknown machine phase: ${String(unreachable)}`);
      }
    }
  }

  /** A refusal goes to the player who asked, and to nobody else (D-053). */
  #rejectCashout(input: GatewayCashoutRequested | RoomGatewayCashoutRequested, code: CashoutRejectionCode): void {
    const message = { type: 'bet.cashout_rejected' as const, betId: input.betId, requestId: input.requestId, code };
    const envelope: AnyBroadcastEnvelope =
      'operatorId' in input
        ? { audience: { kind: 'PLAYER', operatorId: input.operatorId, playerId: input.playerId }, message }
        : { audience: { kind: 'PLAYER', playerId: input.playerId }, message };
    this.#write({ kind: 'BROADCAST', envelope });
    this.#logger.info('cashout_refused', { betId: input.betId, requestId: input.requestId, code });
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /** The round in progress: `null` before the start, while the room is paused and once the machine is halted. */
  #liveRound(): Round | null {
    return this.#phase === 'IDLE' || this.#phase === 'PAUSED' || this.#phase === 'HALTED' ? null : this.#round;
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

  /**
   * Durable event: numbered without gap, in the order it is written (D-058). In a room it
   * carries `roomId`, and a cashout decision the operator of the bet (D-101).
   */
  #emit(event: EngineEvent, operatorId: string | null = null): void {
    const { roomId } = this.#room;
    this.#write({ kind: 'EVENT', event: roomId === null ? event : toRoomEvent(event, roomId, operatorId) });
    this.#seq = event.seq;
  }

  #broadcastAll(message: ServerMessage | RoomEngineServerMessage): void {
    this.#write({ kind: 'BROADCAST', envelope: { audience: { kind: 'ALL' }, message } as AnyBroadcastEnvelope });
  }

  /**
   * Every output leaves here, checked against the schema of the contract of the room FIRST:
   * the machine builds them for either contract, and only a valid one goes out (a mismatch is
   * an `EngineInvariantError`, a bug).
   */
  #write(output: MachineOutput): void {
    const checked = output as AnyEngineOutput;
    assertValidOutput(checked, this.#room);
    this.#output.write(checked);
  }

  // -------------------------------------------------------------------------
  // State of the room (J6-K1)
  // -------------------------------------------------------------------------

  /** Pause of the room (D-107): the round in progress goes to its end, then no round opens. */
  #onPauseRequested(input: OpsRoomPauseRequested): void {
    const state = this.#playState;
    if (state === null || input.roomId !== this.#room.roomId) {
      this.#logger.warn('play_command_ignored', { type: input.type, requestId: input.requestId });
      return;
    }
    if (this.#isReplayedPlayRequest(input.requestId, state)) {
      return;
    }
    if (state.state !== 'OPEN') {
      this.#logger.info('room_pause_without_effect', { roomId: input.roomId, requestId: input.requestId, state: state.state });
      return;
    }
    if (this.#phase === 'HALTED') {
      // No round will be played by this machine any more: the room is paused at once.
      this.#setPlayState(this.#playStateOf('PAUSED', input.requestId, input.requestedBy));
    } else {
      // A round is in progress (or, before `start()`, may be taken over): it goes to its end.
      this.#setPlayState(this.#playStateOf('PAUSE_REQUESTED', input.requestId, input.requestedBy));
    }
    this.#logger.info('room_pause_requested', { roomId: input.roomId, requestId: input.requestId, requestedBy: input.requestedBy });
  }

  /** Resume of the room (D-107): a paused room opens its next round now, at the next chain index. */
  #onResumeRequested(input: OpsRoomResumeRequested): void {
    const state = this.#playState;
    if (state === null || input.roomId !== this.#room.roomId) {
      this.#logger.warn('play_command_ignored', { type: input.type, requestId: input.requestId });
      return;
    }
    if (this.#isReplayedPlayRequest(input.requestId, state)) {
      return;
    }
    if (state.state === 'OPEN') {
      this.#logger.info('room_resume_without_effect', { roomId: input.roomId, requestId: input.requestId });
      return;
    }
    this.#setPlayState(this.#playStateOf('OPEN', input.requestId, input.requestedBy));
    this.#logger.info('room_resumed', { roomId: input.roomId, requestId: input.requestId, requestedBy: input.requestedBy, wasPaused: this.#phase === 'PAUSED' });
    if (this.#phase === 'PAUSED') {
      this.#openRound(this.#nowMs);
    }
  }

  /** One effect per `requestId`: the last command the state names, and those this machine applied. */
  #isReplayedPlayRequest(requestId: string, state: RoomPlayState): boolean {
    if (state.requestId === requestId || this.#playRequests.has(requestId)) {
      this.#logger.info('play_command_replayed', { requestId });
      return true;
    }
    if (this.#playRequests.size >= MAX_REMEMBERED_PLAY_REQUESTS) {
      this.#playRequests.clear();
    }
    this.#playRequests.add(requestId);
    return false;
  }

  #playStateOf(state: RoomPlayState['state'], requestId: string | null, requestedBy: string | null, sinceMs = this.#wallNowMs): RoomPlayState {
    const roomId = this.#room.roomId;
    if (roomId === null) {
      throw new EngineInvariantError('play state', ['roomId']);
    }
    return deepFreeze({ roomId, state, sinceMs, requestId, requestedBy });
  }

  #setPlayState(state: RoomPlayState): void {
    this.#playState = state;
    this.#publishPlayState(state);
  }

  /**
   * The key first (the source of truth), then `game.state` `ROOM` to the whole room (D-121):
   * both in the same batch of the writer, so a player never learns a state the key does not hold.
   */
  #publishPlayState(state: RoomPlayState): void {
    this.#playStateUnpublished = false;
    this.#write({ kind: 'PLAY_STATE', playState: state });
    this.#broadcastAll(roomGameStateMessage(state));
  }
}

/** What the machine writes, before it is checked against the contract of its room (`#write`). */
type MachineOutput =
  | { readonly kind: 'CHAIN_CURSOR'; readonly cursor: ChainCursor }
  | { readonly kind: 'EVENT'; readonly event: AnyEngineEvent }
  | { readonly kind: 'SNAPSHOT'; readonly snapshot: AnyPublicRoundSnapshot }
  | { readonly kind: 'BROADCAST'; readonly envelope: AnyBroadcastEnvelope }
  | { readonly kind: 'PLAY_STATE'; readonly playState: RoomPlayState };

/** The operator of the player an input names; `null` in the single-operator contract (D-101). */
function operatorOf(input: object): string | null {
  return 'operatorId' in input && typeof input.operatorId === 'string' ? input.operatorId : null;
}
