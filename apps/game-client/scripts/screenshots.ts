import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { chromium } from 'playwright-core';
import type { BrowserContext, Page } from 'playwright-core';

/**
 * Visual check of the client against the scripted server (J4-I1 to J4-I6): plays as Jon Do in
 * a headless Chromium, in a desktop and a 360 px viewport, checks that the balance moves
 * exactly as the server says, and saves screenshots of each state of a round in `docs/`.
 *
 * Needs both servers running (`npm run demo -w @shivala/game-client`) and a Chrome/Chromium
 * binary: CHROME_PATH, default /usr/bin/google-chrome. For repeatable pictures start the
 * scripted server with SCRIPTED_VOID_EVERY=3 and SCRIPTED_FORCED_CRASH_POINTS="900,420,260,900,420,260,…"
 * (round numbers divisible by 3 are voided; the others stop at 4,20x then 2,60x).
 */

const url = process.env['CLIENT_URL'] ?? 'http://127.0.0.1:5273/';
const out = path.resolve(import.meta.dirname, '..', 'docs');
const executablePath = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
mkdirSync(out, { recursive: true });

const log = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

const digits = (text: string | null): number => Number((text ?? '').replace(/\D/g, ''));

async function phase(page: Page, name: string, timeout = 90_000): Promise<void> {
  await page.waitForSelector(`[data-role="stage"][data-phase="${name}"]`, { timeout });
}

async function balance(page: Page): Promise<number> {
  return digits(await page.textContent('[data-role="balance"]'));
}

function expectEqual(actual: number, expected: number, what: string): void {
  if (actual !== expected) throw new Error(`${what}: expected ${expected}, got ${actual}`);
  log(`  ok  ${what}: ${actual}`);
}

async function overlaps(page: Page): Promise<string[]> {
  // Nothing may overflow the viewport horizontally, and the two panels must not overlap.
  return page.evaluate(() => {
    const problems: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth) problems.push(`page wider than the viewport (${document.documentElement.scrollWidth} > ${window.innerWidth})`);
    const boxes = [...document.querySelectorAll<HTMLElement>('.panel, .stage, .top, .history')].map((node) => ({ name: node.className, box: node.getBoundingClientRect() }));
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        if (a === undefined || b === undefined) continue;
        const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (x > 1 && y > 1) problems.push(`${a.name} overlaps ${b.name}`);
      }
    }
    for (const node of document.querySelectorAll<HTMLElement>('.panel *, .top *')) {
      if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflow === 'visible' && node.children.length === 0) {
        problems.push(`text overflows in ${node.className || node.tagName}: "${node.textContent?.slice(0, 30) ?? ''}"`);
      }
    }
    return problems;
  });
}

/**
 * The phone screen (EC-67, EC-68): every touch target at least 44 x 44 px, the warning
 * « argent fictif · 18+ » on screen without scrolling, and room for the history with the sound on.
 */
async function phoneChecks(page: Page, when: string): Promise<void> {
  const report = await page.evaluate(() => {
    const small = [...document.querySelectorAll('button, input')]
      .filter((node): node is HTMLElement => node instanceof HTMLElement && node.checkVisibility())
      .map((node) => (node instanceof HTMLInputElement && node.type === 'checkbox' ? (node.closest('label') ?? node) : node))
      .map((node) => ({ role: node.getAttribute('data-role') ?? node.className, rect: node.getBoundingClientRect() }))
      .filter((entry) => entry.rect.width > 2 && (entry.rect.height < 44 || entry.rect.width < 44))
      .map((entry) => `${entry.role} ${Math.round(entry.rect.width)}x${Math.round(entry.rect.height)}`);
    const warning = [...document.querySelectorAll('.foot span')].find((node) => /argent fictif/.test(node.textContent ?? '') && /18\+/.test(node.textContent ?? ''));
    const box = warning?.getBoundingClientRect();
    const strip = document.querySelector('[data-role="history"]')?.getBoundingClientRect();
    const chips = strip === undefined ? 0 : [...document.querySelectorAll('.history-chip')].filter((chip) => chip.getBoundingClientRect().right <= strip.right + 1).length;
    return { small, warningShown: warning?.checkVisibility() === true && box !== undefined && box.top >= 0 && box.bottom <= window.innerHeight, chips };
  });
  if (report.small.length > 0) throw new Error(`phone, ${when}: touch targets under 44 px: ${report.small.join(', ')}`);
  if (!report.warningShown) throw new Error(`phone, ${when}: « argent fictif · 18+ » not on screen`);
  log(`  ok  phone, ${when}: every touch target >= 44 px, « argent fictif · 18+ » on screen, ${report.chips} history chips in view`);
}

async function play(label: string, viewport: { width: number; height: number }, mobile: boolean): Promise<void> {
  log(`\n== ${label} (${viewport.width} x ${viewport.height}) ==`);
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, locale: 'fr-FR' });
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  const shot = async (name: string): Promise<void> => {
    await page.screenshot({ path: path.join(out, `${label}-${name}.jpg`), type: 'jpeg', quality: 86 });
    log(`  saved docs/${label}-${name}.jpg`);
  };
  const tap = (selector: string): Promise<void> => (mobile ? page.tap(selector) : page.click(selector));

  // The pictures show the full scene, whatever this machine would choose by default.
  await context.addInitScript(() => window.localStorage.setItem('cavale.quality', 'full'));
  await page.goto(url);
  await page.waitForSelector('[data-role="status"][data-status="ONLINE"]', { timeout: 20_000 });

  // --- Round A: bet on both slots, cash out slot 1 by hand, let slot 2 reach its automatic target.
  // The scripted server voids one round out of three: start on the round after a voided one.
  await page.waitForFunction(
    () => {
      const number = Number((document.querySelector('[data-role="round-id"]')?.textContent ?? '').replace(/\D/g, ''));
      return number % 3 === 1 && document.querySelector('[data-role="stage"]')?.getAttribute('data-phase') === 'BETTING';
    },
    undefined,
    { timeout: 120_000 },
  );
  const start = await balance(page);
  log(`  balance at start: ${start}`);
  // On the phone the pictures are taken with the sound on: the history must keep its room.
  if (mobile) {
    await tap('[data-role="sound-toggle"]');
    await page.waitForSelector('[data-role="sound-toggle"][aria-pressed="true"]');
  }
  await page.fill('.panel[data-slot="1"] [data-role="amount"]', '10000');
  await page.fill('.panel[data-slot="2"] [data-role="amount"]', '2000');
  await page.fill('.panel[data-slot="2"] [data-role="auto"]', '1,5');
  await tap('.panel[data-slot="1"] [data-role="action"]');
  await tap('.panel[data-slot="2"] [data-role="action"]');
  await page.waitForSelector('.panel[data-slot="2"] [data-role="action"][data-tone="cancel"]');
  await page.waitForSelector('.panel[data-slot="1"] [data-role="action"][data-tone="cancel"]');
  expectEqual(await balance(page), start - 12_000, 'balance after two bets (10 000 + 2 000)');
  await shot('1-mises');
  for (const problem of await overlaps(page)) throw new Error(`layout: ${problem}`);
  if (mobile) await phoneChecks(page, 'betting, sound on');

  await phase(page, 'RUNNING');
  await page.waitForTimeout(3_500);
  await shot('2-course');
  if (mobile) await phoneChecks(page, 'race');
  await page.waitForFunction(() => document.querySelector('.panel[data-slot="2"] [data-role="status"]')?.textContent?.includes('1,50x') === true && document.querySelector('.panel[data-slot="2"] [data-role="status"]')?.getAttribute('data-tone') === 'win', undefined, { timeout: 30_000 });
  await page.waitForFunction((expected) => Number((document.querySelector('[data-role="balance"]')?.textContent ?? '').replace(/\D/g, '')) === expected, start - 12_000 + 3_000, { timeout: 5_000 });
  log('  ok  automatic cashout at 1,50x credited 3 000 (2 000 x 1,50)');
  await tap('.panel[data-slot="1"] [data-role="action"][data-tone="cashout"]');
  await page.waitForSelector('.panel[data-slot="1"] [data-role="status"][data-tone="win"]');
  const status = (await page.textContent('.panel[data-slot="1"] [data-role="status"]')) ?? '';
  const payout = digits(status.split(':')[1] ?? '');
  log(`  manual cashout: "${status}"`);
  await page.waitForFunction((expected) => Number((document.querySelector('[data-role="balance"]')?.textContent ?? '').replace(/\D/g, '')) === expected, start - 12_000 + 3_000 + payout, { timeout: 5_000 });
  expectEqual(await balance(page), start - 12_000 + 3_000 + payout, 'balance after the manual cashout (server payout, not a local sum)');
  await shot('3-encaisse');

  await phase(page, 'CRASHED');
  await page.waitForTimeout(900);
  await shot('4-rattrape');
  if (mobile) await phoneChecks(page, 'stopped, seed revealed');
  const afterA = await balance(page);

  // --- Round B: bet, cancel, bet again, and lose.
  await phase(page, 'BETTING');
  await page.fill('.panel[data-slot="1"] [data-role="amount"]', '5000');
  await tap('.panel[data-slot="1"] [data-role="action"]');
  await page.waitForSelector('.panel[data-slot="1"] [data-role="action"][data-tone="cancel"]');
  expectEqual(await balance(page), afterA - 5_000, 'balance after a bet of 5 000');
  await tap('.panel[data-slot="1"] [data-role="action"]');
  await page.waitForSelector('.panel[data-slot="1"] [data-role="action"][data-tone="bet"]');
  expectEqual(await balance(page), afterA, 'balance after cancelling it');
  await tap('.panel[data-slot="1"] [data-role="action"]');
  await page.waitForSelector('.panel[data-slot="1"] [data-role="action"][data-tone="cancel"]');
  await phase(page, 'CRASHED');
  await page.waitForSelector('.panel[data-slot="1"] [data-role="status"][data-tone="loss"]');
  expectEqual(await balance(page), afterA - 5_000, 'balance after losing 5 000');
  await shot('5-perdu');

  // --- Round C: voided by the scripted server; the bet is refunded.
  await phase(page, 'BETTING');
  await page.fill('.panel[data-slot="1"] [data-role="amount"]', '3000');
  await tap('.panel[data-slot="1"] [data-role="action"]');
  await page.waitForSelector('.panel[data-slot="1"] [data-role="action"][data-tone="cancel"]');
  await phase(page, 'VOIDED');
  await page.waitForTimeout(700);
  await shot('6-annulee');
  expectEqual(await balance(page), afterA - 5_000, 'balance after the refund of the voided round');

  // --- A bound of the round (publicConfig) refused before sending, in French.
  await phase(page, 'BETTING');
  await page.fill('.panel[data-slot="2"] [data-role="amount"]', '250000');
  await page.waitForSelector('.panel[data-slot="2"] [data-role="action"]:disabled');
  await shot('8-saisie-refusee');
  await page.fill('.panel[data-slot="2"] [data-role="amount"]', '500');

  // --- Fairness page.
  await tap('[data-role="open-fairness"]');
  // Rounds whose crash point was imposed by the scenario cannot verify: open a genuine one.
  await page.locator('.fair-row:has(.fair-ok)').first().click();
  await page.waitForSelector('.fair-verdict.ok');
  await page.waitForTimeout(400);
  await shot('7-equite');
  if (mobile) await phoneChecks(page, 'fairness page');
  const verified = await page.locator('.fair-row .fair-ok').count();
  const failed = await page.locator('.fair-row .fair-ko').count();
  log(`  fairness list: ${verified} verified, ${failed} failed (rounds with an imposed crash point cannot verify)`);
  await page.click('.fair-head button');

  if (consoleErrors.length > 0) throw new Error(`console errors: ${consoleErrors.join(' | ')}`);
  log('  ok  no error in the console');
  await browser.close();
}

/** Milliseconds after the stop of the pictures of the end kept on the board (after the last one of the race). */
const END_PICTURES_MS = [80, 170, 260, 350, 450, 560, 700, 880, 1_150, 1_600, 2_850];

/**
 * The end of the round, picture after picture: the scene is photographed as fast as the
 * browser allows from the last moments of the race until everything has come to rest, and
 * twelve of those pictures — the last one of the race, then eleven after the stop, up to the
 * last pose — are laid side by side in `docs/fin-de-manche-12-images<suffix>.jpg` to judge how
 * they follow on. `shot` (named whole pages at 0,4 s and 2,3 s) only when given.
 */
async function endBoard(page: Page, context: BrowserContext, label: string, mobile: boolean, suffix: string, shot: ((name: string) => Promise<void>) | null): Promise<void> {
  const stage = await page.locator('[data-role="stage"]').boundingBox();
  if (stage === null) throw new Error('no stage');
  const taken: { at: number; stopped: boolean; jpeg: Buffer }[] = [];
  let stoppedAt: number | null = null;
  let saved = shot === null ? 2 : 0;
  while (stoppedAt === null || Date.now() - stoppedAt < 3_400) {
    const stopped = (await page.getAttribute('[data-role="stage"]', 'data-phase')) === 'CRASHED';
    const at = Date.now();
    if (stopped && stoppedAt === null) stoppedAt = at;
    // The two named pictures are whole pages; the others, the scene alone.
    if (shot !== null && stoppedAt !== null && saved === 0 && at - stoppedAt >= 400) {
      saved = 1;
      await shot('6-fin-chute');
    } else if (shot !== null && stoppedAt !== null && saved === 1 && at - stoppedAt >= 2_300) {
      saved = 2;
      await shot('7-fin-assis');
    } else {
      // A picture belongs to the race only if the round had not stopped once it was taken.
      const jpeg = await page.screenshot({ clip: stage, type: 'jpeg', quality: 90 });
      taken.push({ at, stopped: stopped || (await page.getAttribute('[data-role="stage"]', 'data-phase')) === 'CRASHED', jpeg });
    }
    if (taken.length > 4_000) throw new Error('the round never stopped');
  }
  const first = taken.findIndex((picture) => picture.stopped);
  if (first < 1 || stoppedAt === null) throw new Error('the end of the round was not photographed from the race on');
  const after = taken.slice(first);
  const chosen = [taken[first - 1], ...END_PICTURES_MS.map((wanted) => after.reduce((best, picture) => (Math.abs(picture.at - (stoppedAt ?? 0) - wanted) < Math.abs(best.at - (stoppedAt ?? 0) - wanted) ? picture : best)))];
  log(`  end of the round: ${taken.length} pictures taken; kept at ${chosen.map((picture) => (picture === undefined ? '?' : `${picture.at - (stoppedAt ?? 0)} ms`)).join(', ')} from the stop`);
  const board = await context.newPage();
  const sheet = (await board.evaluate(
    async ({ pictures, columns }) => {
      const images = await Promise.all(
        pictures.map(async (source) => {
          const image = new Image();
          image.src = source;
          await image.decode();
          return image;
        }),
      );
      const [one] = images;
      if (one === undefined) return '';
      const scale = Math.min(1, 640 / one.naturalWidth);
      const w = Math.round(one.naturalWidth * scale);
      const h = Math.round(one.naturalHeight * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w * columns;
      canvas.height = h * Math.ceil(images.length / columns);
      const ctx = canvas.getContext('2d');
      if (ctx === null) return '';
      ctx.imageSmoothingQuality = 'high';
      images.forEach((image, index) => ctx.drawImage(image, (index % columns) * w, Math.floor(index / columns) * h, w, h));
      return canvas.toDataURL('image/jpeg', 0.88);
    },
    { pictures: chosen.map((picture) => `data:image/jpeg;base64,${picture?.jpeg.toString('base64') ?? ''}`), columns: mobile ? 4 : 3 },
  )) as string;
  await board.close();
  const file = `fin-de-manche-12-images${label === 'bureau' ? '' : `-${label}`}${suffix}.jpg`;
  writeFileSync(path.join(out, file), Buffer.from(sheet.slice(sheet.indexOf(',') + 1), 'base64'));
  log(`  saved docs/${file}`);
}

/**
 * The end of a round that stops at once (1,00x), in both viewports: start the scripted server
 * with SCRIPTED_FORCED_CRASH_POINTS=100,100,100,100 and run with SCENE_END=1.
 */
async function endAtOnce(label: string, viewport: { width: number; height: number }, mobile: boolean): Promise<void> {
  log(`\n== fin à 1,00x ${label} (${viewport.width} x ${viewport.height}) ==`);
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, locale: 'fr-FR' });
  await context.addInitScript(() => window.localStorage.setItem('cavale.quality', 'full'));
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  await page.goto(url);
  await phase(page, 'BETTING', 120_000);
  await page.waitForTimeout(1_200);
  await endBoard(page, context, label, mobile, '-1x', null);
  if (consoleErrors.length > 0) throw new Error(`console errors: ${consoleErrors.join(' | ')}`);
  await browser.close();
}

/**
 * The chase at each tier of menace (below 2x, between 2x and 10x, beyond 10x, beyond 100x) and
 * its end, on one long race, in both viewports: start the scripted server with
 * SCRIPTED_FORCED_CRASH_POINTS=12000,12000,12000,12000 and run with SCENE_TIERS=1.
 */
async function tiers(label: string, viewport: { width: number; height: number }, mobile: boolean): Promise<void> {
  log(`\n== poursuite ${label} (${viewport.width} x ${viewport.height}) ==`);
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, locale: 'fr-FR' });
  await context.addInitScript(() => window.localStorage.setItem('cavale.quality', 'full'));
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  const shot = async (name: string): Promise<void> => {
    await page.screenshot({ path: path.join(out, `poursuite-${label}-${name}.jpg`), type: 'jpeg', quality: 88 });
    log(`  saved docs/poursuite-${label}-${name}.jpg at ${(await page.textContent('[data-role="multiplier"]')) ?? '-'}`);
  };
  await page.goto(url);
  // A whole betting window, then the race from its start.
  await phase(page, 'RUNNING', 120_000);
  await phase(page, 'BETTING', 120_000);
  await page.waitForTimeout(1_500);
  await shot('1-attente');
  await phase(page, 'RUNNING', 30_000);
  await page.waitForTimeout(450);
  await shot('1b-depart');
  let waited = 450;
  for (const [name, atMs] of [['2-sous-2x', 4_300], ['3-entre-2x-et-10x', 21_000], ['4-au-dela-de-10x', 46_000], ['5-au-dela-de-100x', 78_300]] as const) {
    await page.waitForTimeout(atMs - waited);
    waited = atMs;
    await shot(name);
    // The multiplier stays readable at every tier: large, and in the scene.
    const size = await page.evaluate(() => {
      const node = document.querySelector<HTMLElement>('[data-role="multiplier"]');
      const stage = document.querySelector<HTMLElement>('[data-role="stage"]');
      if (node === null || stage === null) return null;
      const box = node.getBoundingClientRect();
      const frame = stage.getBoundingClientRect();
      return { height: box.height, inside: box.left >= frame.left && box.right <= frame.right && box.top >= frame.top && box.bottom <= frame.bottom };
    });
    if (size === null || size.height < 40 || !size.inside) throw new Error(`multiplier not readable at ${name}: ${JSON.stringify(size)}`);
  }
  await endBoard(page, context, label, mobile, '', shot);
  for (const problem of await overlaps(page)) throw new Error(`layout: ${problem}`);
  if (consoleErrors.length > 0) throw new Error(`console errors: ${consoleErrors.join(' | ')}`);
  await browser.close();
}

if (process.env['SCENE_END'] === '1') {
  const only = process.env['SCENE_VIEWPORT'];
  if (only === undefined || only === 'bureau') await endAtOnce('bureau', { width: 1280, height: 800 }, false);
  if (only === undefined || only === 'mobile-360') await endAtOnce('mobile-360', { width: 360, height: 740 }, true);
} else if (process.env['SCENE_TIERS'] === '1') {
  // SCENE_VIEWPORT=bureau or mobile-360 takes one of the two again, without the other.
  const only = process.env['SCENE_VIEWPORT'];
  if (only === undefined || only === 'bureau') await tiers('bureau', { width: 1280, height: 800 }, false);
  if (only === undefined || only === 'mobile-360') await tiers('mobile-360', { width: 360, height: 740 }, true);
} else {
  // SCENE_VIEWPORT works here too: one of the two runs, without the other.
  const only = process.env['SCENE_VIEWPORT'];
  if (only === undefined || only === 'bureau') await play('bureau', { width: 1280, height: 800 }, false);
  if (only === undefined || only === 'mobile-360') await play('mobile-360', { width: 360, height: 740 }, true);
  log('\nAll visual checks passed.');
}
process.exit(0);
