import { createHash, randomBytes } from 'node:crypto';

import type { BetsBetPlaced, BetsEvent, CashoutKind, EngineEvent, GameConfig, RoundVoidReason } from '@shivala/protocol';
import { TEST_GAME_CONFIG, deriveEventId } from '@shivala/protocol';

import type { BetsEventSink } from '../ports.js';

/**
 * In-memory stand-in for the engine, for the tests of the bets service (PLAN J2-M3). It is
 * NOT the engine: it knows no seed, no crash point and no clock. It keeps what the contract
 * asks of the engine towards a bet (ARCHITECTURE §8.3):
 *
 * - it reads the bets events in the order they were written;
 * - it answers every `bets.bet_placed` exactly once, by `engine.bet_registered` when it reads
 *   it while its round is in `BETTING`, by `engine.bet_refused` otherwise; a repeated
 *   `bets.bet_placed` gets no second answer (S-5);
 * - it answers `bets.cancel_requested` by `engine.bet_unregistered` or `engine.cancel_refused`;
 * - it numbers its events with a contiguous `seq` and stamps them with its epoch (D-058, D-059);
 * - it ends a round when the test says so (`decideCashout`, `crashRound`, `voidRound`), reveals
 *   then the seed whose fingerprint it published at the opening, and settles the round once it
 *   read the `bets.round_closed` it waits for (D-025).
 *
 * It decides NOTHING by itself about a cashout: the test gives the multiplier, the kind and
 * the crash point, right or wrong — that is how a faulty engine is played (D-060).
 *
 * The tests decide when it reads (`pauseReading`, `read`), when betting closes (`startRound`)
 * and whether a write to the stream fails (`failWrites`).
 */
export interface EngineDoubleOptions {
  /** Where the engine events go: the bets service under test. */
  readonly deliver: (event: EngineEvent) => Promise<unknown>;
  readonly engineEpoch?: number;
  /** `seq` of the last event already applied by the bets service. Default 0. */
  readonly lastSeq?: number;
  readonly nowMs?: () => number;
}

export interface OpenRoundInput {
  readonly roundId?: string;
  readonly config?: Partial<GameConfig>;
  /** Wall-clock distance to the indicative end of betting. Default: `bettingDurationMs` of the configuration. */
  readonly closesInMs?: number;
}

interface CurrentRound {
  readonly id: string;
  state: 'BETTING' | 'RUNNING' | 'CRASHED' | 'VOIDED' | 'SETTLED';
  /** Bets in play, with what the bets service said of them. */
  readonly registry: Map<string, BetsBetPlaced>;
  /** Fictitious seed of the round: its SHA-256 is the fingerprint published at the opening. */
  readonly seed: string;
  readonly config: GameConfig;
  startedAt: number;
}

export interface CashoutDecisionInput {
  readonly multiplierCents: number;
  /** Default `MANUAL`. */
  readonly kind?: CashoutKind;
  /** Default: a generated `requestId` for `MANUAL`, `null` otherwise. */
  readonly requestId?: string | null;
  /** Default: the player the bet was placed by. */
  readonly playerId?: string;
  /** Default: the current round. */
  readonly roundId?: string;
}

type EngineEventBody = EngineEvent extends infer E ? (E extends EngineEvent ? Omit<E, 'eventId' | 'emittedAtMs' | 'engineEpoch' | 'seq'> : never) : never;

const systemNowMs = (): number => Date.now();

export class EngineDouble implements BetsEventSink {
  /** Every event written to the stream bets -> engine, in order (repeated ones included). */
  readonly written: BetsEvent[] = [];
  /** Every event the double wrote to the stream engine -> bets, in order of `seq`. */
  readonly emitted: EngineEvent[] = [];

  readonly #deliver: (event: EngineEvent) => Promise<unknown>;
  readonly #epoch: number;
  readonly #nowMs: () => number;
  #seq: number;
  #chainIndex = 0;
  #round: CurrentRound | null = null;
  readonly #answered = new Set<string>();
  readonly #inbox: BetsEvent[] = [];
  #reading = true;
  #delivering = true;
  /** Events emitted while the delivery is held, in order of `seq`: the test delivers them as it likes. */
  readonly held: EngineEvent[] = [];
  /** `bets.round_closed` events read, in order (repeated ones included). */
  readonly roundClosures: Extract<BetsEvent, { type: 'bets.round_closed' }>[] = [];
  /** `false`: the engine reads `bets.round_closed` and does not settle; the test calls `settleRound`. */
  autoSettle = true;
  #writeFailure: Error | null = null;
  #chain: Promise<unknown> = Promise.resolve();

  constructor(options: EngineDoubleOptions) {
    this.#deliver = options.deliver;
    this.#epoch = options.engineEpoch ?? 1;
    this.#seq = options.lastSeq ?? 0;
    this.#nowMs = options.nowMs ?? systemNowMs;
  }

  // --- stream bets -> engine ---------------------------------------------------

  async write(event: BetsEvent): Promise<void> {
    if (this.#writeFailure !== null) throw this.#writeFailure;
    this.written.push(event);
    this.#inbox.push(event);
    if (this.#reading) await this.read();
  }

  /** From now on, a write to the stream fails: the event is NOT in the stream. */
  failWrites(error: Error = new Error('stream unavailable (simulated)')): void {
    this.#writeFailure = error;
  }

  acceptWrites(): void {
    this.#writeFailure = null;
  }

  /** The engine stops reading its stream; what is written waits. */
  pauseReading(): void {
    this.#reading = false;
  }

  /** The engine reads again, starting with everything that waited. */
  resumeReading(): Promise<void> {
    this.#reading = true;
    return this.read();
  }

  /** Reads everything that waits, in order, and answers. */
  read(): Promise<void> {
    return this.#serial(async () => {
      for (let event = this.#inbox.shift(); event !== undefined; event = this.#inbox.shift()) {
        await this.#handle(event);
      }
    });
  }

  /** What a reader that follows the stream does: reads what waits, unless the tests paused it. */
  drain(): Promise<void> {
    return this.#reading ? this.read() : Promise.resolve();
  }

  /** Events written and not read yet. */
  unread(): readonly BetsEvent[] {
    return [...this.#inbox];
  }

  // --- life of a round ---------------------------------------------------------

  /** Creates a round and opens betting (`engine.round_opened`). Returns its identifier. */
  async openRound(input: OpenRoundInput = {}): Promise<string> {
    const roundId = input.roundId ?? `r-${randomBytes(6).toString('hex')}`;
    const config: GameConfig = { ...TEST_GAME_CONFIG, ...input.config };
    await this.#serial(async () => {
      const seed = randomBytes(32).toString('hex');
      this.#round = { id: roundId, state: 'BETTING', registry: new Map(), seed, config, startedAt: 0 };
      const openedAtMs = this.#nowMs();
      await this.#emit({
        type: 'engine.round_opened',
        roundId,
        chainIndex: this.#chainIndex++,
        seedHash: createHash('sha256').update(Buffer.from(seed, 'hex')).digest('hex'),
        openedAtMs,
        closesAtMs: openedAtMs + (input.closesInMs ?? config.bettingDurationMs),
        configVersion: 1,
        config,
      });
    });
    return roundId;
  }

  /** Betting closes on the engine's clock: `RUNNING`, then `engine.round_started`. Waits for nobody. */
  startRound(): Promise<void> {
    return this.#serial(async () => {
      const round = this.#requireRound();
      round.state = 'RUNNING';
      round.startedAt = this.#nowMs();
      await this.#emit({ type: 'engine.round_started', roundId: round.id, startedAtMs: round.startedAt, registeredBetCount: round.registry.size });
    });
  }

  /** Bets in the registry of the current round. */
  registeredBets(): readonly string[] {
    return [...(this.#round?.registry.keys() ?? [])];
  }

  /** `engine.cashout_decided` for a bet, with exactly what the test says (D-013; a wrong decision plays a faulty engine, D-060). */
  decideCashout(betId: string, input: CashoutDecisionInput): Promise<void> {
    return this.#serial(async () => {
      const round = this.#requireRound();
      const kind = input.kind ?? 'MANUAL';
      await this.#emit({
        type: 'engine.cashout_decided',
        roundId: input.roundId ?? round.id,
        betId,
        playerId: input.playerId ?? round.registry.get(betId)?.playerId ?? 'unknown-player',
        kind,
        multiplierCents: input.multiplierCents,
        elapsedMs: Math.max(0, this.#nowMs() - round.startedAt),
        requestId: input.requestId === undefined ? (kind === 'MANUAL' ? `cashout-${randomBytes(4).toString('hex')}` : null) : input.requestId,
      });
    });
  }

  /** The crash point is reached: `engine.round_crashed`, which reveals the seed. */
  crashRound(crashPointCents: number): Promise<void> {
    return this.#serial(async () => {
      const round = this.#requireRound();
      round.state = 'CRASHED';
      const crashedAtMs = this.#nowMs();
      await this.#emit({ type: 'engine.round_crashed', roundId: round.id, crashPointCents, seed: round.seed, crashedAtMs, elapsedMs: Math.max(0, crashedAtMs - round.startedAt) });
    });
  }

  /** The round is voided in its current state (`BETTING` or `RUNNING`): `engine.round_voided`, which reveals the seed. */
  voidRound(reason: RoundVoidReason = 'ENGINE_ABORT', crashPointCents = 150): Promise<void> {
    return this.#serial(async () => {
      const round = this.#requireRound();
      if (round.state !== 'BETTING' && round.state !== 'RUNNING') throw new Error('engine double: a round is voided from BETTING or RUNNING only');
      const voidedInState = round.state;
      round.state = 'VOIDED';
      await this.#emit({ type: 'engine.round_voided', roundId: round.id, reason, voidedInState, crashPointCents, seed: round.seed, voidedAtMs: this.#nowMs() });
    });
  }

  /** `engine.round_settled` for the current round, whether or not its closure was read. */
  settleRound(): Promise<void> {
    return this.#serial(() => this.#settle());
  }

  /** State of the current round as the double sees it. */
  roundState(): CurrentRound['state'] | null {
    return this.#round?.state ?? null;
  }

  /** From now on the events are emitted (numbered, kept in `held`) but not delivered: the test delivers them, in any order. */
  holdDelivery(): void {
    this.#delivering = false;
  }

  /** Delivers again; what was held is NOT delivered by this call. */
  resumeDelivery(): void {
    this.#delivering = true;
  }

  // --- internals ---------------------------------------------------------------

  #serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.#chain.then(work);
    this.#chain = run.catch(() => undefined);
    return run;
  }

  #requireRound(): CurrentRound {
    if (this.#round === null) throw new Error('engine double: no round was opened');
    return this.#round;
  }

  async #handle(event: BetsEvent): Promise<void> {
    const round = this.#round;
    if (event.type === 'bets.bet_placed') {
      // S-5: exactly one answer per bet.
      if (this.#answered.has(event.betId)) return;
      this.#answered.add(event.betId);
      if (round !== null && round.id === event.roundId && round.state === 'BETTING') {
        round.registry.set(event.betId, event);
        await this.#emit({ type: 'engine.bet_registered', roundId: event.roundId, betId: event.betId });
      } else {
        const code = round !== null && round.id === event.roundId ? 'BETTING_CLOSED' : 'ROUND_NOT_FOUND';
        await this.#emit({ type: 'engine.bet_refused', roundId: event.roundId, betId: event.betId, code });
      }
    } else if (event.type === 'bets.cancel_requested') {
      if (round !== null && round.id === event.roundId && round.state === 'BETTING' && round.registry.has(event.betId)) {
        round.registry.delete(event.betId);
        await this.#emit({ type: 'engine.bet_unregistered', roundId: event.roundId, betId: event.betId });
      } else {
        const closed = round !== null && round.id === event.roundId && round.state !== 'BETTING';
        await this.#emit({ type: 'engine.cancel_refused', roundId: event.roundId, betId: event.betId, code: closed ? 'BETTING_CLOSED' : 'BET_NOT_FOUND' });
      }
    } else if (event.type === 'bets.round_closed') {
      this.roundClosures.push(event);
      // The closure the engine waits for, and no other (same rule as the real machine).
      const expected = round !== null && round.id === event.roundId && ((round.state === 'CRASHED' && !event.voided) || (round.state === 'VOIDED' && event.voided));
      if (expected && this.autoSettle) await this.#settle();
    }
  }

  async #settle(): Promise<void> {
    const round = this.#requireRound();
    if (round.state !== 'CRASHED' && round.state !== 'VOIDED') return;
    const voided = round.state === 'VOIDED';
    round.state = 'SETTLED';
    await this.#emit({ type: 'engine.round_settled', roundId: round.id, voided, settledAtMs: this.#nowMs() });
  }

  async #emit(body: EngineEventBody): Promise<void> {
    const betId = 'betId' in body ? body.betId : undefined;
    const event = {
      ...body,
      eventId: deriveEventId(body.type, body.roundId, betId),
      emittedAtMs: this.#nowMs(),
      engineEpoch: this.#epoch,
      seq: ++this.#seq,
    } as EngineEvent;
    this.emitted.push(event);
    if (!this.#delivering) {
      this.held.push(event);
      return;
    }
    await this.#deliver(event);
  }
}
