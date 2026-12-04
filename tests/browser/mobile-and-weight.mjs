// J4-S1 (tester), sections 4 and 5 — PHONE, WEIGHT, COST OF A PICTURE, ORIGINALITY, against `npm run play`.
//
//   npm run play                                     (in another terminal; wait for "Le jeu est prêt")
//   node tests/browser/mobile-and-weight.mjs         (GAME_URL, WALLET_BASE_URL, CHROME, OUT)
//
// Measures and checks, on the page the product owner opens (served by the development server of
// `npm run play`) and on the production build of the client (`vite preview`, started here on
// PREVIEW_PORT with the same targets): the 360 x 740 touch layout (everything reachable, nothing
// cut, touch targets), a round played by taps, the light mode, the bytes of a first opening,
// the time to a playable screen (also under a slow 3G profile), the cost of a picture and the
// memory, and what a screenshot of the race contains (red, rays). Screenshots go to OUT.
// One line per check, a JSON summary; exit code 1 when a check fails. Not part of `npm test`.
/* global process, console, setTimeout, document, window, performance, requestAnimationFrame, HTMLElement, HTMLInputElement, getComputedStyle, navigator, Image, fetch */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const URL_GAME = process.env.GAME_URL ?? 'http://127.0.0.1:5273/';
const PREVIEW_PORT = Number(process.env.PREVIEW_PORT ?? 5375);
const OUT = process.env.OUT ?? '/tmp/shivala-j4-s1-shots';
mkdirSync(OUT, { recursive: true });
const checks = [];
const facts = {};
const check = (name, ok, detail = '') => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail === '' ? '' : ` — ${detail}`}`);
};
const fact = (key, value) => {
  facts[key] = value;
  console.log(`     ${key}: ${JSON.stringify(value)}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const walletBalance = () =>
  JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'services/wallet-connector/dist/simulated/balance-cli.js')], { env: { ...process.env, NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated' }, encoding: 'utf8' })).balance;
const digits = (text) => Number(String(text).replace(/\D/g, ''));

const mark = `--shivala-tester=${String(process.pid)}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', mark] });
const gpu = await (async () => {
  const page = await browser.newPage();
  const info = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return { renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl ? 'webgl, renderer hidden' : 'no webgl', cores: navigator.hardwareConcurrency, ua: navigator.userAgent };
  });
  await page.close();
  return info;
})();
fact('browser', gpu);

/** A fresh context (empty cache), every response counted with its body size. */
async function openGame(url, { viewport = { width: 1280, height: 800 }, mobile = false, quality = null, throttle = null } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, locale: 'fr-FR' });
  if (quality !== null) await context.addInitScript((value) => window.localStorage.setItem('cavale.quality', value), quality);
  const page = await context.newPage();
  const responses = [];
  const errors = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(String(error)));
  // Bytes as they came over the wire (headers and body), from the browser's own accounting.
  page.on('requestfinished', (request) => {
    void request.sizes().then(
      (sizes) => responses.push({ url: request.url(), bytes: sizes.responseBodySize + sizes.responseHeadersSize, type: request.resourceType() }),
      () => responses.push({ url: request.url(), bytes: 0, type: request.resourceType() }),
    );
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  if (throttle !== null) {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, ...throttle });
  }
  const started = Date.now();
  await page.goto(url, { waitUntil: 'commit' });
  await page.waitForSelector('[data-role="status"][data-status="ONLINE"]', { timeout: 180_000 });
  const onlineMs = Date.now() - started;
  await page.waitForFunction(() => document.querySelector('.panel[data-slot="1"] [data-role="amount"]') instanceof HTMLInputElement && !document.querySelector('.panel[data-slot="1"] [data-role="amount"]').disabled, null, { timeout: 180_000 });
  const playableMs = Date.now() - started;
  return { context, page, cdp, responses, errors, onlineMs, playableMs, started };
}

function weigh(responses) {
  const by = {};
  for (const response of responses) {
    const kind = response.url.includes('/art/') ? 'art' : response.url.includes('/ws') ? 'ws' : response.url.includes('/sim/') ? 'token' : response.type;
    by[kind] = (by[kind] ?? 0) + response.bytes;
  }
  const total = Object.values(by).reduce((sum, value) => sum + value, 0);
  return { totalKiB: Math.round(total / 1024), byKindKiB: Object.fromEntries(Object.entries(by).map(([kind, bytes]) => [kind, Math.round(bytes / 1024)])), requests: responses.length };
}

/** Waits until every art file of the quality has arrived (or `ms`). */
async function artSettled(game, ms) {
  const deadline = Date.now() + ms;
  let last = -1;
  while (Date.now() < deadline) {
    const count = game.responses.filter((response) => response.url.includes('/art/')).length;
    if (count === last && count > 0) return Date.now() - game.started;
    last = count;
    await sleep(1_500);
  }
  return null;
}

async function waitPhase(page, phase, timeout = 120_000) {
  await page.waitForSelector(`[data-role="stage"][data-phase="${phase}"]`, { timeout });
}

/** CDP metrics over one race: cost of a picture (main-thread time per frame), frames per second, memory. */
async function costOfARace(game, label) {
  const { page, cdp } = game;
  await waitPhase(page, 'BETTING');
  await waitPhase(page, 'RUNNING');
  await page.evaluate(() => {
    window.__frames = [];
    const loop = (now) => {
      window.__frames.push(now);
      if (window.__frames.length < 100_000) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((entry) => [entry.name, entry.value]));
  const before = await metric();
  const t0 = Date.now();
  // As long as the race runs, 6 s at most.
  while (Date.now() - t0 < 6_000 && (await page.getAttribute('[data-role="stage"]', 'data-phase')) === 'RUNNING') await sleep(200);
  const after = await metric();
  const frames = await page.evaluate(() => window.__frames);
  const gaps = frames.slice(1).map((at, index) => at - frames[index]).sort((a, b) => a - b);
  const seconds = (Date.now() - t0) / 1000;
  const drawn = await page.evaluate(() => document.querySelector('[data-role="stage"]')?.getAttribute('data-tier'));
  const result = {
    seconds: Number(seconds.toFixed(1)),
    rafPerSecond: Math.round(frames.length / seconds),
    gapP50ms: Math.round(gaps[Math.floor(gaps.length / 2)] ?? 0),
    gapP95ms: Math.round(gaps[Math.floor(gaps.length * 0.95)] ?? 0),
    mainThreadMsPerSecond: Math.round(((after.TaskDuration - before.TaskDuration) * 1000) / seconds),
    scriptMsPerSecond: Math.round(((after.ScriptDuration - before.ScriptDuration) * 1000) / seconds),
    jsHeapMiB: Math.round(after.JSHeapUsedSize / 1048576),
    tier: drawn,
  };
  fact(`cost ${label}`, result);
  return result;
}

function rendererRssMiB() {
  const rows = execFileSync('ps', ['-eo', 'pid,ppid,rss,args'], { encoding: 'utf8' }).split('\n').slice(1).map((line) => line.trim().split(/\s+/)).filter((parts) => parts.length >= 4).map((parts) => ({ pid: Number(parts[0]), ppid: Number(parts[1]), rss: Number(parts[2]), args: parts.slice(3).join(' ') }));
  const root = rows.find((row) => row.args.includes(mark) && !row.args.includes('--type='))?.pid;
  const mine = new Set([root]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const row of rows) {
      if (!mine.has(row.pid) && mine.has(row.ppid)) {
        mine.add(row.pid);
        grew = true;
      }
    }
  }
  const owned = rows.filter((row) => mine.has(row.pid));
  return { totalMiB: Math.round(owned.reduce((sum, row) => sum + row.rss, 0) / 1024), renderersMiB: owned.filter((row) => row.args.includes('--type=renderer')).map((row) => Math.round(row.rss / 1024)), gpuProcessMiB: owned.filter((row) => row.args.includes('--type=gpu-process')).map((row) => Math.round(row.rss / 1024)) };
}

/** Share of the stage's pixels that are a saturated red, and a crude test for rays from a corner. */
async function pictureFacts(page, file) {
  const box = await page.locator('[data-role="stage"]').boundingBox();
  const shot = await page.screenshot({ path: path.join(OUT, file), clip: box ?? undefined });
  // Decode the PNG in the page (no image library here).
  const stats = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let red = 0;
    let amber = 0;
    let all = 0;
    for (let index = 0; index < data.length; index += 4) {
      const [r, g, b] = [data[index], data[index + 1], data[index + 2]];
      all += 1;
      if (r > 150 && g < 70 && b < 70) red += 1;
      if (r > 170 && g > 100 && g < 200 && b < 90) amber += 1;
    }
    return { width: canvas.width, height: canvas.height, redPercent: Number(((red * 100) / all).toFixed(2)), amberPercent: Number(((amber * 100) / all).toFixed(2)) };
  }, shot.toString('base64'));
  return stats;
}

const summary = {};
try {
  // ---------------------------------------------------------------------------------------------
  // 1. Phone, 360 x 740, touch, as the page decides its quality on this machine, then light.
  // ---------------------------------------------------------------------------------------------
  const phone = await openGame(URL_GAME, { viewport: { width: 360, height: 740 }, mobile: true });
  const p = phone.page;
  fact('phone: default quality on this machine', await p.evaluate(() => document.querySelector('[data-role="quality"]')?.getAttribute('aria-pressed') === 'true' ? 'light' : 'full'));
  await waitPhase(p, 'BETTING');
  const layout = await p.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrollWidth = document.documentElement.scrollWidth;
    const targets = [...document.querySelectorAll('button, input, select, a, [role="button"]')].filter((node) => node instanceof HTMLElement && node.offsetParent !== null && getComputedStyle(node).visibility !== 'hidden');
    // A strip that scrolls sideways by itself (the history) is not "cut": its chips are reached by sliding it.
    const inScroller = (node) => {
      for (let parent = node.parentElement; parent !== null; parent = parent.parentElement) if (/(auto|scroll)/.test(getComputedStyle(parent).overflowX) && parent.scrollWidth > parent.clientWidth) return true;
      return false;
    };
    const list = targets.map((node) => {
      // A visually hidden checkbox is touched through its label: the label is the target.
      const target = node instanceof HTMLInputElement && node.type === 'checkbox' && node.closest('label') !== null ? node.closest('label') : node;
      const rect = target.getBoundingClientRect();
      const label = (node.getAttribute('data-role') ?? node.className ?? node.tagName) + (node.textContent ? ` "${node.textContent.trim().slice(0, 18)}"` : '') + (node instanceof HTMLInputElement ? ` (${node.type})` : '');
      return { label, x: Math.round(rect.left), w: Math.round(rect.width), h: Math.round(rect.height), y: Math.round(rect.top + window.scrollY), scroller: inScroller(node) };
    });
    return { width, scrollWidth, docHeight: document.documentElement.scrollHeight, targets: list };
  });
  const cut = layout.targets.filter((target) => !target.scroller && (target.x < 0 || target.x + target.w > layout.width + 0.5));
  const small = layout.targets.filter((target) => target.h < 44 || target.w < 44);
  check('phone 360 x 740: nothing wider than the screen (no sideways scroll)', layout.scrollWidth <= layout.width, `scrollWidth ${String(layout.scrollWidth)} for ${String(layout.width)}`);
  check('phone 360 x 740: no control cut by the edge of the screen', cut.length === 0, JSON.stringify(cut));
  fact('phone: page height (px) for a 740 px screen', layout.docHeight);
  fact('phone: touch targets under 44 px (height or width)', small.map((target) => `${target.label} ${String(target.w)}x${String(target.h)}`));
  const mainActions = layout.targets.filter((target) => /^action|^amount|^auto\b/.test(target.label));
  fact('phone: the bet buttons, the amount and target fields and the auto toggle', mainActions.map((target) => `${target.label} ${String(target.w)}x${String(target.h)}`));
  check('phone: every touch target is at least 44 x 44 px (EC-68)', small.length === 0, `${String(small.length)} under 44 px`);
  // Every control reachable: scrolled to, the point at its centre is the control itself (nothing lies over it).
  const unreachable = await p.evaluate(async () => {
    const out = [];
    for (const node of [...document.querySelectorAll('button, input')].filter((candidate) => candidate instanceof HTMLElement && candidate.offsetParent !== null)) {
      node.scrollIntoView({ block: 'center' });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const rect = node.getBoundingClientRect();
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      if (top !== node && !node.contains(top) && !(top instanceof HTMLElement && top.closest('label')?.contains(node))) out.push(`${node.getAttribute('data-role') ?? node.className} covered by ${top?.className ?? top?.tagName ?? 'nothing'}`);
    }
    window.scrollTo(0, 0);
    return out;
  });
  check('phone: every control can be reached and touched (scrolled to, nothing lies over it)', unreachable.length === 0, JSON.stringify(unreachable));
  // The two warnings: visible on the first screen?
  const warnings = await p.evaluate(() => {
    const foot = [...document.querySelectorAll('.foot span')].find((node) => /argent fictif/.test(node.textContent ?? ''));
    const rect = foot?.getBoundingClientRect();
    const style = foot === null ? null : getComputedStyle(foot);
    return { text: foot?.textContent?.replace(/\s+/g, ' ').trim(), shown: foot?.checkVisibility() ?? false, display: style?.display, top: rect === undefined ? null : Math.round(rect.top), bottom: rect === undefined ? null : Math.round(rect.bottom), viewport: window.innerHeight };
  });
  check('phone: "argent fictif" and "18+" are SHOWN on the phone (EC-67)', warnings.shown && /argent fictif/.test(warnings.text ?? '') && /18\+/.test(warnings.text ?? ''), JSON.stringify(warnings));
  fact('phone: the live strip ("En direct") is shown on the phone', await p.evaluate(() => document.querySelector('.feed')?.checkVisibility() ?? false));
  fact('phone: footer with the warnings on the first screen without scrolling', (warnings.bottom ?? 9e9) <= warnings.viewport);
  await p.screenshot({ path: path.join(OUT, 'phone-360-betting.png'), fullPage: true });

  // A round by taps: stake typed, Miser tapped, Encaisser tapped; the screen against the wallet.
  const before = walletBalance();
  await p.tap('.panel[data-slot="1"] [data-role="amount"]');
  await p.fill('.panel[data-slot="1"] [data-role="amount"]', '2000');
  await p.tap('.panel[data-slot="1"] [data-role="action"]');
  await waitPhase(p, 'RUNNING');
  await sleep(400);
  const tapped = await p.locator('.panel[data-slot="1"] [data-role="action"][data-tone="cashout"]').tap({ timeout: 3_000 }).then(() => true, () => false);
  await waitPhase(p, 'CRASHED', 120_000);
  await sleep(1_500);
  const status = (await p.textContent('.panel[data-slot="1"] [data-role="status"]'))?.replace(/\s+/g, ' ').trim() ?? '';
  const after = walletBalance();
  const shown = digits(await p.textContent('[data-role="balance"]'));
  check('phone: a round played by taps — the balance on screen is the wallet\'s', shown === after, `tap on Encaisser ${tapped ? 'made' : 'too late'}; panel "${status}"; wallet ${String(before)} → ${String(after)}; screen ${String(shown)}`);
  if (/Encaiss/.test(status)) {
    const payout = Number(status.split(':').at(-1)?.replace(/\D/g, '') ?? 0);
    check('phone: the gain on the panel is the wallet\'s movement', after - before === payout - 2000, `${String(after - before)} vs ${String(payout - 2000)}`);
  }
  await waitPhase(p, 'RUNNING');
  await sleep(1_500);
  fact('phone: race picture', await pictureFacts(p, 'phone-360-race.png'));
  // The light mode: one tap, kept in the browser, smaller pictures asked.
  const lightFrom = phone.responses.length;
  await p.tap('[data-role="quality"]');
  await sleep(4_000);
  const pressed = await p.getAttribute('[data-role="quality"]', 'aria-pressed');
  const stored = await p.evaluate(() => window.localStorage.getItem('cavale.quality'));
  const asked = phone.responses.slice(lightFrom).filter((response) => response.url.includes('/art/')).map((response) => response.url.split('/').at(-1));
  fact('phone: quality toggled by a tap', { pressed, stored, artAskedAfterwards: asked });
  check('phone: the "Allégé" button toggles the quality and remembers it', (pressed === 'true') === (stored === 'light'));
  fact('phone: console errors', phone.errors);
  await phone.context.close();

  // ---------------------------------------------------------------------------------------------
  // 2. First opening: bytes and time to a playable screen, development server and production build.
  // ---------------------------------------------------------------------------------------------
  const preview = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PREVIEW_PORT), '--host', '127.0.0.1', '--strictPort'], {
    cwd: path.join(ROOT, 'apps/game-client'),
    env: { ...process.env, VITE_PLATFORM_PROXY_TARGET: process.env.PLATFORM_TARGET ?? 'http://127.0.0.1:8082', VITE_GATEWAY_PROXY_TARGET: process.env.GATEWAY_TARGET ?? 'ws://127.0.0.1:8080/ws' },
    stdio: 'ignore',
  });
  const previewUrl = `http://127.0.0.1:${String(PREVIEW_PORT)}/`;
  for (let tries = 0; tries < 100; tries += 1) {
    if (await fetch(previewUrl).then((response) => response.ok, () => false)) break;
    await sleep(200);
  }
  try {
    for (const [server, url] of [['dev (npm run play)', URL_GAME], ['production build', previewUrl]]) {
      for (const quality of ['full', 'light']) {
        for (const [network, throttle] of [['no throttling', null], ['slow 3G (2 s latency, 50 KB/s)', { latency: 2_000, downloadThroughput: 50_000, uploadThroughput: 50_000 }]]) {
          if (throttle !== null && server !== 'production build') continue;
          const viewport = quality === 'light' ? { width: 360, height: 740 } : { width: 1280, height: 800 };
          const game = await openGame(url, { viewport, mobile: quality === 'light', quality, throttle });
          const artDoneMs = await artSettled(game, throttle === null ? 20_000 : 240_000);
          const paint = await game.page.evaluate(() => performance.getEntriesByType('paint').map((entry) => `${entry.name} ${String(Math.round(entry.startTime))} ms`));
          const weight = weigh(game.responses);
          if (server.startsWith('dev') && quality === 'full') {
            const shown = await game.page.evaluate(() => [...document.querySelectorAll('.foot span')].some((node) => /argent fictif/.test(node.textContent ?? '') && /18\+/.test(node.textContent ?? '') && node.checkVisibility()));
            check('desktop 1280 x 800: "argent fictif" and "18+" are shown', shown);
          }
          const key = `first opening — ${server}, ${quality}, ${network}`;
          fact(key, { onlineMs: game.onlineMs, playableMs: game.playableMs, allArtMs: artDoneMs, paint, ...weight });
          summary[key] = { playableMs: game.playableMs, totalKiB: weight.totalKiB, artKiB: weight.byKindKiB.art ?? 0 };
          if (server === 'production build' && throttle === null) {
            const code = weight.totalKiB - (weight.byKindKiB.art ?? 0) - (weight.byKindKiB.ws ?? 0) - (weight.byKindKiB.token ?? 0);
            check(`production build, ${quality}: first load without the pictures under 1 MB (SPEC §9)`, code < 1024, `${String(code)} KiB`);
          }
          if (server === 'production build' && throttle !== null) check(`production build, ${quality}, slow 3G: playable in under 60 s`, game.playableMs < 60_000, `${String(game.playableMs)} ms`);
          // Cost of a picture and memory, on the production build without throttling.
          if (server === 'production build' && throttle === null) {
            await costOfARace(game, `${quality} ${String(viewport.width)}x${String(viewport.height)}${quality === 'light' ? ' (phone, 2 px per px)' : ''}`);
            fact(`memory ${quality}`, rendererRssMiB());
            if (quality === 'full') {
              await waitPhase(game.page, 'RUNNING');
              await sleep(2_500);
              fact('desktop full: race picture', await pictureFacts(game.page, 'desktop-full-race.png'));
            }
          }
          fact(`console errors — ${key}`, game.errors);
          await game.context.close();
        }
      }
    }
    // Full quality on a phone (2 px per px): the costliest case for a phone.
    const phoneFull = await openGame(previewUrl, { viewport: { width: 360, height: 740 }, mobile: true, quality: 'full' });
    await artSettled(phoneFull, 20_000);
    await costOfARace(phoneFull, 'full 360x740 (phone, 2 px per px)');
    fact('memory full phone', rendererRssMiB());
    await phoneFull.context.close();
  } finally {
    preview.kill('SIGTERM');
  }
} catch (error) {
  check('the script ran to its end', false, String(error?.stack ?? error));
} finally {
  await browser.close();
}
console.log(JSON.stringify({ checks: checks.length, failed: checks.filter((entry) => !entry.ok).length, summary, facts }, null, 1));
process.exit(checks.every((entry) => entry.ok) ? 0 : 1);
