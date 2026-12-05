import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { buildSeedChain } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import { protocolV8, validate } from '@shivala/protocol';
import { chromium } from 'playwright-core';
import type { Browser, BrowserContext, Page } from 'playwright-core';

import { basisPointsToHouseEdge } from '../fairness/fairness-adapter.js';
import { referenceCrashPointCents } from '../fairness/reference.js';
import { REPOSITORY, freePort, pause, until } from './stack.js';
import type { Stack } from './stack.js';

/**
 * J6-I7: the game client speaks version 8 of the protocol (`session.open` with `operatorId` and a
 * `credential`; amounts in minor units of the session's currency — whole francs for XOF, as
 * before). Everything the page receives is judged by the version 8 schemas.
 */
type ServerMessage = protocolV8.ServerMessage;
const serverMessageSchema = protocolV8.serverMessageSchema;

/**
 * J4-S1 — THE GAME CLIENT IN A REAL BROWSER, AGAINST THE REAL STACK.
 *
 * The page is the one the product owner opens: the client served by its own development
 * server (Vite, as `npm run play` does), which forwards `/sim` to the simulated Bet360 and
 * `/ws` to the gateway. The browser is the Chrome of the machine, headless, driven by
 * `playwright-core` (a development dependency of the client; nothing is added here).
 *
 * EVERY WebSocket of the page passes through the test (`routeWebSocket`): each frame is
 * recorded in both directions, with its instant, and the link can be cut at will. What the
 * SCREEN shows is then compared with what the SERVER said, with the wallet and with the
 * database. Nothing here reads the state of the page's own code: only the DOM, the frames,
 * the network and the wallet.
 */

export const CHROME = process.env['CHROME'] ?? process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
export const chromeAvailable = (): boolean => existsSync(CHROME);

// ---------------------------------------------------------------------------
// The client's own server (Vite), pointed at the stack
// ---------------------------------------------------------------------------

export interface ClientServer {
  readonly url: string;
  readonly port: number;
  readonly child: ChildProcess;
  output(): string;
  stop(): Promise<void>;
}

/** `npm run dev -w @shivala/game-client`, with the proxy targets of this stack: what `npm run play` runs. */
export async function startClientServer(stack: Pick<Stack, 'platformUrl' | 'wsUrl'>, extraEnv: Readonly<Record<string, string>> = {}): Promise<ClientServer> {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(REPOSITORY, 'node_modules/vite/bin/vite.js')], {
    cwd: path.join(REPOSITORY, 'apps/game-client'),
    env: {
      PATH: process.env['PATH'] ?? '',
      HOME: process.env['HOME'] ?? '',
      VITE_DEV_PORT: String(port),
      VITE_DEV_HOST: '127.0.0.1',
      VITE_PLATFORM_PROXY_TARGET: stack.platformUrl,
      VITE_GATEWAY_PROXY_TARGET: stack.wsUrl,
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  child.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  const url = `http://127.0.0.1:${String(port)}/`;
  await until(`client server ready: ${output.slice(-500)}`, async () => child.exitCode === null && (await fetch(url).then((response) => response.ok, () => false)), 60_000, 100);
  return {
    url,
    port,
    child,
    output: () => output,
    async stop() {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      await Promise.race([new Promise<void>((resolve) => child.once('exit', () => resolve())), pause(8_000)]);
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    },
  };
}

// ---------------------------------------------------------------------------
// The browser
// ---------------------------------------------------------------------------

/** A mark on the command line of each browser this file launched: its processes are found by it. */
const marks = new WeakMap<Browser, string>();

export async function launchChrome(): Promise<Browser> {
  const mark = `--shivala-tester=${String(process.pid)}-${String(Date.now())}`;
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', mark] });
  marks.set(browser, mark);
  return browser;
}

export interface Frame {
  /** Wall clock of the test at the instant the frame passed, ms. */
  readonly at: number;
  readonly raw: string;
  readonly message: Record<string, unknown>;
}

export interface RoutedSocket {
  readonly index: number;
  readonly url: string;
  readonly openedAt: number;
  readonly sent: Frame[];
  readonly received: Frame[];
  cut: boolean;
  /** Opened by the tester's own script inside the page (an intruder), not by the game: left out of `received()` and `sent()`. */
  foreign: boolean;
  /** Cuts the link, as a network failure would: the page sees a close that is not the gateway's. */
  drop(): void;
}

export interface OpenOptions {
  readonly viewport?: { width: number; height: number };
  readonly mobile?: boolean;
  /** `cavale.quality` written in the local storage before the page loads. */
  readonly quality?: 'full' | 'light';
  /** Art files whose request is refused (network failure), by file name. */
  readonly blockArt?: readonly string[];
  /** Art files delayed by this many milliseconds. */
  readonly delayArt?: { readonly files: readonly string[]; readonly ms: number };
  readonly recordResponses?: boolean;
  /**
   * Installs, before the game's code, what a browser does to a tab sent to the background: while
   * `hide()` lasts, `document.visibilityState` is "hidden" and NO animation frame is run (the
   * callbacks wait), while timers and WebSocket messages go on. Headless Chrome never hides a tab
   * by itself (every tab stays "visible"; `Page.setWebLifecycleState` refuses a visible page).
   */
  readonly backgroundHook?: boolean;
}

export interface ResponseRecord {
  readonly url: string;
  readonly status: number;
  readonly bytes: number;
  readonly at: number;
}

const parse = (raw: unknown): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(String(raw));
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : { $nonObject: value };
  } catch {
    return { $notJson: String(raw).slice(0, 200) };
  }
};

/** One page of the game and everything the test observed around it. */
export class GamePage {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly url: string;
  readonly sockets: RoutedSocket[] = [];
  readonly consoleErrors: string[] = [];
  readonly consoleMessages: string[] = [];
  readonly tokenRequests: { readonly at: number; readonly url: string }[] = [];
  readonly responses: ResponseRecord[] = [];
  /** `(frame, socket) => 'DROP'` to cut the link right after this frame left for the server. */
  onPageFrame: ((message: Record<string, unknown>, socket: RoutedSocket) => 'DROP' | null) | null = null;
  /** `(frame, socket) => 'SWALLOW'` to lose this server frame on its way to the page (recorded, never delivered). */
  onServerFrame: ((message: Record<string, unknown>, socket: RoutedSocket) => 'SWALLOW' | null) | null = null;
  /** Server frames lost on purpose by `onServerFrame`. */
  readonly swallowed: Record<string, unknown>[] = [];

  private constructor(context: BrowserContext, page: Page, url: string) {
    this.context = context;
    this.page = page;
    this.url = url;
  }

  static async open(browser: Browser, url: string, options: OpenOptions = {}): Promise<GamePage> {
    const mobile = options.mobile ?? false;
    const context = await browser.newContext({
      viewport: options.viewport ?? { width: 1280, height: 800 },
      deviceScaleFactor: mobile ? 2 : 1,
      hasTouch: mobile,
      isMobile: mobile,
      locale: 'fr-FR',
    });
    if (options.quality !== undefined) {
      const quality = options.quality;
      await context.addInitScript((value: string) => window.localStorage.setItem('cavale.quality', value), quality);
    }
    if (options.backgroundHook === true) {
      await context.addInitScript(() => {
        let hidden = false;
        const queued: FrameRequestCallback[] = [];
        const nativeFrame = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = (callback: FrameRequestCallback): number => {
          if (!hidden) return nativeFrame(callback);
          queued.push(callback);
          return 0;
        };
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        (window as unknown as { __setHidden: (value: boolean) => void }).__setHidden = (value: boolean) => {
          hidden = value;
          document.dispatchEvent(new Event('visibilitychange'));
          if (!value) for (const callback of queued.splice(0)) nativeFrame(callback);
        };
      });
    }
    const page = await context.newPage();
    const game = new GamePage(context, page, url);
    page.on('console', (message) => {
      game.consoleMessages.push(`${message.type()}: ${message.text()}`);
      if (message.type() === 'error') game.consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => game.consoleErrors.push(String(error)));
    page.on('request', (request) => {
      if (request.url().includes('/sim/session')) game.tokenRequests.push({ at: Date.now(), url: request.url() });
    });
    if (options.recordResponses === true) {
      page.on('response', (response) => {
        void response
          .body()
          .then((body) => game.responses.push({ url: response.url(), status: response.status(), bytes: body.length, at: Date.now() }))
          .catch(() => game.responses.push({ url: response.url(), status: response.status(), bytes: -1, at: Date.now() }));
      });
    }
    const blocked = options.blockArt ?? [];
    const delayed = options.delayArt;
    if (blocked.length > 0 || delayed !== undefined) {
      await page.route('**/art/*', async (route) => {
        const file = route.request().url().split('/').at(-1) ?? '';
        if (blocked.includes(file)) {
          await route.abort('failed');
          return;
        }
        if (delayed !== undefined && delayed.files.includes(file)) await pause(delayed.ms);
        await route.continue();
      });
    }
    await page.routeWebSocket(/\/ws(\?.*)?$/, (ws) => {
      const server = ws.connectToServer();
      const socket: RoutedSocket = {
        index: game.sockets.length,
        url: ws.url(),
        openedAt: Date.now(),
        sent: [],
        received: [],
        cut: false,
        foreign: false,
        drop: () => {
          socket.cut = true;
          void ws.close({ code: 1012, reason: 'cut by the tester' });
          void server.close({ code: 1000 });
        },
      };
      game.sockets.push(socket);
      ws.onMessage((raw) => {
        const frame: Frame = { at: Date.now(), raw: String(raw), message: parse(raw) };
        socket.sent.push(frame);
        if (socket.cut) return;
        server.send(raw);
        if (game.onPageFrame?.(frame.message, socket) === 'DROP') socket.drop();
      });
      server.onMessage((raw) => {
        const frame: Frame = { at: Date.now(), raw: String(raw), message: parse(raw) };
        if (game.onServerFrame?.(frame.message, socket) === 'SWALLOW') {
          game.swallowed.push(frame.message);
          return;
        }
        socket.received.push(frame);
        if (!socket.cut) ws.send(raw);
      });
    });
    return game;
  }

  async goto(): Promise<void> {
    await this.page.goto(this.url);
  }

  async close(): Promise<void> {
    await this.context.close().catch(() => undefined);
  }

  // --- frames ---

  received(): Record<string, unknown>[] {
    return this.sockets.filter((socket) => !socket.foreign).flatMap((socket) => socket.received.map((frame) => frame.message));
  }

  sent(): Record<string, unknown>[] {
    return this.sockets.filter((socket) => !socket.foreign).flatMap((socket) => socket.sent.map((frame) => frame.message));
  }

  /** The server messages received, validated against the protocol (the ones that are not are counted in `foreign`). */
  validated(): { messages: ServerMessage[]; foreign: Record<string, unknown>[] } {
    const messages: ServerMessage[] = [];
    const foreign: Record<string, unknown>[] = [];
    for (const message of this.received()) {
      const parsed = validate(serverMessageSchema, message);
      if (parsed.ok) messages.push(parsed.value);
      else foreign.push(message);
    }
    return { messages, foreign };
  }

  last<T extends ServerMessage['type']>(type: T, match: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true): Extract<ServerMessage, { type: T }> | null {
    const all = this.validated().messages;
    for (let index = all.length - 1; index >= 0; index -= 1) {
      const message = all[index];
      if (message !== undefined && message.type === type && match(message as Extract<ServerMessage, { type: T }>)) return message as Extract<ServerMessage, { type: T }>;
    }
    return null;
  }

  of<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] {
    return this.validated().messages.filter((message): message is Extract<ServerMessage, { type: T }> => message.type === type);
  }

  socket(): RoutedSocket {
    const socket = this.sockets.filter((candidate) => !candidate.foreign).at(-1);
    if (socket === undefined) throw new Error('the page opened no WebSocket yet');
    return socket;
  }

  // --- screen ---

  async text(selector: string): Promise<string> {
    return ((await this.page.textContent(selector)) ?? '').replace(/\s+/g, ' ').trim();
  }

  /** Balance as the player reads it: digits of the wallet line. */
  async screenBalance(): Promise<number | null> {
    const text = await this.text('[data-role="balance"]');
    const digits = text.replace(/\D/g, '');
    return digits === '' ? null : Number(digits);
  }

  panel(slot: 1 | 2, role: string): string {
    return `.panel[data-slot="${String(slot)}"] [data-role="${role}"]`;
  }

  async status(slot: 1 | 2): Promise<{ text: string; tone: string | null }> {
    return { text: await this.text(this.panel(slot, 'status')), tone: await this.page.getAttribute(this.panel(slot, 'status'), 'data-tone') };
  }

  async button(slot: 1 | 2): Promise<{ label: string; sub: string; tone: string | null; disabled: boolean }> {
    return {
      label: await this.text(this.panel(slot, 'label')),
      sub: await this.text(this.panel(slot, 'sub')),
      tone: await this.page.getAttribute(this.panel(slot, 'action'), 'data-tone'),
      disabled: await this.page.isDisabled(this.panel(slot, 'action')),
    };
  }

  async phase(): Promise<string | null> {
    return this.page.getAttribute('[data-role="stage"]', 'data-phase');
  }

  async multiplierText(): Promise<string> {
    return this.text('[data-role="multiplier"]');
  }

  async connectionStatus(): Promise<string | null> {
    return this.page.getAttribute('[data-role="status"]', 'data-status');
  }

  /** The automatic-cashout toggle is a styled checkbox: flipped as a tap does. */
  async setAuto(slot: 1 | 2, on: boolean): Promise<void> {
    await this.page.evaluate(
      ([selector, wanted]) => {
        const input = document.querySelector(selector as string);
        if (input instanceof HTMLInputElement && input.checked !== wanted) input.click();
      },
      [this.panel(slot, 'auto-on'), on] as const,
    );
  }

  async fillAmount(slot: 1 | 2, amount: number): Promise<void> {
    await this.page.fill(this.panel(slot, 'amount'), String(amount));
  }

  async fillAuto(slot: 1 | 2, text: string): Promise<void> {
    await this.setAuto(slot, true);
    await this.page.fill(this.panel(slot, 'auto'), text);
  }

  async tapAction(slot: 1 | 2): Promise<void> {
    await this.page.click(this.panel(slot, 'action'));
  }

  async waitOnline(timeoutMs = 60_000): Promise<void> {
    await this.page.waitForSelector('[data-role="status"][data-status="ONLINE"]', { timeout: timeoutMs });
  }

  // --- rounds ---

  /** Waits for the next `round.betting` announced to the page from now on, and for the screen to show it. */
  async freshBetting(timeoutMs = 120_000): Promise<Extract<ServerMessage, { type: 'round.betting' }>> {
    const seen = this.of('round.betting').length;
    const round = await until('a new round', () => (this.of('round.betting').length > seen ? this.last('round.betting') : null), timeoutMs, 25);
    if (round === null) throw new Error('unreachable');
    await this.page.waitForFunction((roundId) => document.querySelector('[data-role="stage"]')?.getAttribute('data-phase') === 'BETTING' && document.querySelector('[data-role="round-id"]')?.textContent?.includes(roundId) === true, round.roundId, { timeout: 15_000 });
    return round;
  }

  roundEnd(roundId: string, timeoutMs = 240_000): Promise<Extract<ServerMessage, { type: 'round.crashed' }> | Extract<ServerMessage, { type: 'round.voided' }>> {
    return until(`end of ${roundId}`, () => this.validated().messages.find((message): message is Extract<ServerMessage, { type: 'round.crashed' }> | Extract<ServerMessage, { type: 'round.voided' }> => (message.type === 'round.crashed' || message.type === 'round.voided') && message.roundId === roundId), timeoutMs, 25);
  }

  /** The `bet.accepted` of `requestId`, which may wait for the next round (a queued bet). */
  acceptedOf(requestId: string, timeoutMs = 240_000): Promise<Extract<ServerMessage, { type: 'bet.accepted' }>> {
    return until(`bet.accepted of ${requestId}`, () => this.last('bet.accepted', (message) => message.requestId === requestId), timeoutMs, 25);
  }

  /** The `bet.place` the page sends after `from` frames; waits for it. */
  async placeSentAfter(from: number, timeoutMs = 120_000): Promise<Record<string, unknown>> {
    return until('a bet.place left the page', () => this.sent().slice(from).find((message) => message['type'] === 'bet.place') ?? null, timeoutMs, 25);
  }

  /** Places `amount` on `slot` through the screen and returns the server's acceptance. */
  async bet(slot: 1 | 2, amount: number, auto: string | null = null): Promise<Extract<ServerMessage, { type: 'bet.accepted' }>> {
    await this.page.waitForFunction((selector) => !(document.querySelector(selector) as HTMLInputElement | null)?.disabled, this.panel(slot, 'amount'), { timeout: 60_000 });
    if (auto === null) await this.setAuto(slot, false);
    else await this.fillAuto(slot, auto);
    await this.fillAmount(slot, amount);
    const from = this.sent().length;
    await this.tapAction(slot);
    const sent = await this.placeSentAfter(from);
    return this.acceptedOf(String(sent['requestId']));
  }

  /** Waits for the cashout button of `slot`, or `null` when the round ends first. */
  async cashoutButton(slot: 1 | 2, timeoutMs = 60_000): Promise<boolean> {
    const handle = await this.page.waitForSelector(`${this.panel(slot, 'action')}[data-tone="cashout"]`, { timeout: timeoutMs }).catch(() => null);
    return handle !== null;
  }

  /** The tab in the background for `ms` (needs `backgroundHook`): no animation frame, the rest goes on. */
  async hide(ms: number): Promise<void> {
    await this.page.evaluate(() => (window as unknown as { __setHidden: (value: boolean) => void }).__setHidden(true));
    await pause(ms);
    await this.page.evaluate(() => (window as unknown as { __setHidden: (value: boolean) => void }).__setHidden(false));
  }

  /**
   * Freezes the page's JavaScript for `ms` (CDP `Debugger.pause`: no timer, no animation frame,
   * no message handler runs; the WebSocket stays open and its frames wait), as a phone does to a
   * tab it suspends, then lets it go on.
   */
  async freeze(ms: number): Promise<void> {
    const cdp = await this.context.newCDPSession(this.page);
    await cdp.send('Debugger.enable');
    await cdp.send('Debugger.pause');
    await pause(ms);
    await cdp.send('Debugger.resume');
    await cdp.send('Debugger.disable');
    await cdp.detach().catch(() => undefined);
  }

  /** From now on, every text the multiplier shows is recorded in the page with its instant (wall clock of the page). */
  async recordMultiplier(): Promise<void> {
    await this.page.evaluate(() => {
      const node = document.querySelector('[data-role="multiplier"]');
      const seen: { at: number; text: string; phase: string | null; round: string }[] = [];
      (window as unknown as { __multiplierSeen: typeof seen }).__multiplierSeen = seen;
      if (node === null) return;
      new MutationObserver(() => seen.push({ at: Date.now(), text: node.textContent ?? '', phase: document.querySelector('[data-role="stage"]')?.getAttribute('data-phase') ?? null, round: (document.querySelector('[data-role="round-id"]')?.textContent ?? '').replace('Manche ', '') })).observe(node, { childList: true, characterData: true, subtree: true });
    });
  }

  /** Every text of the multiplier since `recordMultiplier`, with the round the footer named at that instant. */
  async multiplierSeen(): Promise<{ at: number; text: string; phase: string | null; round: string }[]> {
    return this.page.evaluate(() => (window as unknown as { __multiplierSeen?: { at: number; text: string; phase: string | null; round: string }[] }).__multiplierSeen ?? []);
  }

  /** The page's own report of its memory and timing, from the browser's APIs. */
  async heap(): Promise<{ usedJSHeapSize: number; totalJSHeapSize: number } | null> {
    return this.page.evaluate(() => {
      const memory = (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory;
      return memory === undefined ? null : { usedJSHeapSize: memory.usedJSHeapSize, totalJSHeapSize: memory.totalJSHeapSize };
    });
  }
}

/** Frames of `game` sent by the page: the keys of each type, against what the protocol allows the client to say. */
export const CLIENT_FRAME_KEYS: Readonly<Record<string, readonly string[]>> = {
  // Version 8 (J6-I7): the operator, and the credential (`{ kind: 'TOKEN', token }` without a
  // launch ticket, `{ kind: 'TICKET', ticket }` with one) instead of `token`.
  'session.open': ['credential', 'operatorId', 'protocolVersion', 'type'],
  'bet.place': ['amount', 'autoCashout', 'requestId', 'roundId', 'slot', 'type'],
  'bet.cancel': ['betId', 'type'],
  'bet.cashout': ['betId', 'requestId', 'type'],
  'state.request': ['type'],
  'parameters.request': ['type'],
  'voided.request': ['beforeChainIndex', 'limit', 'type'],
};

/**
 * Frames of the page that are not EXACTLY a client frame of version 8: unknown type, a key more
 * or less than the list above, or a value the strict schema of the protocol refuses (which also
 * judges what is inside `credential`).
 */
export function strangeFrames(sent: readonly Record<string, unknown>[]): Record<string, unknown>[] {
  return sent.filter((message) => {
    const allowed = CLIENT_FRAME_KEYS[String(message['type'])];
    if (allowed === undefined || JSON.stringify(Object.keys(message).sort()) !== JSON.stringify([...allowed].sort())) return true;
    return !validate(protocolV8.clientMessageSchema, message).ok;
  });
}

/** The session token a `session.open` of version 8 carries (`credential.token`), or null. */
export function tokenOf(frame: Record<string, unknown> | undefined): string | null {
  const credential = frame?.['credential'];
  if (typeof credential !== 'object' || credential === null) return null;
  const token = (credential as Record<string, unknown>)['token'];
  return typeof token === 'string' ? token : null;
}

/** French rendering of a multiplier as the client prints it: 237 → "2,37x". */
export const frenchMultiplier = (cents: number): string => `${(cents / 100).toFixed(2).replace('.', ',')}x`;
/** "2,37x" → 237; anything else → null. */
export const centsOfFrench = (text: string): number | null => {
  const match = /^(\d+),(\d\d)x$/.exec(text.replace(/[\s\u00a0\u202f]/g, ''));
  return match === null ? null : Number(match[1]) * 100 + Number(match[2]);
};
/** French rendering of an amount as the client prints it (digits with thin spaces): compare digits only. */
export const digitsOf = (text: string): string => text.replace(/\D/g, '');

/** RSS of the processes of this browser (the renderer of the page among them), in MiB, read from /proc. */
export function browserRssMiB(browser: Browser): { total: number; renderer: number; processes: number } {
  const mark = marks.get(browser);
  const table = spawnSyncText('ps', ['-eo', 'pid,ppid,rss,args']);
  const rows = table
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length >= 4)
    .map((parts) => ({ pid: Number(parts[0]), ppid: Number(parts[1]), rss: Number(parts[2]), args: parts.slice(3).join(' ') }));
  const root = mark === undefined ? undefined : rows.find((row) => row.args.includes(mark) && !row.args.includes('--type='))?.pid;
  if (root === undefined) return { total: -1, renderer: -1, processes: 0 };
  const mine = new Set<number>([root]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const row of rows) {
      if (!mine.has(row.pid) && mine.has(row.ppid)) {
        mine.add(row.pid);
        grew = true;
      }
    }
  }
  const owned = rows.filter((row) => mine.has(row.pid));
  const renderers = owned.filter((row) => row.args.includes('--type=renderer'));
  return {
    total: Math.round(owned.reduce((sum, row) => sum + row.rss, 0) / 1024),
    renderer: Math.round(Math.max(0, ...renderers.map((row) => row.rss)) / 1024),
    processes: owned.length,
  };
}

function spawnSyncText(command: string, args: readonly string[]): string {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
}

/**
 * The tester's oracle: the crash point of a round from its announced `seedHash`, computed from the
 * chain file the engine was given and the tester's own reference implementation of the draw. Used
 * to CHOOSE rounds long enough for a hand on a mouse, and to check what the screen shows at the end.
 */
export function crashOracle(seedChainFile: string, salt: string): (round: { seedHash: string; houseEdgeBps: number; maxMultiplierCents: number }) => number | null {
  const chain = crashChain(seedChainFile, salt);
  return (round) => {
    const index = chain.indexOf(round);
    return index === null ? null : chain.crashAt(index, round);
  };
}

/**
 * The same oracle, by chain index: which round of the chain a `round.betting` is, and the crash
 * point of ANY round of the chain, including the ones still to come (J6, Seydou: lets a test
 * wait for the round it needs instead of hoping it comes within a fixed number of rounds).
 */
export function crashChain(seedChainFile: string, salt: string): {
  readonly length: number;
  indexOf(round: { seedHash: string }): number | null;
  crashAt(index: number, params: { houseEdgeBps: number; maxMultiplierCents: number }): number | null;
} {
  const file = JSON.parse(readFileSync(seedChainFile, 'utf8')) as { originSeed: string; length: number };
  const chain = buildSeedChain(file.originSeed, file.length, { hash: nodeHashProvider });
  const seeds: string[] = [];
  const indexOfHash = new Map<string, number>([[chain.commitment, 0]]);
  for (const { index, seed } of chain.seeds()) {
    seeds.push(seed);
    if (index + 1 < file.length) indexOfHash.set(seed, index + 1);
  }
  return {
    length: file.length,
    indexOf: (round) => indexOfHash.get(round.seedHash) ?? null,
    crashAt: (index, params) => {
      const seed = seeds[index];
      return seed === undefined ? null : referenceCrashPointCents(seed, salt, basisPointsToHouseEdge(params.houseEdgeBps), params.maxMultiplierCents);
    },
  };
}

/** Every file of the art directory of the client (what the scene may ask for). */
export function artFiles(): string[] {
  return execFileSync('ls', [path.join(REPOSITORY, 'apps/game-client/public/art')], { encoding: 'utf8' }).split('\n').filter((name) => name.endsWith('.webp') || name.endsWith('.png') || name.endsWith('.jpg'));
}
