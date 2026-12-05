import type { BetsEvent, ServerMessage } from '@shivala/protocol';
import { BETS_EVENT_EXAMPLES, ENGINE_EVENT_EXAMPLES, GAME_CONFIG_SNAPSHOT_EXAMPLE, REDIS_STREAMS, TEST_GAME_CONFIG, protocolV8 } from '@shivala/protocol';
import {
  BETS_EVENT_EXAMPLES as ROOM_BETS_EVENT_EXAMPLES,
  ENGINE_EVENT_EXAMPLES as ROOM_ENGINE_EVENT_EXAMPLES,
  ROOM_PLAY_STATE_EXAMPLE,
  betsEventSchema as roomBetsEventSchema,
  roomRedisKeys,
  roomRedisStreams,
} from '@shivala/protocol/multi-operator';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import type { Redis } from 'ioredis';

import { RedisBetsBroadcaster } from './publications.js';
import { SINGLE_OPERATOR_BETS_ROOM, betsRoom, decodeRoomEngineEvent, roomPartOf, roomPlayStateReader, toRoomBetsEvent, toRoomConfigSnapshot, toRoomEnvelope } from './room-mode.js';

const EUR_OWNER = { operatorId: 'demo-eur', currency: 'EUR' } as const;

describe('room mode of the bets service: the multi-operator contracts at the border (J6-M3)', () => {
  it('names: the single-operator contract by default, the names of the room `main` otherwise; a malformed room is refused', () => {
    expect(SINGLE_OPERATOR_BETS_ROOM.names).toMatchObject({ engineEvents: REDIS_STREAMS.engineEvents, betsEvents: REDIS_STREAMS.betsEvents, playState: null });
    expect(betsRoom('main').names).toEqual({
      engineEvents: roomRedisStreams('main').engineEvents,
      betsEvents: roomRedisStreams('main').betsEvents,
      config: roomRedisKeys('main').roomConfig,
      broadcast: 'shivala:room:main:pubsub:broadcast',
      playState: roomRedisKeys('main').playState,
    });
    expect(() => betsRoom('Main:1')).toThrow(RangeError);
  });

  it('configuration: the nine keys of the room, same version and watermark (D-106)', () => {
    const room = toRoomConfigSnapshot('main', GAME_CONFIG_SNAPSHOT_EXAMPLE);
    expect(room).toMatchObject({ roomId: 'main', configVersion: GAME_CONFIG_SNAPSHOT_EXAMPLE.configVersion, chainWatermark: GAME_CONFIG_SNAPSHOT_EXAMPLE.chainWatermark });
    expect(Object.keys(room.config).sort()).toEqual(['betIntakeGuardMs', 'bettingDurationMs', 'crashedDurationMs', 'engineFailoverMaxMs', 'growthRatePerMs', 'houseEdgeBps', 'maxMultiplierCents', 'slotsPerPlayer', 'syncIntervalMs']);
    expect(roomPartOf(TEST_GAME_CONFIG)).not.toHaveProperty('maxBet');
  });

  it('bets -> engine: roomId everywhere, the operator and the currency of the bet, the configuration of the room', async () => {
    const owners = (betId: string) => Promise.resolve(betId === BETS_EVENT_EXAMPLES['bets.bet_placed'].betId || betId === BETS_EVENT_EXAMPLES['bets.cancel_requested'].betId ? EUR_OWNER : null);
    for (const event of Object.values(BETS_EVENT_EXAMPLES) as BetsEvent[]) {
      const room = await toRoomBetsEvent(event, 'main', owners);
      expect(v.safeParse(roomBetsEventSchema, room).success, event.type).toBe(true);
      expect(room).toMatchObject({ roomId: 'main' });
    }
    expect(await toRoomBetsEvent(BETS_EVENT_EXAMPLES['bets.bet_placed'], 'main', owners)).toMatchObject({ operatorId: 'demo-eur', currency: 'EUR' });
    expect(await toRoomBetsEvent(BETS_EVENT_EXAMPLES['bets.cancel_requested'], 'main', owners)).toMatchObject({ operatorId: 'demo-eur' });
    expect(await toRoomBetsEvent(BETS_EVENT_EXAMPLES['bets.config_published'], 'main', owners)).toMatchObject({ type: 'bets.room_config_published', snapshot: { roomId: 'main' } });
    // A bet the service cannot find is never sent with a guessed operator.
    await expect(toRoomBetsEvent(BETS_EVENT_EXAMPLES['bets.bet_placed'], 'main', () => Promise.resolve(null))).rejects.toThrow(/not recorded/);
  });

  it('engine -> bets: every event of the room is decoded into the single-operator event the service applies', () => {
    const decode = decodeRoomEngineEvent('main', () => TEST_GAME_CONFIG);
    for (const [type, event] of Object.entries(ROOM_ENGINE_EVENT_EXAMPLES)) {
      const decoded = decode(event);
      expect(decoded.ok, type).toBe(true);
      if (decoded.ok) expect(decoded.event).not.toHaveProperty('roomId');
    }
    // The opened round: the nine keys of the room, completed with the operator keys of the same version.
    const opened = decode({ ...ROOM_ENGINE_EVENT_EXAMPLES['engine.round_opened'], config: { ...ROOM_ENGINE_EVENT_EXAMPLES['engine.round_opened'].config, houseEdgeBps: 250 } });
    expect(opened.ok && opened.event.type === 'engine.round_opened' ? opened.event.config : null).toEqual({ ...TEST_GAME_CONFIG, houseEdgeBps: 250 });
    // The decision keeps the operator it names, for the cross-check (D-060).
    const decided = decode(ROOM_ENGINE_EVENT_EXAMPLES['engine.cashout_decided']);
    expect(decided.ok ? decided.event : null).toMatchObject({ type: 'engine.cashout_decided', operatorId: 'demo-eur' });
  });

  it('engine -> bets: an event of another room, a single-operator event, or a round before any configuration are not messages', () => {
    const decode = decodeRoomEngineEvent('main', () => TEST_GAME_CONFIG);
    expect(decode({ ...ROOM_ENGINE_EVENT_EXAMPLES['engine.round_started'], roomId: 'vip' })).toEqual({ ok: false, problem: 'roomId: an event of another room' });
    expect(decode(ENGINE_EVENT_EXAMPLES['engine.round_started']).ok).toBe(false);
    expect(decode({ ...ROOM_ENGINE_EVENT_EXAMPLES['engine.cashout_decided'], operatorId: undefined }).ok).toBe(false);
    expect(decodeRoomEngineEvent('main', () => null)(ROOM_ENGINE_EVENT_EXAMPLES['engine.round_opened']).ok).toBe(false);
  });

  it('broadcast: a player is (operator, player), the feed carries its currency, a limit of one operator goes to its players only', () => {
    const routing = { operatorId: 'demo-eur', currency: 'EUR' } as const;
    const cashed = { type: 'bet.cashed', betId: 'b-1', roundId: 'r-000042', requestId: 'req-1', kind: 'MANUAL', multiplier: 137, payout: 1_690, balance: 499_956 } as unknown as ServerMessage;
    expect(toRoomEnvelope({ kind: 'PLAYER', playerId: 'jane' }, cashed, routing)).toMatchObject({ audience: { kind: 'PLAYER', operatorId: 'demo-eur', playerId: 'jane' }, message: { type: 'bet.cashed', payout: 1_690 } });
    const feed = { type: 'feed.cashout', roundId: 'r-000042', player: 'Jan***', amount: 1_234, multiplier: 137, payout: 1_690 } as unknown as ServerMessage;
    const envelope = toRoomEnvelope({ kind: 'ALL' }, feed, routing);
    expect(envelope).toEqual({ audience: { kind: 'ALL' }, message: { ...feed, currency: 'EUR' } });
    expect('message' in envelope && protocolV8.parseServerMessage(envelope.message).ok).toBe(true);
    const announced = { type: 'parameters.announced', change: { key: 'maxBet', value: 200_000, announcedAtMs: 1, effectiveAtMs: 86_400_001 } } as unknown as ServerMessage;
    const operatorOnly = toRoomEnvelope({ kind: 'ALL' }, announced, { operatorId: 'demo-xof', currency: 'XOF' });
    expect('audience' in operatorOnly ? operatorOnly.audience : operatorOnly).toEqual({ kind: 'OPERATOR', operatorId: 'demo-xof' });
    // Without the operator, nothing leaves: a player cannot be named, a feed amount has no currency.
    expect(toRoomEnvelope({ kind: 'PLAYER', playerId: 'jane' }, cashed, undefined)).toEqual({ invalid: 'audience.operatorId' });
    expect(toRoomEnvelope({ kind: 'ALL' }, feed, undefined)).toEqual({ invalid: 'message.currency' });
  });

  it('pause: the state the engine of the room publishes; absent is OPEN, unreadable or of another room is PAUSED (no bet on a state nobody can read)', async () => {
    const reading = (raw: string | null) => roomPlayStateReader({ get: () => Promise.resolve(raw) }, 'main')();
    expect(await reading(null)).toBe('OPEN');
    expect(await reading(JSON.stringify(ROOM_PLAY_STATE_EXAMPLE))).toBe('PAUSE_REQUESTED');
    expect(await reading(JSON.stringify({ ...ROOM_PLAY_STATE_EXAMPLE, state: 'OPEN' }))).toBe('OPEN');
    expect(await reading('not json')).toBe('PAUSED');
    expect(await reading(JSON.stringify({ ...ROOM_PLAY_STATE_EXAMPLE, roomId: 'vip' }))).toBe('PAUSED');
  });

  it('single-operator broadcast: a message about another operator than the legacy one has no audience there (its clients count in francs)', () => {
    const published: string[] = [];
    const broadcaster = new RedisBetsBroadcaster({ publish: (_channel: string, raw: string) => (published.push(raw), Promise.resolve(1)) } as unknown as Redis, { channel: 'test' });
    const feed = { type: 'feed.bet', roundId: 'r-000042', player: 'Jan***', amount: 1_234 } as unknown as ServerMessage;
    broadcaster.publish({ kind: 'ALL' }, feed, { operatorId: 'demo-eur', currency: 'EUR' });
    expect(published).toEqual([]);
    broadcaster.publish({ kind: 'ALL' }, feed, { operatorId: 'demo-xof', currency: 'XOF' });
    broadcaster.publish({ kind: 'ALL' }, feed);
    expect(published).toHaveLength(2);
  });

  it('the examples of the contract are what the engine of the room writes', () => {
    expect(v.safeParse(roomBetsEventSchema, ROOM_BETS_EVENT_EXAMPLES['bets.room_config_published']).success).toBe(true);
  });
});
