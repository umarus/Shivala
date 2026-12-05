import { REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS, TEST_ROOM_GAME_CONFIG } from '@shivala/protocol';
import { roomPubSubChannels, roomRedisKeys, roomRedisStreams } from '@shivala/protocol/multi-operator';
import { describe, expect, it } from 'vitest';

import { assertValidOutput, EngineInvariantError } from './output.js';
import { decodeEntry } from './redis/input-reader.js';
import { encodeWriteBatch, writeKeysOf, writeOpOf } from './redis/scripts.js';
import { resolveStartupPosition } from './redis/startup.js';
import { engineRoom, SINGLE_OPERATOR_ROOM, validateBroadcast } from './room.js';
import {
  createRoomTestEngine,
  pauseRequested,
  roomBetPlaced,
  roomCancelRequested,
  roomCashoutRequested,
  roomConfigSnapshot,
  TEST_OTHER_OPERATOR,
  TEST_ROOM,
} from './testing/fixtures.js';
import { STREAM_PAYLOAD_FIELD } from './redis/scripts.js';

const BETTING_MS = TEST_ROOM_GAME_CONFIG.bettingDurationMs;

describe('J6-K1 — names of the room (roomRedisKeys, roomRedisStreams, roomPubSubChannels)', () => {
  it('the engine of the room main reads and writes shivala:room:main:… only', () => {
    const room = engineRoom('main');
    const keys = roomRedisKeys('main');
    const streams = roomRedisStreams('main');
    expect(room.names).toEqual({
      engineEpoch: keys.engineEpoch,
      engineEventCursor: keys.engineEventCursor,
      chainCursor: keys.chainCursor,
      roundSnapshot: keys.roundSnapshot,
      config: keys.roomConfig,
      engineActiveLock: keys.engineActiveLock,
      playState: keys.playState,
      engineEvents: streams.engineEvents,
      betsEvents: streams.betsEvents,
      engineCommands: streams.engineCommands,
      broadcast: roomPubSubChannels('main').broadcast,
    });
    for (const name of Object.values(room.names)) expect(name).toMatch(/^shivala:room:main:/);
    // The keys of the write script, in its order; the eighth is the state of the room. The
    // broadcast channel is no key (J6-K2): an account needs no key right on it.
    expect(writeKeysOf(room.names)).toHaveLength(8);
    expect(writeKeysOf(room.names)[7]).toBe(keys.playState);
    expect(writeKeysOf(room.names)).not.toContain(room.names.broadcast);
  });

  it('the single-operator contract keeps the global names of J3, and has no state of the room', () => {
    expect(SINGLE_OPERATOR_ROOM.names).toMatchObject({
      engineEpoch: REDIS_KEYS.engineEpoch,
      config: REDIS_KEYS.gameConfig,
      playState: null,
      engineEvents: REDIS_STREAMS.engineEvents,
      broadcast: REDIS_PUBSUB_CHANNELS.broadcast,
    });
    expect(writeKeysOf(SINGLE_OPERATOR_ROOM.names)).toHaveLength(7);
    expect(writeKeysOf(SINGLE_OPERATOR_ROOM.names)).not.toContain(REDIS_PUBSUB_CHANNELS.broadcast);
  });

  it('a malformed room identifier is refused', () => {
    expect(() => engineRoom('Main:1')).toThrow(RangeError);
  });

  it('the state of the room travels as one operation of the write script', () => {
    const op = writeOpOf({ kind: 'PLAY_STATE', playState: { roomId: 'main', state: 'PAUSED', sinceMs: 1, requestId: 'r', requestedBy: 'u' } });
    if (op.kind !== 'PLAY_STATE') throw new Error('not a state of the room');
    expect(encodeWriteBatch(4, [op], engineRoom('main').names.broadcast)).toEqual(['4', STREAM_PAYLOAD_FIELD, 'engine', 'shivala:room:main:pubsub:broadcast', 'P', op.json]);
  });
});

describe('J6-K1 — the engine of a room publishes its room and nothing of the operators', () => {
  it('events carry roomId; the opening carries the configuration of the room; the public state and round.betting the growth rate only', () => {
    const engine = createRoomTestEngine();
    engine.machine.start();
    const opened = engine.output.events[0];
    expect(opened).toMatchObject({ type: 'engine.round_opened', roomId: 'main', config: TEST_ROOM_GAME_CONFIG });
    expect(Object.keys(opened?.type === 'engine.round_opened' ? opened.config : {}).sort()).toEqual(Object.keys(TEST_ROOM_GAME_CONFIG).sort());
    expect(engine.output.snapshots[0]).toMatchObject({ state: 'BETTING', roomId: 'main', publicConfig: { growthRatePerMs: TEST_ROOM_GAME_CONFIG.growthRatePerMs } });
    expect(Object.keys(engine.output.snapshots[0]?.publicConfig ?? {})).toEqual(['growthRatePerMs']);
    const betting = engine.output.messages[0];
    expect(betting?.type).toBe('round.betting');
    expect(betting?.type === 'round.betting' ? Object.keys(betting.publicConfig) : []).toEqual(['growthRatePerMs']);
    expect(engine.machine.status.roomId).toBe('main');
  });

  it('a bet is owned by (operator, player): the same playerId at another operator neither cancels nor cashes it out', () => {
    const engine = createRoomTestEngine();
    engine.machine.start();
    const roundId = engine.machine.status.roundId ?? '';
    engine.machine.handle(roomBetPlaced(roundId, 'b-1'));
    engine.machine.handle(roomCancelRequested(roundId, 'b-1', 'player-1', TEST_OTHER_OPERATOR));
    expect(engine.output.events.at(-1)).toMatchObject({ type: 'engine.cancel_refused', code: 'BET_NOT_FOUND', roomId: 'main' });
    engine.clock.advanceTo(BETTING_MS + 1);
    engine.machine.tick();
    engine.machine.handle(roomCashoutRequested('b-1', 'c-other', { operatorId: TEST_OTHER_OPERATOR }));
    expect(engine.output.outputs.at(-1)).toMatchObject({
      kind: 'BROADCAST',
      envelope: { audience: { kind: 'PLAYER', operatorId: TEST_OTHER_OPERATOR, playerId: 'player-1' }, message: { code: 'BET_NOT_FOUND' } },
    });
    engine.machine.handle(roomCashoutRequested('b-1', 'c-own'));
    const decided = engine.output.events.find((event) => event.type === 'engine.cashout_decided');
    expect(decided).toMatchObject({ roomId: 'main', operatorId: 'demo-xof', playerId: 'player-1', betId: 'b-1', kind: 'MANUAL' });
  });

  it('every output of a room is checked against the multi-operator contract; a state of the room is refused in the single-operator one', () => {
    const playState = { kind: 'PLAY_STATE' as const, playState: { roomId: 'main', state: 'OPEN' as const, sinceMs: 1, requestId: null, requestedBy: null } };
    expect(() => assertValidOutput(playState, TEST_ROOM)).not.toThrow();
    expect(() => assertValidOutput(playState)).toThrow(EngineInvariantError);
    expect(() => assertValidOutput({ ...playState, playState: { ...playState.playState, roomId: 'other' } }, TEST_ROOM)).toThrow(EngineInvariantError);
    // A round.betting of a room with the limits of an operator is not a message of the room.
    const engine = createRoomTestEngine();
    engine.machine.start();
    const envelope = engine.output.outputs.find((output) => output.kind === 'BROADCAST');
    if (envelope?.kind !== 'BROADCAST') throw new Error('no broadcast');
    expect(validateBroadcast(TEST_ROOM, envelope.envelope).ok).toBe(true);
    const leaked = { ...envelope.envelope, message: { ...envelope.envelope.message, publicConfig: { growthRatePerMs: 0.00006, minBet: 100 } } };
    expect(validateBroadcast(TEST_ROOM, leaked).ok).toBe(false);
    expect(validateBroadcast(TEST_ROOM, { ...envelope.envelope, extra: 1 }).ok).toBe(false);
  });
});

describe('J6-K1 — inputs of the room', () => {
  const fields = (value: unknown): string[] => [STREAM_PAYLOAD_FIELD, JSON.stringify(value)];

  it('pause and resume are read on the commands stream of the room; a message of another room is refused', () => {
    expect(decodeEntry('COMMANDS', '1-0', fields(pauseRequested('p-1')), TEST_ROOM)).toMatchObject({ input: { type: 'ops.room_pause_requested' }, problem: null });
    expect(decodeEntry('COMMANDS', '1-1', fields(pauseRequested('p-1', { roomId: 'other' })), TEST_ROOM)).toMatchObject({ input: null, problem: 'schema: roomId' });
    expect(decodeEntry('BETS', '1-2', fields(roomBetPlaced('r-1', 'b-1', { roomId: 'other' })), TEST_ROOM).input).toBeNull();
    expect(decodeEntry('BETS', '1-3', fields({ type: 'bets.room_config_published', roomId: 'main', emittedAtMs: 1, snapshot: roomConfigSnapshot() }), TEST_ROOM).input).not.toBeNull();
    // A bet without its operator is not a bet of a room (D-101).
    const { operatorId: _operatorId, ...anonymous } = roomBetPlaced('r-1', 'b-1');
    expect(decodeEntry('BETS', '1-4', fields(anonymous), TEST_ROOM).input).toBeNull();
  });

  it('the single-operator contract does not read a pause (its commands stream carries cashouts only)', () => {
    expect(decodeEntry('COMMANDS', '1-0', fields(pauseRequested('p-1'))).input).toBeNull();
  });
});

describe('J6-K1 — start-up of the engine of a room', () => {
  const EMPTY = { gameConfig: JSON.stringify(roomConfigSnapshot()), eventCursor: null, chainCursor: null, eventStreamLength: 0, lastEventPayload: null, roundSnapshot: null, lastRoundTail: [] };

  it('reads the configuration of the room and its state; refuses a configuration of another room or a global one', () => {
    expect(resolveStartupPosition(1, EMPTY, TEST_ROOM)).toMatchObject({ initialConfig: { roomId: 'main' }, playState: null });
    const paused = { roomId: 'main', state: 'PAUSED', sinceMs: 5, requestId: 'p-1', requestedBy: 'u-1' };
    expect(resolveStartupPosition(1, { ...EMPTY, playState: JSON.stringify(paused) }, TEST_ROOM).playState).toEqual(paused);
    expect(() => resolveStartupPosition(1, { ...EMPTY, gameConfig: JSON.stringify(roomConfigSnapshot({}, 1, 'other')) }, TEST_ROOM)).toThrow(expect.objectContaining({ code: 'GAME_CONFIG_INVALID' }));
    expect(() => resolveStartupPosition(1, { ...EMPTY, playState: JSON.stringify({ ...paused, roomId: 'other' }) }, TEST_ROOM)).toThrow(expect.objectContaining({ code: 'PLAY_STATE_INVALID' }));
    expect(() => resolveStartupPosition(1, { ...EMPTY, playState: '{' }, TEST_ROOM)).toThrow(expect.objectContaining({ code: 'PLAY_STATE_INVALID' }));
    // The global configuration of the single-operator contract is not a configuration of a room.
    expect(() => resolveStartupPosition(1, { ...EMPTY, gameConfig: JSON.stringify({ ...roomConfigSnapshot(), roomId: undefined }) }, TEST_ROOM)).toThrow(expect.objectContaining({ code: 'GAME_CONFIG_INVALID' }));
  });
});
