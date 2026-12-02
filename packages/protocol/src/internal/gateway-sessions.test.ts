import { describe, expect, it } from 'vitest';

import { validate } from '../shared/validation.js';
import { INTERNAL_MESSAGE_CATALOG } from './catalog.js';
import { REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS } from './channels.js';
import { GATEWAY_SESSION_SIGNAL_EXAMPLES, SESSION_HOLDER_EXAMPLE } from './examples.js';
import {
  SESSION_HOLDER_DEFAULTS,
  HOLDER_REREAD_VERDICTS,
  SESSION_OWNER_KEY_PREFIX,
  gatewaySessionOpenedSchema,
  gatewaySessionSignalSchema,
  judgeHolderReread,
  nextSessionGeneration,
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

// D-095 — amendment of D-092 after the tester's finding (TEST-REPORT §13.1, EC-36 point a): the
// generation counter is the whole order, and when it is lost two sessions lasted for ever.

describe('D-095 — a holder read again in Redis is the authority, whatever its generation', () => {
  const mine = { playerId: 'p-1', generation: 5_000, gatewayId: 'gw-a', connectionId: 'c-1' } as const;

  it('renews its own holder, rewrites an absent one, and is evicted by a higher generation', () => {
    expect(judgeHolderReread(mine, { ...mine })).toBe('RENEW');
    expect(judgeHolderReread(mine, null)).toBe('REWRITE');
    expect(judgeHolderReread(mine, { ...mine, generation: 5_001, gatewayId: 'gw-b', connectionId: 'c-9' })).toBe('EVICT');
  });

  it('THE CASE OF THE TESTER — counter lost: the old connection (5 000) reads a holder of generation 3 and is evicted', () => {
    const newcomer = { playerId: 'p-1', generation: 3, gatewayId: 'gw-b', connectionId: 'c-2' } as const;
    // The signal rule alone leaves both connections in place: that was the defect.
    expect(sessionIsReplacedBy(mine, newcomer)).toBe(false);
    // The re-read ends it within `recheckMs`: one session, the one Redis names.
    expect(judgeHolderReread(mine, newcomer)).toBe('EVICT_COUNTER_REGRESSED');
    expect(judgeHolderReread(newcomer, newcomer)).toBe('RENEW');
  });

  it('exactly one of two connections of a player survives a re-read, whatever their generations', () => {
    const generations = [1, 2, 3, 5_000, 5_001];
    for (const a of generations) {
      for (const b of generations) {
        const first = { playerId: 'p-1', generation: a, gatewayId: 'gw-a', connectionId: 'c-1' };
        const second = { playerId: 'p-1', generation: b, gatewayId: 'gw-b', connectionId: 'c-2' };
        for (const holder of [first, second]) {
          const verdicts = [judgeHolderReread(first, holder), judgeHolderReread(second, holder)];
          expect(verdicts.filter((verdict) => verdict === 'RENEW'), `${String(a)}/${String(b)}`).toHaveLength(1);
          expect(verdicts.filter((verdict) => verdict.startsWith('EVICT')), `${String(a)}/${String(b)}`).toHaveLength(1);
        }
      }
    }
  });

  it('an equal generation held by another connection is a regression too, never a renewal', () => {
    expect(judgeHolderReread(mine, { ...mine, connectionId: 'c-2' })).toBe('EVICT_COUNTER_REGRESSED');
    expect(judgeHolderReread(mine, { ...mine, gatewayId: 'gw-b' })).toBe('EVICT_COUNTER_REGRESSED');
  });

  it('refuses to judge the holder of another player, and names four verdicts', () => {
    expect(() => judgeHolderReread(mine, { ...mine, playerId: 'p-2' })).toThrow(RangeError);
    expect(HOLDER_REREAD_VERDICTS).toEqual(['RENEW', 'REWRITE', 'EVICT', 'EVICT_COUNTER_REGRESSED']);
  });
});

describe('D-095 — the counter heals itself when a connection is accepted', () => {
  it('takes the incremented counter when it is above the holder, or when there is no holder', () => {
    expect(nextSessionGeneration(1, null)).toBe(1);
    expect(nextSessionGeneration(1_205, 1_204)).toBe(1_205);
  });

  it('counter lost, holder rewritten by its gateway: the newcomer goes ABOVE it and evicts it by the ordinary signal', () => {
    const generation = nextSessionGeneration(1, 5_000);
    expect(generation).toBe(5_001);
    expect(sessionIsReplacedBy({ playerId: 'p-1', generation: 5_000 }, { playerId: 'p-1', generation })).toBe(true);
    expect(nextSessionGeneration(5_000, 5_000)).toBe(5_001);
  });

  it('never returns a generation that is not above the holder', () => {
    for (const counter of [1, 2, 10, 11, 12]) {
      for (const holder of [1, 5, 10, 11]) {
        expect(nextSessionGeneration(counter, holder)).toBeGreaterThan(holder);
        expect(nextSessionGeneration(counter, holder)).toBeGreaterThanOrEqual(counter);
      }
    }
  });

  it('refuses a value that is not a positive safe integer, and an exhausted counter', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => nextSessionGeneration(bad, null)).toThrow(RangeError);
      expect(() => nextSessionGeneration(1, bad)).toThrow(RangeError);
    }
    expect(() => nextSessionGeneration(1, Number.MAX_SAFE_INTEGER)).toThrow(RangeError);
  });
});
