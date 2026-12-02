import { describe, expect, it } from 'vitest';

import { validate } from '../shared/validation.js';
import { INTERNAL_MESSAGE_CATALOG } from './catalog.js';
import { REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS } from './channels.js';
import { GATEWAY_SESSION_SIGNAL_EXAMPLES, SESSION_HOLDER_EXAMPLE } from './examples.js';
import {
  SESSION_HOLDER_DEFAULTS,
  SESSION_OWNER_KEY_PREFIX,
  gatewaySessionOpenedSchema,
  gatewaySessionSignalSchema,
  sessionHolderSchema,
  sessionIsReplacedBy,
  sessionOwnerKey,
} from './gateway-sessions.js';

// D-092 (EC-36): "one account, one session" across several gateways.

describe('D-092 — names of the session contract', () => {
  it('has a channel of its own, apart from the broadcast to the players', () => {
    expect(REDIS_PUBSUB_CHANNELS.sessions).toBe('shivala:pubsub:sessions');
    expect(REDIS_PUBSUB_CHANNELS.broadcast).toBe('shivala:pubsub:broadcast');
    expect(Object.keys(REDIS_PUBSUB_CHANNELS).sort()).toEqual(['broadcast', 'sessions']);
  });

  it('has one counter for every player and one key per player', () => {
    expect(REDIS_KEYS.sessionGeneration).toBe('shivala:session:generation');
    expect(sessionOwnerKey('player-1001')).toBe('shivala:session:owner:player-1001');
    // A player identifier may hold any printable character: it is the end of the key, never the middle.
    expect(sessionOwnerKey('a:b*c')).toBe(`${SESSION_OWNER_KEY_PREFIX}a:b*c`);
  });

  it('no fixed name is under the prefix of the per-player keys, nor collides with another', () => {
    const names: readonly string[] = [...Object.values(REDIS_KEYS), ...Object.values(REDIS_STREAMS), ...Object.values(REDIS_PUBSUB_CHANNELS)];
    expect(names.filter((name) => name.startsWith(SESSION_OWNER_KEY_PREFIX))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });

  it('a holder outlives three re-reads', () => {
    expect(SESSION_HOLDER_DEFAULTS.lifeMs).toBeGreaterThanOrEqual(3 * SESSION_HOLDER_DEFAULTS.recheckMs);
  });

  it('is not a durable message: the signal goes through no stream', () => {
    const durable: readonly string[] = INTERNAL_MESSAGE_CATALOG.map((descriptor) => descriptor.type);
    expect(durable).not.toContain('gateway.session_opened');
  });
});

describe('D-092 — the holder of a session and its signal', () => {
  const holder = SESSION_HOLDER_EXAMPLE;
  const signal = GATEWAY_SESSION_SIGNAL_EXAMPLES['gateway.session_opened'];

  it('accepts the examples', () => {
    expect(validate(sessionHolderSchema, holder).ok).toBe(true);
    expect(validate(gatewaySessionOpenedSchema, signal).ok).toBe(true);
    expect(validate(gatewaySessionSignalSchema, signal).ok).toBe(true);
  });

  it('requires every field of the holder', () => {
    for (const field of Object.keys(holder)) {
      const rest: Record<string, unknown> = { ...holder };
      delete rest[field];
      expect(validate(sessionHolderSchema, rest).ok, field).toBe(false);
      expect(validate(sessionHolderSchema, { ...holder, [field]: null }).ok, field).toBe(false);
    }
  });

  it('a generation is an integer from 1', () => {
    for (const generation of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '7']) {
      expect(validate(sessionHolderSchema, { ...holder, generation }).ok).toBe(false);
    }
    expect(validate(sessionHolderSchema, { ...holder, generation: 1 }).ok).toBe(true);
  });

  it('identifiers are short and opaque: no space, no separator of a key, nothing as long as a token', () => {
    for (const id of ['', 'a b', 'gw:1', 'x'.repeat(65), 'gw/1']) {
      expect(validate(sessionHolderSchema, { ...holder, gatewayId: id }).ok, id).toBe(false);
      expect(validate(sessionHolderSchema, { ...holder, connectionId: id }).ok, id).toBe(false);
    }
  });

  it('carries nothing else: no token, no address, nothing about a round', () => {
    expect(Object.keys(sessionHolderSchema.entries).sort()).toEqual(['connectionId', 'gatewayId', 'generation', 'openedAtMs', 'playerId']);
    expect(Object.keys(gatewaySessionOpenedSchema.entries).sort()).toEqual(['connectionId', 'gatewayId', 'generation', 'openedAtMs', 'playerId', 'type']);
    for (const extra of ['token', 'sessionToken', 'ip', 'roundId', 'seed']) {
      expect(validate(sessionHolderSchema, { ...holder, [extra]: 'x' }).ok, extra).toBe(false);
      expect(validate(gatewaySessionOpenedSchema, { ...signal, [extra]: 'x' }).ok, extra).toBe(false);
    }
  });

  it('refuses a signal of an unknown type', () => {
    expect(validate(gatewaySessionSignalSchema, { ...signal, type: 'gateway.session_closed' }).ok).toBe(false);
  });
});

describe('D-092 — the rule of eviction', () => {
  const connection = { playerId: 'player-1001', generation: 10 };

  it('a connection of the same player with a higher generation replaces it', () => {
    expect(sessionIsReplacedBy(connection, { playerId: 'player-1001', generation: 11 })).toBe(true);
  });

  it('its own generation is itself: a gateway is not evicted by its own signal', () => {
    expect(sessionIsReplacedBy(connection, { playerId: 'player-1001', generation: 10 })).toBe(false);
  });

  it('a lower generation is a late signal: ignored', () => {
    expect(sessionIsReplacedBy(connection, { playerId: 'player-1001', generation: 9 })).toBe(false);
  });

  it('another player never evicts', () => {
    expect(sessionIsReplacedBy(connection, { playerId: 'player-1002', generation: 99 })).toBe(false);
  });

  it('of two connections, exactly one stays, whatever the order the signals arrive in', () => {
    const first = { playerId: 'p', generation: 4 };
    const second = { playerId: 'p', generation: 5 };
    expect(sessionIsReplacedBy(first, second)).toBe(true);
    expect(sessionIsReplacedBy(second, first)).toBe(false);
  });

  it('accepts a holder as read from Redis or from a signal', () => {
    expect(sessionIsReplacedBy({ playerId: SESSION_HOLDER_EXAMPLE.playerId, generation: 1 }, SESSION_HOLDER_EXAMPLE)).toBe(true);
    expect(sessionIsReplacedBy(SESSION_HOLDER_EXAMPLE, GATEWAY_SESSION_SIGNAL_EXAMPLES['gateway.session_opened'])).toBe(false);
  });
});
