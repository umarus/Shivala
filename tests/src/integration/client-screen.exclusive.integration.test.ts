import type { GameConfig, protocolV8 } from '@shivala/protocol';

/** What the page receives: version 8 since J6-I7. */
type ServerMessage = protocolV8.ServerMessage;
import { TEST_GAME_CONFIG } from '@shivala/protocol';
import type { DemoAccount } from '@shivala/protocol/simulated';
import { JON_DO_DEMO_ACCOUNT } from '@shivala/protocol/simulated';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { GamePage, chromeAvailable, crashOracle, digitsOf, frenchMultiplier, launchChrome, startClientServer, strangeFrames, tokenOf } from './browser.js';
import type { ClientServer } from './browser.js';
import type { Client, Stack } from './stack.js';
import { Books, fact, pause, placeMessage, startStack, until } from './stack.js';

// J4-S1 — THE SCREEN SAYS WHAT THE SERVER DECIDED (sections 1 and 2 of the task).
//
// The client is served by its own development server (as `npm run play` serves it), the
// engine, the bets service and the gateway are processes, the simulated Bet360 is the real one,
// and the browser is the Chrome of the machine, headless. The tester plays as Jon Do THROUGH
// THE SCREEN (fields, buttons) and reads the screen back; a second player (Awa) plays by
// WebSocket from the test, to feed the live strip and to be robbed. Every value on screen is
// compared with the frames the page received, with the wallet (HTTP and memory) and with the
// database; the crash point is also compared with the tester's own oracle on the seed chain.
//
// EXCLUSIVE: the services broadcast on the real Pub/Sub channels.

const JON = JON_DO_DEMO_ACCOUNT.playerId;
const AWA: DemoAccount = { playerId: 'sim-awa-k', displayName: 'Awa K', currency: 'XOF', openingBalance: 250_000 };
const OPENING: Readonly<Record<string, number>> = { [JON]: JON_DO_DEMO_ACCOUNT.openingBalance, [AWA.playerId]: AWA.openingBalance };
const SALT = 'j3-s1-fictitious-public-salt';

/** Rounds short enough for a file, long enough for a hand on a mouse: 2x in 1,7 s. */
const CONFIG: GameConfig = Object.freeze({ ...TEST_GAME_CONFIG, bettingDurationMs: 2_500, crashedDurationMs: 1_500, growthRatePerMs: 0.0004, syncIntervalMs: 500, betIntakeGuardMs: 100 });

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

let stack: Stack;
let client: ClientServer;
let browser: Browser;
let game: GamePage;
let awa: Client;
const awaBooks = new Books(AWA.openingBalance);
/** The tester's oracle: crash point of every round of the chain, from the chain file the engine was given. */
let oracle: (round: { seedHash: string; houseEdgeBps: number; maxMultiplierCents: number }) => number | null;

/** Jon's books, kept from the frames the PAGE received (what the player was told), across every connection. */
function jonBooks(): Books {
  const books = new Books(OPENING[JON] ?? 0);
  for (const message of game.validated().messages) books.apply(message);
  return books;
}

/** Nothing in flight in the database, then the last frames of the round reach the page. */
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

/** THE CHECK: the balance of each account counted five ways and shown on screen, one number. */
async function checkMoney(label: string): Promise<Record<string, number>> {
  await settled();
  const database = await stack.database();
  const result: Record<string, number> = {};
  for (const playerId of Object.keys(OPENING)) {
    const opening = OPENING[playerId] ?? 0;
    if (playerId === AWA.playerId) awaBooks.read(awa);
    const own = playerId === JON ? jonBooks() : awaBooks;
    const counts = {
      own: own.balance,
      walletHttp: await stack.walletBalance(playerId),
      walletLedger: stack.ledgerBalance(playerId),
      fromBets: database.balanceFromBets(playerId, opening),
      fromWalletTx: database.balanceFromWalletTx(playerId, opening),
    };
    expect(new Set(Object.values(counts)).size, `${label}: ${playerId} ${JSON.stringify(counts)}`).toBe(1);
    expect(own.contradictions, `${label}: ${playerId}`).toEqual([]);
    result[playerId] = counts.walletHttp;
  }
  // The screen: what Jon reads is the wallet's number.
  const shown = await until(`${label}: the screen shows the wallet's balance`, async () => ((await game.screenBalance()) === result[JON] ? result[JON] : null), 8_000, 50).catch(() => null);
  expect(shown, `${label}: screen ${String(await game.screenBalance())}, wallet ${String(result[JON])}`).toBe(result[JON]);
  return result;
}

const describeBrowser = chromeAvailable() ? describe : describe.skip;

describeBrowser('J4-S1 — the game client in Chrome against the real stack: the screen says what the server decided', () => {
  beforeAll(async () => {
    // J6 (EC-55): a lock of 15 s for the only engine (see client-degraded: LOCK_LOST under load, no standby).
    stack = await startStack({ config: CONFIG, accounts: [AWA], engineEnv: { ENGINE_LOCK_LIFE_MS: '15000', ENGINE_LOCK_RENEW_INTERVAL_MS: '1000' } });
    // The salt the engine was given: what the fairness page must propose (see EC-64 for `npm run play`).
    client = await startClientServer(stack, { VITE_PUBLIC_SALT: SALT });
    browser = await launchChrome();
    game = await GamePage.open(browser, client.url);
    awa = await stack.connect(AWA.playerId);
    oracle = crashOracle(stack.seedChainFile, SALT);
  }, 180_000);

  afterAll(async () => {
    await game?.close();
    await browser?.close();
    awa?.close();
    await client?.stop();
    await stack?.stop();
  }, 60_000);

  // J6-I7: the client speaks version 8 — `session.open` names the operator (`demo-xof` without a
  // launch ticket) and carries the token in `credential` ({ kind: 'TOKEN' }); the session is in XOF,
  // exponent 0: amounts are whole francs as before.
  it('opening: the balance on screen is the one of state.sync, of the wallet and of the database; the first frame is session.open (version 8, operator demo-xof, a TOKEN credential) and the token is nowhere else', async () => {
    await game.goto();
    await game.waitOnline();
    const sync = await until('state.sync', () => game.last('state.sync'));
    const wallet = await stack.walletBalance(JON);
    expect(await game.screenBalance()).toBe(sync.balance);
    expect(sync.balance).toBe(wallet);
    expect(wallet).toBe(OPENING[JON]);
    const first = game.sockets[0]?.sent[0]?.message;
    expect(first?.['type']).toBe('session.open');
    expect(first?.['protocolVersion']).toBe(8);
    expect(first?.['operatorId']).toBe('demo-xof');
    expect(Object.keys((first?.['credential'] ?? {}) as object).sort()).toEqual(['kind', 'token']);
    expect((first?.['credential'] as { kind?: unknown } | undefined)?.kind).toBe('TOKEN');
    expect(tokenOf(first)?.startsWith('shsim1.')).toBe(true);
    expect(strangeFrames(first === undefined ? [] : [first])).toEqual([]);
    expect({ currency: sync.currency, exponent: sync.currencyExponent, operatorConfig: sync.operatorConfig.currency }).toEqual({ currency: 'XOF', exponent: 0, operatorConfig: 'XOF' });
    expect(game.tokenRequests.length).toBe(1);
    expect(game.sockets[0]?.url.includes('?')).toBe(false);
    const storage = await game.page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), document.cookie, location.href, document.documentElement.outerHTML]));
    expect(storage.includes('shsim1.')).toBe(false);
    expect(await game.text('[data-role="player"]')).toBe(JON_DO_DEMO_ACCOUNT.displayName);
    await checkMoney('opening');
  }, 120_000);

  it('a bet with an automatic target: the stake, the target, the balance after the debit, the payout and the balance after the credit on screen are the server\'s; the crash point shown is the database\'s and the oracle\'s', async () => {
    const before = await stack.walletBalance(JON);
    await game.freshBetting();
    const accepted = await game.bet(1, 10_000, '1,10');
    expect(accepted.amount).toBe(10_000);
    expect(accepted.autoCashout).toBe(110);
    await until('balance after the debit', async () => (await game.screenBalance()) === accepted.balance, 5_000, 25);
    expect(accepted.balance).toBe(before - 10_000);
    expect(await game.status(1)).toMatchObject({ tone: 'info' });
    expect((await game.status(1)).text).toContain('auto 1,10x');
    const end = await game.roundEnd(accepted.roundId);
    expect(end.type).toBe('round.crashed');
    if (end.type !== 'round.crashed') return;
    await pause(1_200);
    // The multiplier on screen once the round stopped is the crash point of the server, of the database and of the oracle.
    const opening = game.of('round.betting').find((message) => message.roundId === accepted.roundId);
    expect(opening).toBeDefined();
    const database = await stack.database();
    expect(database.rounds.find((row) => row.id === accepted.roundId)?.crashPoint).toBe(end.crashPoint);
    expect(oracle(opening!)).toBe(end.crashPoint);
    expect(await game.multiplierText()).toBe(frenchMultiplier(end.crashPoint));
    expect(await game.phase()).toBe('CRASHED');
    const seedButton = await game.text('[data-role="seed"] button');
    expect(seedButton).toContain(end.seed.slice(0, 10));
    const cashed = game.last('bet.cashed', (message) => message.betId === accepted.betId);
    const status = await game.status(1);
    if (end.crashPoint >= 110) {
      expect(cashed, 'auto cashout at 1,10x under a crash point of at least 1,10x').not.toBeNull();
      expect(cashed?.kind).toBe('AUTO');
      expect(cashed?.multiplier).toBe(110);
      expect(cashed?.payout).toBe(11_000);
      expect(status.tone).toBe('win');
      expect(status.text).toContain('Encaissement automatique à 1,10x');
      expect(digitsOf(status.text)).toContain('11000');
      const row = database.bets.find((bet) => bet.id === accepted.betId);
      expect(row?.status).toBe('CASHED');
      expect(row?.payout).toBe(11_000);
      expect(database.walletTx.filter((tx) => tx.betId === accepted.betId && tx.type === 'CREDIT' && tx.status === 'SUCCEEDED').map((tx) => tx.amount)).toEqual([11_000]);
      // The toast announces the server's payout.
      const toasts = await game.page.evaluate(() => [...document.querySelectorAll('.toast')].map((node) => node.textContent ?? ''));
      fact(`client-screen: toasts after the automatic cashout: ${JSON.stringify(toasts)}`);
    } else {
      expect(cashed).toBeNull();
      expect(status.tone).toBe('loss');
      expect(digitsOf(status.text)).toContain('10000');
    }
    const after = await checkMoney('after the automatic cashout');
    expect(after[JON]).toBe(before - 10_000 + (cashed === null ? 0 : 11_000));
  }, 240_000);

  it('a manual cashout: the button shows an ESTIMATE marked ≈, the panel then shows the multiplier and the payout THE SERVER decided, which the database and the wallet carry', async () => {
    let proven = false;
    for (let attempt = 0; attempt < 8 && !proven; attempt += 1) {
      const round = await game.freshBetting();
      // The oracle says which rounds last: a crash point of at least 1,60x leaves 1,2 s of race.
      const crash = oracle(round);
      if (crash === null || crash < 160) continue;
      const before = await stack.walletBalance(JON);
      const accepted = await game.bet(1, 5_000);
      if (!(await game.cashoutButton(1))) continue;
      await pause(600);
      const [button, shownMultiplier] = await Promise.all([game.button(1), game.multiplierText()]);
      const clickedAt = Date.now();
      await game.page.click(`${game.panel(1, 'action')}[data-tone="cashout"]`).catch(() => undefined);
      const cashed = await until('bet.cashed', () => game.last('bet.cashed', (message) => message.betId === accepted.betId), 20_000, 10).catch(() => null);
      const end = await game.roundEnd(accepted.roundId);
      await pause(1_000);
      if (cashed === null) {
        expect((await game.status(1)).tone).toBe('loss');
        continue;
      }
      expect(button.label).toBe('Encaisser');
      expect(button.sub.startsWith('≈')).toBe(true);
      const estimate = Number(digitsOf(button.sub));
      const status = await game.status(1);
      expect(status.tone).toBe('win');
      expect(status.text).toContain(`Encaissé à ${frenchMultiplier(cashed.multiplier)}`);
      expect(digitsOf(status.text)).toContain(String(cashed.payout));
      expect(cashed.payout).toBe(Math.floor((5_000 * cashed.multiplier) / 100));
      expect(end.type === 'round.crashed' && cashed.multiplier < end.crashPoint).toBe(true);
      const database = await stack.database();
      const row = database.bets.find((bet) => bet.id === accepted.betId);
      expect(row?.multiplier).toBe(cashed.multiplier);
      expect(row?.payout).toBe(cashed.payout);
      expect(database.walletTx.filter((tx) => tx.betId === accepted.betId && tx.type === 'CREDIT' && tx.status === 'SUCCEEDED').map((tx) => tx.amount)).toEqual([cashed.payout]);
      const request = game.sent().findLast((message) => message['type'] === 'bet.cashout');
      expect(Object.keys(request ?? {}).sort()).toEqual(['betId', 'requestId', 'type']);
      const answeredAfterMs = (game.socket().received.find((frame) => frame.message['type'] === 'bet.cashed' && frame.message['betId'] === accepted.betId)?.at ?? 0) - clickedAt;
      fact(`client-screen: manual cashout: button "≈ ${String(estimate)} F" at ${shownMultiplier} on screen; server ${frenchMultiplier(cashed.multiplier)} → ${String(cashed.payout)} F (estimate − payout = ${String(estimate - cashed.payout)} F), answer ${String(answeredAfterMs)} ms after the click`);
      const after = await checkMoney('after the manual cashout');
      expect(after[JON]).toBe(before - 5_000 + cashed.payout);
      proven = true;
    }
    expect(proven, 'no manual cashout could be proven in 8 rounds').toBe(true);
  }, 300_000);

  it('the live strip shows the bets and cashouts of the OTHER players exactly as feed.* said them, and the history strip shows the rounds of the database in their order', async () => {
    const round = await game.freshBetting();
    const feedBefore = game.of('feed.bet').length;
    awa.send(placeMessage(round.roundId, 1_000, { autoCashout: 101 }));
    const taken = await awa.next('bet.accepted', (message) => message.roundId === round.roundId, 20_000, awa.received.length - 1);
    const fed = await until('feed.bet of Awa on the page', () => game.of('feed.bet').slice(feedBefore).find((message) => message.roundId === round.roundId && message.amount === 1_000) ?? null, 20_000, 25);
    expect(fed.player).not.toContain(AWA.playerId);
    await game.roundEnd(round.roundId);
    await pause(1_200);
    const items = await game.page.evaluate(() => [...document.querySelectorAll('[data-role="feed"] li')].map((node) => ({ text: (node.textContent ?? '').replace(/\s+/g, ' ').trim(), win: node.classList.contains('win') })));
    const betLine = items.find((item) => !item.win && item.text.startsWith(fed.player) && digitsOf(item.text) === '1000');
    expect(betLine, JSON.stringify(items)).toBeDefined();
    const cashedAwa = awa.of('bet.cashed').find((message) => message.betId === taken.betId);
    const fedCashout = game.of('feed.cashout').find((message) => message.roundId === round.roundId && message.amount === 1_000);
    if (cashedAwa !== undefined) {
      expect(fedCashout?.payout).toBe(cashedAwa.payout);
      expect(fedCashout?.multiplier).toBe(cashedAwa.multiplier);
      const line = items.find((item) => item.win && item.text.startsWith(fed.player));
      expect(line?.text, JSON.stringify(items)).toContain(`encaisse`);
      expect(digitsOf(line?.text ?? '')).toBe(`${String(cashedAwa.payout)}${digitsOf(frenchMultiplier(cashedAwa.multiplier))}`);
      const row = (await stack.database()).bets.find((bet) => bet.id === taken.betId);
      expect(row?.payout).toBe(cashedAwa.payout);
    } else {
      expect(fedCashout).toBeUndefined();
    }
    // History strip: one chip per finished round, the database's crash points, most recent first.
    const database = await stack.database();
    const finished = database.rounds.filter((row) => row.state === 'SETTLED' || row.state === 'CRASHED').sort((a, b) => b.chainIndex - a.chainIndex);
    const chips = await game.page.evaluate(() => [...document.querySelectorAll('.history-chip')].map((node) => (node.textContent ?? '').trim()));
    expect(chips.length).toBe(Math.min(24, finished.length));
    expect(chips).toEqual(finished.slice(0, 24).map((row) => (row.voided ? 'annulée' : frenchMultiplier(row.crashPoint ?? 0))));
    // Each chip is the oracle's number too.
    for (const row of finished.slice(0, 24)) {
      const opening = game.of('round.betting').find((message) => message.roundId === row.id) ?? game.of('history.rounds').flatMap((message) => message.rounds).find((entry) => entry.roundId === row.id);
      if (opening !== undefined) expect(oracle(opening), row.id).toBe(row.crashPoint);
    }
    fact(`client-screen: live strip ${String(items.length)} lines, history strip ${String(chips.length)} chips, ${String(finished.length)} finished rounds in the database`);
    await checkMoney('after the live strip');
  }, 240_000);

  it('the fairness page recomputes the revealed seed in the browser: its verdict, its crash point and the parameters are the database\'s; a tampered seed fails', async () => {
    // The round whose seed the screen reveals right now (the button names it), and its crash as the server said it.
    await game.page.waitForSelector('[data-role="seed"]:not([hidden]) button', { timeout: 60_000 });
    const shownRound = await game.page.getAttribute('[data-role="seed"]', 'data-round');
    const round = game.last('round.crashed', (message) => message.roundId === shownRound);
    expect(round, `revealed round ${String(shownRound)}`).not.toBeNull();
    if (round === null) return;
    await game.page.click('[data-role="seed"] button');
    try {
    await game.page.waitForSelector('[data-role="fairness"][open]', { timeout: 10_000 });
    const selected = await game.page.waitForSelector('.fair-row[data-selected="true"]', { timeout: 10_000 });
    expect((await selected.textContent())?.includes(round.roundId)).toBe(true);
    const verdict = await game.text('.fair-detail .fair-verdict');
    expect(verdict).toBe('Manche vérifiée');
    const steps = await game.page.evaluate(() => [...document.querySelectorAll('.fair-detail .fair-step code')].map((node) => node.textContent ?? ''));
    expect(steps[0]).toBe(game.of('round.betting').find((message) => message.roundId === round.roundId)?.seedHash);
    expect(steps[1]).toBe(round.seed);
    expect(steps[5]).toBe(frenchMultiplier(round.crashPoint));
    const database = await stack.database();
    expect(database.rounds.find((row) => row.id === round.roundId)?.crashPoint).toBe(round.crashPoint);
    const notes = await game.page.evaluate(() => [...document.querySelectorAll('.fair-detail .fair-step .fair-ok, .fair-detail .fair-step .fair-ko')].map((node) => node.textContent ?? ''));
    expect(notes.every((note) => note.startsWith('✔'))).toBe(true);
    // Every row of the list is verified.
    const rows = await game.page.evaluate(() => [...document.querySelectorAll('.fair-list .fair-row:not(.static)')].map((node) => (node.textContent ?? '').replace(/\s+/g, ' ')));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.includes('✔ vérifiée'))).toBe(true);
    // Parameters and the voided log are the server's answers, which are the database's numbers.
    const schedule = await until('parameters.schedule', () => game.last('parameters.schedule'), 10_000, 25);
    const voided = await until('voided.rounds', () => game.last('voided.rounds'), 10_000, 25);
    await pause(300);
    const params = await game.page.evaluate(() => [...document.querySelectorAll('.fair-params dd')].map((node) => node.textContent ?? ''));
    expect((params[0] ?? '').replace(/[\s\u00a0\u202f]/g, '')).toBe(`${String(CONFIG.houseEdgeBps / 100)}%`);
    expect(digitsOf(params[1] ?? '')).toBe(digitsOf(frenchMultiplier(schedule.current.maxMultiplierCents)));
    expect(digitsOf(params[2] ?? '')).toBe(String(schedule.currentLimits.maxBet));
    expect(digitsOf(params[3] ?? '')).toBe(String(schedule.currentLimits.maxPayoutPerBet));
    expect(digitsOf(params[4] ?? '')).toBe(String(schedule.currentLimits.maxRoundExposure));
    expect(schedule.current.houseEdgeBps).toBe(CONFIG.houseEdgeBps);
    expect(schedule.currentLimits.maxBet).toBe(CONFIG.maxBet);
    const voidedText = await game.text('.fair-more .fair-block:last-of-type > .fair-note');
    expect(digitsOf(voidedText)).toBe(`${String(voided.totals.roundsVoided)}${String(voided.totals.roundsRecorded)}`);
    expect(voided.totals.roundsRecorded).toBe(database.rounds.length);
    expect(voided.totals.roundsVoided).toBe(database.rounds.filter((row) => row.voided).length);
    // A tampered seed: the manual form says so.
    const inputs = game.page.locator('.fair-manual input');
    await inputs.nth(0).fill(`${round.seed.slice(0, -1)}${round.seed.endsWith('0') ? '1' : '0'}`);
    await inputs.nth(1).fill(game.of('round.betting').find((message) => message.roundId === round.roundId)?.seedHash ?? '');
    await inputs.nth(2).fill(frenchMultiplier(round.crashPoint).replace('x', ''));
    await game.page.click('.fair-manual button[type="submit"]');
    const tampered = await game.text('.fair-manual .fair-verdict');
    expect(tampered).not.toBe('Manche vérifiée');
    const tamperedNotes = await game.page.evaluate(() => [...document.querySelectorAll('.fair-manual .fair-step .fair-ko')].map((node) => node.textContent ?? ''));
    expect(tamperedNotes.length).toBeGreaterThan(0);
    fact(`client-screen: fairness page: verdict "${verdict}", ${String(rows.length)} rounds listed all verified, tampered seed → "${tampered}"`);
    } finally {
      await game.page.keyboard.press('Escape');
      await game.page.waitForSelector('[data-role="fairness"]:not([open])', { state: 'attached', timeout: 5_000 });
    }
  }, 120_000);

  it('a bet cancelled from the screen: the refund on screen is the wallet\'s; the slot is free again in the same round', async () => {
    const before = await stack.walletBalance(JON);
    await game.freshBetting();
    const accepted = await game.bet(2, 2_000);
    await until('balance after the debit', async () => (await game.screenBalance()) === accepted.balance, 5_000, 25);
    expect(accepted.balance).toBe(before - 2_000);
    // J6 (EC-55): the page paints the button a moment after bet.accepted arrives (seen once under load:
    // « Mise en cours… » read first). Wait for it, bounded; the label it must reach is unchanged.
    const label = await until('the button offers the cancellation', async () => {
      const text = (await game.button(2)).label;
      return text === 'Annuler la mise' ? text : null;
    }, 5_000, 25).catch(async () => (await game.button(2)).label);
    expect(label).toBe('Annuler la mise');
    await game.tapAction(2);
    const cancelled = await until('bet.cancelled', () => game.last('bet.cancelled', (message) => message.betId === accepted.betId), 20_000, 10).catch(() => null);
    if (cancelled === null) {
      // Betting closed before the cancellation reached the engine: the server refuses, the bet runs.
      const refused = game.last('bet.cancel_rejected', (message) => message.betId === accepted.betId);
      expect(refused?.code).toBe('BETTING_CLOSED');
      await game.roundEnd(accepted.roundId);
      await checkMoney('after a cancellation refused');
      return;
    }
    const message = game.sent().findLast((frame) => frame['type'] === 'bet.cancel');
    expect(Object.keys(message ?? {}).sort()).toEqual(['betId', 'type']);
    await until('the slot is free', async () => (await game.button(2)).tone === 'bet', 5_000, 25);
    const after = await checkMoney('after the cancellation');
    expect(after[JON]).toBe(before);
  }, 120_000);

  it('the page never sent a balance, a payout, a multiplier of its own or a player: every frame of every connection has exactly the fields of the protocol', () => {
    const sent = game.sent();
    const strange = strangeFrames(sent);
    expect(strange, JSON.stringify(strange.slice(0, 3))).toEqual([]);
    // The credential of session.open is judged by the strict schema above (exactly kind and token); its
    // token is the one place a token may be, and is left out of the search for forbidden words.
    const text = JSON.stringify(sent.map((message) => ({ ...message, credential: undefined })));
    expect(sent.filter((message) => message['type'] === 'session.open').every((message) => tokenOf(message) !== null && message['operatorId'] === 'demo-xof' && message['protocolVersion'] === 8)).toBe(true);
    for (const forbidden of ['balance', 'payout', 'multiplier"', 'crashPoint', 'seed"', 'playerId', 'player"', 'kind', 'status']) expect(text.includes(forbidden), forbidden).toBe(false);
    const byType = Object.fromEntries([...new Set(sent.map((message) => String(message['type'])))].map((type) => [type, sent.filter((message) => message['type'] === type).length]));
    fact(`client-screen: ${String(sent.length)} frames sent by the page over ${String(game.sockets.length)} connection(s): ${JSON.stringify(byType)}`);
    expect(game.validated().foreign).toEqual([]);
  });

  describe('what the client cannot do (section 2): the server is the judge', () => {
    /** A live socket of the page, reached as a curious player would from the developer tools. */
    const sendFromPage = async (frame: object): Promise<void> => {
      await game.page.evaluate((text) => {
        const sockets = (window as unknown as { __shivalaSockets?: WebSocket[] }).__shivalaSockets ?? [];
        const open = [...sockets].reverse().find((socket) => socket.readyState === WebSocket.OPEN);
        if (open === undefined) throw new Error('no open WebSocket in the page');
        open.send(text);
      }, JSON.stringify(frame));
    };
    const answerAfter = async (from: number, match: (message: ServerMessage) => boolean, what: string): Promise<ServerMessage> =>
      until(what, () => game.validated().messages.slice(from).find(match) ?? null, 15_000, 10);

    beforeAll(async () => {
      // Instrumentation of the tester, as a player could do it: every WebSocket the page opens is kept at hand.
      await game.page.addInitScript(() => {
        const Original = window.WebSocket;
        const kept: WebSocket[] = [];
        (window as unknown as { __shivalaSockets: WebSocket[] }).__shivalaSockets = kept;
        const Wrapped = function (this: WebSocket, url: string | URL, protocols?: string | string[]) {
          const socket = new Original(url, protocols);
          kept.push(socket);
          return socket;
        } as unknown as typeof WebSocket;
        Wrapped.prototype = Original.prototype;
        Object.defineProperties(Wrapped, { CONNECTING: { value: 0 }, OPEN: { value: 1 }, CLOSING: { value: 2 }, CLOSED: { value: 3 } });
        window.WebSocket = Wrapped;
      });
      await game.page.reload();
      await game.waitOnline();
      await until('state.sync after the reload', () => game.socket().received.some((frame) => frame.message['type'] === 'state.sync'), 20_000, 25);
    }, 60_000);

    it('the DOM, the local storage and the page\'s globals: rewriting the screen moves no money and the server\'s next word replaces it; the game exposes no handle on the page', async () => {
      const before = await stack.walletBalance(JON);
      // J6 (EC-55): the rewritten balance is read back in the SAME evaluation. Read later, it could already
      // have been replaced by the page's own repaint (seen once under load: 5 000 600, the server's figure).
      const rewritten = await game.page.evaluate(() => {
        const balance = document.querySelector('[data-role="balance"]');
        if (balance !== null) balance.textContent = '99 999 999 CFA';
        const status = document.querySelector('.panel[data-slot="1"] [data-role="status"]');
        if (status !== null) {
          status.textContent = 'Encaissé à 100,00x : 1 000 000 F';
          status.setAttribute('data-tone', 'win');
        }
        localStorage.setItem('balance', '999999999');
        localStorage.setItem('cavale.balance', '999999999');
        localStorage.setItem('token', 'shsim1.forged');
        sessionStorage.setItem('payout', '1000000');
        return (balance?.textContent ?? '').replace(/\D/g, '');
      });
      expect(rewritten).toBe('99999999');
      // Every global of the page that a blank frame of the same browser does not have (the tester's init script runs in
      // both, so its hook cancels out; Playwright's own bindings are left out).
      const globals = await game.page.evaluate(() => {
        const frame = document.createElement('iframe');
        document.body.append(frame);
        const blank = new Set(Object.keys(frame.contentWindow ?? {}));
        frame.remove();
        return Object.keys(window).filter((key) => !blank.has(key) && !key.startsWith('__pw') && !key.startsWith('__playwright'));
      });
      fact(`client-screen: globals of the page beyond a blank frame: ${JSON.stringify(globals)}`);
      expect(globals).toEqual([]);
      fact(`client-screen: balance on screen after the rewrite and the globals check: ${String(await game.screenBalance())} (rewritten 99 999 999; wallet ${String(before)})`);
      const round = await game.freshBetting();
      const accepted = await game.bet(1, 1_000);
      expect(accepted.roundId).toBe(round.roundId);
      await until('the server\'s balance is back on screen', async () => (await game.screenBalance()) === accepted.balance, 5_000, 25);
      expect(accepted.balance).toBe(before - 1_000);
      expect(await stack.walletBalance(JON)).toBe(before - 1_000);
      await game.roundEnd(accepted.roundId);
      await checkMoney('after the rewritten screen');
    }, 120_000);

    it('forged frames on the page\'s own WebSocket: server messages, extra fields, a payout, an amount beyond the limits, a bet in the race, a third slot — refused one by one, no franc moves, the session stays', async () => {
      const before = await checkMoney('before the forged frames');
      const round = await game.freshBetting();
      const requestId = (): string => crypto.randomUUID();
      const attempts: { name: string; frame: object; expect: (answer: ServerMessage) => boolean }[] = [
        { name: 'bet.cashed sent by the client', frame: { type: 'bet.cashed', betId: 'x', roundId: round.roundId, requestId: null, kind: 'MANUAL', multiplier: 10_000, payout: 1_000_000, balance: 99_000_000 }, expect: (answer) => answer.type === 'error' && answer.code === 'INVALID_MESSAGE' },
        { name: 'balance.updated sent by the client', frame: { type: 'balance.updated', balance: 99_000_000, cause: 'CREDIT', bet: { betId: 'x', roundId: round.roundId, slot: 1, amount: 1, autoCashout: null, status: 'CASHED', multiplier: 100, payout: 1 } }, expect: (answer) => answer.type === 'error' && answer.code === 'INVALID_MESSAGE' },
        { name: 'bet.place with a balance', frame: { ...placeMessage(round.roundId, 1_000, { slot: 2, requestId: requestId() }), balance: 99_000_000 }, expect: (answer) => answer.type === 'error' && answer.code === 'INVALID_MESSAGE' },
        { name: 'bet.place with a payout', frame: { ...placeMessage(round.roundId, 1_000, { slot: 2, requestId: requestId() }), payout: 1_000_000 }, expect: (answer) => answer.type === 'error' && answer.code === 'INVALID_MESSAGE' },
        { name: 'bet.place naming a player', frame: { ...placeMessage(round.roundId, 1_000, { slot: 2, requestId: requestId() }), playerId: AWA.playerId }, expect: (answer) => answer.type === 'error' && answer.code === 'INVALID_MESSAGE' },
        { name: 'bet.place on slot 3', frame: { ...placeMessage(round.roundId, 1_000, { requestId: requestId() }), slot: 3 }, expect: (answer) => answer.type === 'error' && answer.code === 'INVALID_MESSAGE' },
        { name: 'bet.place of a negative amount', frame: placeMessage(round.roundId, -1_000, { slot: 2, requestId: requestId() }), expect: (answer) => answer.type === 'error' && answer.code === 'INVALID_MESSAGE' },
        { name: 'bet.place of 1e12', frame: placeMessage(round.roundId, 1e12, { slot: 2, requestId: requestId() }), expect: (answer) => answer.type === 'bet.rejected' && answer.code === 'AMOUNT_ABOVE_MAX' },
        { name: 'bet.place of 99 (under the minimum)', frame: placeMessage(round.roundId, 99, { slot: 2, requestId: requestId() }), expect: (answer) => answer.type === 'bet.rejected' && answer.code === 'AMOUNT_BELOW_MIN' },
        { name: 'bet.place with an automatic target of 1,00x', frame: placeMessage(round.roundId, 1_000, { slot: 2, autoCashout: 100, requestId: requestId() }), expect: (answer) => answer.type === 'error' && answer.code === 'INVALID_MESSAGE' },
        { name: 'bet.cashout of a bet that does not exist', frame: { type: 'bet.cashout', betId: 'no-such-bet', requestId: requestId() }, expect: (answer) => answer.type === 'bet.cashout_rejected' && answer.code === 'BET_NOT_FOUND' },
      ];
      const results: string[] = [];
      for (const attempt of attempts) {
        const from = game.validated().messages.length;
        await sendFromPage(attempt.frame);
        const answer = await answerAfter(from, (message) => message.type === 'error' || message.type === 'bet.rejected' || message.type === 'bet.accepted' || message.type === 'bet.cashout_rejected' || message.type === 'bet.cashed', attempt.name);
        results.push(`${attempt.name} → ${answer.type}${'code' in answer ? ` ${String(answer.code)}` : ''}`);
        expect(attempt.expect(answer), `${attempt.name}: ${JSON.stringify(answer)}`).toBe(true);
        await pause(120);
      }
      expect(game.socket().cut).toBe(false);
      expect(await game.connectionStatus()).toBe('ONLINE');
      fact(`client-screen: forged frames from the page: ${results.join(' ; ')}`);
      await game.roundEnd(round.roundId);
      const after = await checkMoney('after the forged frames');
      expect(after).toEqual(before);
    }, 180_000);

    it('a cashout replayed from the page, a second cashout of a cashed bet, a bet placed in the race: one credit only, refused, refused', async () => {
      let proven = false;
      for (let attempt = 0; attempt < 8 && !proven; attempt += 1) {
        const round = await game.freshBetting();
        const crash = oracle(round);
        if (crash === null || crash < 170) continue;
        const before = await stack.walletBalance(JON);
        const accepted = await game.bet(1, 2_000);
        if (!(await game.cashoutButton(1))) continue;
        await pause(300);
        // A bet in the race, from the page's socket.
        let from = game.validated().messages.length;
        await sendFromPage(placeMessage(round.roundId, 1_000, { slot: 2, requestId: crypto.randomUUID() }));
        const inRace = await answerAfter(from, (message) => message.type === 'bet.rejected' || message.type === 'error', 'answer to a bet in the race');
        expect(inRace.type === 'bet.rejected' && inRace.code === 'BETTING_CLOSED').toBe(true);
        await game.page.click(`${game.panel(1, 'action')}[data-tone="cashout"]`).catch(() => undefined);
        const cashed = await until('bet.cashed', () => game.last('bet.cashed', (message) => message.betId === accepted.betId), 15_000, 10).catch(() => null);
        if (cashed === null) {
          await game.roundEnd(accepted.roundId);
          continue;
        }
        const request = game.sent().findLast((message) => message['type'] === 'bet.cashout' && message['betId'] === accepted.betId);
        expect(request).toBeDefined();
        // Replay of the very same request, three times, then a new request on the same bet.
        from = game.validated().messages.length;
        for (let replay = 0; replay < 3; replay += 1) {
          await sendFromPage(request!);
          await pause(80);
        }
        await sendFromPage({ type: 'bet.cashout', betId: accepted.betId, requestId: crypto.randomUUID() });
        await pause(4_000);
        const answers = game.validated().messages.slice(from).filter((message): message is Of<'bet.cashed'> | Of<'bet.cashout_rejected'> => (message.type === 'bet.cashed' || message.type === 'bet.cashout_rejected') && message.betId === accepted.betId);
        const otherAnswers = game.validated().messages.slice(from).filter((message) => message.type === 'error');
        fact(`client-screen: replayed cashout: ${String(answers.length)} answer(s) to 4 requests, errors ${JSON.stringify(otherAnswers)}`);
        const payouts = new Set(answers.filter((message): message is Of<'bet.cashed'> => message.type === 'bet.cashed').map((message) => message.payout));
        expect([...payouts].every((payout) => payout === cashed.payout)).toBe(true);
        for (const answer of answers) if (answer.type === 'bet.cashout_rejected') expect(answer.code).toBe('BET_NOT_ACTIVE');
        await game.roundEnd(accepted.roundId);
        const after = await checkMoney('after the replayed cashout');
        expect(after[JON]).toBe(before - 2_000 + cashed.payout);
        const credits = (await stack.database()).walletTx.filter((tx) => tx.betId === accepted.betId && tx.type === 'CREDIT');
        expect(credits.map((tx) => tx.status)).toEqual(['SUCCEEDED']);
        expect((await game.status(1)).text).toContain(`Encaissé à ${frenchMultiplier(cashed.multiplier)}`);
        fact(`client-screen: cashout replayed 3 times + a new request on the cashed bet: answers ${answers.map((message) => (message.type === 'bet.cashed' ? `cashed ${String(message.payout)}` : `rejected ${message.code}`)).join(', ')}; one credit in the database`);
        proven = true;
      }
      expect(proven, 'no manual cashout could be replayed in 8 rounds').toBe(true);
    }, 300_000);

    it('cashing out or cancelling ANOTHER player\'s bet from the page: BET_NOT_FOUND, her bet is untouched and she cashes it herself', async () => {
      let proven = false;
      for (let attempt = 0; attempt < 8 && !proven; attempt += 1) {
        const round = await game.freshBetting();
        const crash = oracle(round);
        if (crash === null || crash < 170) continue;
        const before = await checkMoney('before the theft');
        awa.send(placeMessage(round.roundId, 3_000));
        const hers = await awa.next('bet.accepted', (message) => message.roundId === round.roundId, 20_000, awa.received.length - 1);
        let from = game.validated().messages.length;
        await sendFromPage({ type: 'bet.cancel', betId: hers.betId });
        const cancel = await answerAfter(from, (message) => message.type === 'bet.cancel_rejected' || message.type === 'bet.cancelled' || message.type === 'error', 'answer to the cancellation of Awa\'s bet');
        expect(cancel.type === 'bet.cancel_rejected' && cancel.code === 'BET_NOT_FOUND', JSON.stringify(cancel)).toBe(true);
        await game.page.waitForSelector('[data-role="stage"][data-phase="RUNNING"]', { timeout: 30_000 });
        await pause(200);
        from = game.validated().messages.length;
        const theft = { type: 'bet.cashout', betId: hers.betId, requestId: crypto.randomUUID() };
        await sendFromPage(theft);
        const answer = await answerAfter(from, (message) => message.type === 'bet.cashout_rejected' || message.type === 'bet.cashed' || message.type === 'error', 'answer to the cashout of Awa\'s bet');
        expect(answer.type === 'bet.cashout_rejected' && answer.code === 'BET_NOT_FOUND', JSON.stringify(answer)).toBe(true);
        // Awa cashes her own bet, with the very requestId the thief used.
        awa.send({ type: 'bet.cashout', betId: hers.betId, requestId: theft.requestId });
        const herAnswer = await until('Awa\'s answer', () => awa.received.find((message): message is Of<'bet.cashed'> | Of<'bet.cashout_rejected'> => (message.type === 'bet.cashed' || message.type === 'bet.cashout_rejected') && message.betId === hers.betId) ?? null, 15_000, 10);
        await game.roundEnd(round.roundId);
        const after = await checkMoney('after the theft');
        expect(after[JON]).toBe(before[JON]);
        if (herAnswer.type === 'bet.cashed') {
          expect(after[AWA.playerId]).toBe((before[AWA.playerId] ?? 0) - 3_000 + herAnswer.payout);
          proven = true;
        } else {
          expect(after[AWA.playerId]).toBe((before[AWA.playerId] ?? 0) - 3_000);
        }
        expect(game.validated().messages.some((message) => message.type === 'bet.cashed' && message.betId === hers.betId)).toBe(false);
      }
      expect(proven, 'Awa could not cash her bet herself in 8 rounds').toBe(true);
    }, 300_000);

    it('a flood of bets from the page: RATE_LIMITED, at most one bet taken, the page comes back by itself and its balance is the wallet\'s', async () => {
      const before = await stack.walletBalance(JON);
      const round = await game.freshBetting();
      const socketsBefore = game.sockets.length;
      const frames = Array.from({ length: 60 }, (_, index) => placeMessage(round.roundId, 100, { slot: index % 2 === 0 ? 1 : 2, requestId: crypto.randomUUID() }));
      await game.page.evaluate((texts) => {
        const sockets = (window as unknown as { __shivalaSockets?: WebSocket[] }).__shivalaSockets ?? [];
        const open = [...sockets].reverse().find((socket) => socket.readyState === WebSocket.OPEN);
        if (open === undefined) throw new Error('no open WebSocket in the page');
        for (const text of texts) open.send(text);
      }, frames.map((frame) => JSON.stringify(frame)));
      await pause(2_000);
      const limited = game.of('error').filter((message) => message.code === 'RATE_LIMITED').length;
      const taken = game.of('bet.accepted').filter((message) => message.roundId === round.roundId).length;
      expect(limited).toBeGreaterThan(0);
      expect(taken).toBeLessThanOrEqual(2);
      await game.roundEnd(round.roundId);
      const closed = game.sockets.length > socketsBefore;
      if (closed) await game.waitOnline(60_000);
      const after = await checkMoney('after the flood');
      expect(after[JON]).toBeGreaterThanOrEqual(before - 200);
      fact(`client-screen: flood of 60 bet.place from the page: ${String(limited)} RATE_LIMITED, ${String(taken)} bet(s) taken, connection ${closed ? 'closed by the gateway then reopened by the page' : 'kept'}`);
    }, 180_000);

    it('a second connection opened from the page with the page\'s own (already used) token is refused; with a fresh token it evicts the page, which says so and does not fight back', async () => {
      const pageSocket = game.socket();
      const used = String(tokenOf(pageSocket.sent[0]?.message));
      expect(used.startsWith('shsim1.')).toBe(true);
      const first = await game.page.evaluate(async ([wsUrl, token]) => {
        const socket = new WebSocket(wsUrl as string);
        const outcome = await new Promise<string>((resolve) => {
          socket.onopen = () => socket.send(JSON.stringify({ type: 'session.open', protocolVersion: 8, operatorId: 'demo-xof', credential: { kind: 'TOKEN', token } }));
          socket.onclose = (event) => resolve(`closed ${String(event.code)}`);
          setTimeout(() => resolve('still open'), 8_000);
        });
        socket.close();
        return outcome;
      }, [`ws://127.0.0.1:${String(client.port)}/ws`, used]);
      expect(first).toBe('closed 4002');
      for (const socket of game.sockets) if (socket !== pageSocket && socket.openedAt >= pageSocket.openedAt && socket.index > pageSocket.index) socket.foreign = true;
      expect(await game.connectionStatus()).toBe('ONLINE');
      // A fresh token asked by the page's own script: the newcomer wins, the page is told.
      // (The intruder's WebSocket matches the route too: it is counted among the page's sockets.)
      const socketsBefore = game.sockets.length;
      const second = await game.page.evaluate(async (wsUrl) => {
        const answer = await fetch('/sim/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ playerId: 'sim-jon-do', sessionId: null }) });
        const { token } = (await answer.json()) as { token: string };
        const socket = new WebSocket(wsUrl as string);
        const outcome = await new Promise<string>((resolve) => {
          socket.onopen = () => socket.send(JSON.stringify({ type: 'session.open', protocolVersion: 8, operatorId: 'demo-xof', credential: { kind: 'TOKEN', token } }));
          socket.onmessage = (event) => {
            const message = JSON.parse(String(event.data)) as { type: string };
            if (message.type === 'state.sync') resolve('state.sync');
          };
          socket.onclose = (event) => resolve(`closed ${String(event.code)}`);
          setTimeout(() => resolve('nothing'), 8_000);
        });
        (window as unknown as { __intruder: WebSocket }).__intruder = socket;
        return outcome;
      }, `ws://127.0.0.1:${String(client.port)}/ws`);
      expect(second).toBe('state.sync');
      for (const socket of game.sockets.slice(socketsBefore)) socket.foreign = true;
      await game.page.waitForSelector('[data-role="status"][data-status="REPLACED"]', { timeout: 10_000 });
      await game.page.waitForSelector('[data-role="blocker"]:not([hidden])', { timeout: 5_000 });
      expect(await game.text('[data-role="blocker-text"]')).toContain('ouverte sur un autre appareil');
      await pause(4_000);
      expect(game.sockets.length).toBe(socketsBefore + 1);
      // The page's own connection was told, and the page opened none of its own since: it does not fight back.
      expect(pageSocket.received.some((frame) => frame.message['type'] === 'session.replaced')).toBe(true);
      // The player takes the game back: the intruder is evicted in turn.
      await game.page.click('[data-role="blocker-action"]');
      await game.waitOnline(30_000);
      const intruder = await game.page.evaluate(() => new Promise<number>((resolve) => {
        const socket = (window as unknown as { __intruder: WebSocket }).__intruder;
        if (socket.readyState === WebSocket.CLOSED) resolve(-1);
        socket.onclose = (event) => resolve(event.code);
        setTimeout(() => resolve(0), 8_000);
      }));
      expect(intruder === 4001 || intruder === -1).toBe(true);
      await checkMoney('after the intruder');
    }, 120_000);
  });

  const PLAYERS = [JON, AWA.playerId];
  const OPENING_OF = (playerId: string): number => OPENING[playerId] ?? 0;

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
    fact(`client-screen: ${String(database.rounds.length)} rounds in the database (${String(database.rounds.filter((row) => row.voided).length)} voided); ${lines.join(' ; ')}`);
  });
});
