import { createHmac } from 'node:crypto';

import { CLIENT_MESSAGE_EXAMPLES, PROTOCOL_VERSION, parseServerMessage } from '@shivala/protocol';
import type {
  CancelBetRequest,
  CancelBetResponse,
  DrawParameterScheduleResponse,
  PlaceBetRequest,
  PlaceBetResponse,
  PlayerStateResponse,
  RecentRoundsResponse,
  ServerMessage,
  VoidedRoundsRequest,
  VoidedRoundsResponse,
} from '@shivala/protocol';
import {
  JON_DO_DEMO_ACCOUNT,
  SIMULATED_PLATFORM_DEV_KEY,
  SIMULATED_SESSION_TOKEN_ISSUER,
  assembleSimulatedSessionToken,
  buildSimulatedSessionTokenSigningText,
  parseUnverifiedSimulatedSessionToken,
} from '@shivala/protocol/simulated';
import type { SimulatedSessionTokenClaims } from '@shivala/protocol/simulated';
import type { BalanceResponse, SessionValidateResponse, WalletCallResult } from '@shivala/wallet-connector';
import { WebSocket } from 'ws';

import type { BetsApi, BetsCallResult } from '../bets-client.js';
import type { Gateway, GatewayDependencies, GatewaySettings } from '../gateway.js';
import { Gateway as GatewayClass } from '../gateway.js';
import type { GatewayLogger, LogContext } from '../logger.js';
import { createSessionVerifier } from '../session-verifier.js';
import type { GatewayAlert } from '../session-verifier.js';
import { MemoryHub } from './memory.js';

/** Test support of the gateway: doubles of its neighbours and a WebSocket client. Never imported by production code. */

export const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export async function eventually(what: string | (() => string), done: () => boolean | Promise<boolean>, timeoutMs = 4_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await done()) return;
    if (Date.now() > deadline) throw new Error(`not reached after ${String(timeoutMs)} ms: ${typeof what === 'string' ? what : what()}`);
    await pause(5);
  }
}

// ---------------------------------------------------------------------------
// Session tokens of the simulated platform
// ---------------------------------------------------------------------------

export const JON = JON_DO_DEMO_ACCOUNT.playerId;

export function claimsFor(overrides: Partial<SimulatedSessionTokenClaims> = {}, nowMs = Date.now()): SimulatedSessionTokenClaims {
  return {
    issuer: SIMULATED_SESSION_TOKEN_ISSUER,
    keyId: SIMULATED_PLATFORM_DEV_KEY.keyId,
    sessionId: 'sim-session-test',
    playerId: JON,
    displayName: JON_DO_DEMO_ACCOUNT.displayName,
    currency: 'XOF',
    issuedAtMs: nowMs,
    expiresAtMs: nowMs + 300_000,
    ...overrides,
  };
}

/** A token as the simulated platform signs it; `secret` lets a test sign with a key the gateway does not hold. */
export function signToken(claims: SimulatedSessionTokenClaims, secret: string = SIMULATED_PLATFORM_DEV_KEY.secret): string {
  const text = buildSimulatedSessionTokenSigningText(claims);
  return assembleSimulatedSessionToken(text, createHmac('sha256', Buffer.from(secret, 'utf8')).update(text, 'ascii').digest('hex'));
}

export const freshToken = (overrides: Partial<SimulatedSessionTokenClaims> = {}, nowMs = Date.now()): string => signToken(claimsFor(overrides, nowMs));

// ---------------------------------------------------------------------------
// Doubles of the wallet and of the bets service
// ---------------------------------------------------------------------------

export class FakeWallet {
  readonly validated: string[] = [];
  readonly balanceReads: string[] = [];
  balance: number = JON_DO_DEMO_ACCOUNT.openingBalance;
  /** Replaces the answer of `POST /session/validate`. Default: OK for the player and currency the token names. */
  sessionAnswer: ((token: string) => WalletCallResult<SessionValidateResponse>) | null = null;
  balanceAnswer: (() => WalletCallResult<BalanceResponse>) | null = null;

  validateSession = (request: { readonly token: string }): Promise<WalletCallResult<SessionValidateResponse>> => {
    this.validated.push(request.token);
    if (this.sessionAnswer !== null) return Promise.resolve(this.sessionAnswer(request.token));
    const parsed = parseUnverifiedSimulatedSessionToken(request.token);
    if (!parsed.ok) return Promise.resolve({ outcome: 'REFUSED', code: 'SESSION_INVALID' });
    return Promise.resolve({ outcome: 'OK', playerId: parsed.value.claims.playerId, currency: parsed.value.claims.currency, limits: {} });
  };

  getBalance = (request: { readonly playerId: string }): Promise<WalletCallResult<BalanceResponse>> => {
    this.balanceReads.push(request.playerId);
    return Promise.resolve(this.balanceAnswer !== null ? this.balanceAnswer() : { outcome: 'OK', balance: this.balance });
  };
}

const ok = <T>(value: T): BetsCallResult<T> => ({ ok: true, value });
export const unavailable = { ok: false, reason: 'HTTP_ERROR' } as const;

export class FakeBets implements BetsApi {
  readonly calls: { readonly route: string; readonly body: unknown }[] = [];
  onPlace: (request: PlaceBetRequest) => Promise<BetsCallResult<PlaceBetResponse>> | BetsCallResult<PlaceBetResponse> = (request) =>
    ok({
      outcome: 'ACCEPTED',
      bet: { betId: `bet-${request.requestId}`.slice(0, 64), roundId: request.roundId, slot: request.slot, amount: request.amount, autoCashoutCents: request.autoCashoutCents, status: 'ACTIVE', cashoutMultiplierCents: null, payout: null },
      balance: 4_990_000,
    });
  onCancel: (request: CancelBetRequest) => Promise<BetsCallResult<CancelBetResponse>> | BetsCallResult<CancelBetResponse> = () => ok({ outcome: 'REJECTED', code: 'BET_NOT_FOUND' });
  onState: (playerId: string) => Promise<BetsCallResult<PlayerStateResponse>> | BetsCallResult<PlayerStateResponse> = (playerId) => ok({ playerId, bets: [], balance: null });
  onRecent: () => BetsCallResult<RecentRoundsResponse> = () => ok({ rounds: [] });
  onVoided: (request: VoidedRoundsRequest) => BetsCallResult<VoidedRoundsResponse> = () => ok({ rounds: [], totals: { roundsRecorded: 0, roundsVoided: 0 } });
  onSchedule: () => BetsCallResult<DrawParameterScheduleResponse> = () => unavailable;

  count(route: string): number {
    return this.calls.filter((call) => call.route === route).length;
  }

  async placeBet(request: PlaceBetRequest): Promise<BetsCallResult<PlaceBetResponse>> {
    this.calls.push({ route: 'placeBet', body: request });
    return this.onPlace(request);
  }

  async cancelBet(request: CancelBetRequest): Promise<BetsCallResult<CancelBetResponse>> {
    this.calls.push({ route: 'cancelBet', body: request });
    return this.onCancel(request);
  }

  async playerState(playerId: string): Promise<BetsCallResult<PlayerStateResponse>> {
    this.calls.push({ route: 'playerState', body: { playerId } });
    return this.onState(playerId);
  }

  recentRounds(limit: number): Promise<BetsCallResult<RecentRoundsResponse>> {
    this.calls.push({ route: 'recentRounds', body: { limit } });
    return Promise.resolve(this.onRecent());
  }

  voidedRounds(request: VoidedRoundsRequest): Promise<BetsCallResult<VoidedRoundsResponse>> {
    this.calls.push({ route: 'voidedRounds', body: request });
    return Promise.resolve(this.onVoided(request));
  }

  drawParameterSchedule(): Promise<BetsCallResult<DrawParameterScheduleResponse>> {
    this.calls.push({ route: 'drawParameterSchedule', body: {} });
    return Promise.resolve(this.onSchedule());
  }
}

/** Keeps every line of the journal, as the JSON text the process would print. */
export class CapturedLog implements GatewayLogger {
  readonly lines: { readonly level: string; readonly event: string; readonly context: LogContext; readonly text: string }[] = [];
  #write(level: string, event: string, context: LogContext = {}): void {
    this.lines.push({ level, event, context, text: JSON.stringify({ level, event, ...context }) });
  }
  debug = (event: string, context?: LogContext): void => {
    this.#write('debug', event, context);
  };
  info = (event: string, context?: LogContext): void => {
    this.#write('info', event, context);
  };
  warn = (event: string, context?: LogContext): void => {
    this.#write('warn', event, context);
  };
  error = (event: string, context?: LogContext): void => {
    this.#write('error', event, context);
  };
  of(event: string): LogContext[] {
    return this.lines.filter((line) => line.event === event).map((line) => line.context);
  }
  text(): string {
    return this.lines.map((line) => line.text).join('\n');
  }
}

// ---------------------------------------------------------------------------
// A gateway on doubles
// ---------------------------------------------------------------------------

/** Short delays, so that a test of a timeout lasts milliseconds. Nothing here changes a rule. */
export const TEST_SETTINGS: Partial<GatewaySettings> = {
  allowMissingOrigin: true,
  allowedOrigins: ['http://localhost:*'],
  sessionOpenTimeoutMs: 300,
  cashoutAnswerTimeoutMs: 150,
  holderRecheckMs: 100,
  pingIntervalMs: 60_000,
  historyCacheMs: 60_000,
};

export interface TestGateway {
  readonly gateway: Gateway;
  readonly url: string;
  readonly port: number;
  readonly hub: MemoryHub;
  readonly wallet: FakeWallet;
  readonly bets: FakeBets;
  readonly log: CapturedLog;
  readonly alerts: GatewayAlert[];
  close(): Promise<void>;
}

export async function startTestGateway(
  options: { readonly hub?: MemoryHub; readonly wallet?: FakeWallet; readonly bets?: FakeBets; readonly settings?: Partial<GatewaySettings>; readonly gatewayId?: string; readonly deps?: Partial<GatewayDependencies>; readonly nowMs?: () => number } = {},
): Promise<TestGateway> {
  const hub = options.hub ?? new MemoryHub();
  const wallet = options.wallet ?? new FakeWallet();
  const bets = options.bets ?? new FakeBets();
  const log = new CapturedLog();
  const alerts: GatewayAlert[] = [];
  const gateway = new GatewayClass({
    ...hub.ports(options.gatewayId ?? 'gw-test-1'),
    wallet,
    bets,
    verifier: createSessionVerifier({ mode: 'simulated', wallet, alerts: { raise: (alert) => alerts.push(alert) }, ...(options.nowMs === undefined ? {} : { nowMs: options.nowMs }) }),
    logger: log,
    settings: { ...TEST_SETTINGS, ...options.settings },
    ...(options.nowMs === undefined ? {} : { nowMs: options.nowMs }),
    ...options.deps,
  });
  const port = await gateway.listen(0, '127.0.0.1');
  return { gateway, port, url: `ws://127.0.0.1:${String(port)}/ws`, hub, wallet, bets, log, alerts, close: () => gateway.close() };
}

// ---------------------------------------------------------------------------
// A WebSocket client, as a game client would be
// ---------------------------------------------------------------------------

export class TestClient {
  readonly received: ServerMessage[] = [];
  /** Frames that are not valid server messages: there must be none. */
  readonly invalid: string[] = [];
  closeCode: number | null = null;
  readonly #ws: WebSocket;
  readonly #opened: Promise<void>;
  readonly #closed: Promise<number>;
  #cursor = 0;

  constructor(url: string, options: { readonly origin?: string; readonly headers?: Record<string, string> } = {}) {
    this.#ws = new WebSocket(url, { ...(options.origin === undefined ? {} : { origin: options.origin }), ...(options.headers === undefined ? {} : { headers: options.headers }) });
    this.#opened = new Promise((resolve, reject) => {
      this.#ws.once('open', () => {
        resolve();
      });
      this.#ws.once('error', reject);
      this.#ws.once('unexpected-response', (_request, response) => {
        reject(new Error(`handshake refused: ${String(response.statusCode)}`));
      });
    });
    this.#opened.catch(() => undefined);
    this.#closed = new Promise((resolve) => {
      this.#ws.on('close', (code) => {
        this.closeCode = code;
        resolve(code);
      });
      this.#ws.on('error', () => undefined);
    });
    this.#ws.on('message', (data: Buffer) => {
      const text = data.toString('utf8');
      const parsed = parseServerMessage(text);
      if (parsed.ok) this.received.push(parsed.value);
      else this.invalid.push(text);
    });
  }

  opened(): Promise<void> {
    return this.#opened;
  }

  closed(): Promise<number> {
    return this.#closed;
  }

  send(message: unknown): void {
    this.#ws.send(typeof message === 'string' ? message : JSON.stringify(message));
  }

  sendBinary(data: Uint8Array): void {
    this.#ws.send(data);
  }

  open(token: string, protocolVersion: number = PROTOCOL_VERSION): void {
    this.send({ type: 'session.open', protocolVersion, token });
  }

  /** The next message of this type the test has not consumed yet. */
  async next<TType extends ServerMessage['type']>(type: TType, timeoutMs = 4_000): Promise<Extract<ServerMessage, { type: TType }>> {
    let found: ServerMessage | undefined;
    await eventually(() => `a ${type} message (received: ${this.received.map((message) => message.type).join(', ')}; close: ${String(this.closeCode)})`, () => {
      const index = this.received.findIndex((message, at) => at >= this.#cursor && message.type === type);
      if (index < 0) return false;
      found = this.received[index];
      this.#cursor = index + 1;
      return true;
    }, timeoutMs);
    return found as Extract<ServerMessage, { type: TType }>;
  }

  /** The first message of this type that matches, wherever it is in what was received: no order is assumed. */
  async find<TType extends ServerMessage['type']>(type: TType, matches: (message: Extract<ServerMessage, { type: TType }>) => boolean = () => true, timeoutMs = 4_000): Promise<Extract<ServerMessage, { type: TType }>> {
    let found: ServerMessage | undefined;
    await eventually(() => `a matching ${type} message (received: ${this.received.map((message) => message.type).join(', ')}; close: ${String(this.closeCode)})`, () => {
      found = this.received.find((message) => message.type === type && matches(message as Extract<ServerMessage, { type: TType }>));
      return found !== undefined;
    }, timeoutMs);
    return found as Extract<ServerMessage, { type: TType }>;
  }

  types(): string[] {
    return this.received.map((message) => message.type);
  }

  /** Stops reading the socket without closing it: a client that does not read any more. */
  stopReading(): void {
    (this.#ws as unknown as { _socket: { pause(): void } })._socket.pause();
  }

  close(): void {
    this.#ws.close();
  }

  terminate(): void {
    this.#ws.terminate();
  }
}

/** Connects, presents a fresh token of `playerId`, and waits for `state.sync`. */
export async function connectPlayer(url: string, playerId: string = JON, token: string = freshToken({ playerId, sessionId: `sim-session-${playerId.replace(/[^A-Za-z0-9_-]/g, '')}`.slice(0, 64) })): Promise<TestClient> {
  const client = new TestClient(url);
  await client.opened();
  client.open(token);
  await client.next('state.sync');
  return client;
}

export const PLACE_EXAMPLE = CLIENT_MESSAGE_EXAMPLES['bet.place'];
