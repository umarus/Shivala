import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * J4-S1, section 5 — ORIGINALITY OF THE CLIENT, read in what the client ships: its page, its code,
 * its styles and the names of its art files. A third-party name or brand, a text drawn on the
 * canvas (axis labels, graduations), the play-money and 18+ warnings. The pictures themselves
 * are judged by eye and by pixel counts in `tests/browser/mobile-and-weight.mjs` (TEST-REPORT §15).
 */

const CLIENT = fileURLToPath(new URL('../../../apps/game-client/', import.meta.url));

function filesUnder(directory: string, keep: (file: string) => boolean): string[] {
  const found: string[] = [];
  for (const name of readdirSync(directory)) {
    const full = path.join(directory, name);
    if (statSync(full).isDirectory()) found.push(...filesUnder(full, keep));
    else if (keep(full)) found.push(full);
  }
  return found;
}

/** What reaches the player: the page, the code of the game (tests and the scripted server left out), its styles. */
const shipped = [path.join(CLIENT, 'index.html'), ...filesUnder(path.join(CLIENT, 'src'), (file) => (file.endsWith('.ts') || file.endsWith('.css')) && !file.endsWith('.test.ts') && !file.includes(`${path.sep}scripted${path.sep}`) && !file.includes(`${path.sep}test-support${path.sep}`))];
const artNames = readdirSync(path.join(CLIENT, 'public/art'));

/** Crash games and operators the game must not name nor evoke. */
const THIRD_PARTY = /aviator|aviatrix|spribe|jet ?x\b|spaceman|pragmatic|smartsoft|lucky ?jet|crash ?x\b|1xbet|betclic|sportybet|premier ?bet|betway|bet365|stake\.com/i;

describe('J4-S1 — what the client ships names no other game and draws no chart', () => {
  it('no third-party game or brand in the page, the code, the styles or the art file names', () => {
    expect(shipped.length).toBeGreaterThan(15);
    const hits = shipped.flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      const match = THIRD_PARTY.exec(text);
      return match === null ? [] : [`${path.relative(CLIENT, file)}: ${match[0]}`];
    });
    expect(hits).toEqual([]);
    expect(artNames.filter((name) => THIRD_PARTY.test(name))).toEqual([]);
  });

  it('the scene writes no text on the canvas (no axis label, no graduation): the multiplier is a DOM text over it', () => {
    const scene = shipped.filter((file) => file.includes(`${path.sep}scene${path.sep}`));
    expect(scene.length).toBeGreaterThan(4);
    for (const file of scene) expect(readFileSync(file, 'utf8'), path.relative(CLIENT, file)).not.toMatch(/fillText|strokeText/);
  });

  it('the styles hold no saturated red for a large surface: the reds are the loss and error tones only', () => {
    const css = readFileSync(path.join(CLIENT, 'src/styles.css'), 'utf8');
    const reds = [...css.matchAll(/#([0-9a-f]{6})\b/gi)]
      .map((match) => match[1] ?? '')
      .filter((hex) => {
        const [r, g, b] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
        return r > 150 && r - Math.max(g, b) > 90 && g < 110;
      });
    // Each red found is used for text or a thin mark (loss, error), never as a background of the stage.
    for (const hex of reds) {
      const uses = css.split('\n').filter((line) => line.toLowerCase().includes(hex.toLowerCase()));
      for (const use of uses) expect(use, `#${hex}`).not.toMatch(/^\s*background(-color)?\s*:/);
    }
  });

  it('the page carries "argent fictif" and "18+" in its footer (shown on a computer; hidden on a phone: EC-67, tests/src/integration/client-degraded)', () => {
    const page = readFileSync(path.join(CLIENT, 'index.html'), 'utf8');
    expect(page).toMatch(/<footer[^>]*>[\s\S]*argent fictif[\s\S]*18\+[\s\S]*<\/footer>/);
  });
});
