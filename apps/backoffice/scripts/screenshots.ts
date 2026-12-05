import { mkdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';

/**
 * Visual check of the back-office (J6-I1) against the double of the API: signs in as several
 * accounts in a headless Chromium, at 1440x900 and 390x844, and saves a picture of each state in
 * `docs/`. Checks on the way: no page wider than the screen, no console error, no request to
 * another origin, the menus of each account, the refusal of a screen opened without the right.
 *
 * Needs the application served (`npm run dev -w @shivala/backoffice`, port 5473) and Chrome:
 * CHROME_PATH, default /usr/bin/google-chrome.
 */
const base = process.env['BO_URL'] ?? 'http://127.0.0.1:5473/';
const out = path.resolve(import.meta.dirname, '..', 'docs');
const executablePath = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
mkdirSync(out, { recursive: true });

const PASSWORD = 'correct horse battery';
const CODE = '492817';
const VIEWPORTS = [
  { name: 'bureau', width: 1440, height: 900 },
  { name: 'telephone', width: 390, height: 844 },
] as const;

const problems: string[] = [];
const log = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

async function newPage(browser: Browser, viewport: (typeof VIEWPORTS)[number]): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1, locale: 'fr-FR' });
  const page = await context.newPage();
  const origin = new URL(base).origin;
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`${viewport.name}: console error ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`${viewport.name}: page error ${error.message}`));
  page.on('request', (request) => {
    if (!request.url().startsWith(origin) && !request.url().startsWith('data:')) problems.push(`${viewport.name}: request to another origin ${request.url()}`);
  });
  return page;
}

async function checkWidth(page: Page, what: string): Promise<void> {
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  if (scroll > inner) problems.push(`${what}: page wider than the screen (${scroll} > ${inner})`);
}

async function shot(page: Page, name: string, fullPage = false): Promise<void> {
  await checkWidth(page, name);
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage });
  log(`  picture docs/${name}.png`);
}

async function signIn(page: Page, email: string, search = '', hash = ''): Promise<void> {
  await page.goto(`${base}${search}${hash}`);
  await page.waitForSelector('#email');
  await page.fill('#email', email);
  await page.fill('#password', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForSelector('#code');
  await page.fill('#code', CODE);
  await page.click('button[type="submit"]');
  await page.waitForSelector('.shell');
}

async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() => document.querySelector('.main .loading') === null, undefined, { timeout: 10_000 });
}

/** Sign out: from the top bar on a desk, from the menu on a phone. */
async function signOut(page: Page): Promise<void> {
  if (!(await page.isVisible('.topbar .logout'))) {
    await page.click('.menu-toggle');
    await page.waitForSelector('#menu:not([hidden])');
  }
  await page.locator('button:visible', { hasText: 'Se déconnecter' }).first().click();
  await page.waitForSelector('#email');
}

async function menuIds(page: Page): Promise<string[]> {
  return page.$$eval('.nav-link', (links) => links.map((link) => (link.getAttribute('href') ?? '').replace('#/', '')));
}

const browser = await chromium.launch({ executablePath, headless: true });
try {
  for (const viewport of VIEWPORTS) {
    log(`${viewport.name} ${viewport.width}x${viewport.height}`);
    const page = await newPage(browser, viewport);

    // Sign-in, both steps, and a refused code.
    await page.goto(base);
    await page.waitForSelector('#email');
    await shot(page, `connexion-${viewport.name}`, viewport.name === 'telephone');
    const firstTab = await page.evaluate(() => document.activeElement?.id ?? '');
    if (firstTab !== 'email') problems.push(`${viewport.name}: focus not on the address field at start (${firstTab})`);
    await page.fill('#email', 'plateforme@plateforme.example');
    await page.fill('#password', PASSWORD);
    await page.keyboard.press('Enter');
    await page.waitForSelector('#code');
    await page.fill('#code', '000000');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.form-error');
    await shot(page, `connexion-code-refuse-${viewport.name}`);

    // Platform: dashboard of every operator, then the operators table.
    await page.fill('#code', CODE);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.shell');
    await settle(page);
    await page.waitForSelector('.card');
    await shot(page, `direct-plateforme-${viewport.name}`, true);
    const platformMenu = await menuIds(page);
    log(`  platform menu: ${platformMenu.length} screens`);

    await page.selectOption('#scope', 'demo-xof');
    await settle(page);
    const cards = await page.$$eval('.card h2', (titles) => titles.map((title) => title.textContent ?? ''));
    if (cards.length !== 1 || !cards[0]?.includes('XOF')) problems.push(`${viewport.name}: scope demo-xof shows ${JSON.stringify(cards)}`);
    await shot(page, `direct-demo-xof-${viewport.name}`, true);
    await page.selectOption('#scope', '');

    await page.goto(`${base}#/operateurs`);
    await settle(page);
    await page.waitForSelector('table');
    await shot(page, `operateurs-${viewport.name}`);

    await page.goto(`${base}#/synthese`);
    await settle(page);
    await shot(page, `ecran-prevu-${viewport.name}`);

    if (viewport.name === 'telephone') {
      await page.click('.menu-toggle');
      await page.waitForSelector('#menu:not([hidden])');
      await shot(page, `menu-${viewport.name}`);
      await page.keyboard.press('Escape');
      const hidden = await page.$eval('#menu', (menu) => (menu as HTMLElement).hidden);
      if (!hidden) problems.push('telephone: Escape does not close the menu');
    }

    // Keyboard: the skip link is the first focusable element and moves the focus to the content.
    await page.goto(`${base}#/direct`);
    await settle(page);
    const firstFocusable = await page.evaluate(() => document.querySelector('a[href], button, select, input, [tabindex]:not([tabindex="-1"])')?.className ?? '');
    if (firstFocusable !== 'skip-link') problems.push(`${viewport.name}: first focusable element is "${firstFocusable}", not the skip link`);
    await page.focus('.skip-link');
    const visible = await page.$eval('.skip-link', (link) => link.getBoundingClientRect().top >= 0);
    if (!visible) problems.push(`${viewport.name}: the focused skip link stays off screen`);
    await page.keyboard.press('Enter');
    const afterSkip = await page.evaluate(() => document.activeElement?.id ?? '');
    if (afterSkip !== 'contenu') problems.push(`${viewport.name}: the skip link leads to "${afterSkip}"`);
    // Tab from the content reaches the first control of the screen.
    await page.keyboard.press('Tab');
    const afterTab = await page.evaluate(() => document.activeElement?.textContent ?? '');
    if (afterTab !== 'Actualiser') problems.push(`${viewport.name}: Tab from the content goes to "${afterTab}"`);

    // An operator user: scope fixed, fewer menus, nothing of the other operator.
    await signOut(page);
    await signIn(page, 'admin@operateur.example');
    await settle(page);
    const fixed = await page.$eval('[data-role="scope"]', (node) => `${node.tagName} ${node.textContent ?? ''}`);
    if (!fixed.startsWith('SPAN') || !fixed.includes('EUR')) problems.push(`${viewport.name}: operator scope is "${fixed}"`);
    const operatorMenu = await menuIds(page);
    for (const hidden of ['consolide', 'taux']) if (operatorMenu.includes(hidden)) problems.push(`${viewport.name}: operator admin sees ${hidden}`);
    if ((await page.content()).includes('demo-xof')) problems.push(`${viewport.name}: an operator admin of demo-eur sees demo-xof`);
    await shot(page, `direct-operateur-${viewport.name}`, true);

    // Customer service: no reports; a report opened by its address is refused.
    await signOut(page);
    await signIn(page, 'support@operateur.example', '', '#/synthese');
    await settle(page);
    const supportMenu = await menuIds(page);
    if (supportMenu.some((id) => ['synthese', 'journees', 'exports', 'validations', 'audit'].includes(id))) problems.push(`${viewport.name}: customer service menu ${supportMenu.join(',')}`);
    const refused = await page.textContent('h1');
    if (refused !== 'Accès refusé') problems.push(`${viewport.name}: customer service on #/synthese sees "${refused ?? ''}"`);
    await shot(page, `acces-refuse-${viewport.name}`);

    // Empty and failing API.
    await signIn(page, 'plateforme@plateforme.example', '?doublure=vide');
    await settle(page);
    await page.waitForSelector('.state');
    await shot(page, `direct-vide-${viewport.name}`, true);
    await signIn(page, 'plateforme@plateforme.example', '?doublure=panne');
    await settle(page);
    await page.waitForSelector('.state-error');
    await shot(page, `direct-panne-${viewport.name}`);

    await page.context().close();
  }
} finally {
  await browser.close();
}

if (problems.length > 0) {
  for (const problem of problems) process.stderr.write(`PROBLEM ${problem}\n`);
  process.exit(1);
}
log('ok: no problem found');
