import type { SeedChain } from '@shivala/fairness';
import type { ChainCursor, EngineEvent, GameConfig } from '@shivala/protocol';

import { isSealed } from '../interrupted-round.js';
import type { InterruptedRound } from '../interrupted-round.js';
import { resolveInterruptedRound } from '../redis/recovery.js';
import { RoundMachine } from '../round-machine.js';
import { createSequentialRoundIdSource } from '../round-ids.js';
import { createChainSeedSource } from '../seed-source.js';
import { betPlaced, configSnapshot, crashPointOf, TEST_PUBLIC_SALT, testChain } from './fixtures.js';
import { ManualClock } from './manual-clock.js';
import { MemoryLogger, MemoryOutput } from './memory.js';
import { driveRounds } from './round-driver.js';

/**
 * Support of the takeover tests (PLAN J3-K1): engines that follow one another on the same
 * fictitious chain, each one "killed" by simply never being called again. What an engine
 * leaves behind is what it WROTE (`MemoryOutput`), read back the way the start-up reads Redis:
 * the end of the events, the last public state, the last chain cursor. Not part of the public
 * API of the workspace.
 */

export type LeftState = 'BETTING' | 'RUNNING' | 'CRASHED' | 'VOIDED';

/** A chain whose round of index 1 runs long enough to be interrupted while RUNNING (>= 5.00x). */
export function takeoverChain(config: Partial<GameConfig> = {}, label = 'takeover'): SeedChain {
  const full = configSnapshot(config).config;
  for (let i = 0; i < 10_000; i += 1) {
    const chain = testChain(64, `${label}-${String(i)}`);
    if (crashPointOf(chain.seedAt(1), full) >= 500 && crashPointOf(chain.seedAt(1), full) < 2_000) return chain;
  }
  throw new Error('no fictitious chain matches');
}

export interface Station {
  readonly machine: RoundMachine;
  readonly clock: ManualClock;
  readonly output: MemoryOutput;
  readonly logger: MemoryLogger;
  readonly engineEpoch: number;
}

/** What Redis would hold after the given engines, in order: everything they wrote. */
export interface Written {
  readonly events: readonly EngineEvent[];
  readonly snapshot: string | null;
  readonly chainCursor: ChainCursor | null;
}

export function writtenBy(stations: readonly { readonly output: MemoryOutput }[]): Written {
  const outputs = stations.flatMap((station) => station.output.outputs);
  const snapshot = outputs.findLast((output) => output.kind === 'SNAPSHOT');
  const cursor = outputs.findLast((output) => output.kind === 'CHAIN_CURSOR');
  return {
    events: outputs.flatMap((output) => (output.kind === 'EVENT' ? [output.event] : [])),
    snapshot: snapshot?.kind === 'SNAPSHOT' ? JSON.stringify(snapshot.snapshot) : null,
    chainCursor: cursor?.kind === 'CHAIN_CURSOR' ? cursor.cursor : null,
  };
}

/** The end of the events as `readLastRoundTail` returns it: most recent first, back to the first opening or settlement. */
export function tailOf(events: readonly EngineEvent[]): string[] {
  const tail: string[] = [];
  for (const event of events.toReversed()) {
    tail.push(JSON.stringify(event));
    if (event.type === 'engine.round_opened' || event.type === 'engine.round_settled') break;
  }
  return tail;
}

export function interruptedIn(written: Written): InterruptedRound | null {
  return resolveInterruptedRound(tailOf(written.events), written.snapshot, written.chainCursor);
}

/**
 * An engine that starts after `previous` (none: the very first one), the way the assembled
 * engine starts: it reads what was written, and takes the interrupted round over.
 */
export function startStation(
  chain: SeedChain,
  previous: readonly Station[],
  options: { readonly config?: Partial<GameConfig>; readonly wallOriginMs?: number; readonly start?: boolean; readonly publicSalt?: string; readonly seedChain?: SeedChain } = {},
): Station {
  const written = writtenBy(previous);
  const interrupted = interruptedIn(written);
  const lastEventSeq = written.events.at(-1)?.seq ?? 0;
  const engineEpoch = previous.length + 1;
  const last = previous.at(-1);
  const clock = new ManualClock({ wallOriginMs: options.wallOriginMs ?? (last === undefined ? 1_893_456_000_000 : last.clock.wallClockMs() + 1_500) });
  const output = new MemoryOutput();
  const logger = new MemoryLogger();
  const nextChainIndex = written.chainCursor === null ? 0 : written.chainCursor.chainIndex + 1;
  const nextIndex = interrupted !== null && isSealed(interrupted) ? interrupted.opened.chainIndex : nextChainIndex;
  const machine = new RoundMachine(
    {
      clock,
      seedSource: createChainSeedSource(options.seedChain ?? chain, { publicSalt: options.publicSalt ?? TEST_PUBLIC_SALT, nextIndex }),
      roundIds: createSequentialRoundIdSource(`e${String(engineEpoch)}`),
      output,
      logger,
    },
    { engineEpoch, lastEventSeq, initialConfig: configSnapshot(options.config), interruptedRound: interrupted },
  );
  if (options.start !== false) {
    machine.start();
  }
  return { machine, clock, output, logger, engineEpoch };
}

export interface Scene {
  readonly chain: SeedChain;
  readonly first: Station;
  /** Identifier of the round the first engine leaves unfinished (chain index 1). */
  readonly roundId: string;
}

/**
 * A first engine that plays one whole round, then a second round up to `left`, with two bets
 * (`b-1`, `b-2`); in `RUNNING` and beyond, `b-1` is cashed out by its player before the stop.
 * `VOIDED`: the engine itself gives the round up while it runs (`ENGINE_ABORT`) and stops
 * before it is settled.
 */
export function leaveRoundIn(left: LeftState, config: Partial<GameConfig> = {}): Scene {
  const chain = takeoverChain(config);
  const first = startStation(chain, [], { config });
  const { machine, clock, output } = first;
  driveRounds({ machine, clock, output, stepMs: 100, rounds: 1 });
  const roundId = machine.status.roundId ?? '';
  machine.handle(betPlaced(roundId, 'b-1'));
  machine.handle(betPlaced(roundId, 'b-2', { playerId: 'player-2', slot: 2 }));
  if (left === 'BETTING') return { chain, first, roundId };
  const bettingMs = configSnapshot(config).config.bettingDurationMs;
  clock.advance(bettingMs + 200);
  machine.handle({ type: 'gateway.cashout_requested', requestId: 'req-before-stop', playerId: 'player-1', betId: 'b-1', gatewayReceivedAtMs: 1 });
  if (left === 'RUNNING') return { chain, first, roundId };
  if (left === 'VOIDED') {
    machine.abortRound();
    return { chain, first, roundId };
  }
  while (machine.status.phase === 'RUNNING') {
    clock.advance(100);
    machine.tick();
  }
  return { chain, first, roundId };
}

/**
 * What is wrong in a sequence of engine events, whoever wrote them: a gap or a duplicate in
 * `seq`, an epoch that goes back, a chain index skipped or used twice, a round opened while
 * the previous one is not settled. Empty when all is well.
 */
export function sequenceProblems(events: readonly EngineEvent[]): string[] {
  const problems: string[] = [];
  let open: string | null = null;
  let chainIndex = -1;
  let epoch = 0;
  events.forEach((event, index) => {
    if (event.seq !== index + 1) problems.push(`seq ${String(event.seq)} at position ${String(index + 1)}`);
    if (event.engineEpoch < epoch) problems.push(`epoch ${String(event.engineEpoch)} after ${String(epoch)} at seq ${String(event.seq)}`);
    epoch = event.engineEpoch;
    if (event.type === 'engine.round_opened') {
      if (open !== null) problems.push(`round ${event.roundId} opened while ${open} is not settled`);
      if (event.chainIndex !== chainIndex + 1) problems.push(`chain index ${String(event.chainIndex)} after ${String(chainIndex)}`);
      chainIndex = event.chainIndex;
      open = event.roundId;
    } else if (event.type === 'engine.round_settled') {
      if (event.roundId !== open) problems.push(`round ${event.roundId} settled while ${String(open)} is the round in progress`);
      open = null;
    }
  });
  return problems;
}
