import { inspect } from 'node:util';

import { verifyRound } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import { deriveEventId, TEST_GAME_CONFIG } from '@shivala/protocol';
import type { BetsRoundClosed, EngineEvent } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import type { EngineOutput } from './output.js';
import { EngineStartupError } from './seed-source.js';
import { betPlaced, cancelRequested, sha256Hex, TEST_PUBLIC_SALT, testChain } from './testing/fixtures.js';
import { interruptedIn, leaveRoundIn, startStation, writtenBy } from './testing/takeover.js';
import type { LeftState, Station } from './testing/takeover.js';

/**
 * PLAN J3-K1, the takeover (SPEC §8 "Pannes"; D-037, D-059 E-4, D-086 point 3; EC-52, EC-53),
 * on the pure machine: an engine stops for good at each state of a round ("killed": it is never
 * called again), and another one starts from what the first one WROTE. The same scenarios
 * against a real Redis are in `redis/engine-takeover.integration.test.ts`; against real
 * processes killed by SIGKILL, in the tester's `service-crashes.integration.test.ts`.
 */

const CRASHED_MS = TEST_GAME_CONFIG.crashedDurationMs;

function roundClosed(roundId: string, voided: boolean): BetsRoundClosed {
  return { type: 'bets.round_closed', eventId: `bets.round_closed:${roundId}`, roundId, emittedAtMs: 1, voided };
}

function describeOutput(output: EngineOutput): string {
  switch (output.kind) {
    case 'CHAIN_CURSOR':
      return 'cursor';
    case 'EVENT':
      return output.event.type;
    case 'SNAPSHOT':
      return `snapshot:${output.snapshot.state}`;
    case 'BROADCAST':
      return `broadcast:${output.envelope.message.type}`;
  }
}

function eventsOf<T extends EngineEvent['type']>(stations: readonly Station[], type: T): Extract<EngineEvent, { type: T }>[] {
  return writtenBy(stations).events.filter((event): event is Extract<EngineEvent, { type: T }> => event.type === type);
}

/** Everything a station let out, as text: outputs and log lines. */
function everythingOf(station: Station): string {
  return JSON.stringify([station.output.outputs, station.logger.lines, station.machine.status, station.machine.roundSnapshot]) + inspect(station.machine, { depth: 10, showHidden: true });
}

describe('takeover of a round left in BETTING or RUNNING: voided, seed revealed (SPEC §8, EC-52)', () => {
  it.each(['BETTING', 'RUNNING'] as const)('left in %s: the FIRST event of the new engine voids the round, with the public state and the announcement in the same turn', (left) => {
    const { chain, first, roundId } = leaveRoundIn(left);
    const before = writtenBy([first]);
    const opened = eventsOf([first], 'engine.round_opened').at(-1);
    const second = startStation(chain, [first]);

    expect(second.output.outputs.map(describeOutput)).toEqual(['engine.round_voided', 'snapshot:SETTLED', 'broadcast:round.voided']);
    const [voided] = second.output.events;
    expect(voided).toMatchObject({
      type: 'engine.round_voided',
      eventId: deriveEventId('engine.round_voided', roundId),
      roundId,
      engineEpoch: 2,
      seq: (before.events.at(-1)?.seq ?? 0) + 1,
      reason: 'ENGINE_FAILOVER',
      voidedInState: left,
      seed: chain.seedAt(1),
    });
    expect(second.machine.status).toMatchObject({ phase: 'VOIDED', roundId, roundState: 'SETTLED' });
    expect(second.output.snapshots[0]).toMatchObject({ roundId, state: 'SETTLED', voided: true, seed: chain.seedAt(1), startedAtMs: left === 'RUNNING' ? expect.any(Number) : null });
    expect(second.output.messages[0]).toMatchObject({ type: 'round.voided', roundId, reason: 'ENGINE_FAILOVER', voidedInState: left, seed: chain.seedAt(1) });

    // The revealed seed is the one committed to when the round opened: anyone can check it.
    if (voided?.type !== 'engine.round_voided' || opened === undefined) throw new Error('missing events');
    const verification = verifyRound(
      { seed: voided.seed, previousSeed: opened.seedHash, publicSalt: TEST_PUBLIC_SALT, houseEdgeBps: opened.config.houseEdgeBps, maxMultiplierCents: opened.config.maxMultiplierCents, claimedCrashPointCents: voided.crashPointCents },
      nodeHashProvider,
    );
    expect(verification.verdict).toBe('VERIFIED');
  });

  it.each(['BETTING', 'RUNNING'] as const)('left in %s: once the bets service has closed the round it is settled as voided, and the next round opens at the NEXT chain index', (left) => {
    const { chain, first, roundId } = leaveRoundIn(left);
    const second = startStation(chain, [first]);
    second.clock.advance(50);
    second.machine.tick();
    expect(second.output.events).toHaveLength(1);
    // A closure that is not the one of a voided round is not the one awaited.
    second.machine.handle(roundClosed(roundId, false));
    expect(second.output.events).toHaveLength(1);

    second.machine.handle(roundClosed(roundId, true));
    expect(second.output.outputs.slice(3).map(describeOutput)).toEqual(['engine.round_settled', 'snapshot:SETTLED', 'cursor', 'engine.round_opened', 'snapshot:BETTING', 'broadcast:round.betting']);
    expect(second.output.events[1]).toMatchObject({ type: 'engine.round_settled', roundId, voided: true });
    const next = second.output.events[2];
    // Chain index 2, and its fingerprint is the seed just revealed: the chain goes on, verifiable.
    expect(next).toMatchObject({ type: 'engine.round_opened', chainIndex: 2, seedHash: chain.seedAt(1), engineEpoch: 2 });
    expect(sha256Hex(chain.seedAt(2))).toBe(chain.seedAt(1));
    const all = writtenBy([first, second]).events;
    expect(all.map((event) => event.seq)).toEqual(all.map((_, index) => index + 1));
    expect(eventsOf([first, second], 'engine.round_opened').map((event) => event.chainIndex)).toEqual([0, 1, 2]);
  });

  it('left in RUNNING: a cashout decision written before the stop stands, and the new engine decides nothing about that round', () => {
    const { chain, first, roundId } = leaveRoundIn('RUNNING');
    const decided = eventsOf([first], 'engine.cashout_decided');
    expect(decided).toMatchObject([{ betId: 'b-1', roundId, kind: 'MANUAL', requestId: 'req-before-stop' }]);
    const second = startStation(chain, [first]);

    // Inputs the stopped engine never answered, read again by its successor: each gets its refusal.
    second.machine.handle({ type: 'gateway.cashout_requested', requestId: 'req-after', playerId: 'player-2', betId: 'b-2', gatewayReceivedAtMs: 1 });
    second.machine.handle(betPlaced(roundId, 'b-late'));
    second.machine.handle(cancelRequested(roundId, 'b-2', 'player-2'));
    expect(second.output.messages.at(-1)).toEqual({ type: 'bet.cashout_rejected', betId: 'b-2', requestId: 'req-after', code: 'ROUND_NOT_RUNNING' });
    expect(second.output.events.slice(1)).toMatchObject([
      { type: 'engine.bet_refused', betId: 'b-late', roundId, code: 'BETTING_CLOSED' },
      { type: 'engine.cancel_refused', betId: 'b-2', roundId, code: 'BETTING_CLOSED' },
    ]);
    second.machine.handle(roundClosed(roundId, true));
    for (let i = 0; i < 100; i += 1) {
      second.clock.advance(100);
      second.machine.tick();
    }
    // One decision for that round, the one written before the stop; none added, none repeated.
    expect(eventsOf([first, second], 'engine.cashout_decided').filter((event) => event.roundId === roundId)).toEqual(decided);
    expect(eventsOf([first, second], 'engine.round_crashed').filter((event) => event.roundId === roundId)).toEqual([]);
  });
});

describe('takeover of a round whose outcome is already written: settled, never voided (D-037, EC-53)', () => {
  it('left in CRASHED: nothing is written at start; the round is settled once the bets service has closed it and what is left of crashedDurationMs has passed', () => {
    const { chain, first, roundId } = leaveRoundIn('CRASHED');
    const crashed = eventsOf([first], 'engine.round_crashed').at(-1);
    // The new engine starts 1 500 ms of wall clock after the last instant of the first one.
    const second = startStation(chain, [first]);
    expect(second.output.outputs).toEqual([]);
    expect(second.machine.status).toMatchObject({ phase: 'CRASHED', roundId, roundState: 'CRASHED' });
    expect(second.machine.roundSnapshot).toMatchObject({ state: 'CRASHED', roundId, seed: crashed?.seed, crashPointCents: crashed?.crashPointCents });

    // A closure "voided" is not the one of a crashed round; a cashout request is too late.
    second.machine.handle(roundClosed(roundId, true));
    second.machine.handle({ type: 'gateway.cashout_requested', requestId: 'req-after', playerId: 'player-2', betId: 'b-2', gatewayReceivedAtMs: 1 });
    second.machine.handle(roundClosed(roundId, false));
    expect(second.output.events).toEqual([]);

    const sinceCrashMs = second.clock.wallClockMs() - (crashed?.crashedAtMs ?? 0);
    expect(sinceCrashMs).toBeGreaterThan(0);
    expect(sinceCrashMs).toBeLessThan(CRASHED_MS);
    second.clock.advance(CRASHED_MS - sinceCrashMs - 1);
    second.machine.tick();
    expect(second.output.events).toEqual([]);
    second.clock.advance(1);
    second.machine.tick();
    expect(second.output.events).toMatchObject([
      { type: 'engine.round_settled', roundId, voided: false, engineEpoch: 2 },
      { type: 'engine.round_opened', chainIndex: 2, seedHash: chain.seedAt(1) },
    ]);
    expect(eventsOf([first, second], 'engine.round_voided')).toEqual([]);
  });

  it('left in CRASHED long ago: the round is settled as soon as it is closed', () => {
    const { chain, first, roundId } = leaveRoundIn('CRASHED');
    const second = startStation(chain, [first], { wallOriginMs: first.clock.wallClockMs() + 3_600_000 });
    second.machine.handle(roundClosed(roundId, false));
    expect(second.output.events.map((event) => event.type)).toEqual(['engine.round_settled', 'engine.round_opened']);
  });

  it('left voided and not settled: no second invalidation; settled as voided once closed', () => {
    const { chain, first, roundId } = leaveRoundIn('VOIDED');
    expect(eventsOf([first], 'engine.round_voided')).toMatchObject([{ roundId, reason: 'ENGINE_ABORT', voidedInState: 'RUNNING' }]);
    const second = startStation(chain, [first]);
    expect(second.output.outputs).toEqual([]);
    expect(second.machine.status).toMatchObject({ phase: 'VOIDED', roundId });
    second.machine.handle(roundClosed(roundId, true));
    expect(second.output.events).toMatchObject([
      { type: 'engine.round_settled', roundId, voided: true },
      { type: 'engine.round_opened', chainIndex: 2 },
    ]);
    expect(eventsOf([first, second], 'engine.round_voided')).toHaveLength(1);
  });

  it('last round archived and none opened after it: nothing to take over, the next round opens', () => {
    const { chain, first } = leaveRoundIn('BETTING');
    // What the first engine had written when it stopped between the settlement and the opening.
    const settledAt = first.output.outputs.findIndex((output) => output.kind === 'EVENT' && output.event.type === 'engine.round_settled');
    first.output.outputs.splice(settledAt + 2);
    expect(interruptedIn(writtenBy([first]))).toBeNull();
    const second = startStation(chain, [first]);
    expect(second.output.events).toMatchObject([{ type: 'engine.round_opened', chainIndex: 1, seedHash: chain.seedAt(0) }]);
  });
});

describe('the takeover is idempotent: an engine killed during its own takeover doubles nothing', () => {
  it.each(['BETTING', 'RUNNING'] as const)('left in %s; the second engine dies before it wrote anything: the third voids the round, exactly as the second would have', (left) => {
    const { chain, first, roundId } = leaveRoundIn(left);
    // Built and started, but nothing it let out ever reached Redis.
    const lost = startStation(chain, [first]);
    const third = startStation(chain, [first], { wallOriginMs: lost.clock.wallClockMs() });
    const voidedBy = (station: Station): unknown => ({ ...station.output.events[0], engineEpoch: 0 });
    expect(voidedBy(third)).toEqual(voidedBy(lost));
    expect(third.output.events[0]).toMatchObject({ type: 'engine.round_voided', roundId, eventId: deriveEventId('engine.round_voided', roundId) });
  });

  it.each(['BETTING', 'RUNNING'] as const)('left in %s; the second engine dies right after the invalidation, the third after the settlement: one invalidation, one settlement, no seed skipped or reused', (left) => {
    const { chain, first, roundId } = leaveRoundIn(left);
    const second = startStation(chain, [first]);
    expect(second.output.events.map((event) => event.type)).toEqual(['engine.round_voided']);

    const third = startStation(chain, [first, second]);
    expect(third.output.outputs).toEqual([]);
    third.machine.handle(roundClosed(roundId, true));
    expect(third.output.events.map((event) => event.type)).toEqual(['engine.round_settled', 'engine.round_opened']);

    // The third dies in the BETTING of the round it opened: that round is interrupted in turn.
    const fourth = startStation(chain, [first, second, third]);
    const reopened = third.output.events[1]?.roundId ?? '';
    expect(fourth.output.events).toMatchObject([{ type: 'engine.round_voided', roundId: reopened, voidedInState: 'BETTING', seed: chain.seedAt(2), engineEpoch: 4 }]);
    fourth.machine.handle(roundClosed(reopened, true));

    const stations = [first, second, third, fourth];
    const all = writtenBy(stations).events;
    expect(all.map((event) => event.seq)).toEqual(all.map((_, index) => index + 1));
    expect(eventsOf(stations, 'engine.round_voided').map((event) => event.roundId)).toEqual([roundId, reopened]);
    expect(eventsOf(stations, 'engine.round_settled').map((event) => event.roundId)).toEqual([expect.any(String), roundId, reopened]);
    expect(eventsOf(stations, 'engine.round_opened').map((event) => event.chainIndex)).toEqual([0, 1, 2, 3]);
    expect(all.map((event) => event.eventId)).toHaveLength(new Set(all.map((event) => event.eventId)).size);
  });
});

describe('the takeover reveals the seed of the interrupted round, and of no other (SPEC §3)', () => {
  it.each(['BETTING', 'RUNNING', 'CRASHED', 'VOIDED'] as const satisfies readonly LeftState[])('left in %s: before start() nothing leaves the machine; afterwards no seed of a later round appears anywhere', (left) => {
    const { chain, first, roundId } = leaveRoundIn(left);
    const second = startStation(chain, [first], { start: false });
    const sealed = left === 'BETTING' || left === 'RUNNING';
    // Built, not started: no output, and the seed of the interrupted round is nowhere to be read.
    expect(second.output.outputs).toEqual([]);
    expect(second.machine.status).toMatchObject({ phase: 'IDLE', roundId: null });
    if (sealed) expect(everythingOf(second)).not.toContain(chain.seedAt(1));

    second.machine.start();
    second.machine.handle(roundClosed(roundId, left === 'BETTING' || left === 'RUNNING' || left === 'VOIDED'));
    second.clock.advance(CRASHED_MS);
    second.machine.tick();
    // The next round is open, sealed: its seed (index 2) and the following ones never appear.
    expect(second.machine.status).toMatchObject({ phase: 'BETTING' });
    expect(second.output.events.at(-1)).toMatchObject({ type: 'engine.round_opened', chainIndex: 2 });
    const everything = everythingOf(second);
    expect(everything).toContain(chain.seedAt(1));
    for (let index = 2; index < 8; index += 1) {
      expect(everything, `seed of index ${String(index)}`).not.toContain(chain.seedAt(index));
    }
  });

  it('an engine whose chain or salt is not the one of the interrupted round does not start, and writes nothing', () => {
    for (const left of ['BETTING', 'RUNNING', 'CRASHED', 'VOIDED'] as const) {
      const { chain, first } = leaveRoundIn(left);
      // Seed still secret: the source must hand out the seed of the fingerprint published at the
      // opening. Seed already public: it must give the written crash point under this salt (the
      // assembled engine also compares it with its chain: `engine-takeover.integration.test.ts`).
      const sealed = left === 'BETTING' || left === 'RUNNING';
      const attempts: (() => Station)[] = sealed
        ? [() => startStation(chain, [first], { seedChain: testChain(64, 'another-chain') })]
        : [() => startStation(chain, [first], { publicSalt: 'another-salt' })];
      for (const attempt of attempts) {
        let caught: unknown;
        try {
          attempt();
        } catch (error) {
          caught = error;
        }
        expect(caught, left).toBeInstanceOf(EngineStartupError);
        expect((caught as EngineStartupError).code, left).toMatch(/^INTERRUPTED_ROUND_/);
        expect((caught as EngineStartupError).message).not.toMatch(/[0-9a-f]{64}/);
      }
    }
  });
});

describe('a cashout request read while the live round is a round taken over: a refusal about the round, never BET_NOT_FOUND (D-094 point 3)', () => {
  const ask = (station: Station, betId: string, playerId: string, requestId: string): unknown => {
    station.machine.handle({ type: 'gateway.cashout_requested', requestId, playerId, betId, gatewayReceivedAtMs: 1 });
    return station.output.messages.at(-1);
  };

  it.each([
    ['BETTING', 'ROUND_NOT_RUNNING', true],
    ['RUNNING', 'ROUND_NOT_RUNNING', true],
    ['VOIDED', 'ROUND_NOT_RUNNING', true],
    ['CRASHED', 'CASHOUT_TOO_LATE', false],
  ] as const)('left in %s: every request gets %s, whatever the bet and the player', (left, code, voided) => {
    const { chain, first, roundId } = leaveRoundIn(left);
    const second = startStation(chain, [first]);
    const eventsBefore = second.output.events.length;
    // A bet of the round, the bet already cashed out, a bet of another player, a bet that never existed: one answer.
    expect(ask(second, 'b-2', 'player-2', 'req-1')).toEqual({ type: 'bet.cashout_rejected', betId: 'b-2', requestId: 'req-1', code });
    expect(ask(second, 'b-1', 'player-1', 'req-2')).toEqual({ type: 'bet.cashout_rejected', betId: 'b-1', requestId: 'req-2', code });
    expect(ask(second, 'b-2', 'player-1', 'req-3')).toEqual({ type: 'bet.cashout_rejected', betId: 'b-2', requestId: 'req-3', code });
    expect(ask(second, 'b-none', 'player-9', 'req-4')).toEqual({ type: 'bet.cashout_rejected', betId: 'b-none', requestId: 'req-4', code });
    // Replayed: the same refusal again. Nothing is decided, no event is written.
    expect(ask(second, 'b-2', 'player-2', 'req-1')).toEqual({ type: 'bet.cashout_rejected', betId: 'b-2', requestId: 'req-1', code });
    expect(second.output.events.slice(eventsBefore)).toEqual([]);

    // Once the round taken over is settled, the next round is a round of this engine: the usual answers.
    second.clock.advance(CRASHED_MS);
    second.machine.handle(roundClosed(roundId, voided));
    expect(second.machine.status).toMatchObject({ phase: 'BETTING' });
    expect(second.machine.status.roundId).not.toBe(roundId);
    expect(ask(second, 'b-none', 'player-9', 'req-5')).toEqual({ type: 'bet.cashout_rejected', betId: 'b-none', requestId: 'req-5', code: 'BET_NOT_FOUND' });
  });
});

describe('stop after the round (Q-27, a setting; off by default): the round in progress is finished, no other is opened', () => {
  it('asked during a run: the round crashes and is settled as it would have been, then the machine halts without opening a round', () => {
    const { chain, first, roundId } = leaveRoundIn('RUNNING');
    const { machine, clock, output } = first;
    const eventsBefore = output.events.length;
    expect(machine.requestStopAfterRound()).toBe(false);
    expect(machine.status).toMatchObject({ phase: 'RUNNING', roundId });
    while (machine.status.phase === 'RUNNING') {
      clock.advance(100);
      machine.tick();
    }
    clock.advance(CRASHED_MS);
    machine.handle(roundClosed(roundId, false));
    expect(output.events.slice(eventsBefore).map((event) => event.type)).toEqual(['engine.round_crashed', 'engine.round_settled']);
    expect(machine.status).toMatchObject({ phase: 'HALTED', haltCode: 'STOP_REQUESTED', roundId: null });
    expect(first.logger.lines.at(-1)).toEqual({ level: 'info', event: 'engine_halted', context: { code: 'STOP_REQUESTED' } });
    clock.advance(60_000);
    machine.tick();
    expect(output.events.slice(eventsBefore)).toHaveLength(2);
    expect(eventsOf([first], 'engine.round_voided')).toEqual([]);

    // The next engine finds no round in progress and goes on at the next chain index.
    expect(interruptedIn(writtenBy([first]))).toBeNull();
    const second = startStation(chain, [first]);
    expect(second.output.events).toMatchObject([{ type: 'engine.round_opened', chainIndex: 2, seedHash: chain.seedAt(1) }]);
  });

  it('asked while a round taken over waits for its settlement: that round is settled, and nothing else', () => {
    const { chain, first, roundId } = leaveRoundIn('BETTING');
    const second = startStation(chain, [first]);
    second.machine.requestStopAfterRound();
    second.machine.handle(roundClosed(roundId, true));
    expect(second.output.events.map((event) => event.type)).toEqual(['engine.round_voided', 'engine.round_settled']);
    expect(second.machine.status).toMatchObject({ phase: 'HALTED', haltCode: 'STOP_REQUESTED' });
  });

  it('asked before the start: the machine halts at once and opens nothing', () => {
    const station = startStation(testChain(8, 'stop-before-start'), [], { start: false });
    expect(station.machine.requestStopAfterRound()).toBe(true);
    expect(station.machine.start()).toBe(false);
    expect(station.output.outputs).toEqual([]);
  });
});
