import { createHash, randomBytes } from 'node:crypto';

import type { BetsEvent, EngineEvent, GameConfig } from '@shivala/protocol';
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
 * - it numbers its events with a contiguous `seq` and stamps them with its epoch (D-058, D-059).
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
  state: 'BETTING' | 'RUNNING';
  readonly registry: Set<string>;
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
      this.#round = { id: roundId, state: 'BETTING', registry: new Set() };
      const openedAtMs = this.#nowMs();
      await this.#emit({
        type: 'engine.round_opened',
        roundId,
        chainIndex: this.#chainIndex++,
        seedHash: createHash('sha256').update(randomBytes(32)).digest('hex'),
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
      await this.#emit({ type: 'engine.round_started', roundId: round.id, startedAtMs: this.#nowMs(), registeredBetCount: round.registry.size });
    });
  }

  /** Bets in the registry of the current round. */
  registeredBets(): readonly string[] {
    return [...(this.#round?.registry ?? [])];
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
        round.registry.add(event.betId);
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
    }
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
    await this.#deliver(event);
  }
}
