import type { EngineEvent as RoomEngineEvent } from '@shivala/protocol/multi-operator';
import { TEST_ROOM_GAME_CONFIG } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import type { RoomEngineOutput } from './output.js';
import type { RoomPlayState } from './room.js';
import { createChainSeedSource } from './seed-source.js';
import type { RoundSeed, SeedSource } from './seed-source.js';
import {
  createRoomTestEngine,
  pauseRequested,
  resumeRequested,
  roomBetPlaced,
  roomCashoutRequested,
  roomRoundClosed,
  TEST_PUBLIC_SALT,
  testChain,
  TEST_USER,
} from './testing/fixtures.js';
import type { RoomTestEngine } from './testing/fixtures.js';
import { ManualClock } from './testing/manual-clock.js';

/**
 * J6-K1 — pause and resume of the room (D-107; end-of-round rule: recommendation of Q-27,
 * PROVISIONAL). Simulated clock, no real waiting.
 */

const BETTING_MS = TEST_ROOM_GAME_CONFIG.bettingDurationMs;
const STEP_MS = 50;

/** A seed source over a fixed chain that counts the seeds handed out. */
function countingSource(label: string, nextIndex = 0, length = 20_100): SeedSource & { readonly drawn: RoundSeed[] } {
  const inner = createChainSeedSource(testChain(length, label), { publicSalt: TEST_PUBLIC_SALT, nextIndex });
  const drawn: RoundSeed[] = [];
  return {
    publicSalt: inner.publicSalt,
    drawn,
    next(): RoundSeed | null {
      const seed = inner.next();
      if (seed !== null) drawn.push(seed);
      return seed;
    },
  };
}

function describeOutput(output: RoomEngineOutput): string {
  switch (output.kind) {
    case 'CHAIN_CURSOR':
      return 'cursor';
    case 'EVENT':
      return output.event.type;
    case 'SNAPSHOT':
      return `snapshot:${output.snapshot.state}`;
    case 'BROADCAST':
      return `broadcast:${output.envelope.message.type}`;
    case 'PLAY_STATE':
      return `play:${output.playState.state}`;
  }
}

function events(engine: RoomTestEngine): RoomEngineEvent[] {
  return engine.output.events;
}

/** Ticks at a constant pace, closing each round as the bets service does, until `untilMs` or `stop()`. */
function drive(engine: RoomTestEngine, untilMs: number, stop: () => boolean = () => false): void {
  let closed = engine.output.outputs.length;
  while (engine.clock.monotonicMs() < untilMs && !stop()) {
    engine.clock.advance(STEP_MS);
    engine.machine.tick();
    for (; closed < engine.output.outputs.length; closed += 1) {
      const output = engine.output.outputs[closed];
      if (output?.kind === 'EVENT' && (output.event.type === 'engine.round_crashed' || output.event.type === 'engine.round_voided')) {
        engine.machine.handle(roomRoundClosed(output.event.roundId, output.event.type === 'engine.round_voided'));
      }
    }
  }
}

function settledCount(engine: RoomTestEngine): number {
  return events(engine).filter((event) => event.type === 'engine.round_settled').length;
}

const FAR = 10_000_000;

describe('J6-K1 — pause of the room: the round goes to its end, then none opens (D-107, Q-27 provisional)', () => {
  it.each(['BETTING', 'RUNNING'] as const)('pause received during %s: the round is played out, no round opens, no seed is drawn', (state) => {
    const source = countingSource(`pause-${state}`);
    const engine = createRoomTestEngine({ seedSource: source });
    engine.machine.start();
    const roundId = engine.machine.status.roundId ?? '';
    engine.machine.handle(roomBetPlaced(roundId, 'b-1', { autoCashoutCents: 101 }));
    if (state === 'RUNNING') {
      drive(engine, BETTING_MS + STEP_MS);
      expect(engine.machine.status.roundState).toBe('RUNNING');
    }
    engine.machine.handle(pauseRequested('pause-1'));
    expect(engine.machine.status.playState).toBe('PAUSE_REQUESTED');
    // The round in progress is not touched: same round, same state.
    expect(engine.machine.status.roundId).toBe(roundId);
    expect(engine.machine.status.roundState).toBe(state);

    drive(engine, FAR, () => engine.machine.status.phase === 'PAUSED');
    expect(engine.machine.status).toMatchObject({ phase: 'PAUSED', playState: 'PAUSED', roundId: null, roundState: null });
    // The round went to its end exactly as without the pause: crashed (or voided never), settled.
    const lifecycle = events(engine).map((event) => event.type);
    expect(lifecycle).toContain('engine.round_crashed');
    expect(lifecycle.at(-1)).toBe('engine.round_settled');
    expect(lifecycle.filter((type) => type === 'engine.round_opened')).toHaveLength(1);
    expect(lifecycle).not.toContain('engine.round_voided');
    expect(source.drawn).toHaveLength(1);

    // An hour later: still nothing, not one output, not one seed.
    const outputsAtPause = engine.output.outputs.length;
    drive(engine, engine.clock.monotonicMs() + 3_600_000);
    expect(engine.output.outputs).toHaveLength(outputsAtPause);
    expect(source.drawn).toHaveLength(1);
    expect(engine.output.playStates.map((play) => play.state)).toEqual(['OPEN', 'PAUSE_REQUESTED', 'PAUSED']);
  });

  it('the state of the room is published in order with the round: requested at once, paused after the settlement', () => {
    const engine = createRoomTestEngine();
    engine.machine.start();
    engine.machine.handle(pauseRequested('pause-1'));
    drive(engine, FAR, () => engine.machine.status.phase === 'PAUSED');
    const order = engine.output.outputs.map(describeOutput);
    expect(order.slice(0, 6)).toEqual(['cursor', 'engine.round_opened', 'snapshot:BETTING', 'broadcast:round.betting', 'play:OPEN', 'broadcast:game.state']);
    expect(order.slice(6, 8)).toEqual(['play:PAUSE_REQUESTED', 'broadcast:game.state']);
    expect(order.slice(-4)).toEqual(['engine.round_settled', 'snapshot:SETTLED', 'play:PAUSED', 'broadcast:game.state']);
    const [, requested, paused] = engine.output.playStates;
    expect(requested).toMatchObject({ roomId: 'main', state: 'PAUSE_REQUESTED', requestId: 'pause-1', requestedBy: TEST_USER });
    // Paused: same request, same author; the instant is the settlement of the round.
    const settled = events(engine).at(-1);
    expect(settled?.type).toBe('engine.round_settled');
    expect(paused).toMatchObject({ roomId: 'main', state: 'PAUSED', requestId: 'pause-1', requestedBy: TEST_USER });
    expect(paused?.sinceMs).toBe(settled?.type === 'engine.round_settled' ? settled.settledAtMs : -1);
  });

  it('while paused: a bet is refused (no round), a cashout finds no bet, a configuration is kept for the next round', () => {
    const engine = createRoomTestEngine();
    engine.machine.start();
    const roundId = engine.machine.status.roundId ?? '';
    engine.machine.handle(pauseRequested('pause-1'));
    drive(engine, FAR, () => engine.machine.status.phase === 'PAUSED');
    const before = engine.output.outputs.length;
    engine.machine.handle(roomBetPlaced(roundId, 'late'));
    expect(engine.output.outputs.slice(before).map(describeOutput)).toEqual(['engine.bet_refused']);
    expect(events(engine).at(-1)).toMatchObject({ type: 'engine.bet_refused', code: 'ROUND_NOT_FOUND', roomId: 'main' });
    engine.machine.handle(roomCashoutRequested('late', 'c-1'));
    expect(engine.output.outputs.at(-1)).toMatchObject({ kind: 'BROADCAST', envelope: { audience: { kind: 'PLAYER', operatorId: 'demo-xof' }, message: { code: 'BET_NOT_FOUND' } } });
    expect(engine.machine.abortRound()).toBe(false);
    engine.machine.handle({ type: 'bets.room_config_published', roomId: 'main', emittedAtMs: 1, snapshot: { ...roomSnapshot(2), config: { ...TEST_ROOM_GAME_CONFIG, houseEdgeBps: 450 } } });
    engine.machine.handle(resumeRequested('resume-1'));
    expect(events(engine).filter((event) => event.type === 'engine.round_opened').at(-1)).toMatchObject({ configVersion: 2, config: { houseEdgeBps: 450 } });
  });

  it('a stop asked while paused halts at once; a pause asked of a halted machine pauses the room', () => {
    const engine = createRoomTestEngine();
    engine.machine.start();
    engine.machine.handle(pauseRequested('pause-1'));
    drive(engine, FAR, () => engine.machine.status.phase === 'PAUSED');
    expect(engine.machine.requestStopAfterRound()).toBe(true);
    expect(engine.machine.status).toMatchObject({ phase: 'HALTED', haltCode: 'STOP_REQUESTED', playState: 'PAUSED' });

    const halted = createRoomTestEngine();
    halted.machine.start();
    halted.machine.requestStopAfterRound();
    drive(halted, FAR, () => halted.machine.status.phase === 'HALTED');
    halted.machine.handle(pauseRequested('pause-2'));
    expect(halted.output.playStates.at(-1)).toMatchObject({ state: 'PAUSED', requestId: 'pause-2' });
  });
});

function roomSnapshot(configVersion: number) {
  return { roomId: 'main', configVersion, config: TEST_ROOM_GAME_CONFIG, chainWatermark: null, publishedAtMs: 1_893_456_000_000 };
}

describe('J6-K1 — resume of the room: the next round at the next chain index', () => {
  it('resume of a paused room opens the next round at once, at the chain index that follows the last one', () => {
    const source = countingSource('resume');
    const engine = createRoomTestEngine({ seedSource: source });
    engine.machine.start();
    drive(engine, FAR, () => settledCount(engine) === 2);
    engine.machine.handle(pauseRequested('pause-1'));
    drive(engine, FAR, () => engine.machine.status.phase === 'PAUSED');
    const lastOpened = events(engine).filter((event) => event.type === 'engine.round_opened').at(-1);
    engine.clock.advance(120_000);
    const before = engine.output.outputs.length;
    engine.machine.handle(resumeRequested('resume-1'));
    expect(engine.output.outputs.slice(before).map(describeOutput)).toEqual([
      'play:OPEN',
      'broadcast:game.state',
      'cursor',
      'engine.round_opened',
      'snapshot:BETTING',
      'broadcast:round.betting',
    ]);
    const opened = events(engine).at(-1);
    expect(opened?.type).toBe('engine.round_opened');
    if (opened?.type !== 'engine.round_opened' || lastOpened?.type !== 'engine.round_opened') return;
    expect(opened.chainIndex).toBe(lastOpened.chainIndex + 1);
    expect(source.drawn.map((seed) => seed.chainIndex)).toEqual([0, 1, 2, 3]);
    expect(engine.machine.status).toMatchObject({ phase: 'BETTING', playState: 'OPEN' });
    expect(engine.output.playStates.at(-1)).toMatchObject({ state: 'OPEN', requestId: 'resume-1', requestedBy: TEST_USER, sinceMs: engine.clock.wallClockMs() });
    // The round opened at the resume is played like any other.
    drive(engine, FAR, () => settledCount(engine) === 4);
  });

  it('a resume received before the end of the round cancels the pause: the next round opens as usual', () => {
    const engine = createRoomTestEngine();
    engine.machine.start();
    engine.machine.handle(pauseRequested('pause-1'));
    engine.machine.handle(resumeRequested('resume-1'));
    expect(engine.machine.status.playState).toBe('OPEN');
    drive(engine, FAR, () => settledCount(engine) === 2);
    expect(events(engine).filter((event) => event.type === 'engine.round_opened')).toHaveLength(3);
    expect(engine.output.playStates.map((play) => play.state)).toEqual(['OPEN', 'PAUSE_REQUESTED', 'OPEN']);
  });

  it('a resume of an open room and a pause of a paused room have no effect', () => {
    const engine = createRoomTestEngine();
    engine.machine.start();
    engine.machine.handle(resumeRequested('resume-0'));
    engine.machine.handle(pauseRequested('pause-1'));
    engine.machine.handle(pauseRequested('pause-2'));
    drive(engine, FAR, () => engine.machine.status.phase === 'PAUSED');
    engine.machine.handle(pauseRequested('pause-3'));
    expect(engine.output.playStates.map((play) => [play.state, play.requestId])).toEqual([
      ['OPEN', null],
      ['PAUSE_REQUESTED', 'pause-1'],
      ['PAUSED', 'pause-1'],
    ]);
  });
});

describe('J6-K1 — one effect per requestId', () => {
  it('a pause replayed twice (same requestId) has one effect, even after the resume', () => {
    const engine = createRoomTestEngine();
    engine.machine.start();
    engine.machine.handle(pauseRequested('pause-1'));
    engine.machine.handle(pauseRequested('pause-1'));
    drive(engine, FAR, () => engine.machine.status.phase === 'PAUSED');
    engine.machine.handle(pauseRequested('pause-1'));
    engine.machine.handle(resumeRequested('resume-1'));
    engine.machine.handle(resumeRequested('resume-1'));
    // The old pause read again (a stream entry delivered twice): the room stays open.
    engine.machine.handle(pauseRequested('pause-1'));
    expect(engine.machine.status.playState).toBe('OPEN');
    expect(engine.output.playStates.map((play) => [play.state, play.requestId])).toEqual([
      ['OPEN', null],
      ['PAUSE_REQUESTED', 'pause-1'],
      ['PAUSED', 'pause-1'],
      ['OPEN', 'resume-1'],
    ]);
    expect(events(engine).filter((event) => event.type === 'engine.round_opened')).toHaveLength(2);
    expect(engine.logger.lines.filter((line) => line.event === 'play_command_replayed')).toHaveLength(4);
  });

  it('a successor that knows nothing of the requests applied still ignores the last one, which the state names', () => {
    const state: RoomPlayState = { roomId: 'main', state: 'PAUSED', sinceMs: 1_893_456_000_000, requestId: 'pause-1', requestedBy: TEST_USER };
    const engine = createRoomTestEngine({ initialPlayState: state });
    engine.machine.start();
    engine.machine.handle(pauseRequested('pause-1'));
    engine.machine.handle(resumeRequested('resume-1'));
    engine.machine.handle(resumeRequested('resume-1'));
    expect(engine.output.playStates.map((play) => [play.state, play.requestId])).toEqual([['OPEN', 'resume-1']]);
  });

  it('a command of another room, or received by an engine of the single-operator contract, is ignored', () => {
    const engine = createRoomTestEngine();
    engine.machine.start();
    engine.machine.handle(pauseRequested('pause-x', { roomId: 'other' }));
    expect(engine.machine.status.playState).toBe('OPEN');
    expect(engine.logger.lines.some((line) => line.event === 'play_command_ignored')).toBe(true);
  });
});

describe('J6-K1 — pause, then the engine fails: the standby stays paused', () => {
  it('pause requested during RUNNING, engine lost: the successor voids the round, settles it, and stays paused', () => {
    const label = 'failover-pause';
    const first = createRoomTestEngine({ seedSource: countingSource(label) });
    first.machine.start();
    drive(first, BETTING_MS + STEP_MS);
    first.machine.handle(pauseRequested('pause-1'));
    const opened = first.output.events.find((event) => event.type === 'engine.round_opened');
    const started = first.output.events.find((event) => event.type === 'engine.round_started');
    if (opened?.type !== 'engine.round_opened' || started?.type !== 'engine.round_started') throw new Error('round not running');
    const lastState = first.output.playStates.at(-1) ?? null;
    expect(lastState?.state).toBe('PAUSE_REQUESTED');

    // What Redis holds: the round left RUNNING, and the state of the room.
    const source = countingSource(label, opened.chainIndex);
    const clock = new ManualClock({ startMs: first.clock.monotonicMs() + 5_000 });
    const second = createRoomTestEngine({
      seedSource: source,
      clock,
      initialPlayState: lastState,
      machine: { engineEpoch: 2, lastEventSeq: started.seq, interruptedRound: { left: 'RUNNING', opened, startedAtMs: started.startedAtMs } },
    });
    second.machine.start();
    expect(second.output.events.map((event) => event.type)).toEqual(['engine.round_voided']);
    second.machine.handle(roomRoundClosed(opened.roundId, true));
    drive(second, clock.monotonicMs() + FAR, () => second.machine.status.phase === 'PAUSED');
    expect(second.output.events.map((event) => event.type)).toEqual(['engine.round_voided', 'engine.round_settled']);
    expect(second.output.playStates.map((play) => [play.state, play.requestId])).toEqual([['PAUSED', 'pause-1']]);
    // Only the seed of the round taken over: none for a next round.
    expect(source.drawn.map((seed) => seed.chainIndex)).toEqual([opened.chainIndex]);
    const outputs = second.output.outputs.length;
    drive(second, clock.monotonicMs() + 600_000);
    expect(second.output.outputs).toHaveLength(outputs);
  });

  it('room paused, engine lost: the successor starts paused, draws no seed, and resumes at the next index', () => {
    const state: RoomPlayState = { roomId: 'main', state: 'PAUSED', sinceMs: 1_893_456_000_000, requestId: 'pause-1', requestedBy: TEST_USER };
    const source = countingSource('failover-paused', 7);
    const engine = createRoomTestEngine({ seedSource: source, initialPlayState: state, machine: { engineEpoch: 3, lastEventSeq: 40 } });
    engine.machine.start();
    expect(engine.machine.status).toMatchObject({ phase: 'PAUSED', playState: 'PAUSED', roundId: null });
    // The state is the one found: nothing to write, no seed drawn.
    expect(engine.output.outputs).toEqual([]);
    drive(engine, 600_000);
    expect(engine.output.outputs).toEqual([]);
    expect(source.drawn).toEqual([]);
    engine.machine.handle(resumeRequested('resume-1'));
    expect(engine.output.events.at(0)).toMatchObject({ type: 'engine.round_opened', chainIndex: 7, seq: 41, engineEpoch: 3 });
  });

  it('pause requested and the engine lost between two rounds: the successor pauses without opening a round', () => {
    const state: RoomPlayState = { roomId: 'main', state: 'PAUSE_REQUESTED', sinceMs: 1_893_456_000_000, requestId: 'pause-1', requestedBy: TEST_USER };
    const source = countingSource('failover-requested', 3);
    const engine = createRoomTestEngine({ seedSource: source, initialPlayState: state });
    engine.machine.start();
    expect(engine.output.outputs.map(describeOutput)).toEqual(['play:PAUSED', 'broadcast:game.state']);
    expect(engine.output.playStates[0]).toMatchObject({ requestId: 'pause-1', requestedBy: TEST_USER });
    expect(source.drawn).toEqual([]);
  });

  it('an unreadable state of the room refuses the start-up (never guessed)', () => {
    expect(() => createRoomTestEngine({ initialPlayState: { roomId: 'other', state: 'PAUSED', sinceMs: 1, requestId: null, requestedBy: null } })).toThrow(/state of the room/);
  });
});

describe('J6-K1 — secrecy: the state of the room says nothing of a round', () => {
  it('no seed and no crash point of the round in progress in any state of the room, nor in the status while paused', () => {
    const source = countingSource('secrecy-pause');
    const engine = createRoomTestEngine({ seedSource: source });
    engine.machine.start();
    drive(engine, BETTING_MS + STEP_MS);
    engine.machine.handle(pauseRequested('pause-1'));
    const sealed = source.drawn[0]?.seed ?? '';
    const requested = JSON.stringify(engine.output.playStates);
    expect(requested).not.toContain(sealed);
    drive(engine, FAR, () => engine.machine.status.phase === 'PAUSED');
    for (const play of engine.output.playStates) {
      expect(Object.keys(play).sort()).toEqual(['requestId', 'requestedBy', 'roomId', 'sinceMs', 'state']);
    }
    const crashed = events(engine).find((event) => event.type === 'engine.round_crashed');
    const paused = JSON.stringify([engine.machine.status, engine.machine.playState, engine.output.playStates]);
    expect(paused).not.toContain(sealed);
    expect(paused).not.toMatch(/crashPoint|seed/i);
    expect(crashed).toBeDefined();
  });
});

describe('J6-K1 — 10 000 rounds of a room with pauses and resumes along the way', () => {
  it('states in order, chain indices without gap, nothing during a pause, a seed per round and no more', () => {
    const ROUNDS = 10_000;
    const source = countingSource('room-soak', 0, ROUNDS + 10);
    const engine = createRoomTestEngine({ seedSource: source });
    engine.machine.start();
    let pauses = 0;
    let lastSettled = 0;
    let closed = 0;
    while (lastSettled < ROUNDS) {
      engine.clock.advance(250);
      engine.machine.tick();
      for (; closed < engine.output.outputs.length; closed += 1) {
        const output = engine.output.outputs[closed];
        if (output?.kind === 'EVENT' && output.event.type === 'engine.round_crashed') engine.machine.handle(roomRoundClosed(output.event.roundId));
        if (output?.kind === 'EVENT' && output.event.type === 'engine.round_settled') lastSettled += 1;
      }
      const { phase } = engine.machine.status;
      if (lastSettled % 97 === 13 && phase === 'RUNNING' && engine.machine.status.playState === 'OPEN') {
        pauses += 1;
        engine.machine.handle(pauseRequested(`pause-${String(pauses)}`));
      }
      if (phase === 'PAUSED') {
        const atPause = engine.output.outputs.length;
        engine.clock.advance(60_000);
        engine.machine.tick();
        expect(engine.output.outputs.length).toBe(atPause);
        engine.machine.handle(resumeRequested(`resume-${String(pauses)}`));
      }
    }
    expect(pauses).toBeGreaterThan(90);
    const all = events(engine);
    const lifecycle = all.filter((event) => event.type === 'engine.round_opened' || event.type === 'engine.round_started' || event.type === 'engine.round_crashed' || event.type === 'engine.round_settled');
    const expected = ['engine.round_opened', 'engine.round_started', 'engine.round_crashed', 'engine.round_settled'];
    lifecycle.forEach((event, index) => {
      expect(event.type).toBe(expected[index % 4]);
      expect(event.roomId).toBe('main');
    });
    const indices = all.flatMap((event) => (event.type === 'engine.round_opened' ? [event.chainIndex] : []));
    expect(indices).toEqual(Array.from({ length: indices.length }, (_, index) => index));
    expect(source.drawn).toHaveLength(indices.length);
    all.forEach((event, index) => expect(event.seq).toBe(index + 1));
    const states = engine.output.playStates.map((play) => play.state);
    expect(states.filter((state) => state === 'PAUSED')).toHaveLength(pauses);
  }, 300_000);
});
