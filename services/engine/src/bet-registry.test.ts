import { describe, expect, it } from 'vitest';

import { BetRegistry } from './bet-registry.js';
import { betPlaced } from './testing/fixtures.js';

describe('BetRegistry (ARCHITECTURE §5.1, D-054)', () => {
  it('registers a bet once and keeps what the cashout arbitration will need', () => {
    const registry = new BetRegistry();
    const placed = betPlaced('r-1', 'b-1', { amount: 2_500, autoCashoutCents: 250, forcedCashoutCents: 200_000, slot: 2 });
    expect(registry.register(placed)).toBe(true);
    expect(registry.register(placed)).toBe(false);
    expect(registry.activeCount).toBe(1);
    expect(registry.get('b-1')).toEqual({
      betId: 'b-1',
      playerId: 'player-1',
      slot: 2,
      amount: 2_500,
      autoCashoutCents: 250,
      forcedCashoutCents: 200_000,
    });
    expect(registry.statusOf('b-1')).toBe('ACTIVE');
  });

  it('withdraws an active bet of its owner only', () => {
    const registry = new BetRegistry();
    registry.register(betPlaced('r-1', 'b-1'));
    expect(registry.unregister('b-unknown', 'player-1')).toBe('BET_NOT_FOUND');
    expect(registry.unregister('b-1', 'player-2')).toBe('BET_NOT_FOUND');
    expect(registry.activeCount).toBe(1);
    expect(registry.unregister('b-1', 'player-1')).toBe('UNREGISTERED');
    expect(registry.unregister('b-1', 'player-1')).toBe('BET_NOT_ACTIVE');
    expect(registry.activeCount).toBe(0);
    expect(registry.activeBets()).toEqual([]);
  });

  it('imposes no uniqueness per player and slot: after a withdrawal the same slot registers again (D-054)', () => {
    const registry = new BetRegistry();
    registry.register(betPlaced('r-1', 'b-1', { slot: 1 }));
    registry.unregister('b-1', 'player-1');
    expect(registry.register(betPlaced('r-1', 'b-2', { slot: 1 }))).toBe(true);
    expect(registry.register(betPlaced('r-1', 'b-3', { slot: 1 }))).toBe(true);
    expect(registry.activeBets().map((bet) => bet.betId)).toEqual(['b-2', 'b-3']);
  });

  it('a cashed bet no longer plays and cannot be cashed or withdrawn again', () => {
    const registry = new BetRegistry();
    registry.register(betPlaced('r-1', 'b-1'));
    registry.register(betPlaced('r-1', 'b-2'));
    expect(registry.markCashed('b-1')).toBe(true);
    expect(registry.markCashed('b-1')).toBe(false);
    expect(registry.markCashed('b-unknown')).toBe(false);
    expect(registry.unregister('b-1', 'player-1')).toBe('BET_NOT_ACTIVE');
    expect(registry.statusOf('b-1')).toBe('CASHED');
    expect(registry.activeBets().map((bet) => bet.betId)).toEqual(['b-2']);
    registry.clear();
    expect(registry.activeCount).toBe(0);
    expect(registry.get('b-2')).toBeUndefined();
  });
});
