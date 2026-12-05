import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { DEFAULT_ROOM_ID, formatPlayerRef, operatorIdSchema, parsePlayerRef, playerRefSchema, roomIdSchema } from './operators.js';

describe('D-101, D-102 — operators, rooms, players', () => {
  it('an operator or room identifier is short, lower case, without separator', () => {
    for (const good of ['bet360-ci', 'demo-xof', 'main', 'a', '1x2']) {
      expect(v.is(operatorIdSchema, good), good).toBe(true);
      expect(v.is(roomIdSchema, good), good).toBe(true);
    }
    for (const bad of ['', '-a', 'a-', 'Bet360', 'bet360:ci', 'bet360/ci', 'bet360.ci', 'a b', 'x'.repeat(33)]) {
      expect(v.is(operatorIdSchema, bad), bad).toBe(false);
      expect(v.is(roomIdSchema, bad), bad).toBe(false);
    }
    expect(v.is(roomIdSchema, DEFAULT_ROOM_ID)).toBe(true);
  });

  it('a player is the pair (operator, identifier): a player without operator is refused', () => {
    expect(v.is(playerRefSchema, { operatorId: 'demo-eur', playerId: '12345' })).toBe(true);
    expect(v.is(playerRefSchema, { playerId: '12345' })).toBe(false);
    expect(v.is(playerRefSchema, { operatorId: null, playerId: '12345' })).toBe(false);
    expect(v.is(playerRefSchema, { operatorId: 'demo-eur', playerId: '12345', extra: 1 })).toBe(false);
  });

  it('formatPlayerRef is unambiguous even when the player identifier holds a slash', () => {
    const player = { operatorId: 'demo-xof', playerId: 'a/b:c' };
    expect(formatPlayerRef(player)).toBe('demo-xof/a/b:c');
    expect(parsePlayerRef(formatPlayerRef(player))).toEqual(player);
    expect(formatPlayerRef({ operatorId: 'demo-xof', playerId: '12345' })).not.toBe(formatPlayerRef({ operatorId: 'demo-eur', playerId: '12345' }));
    expect(parsePlayerRef('no-slash')).toBeNull();
    expect(parsePlayerRef('BAD/12345')).toBeNull();
    expect(parsePlayerRef('demo-xof/')).toBeNull();
  });
});
