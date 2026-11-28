import { describe, expect, it } from 'vitest';

import {
  amountXofSchema,
  autoCashoutCentsSchema,
  balanceXofSchema,
  betIdSchema,
  chainIndexSchema,
  multiplierCentsSchema,
  playerIdSchema,
  requestIdSchema,
  roundIdSchema,
  seedHashSchema,
  seedSchema,
  slotSchema,
  wallClockMsSchema,
} from './primitives.js';
import { validate } from './validation.js';

const accepts = (schema: Parameters<typeof validate>[0], value: unknown) => validate(schema, value).ok;

describe('amounts are whole XOF (SPEC §1)', () => {
  it('accepts a positive safe integer', () => {
    expect(accepts(amountXofSchema, 1)).toBe(true);
    expect(accepts(amountXofSchema, 100_000)).toBe(true);
    expect(accepts(amountXofSchema, Number.MAX_SAFE_INTEGER)).toBe(true);
  });

  it.each([
    ['a float', 100.5],
    ['zero', 0],
    ['a negative amount', -100],
    ['a value beyond the safe integers', Number.MAX_SAFE_INTEGER + 1],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['a numeric string', '100'],
    ['null', null],
  ])('refuses %s', (_label, value) => {
    expect(accepts(amountXofSchema, value)).toBe(false);
  });

  it('accepts a zero balance and refuses a negative or fractional one', () => {
    expect(accepts(balanceXofSchema, 0)).toBe(true);
    expect(accepts(balanceXofSchema, -1)).toBe(false);
    expect(accepts(balanceXofSchema, 0.5)).toBe(false);
  });
});

describe('multipliers are integer hundredths (CONVENTIONS §4)', () => {
  it('accepts 1.00x and above, refuses below 1.00x and non-integers', () => {
    expect(accepts(multiplierCentsSchema, 100)).toBe(true);
    expect(accepts(multiplierCentsSchema, 237)).toBe(true);
    expect(accepts(multiplierCentsSchema, 99)).toBe(false);
    expect(accepts(multiplierCentsSchema, 2.37)).toBe(false);
  });

  it('refuses an auto-cashout target below 1.01x (GAME-RULES R-4)', () => {
    expect(accepts(autoCashoutCentsSchema, 101)).toBe(true);
    expect(accepts(autoCashoutCentsSchema, 100)).toBe(false);
  });
});

describe('identifiers', () => {
  it.each([roundIdSchema, betIdSchema, requestIdSchema])('accepts a UUID and a short id', (schema) => {
    expect(accepts(schema, '3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11')).toBe(true);
    expect(accepts(schema, 'r_42')).toBe(true);
  });

  it.each([
    ['an empty string', ''],
    ['a colon (would break txId derivation)', 'bet:1'],
    ['a dot', 'bet.1'],
    ['a space', 'bet 1'],
    ['65 characters', 'a'.repeat(65)],
    ['a number', 42],
  ])('refuses %s', (_label, value) => {
    expect(accepts(betIdSchema, value)).toBe(false);
    expect(accepts(roundIdSchema, value)).toBe(false);
    expect(accepts(requestIdSchema, value)).toBe(false);
  });

  it('accepts a loose player id but no space, no control character, no empty string', () => {
    expect(accepts(playerIdSchema, 'player-1001')).toBe(true);
    expect(accepts(playerIdSchema, '225:0502@bet360')).toBe(true);
    expect(accepts(playerIdSchema, '')).toBe(false);
    expect(accepts(playerIdSchema, 'player 1001')).toBe(false);
    expect(accepts(playerIdSchema, 'player\n1001')).toBe(false);
    expect(accepts(playerIdSchema, 'p'.repeat(129))).toBe(false);
  });

  it('accepts slots 1 and 2 only (SPEC §5)', () => {
    expect(accepts(slotSchema, 1)).toBe(true);
    expect(accepts(slotSchema, 2)).toBe(true);
    expect(accepts(slotSchema, 0)).toBe(false);
    expect(accepts(slotSchema, 3)).toBe(false);
    expect(accepts(slotSchema, '1')).toBe(false);
  });
});

describe('time and fairness values', () => {
  it('accepts an epoch in ms, refuses a negative or fractional one', () => {
    expect(accepts(wallClockMsSchema, 1_795_000_000_000)).toBe(true);
    expect(accepts(wallClockMsSchema, -1)).toBe(false);
    expect(accepts(wallClockMsSchema, 1.5)).toBe(false);
  });

  it('accepts 64 lowercase hex characters for a seed and a seed hash, nothing else', () => {
    const hex = 'ab'.repeat(32);
    expect(accepts(seedSchema, hex)).toBe(true);
    expect(accepts(seedHashSchema, hex)).toBe(true);
    expect(accepts(seedSchema, hex.toUpperCase())).toBe(false);
    expect(accepts(seedSchema, hex.slice(1))).toBe(false);
    expect(accepts(seedHashSchema, `${hex}00`)).toBe(false);
    expect(accepts(seedHashSchema, 'zz'.repeat(32))).toBe(false);
  });

  it('accepts a non-negative integer chain index only', () => {
    expect(accepts(chainIndexSchema, 0)).toBe(true);
    expect(accepts(chainIndexSchema, -1)).toBe(false);
    expect(accepts(chainIndexSchema, 1.5)).toBe(false);
  });
});

describe('validate', () => {
  it('returns the typed value on success', () => {
    expect(validate(amountXofSchema, 500)).toEqual({ ok: true, value: 500 });
  });

  it('returns issues, never throws, on failure', () => {
    const result = validate(amountXofSchema, -5);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.length).toBeGreaterThan(0);
      expect(result.error[0]?.path).toBe('');
    }
  });
});
