import { TEST_GAME_CONFIG, TEST_ROOM_GAME_CONFIG, toPublicGameConfig, validate } from '@shivala/protocol';
import { gameStateBroadcastSchema, roomEngineBroadcastSchema } from '@shivala/protocol/multi-operator';
import { describe, expect, it } from 'vitest';

import type { RoomEngineOutput } from './output.js';
import { roomGameStateMessage, validateBroadcast } from './room.js';
import type { RoomPlayState } from './room.js';
import {
  createRoomTestEngine,
  createTestEngine,
  pauseRequested,
  resumeRequested,
  roomBetPlaced,
  roomCashoutRequested,
  roomRoundClosed,
  TEST_ROOM,
  TEST_USER,
} from './testing/fixtures.js';
import type { RoomTestEngine } from './testing/fixtures.js';

/**
 * D-121 (J6-A3): the engine of a room publishes `game.state` of scope `ROOM` to the whole room
 * each time it writes the key `playState`, with the same `sinceMs`; every message it publishes
 * is checked against the contract (`roomEngineBroadcastSchema`), no longer field by field.
 */

const STEP_MS = 50;
const FAR = 10_000_000;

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

/** Each `PLAY_STATE` with the output that follows it. */
function pairs(outputs: readonly RoomEngineOutput[]): [RoomPlayState, RoomEngineOutput | undefined][] {
  return outputs.flatMap((output, index) => (output.kind === 'PLAY_STATE' ? [[output.playState, outputs[index + 1]] as [RoomPlayState, RoomEngineOutput | undefined]] : []));
}

function gameStates(engine: RoomTestEngine): unknown[] {
  return engine.output.messages.filter((message) => message.type === 'game.state');
}

describe('D-121 — game.state ROOM with every write of the state of the room', () => {
  it('open at start, pause requested, paused, open again: each state is followed at once by its game.state, same state, same sinceMs, to the whole room', () => {
    const engine = createRoomTestEngine();
    engine.machine.start();
    drive(engine, FAR, () => engine.output.events.some((event) => event.type === 'engine.round_settled'));
    engine.clock.advance(1_000);
    engine.machine.handle(pauseRequested('pause-1'));
    drive(engine, FAR, () => engine.machine.status.phase === 'PAUSED');
    engine.clock.advance(60_000);
    engine.machine.handle(resumeRequested('resume-1'));

    const written = pairs(engine.output.outputs);
    expect(written.map(([state]) => state.state)).toEqual(['OPEN', 'PAUSE_REQUESTED', 'PAUSED', 'OPEN']);
    for (const [state, next] of written) {
      expect(next).toEqual({ kind: 'BROADCAST', envelope: { audience: { kind: 'ALL' }, message: { type: 'game.state', scope: 'ROOM', state: state.state, sinceMs: state.sinceMs } } });
      // The rule of the contract for every publisher of game.state.
      expect(validate(gameStateBroadcastSchema, next?.kind === 'BROADCAST' ? next.envelope : null).ok).toBe(true);
    }
    expect(gameStates(engine)).toHaveLength(4);
    // The sinceMs are those of the key: the pause at the settlement, the resume at its reception.
    const [, requested, paused, reopened] = written.map(([state]) => state.sinceMs);
    expect(requested).toBeLessThan(paused ?? 0);
    expect(reopened).toBe(engine.clock.wallClockMs());
  });

  it('game.state says nothing of the request: neither requestId nor its author nor the reason', () => {
    const engine = createRoomTestEngine();
    engine.machine.start();
    engine.machine.handle(pauseRequested('pause-secret-id', { reason: 'maintenance du fournisseur' }));
    const published = JSON.stringify(gameStates(engine));
    expect(published).not.toContain('pause-secret-id');
    expect(published).not.toContain(TEST_USER);
    expect(published).not.toContain('maintenance');
    for (const message of gameStates(engine)) {
      expect(Object.keys(message as object).sort()).toEqual(['scope', 'sinceMs', 'state', 'type']);
    }
  });

  it('a command without effect writes nothing and publishes nothing; a replayed one neither', () => {
    const engine = createRoomTestEngine();
    engine.machine.start();
    engine.machine.handle(resumeRequested('resume-0'));
    engine.machine.handle(pauseRequested('pause-1'));
    engine.machine.handle(pauseRequested('pause-1'));
    engine.machine.handle(pauseRequested('pause-2'));
    expect(gameStates(engine).map((message) => (message as { state: string }).state)).toEqual(['OPEN', 'PAUSE_REQUESTED']);
  });

  it('a successor that starts in a room already paused writes no new state, and publishes no game.state', () => {
    const state: RoomPlayState = { roomId: 'main', state: 'PAUSED', sinceMs: 1_893_456_000_000, requestId: 'pause-1', requestedBy: TEST_USER };
    const engine = createRoomTestEngine({ initialPlayState: state });
    engine.machine.start();
    expect(engine.output.outputs).toEqual([]);
    engine.machine.handle(resumeRequested('resume-1'));
    expect(gameStates(engine)).toEqual([{ type: 'game.state', scope: 'ROOM', state: 'OPEN', sinceMs: engine.clock.wallClockMs() }]);
  });

  it('the engine of the single-operator contract publishes no game.state', () => {
    const engine = createTestEngine();
    engine.machine.start();
    for (let i = 0; i < 400; i += 1) {
      engine.clock.advance(STEP_MS);
      engine.machine.tick();
    }
    expect(engine.output.messages.some((message) => (message as { type: string }).type === 'game.state')).toBe(false);
  });
});

describe('D-121 — every broadcast of the engine of a room is checked by the contract (roomEngineBroadcastSchema)', () => {
  it('rounds with bets, a refused cashout, a pause and a resume: every envelope is valid for the contract', () => {
    const engine = createRoomTestEngine();
    engine.machine.start();
    const roundId = engine.machine.status.roundId ?? '';
    engine.machine.handle(roomBetPlaced(roundId, 'b-1'));
    // During BETTING a cashout is refused, to that player only.
    engine.machine.handle(roomCashoutRequested('b-1', 'cash-1'));
    drive(engine, FAR, () => engine.output.events.filter((event) => event.type === 'engine.round_settled').length >= 2);
    engine.machine.handle(pauseRequested('pause-1'));
    drive(engine, FAR, () => engine.machine.status.phase === 'PAUSED');
    engine.machine.handle(resumeRequested('resume-1'));
    const envelopes = engine.output.outputs.flatMap((output) => (output.kind === 'BROADCAST' ? [output.envelope] : []));
    const types = new Set(envelopes.map((envelope) => envelope.message.type));
    expect([...types].sort()).toEqual(['bet.cashout_rejected', 'game.state', 'round.betting', 'round.crashed', 'round.started']);
    for (const envelope of envelopes) {
      expect(validate(roomEngineBroadcastSchema, envelope).ok).toBe(true);
    }
  });

  it('what the contract refuses, the engine refuses: game.state to one player or of another scope, a refusal to everyone, the limits in round.betting', () => {
    const gameState = roomGameStateMessage({ roomId: 'main', state: 'PAUSED', sinceMs: 1_893_456_000_000, requestId: null, requestedBy: null });
    expect(validateBroadcast(TEST_ROOM, { audience: { kind: 'ALL' }, message: gameState }).ok).toBe(true);
    expect(validateBroadcast(TEST_ROOM, { audience: { kind: 'PLAYER', operatorId: 'demo-xof', playerId: 'p-1' }, message: gameState }).ok).toBe(false);
    expect(validateBroadcast(TEST_ROOM, { audience: { kind: 'ALL' }, message: { ...gameState, scope: 'OPERATOR', state: 'SUSPENDED' } }).ok).toBe(false);
    expect(validateBroadcast(TEST_ROOM, { audience: { kind: 'ALL' }, message: { ...gameState, requestId: 'r-1' } }).ok).toBe(false);
    const refusal = { type: 'bet.cashout_rejected', betId: 'b-1', requestId: 'cash-1', code: 'BET_NOT_FOUND' };
    expect(validateBroadcast(TEST_ROOM, { audience: { kind: 'PLAYER', operatorId: 'demo-xof', playerId: 'p-1' }, message: refusal }).ok).toBe(true);
    expect(validateBroadcast(TEST_ROOM, { audience: { kind: 'ALL' }, message: refusal }).ok).toBe(false);

    const engine = createRoomTestEngine();
    engine.machine.start();
    const betting = engine.output.messages.find((message) => message.type === 'round.betting');
    expect(betting).toMatchObject({ publicConfig: { growthRatePerMs: TEST_ROOM_GAME_CONFIG.growthRatePerMs } });
    const withLimits = { ...betting, publicConfig: toPublicGameConfig(TEST_GAME_CONFIG) };
    expect(validateBroadcast(TEST_ROOM, { audience: { kind: 'ALL' }, message: withLimits }).ok).toBe(false);
  });
});
