// J4-S1 (tester) — THE GAME CLIENT AGAINST THE REAL STACK, in headless Chromium.
//
//   npm run play                                   (in another terminal; wait for "Le jeu est prêt")
//   node tests/browser/client-vs-server.mjs        (CHROME=/usr/bin/google-chrome by default)
//
// The page is the one the product owner opens. Every WebSocket of the page passes through this
// script (Playwright `routeWebSocket`), which records each frame in both directions and can cut
// the link. The script then compares WHAT THE SCREEN SHOWS with WHAT THE SERVER SENT and with
// the balance read at the simulated wallet. It prints one line per check and a JSON summary;
// exit code 1 when a check fails. Not part of `npm test`: it needs the running stack and a browser.
/* global process, console, setTimeout, document, HTMLInputElement, HTMLButtonElement, localStorage, sessionStorage, location */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const URL_GAME = process.env.GAME_URL ?? 'http://127.0.0.1:5273/';
const checks = [];
const facts = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail === '' ? '' : ` — ${detail}`}`);
};
const fact = (line) => {
  facts.push(line);
  console.log(`     ${line}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const walletBalance = () =>
  JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'services/wallet-connector/dist/simulated/balance-cli.js')], { env: { ...process.env, NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated' }, encoding: 'utf8' })).balance;
const frenchMultiplier = (cents) => `${(cents / 100).toFixed(2).replace('.', ',')}x`;

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'fr-FR' });
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => consoleErrors.push(String(error)));
const tokenRequests = [];
page.on('request', (request) => {
  if (request.url().includes('/sim/session')) tokenRequests.push(request.url());
});

/** Every WebSocket the page opened: url, frames sent by the page, frames received from the server. */
const sockets = [];
/** `(message, socket) => 'DROP'`: forward the frame to the server, then cut the link before any answer. */
let onPageFrame = null;
await page.routeWebSocket(/\/ws(\?.*)?$/, (ws) => {
  const server = ws.connectToServer();
  const socket = { url: ws.url(), sent: [], received: [], cut: false, drop: () => {} };
  socket.drop = () => {
    socket.cut = true;
    void ws.close({ code: 1012, reason: 'cut by the tester' });
    void server.close({ code: 1000 });
  };
  sockets.push(socket);
  ws.onMessage((raw) => {
    const message = JSON.parse(String(raw));
    socket.sent.push(message);
    if (socket.cut) return;
    server.send(raw);
    if (onPageFrame?.(message, socket) === 'DROP') socket.drop();
  });
  server.onMessage((raw) => {
    socket.received.push(JSON.parse(String(raw)));
    if (!socket.cut) ws.send(raw);
  });
});
const received = () => sockets.flatMap((socket) => socket.received);
const sent = () => sockets.flatMap((socket) => socket.sent);
const last = (type, match = () => true) => received().findLast((message) => message.type === type && match(message));
const until = async (what, read, timeoutMs = 90_000) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timeout: ${what}`);
    await sleep(50);
  }
};
const screenBalance = async () => Number(((await page.textContent('[data-role="balance"]')) ?? '').replace(/\D/g, ''));
const panel = (slot, role) => `.panel[data-slot="${slot}"] [data-role="${role}"]`;
const status = async (slot) => ({ text: ((await page.textContent(panel(slot, 'status'))) ?? '').replace(/\s/g, ' '), tone: await page.getAttribute(panel(slot, 'status'), 'data-tone') });
/** The toggle is a styled checkbox: flipped the way a tap does, without waiting for the hidden input to be "visible". */
const setAuto = (slot, on) =>
  page.evaluate(
    ([selector, wanted]) => {
      const input = document.querySelector(selector);
      if (input instanceof HTMLInputElement && input.checked !== wanted) input.click();
    },
    [panel(slot, 'auto-on'), on],
  );
/** The bet.accepted of `amount` received after the frame of rank `from` (the bet may have waited for the next round). */
const acceptedAfter = (from, amount) => until(`bet.accepted of ${amount}`, () => received().slice(from).find((message) => message.type === 'bet.accepted' && message.amount === amount), 240_000);
const freshBetting = async () => {
  const seen = received().filter((message) => message.type === 'round.betting').length;
  const round = await until('a new round', () => (received().filter((message) => message.type === 'round.betting').length > seen ? last('round.betting') : null), 120_000);
  await page.waitForSelector('[data-role="stage"][data-phase="BETTING"]', { timeout: 10_000 });
  return round;
};
const roundEnd = (roundId) => until(`end of ${roundId}`, () => received().find((message) => (message.type === 'round.crashed' || message.type === 'round.voided') && message.roundId === roundId), 240_000);
const settledBalance = async (label) => {
  // The screen, once the last messages of the round are in, against the wallet.
  await sleep(2_000);
  const wallet = walletBalance();
  const shown = await until(`${label}: the screen shows the wallet's balance`, async () => ((await screenBalance()) === wallet ? wallet : null), 8_000).catch(() => null);
  check(`${label}: the balance on screen is the wallet's`, shown === wallet, `wallet ${wallet}, screen ${await screenBalance()}`);
  return wallet;
};

try {
  // --- 1. opening ---
  await page.goto(URL_GAME);
  await page.waitForSelector('[data-role="status"][data-status="ONLINE"]', { timeout: 30_000 });
  const sync = await until('state.sync', () => last('state.sync'));
  const opening = walletBalance();
  check('opening: the balance on screen is state.sync.balance and the wallet\'s', (await screenBalance()) === sync.balance && sync.balance === opening, `screen ${await screenBalance()}, state.sync ${sync.balance}, wallet ${opening}`);
  check('the first frame of the page is session.open, protocol 7', sockets[0]?.sent[0]?.type === 'session.open' && sockets[0].sent[0].protocolVersion === 7);
  check('the page asked a token before connecting, and the WebSocket address carries nothing', tokenRequests.length === 1 && !sockets[0].url.includes('?'), sockets[0].url);

  // --- 2. automatic cashout ---
  let round = await freshBetting();
  await page.fill(panel(1, 'amount'), '10000');
  await setAuto(1, true);
  await page.fill(panel(1, 'auto'), '1,10');
  let mark = received().length;
  await page.click(panel(1, 'action'));
  let acceptedBet = await acceptedAfter(mark, 10_000);
  round = { roundId: acceptedBet.roundId };
  check('bet taken: amount and target sent are the ones typed', acceptedBet.amount === 10_000 && acceptedBet.autoCashout === 110, JSON.stringify({ amount: acceptedBet.amount, autoCashout: acceptedBet.autoCashout }));
  await until('balance after the stake', async () => (await screenBalance()) === acceptedBet.balance, 5_000).catch(() => null);
  check('bet taken: the balance on screen is the one bet.accepted carries', (await screenBalance()) === acceptedBet.balance, `screen ${await screenBalance()}, server ${acceptedBet.balance}`);
  let end = await roundEnd(round.roundId);
  await sleep(1_500);
  let cashed = last('bet.cashed', (message) => message.betId === acceptedBet.betId);
  let shown = await status(1);
  if (cashed) {
    check('automatic cashout: the panel shows a win at the multiplier the server sent', shown.tone === 'win' && shown.text.includes(frenchMultiplier(cashed.multiplier)), `server ${cashed.multiplier} / ${cashed.payout} F; screen "${shown.text}"`);
    check('automatic cashout: the gain on screen is the payout the server sent', shown.text.replace(/\D/g, '').includes(String(cashed.payout)), `payout ${cashed.payout}; screen "${shown.text}"`);
  } else {
    check('round crashed under the target: the panel shows a loss', shown.tone === 'loss', `crash ${end.crashPoint}; screen "${shown.text}" (${shown.tone})`);
  }
  await settledBalance('after the automatic cashout');

  // --- 3. manual cashout: the multiplier of the screen at the click against the server's ---
  for (let attempt = 0; attempt < 5; attempt += 1) {
    round = await freshBetting();
    await setAuto(1, false);
    await page.fill(panel(1, 'amount'), '5000');
    mark = received().length;
    await page.click(panel(1, 'action'));
    acceptedBet = await acceptedAfter(mark, 5_000);
    round = { roundId: acceptedBet.roundId };
    const running = await page.waitForSelector(`${panel(1, 'action')}[data-tone="cashout"]`, { timeout: 60_000 }).catch(() => null);
    if (running === null) continue;
    await sleep(1_200);
    const button = ((await page.textContent(panel(1, 'action'))) ?? '').replace(/\s/g, ' ');
    await page.click(`${panel(1, 'action')}[data-tone="cashout"]`).catch(() => {});
    end = await roundEnd(round.roundId);
    await sleep(1_500);
    cashed = last('bet.cashed', (message) => message.betId === acceptedBet.betId);
    shown = await status(1);
    if (!cashed) {
      check('manual cashout that came too late: the panel shows a loss, not a gain', shown.tone === 'loss', `screen "${shown.text}"`);
      await settledBalance('after a cashout that came too late');
      continue;
    }
    fact(`manual cashout: the button said "${button}" at the click; the server decided ${frenchMultiplier(cashed.multiplier)} and ${cashed.payout} F; the panel then says "${shown.text}"`);
    check('manual cashout: the panel shows the multiplier and the payout THE SERVER decided', shown.tone === 'win' && shown.text.includes(frenchMultiplier(cashed.multiplier)) && shown.text.replace(/\D/g, '').includes(String(cashed.payout)), `server ${cashed.multiplier} / ${cashed.payout}; screen "${shown.text}"`);
    check('manual cashout: the request carries a bet and a request identifier, nothing else', JSON.stringify(Object.keys(sent().findLast((message) => message.type === 'bet.cashout') ?? {}).sort()) === JSON.stringify(['betId', 'requestId', 'type']));
    await settledBalance('after the manual cashout');
    break;
  }

  // --- 4. the client decides nothing about money ---
  const allowed = { 'session.open': ['protocolVersion', 'token', 'type'], 'bet.place': ['amount', 'autoCashout', 'requestId', 'roundId', 'slot', 'type'], 'bet.cancel': ['betId', 'type'], 'bet.cashout': ['betId', 'requestId', 'type'], 'state.request': ['type'], 'parameters.request': ['type'], 'voided.request': ['beforeChainIndex', 'limit', 'type'] };
  const strange = sent().filter((message) => JSON.stringify(Object.keys(message).sort()) !== JSON.stringify(allowed[message.type] ?? []));
  check('no frame of the page carries a balance, a payout, a multiplier of its own or a player', strange.length === 0, strange.length === 0 ? `${sent().length} frames sent` : JSON.stringify(strange[0]));
  // A screen rewritten by hand does not survive the next word of the server.
  const before = walletBalance();
  await page.evaluate(() => {
    const element = document.querySelector('[data-role="balance"]');
    if (element) element.textContent = '99 999 999 F';
  });
  round = await freshBetting();
  await page.fill(panel(2, 'amount'), '250000');
  const disabled = await page.isDisabled(panel(2, 'action'));
  // Force the button the client disabled (stake above the maximum), as a curious player could.
  await page.evaluate(() => {
    const button = document.querySelector('.panel[data-slot="2"] [data-role="action"]');
    if (button instanceof HTMLButtonElement) {
      button.disabled = false;
      button.click();
    }
  });
  await sleep(1_500);
  const forced = sent().findLast((message) => message.type === 'bet.place' && message.amount === 250_000);
  const refusal = forced ? last('bet.rejected', (message) => message.requestId === forced.requestId) : null;
  check('a stake above the maximum: the button is disabled; forced, the bet is not sent or the server refuses it', disabled && (forced === undefined || refusal?.code === 'AMOUNT_ABOVE_MAX'), forced ? `sent, answered ${refusal?.code}` : 'not sent');
  await page.fill(panel(2, 'amount'), '500');
  await page.fill(panel(1, 'amount'), '1000');
  mark = received().length;
  await page.click(panel(1, 'action'));
  acceptedBet = await acceptedAfter(mark, 1_000);
  round = { roundId: acceptedBet.roundId };
  await sleep(500);
  check('a balance rewritten on the screen (99 999 999) is replaced by the server\'s at its next message', (await screenBalance()) === acceptedBet.balance && acceptedBet.balance === before - 1_000, `screen ${await screenBalance()}, server ${acceptedBet.balance}`);
  await roundEnd(round.roundId);
  await settledBalance('after the forced button and the rewritten balance');

  // --- 5. the link is cut right after bet.place, before any answer ---
  round = await freshBetting();
  await page.fill(panel(1, 'amount'), '2000');
  const socketsBefore = sockets.length;
  const tokensBefore = tokenRequests.length;
  let dropped = null;
  onPageFrame = (message) => {
    if (message.type !== 'bet.place' || dropped !== null) return null;
    dropped = message;
    return 'DROP';
  };
  await page.click(panel(1, 'action'));
  await until('the cut', () => dropped, 240_000);
  round = { roundId: dropped.roundId };
  onPageFrame = null;
  const statusDuringCut = await page.getAttribute('[data-role="status"]', 'data-status');
  await until('a new connection', () => sockets.length > socketsBefore && sockets.at(-1).received.some((message) => message.type === 'state.sync'), 60_000);
  check('after a cut, the page asks a FRESH token and opens a new connection by itself', tokenRequests.length === tokensBefore + (sockets.length - socketsBefore) && sockets.at(-1).sent[0].type === 'session.open' && sockets.at(-1).sent[0].token !== sockets[socketsBefore - 1].sent[0].token, `status during the cut: ${statusDuringCut}; reconnected ${Date.now()}`);
  await sleep(2_500);
  const replayed = sockets.slice(socketsBefore).flatMap((socket) => socket.sent).filter((message) => message.type === 'bet.place' && message.requestId === dropped.requestId);
  const told = received().some((message) => (message.type === 'bet.accepted' && message.requestId === dropped.requestId) || (message.type === 'state.sync' && [...message.bets, ...message.previousRoundBets].some((bet) => bet.amount === 2_000 && bet.roundId === round.roundId)));
  fact(`cut right after bet.place: the page replayed the request ${replayed.length} time(s) with the same requestId; the bet was ${told ? 'told' : 'NOT told'} to the page`);
  end = await roundEnd(round.roundId);
  await sleep(1_500);
  shown = await status(1);
  const walletAfterCut = walletBalance();
  check('cut right after bet.place: the stake left the wallet only if the screen shows the bet', (walletAfterCut === before - 1_000 - 2_000 || walletAfterCut > before - 1_000 - 2_000) && (told || walletAfterCut === (await screenBalance())), `wallet ${walletAfterCut}; panel "${shown.text}" (${shown.tone}); told ${told}`);
  await settledBalance('after the cut right after bet.place');

  // --- 6. the link is cut while the round runs with an active bet ---
  for (let attempt = 0; attempt < 5; attempt += 1) {
    round = await freshBetting();
    await page.fill(panel(1, 'amount'), '3000');
    mark = received().length;
    await page.click(panel(1, 'action'));
    acceptedBet = await acceptedAfter(mark, 3_000);
    round = { roundId: acceptedBet.roundId };
    const running = await page.waitForSelector(`${panel(1, 'action')}[data-tone="cashout"]`, { timeout: 60_000 }).catch(() => null);
    if (running === null) continue;
    const count = sockets.length;
    sockets.at(-1).drop();
    const cutAt = Date.now();
    await until('a new connection', () => sockets.length > count && sockets.at(-1).received.some((message) => message.type === 'state.sync'), 60_000);
    const backAfterMs = Date.now() - cutAt;
    const syncAfter = sockets.at(-1).received.find((message) => message.type === 'state.sync');
    const mine = [...syncAfter.bets, ...syncAfter.previousRoundBets].find((bet) => bet.betId === acceptedBet.betId);
    fact(`cut while the round ran: back online after ${backAfterMs} ms; state.sync says the bet is ${mine?.status ?? 'absent'} and the round ${syncAfter.round?.state ?? 'none'}`);
    if (mine?.status === 'ACTIVE' && syncAfter.round?.state === 'RUNNING') {
      const canCash = await page.waitForSelector(`${panel(1, 'action')}[data-tone="cashout"]`, { timeout: 3_000 }).catch(() => null);
      check('back in a running round with an active bet: the cashout button is there', canCash !== null);
      if (canCash !== null) await page.click(`${panel(1, 'action')}[data-tone="cashout"]`).catch(() => {});
    }
    end = await roundEnd(round.roundId);
    await sleep(1_500);
    cashed = last('bet.cashed', (message) => message.betId === acceptedBet.betId);
    shown = await status(1);
    check('after the cut: the panel tells the fate the server decided for the bet', cashed ? shown.tone === 'win' && shown.text.includes(frenchMultiplier(cashed.multiplier)) : shown.tone === 'loss', `server: ${cashed ? `cashed ${cashed.multiplier}` : `lost (crash ${end.crashPoint})`}; screen "${shown.text}" (${shown.tone})`);
    await settledBalance('after the cut in mid-round');
    break;
  }

  // --- 7. the token ---
  const storage = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), document.cookie, location.href, document.documentElement.outerHTML]));
  check('the token is neither in the page, nor in its address, nor in a cookie, nor in the browser storage', !storage.includes('shsim1.'));
  check('one token request per connection, and no token used twice', tokenRequests.length === sockets.length && new Set(sockets.map((socket) => socket.sent[0]?.token)).size === sockets.length, `${tokenRequests.length} requests, ${sockets.length} connections`);
  check('no error in the console of the browser', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
} catch (error) {
  check('the scenario ran to its end', false, error instanceof Error ? error.message : String(error));
  await page.screenshot({ path: path.join(process.env.TMPDIR ?? '/tmp', 'client-vs-server-failure.png') }).catch(() => {});
} finally {
  await browser.close();
}
const failed = checks.filter((entry) => !entry.ok);
console.log(JSON.stringify({ checks: checks.length, failed: failed.map((entry) => entry.name), facts }, null, 1));
process.exit(failed.length === 0 ? 0 : 1);
