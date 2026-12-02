import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  formatAmount,
  formatBasisPoints,
  formatFrancs,
  formatMultiplier,
  formatSeconds,
  multiplierInputText,
  parseAmountInput,
  parseMultiplierInput,
  payoutAt,
  sanitizeAmountText,
} from './units.js';

describe('units: display <-> hundredths of the wire (D-045, J4-I2)', () => {
  it('formats hundredths as a French multiplier', () => {
    expect(formatMultiplier(237)).toBe('2,37x');
    expect(formatMultiplier(100)).toBe('1,00x');
    expect(formatMultiplier(100000)).toBe('1\u00a0000,00x');
    expect(formatMultiplier(1205)).toBe('12,05x');
  });

  it('parses what a player types into hundredths', () => {
    expect(parseMultiplierInput('2,5')).toBe(250);
    expect(parseMultiplierInput('2.50')).toBe(250);
    expect(parseMultiplierInput('3')).toBe(300);
    expect(parseMultiplierInput('1,01x')).toBe(101);
    expect(parseMultiplierInput('1 000,00')).toBe(100000);
  });

  it('refuses a multiplier that is not a number with at most two decimals', () => {
    for (const text of ['', 'abc', '2,555', '-2', '2,,5', ',5']) expect(parseMultiplierInput(text)).toBeNull();
  });

  it('round-trips through the input text', () => {
    for (const cents of [101, 150, 250, 1999, 100000]) expect(parseMultiplierInput(multiplierInputText(cents))).toBe(cents);
  });

  it('formats whole F CFA amounts', () => {
    expect(formatAmount(5_000_000)).toBe('5\u00a0000\u00a0000');
    expect(formatFrancs(950)).toBe('950\u00a0F');
    expect(formatAmount(0)).toBe('0');
  });

  it('accepts only whole amounts (J4-I4: a non-integer amount cannot be typed)', () => {
    expect(parseAmountInput('1 000')).toBe(1000);
    expect(parseAmountInput('250')).toBe(250);
    for (const text of ['', '0', '12,5', '12.5', '1e3', '-5', 'abc']) expect(parseAmountInput(text)).toBeNull();
    expect(sanitizeAmountText('12,5a0')).toBe('1250');
    expect(sanitizeAmountText('007')).toBe('7');
  });

  it('floors a possible payout to the franc and caps it (GAME-RULES §3)', () => {
    expect(payoutAt(1000, 137, 5_000_000)).toBe(1370);
    expect(payoutAt(333, 101, 5_000_000)).toBe(336);
    expect(payoutAt(100_000, 100_000, 5_000_000)).toBe(5_000_000);
  });

  it('formats a countdown in seconds, rounded up to the tenth', () => {
    expect([6_000, 5_601, 5_600, 99, 0, -5].map(formatSeconds)).toEqual(['6,0', '5,7', '5,6', '0,1', '0,0', '0,0']);
  });

  it('formats a house edge', () => {
    expect(formatBasisPoints(300)).toBe('3\u00a0%');
    expect(formatBasisPoints(250)).toBe('2,5\u00a0%');
  });
});

describe('units is the only module that converts hundredths (J4-I2)', () => {
  const SRC = new URL('../', import.meta.url);
  const files = (readdirSync(SRC, { recursive: true, encoding: 'utf8' }) as string[])
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && file !== 'format/units.ts');

  it('scans the sources of the client', () => {
    expect(files).toContain('state/store.ts');
    expect(files.length).toBeGreaterThan(10);
  });

  it.each(files)('%s neither divides nor multiplies by 100', (file) => {
    const text = readFileSync(new URL(file, SRC), 'utf8');
    expect(text).not.toMatch(/[*/]\s*100(?![\d_.])/);
    expect(text).not.toMatch(/(?<![\d_.])100\s*[*/]/);
  });
});
