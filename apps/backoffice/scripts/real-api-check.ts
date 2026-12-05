import { createHmac } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';

/**
 * Check of the back-office against the REAL API (J6-I2 to J6-I6): the page served by Vite with
 * `/bo/v1` proxied to `services/backoffice-api`, the demonstration accounts of the API
 * (`npm run demo -w @shivala/backoffice-api`). Signs in, opens every screen, pauses and resumes
 * the room, proposes a change that a SECOND account approves, at 1440x900 and 390x844, and saves
 * the pictures in `docs/` (`api-*.png`). Checks on the way: no page wider than the screen, no
 * console error, no request to another origin.
 *
 * Needs: the page (BO_URL, default http://127.0.0.1:5473/) and its API running, Chrome
 * (CHROME_PATH, default /usr/bin/google-chrome). DEVELOPMENT ONLY: the TOTP secret below is the
 * PUBLIC secret of the demonstration accounts (services/backoffice-api/README.md).
 */
const base = process.env['BO_URL'] ?? 'http://127.0.0.1:5473/';
const out = path.resolve(import.meta.dirname, '..', 'docs');
const executablePath = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
const only = process.env['ONLY'] ?? '';
mkdirSync(out, { recursive: true });

const PASSWORD = 'demo-backoffice-2026';
const DEMO_TOTP_SECRET = 'SHIVALADEMOBACKOFFICEDEVONLY2345';
const VIEWPORTS = { bureau: { width: 1440, height: 900 }, telephone: { width: 390, height: 844 } } as const;
type ViewportName = keyof typeof VIEWPORTS;

const problems: string[] = [];
const log = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

function base32(text: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of text) bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** RFC 6238 (SHA-1, 30 s, 6 digits): the code of the demonstration accounts at step `step`. */
function totp(step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', base32(DEMO_TOTP_SECRET)).update(counter).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const value = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(value).padStart(6, '0');
}

/** A code never used yet by this account (a code serves once per account and per step). */
const usedSteps = new Map<string, number>();
async function freshCode(account: string): Promise<string> {
  for (;;) {
    const step = Math.floor(Date.now() / 30_000);
    if ((usedSteps.get(account) ?? -1) < step) {
      usedSteps.set(account, step);
      return totp(step);
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

async function newPage(browser: Browser, viewport: ViewportName): Promise<Page> {
  const context = await browser.newContext({ viewport: VIEWPORTS[viewport], deviceScaleFactor: 1, locale: 'fr-FR', timezoneId: 'Africa/Abidjan' });
  const page = await context.newPage();
  const origin = new URL(base).origin;
  page.on('console', (message) => {
    if (message.type() === 'error' && !/status of 4\d\d|status of 503/.test(message.text())) problems.push(`${viewport}: console error ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`${viewport}: page error ${error.message}`));
  page.on('request', (request) => {
    if (!request.url().startsWith(origin) && !request.url().startsWith('data:')) problems.push(`${viewport}: request to another origin ${request.url()}`);
  });
  return page;
}

async function shot(page: Page, name: string, fullPage = false): Promise<void> {
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  if (scroll > inner) problems.push(`${name}: page wider than the screen (${scroll} > ${inner})`);
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage });
  log(`  picture docs/${name}.png`);
}

async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() => document.querySelector('.main .loading') === null, undefined, { timeout: 15_000 });
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto(base);
  await page.waitForSelector('#email');
  if ((await page.locator('.double-banner').count()) > 0) throw new Error('the page runs against the double, not the API');
  await page.fill('#email', email);
  await page.fill('#password', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForSelector('#code');
  await page.fill('#code', await freshCode(email));
  await page.click('button[type="submit"]');
  await page.waitForSelector('.shell', { timeout: 15_000 });
}

async function open(page: Page, hash: string): Promise<void> {
  await page.evaluate((target) => {
    window.location.hash = target;
  }, hash);
  await page.waitForTimeout(300);
  await settle(page);
}

/** Fills and confirms the dialog open on the page; `code` when the second factor is asked again. */
async function confirmDialog(page: Page, values: Readonly<Record<string, string>>, account: string | null = null): Promise<void> {
  await page.waitForSelector('dialog[open]');
  for (const [name, value] of Object.entries(values)) {
    const field = page.locator(`dialog[open] [name="${name}"]`);
    if ((await field.evaluate((node) => node.tagName)) === 'SELECT') await field.selectOption(value);
    else await field.fill(value);
  }
  if (account !== null && (await page.locator('dialog[open] #dialog-code').isVisible())) await page.fill('dialog[open] #dialog-code', await freshCode(account));
  await page.click('dialog[open] button[type="submit"]');
}

const SA1 = 'superadmin@demo.shivala.invalid';
const SA2 = 'superadmin2@demo.shivala.invalid';
const XOF_ADMIN = 'admin.xof@demo.shivala.invalid';

async function tour(browser: Browser, viewport: ViewportName): Promise<void> {
  const page = await newPage(browser, viewport);
  await signIn(page, SA1);
  for (const [hash, name] of [
    ['#/direct', 'direct'],
    ['#/manche', 'manche'],
    ['#/manches', 'manches'],
    ['#/etat-du-jeu', 'etat-du-jeu'],
    ['#/reglages?portee=demo-xof', 'reglages'],
    ['#/validations', 'validations'],
    ['#/reglages-historique', 'reglages-historique'],
    ['#/synthese', 'synthese'],
    ['#/journees', 'journees'],
    ['#/paiements', 'paiements'],
    ['#/exports', 'exports'],
    ['#/consolide', 'consolide'],
    ['#/taux', 'taux'],
    ['#/joueurs?critere=joueur&valeur=sim-jon-do', 'joueurs'],
    ['#/joueur?operateur=demo-xof&joueur=sim-jon-do', 'joueur'],
    ['#/gains-a-verser', 'gains-a-verser'],
    ['#/operateurs', 'operateurs'],
    ['#/operateur?operateur=demo-eur', 'operateur'],
    ['#/utilisateurs', 'utilisateurs'],
    ['#/audit', 'audit'],
  ] as const) {
    if (only !== '' && !only.split(',').includes(name)) continue;
    await open(page, hash);
    if (hash === '#/direct') await page.waitForSelector('.live-status.is-live', { timeout: 10_000 }).catch(() => problems.push(`${viewport}: the live stream did not start`));
    if (hash === '#/manche') await page.waitForSelector('.main table', { timeout: 15_000 }).catch(() => log('  (no bet in the round shown)'));
    await shot(page, `api-${name}-${viewport}`, viewport === 'bureau');
    if (hash === '#/manches' && (await page.locator('.main a', { hasText: 'Vérifier' }).count()) > 0) {
      await page.locator('.main a', { hasText: 'Vérifier' }).first().click();
      await page.waitForSelector('[data-role="verdict"]', { timeout: 15_000 });
      log(`  verdict: ${(await page.textContent('[data-role="verdict"]')) ?? ''}`);
      await shot(page, `api-verification-${viewport}`, viewport === 'bureau');
    }
  }
  await page.context().close();
}

/** Pause, then resume, of the room, through the screen A4, as the first super-administrator. */
async function pauseAndResume(browser: Browser): Promise<void> {
  const page = await newPage(browser, 'bureau');
  await signIn(page, SA1);
  await open(page, '#/etat-du-jeu');
  const before = await page.textContent('[data-role="room-state"]');
  log(`  room before: ${before ?? ''}`);
  await page.click('[data-role="room-action"]');
  await confirmDialog(page, { reason: 'Vérification J6-I2 : pause de la salle' });
  await page.waitForFunction(() => /Pause|pause/.test(document.querySelector('[data-role="room-state"]')?.textContent ?? ''), undefined, { timeout: 10_000 });
  log(`  room after pause: ${(await page.textContent('[data-role="room-state"]')) ?? ''}`);
  await shot(page, 'api-pause-demandee-bureau');
  // Wait for the engine to finish its round (PAUSED), when an engine of the room runs.
  await page.waitForFunction(() => (document.querySelector('[data-role="room-state"]')?.textContent ?? '') === 'Salle en pause', undefined, { timeout: Number(process.env['PAUSE_WAIT_MS'] ?? '20000') }).catch(() => log('  (no PAUSED: no engine of the room answered)'));
  log(`  room later: ${(await page.textContent('[data-role="room-state"]')) ?? ''}`);
  await shot(page, 'api-pause-bureau');
  await open(page, '#/direct');
  await page.waitForTimeout(1_500);
  await shot(page, 'api-direct-pause-bureau');
  await open(page, '#/etat-du-jeu');
  await page.click('[data-role="room-action"]');
  await confirmDialog(page, { reason: 'Vérification J6-I2 : reprise' });
  await page.waitForFunction(() => (document.querySelector('[data-role="room-state"]')?.textContent ?? '') === 'Salle ouverte', undefined, { timeout: 10_000 });
  log(`  room after resume: ${(await page.textContent('[data-role="room-state"]')) ?? ''}`);
  await shot(page, 'api-reprise-bureau');
  await page.context().close();
}

/** A request at two people: proposed by one super-administrator, approved by the other. */
async function fourEyes(browser: Browser): Promise<void> {
  const first = await newPage(browser, 'bureau');
  await signIn(first, SA1);
  await open(first, '#/reglages?portee=demo-xof');
  await first.click('text=Proposer des plages autorisées');
  await confirmDialog(first, { 'maxBet.max': '2 000 000', reason: 'Vérification J6-I3 : plage de mise maximale élargie' });
  await first.waitForSelector('.request', { timeout: 10_000 });
  await settle(first);
  await shot(first, 'api-demande-auteur-bureau', true);
  const own = first.locator('.request').first();
  if ((await own.locator('button', { hasText: 'Valider' }).count()) > 0) problems.push('the author sees « Valider » on their own request');
  // A setting proposed too: its approval waits for the bets service (503, « bientôt disponible »).
  await open(first, '#/reglages?portee=demo-xof');
  await first.click('text=Proposer un changement');
  await confirmDialog(first, { key: 'maxBet', value: '150000', reason: 'Vérification J6-I3 : mise maximale' });
  await first.waitForSelector('.request');

  const second = await newPage(browser, 'bureau');
  await signIn(second, SA2);
  await open(second, '#/validations');
  await shot(second, 'api-validations-second-bureau', true);
  const ranges = second.locator('.request', { hasText: 'Plages autorisées' }).first();
  await ranges.locator('button', { hasText: 'Valider' }).click();
  await confirmDialog(second, {}, SA2);
  await second.waitForFunction(() => !document.querySelector('dialog[open]'), undefined, { timeout: 15_000 });
  await settle(second);
  const setting = second.locator('.request', { hasText: 'Mise maximale de' }).first();
  await setting.locator('button', { hasText: 'Valider' }).click();
  await confirmDialog(second, {}, SA2);
  await second.waitForSelector('dialog[open] .form-error:not([hidden])', { timeout: 15_000 });
  log(`  approval of a setting: ${(await second.textContent('dialog[open] .form-error')) ?? ''}`);
  await shot(second, 'api-validation-reglage-bientot-bureau');
  await second.click('dialog[open] button:has-text("Annuler")');
  await open(second, '#/reglages-historique');
  await shot(second, 'api-historique-apres-validation-bureau', true);
  await open(second, '#/reglages?portee=demo-xof');
  await shot(second, 'api-plages-validees-bureau', true);
  await second.context().close();
  await first.context().close();
}

/** Block of a player by one person; unblock proposed by the same, approved by ANOTHER (J6-I5). */
async function blockAndUnblock(browser: Browser): Promise<void> {
  const sheet = '#/joueur?operateur=demo-xof&joueur=sim-jon-do';
  const first = await newPage(browser, 'bureau');
  await signIn(first, SA1);
  await open(first, sheet);
  await first.click('button:has-text("Bloquer au jeu")');
  await confirmDialog(first, { reason: 'Vérification J6-I5 : blocage au jeu' });
  await first.waitForFunction(() => document.querySelector('[data-role="block-state"]')?.textContent === 'Bloqué au jeu', undefined, { timeout: 10_000 });
  log(`  player: ${(await first.textContent('[data-role="block-state"]')) ?? ''}`);
  await first.click('button:has-text("Demander le déblocage")');
  await confirmDialog(first, { reason: 'Vérification J6-I5 : déblocage à deux' });
  await first.waitForFunction(() => !document.querySelector('dialog[open]'), undefined, { timeout: 10_000 });
  await shot(first, 'api-joueur-bloque-bureau');

  const second = await newPage(browser, 'bureau');
  await signIn(second, SA2);
  await open(second, '#/validations');
  await second.locator('.request', { hasText: 'Débloquer au jeu' }).first().locator('button', { hasText: 'Valider' }).click();
  await confirmDialog(second, {}, SA2);
  await second.waitForFunction(() => !document.querySelector('dialog[open]'), undefined, { timeout: 15_000 });
  await second.context().close();

  await open(first, '#/direct');
  await open(first, sheet);
  log(`  player after the approval by another person: ${(await first.textContent('[data-role="block-state"]')) ?? ''}`);
  await shot(first, 'api-joueur-debloque-bureau');
  await first.context().close();
}

/** An operator's administrator: one operator only, no platform screen. */
async function operatorUser(browser: Browser, viewport: ViewportName): Promise<void> {
  const page = await newPage(browser, viewport);
  await signIn(page, XOF_ADMIN);
  await open(page, '#/direct');
  await page.waitForTimeout(1_500);
  await shot(page, `api-operateur-direct-${viewport}`, viewport === 'bureau');
  await open(page, '#/validations');
  await shot(page, `api-operateur-validations-${viewport}`, viewport === 'bureau');
  await page.context().close();
}

async function main(): Promise<void> {
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const steps = (process.env['STEPS'] ?? 'tour,operator,foureyes,player,pause').split(',');
    if (steps.includes('tour')) for (const viewport of ['bureau', 'telephone'] as const) await tour(browser, viewport);
    if (steps.includes('operator')) for (const viewport of ['bureau', 'telephone'] as const) await operatorUser(browser, viewport);
    if (steps.includes('pause')) await pauseAndResume(browser);
    if (steps.includes('foureyes')) await fourEyes(browser);
    if (steps.includes('player')) await blockAndUnblock(browser);
  } finally {
    await browser.close();
  }
  if (problems.length > 0) {
    log(`PROBLEMS (${problems.length}):`);
    for (const problem of problems) log(`  - ${problem}`);
    process.exitCode = 1;
  } else log('No problem found.');
}

void main();
