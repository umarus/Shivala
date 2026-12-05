import { createHmac } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';

/**
 * Enrolment of a new user against the REAL API (D-120), end to end, in Chromium: a
 * super-administrator creates a user and invites him (link shown once); the person opens the
 * link in another browser, chooses a password, reads the secret shown by the page, types a WRONG
 * code then the right one (computed here from the secret read on the screen, RFC 6238), keeps
 * the ten backup codes (downloaded file read back), and signs in with the new password and a
 * code. Then: the same link is refused, and a second invitation ends locked after five wrong
 * codes. Pictures in `docs/enrolement-*.png`; the QR code picture is also written apart
 * (`ENROLMENT_QR_OUT`) to be decoded by another reader.
 *
 * Needs the page (BO_URL, default http://127.0.0.1:5473/) and its API (`npm run dev:full`), and
 * Chrome (CHROME_PATH). DEVELOPMENT ONLY: the TOTP secret of the super-administrator is the
 * PUBLIC secret of the demonstration accounts (services/backoffice-api/README.md).
 */
const base = process.env['BO_URL'] ?? 'http://127.0.0.1:5473/';
const origin = new URL(base).origin;
const out = path.resolve(import.meta.dirname, '..', 'docs');
const qrOut = process.env['ENROLMENT_QR_OUT'] ?? '';
const executablePath = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
mkdirSync(out, { recursive: true });

const ADMIN = 'superadmin@demo.shivala.invalid';
const ADMIN_PASSWORD = 'demo-backoffice-2026';
const DEMO_TOTP_SECRET = 'SHIVALADEMOBACKOFFICEDEVONLY2345';
const NEW_PASSWORD = 'une phrase de passe pour la vérification';
const VIEWPORTS = { bureau: { width: 1440, height: 900 }, telephone: { width: 390, height: 844 } } as const;

const problems: string[] = [];
const log = (text: string): void => void process.stdout.write(`${text}\n`);
const check = (ok: boolean, what: string): void => {
  log(`  ${ok ? 'oui' : 'NON'} — ${what}`);
  if (!ok) problems.push(what);
};

function base32(text: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of text.replace(/\s+/g, '')) bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** RFC 6238 (SHA-1, 30 s, 6 digits) of `secret` at step `step`. */
function totp(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', base32(secret)).update(counter).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** A code of `secret` never used yet by this account (one code per account and per step). */
const usedSteps = new Map<string, number>();
async function freshCode(account: string, secret: string): Promise<string> {
  for (;;) {
    const step = Math.floor(Date.now() / 30_000);
    // Not in the last 3 s of a step: the code must still be valid when it arrives.
    if ((usedSteps.get(account) ?? -1) < step && Date.now() % 30_000 < 27_000) {
      usedSteps.set(account, step);
      return totp(secret, step);
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

async function newPage(browser: Browser, viewport: keyof typeof VIEWPORTS, label: string, requests: string[] = []): Promise<Page> {
  const context = await browser.newContext({ viewport: VIEWPORTS[viewport], deviceScaleFactor: 1, locale: 'fr-FR', timezoneId: 'Africa/Abidjan', acceptDownloads: true });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error' && !/status of 4\d\d/.test(message.text())) problems.push(`${label}: console error ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`${label}: page error ${error.message}`));
  page.on('request', (request) => {
    requests.push(request.url());
    if (!request.url().startsWith(origin) && !request.url().startsWith('data:') && !request.url().startsWith('blob:')) problems.push(`${label}: request to another origin ${request.url()}`);
  });
  return page;
}

async function shot(page: Page, name: string, fullPage = true): Promise<string> {
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  if (scroll > inner) problems.push(`${name}: page wider than the screen (${scroll} > ${inner})`);
  const file = path.join(out, `${name}.png`);
  await page.screenshot({ path: file, fullPage });
  log(`  image docs/${name}.png`);
  return file;
}

async function signIn(page: Page, email: string, password: string, secret: string): Promise<void> {
  await page.goto(base);
  await page.waitForSelector('#email');
  if ((await page.locator('.double-banner').count()) > 0) throw new Error('the page runs against the double, not the API');
  await page.fill('#email', email);
  await page.fill('#password', password);
  await page.click('button[type="submit"]');
  await page.waitForSelector('#code');
  await page.fill('#code', await freshCode(email, secret));
  await page.click('button[type="submit"]');
  await page.waitForSelector('.shell', { timeout: 15_000 });
}

async function confirmDialog(page: Page, values: Readonly<Record<string, string>>): Promise<void> {
  await page.waitForSelector('dialog[open]');
  for (const [name, value] of Object.entries(values)) {
    const field = page.locator(`dialog[open] [name="${name}"]`);
    if ((await field.evaluate((node) => node.tagName)) === 'SELECT') await field.selectOption(value);
    else await field.fill(value);
  }
  if (await page.locator('dialog[open] #dialog-code').isVisible()) await page.fill('dialog[open] #dialog-code', await freshCode(ADMIN, DEMO_TOTP_SECRET));
  await page.click('dialog[open] button[type="submit"]');
}

/** As the super-administrator: creates a user of `demo-xof` and invites him; returns the link. */
async function createAndInvite(admin: Page, email: string, displayName: string, pictures: boolean): Promise<string> {
  await admin.evaluate(() => {
    window.location.hash = '#/utilisateurs';
  });
  await admin.waitForSelector('.main table');
  await admin.click('button:has-text("Créer un utilisateur")');
  await confirmDialog(admin, { email, displayName, scope: 'demo-xof', role: 'CUSTOMER_SERVICE' });
  await admin.waitForSelector('[data-role="invite-created"]', { timeout: 15_000 });
  if (pictures) await shot(admin, 'enrolement-0-utilisateur-cree-bureau', false);
  await admin.click('[data-role="invite-created"]');
  await confirmDialog(admin, {});
  await admin.waitForSelector('[data-role="invitation-link"]', { timeout: 15_000 });
  const link = await admin.inputValue('[data-role="invitation-link"]');
  if (pictures) {
    await admin.click('[data-role="copy-invitation"]');
    await admin.waitForFunction(() => /copié/.test(document.querySelector('[data-role="invitation"] .copy-status')?.textContent ?? ''));
    const copied = await admin.evaluate(() => navigator.clipboard.readText());
    check(copied === link, '« Copier le lien » met le lien dans le presse-papiers');
    await shot(admin, 'enrolement-1-lien-bureau', false);
  }
  check(new RegExp(`^${origin}/enrolement#invitation=[A-Za-z0-9_-]{43}$`).test(link), `lien d’invitation de la forme ${origin}/enrolement#invitation=<43 caractères>`);
  return link;
}

async function main(): Promise<void> {
  const browser = await chromium.launch({ executablePath, headless: true });
  const stamp = Date.now().toString(36);
  const email = `enrole.${stamp}@demo.shivala.invalid`;
  try {
    log('1. Administration : création et invitation');
    const admin = await newPage(browser, 'bureau', 'admin');
    await signIn(admin, ADMIN, ADMIN_PASSWORD, DEMO_TOTP_SECRET);
    const link = await createAndInvite(admin, email, 'Agent enrôlé (vérification)', true);
    const token = link.split('#invitation=')[1] ?? '';

    log('2. Page publique, sur un autre navigateur (téléphone 390×844)');
    const requests: string[] = [];
    const person = await newPage(browser, 'telephone', 'person', requests);
    await person.goto(link);
    await person.waitForSelector('#new-password');
    check(!person.url().includes('#') && !person.url().includes(token), `jeton effacé de la barre d’adresse (${person.url()})`);
    await shot(person, 'enrolement-2-mot-de-passe-telephone');
    await person.fill('#new-password', NEW_PASSWORD);
    await person.fill('#new-password-again', NEW_PASSWORD);
    await person.click('[data-role="enrol-password-submit"]');
    await person.waitForSelector('[data-role="qr"]', { timeout: 15_000 });
    await person.click('.secret-manual summary');
    const shownSecret = ((await person.textContent('[data-role="totp-secret"]')) ?? '').replace(/\s+/g, '');
    check(/^[A-Z2-7]{32}$/.test(shownSecret), 'secret affiché : 32 caractères base32');
    const qrFile = await shot(person, 'enrolement-3-qr-telephone');
    if (qrOut !== '') {
      const box = await person.locator('[data-role="qr"]').boundingBox();
      if (box !== null) await person.screenshot({ path: qrOut, clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 } });
      writeFileSync(`${qrOut}.secret`, shownSecret);
    }
    log(`  (QR code dans ${qrFile})`);

    await person.fill('#totp-code', '000000');
    await person.click('[data-role="enrol-code-submit"]');
    await person.waitForSelector('#enrol-error', { timeout: 15_000 });
    log(`  code faux : ${(await person.textContent('#enrol-error')) ?? ''}`);
    await shot(person, 'enrolement-4-code-refuse-telephone');

    await person.fill('#totp-code', await freshCode(email, shownSecret));
    await person.click('[data-role="enrol-code-submit"]');
    await person.waitForSelector('[data-role="backup-codes"]', { timeout: 15_000 });
    const codes = await person.locator('[data-role="backup-codes"] code').allTextContents();
    check(codes.length === 10 && codes.every((code) => /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)), `dix codes de secours affichés (${codes.join(' ')})`);
    await shot(person, 'enrolement-5-codes-de-secours-telephone');
    const download = person.waitForEvent('download');
    await person.click('button:has-text("Télécharger")');
    const file = await download;
    const saved = path.join(process.env['TMPDIR'] ?? '/tmp', `enrolement-${stamp}.txt`);
    await file.saveAs(saved);
    const text = readFileSync(saved, 'utf8');
    check(file.suggestedFilename() === 'codes-de-secours-back-office.txt' && codes.every((code) => text.includes(code)) && text.includes(email), `fichier téléchargé « ${file.suggestedFilename()} » : les dix codes et le compte`);
    await person.click('[data-role="enrol-to-login"]', { force: true });
    check(new URL(person.url()).pathname.startsWith('/enrolement'), '« Aller à la connexion » attend la case cochée');
    await person.check('#codes-kept');
    await person.click('[data-role="enrol-to-login"]');
    await person.waitForSelector('#email');
    check(requests.every((url) => !url.includes(token)), 'le jeton n’apparaît dans aucune adresse demandée');

    log('3. Connexion du nouvel utilisateur (mot de passe choisi, code de l’application)');
    await signIn(person, email, NEW_PASSWORD, shownSecret);
    const who = (await person.textContent('.user-name')) ?? '';
    check(who.includes('Agent enrôlé'), `connecté : ${who}`);
    await shot(person, 'enrolement-6-connecte-telephone', false);

    log('4. Le même lien, de nouveau');
    const again = await newPage(browser, 'telephone', 'again');
    await again.goto(link);
    await again.waitForSelector('#new-password');
    await again.fill('#new-password', NEW_PASSWORD);
    await again.fill('#new-password-again', NEW_PASSWORD);
    await again.click('[data-role="enrol-password-submit"]');
    await again.waitForSelector('h1:has-text("plus valable")', { timeout: 15_000 });
    check(true, 'lien déjà utilisé : « Ce lien d’invitation n’est plus valable »');
    await shot(again, 'enrolement-7-lien-deja-utilise-telephone');

    log('5. Liste des utilisateurs : enrôlé, plus d’invitation possible');
    await admin.evaluate(() => {
      window.location.hash = '#/direct';
    });
    await admin.waitForTimeout(500);
    await admin.evaluate(() => {
      window.location.hash = '#/utilisateurs';
    });
    await admin.waitForSelector('.main table');
    const row = admin.locator('.main tr', { hasText: email });
    const rowText = (await row.textContent()) ?? '';
    check(rowText.includes('Enrôlé') && (await row.locator('[data-role="invite"]').count()) === 0, 'la ligne du nouvel utilisateur dit « Enrôlé », sans « Inviter »');
    await shot(admin, 'enrolement-8-utilisateurs-bureau');

    log('6. Une seconde invitation, cinq codes faux');
    const other = `verrou.${stamp}@demo.shivala.invalid`;
    const second = await createAndInvite(admin, other, 'Agent verrouillé (vérification)', false);
    const locked = await newPage(browser, 'telephone', 'locked');
    await locked.goto(second);
    await locked.fill('#new-password', NEW_PASSWORD);
    await locked.fill('#new-password-again', NEW_PASSWORD);
    await locked.click('[data-role="enrol-password-submit"]');
    await locked.waitForSelector('#totp-code', { timeout: 15_000 });
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      if ((await locked.locator('#totp-code').count()) === 0) break;
      await locked.fill('#totp-code', '000000');
      const answer = locked.waitForResponse((response) => response.url().endsWith('/bo/v1/auth/enrollment/confirm'));
      await locked.click('[data-role="enrol-code-submit"]');
      log(`  code faux n° ${attempt} : ${(await answer).status()}`);
      await locked.waitForTimeout(200);
    }
    const lockedTitle = (await locked.textContent('h1')) ?? '';
    check(lockedTitle === 'Compte verrouillé', `après cinq codes faux : « ${lockedTitle} »`);
    await shot(locked, 'enrolement-9-compte-verrouille-telephone');

    log('7. Le lien sans jeton');
    const bare = await newPage(browser, 'telephone', 'bare');
    await bare.goto(`${origin}/enrolement`);
    await bare.waitForSelector('h1');
    check(((await bare.textContent('h1')) ?? '') === 'Lien d’invitation incomplet', 'sans jeton : « Lien d’invitation incomplet »');
  } finally {
    await browser.close();
  }
  log(problems.length === 0 ? 'Aucun problème.' : `PROBLÈMES (${problems.length}) :\n- ${problems.join('\n- ')}`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}

await main();
