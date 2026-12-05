import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Contrast of the palette (J6-I1: 4.5:1 at least for text, WCAG 2.x, AA). The colours are read
 * from `styles.css` itself, so that a change of the sheet is checked, not a copy of it.
 */
const css = readFileSync(path.resolve(import.meta.dirname, '..', 'styles.css'), 'utf8');
const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const palette = Object.fromEntries([...root.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((match) => [match[1] ?? '', (match[2] ?? '').toLowerCase()]));

function luminance(hex: string): number {
  const channel = (offset: number): number => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

function colour(name: string): string {
  const value = palette[name];
  if (value === undefined) throw new Error(`--${name} missing from :root`);
  return value;
}

/** Every text colour on every background it is written on. */
const PAIRS: readonly (readonly [string, string])[] = [
  ...['text', 'muted', 'amber', 'ok', 'warn', 'danger', 'focus'].flatMap((text) => ['bg', 'surface', 'surface-2'].map((background) => [text, background] as const)),
  ['amber-ink', 'amber'],
  ['amber-ink', 'focus'],
  ['amber-ink', 'danger'],
];

describe('palette contrast (4.5:1 at least)', () => {
  it('reads the colours from the style sheet', () => {
    expect(Object.keys(palette).length).toBeGreaterThanOrEqual(12);
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  it.each(PAIRS)('--%s on --%s', (text, background) => {
    expect(contrast(colour(text), colour(background))).toBeGreaterThanOrEqual(4.5);
  });

  it('uses no colour outside the palette for text (no hard-coded hex in rules)', () => {
    const rules = css.replace(/:root\s*\{[^}]*\}/, '');
    const stray = [...rules.matchAll(/(?<![-\w])color:\s*(#[0-9a-f]{3,8})/gi)].map((match) => match[1]);
    expect(stray).toEqual([]);
  });
});
