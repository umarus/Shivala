import { BET_REJECTION_CODES, TEST_GAME_CONFIG } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { validatePlacement } from './validation.js';

const NOW = 1_800_000_000_000;
const round = { state: 'BETTING', voided: false, config: TEST_GAME_CONFIG, closesAtMs: NOW + 5_000 } as const;
const request = { slot: 1, amount: 1_000, autoCashoutCents: null } as const;

describe('validatePlacement (SPEC §5, §8; D-030, D-035)', () => {
  it('accepts a bet inside every bound of the configuration of its round', () => {
    expect(validatePlacement(request, round, NOW)).toBeNull();
    expect(validatePlacement({ slot: 2, amount: TEST_GAME_CONFIG.minBet, autoCashoutCents: 101 }, round, NOW)).toBeNull();
    expect(validatePlacement({ slot: 2, amount: TEST_GAME_CONFIG.maxBet, autoCashoutCents: TEST_GAME_CONFIG.maxMultiplierCents }, round, NOW)).toBeNull();
  });

  it('refuses an unknown round with ROUND_NOT_FOUND', () => {
    expect(validatePlacement(request, null, NOW)).toBe('ROUND_NOT_FOUND');
  });

  it.each(['RUNNING', 'CRASHED', 'SETTLED'] as const)('refuses a round in %s with BETTING_CLOSED', (state) => {
    expect(validatePlacement(request, { ...round, state }, NOW)).toBe('BETTING_CLOSED');
  });

  it('refuses a voided round with BETTING_CLOSED', () => {
    expect(validatePlacement(request, { ...round, voided: true }, NOW)).toBe('BETTING_CLOSED');
  });

  it('refuses during the last betIntakeGuardMs of betting, and not one millisecond earlier', () => {
    const guardStartsAt = round.closesAtMs - TEST_GAME_CONFIG.betIntakeGuardMs;
    expect(validatePlacement(request, round, guardStartsAt - 1)).toBeNull();
    expect(validatePlacement(request, round, guardStartsAt)).toBe('BETTING_CLOSED');
    expect(validatePlacement(request, round, round.closesAtMs + 10_000)).toBe('BETTING_CLOSED');
  });

  it('refuses an amount one franc outside the bounds of the round', () => {
    expect(validatePlacement({ ...request, amount: TEST_GAME_CONFIG.minBet - 1 }, round, NOW)).toBe('AMOUNT_BELOW_MIN');
    expect(validatePlacement({ ...request, amount: TEST_GAME_CONFIG.maxBet + 1 }, round, NOW)).toBe('AMOUNT_ABOVE_MAX');
  });

  it('refuses a target above the maximum multiplier of the round', () => {
    expect(validatePlacement({ ...request, autoCashoutCents: TEST_GAME_CONFIG.maxMultiplierCents + 1 }, round, NOW)).toBe('AUTO_CASHOUT_OUT_OF_RANGE');
  });

  it('refuses a slot the round does not offer', () => {
    const single = { ...round, config: { ...TEST_GAME_CONFIG, slotsPerPlayer: 1 as const } };
    expect(validatePlacement({ ...request, slot: 2 }, single, NOW)).toBe('SLOT_TAKEN');
    expect(validatePlacement({ ...request, slot: 1 }, single, NOW)).toBeNull();
  });

  it('uses the configuration of the round, not another one (D-030)', () => {
    const strict = { ...round, config: { ...TEST_GAME_CONFIG, minBet: 500, maxBet: 600 } };
    expect(validatePlacement({ ...request, amount: 499 }, strict, NOW)).toBe('AMOUNT_BELOW_MIN');
    expect(validatePlacement({ ...request, amount: 601 }, strict, NOW)).toBe('AMOUNT_ABOVE_MAX');
    expect(validatePlacement({ ...request, amount: 550 }, strict, NOW)).toBeNull();
  });

  it('only answers codes that may refuse a bet.place', () => {
    for (const code of ['ROUND_NOT_FOUND', 'BETTING_CLOSED', 'SLOT_TAKEN', 'AMOUNT_BELOW_MIN', 'AMOUNT_ABOVE_MAX', 'AUTO_CASHOUT_OUT_OF_RANGE'] as const) {
      expect(BET_REJECTION_CODES).toContain(code);
    }
  });
});
