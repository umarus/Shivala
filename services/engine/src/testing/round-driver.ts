import type { RoundMachine } from '../round-machine.js';
import type { ManualClock } from './manual-clock.js';
import type { MemoryOutput } from './memory.js';

/**
 * Stand-in for the bets service in tests and simulations: answers every `engine.round_crashed`
 * and `engine.round_voided` with `bets.round_closed`, as the real service does once every
 * outcome of the round is recorded (D-025).
 */
export class RoundCloser {
  readonly #machine: RoundMachine;
  readonly #output: MemoryOutput;
  readonly #clock: ManualClock;
  #cursor = 0;

  constructor(machine: RoundMachine, output: MemoryOutput, clock: ManualClock) {
    this.#machine = machine;
    this.#output = output;
    this.#clock = clock;
  }

  /** Closes every round that ended since the last call. */
  pump(): void {
    while (this.#cursor < this.#output.outputs.length) {
      const output = this.#output.outputs[this.#cursor];
      this.#cursor += 1;
      if (output?.kind !== 'EVENT') continue;
      const { event } = output;
      if (event.type !== 'engine.round_crashed' && event.type !== 'engine.round_voided') continue;
      this.#machine.handle({
        type: 'bets.round_closed',
        eventId: `bets.round_closed:${event.roundId}`,
        roundId: event.roundId,
        emittedAtMs: this.#clock.wallClockMs(),
        voided: event.type === 'engine.round_voided',
      });
    }
  }
}

export interface DriveOptions {
  readonly machine: RoundMachine;
  readonly clock: ManualClock;
  readonly output: MemoryOutput;
  /** Pace of the simulated polling, in milliseconds. Independent of the rounds. */
  readonly stepMs: number;
  /** Number of rounds to bring to `SETTLED`. */
  readonly rounds: number;
  /** Called after every tick, once the rounds that ended have been closed. */
  readonly onTick?: () => void;
  /** Safety bound on the number of ticks. */
  readonly maxTicks?: number;
}

/**
 * Drives a started machine on a manual clock until `rounds` rounds are settled, closing each
 * round as the bets service would. No real waiting. Returns the number of ticks.
 */
export function driveRounds(options: DriveOptions): number {
  const { machine, clock, output, stepMs, rounds } = options;
  const closer = new RoundCloser(machine, output, clock);
  const maxTicks = options.maxTicks ?? 50_000_000;
  let settled = 0;
  let scanned = 0;
  let ticks = 0;
  while (settled < rounds) {
    if (ticks >= maxTicks || machine.status.phase === 'HALTED') {
      throw new Error(`driveRounds: stopped after ${String(ticks)} ticks with ${String(settled)} rounds settled`);
    }
    clock.advance(stepMs);
    machine.tick();
    closer.pump();
    ticks += 1;
    options.onTick?.();
    for (; scanned < output.outputs.length; scanned += 1) {
      const entry = output.outputs[scanned];
      if (entry?.kind === 'EVENT' && entry.event.type === 'engine.round_settled') settled += 1;
    }
  }
  return ticks;
}
