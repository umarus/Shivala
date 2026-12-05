import { createHash, createHmac } from 'node:crypto';

import { CLIENT_MESSAGE_EXAMPLES, PROTOCOL_VERSION, TEST_OPERATOR_GAME_CONFIGS, parseServerMessage, protocolV8, toOperatorPublicConfig } from '@shivala/protocol';
import type {
  CancelBetRequest,
  CancelBetResponse,
  DrawParameterScheduleResponse,
  OperatorCurrency,
  PlaceBetRequest,
  PlaceBetResponse,
  PlayerRef,
  PlayerStateResponse,
  RecentRoundsResponse,
  Result,
  ServerMessage,
  VoidedRoundsRequest,
  VoidedRoundsResponse,
} from '@shivala/protocol';
import { OPERATOR_AUTH_HEADERS, OPERATOR_LAUNCH_API, buildOperatorSigningText } from '@shivala/protocol/multi-operator';
import type * as MultiOperator from '@shivala/protocol/multi-operator';
import {
  JON_DO_DEMO_ACCOUNT,
  SIMULATED_PLATFORM_DEV_KEY,
  SIMULATED_SESSION_TOKEN_ISSUER,
  assembleSimulatedSessionToken,
  buildSimulatedSessionTokenSigningText,
  parseUnverifiedSimulatedSessionToken,
} from '@shivala/protocol/simulated';
import type { SimulatedSessionTokenClaims } from '@shivala/protocol/simulated';
import type { BalanceResponse, SessionValidateResponseV11, WalletCallResult, WalletSessionCurrencyMismatch } from '@shivala/wallet-connector';
import { WebSocket } from 'ws';

import { legacyBetsApi } from '../bets-client.js';
import type { BetsApi, BetsCallResult, LegacyBetsApi } from '../bets-client.js';
import type { Gateway, GatewayDependencies, GatewaySettings } from '../gateway.js';
import { Gateway as GatewayClass } from '../gateway.js';
import type { LaunchKey } from '../launcher.js';
import type { GatewayLogger, LogContext } from '../logger.js';
import { createOperatorRegistry } from '../operators.js';
import type { GatewayOperator } from '../operators.js';
import { createSessionVerifier } from '../session-verifier.js';
import type { GatewayAlert, SessionAdmission, SessionVerifier, TokenSession } from '../session-verifier.js';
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
  /** Replaces the answer of `POST /session/validate` (contract 1.1: any currency). Default: OK for the player and currency a simulated token names. */
  sessionAnswer: ((token: string) => WalletCallResult<SessionValidateResponseV11> | WalletSessionCurrencyMismatch) | null = null;
  balanceAnswer: (() => WalletCallResult<BalanceResponse>) | null = null;

  validateSession = (request: { readonly token: string }): Promise<WalletCallResult<SessionValidateResponseV11> | WalletSessionCurrencyMismatch> => {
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

/** The single-operator bets service (`/internal/v1/`), as the gateway reaches it through `legacyBetsApi` until J6-M3. */
export class FakeBets implements LegacyBetsApi {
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

/** The default operator of the tests: the one of Jon Do and of protocol version 7. */
export const XOF_OPERATOR = 'demo-xof';
export const EUR_OPERATOR = 'demo-eur';

/** Launch keys of the tests, one per demonstration operator. Fictitious, development form. */
export const TEST_LAUNCH_KEYS: readonly LaunchKey[] = [
  { keyId: 'launch-test-xof', operatorId: XOF_OPERATOR, secret: new TextEncoder().encode('dev-only-not-a-secret:launch-test-xof:0123456789') },
  { keyId: 'launch-test-eur', operatorId: EUR_OPERATOR, secret: new TextEncoder().encode('dev-only-not-a-secret:launch-test-eur:0123456789') },
];
export const TEST_GAME_URL = 'https://jeu.example/play';

/** A verifier of tokens that answers from a table (`token` -> session): the tokens of an operator other than the simulated one. */
export class TableVerifier implements SessionVerifier {
  readonly presented: string[] = [];
  readonly sessions = new Map<string, TokenSession>();
  answer: ((token: string) => SessionAdmission) | null = null;
  verify(token: unknown): Promise<SessionAdmission> {
    if (typeof token !== 'string') return Promise.resolve({ ok: false, reason: 'TOKEN_MISSING', code: 'UNAUTHENTICATED', sessionId: null });
    this.presented.push(token);
    if (this.answer !== null) return Promise.resolve(this.answer(token));
    const session = this.sessions.get(token);
    return Promise.resolve(session === undefined ? { ok: false, reason: 'TOKEN_MALFORMED', code: 'UNAUTHENTICATED', sessionId: null } : { ok: true, session });
  }
}

export function tokenSession(playerId: string, currency: OperatorCurrency, overrides: Partial<TokenSession> = {}, nowMs = Date.now()): TokenSession {
  return { playerId, displayName: `Joueur ${playerId}`.slice(0, 32), currency, sessionId: `sess-${playerId}`.slice(0, 64), issuedAtMs: nowMs, expiresAtMs: nowMs + 300_000, ...overrides };
}

/** The operators of a test gateway: `demo-xof` (simulated tokens, Jon Do) and, when asked, `demo-eur` (a table of tokens). */
export function testOperators(wallet: FakeWallet, alerts: GatewayAlert[], options: { readonly nowMs?: () => number; readonly eur?: { readonly wallet: FakeWallet; readonly verifier: SessionVerifier } } = {}): GatewayOperator[] {
  const operators: GatewayOperator[] = [
    {
      operatorId: XOF_OPERATOR,
      currency: 'XOF',
      live: true,
      wallet,
      verifier: createSessionVerifier({ mode: 'simulated', wallet, alerts: { raise: (alert) => alerts.push(alert) }, ...(options.nowMs === undefined ? {} : { nowMs: options.nowMs }) }),
      fallbackPublicConfig: toOperatorPublicConfig(TEST_OPERATOR_GAME_CONFIGS[XOF_OPERATOR]),
    },
  ];
  if (options.eur !== undefined) {
    operators.push({ operatorId: EUR_OPERATOR, currency: 'EUR', live: true, wallet: options.eur.wallet, verifier: options.eur.verifier, fallbackPublicConfig: toOperatorPublicConfig(TEST_OPERATOR_GAME_CONFIGS[EUR_OPERATOR]) });
  }
  return operators;
}

export interface TestGateway {
  readonly gateway: Gateway;
  readonly url: string;
  readonly httpUrl: string;
  readonly port: number;
  readonly hub: MemoryHub;
  readonly wallet: FakeWallet;
  readonly bets: FakeBets;
  readonly log: CapturedLog;
  readonly alerts: GatewayAlert[];
  close(): Promise<void>;
}

export async function startTestGateway(
  options: {
    readonly hub?: MemoryHub;
    readonly wallet?: FakeWallet;
    readonly bets?: FakeBets;
    /** The multi-operator bets service; default: `legacyBetsApi` over `bets`. */
    readonly betsApi?: BetsApi;
    readonly operators?: readonly GatewayOperator[];
    readonly settings?: Partial<GatewaySettings>;
    readonly gatewayId?: string;
    readonly deps?: Partial<GatewayDependencies>;
    readonly nowMs?: () => number;
  } = {},
): Promise<TestGateway> {
  const hub = options.hub ?? new MemoryHub();
  const wallet = options.wallet ?? new FakeWallet();
  const bets = options.bets ?? new FakeBets();
  const log = new CapturedLog();
  const alerts: GatewayAlert[] = [];
  const operators = options.operators ?? testOperators(wallet, alerts, options.nowMs === undefined ? {} : { nowMs: options.nowMs });
  const gateway = new GatewayClass({
    ...hub.ports(options.gatewayId ?? 'gw-test-1'),
    bets: options.betsApi ?? legacyBetsApi(bets, { operatorId: XOF_OPERATOR, currency: 'XOF' }),
    operators: createOperatorRegistry(operators, XOF_OPERATOR),
    launcher: { keys: TEST_LAUNCH_KEYS.filter((key) => operators.some((operator) => operator.operatorId === key.operatorId)), gameUrl: TEST_GAME_URL },
    logger: log,
    settings: { ...TEST_SETTINGS, ...options.settings },
    ...(options.nowMs === undefined ? {} : { nowMs: options.nowMs }),
    ...options.deps,
  });
  const port = await gateway.listen(0, '127.0.0.1');
  return { gateway, port, url: `ws://127.0.0.1:${String(port)}/ws`, httpUrl: `http://127.0.0.1:${String(port)}`, hub, wallet, bets, log, alerts, close: () => gateway.close() };
}

// ---------------------------------------------------------------------------
// The multi-operator bets service (`/internal/v2/`, J6-M3), as a double
// ---------------------------------------------------------------------------

/** Remembers each call; answers for any operator, in the currency it is told for that operator. */
export class FakeBetsV2 implements BetsApi {
  readonly calls: { readonly route: string; readonly body: unknown }[] = [];
  readonly currencies = new Map<string, OperatorCurrency>([[XOF_OPERATOR, 'XOF'], [EUR_OPERATOR, 'EUR']]);
  balances = new Map<string, number | null>();
  onPlace: ((request: MultiOperator.PlaceBetRequest) => BetsCallResult<MultiOperator.PlaceBetResponse>) | null = null;
  onState: ((player: PlayerRef) => BetsCallResult<MultiOperator.PlayerStateResponse>) | null = null;
  onSchedule: ((operatorId: string) => BetsCallResult<MultiOperator.DrawParameterScheduleResponse>) | null = null;

  #currency(operatorId: string): OperatorCurrency {
    return this.currencies.get(operatorId) ?? 'XOF';
  }

  placeBet(request: MultiOperator.PlaceBetRequest): Promise<BetsCallResult<MultiOperator.PlaceBetResponse>> {
    this.calls.push({ route: 'placeBet', body: request });
    if (this.onPlace !== null) return Promise.resolve(this.onPlace(request));
    return Promise.resolve(
      ok({
        outcome: 'ACCEPTED',
        bet: { betId: `bet-${request.requestId}`.slice(0, 64), roundId: request.roundId, slot: request.slot, currency: request.currency, amount: request.amount, autoCashoutCents: request.autoCashoutCents, status: 'ACTIVE', cashoutMultiplierCents: null, payout: null },
        balance: null,
      }),
    );
  }

  cancelBet(request: MultiOperator.CancelBetRequest): Promise<BetsCallResult<MultiOperator.CancelBetResponse>> {
    this.calls.push({ route: 'cancelBet', body: request });
    return Promise.resolve(ok({ outcome: 'REJECTED', code: 'BET_NOT_FOUND' }));
  }

  playerState(player: PlayerRef): Promise<BetsCallResult<MultiOperator.PlayerStateResponse>> {
    this.calls.push({ route: 'playerState', body: player });
    if (this.onState !== null) return Promise.resolve(this.onState(player));
    return Promise.resolve(ok({ operatorId: player.operatorId, playerId: player.playerId, currency: this.#currency(player.operatorId), bets: [], balance: this.balances.get(`${player.operatorId}/${player.playerId}`) ?? null }));
  }

  recentRounds(request: MultiOperator.RecentRoundsRequest): Promise<BetsCallResult<RecentRoundsResponse>> {
    this.calls.push({ route: 'recentRounds', body: request });
    return Promise.resolve(ok({ rounds: [] }));
  }

  voidedRounds(request: MultiOperator.VoidedRoundsRequest): Promise<BetsCallResult<VoidedRoundsResponse>> {
    this.calls.push({ route: 'voidedRounds', body: request });
    return Promise.resolve(ok({ rounds: [], totals: { roundsRecorded: 0, roundsVoided: 0 } }));
  }

  drawParameterSchedule(operatorId: string): Promise<BetsCallResult<MultiOperator.DrawParameterScheduleResponse>> {
    this.calls.push({ route: 'drawParameterSchedule', body: { operatorId } });
    return Promise.resolve(this.onSchedule === null ? unavailable : this.onSchedule(operatorId));
  }
}

// ---------------------------------------------------------------------------
// The server of an operator calling the launcher
// ---------------------------------------------------------------------------

export interface LaunchCall {
  readonly status: number;
  readonly body: unknown;
}

/** Calls `POST /operator/v1/launch` as an operator's server: the body, signed with `key` (or with what a test forces). */
export async function callLaunch(
  httpUrl: string,
  key: LaunchKey,
  body: unknown,
  options: { readonly timestampMs?: number; readonly nonce?: string; readonly signWith?: Uint8Array; readonly headers?: Record<string, string>; readonly method?: string } = {},
): Promise<LaunchCall> {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const bytes = new TextEncoder().encode(text);
  const timestampMs = options.timestampMs ?? Date.now();
  const nonce = options.nonce ?? `nonce-${Math.random().toString(36).slice(2)}-${String(Date.now())}`.slice(0, 64);
  const signingText = buildOperatorSigningText({ keyId: key.keyId, timestampMs, nonce, method: 'POST', target: OPERATOR_LAUNCH_API.launch.path, bodySha256Hex: createHash('sha256').update(bytes).digest('hex') });
  const signature = `v1=${createHmac('sha256', options.signWith ?? key.secret).update(signingText, 'utf8').digest('hex')}`;
  const response = await fetch(`${httpUrl}${OPERATOR_LAUNCH_API.launch.path}`, {
    method: options.method ?? 'POST',
    headers: {
      'content-type': 'application/json',
      [OPERATOR_AUTH_HEADERS.keyId]: key.keyId,
      [OPERATOR_AUTH_HEADERS.timestamp]: String(timestampMs),
      [OPERATOR_AUTH_HEADERS.nonce]: nonce,
      [OPERATOR_AUTH_HEADERS.signature]: signature,
      ...options.headers,
    },
    ...(options.method === 'GET' ? {} : { body: bytes }),
  });
  const raw = await response.text();
  let parsed: unknown = raw;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // Kept as text.
  }
  return { status: response.status, body: parsed };
}

/** The ticket of a launch URL (its fragment). */
export function ticketOf(launchUrl: string): string {
  return new URL(launchUrl).hash.replace(/^#ticket=/, '');
}

/** A launch request of the contract, for `operatorId`, with an operator token. */
export function launchBody(operatorId: string, operatorPlayerToken: string, requestId = `launch-${Math.random().toString(36).slice(2, 12)}`): MultiOperator.LaunchRequest {
  return { requestId, operatorId, operatorPlayerToken, language: 'fr', returnUrl: 'https://operateur.example/lobby' };
}

// ---------------------------------------------------------------------------
// A WebSocket client, as a game client would be
// ---------------------------------------------------------------------------

type ParseResult<TMessage> = Result<TMessage, unknown>;

/** A WebSocket client of one version of the protocol. */
class ProtocolTestClient<TMessage extends { readonly type: string }> {
  readonly received: TMessage[] = [];
  /** Frames that are not valid server messages of this version: there must be none. */
  readonly invalid: string[] = [];
  closeCode: number | null = null;
  readonly #ws: WebSocket;
  readonly #opened: Promise<void>;
  readonly #closed: Promise<number>;
  #cursor = 0;

  constructor(url: string, parse: (text: string) => ParseResult<TMessage>, options: { readonly origin?: string; readonly headers?: Record<string, string> } = {}) {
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
      const parsed = parse(text);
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

  /** The next message of this type the test has not consumed yet. */
  async next<TType extends TMessage['type']>(type: TType, timeoutMs = 4_000): Promise<Extract<TMessage, { type: TType }>> {
    let found: TMessage | undefined;
    await eventually(() => `a ${type} message (received: ${this.received.map((message) => message.type).join(', ')}; close: ${String(this.closeCode)})`, () => {
      const index = this.received.findIndex((message, at) => at >= this.#cursor && message.type === type);
      if (index < 0) return false;
      found = this.received[index];
      this.#cursor = index + 1;
      return true;
    }, timeoutMs);
    return found as Extract<TMessage, { type: TType }>;
  }

  /** The first message of this type that matches, wherever it is in what was received: no order is assumed. */
  async find<TType extends TMessage['type']>(type: TType, matches: (message: Extract<TMessage, { type: TType }>) => boolean = () => true, timeoutMs = 4_000): Promise<Extract<TMessage, { type: TType }>> {
    let found: TMessage | undefined;
    await eventually(() => `a matching ${type} message (received: ${this.received.map((message) => message.type).join(', ')}; close: ${String(this.closeCode)})`, () => {
      found = this.received.find((message) => message.type === type && matches(message as Extract<TMessage, { type: TType }>));
      return found !== undefined;
    }, timeoutMs);
    return found as Extract<TMessage, { type: TType }>;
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

/** A client of protocol version 7: the game client until J6-I7. */
export class TestClient extends ProtocolTestClient<ServerMessage> {
  constructor(url: string, options: { readonly origin?: string; readonly headers?: Record<string, string> } = {}) {
    super(url, parseServerMessage, options);
  }

  open(token: string, protocolVersion: number = PROTOCOL_VERSION): void {
    this.send({ type: 'session.open', protocolVersion, token });
  }
}

/** A client of protocol version 8 (J6-Y1). */
export class TestClientV8 extends ProtocolTestClient<protocolV8.ServerMessage> {
  constructor(url: string, options: { readonly origin?: string; readonly headers?: Record<string, string> } = {}) {
    super(url, protocolV8.parseServerMessage, options);
  }

  openWithTicket(operatorId: string, ticket: string): void {
    this.send({ type: 'session.open', protocolVersion: protocolV8.PROTOCOL_VERSION, operatorId, credential: { kind: 'TICKET', ticket } });
  }

  openWithToken(operatorId: string, token: string): void {
    this.send({ type: 'session.open', protocolVersion: protocolV8.PROTOCOL_VERSION, operatorId, credential: { kind: 'TOKEN', token } });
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

/** Connects in version 8 with a token of `operatorId`, and waits for `state.sync`. */
export async function connectV8(url: string, operatorId: string, token: string): Promise<{ readonly client: TestClientV8; readonly sync: protocolV8.StateSyncMessage }> {
  const client = new TestClientV8(url);
  await client.opened();
  client.openWithToken(operatorId, token);
  return { client, sync: await client.next('state.sync') };
}
