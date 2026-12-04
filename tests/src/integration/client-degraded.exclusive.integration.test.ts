import type { GameConfig, ServerMessage } from '@shivala/protocol';
import { TEST_GAME_CONFIG } from '@shivala/protocol';
import { JON_DO_DEMO_ACCOUNT } from '@shivala/protocol/simulated';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { GamePage, artFiles, centsOfFrench, chromeAvailable, crashOracle, digitsOf, frenchMultiplier, launchChrome, startClientServer } from './browser.js';
import type { ClientServer } from './browser.js';
import type { Client, Stack } from './stack.js';
import { Books, fact, pause, placeMessage, startStack, until } from './stack.js';

// J4-S1 — DEGRADED CONDITIONS (section 3 of the task), on the real stack, in headless Chrome.
//
// A link cut in mid-race, a page reloaded in mid-race, the game opened on a second device, a
// round voided under the player's feet, a `bet.cashed` lost on its way, the art missing or slow,
// a tab frozen in the background. After each one: the screen against the frames, the wallet and
// the database, as in `client-screen`.
//
// EXCLUSIVE: the services broadcast on the real Pub/Sub channels.

const JON = JON_DO_DEMO_ACCOUNT.playerId;
const OPENING = JON_DO_DEMO_ACCOUNT.openingBalance;
/** The public salt `stack.ts` gives the engine. */
const SALT = 'j3-s1-fictitious-public-salt';
/** Slower than `client-screen`: 2x in 2,8 s, so that a reload or a reconnection fits in a race. */
const CONFIG: GameConfig = Object.freeze({ ...TEST_GAME_CONFIG, bettingDurationMs: 2_500, crashedDurationMs: 1_500, growthRatePerMs: 0.00025, syncIntervalMs: 500, betIntakeGuardMs: 100 });

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

let stack: Stack;
let client: ClientServer;
let browser: Browser;
let oracle: ReturnType<typeof crashOracle>;
/** Every page Jon ever had in this file: his books are kept from what ALL of them were told. */
const pages: GamePage[] = [];
/** And every WebSocket the test opened as Jon. */
const sockets: Client[] = [];

function jonBooks(): Books {
  const books = new Books(OPENING);
  for (const page of pages) for (const message of page.validated().messages) books.apply(message);
  for (const socket of sockets) books.read(socket);
  return books;
}

async function settled(): Promise<void> {
  await until(
    'every bet and movement final',
    async () => {
      const database = await stack.database();
      return database.bets.every((bet) => bet.status !== 'PENDING' && bet.status !== 'ACTIVE') && database.walletTx.every((tx) => tx.status !== 'PENDING');
    },
    120_000,
    50,
  );
  await pause(300);
}

/** Jon's balance counted five ways, and the number on `game`'s screen: one number. */
async function checkMoney(label: string, game: GamePage): Promise<number> {
  await settled();
  const database = await stack.database();
  const own = jonBooks();
  const counts = {
    own: own.balance,
    walletHttp: await stack.walletBalance(JON),
    walletLedger: stack.ledgerBalance(JON),
    fromBets: database.balanceFromBets(JON, OPENING),
    fromWalletTx: database.balanceFromWalletTx(JON, OPENING),
  };
  expect(new Set(Object.values(counts)).size, `${label}: ${JSON.stringify(counts)}`).toBe(1);
  expect(own.contradictions, label).toEqual([]);
  const shown = await until(`${label}: the screen shows the wallet's balance`, async () => ((await game.screenBalance()) === counts.walletHttp ? counts.walletHttp : null), 10_000, 50).catch(() => null);
  expect(shown, `${label}: screen ${String(await game.screenBalance())}, wallet ${String(counts.walletHttp)}`).toBe(counts.walletHttp);
  return counts.walletHttp;
}

/** The next round whose crash point (oracle) is at least `atLeast`, announced on `game`'s screen. */
async function longRound(game: GamePage, atLeast: number, tries = 25): Promise<Of<'round.betting'>> {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const round = await game.freshBetting();
    const crash = oracle(round);
    if (crash !== null && crash >= atLeast) return round;
  }
  throw new Error(`no round reaching ${frenchMultiplier(atLeast)} in ${String(tries)} rounds`);
}

async function openPage(options: Parameters<typeof GamePage.open>[2] = {}): Promise<GamePage> {
  const page = await GamePage.open(browser, client.url, options);
  pages.push(page);
  return page;
}

const describeBrowser = chromeAvailable() ? describe : describe.skip;

describeBrowser('J4-S1 — degraded conditions on the real stack: the screen stays right', () => {
  let game: GamePage;

  beforeAll(async () => {
    stack = await startStack({ config: CONFIG });
    client = await startClientServer(stack, { VITE_PUBLIC_SALT: SALT });
    browser = await launchChrome();
    expect(stack.env.engine['PUBLIC_SALT']).toBe(SALT);
    oracle = crashOracle(stack.seedChainFile, SALT);
    game = await openPage();
    await game.goto();
    await game.waitOnline();
  }, 180_000);

  afterAll(async () => {
    for (const page of pages) await page.close();
    await browser?.close();
    await client?.stop();
    await stack?.stop();
  }, 60_000);

  it('the link is cut in mid-race with a bet running: the page asks a NEW token, comes back by itself, shows the bet and cashes it at the server\'s multiplier', async () => {
    const round = await longRound(game, 350);
    const before = await stack.walletBalance(JON);
    const accepted = await game.bet(1, 3_000);
    await game.page.waitForSelector('[data-role="stage"][data-phase="RUNNING"]', { timeout: 30_000 });
    await pause(300);
    const socketsBefore = game.sockets.length;
    const tokensBefore = game.tokenRequests.length;
    const cutAt = Date.now();
    game.socket().drop();
    await until('the page reconnected', () => game.sockets.length > socketsBefore && game.socket().received.some((frame) => frame.message['type'] === 'state.sync'), 20_000, 10);
    const backAfterMs = Date.now() - cutAt;
    expect(game.tokenRequests.length).toBe(tokensBefore + 1);
    const tokens = game.sockets.map((socket) => socket.sent[0]?.message['token']);
    expect(new Set(tokens).size, 'one token per connection').toBe(tokens.length);
    const sync = game.socket().received.find((frame) => frame.message['type'] === 'state.sync')?.message as Of<'state.sync'> | undefined;
    const named = sync?.bets.find((bet) => bet.betId === accepted.betId);
    expect(named?.status, JSON.stringify(sync)).toBe('ACTIVE');
    expect(await game.cashoutButton(1, 5_000)).toBe(true);
    await game.page.click(`${game.panel(1, 'action')}[data-tone="cashout"]`);
    const cashed = await until('bet.cashed', () => game.last('bet.cashed', (message) => message.betId === accepted.betId), 15_000, 10);
    await game.roundEnd(round.roundId);
    await pause(800);
    const status = await game.status(1);
    expect(status.text).toContain(`Encaissé à ${frenchMultiplier(cashed.multiplier)}`);
    expect(digitsOf(status.text)).toContain(String(cashed.payout));
    const after = await checkMoney('after the cut in mid-race', game);
    expect(after).toBe(before - 3_000 + cashed.payout);
    fact(`client-degraded: link cut in mid-race: back ${String(backAfterMs)} ms later with a new token (${String(game.tokenRequests.length)} tokens for ${String(game.sockets.length)} connections), bet ACTIVE in state.sync, cashed ${frenchMultiplier(cashed.multiplier)} → ${String(cashed.payout)} F`);
  }, 300_000);

  it('the page is RELOADED in mid-race with a bet running: after the reload the bet is on screen and is cashed at the server\'s multiplier', async () => {
    const round = await longRound(game, 400);
    const before = await stack.walletBalance(JON);
    const accepted = await game.bet(2, 4_000);
    await game.page.waitForSelector('[data-role="stage"][data-phase="RUNNING"]', { timeout: 30_000 });
    const reloadAt = Date.now();
    await game.page.reload();
    await game.waitOnline(30_000);
    const onlineAfterMs = Date.now() - reloadAt;
    const button = await game.cashoutButton(2, 10_000);
    const readyAfterMs = Date.now() - reloadAt;
    expect(button, 'the cashout button of the bet placed before the reload').toBe(true);
    const shownMultiplier = await game.multiplierText();
    await game.page.click(`${game.panel(2, 'action')}[data-tone="cashout"]`);
    const cashed = await until('bet.cashed', () => game.last('bet.cashed', (message) => message.betId === accepted.betId), 15_000, 10);
    const end = await game.roundEnd(round.roundId);
    await pause(800);
    expect(end.type === 'round.crashed' && cashed.multiplier < end.crashPoint).toBe(true);
    expect((await game.status(2)).text).toContain(`Encaissé à ${frenchMultiplier(cashed.multiplier)}`);
    const after = await checkMoney('after the reload in mid-race', game);
    expect(after).toBe(before - 4_000 + cashed.payout);
    fact(`client-degraded: reload in mid-race: online ${String(onlineAfterMs)} ms after the reload, cashout button ${String(readyAfterMs)} ms after (screen at ${shownMultiplier}); cashed ${frenchMultiplier(cashed.multiplier)} → ${String(cashed.payout)} F`);
  }, 300_000);

  it('a round VOIDED under the player (the engine stopped in mid-race): the screen says "Manche annulée", the stake comes back on screen as in the wallet, the voided log of the fairness page names the round', async () => {
    const round = await longRound(game, 400);
    const before = await stack.walletBalance(JON);
    const accepted = await game.bet(1, 6_000);
    await game.page.waitForSelector('[data-role="stage"][data-phase="RUNNING"]', { timeout: 30_000 });
    await pause(400);
    await stack.restartEngine();
    const end = await game.roundEnd(round.roundId, 120_000);
    expect(end.type).toBe('round.voided');
    if (end.type !== 'round.voided') return;
    await game.page.waitForSelector('[data-role="stage"][data-phase="VOIDED"]', { timeout: 10_000 }).catch(() => undefined);
    const banner = await game.text('[data-role="banner"]');
    const status = await until('the refund on the panel', async () => {
      const shown = await game.status(1);
      return shown.text.includes('remboursés') ? shown : null;
    }, 30_000, 50);
    expect(status.text).toContain('Manche annulée');
    expect(digitsOf(status.text)).toBe('6000');
    const after = await checkMoney('after the voided round', game);
    expect(after).toBe(before);
    expect((await stack.database()).bets.find((bet) => bet.id === accepted.betId)?.status).toBe('REFUNDED');
    // The history strip shows it as voided, and the fairness page lists it in the voided log.
    await game.freshBetting();
    const chips = await game.page.evaluate(() => [...document.querySelectorAll('.history-chip')].map((node) => ({ text: (node.textContent ?? '').trim(), title: node.getAttribute('title') ?? '' })));
    const chip = chips.find((item) => item.title.includes(round.roundId));
    expect(chip?.text, JSON.stringify(chips.slice(0, 4))).toBe('annulée');
    await game.page.click('[data-role="open-fairness"]');
    try {
      const voided = await until('voided.rounds', () => game.last('voided.rounds'), 10_000, 25);
      const listed = voided.rounds.find((entry) => entry.roundId === round.roundId);
      const { createHash } = await import('node:crypto');
      fact(`client-degraded: voided round ${round.roundId}: announced seedHash ${round.seedHash}; round.voided ${JSON.stringify(end)}; sha256(revealed seed) ${createHash('sha256').update(Buffer.from(end.seed, 'hex')).digest('hex')} / of the text ${createHash('sha256').update(end.seed).digest('hex')}; voided log ${JSON.stringify(listed)}; oracle ${String(oracle(round))}; database ${JSON.stringify((await stack.database()).rounds.find((row) => row.id === round.roundId))}`);
      expect(listed?.reason).toBe('ENGINE_FAILOVER');
      expect(listed?.crashPoint).toBe(oracle(round));
      const rows = await until('the voided log on the page', async () => {
        const found = await game.page.evaluate(() => [...document.querySelectorAll('.fair-more .fair-row.static')].map((node) => (node.textContent ?? '').replace(/\s+/g, ' ')));
        return found.length > 0 ? found : null;
      }, 10_000, 50);
      const row = rows.find((text) => text.includes(round.roundId));
      expect(row, JSON.stringify(rows)).toBeDefined();
      expect(row).toContain(`aurait fini à ${frenchMultiplier(listed?.crashPoint ?? 0)}`);
      expect(row).toContain('bascule du moteur');
      fact(`client-degraded: voided round: banner "${banner}", panel "${status.text}", chip "${String(chip?.text)}", voided log row "${String(row)}"`);
    } finally {
      await game.page.keyboard.press('Escape');
    }
  }, 300_000);

  it('the game opened on a SECOND device in mid-race: the first page is told and stays still, the second shows the bet and cashes it; "Reprendre ici" takes the game back', async () => {
    const round = await longRound(game, 450);
    const before = await stack.walletBalance(JON);
    const accepted = await game.bet(1, 2_500);
    await game.page.waitForSelector('[data-role="stage"][data-phase="RUNNING"]', { timeout: 30_000 });
    const second = await openPage({ viewport: { width: 360, height: 740 }, mobile: true });
    const socketsOfFirst = game.sockets.length;
    await second.goto();
    await second.waitOnline(30_000);
    await game.page.waitForSelector('[data-role="status"][data-status="REPLACED"]', { timeout: 10_000 });
    expect(await game.text('[data-role="blocker-text"]')).toContain('autre appareil');
    expect(await second.cashoutButton(1, 10_000), 'the second device shows the bet of the first, with its cashout button').toBe(true);
    await second.page.tap(`${second.panel(1, 'action')}[data-tone="cashout"]`);
    const cashed = await until('bet.cashed on the second device', () => second.last('bet.cashed', (message) => message.betId === accepted.betId), 15_000, 10);
    await second.roundEnd(round.roundId);
    await pause(3_000);
    expect(game.sockets.length, 'the evicted page opened no connection by itself').toBe(socketsOfFirst);
    expect(await game.connectionStatus()).toBe('REPLACED');
    await checkMoney('after the cashout on the second device', second);
    // The player takes the game back on the first device.
    await game.page.click('[data-role="blocker-action"]');
    await game.waitOnline(30_000);
    await second.page.waitForSelector('[data-role="status"][data-status="REPLACED"]', { timeout: 10_000 });
    const after = await checkMoney('after "Reprendre ici"', game);
    expect(after).toBe(before - 2_500 + cashed.payout);
    fact(`client-degraded: second device: first page REPLACED, no reconnection of its own in ${String(3)} s; bet cashed on the phone ${frenchMultiplier(cashed.multiplier)} → ${String(cashed.payout)} F; "Reprendre ici" evicts the phone`);
    await second.close();
  }, 300_000);

  it('a bet.cashed LOST on its way to the page: what the screen says while the answer is missing, and that it ends right (state.request after the crash)', async () => {
    const round = await longRound(game, 350);
    const before = await stack.walletBalance(JON);
    const accepted = await game.bet(1, 5_000);
    let lost = 0;
    game.onServerFrame = (message) => (message['type'] === 'bet.cashed' && message['betId'] === accepted.betId && lost++ === 0 ? 'SWALLOW' : null);
    expect(await game.cashoutButton(1, 30_000)).toBe(true);
    await pause(300);
    const from = game.sent().length;
    const receivedFrom = game.validated().messages.length;
    await game.page.click(`${game.panel(1, 'action')}[data-tone="cashout"]`);
    // What the panel and the notice show while the answer is missing, sampled every 100 ms.
    const seen = new Set<string>();
    const until2 = Date.now() + 8_000;
    while (Date.now() < until2) {
      const [status, button, notice] = await Promise.all([game.status(1), game.button(1), game.page.evaluate(() => {
        const node = document.querySelector('[data-role="notice"]');
        return node instanceof HTMLElement && !node.hidden ? (node.textContent ?? '') : '';
      })]);
      seen.add(`panel "${status.text}" button "${button.label}" notice "${notice}"`);
      await pause(100);
    }
    await game.roundEnd(round.roundId);
    const final = await until('the panel says the bet was cashed', async () => {
      const status = await game.status(1);
      return status.text.includes('Encaissé') ? status : null;
    }, 20_000, 50).catch(() => null);
    const database = (await stack.database()).bets.find((bet) => bet.id === accepted.betId);
    const sent = game.sent().slice(from).map((message) => String(message['type']));
    const answers = game.validated().messages.slice(receivedFrom).filter((message) => message.type === 'error' || message.type === 'bet.cashout_rejected' || message.type === 'state.sync' || message.type === 'balance.updated' || message.type === 'round.crashed').map((message) => (message.type === 'error' ? `error ${message.code}` : message.type === 'state.sync' ? `state.sync ${JSON.stringify([...message.bets, ...message.previousRoundBets].filter((bet) => bet.betId === accepted.betId))}` : message.type === 'balance.updated' ? `balance.updated ${message.bet.status}` : message.type));
    const finalText = (await game.status(1)).text;
    fact(`client-degraded: bet.cashed swallowed (${String(game.swallowed.length)}): page sent ${JSON.stringify(sent)}; it received ${JSON.stringify(answers)}; screen while waiting: ${JSON.stringify([...seen])}; final "${finalText}"; database ${JSON.stringify(database)}`);
    game.onServerFrame = null;
    expect(database?.status).toBe('CASHED');
    expect(final?.text ?? finalText, 'the screen ends on the server\'s cashout').toContain(`Encaissé à ${frenchMultiplier(database?.multiplier ?? 0)}`);
    const after = await checkMoney('after a lost bet.cashed', game);
    expect(after).toBe(before - 5_000 + (database?.payout ?? 0));
  }, 300_000);

  // EC-64 (Koffi, Yao): the engine keeps the answer of a DECIDED request to itself (round-machine.ts: `if (previous !== 'DECIDED')`).
  it.fails('EC-64 — a cashout replayed with the same requestId after it was decided gets no answer from the engine, and the gateway tells the player SERVICE_UNAVAILABLE (outcome unknown) although the bet is cashed', async () => {
    // By WebSocket, as the page does after losing `bet.cashed` (PROTOCOL §2.3: no answer → replay the same request).
    const jon = await stack.connect(JON);
    sockets.push(jon);
    try {
      let proven = false;
      for (let attempt = 0; attempt < 20 && !proven; attempt += 1) {
        const round = await jon.next('round.betting', () => true, 60_000, jon.received.length);
        const crash = oracle(round);
        if (crash === null || crash < 300) continue;
        const requestId = crypto.randomUUID();
        jon.send(placeMessage(round.roundId, 1_000, { requestId }));
        const accepted = await jon.next('bet.accepted', (message) => message.requestId === requestId, 20_000, 0);
        await jon.next('round.started', (message) => message.roundId === round.roundId, 20_000, 0);
        await pause(200);
        const cashout = { type: 'bet.cashout', betId: accepted.betId, requestId: crypto.randomUUID() };
        jon.send(cashout);
        const first = await jon.next('bet.cashed', (message) => message.betId === accepted.betId, 10_000, 0);
        const from = jon.received.length;
        jon.send(cashout);
        await pause(3_000);
        const replies = jon.received.slice(from).filter((message) => ('requestId' in message && message.requestId === cashout.requestId));
        fact(`client-degraded: EC-64: replay of a decided cashout → ${JSON.stringify(replies)}`);
        // The answer it got the first time (engine's own contract, round-machine.ts), or at least an answer that is not "unknown".
        expect(replies.some((message) => message.type === 'error' && message.code === 'SERVICE_UNAVAILABLE'), JSON.stringify(replies)).toBe(false);
        expect(replies.some((message) => message.type === 'bet.cashed' && message.payout === first.payout)).toBe(true);
        proven = true;
      }
      expect(proven).toBe(true);
    } finally {
      jon.close();
      await game.page.click('[data-role="blocker-action"]').catch(() => undefined);
      await game.waitOnline(30_000);
    }
  }, 300_000);

  describe('a tab sent to the background, or frozen, in mid-race and shown again', () => {
    let page: GamePage;
    beforeAll(async () => {
      page = await openPage({ backgroundHook: true });
      await page.goto();
      await page.waitOnline(30_000);
      await page.recordMultiplier();
    }, 60_000);
    afterAll(async () => {
      await checkMoney('after the background tab', page);
      await page.close();
      await game.page.click('[data-role="blocker-action"]').catch(() => undefined);
      await game.waitOnline(30_000);
    }, 120_000);

    /** One trip away from the screen; asserts what the player sees once back. */
    async function away(label: string, how: 'hide' | 'freeze', atLeast: number, ms: number): Promise<void> {
      const round = await longRound(page, atLeast);
      const crash = oracle(round) ?? 0;
      await page.page.waitForSelector('[data-role="stage"][data-phase="RUNNING"]', { timeout: 30_000 });
      const started = await until('round.started', () => page.last('round.started', (message) => message.roundId === round.roundId), 10_000, 10);
      await pause(500);
      const awayAt = Date.now();
      if (how === 'hide') await page.hide(ms);
      else await page.freeze(ms);
      const backAt = Date.now();
      await page.roundEnd(round.roundId);
      await pause(600);
      // This round's texts (the footer names the round), the empty text of the betting phase left out.
      const seen = (await page.multiplierSeen()).filter((entry) => entry.round === round.roundId && entry.text !== '');
      // Drift in TIME: the instant of the curve the text shows, minus the instant it was shown (ms; > 0: ahead of the server).
      const instantOf = (cents: number): number => Math.log(cents / 100) / CONFIG.growthRatePerMs;
      const drifts = seen.filter((entry) => entry.phase === 'RUNNING').map((entry) => Math.round(instantOf(centsOfFrench(entry.text) ?? 100) - (entry.at - started.startedAt)));
      const maxShown = Math.max(0, ...seen.map((entry) => centsOfFrench(entry.text) ?? 0));
      const afterBack = seen.filter((entry) => entry.at >= backAt);
      const beyond = afterBack.filter((entry) => entry.phase === 'RUNNING' && (centsOfFrench(entry.text) ?? 0) > crash);
      const lastShown = seen.at(-1);
      const line = `${label}: crash ${frenchMultiplier(crash)}; away ${String(backAt - awayAt)} ms; ${String(seen.length)} texts; drift ${String(Math.min(0, ...drifts))} to ${String(Math.max(0, ...drifts))} ms; highest shown ${frenchMultiplier(maxShown)}${maxShown > crash ? ` (${String(Math.round(instantOf(maxShown) - instantOf(crash)))} ms of curve beyond the crash)` : ''}; ${String(beyond.length)} texts above the crash point after coming back${beyond.length > 0 ? `, during ${String((beyond.at(-1)?.at ?? 0) - (beyond[0]?.at ?? 0))} ms (${String(beyond[0]?.text)} to ${String(beyond.at(-1)?.text)})` : ''}; first texts back ${JSON.stringify(afterBack.slice(0, 3).map((entry) => `${entry.text} ${String(entry.phase)} +${String(entry.at - backAt)} ms`))}; last ${String(lastShown?.text)} (${String(lastShown?.phase)})`;
      fact(`client-degraded: background: ${line}`);
      // A text shown is within 60 ms of the curve at its instant (two frames of the light mode, and the clock estimate):
      // NO drift accumulates while the tab is away. Beyond the crash, at most what the latency of round.crashed allows.
      for (const drift of drifts) expect(Math.abs(drift), line).toBeLessThanOrEqual(60);
      expect(instantOf(maxShown) - instantOf(crash), line).toBeLessThanOrEqual(60);
      // Back on screen: nothing of this round but its crash point, if the round stopped while the tab was away.
      const stoppedAway = afterBack.every((entry) => entry.phase !== 'RUNNING');
      if (stoppedAway) expect(afterBack.every((entry) => entry.text === frenchMultiplier(crash)), line).toBe(true);
      else expect(lastShown?.text, line).toBe(frenchMultiplier(crash));
    }

    it('hidden 2 s within the race, hidden across the crash, frozen 2 s within the race: no drift, nothing above the crash point', async () => {
      await away('hidden 2 s within the race', 'hide', 700, 2_000);
      await away('hidden across the crash', 'hide', 150, 8_000);
      await away('frozen 2 s within the race', 'freeze', 700, 2_000);
    }, 400_000);

    // EC-65 (Inès): woken up, the page draws the race of a round that is over before it reads the frames that waited.
    it.fails('EC-65 — frozen across the crash: once awake, the page shows for a moment a multiplier the round never reached', async () => {
      for (let trial = 0; trial < 3; trial += 1) await away(`frozen across the crash (trial ${String(trial + 1)})`, 'freeze', 150, 8_000);
    }, 300_000);
  });

  describe('the art missing or slow: the game stays playable and right', () => {
    it('every art file refused by the network: the page plays a round and its numbers are the server\'s', async () => {
      const files = artFiles();
      expect(files.length).toBeGreaterThan(10);
      const bare = await openPage({ blockArt: files, recordResponses: true });
      const openedAt = Date.now();
      await bare.goto();
      await bare.waitOnline(30_000);
      const onlineMs = Date.now() - openedAt;
      const round = await bare.freshBetting();
      const before = await stack.walletBalance(JON);
      const accepted = await bare.bet(1, 1_000, '1,01');
      expect(accepted.roundId).toBe(round.roundId);
      const end = await bare.roundEnd(round.roundId);
      await pause(1_000);
      const cashed = bare.last('bet.cashed', (message) => message.betId === accepted.betId);
      if (end.type === 'round.crashed') {
        expect(await bare.multiplierText()).toBe(frenchMultiplier(end.crashPoint));
        if (end.crashPoint >= 101) expect(cashed?.payout).toBe(1_010);
      }
      const after = await checkMoney('without any art', bare);
      expect(after).toBe(before - 1_000 + (cashed?.payout ?? 0));
      // The scene still draws something: the canvas is not empty.
      const painted = await bare.page.evaluate(() => {
        const canvas = document.querySelector('[data-role="stage"] canvas');
        if (!(canvas instanceof HTMLCanvasElement)) return -1;
        const context = canvas.getContext('2d');
        if (context === null) return -2;
        const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let lit = 0;
        for (let index = 0; index < data.length; index += 4 * 97) if ((data[index] ?? 0) + (data[index + 1] ?? 0) + (data[index + 2] ?? 0) > 30) lit += 1;
        return lit;
      });
      expect(painted).toBeGreaterThan(0);
      const artErrors = bare.consoleErrors.filter((line) => !/ERR_FAILED|Failed to load resource/.test(line));
      fact(`client-degraded: no art at all: online in ${String(onlineMs)} ms, a round played (${end.type}), canvas painted (${String(painted)} lit samples), ${String(bare.consoleErrors.length)} console errors of which ${String(artErrors.length)} not about the refused files ${JSON.stringify(artErrors.slice(0, 3))}`);
      expect(artErrors).toEqual([]);
      await bare.close();
      // Back to one page for Jon: the first takes the game back.
      await game.page.click('[data-role="blocker-action"]').catch(() => undefined);
      await game.waitOnline(30_000);
    }, 300_000);

    it('every art file 8 s late: the panels are usable before any image arrives, and the images come in later without disturbing the round', async () => {
      const slow = await openPage({ delayArt: { files: artFiles(), ms: 8_000 }, recordResponses: true });
      const openedAt = Date.now();
      await slow.goto();
      await slow.waitOnline(30_000);
      const onlineMs = Date.now() - openedAt;
      await slow.page.waitForFunction((selector) => !(document.querySelector(selector) as HTMLInputElement | null)?.disabled, slow.panel(1, 'amount'), { timeout: 30_000 });
      const playableMs = Date.now() - openedAt;
      const artBeforePlayable = slow.responses.filter((response) => response.url.includes('/art/') && response.at - openedAt < playableMs).length;
      const round = await slow.freshBetting();
      const accepted = await slow.bet(1, 1_000);
      expect(accepted.roundId).toBe(round.roundId);
      await slow.roundEnd(round.roundId);
      await until('the art arrived', () => slow.responses.filter((response) => response.url.includes('/art/')).length >= 5, 30_000, 100);
      await checkMoney('with slow art', slow);
      fact(`client-degraded: art 8 s late: online in ${String(onlineMs)} ms, bet panel usable in ${String(playableMs)} ms with ${String(artBeforePlayable)} image(s) arrived; ${String(slow.consoleErrors.length)} console errors`);
      expect(playableMs).toBeLessThan(8_000);
      expect(slow.consoleErrors).toEqual([]);
      await slow.close();
      await game.page.click('[data-role="blocker-action"]').catch(() => undefined);
      await game.waitOnline(30_000);
    }, 300_000);
  });

  describe('the phone, 360 x 740, touch', () => {
    let phone: GamePage;
    beforeAll(async () => {
      phone = await openPage({ viewport: { width: 360, height: 740 }, mobile: true });
      await phone.goto();
      await phone.waitOnline(30_000);
      await phone.freshBetting();
    }, 120_000);
    afterAll(async () => {
      await phone.close();
      await game.page.click('[data-role="blocker-action"]').catch(() => undefined);
      await game.waitOnline(30_000);
    }, 60_000);

    // EC-67 (Inès): styles.css, `@media (max-width: 560px) { .foot span:first-child { display: none } }`.
    it.fails('EC-67 — "argent fictif" and "18+" should be shown on a phone as they are on a computer', async () => {
      const shown = await phone.page.evaluate(() => [...document.querySelectorAll('body *')].filter((node) => node.children.length === 0 && /argent fictif/.test(node.textContent ?? '') && /18\+/.test(node.textContent ?? '') && node.checkVisibility()).length);
      expect(shown).toBeGreaterThan(0);
    });

    // EC-68 (Inès): touch targets of 28 to 43 px on a phone.
    it.fails('EC-68 — every touch target of the phone screen should be at least 44 x 44 px', async () => {
      const small = await phone.page.evaluate(() =>
        [...document.querySelectorAll('button, input')]
          .filter((node): node is HTMLElement => node instanceof HTMLElement && node.checkVisibility())
          .map((node) => (node instanceof HTMLInputElement && node.type === 'checkbox' ? (node.closest('label') ?? node) : node))
          .map((node) => ({ role: node.getAttribute('data-role') ?? node.className, rect: node.getBoundingClientRect() }))
          .filter((entry) => entry.rect.width > 2 && (entry.rect.height < 44 || entry.rect.width < 44))
          .map((entry) => `${entry.role} ${String(Math.round(entry.rect.width))}x${String(Math.round(entry.rect.height))}`),
      );
      fact(`client-degraded: phone touch targets under 44 px: ${String(small.length)} — ${JSON.stringify([...new Set(small)])}`);
      expect(small).toEqual([]);
    });
  });

  it('every page of the file: no frame outside the protocol, no console error on the main page', () => {
    for (const page of pages) expect(page.validated().foreign).toEqual([]);
    expect(game.consoleErrors).toEqual([]);
  });

  const PLAYERS = [JON];
  const OPENING_OF = (_playerId: string): number => OPENING;

  it('SUMMARY — rounds, bets, francs moved and the gap between the five counts, for TEST-REPORT §15', async () => {
    await settled();
    const database = await stack.database();
    const lines: string[] = [];
    for (const playerId of PLAYERS) {
      const sum = (type: string): number => database.walletTx.filter((tx) => tx.playerId === playerId && tx.type === type && tx.status === 'SUCCEEDED').reduce((total, tx) => total + tx.amount, 0);
      const bets = database.bets.filter((bet) => bet.playerId === playerId);
      const byStatus = Object.fromEntries([...new Set(bets.map((bet) => bet.status))].map((status) => [status, bets.filter((bet) => bet.status === status).length]));
      const counts = [await stack.walletBalance(playerId), stack.ledgerBalance(playerId), database.balanceFromBets(playerId, OPENING_OF(playerId)), database.balanceFromWalletTx(playerId, OPENING_OF(playerId))];
      lines.push(`${playerId}: ${String(bets.length)} bets ${JSON.stringify(byStatus)}, debits ${String(sum('DEBIT'))} F, credits ${String(sum('CREDIT'))} F, rollbacks ${String(sum('ROLLBACK'))} F, balance ${String(counts[0])} F, gap ${String(Math.max(...counts) - Math.min(...counts))} F`);
      expect(new Set(counts).size).toBe(1);
    }
    fact(`client-degraded: ${String(database.rounds.length)} rounds in the database (${String(database.rounds.filter((row) => row.voided).length)} voided); ${lines.join(' ; ')}`);
  });
});
