import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';

import {
  DRAW_PARAMETER_NOTICE_MS,
  HISTORY_MAX_ROUNDS,
  PROTOCOL_VERSION,
  SESSION_HOLDER_DEFAULTS,
  SESSION_OPEN_TIMEOUT_MS,
  WS_CLOSE_CODES,
  broadcastEnvelopeSchema,
  gatewayCashoutRequestedSchema,
  gatewaySessionSignalSchema,
  parseClientMessage,
  publicRoundSnapshotSchema,
  serverMessageSchema,
  sessionIsReplacedBy,
  validate,
} from '@shivala/protocol';
import type { ClientMessage, ErrorCode, PublicRoundSnapshot, RecentRoundsResponse, ServerMessage, VerifiedSession } from '@shivala/protocol';
import type { WalletClient } from '@shivala/wallet-connector';
import { WebSocketServer } from 'ws';
import type { RawData, WebSocket } from 'ws';

import type { BetsApi } from './bets-client.js';
import type { GatewayLogger } from './logger.js';
import { errorName, silentLogger } from './logger.js';
import { isOriginAllowed, parseOriginRules } from './origin.js';
import type { OriginRule } from './origin.js';
import type { AcceptedSession, SessionStore } from './session-registry.js';
import type { AdmissionRefusalReason, SessionVerifier } from './session-verifier.js';
import { buildCancelAnswer, buildHistoryRounds, buildParametersSchedule, buildPlaceAnswer, buildStateSync, buildVoidedRounds } from './views.js';

/**
 * The real-time gateway (SPEC §5, §8; PLAN J3-Y1, J3-Y2, J3-Y3).
 *
 * It holds the WebSocket connections, admits a player on the session token of its first frame,
 * routes the requests (`bet.place` and `bet.cancel` to the bets service over signed HTTP,
 * `bet.cashout` to the engine through the durable stream), forwards the broadcast, and builds
 * `state.sync`.
 *
 * WHAT IT NEVER DOES. No rule of the game: it computes no payout, no multiplier, decides no
 * bet; the only refusals of its own are about transport (malformed message, rate, a bet on a
 * round it never announced — EC-57 — which the bets service would refuse anyway, later). The
 * player of every request comes from the verified session, never from a message. It reads the
 * session token nowhere: `session-verifier.ts` does.
 */

/** Standard close code "try again later": the gateway could not open the session for a reason that is not the player's. */
export const WS_CLOSE_TRY_AGAIN_LATER = 1013;
/** Standard close code "going away": the gateway stops. */
export const WS_CLOSE_GOING_AWAY = 1001;

export const GATEWAY_WS_PATH = '/ws';
export const GATEWAY_HEALTH_PATH = '/healthz';

export interface GatewaySettings {
  /** Origins a browser page may connect from (`origin.ts`). */
  readonly allowedOrigins: readonly string[];
  /** Accept a handshake without an `Origin` header (a client that is not a browser). */
  readonly allowMissingOrigin: boolean;
  /** How long `session.open` is awaited. */
  readonly sessionOpenTimeoutMs: number;
  /** D-080: a `bet.cashout` without decision nor refusal after this long is answered `SERVICE_UNAVAILABLE`. */
  readonly cashoutAnswerTimeoutMs: number;
  /** D-092 rule 3: pace of the re-read of the holders. */
  readonly holderRecheckMs: number;
  /** Largest frame read. A larger one closes the connection (1009) without being parsed. */
  readonly maxMessageBytes: number;
  /** Bound of the outgoing queue of one connection; beyond, close 4004. */
  readonly maxBufferedBytes: number;
  /** Requests per second and per player, sustained; `rateLimitBurst` may be sent at once. */
  readonly requestsPerSecond: number;
  readonly rateLimitBurst: number;
  /** Refused requests in a row (less than `rateLimitForgetMs` apart) before the close 4003. */
  readonly rateLimitStrikes: number;
  readonly rateLimitForgetMs: number;
  /** Requests of one connection in flight towards the bets service; beyond, `RATE_LIMITED` (EC-57). */
  readonly maxInFlightBetsCalls: number;
  readonly maxConnectionsPerAddress: number;
  /** Pace of the protocol-level ping; a connection that did not answer the previous one is cut. */
  readonly pingIntervalMs: number;
  /** How long the answer of `recentRounds` is kept (it is also dropped at every end of round, D-047). */
  readonly historyCacheMs: number;
  /** Round identifiers remembered as "announced" (EC-57). */
  readonly announcedRoundsKept: number;
}

export const DEFAULT_GATEWAY_SETTINGS: GatewaySettings = Object.freeze({
  allowedOrigins: [],
  allowMissingOrigin: false,
  sessionOpenTimeoutMs: SESSION_OPEN_TIMEOUT_MS,
  cashoutAnswerTimeoutMs: 2_000,
  holderRecheckMs: SESSION_HOLDER_DEFAULTS.recheckMs,
  maxMessageBytes: 16 * 1024,
  maxBufferedBytes: 1024 * 1024,
  requestsPerSecond: 10,
  rateLimitBurst: 20,
  rateLimitStrikes: 20,
  rateLimitForgetMs: 10_000,
  maxInFlightBetsCalls: 4,
  maxConnectionsPerAddress: 20,
  pingIntervalMs: 30_000,
  historyCacheMs: 5_000,
  announcedRoundsKept: 8,
});

/** What the gateway reads and writes in Redis besides the sessions (`redis-adapters.ts`). */
export interface GatewayStore {
  /** Raw value of `REDIS_KEYS.roundSnapshot`, `null` when there is none. */
  readRoundSnapshot(): Promise<string | null>;
  /** Appends one entry to `REDIS_STREAMS.engineCommands`, with the one field `STREAM_PAYLOAD_FIELD` (D-078). */
  appendEngineCommand(payloadJson: string): Promise<void>;
}

/** The two Pub/Sub channels the gateway listens to: the broadcast and the session signals. */
export interface GatewayPubSub {
  subscribe(onBroadcast: (raw: string) => void, onSessionSignal: (raw: string) => void): Promise<void>;
  unsubscribe(): Promise<void>;
}

export interface GatewayDependencies {
  readonly store: GatewayStore;
  readonly pubsub: GatewayPubSub;
  /** "One account, one session" (`session-registry.ts`); it carries the identifier of this gateway. */
  readonly sessions: SessionStore;
  readonly bets: BetsApi;
  /** `GET /balance`, once per accepted connection (D-073). */
  readonly wallet: Pick<WalletClient, 'getBalance'>;
  readonly verifier: SessionVerifier;
  readonly logger?: GatewayLogger;
  readonly settings?: Partial<GatewaySettings>;
  /** Wall clock, Unix ms: `serverTime`, `openedAtMs` of a holder, the transit measure of a cashout. */
  readonly nowMs?: () => number;
}

/** Counters of the gateway since it started (ARCHITECTURE §7: "nombre de connexions" and what explains it). */
export interface GatewayMeasures {
  readonly connections: number;
  readonly sessionsOpen: number;
  readonly connectionsAccepted: number;
  readonly sessionsRefused: Readonly<Record<string, number>>;
  readonly evictions: number;
  readonly counterRegressions: number;
  readonly slowConsumers: number;
  readonly rateLimited: number;
  readonly handshakesRefused: number;
  readonly cashoutsUnanswered: number;
}

type Phase = 'AWAITING_OPEN' | 'ADMITTING' | 'SYNCING' | 'OPEN' | 'CLOSED';

interface Connection {
  readonly id: string;
  readonly ws: WebSocket;
  readonly address: string;
  phase: Phase;
  session: VerifiedSession | null;
  accepted: AcceptedSession | null;
  openTimer: NodeJS.Timeout | null;
  /** Broadcast messages received between the admission and `state.sync`; flushed right after it. */
  buffered: string[] | null;
  tokens: number;
  refilledAtMs: number;
  strikes: number;
  lastStrikeAtMs: number;
  inFlightBetsCalls: number;
  readonly pendingCashouts: Map<string, NodeJS.Timeout>;
  alive: boolean;
}

const envelopeSchema = broadcastEnvelopeSchema(serverMessageSchema);
const BUFFERED_BROADCAST_MAX = 512;

export class Gateway {
  readonly #store: GatewayStore;
  readonly #pubsub: GatewayPubSub;
  readonly #bets: BetsApi;
  readonly #wallet: Pick<WalletClient, 'getBalance'>;
  readonly #verifier: SessionVerifier;
  readonly #logger: GatewayLogger;
  readonly #settings: GatewaySettings;
  readonly #origins: readonly OriginRule[];
  readonly #nowMs: () => number;
  readonly #registry: SessionStore;
  readonly #wss: WebSocketServer;
  readonly #http: Server;

  readonly #connections = new Set<Connection>();
  readonly #byPlayer = new Map<string, Set<Connection>>();
  readonly #byAddress = new Map<string, number>();
  readonly #announcedRounds: string[] = [];
  #snapshotRefresh: Promise<void> | null = null;
  #history: { readonly value: RecentRoundsResponse; readonly atMs: number } | null = null;
  #recheckTimer: NodeJS.Timeout | null = null;
  #pingTimer: NodeJS.Timeout | null = null;
  #started = false;
  #closed = false;
  #nextConnection = 0;

  readonly #counters = { connectionsAccepted: 0, evictions: 0, counterRegressions: 0, slowConsumers: 0, rateLimited: 0, handshakesRefused: 0, cashoutsUnanswered: 0 };
  readonly #refused = new Map<string, number>();

  constructor(deps: GatewayDependencies) {
    this.#store = deps.store;
    this.#pubsub = deps.pubsub;
    this.#registry = deps.sessions;
    this.#bets = deps.bets;
    this.#wallet = deps.wallet;
    this.#verifier = deps.verifier;
    this.#logger = deps.logger ?? silentLogger;
    this.#settings = { ...DEFAULT_GATEWAY_SETTINGS, ...deps.settings };
    if (this.#registry.holderLifeMs < 3 * this.#settings.holderRecheckMs) throw new RangeError('gateway: a session holder must outlive three re-reads (holderLifeMs >= 3 * holderRecheckMs)');
    this.#origins = parseOriginRules(this.#settings.allowedOrigins);
    this.#nowMs = deps.nowMs ?? ((): number => Date.now());
    this.#wss = new WebSocketServer({ noServer: true, maxPayload: this.#settings.maxMessageBytes, perMessageDeflate: false });
    this.#http = createServer((request, response) => {
      // The only HTTP route: liveness. Never the URL of a request in a log (it could hold a token put there by mistake).
      if (request.method === 'GET' && request.url === GATEWAY_HEALTH_PATH) {
        response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        response.end(JSON.stringify({ status: 'ok', connections: this.#connections.size }));
        return;
      }
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end('{"error":"NOT_FOUND"}');
    });
    this.#http.on('upgrade', (request, socket, head) => {
      this.#onUpgrade(request, socket, head);
    });
  }

  get gatewayId(): string {
    return this.#registry.gatewayId;
  }

  measures(): GatewayMeasures {
    let sessionsOpen = 0;
    for (const connection of this.#connections) if (connection.phase === 'OPEN') sessionsOpen += 1;
    return { connections: this.#connections.size, sessionsOpen, sessionsRefused: Object.fromEntries(this.#refused), ...this.#counters };
  }

  /** Subscribes to the broadcast and to the session signals, then listens. Returns the port bound. */
  async listen(port: number, host: string): Promise<number> {
    if (this.#started) throw new Error('gateway: already started');
    this.#started = true;
    await this.#pubsub.subscribe(
      (raw) => {
        this.#onBroadcast(raw);
      },
      (raw) => {
        this.#onSessionSignal(raw);
      },
    );
    // A round already in progress is an announced round (EC-57).
    await this.#refreshAnnouncedRounds();
    await new Promise<void>((resolve, reject) => {
      this.#http.once('error', reject);
      this.#http.listen(port, host, () => {
        this.#http.off('error', reject);
        resolve();
      });
    });
    this.#recheckTimer = setInterval(() => void this.#recheckHolders(), this.#settings.holderRecheckMs);
    this.#pingTimer = setInterval(() => {
      this.#pingAll();
    }, this.#settings.pingIntervalMs);
    const bound = (this.#http.address() as AddressInfo).port;
    this.#logger.info('gateway_listening', { host, port: bound, gatewayId: this.gatewayId, protocolVersion: PROTOCOL_VERSION });
    return bound;
  }

  /**
   * Clean stop: no new connection, every connection closed with 1001, the holders released,
   * the subscriptions dropped. The Redis connections are left to their owner.
   */
  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#recheckTimer !== null) clearInterval(this.#recheckTimer);
    if (this.#pingTimer !== null) clearInterval(this.#pingTimer);
    const open = [...this.#connections];
    const released = open.map((connection) => (connection.accepted === null ? Promise.resolve() : this.#registry.release(connection.accepted)));
    for (const connection of open) this.#end(connection, WS_CLOSE_GOING_AWAY, null);
    await Promise.all(released);
    if (this.#started) await this.#pubsub.unsubscribe().catch(() => undefined);
    await new Promise<void>((resolve) => {
      this.#wss.close(() => {
        resolve();
      });
    });
    for (const connection of open) connection.ws.terminate();
    await new Promise<void>((resolve) => {
      this.#http.close(() => {
        resolve();
      });
      this.#http.closeAllConnections();
    });
    this.#logger.info('gateway_stopped', { gatewayId: this.gatewayId });
  }

  // ---------------------------------------------------------------------------------------
  // Handshake
  // ---------------------------------------------------------------------------------------

  #onUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    const refuse = (status: number, text: string, reason: string): void => {
      this.#counters.handshakesRefused += 1;
      this.#logger.warn('handshake_refused', { reason });
      socket.end(`HTTP/1.1 ${String(status)} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    const address = request.socket.remoteAddress ?? 'unknown';
    if (this.#closed) return refuse(503, 'Service Unavailable', 'STOPPING');
    // Exactly the path, and NO QUERY: nothing identifying ever travels in the URL (D-096).
    if (request.url !== GATEWAY_WS_PATH) return refuse(request.url?.startsWith(`${GATEWAY_WS_PATH}?`) === true ? 400 : 404, 'Bad Request', 'PATH');
    const origin = request.headers.origin;
    if (!isOriginAllowed(origin, this.#origins, this.#settings.allowMissingOrigin)) return refuse(403, 'Forbidden', origin === undefined ? 'ORIGIN_MISSING' : 'ORIGIN_NOT_ALLOWED');
    if ((this.#byAddress.get(address) ?? 0) >= this.#settings.maxConnectionsPerAddress) return refuse(429, 'Too Many Requests', 'ADDRESS_LIMIT');
    this.#wss.handleUpgrade(request, socket, head, (ws) => {
      this.#onConnection(ws, address);
    });
  }

  #onConnection(ws: WebSocket, address: string): void {
    this.#nextConnection += 1;
    const now = this.#nowMs();
    const connection: Connection = {
      id: `c${String(this.#nextConnection)}-${randomBytes(6).toString('base64url')}`,
      ws,
      address,
      phase: 'AWAITING_OPEN',
      session: null,
      accepted: null,
      openTimer: null,
      buffered: null,
      tokens: this.#settings.rateLimitBurst,
      refilledAtMs: now,
      strikes: 0,
      lastStrikeAtMs: 0,
      inFlightBetsCalls: 0,
      pendingCashouts: new Map(),
      alive: true,
    };
    this.#connections.add(connection);
    this.#byAddress.set(address, (this.#byAddress.get(address) ?? 0) + 1);
    this.#logger.debug('connection_opened', { connectionId: connection.id, connections: this.#connections.size });
    connection.openTimer = setTimeout(() => {
      this.#refuseSession(connection, 'TOKEN_MISSING', 'UNAUTHENTICATED', null);
    }, this.#settings.sessionOpenTimeoutMs);
    ws.on('message', (data, isBinary) => {
      this.#onFrame(connection, data, isBinary);
    });
    ws.on('pong', () => {
      connection.alive = true;
    });
    ws.on('error', (error) => {
      // A frame above `maxMessageBytes` lands here: `ws` closes with 1009 without parsing it.
      this.#logger.warn('connection_error', { connectionId: connection.id, error: errorName(error) });
    });
    ws.on('close', (code) => {
      this.#onClose(connection, code);
    });
  }

  #onClose(connection: Connection, code: number): void {
    if (connection.phase === 'CLOSED' && !this.#connections.has(connection)) return;
    connection.phase = 'CLOSED';
    if (connection.openTimer !== null) clearTimeout(connection.openTimer);
    for (const timer of connection.pendingCashouts.values()) clearTimeout(timer);
    connection.pendingCashouts.clear();
    this.#connections.delete(connection);
    const left = (this.#byAddress.get(connection.address) ?? 1) - 1;
    if (left <= 0) this.#byAddress.delete(connection.address);
    else this.#byAddress.set(connection.address, left);
    if (connection.session !== null) {
      const ofPlayer = this.#byPlayer.get(connection.session.playerId);
      ofPlayer?.delete(connection);
      if (ofPlayer?.size === 0) this.#byPlayer.delete(connection.session.playerId);
    }
    // Rule 4: the holder is deleted only if it still names this connection.
    if (connection.accepted !== null) void this.#registry.release(connection.accepted);
    this.#logger.info('connection_closed', { connectionId: connection.id, code, sessionId: connection.session?.sessionId ?? null, connections: this.#connections.size });
  }

  // ---------------------------------------------------------------------------------------
  // Sending
  // ---------------------------------------------------------------------------------------

  /** Sends one frame. A client that does not read is cut (4004) instead of growing a queue (J3-Y2). */
  #sendText(connection: Connection, text: string): void {
    if (connection.phase === 'CLOSED' || connection.ws.readyState !== connection.ws.OPEN) return;
    if (connection.ws.bufferedAmount > this.#settings.maxBufferedBytes) {
      this.#counters.slowConsumers += 1;
      this.#logger.warn('slow_consumer', { connectionId: connection.id, sessionId: connection.session?.sessionId ?? null });
      this.#end(connection, WS_CLOSE_CODES.slowConsumer, null);
      // The close frame is queued behind what the client does not read: do not wait for it.
      connection.ws.terminate();
      return;
    }
    connection.ws.send(text);
  }

  #send(connection: Connection, message: ServerMessage): void {
    this.#sendText(connection, JSON.stringify(message));
  }

  #sendError(connection: Connection, code: ErrorCode, requestId: string | null): void {
    this.#send(connection, { type: 'error', code, requestId });
  }

  /** Last message (if any), then the close. The connection takes no frame and no broadcast any more. */
  #end(connection: Connection, code: number, last: ServerMessage | null): void {
    if (connection.phase === 'CLOSED') return;
    if (last !== null) this.#send(connection, last);
    connection.phase = 'CLOSED';
    if (connection.openTimer !== null) clearTimeout(connection.openTimer);
    connection.ws.close(code);
    // A peer that never answers the close frame does not keep the socket.
    setTimeout(() => {
      connection.ws.terminate();
    }, 2_000).unref();
  }

  // ---------------------------------------------------------------------------------------
  // Admission (J3-Y1)
  // ---------------------------------------------------------------------------------------

  /** Whatever the reason, the player reads the same thing (D-096); the reason goes to the journal, with `sessionId`, never with the token. */
  #refuseSession(connection: Connection, reason: AdmissionRefusalReason | 'REGISTRY_UNAVAILABLE' | 'STATE_UNAVAILABLE', code: ErrorCode, sessionId: string | null): void {
    if (connection.phase === 'CLOSED') return;
    this.#refused.set(reason, (this.#refused.get(reason) ?? 0) + 1);
    this.#logger.warn('session_refused', { reason, sessionId, connectionId: connection.id });
    this.#end(connection, code === 'SERVICE_UNAVAILABLE' ? WS_CLOSE_TRY_AGAIN_LATER : WS_CLOSE_CODES.unauthenticated, { type: 'error', code, requestId: null });
  }

  async #admit(connection: Connection, token: unknown): Promise<void> {
    connection.phase = 'ADMITTING';
    if (connection.openTimer !== null) clearTimeout(connection.openTimer);
    // Checks 0 to 5: the one module that reads the token.
    const admission = await this.#verifier.verify(token);
    if (!admission.ok) return this.#refuseSession(connection, admission.reason, admission.code, admission.sessionId);
    const session = admission.session;
    // Check 6 and "one account, one session", in one atomic step.
    let accepted: AcceptedSession;
    try {
      const outcome = await this.#registry.accept({ playerId: session.playerId, connectionId: connection.id, issuedAtMs: session.issuedAtMs, openedAtMs: this.#nowMs() });
      if (!outcome.accepted) return this.#refuseSession(connection, 'TOKEN_OLDER_THAN_SESSION', 'UNAUTHENTICATED', session.sessionId);
      accepted = outcome.session;
    } catch (error) {
      this.#logger.error('session_registry_failed', { error: errorName(error), connectionId: connection.id });
      return this.#refuseSession(connection, 'REGISTRY_UNAVAILABLE', 'SERVICE_UNAVAILABLE', session.sessionId);
    }
    connection.session = session;
    connection.accepted = accepted;
    if ((connection.phase as Phase) === 'CLOSED') {
      // The client left while it was being admitted: the holder just written is its own.
      void this.#registry.release(accepted);
      return;
    }
    connection.phase = 'SYNCING';
    connection.buffered = [];
    const ofPlayer = this.#byPlayer.get(session.playerId) ?? new Set<Connection>();
    ofPlayer.add(connection);
    this.#byPlayer.set(session.playerId, ofPlayer);
    this.#counters.connectionsAccepted += 1;
    this.#logger.info('session_opened', { sessionId: session.sessionId, playerId: session.playerId, connectionId: connection.id, generation: accepted.holder.generation });

    // The first `state.sync` carries the balance read at the wallet, once (D-073).
    let walletBalance: number | undefined;
    try {
      const balance = await this.#wallet.getBalance({ playerId: session.playerId });
      if (balance.outcome === 'OK') walletBalance = balance.balance;
    } catch (error) {
      this.#logger.warn('balance_read_failed', { error: errorName(error), connectionId: connection.id });
    }
    const sync = await this.#buildSync(session.playerId, walletBalance);
    if ((connection.phase as Phase) === 'CLOSED') return;
    if (sync === null) return this.#refuseSession(connection, 'STATE_UNAVAILABLE', 'SERVICE_UNAVAILABLE', session.sessionId);
    this.#send(connection, sync);
    const buffered = connection.buffered;
    connection.buffered = null;
    connection.phase = 'OPEN';
    for (const text of buffered) this.#sendText(connection, text);
    // A signal published while this connection was not yet registered is caught up now, not in 5 s.
    void this.#recheckHolder(connection);

    const recent = await this.#recentRounds();
    if (recent !== null && (connection.phase as Phase) === 'OPEN') {
      const history = buildHistoryRounds(recent, sync);
      if (history === null) this.#logger.error('message_not_buildable', { type: 'history.rounds', connectionId: connection.id });
      else this.#send(connection, history);
    }
  }

  // ---------------------------------------------------------------------------------------
  // One account, one session (D-092, D-095)
  // ---------------------------------------------------------------------------------------

  #evict(connection: Connection, cause: 'SIGNAL' | 'EVICT' | 'EVICT_COUNTER_REGRESSED'): void {
    if (connection.phase === 'CLOSED') return;
    this.#counters.evictions += 1;
    if (cause === 'EVICT_COUNTER_REGRESSED') {
      this.#counters.counterRegressions += 1;
      this.#logger.error('session_counter_regressed', { connectionId: connection.id, sessionId: connection.session?.sessionId ?? null, generation: connection.accepted?.holder.generation ?? null });
    }
    this.#logger.info('session_evicted', { cause, connectionId: connection.id, sessionId: connection.session?.sessionId ?? null });
    this.#end(connection, WS_CLOSE_CODES.sessionReplaced, { type: 'session.replaced', code: 'SESSION_REPLACED' });
  }

  /** Rule 2: a signal is judged by generation (`sessionIsReplacedBy`), because a signal can be late. */
  #onSessionSignal(raw: string): void {
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw);
    } catch {
      decoded = null;
    }
    const signal = validate(gatewaySessionSignalSchema, decoded);
    if (!signal.ok) {
      this.#logger.warn('session_signal_invalid', { fields: signal.error.map((issue) => issue.path).join(',') });
      return;
    }
    for (const connection of [...(this.#byPlayer.get(signal.value.playerId) ?? [])]) {
      if (connection.accepted !== null && sessionIsReplacedBy(connection.accepted.holder, signal.value)) this.#evict(connection, 'SIGNAL');
    }
  }

  /** Rule 3: a holder READ IN REDIS is the present (`judgeHolderReread`, in the registry). */
  async #recheckHolder(connection: Connection): Promise<void> {
    if (connection.accepted === null || connection.phase === 'CLOSED') return;
    try {
      const outcome = await this.#registry.reread(connection.accepted);
      if (outcome !== 'KEEP') this.#evict(connection, outcome);
    } catch (error) {
      this.#logger.warn('session_recheck_failed', { error: errorName(error), connectionId: connection.id });
    }
  }

  async #recheckHolders(): Promise<void> {
    await Promise.all([...this.#connections].map((connection) => this.#recheckHolder(connection)));
  }

  #pingAll(): void {
    for (const connection of this.#connections) {
      if (!connection.alive) {
        this.#logger.info('connection_idle', { connectionId: connection.id });
        connection.ws.terminate();
        continue;
      }
      connection.alive = false;
      if (connection.ws.readyState === connection.ws.OPEN) connection.ws.ping();
    }
  }

  // ---------------------------------------------------------------------------------------
  // Broadcast (J3-Y2)
  // ---------------------------------------------------------------------------------------

  #onBroadcast(raw: string): void {
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw);
    } catch {
      decoded = null;
    }
    const envelope = validate(envelopeSchema, decoded);
    if (!envelope.ok) {
      // Paths only: a message that is not of the protocol is never forwarded, never quoted.
      this.#logger.error('broadcast_invalid', { fields: envelope.error.map((issue) => issue.path).join(',') });
      return;
    }
    const { audience, message } = envelope.value;
    if (message.type === 'round.betting') this.#announce(message.roundId);
    if (message.type === 'round.crashed' || message.type === 'round.voided' || message.type === 'round.betting') this.#history = null;
    // The message is forwarded as it is: nothing added, nothing removed.
    const text = JSON.stringify(message);
    const targets = audience.kind === 'ALL' ? this.#connections : (this.#byPlayer.get(audience.playerId) ?? []);
    const answered = audience.kind === 'PLAYER' && (message.type === 'bet.cashed' || message.type === 'bet.cashout_rejected') ? message.requestId : null;
    for (const connection of targets) {
      if (answered !== null) this.#settleCashout(connection, answered);
      if (connection.phase === 'OPEN') this.#sendText(connection, text);
      else if (connection.phase === 'SYNCING' && connection.buffered !== null && connection.buffered.length < BUFFERED_BROADCAST_MAX) connection.buffered.push(text);
    }
  }

  // ---------------------------------------------------------------------------------------
  // Incoming frames
  // ---------------------------------------------------------------------------------------

  #onFrame(connection: Connection, data: RawData, isBinary: boolean): void {
    // Taken first thing: the transit measure of a cashout starts here (D-013: it decides nothing).
    const receivedAtMs = this.#nowMs();
    if (connection.phase === 'CLOSED') return;
    const parsed = isBinary ? null : parseClientMessage(rawToText(data));

    if (connection.phase === 'AWAITING_OPEN') {
      if (parsed === null || !parsed.ok || parsed.value.type !== 'session.open') {
        return this.#refuseSession(connection, parsed !== null && !parsed.ok && parsed.error.type === 'session.open' ? 'TOKEN_MALFORMED' : 'TOKEN_MISSING', 'UNAUTHENTICATED', null);
      }
      if (parsed.value.protocolVersion !== PROTOCOL_VERSION) {
        this.#logger.warn('protocol_mismatch', { connectionId: connection.id, clientVersion: parsed.value.protocolVersion });
        return this.#end(connection, WS_CLOSE_CODES.protocolMismatch, null);
      }
      void this.#admit(connection, parsed.value.token).catch((error: unknown) => {
        this.#logger.error('admission_failed', { error: errorName(error), connectionId: connection.id });
        this.#refuseSession(connection, 'STATE_UNAVAILABLE', 'SERVICE_UNAVAILABLE', connection.session?.sessionId ?? null);
      });
      return;
    }
    if (connection.phase !== 'OPEN' || connection.session === null) {
      // A frame while the session is being opened: the client did not wait for `state.sync`.
      return this.#refuseSession(connection, 'TOKEN_MISSING', 'UNAUTHENTICATED', connection.session?.sessionId ?? null);
    }

    const requestId = parsed === null ? null : parsed.ok ? ('requestId' in parsed.value ? parsed.value.requestId : null) : parsed.error.requestId;
    if (!this.#takeRequestToken(connection, receivedAtMs)) {
      this.#counters.rateLimited += 1;
      connection.strikes = receivedAtMs - connection.lastStrikeAtMs > this.#settings.rateLimitForgetMs ? 1 : connection.strikes + 1;
      connection.lastStrikeAtMs = receivedAtMs;
      if (connection.strikes >= this.#settings.rateLimitStrikes) {
        this.#logger.warn('rate_limit_closed', { connectionId: connection.id, sessionId: connection.session.sessionId });
        return this.#end(connection, WS_CLOSE_CODES.rateLimited, { type: 'error', code: 'RATE_LIMITED', requestId });
      }
      return this.#sendError(connection, 'RATE_LIMITED', requestId);
    }
    if (parsed === null || !parsed.ok) {
      this.#logger.debug('message_invalid', { connectionId: connection.id, reason: parsed === null ? 'BINARY' : parsed.error.reason, type: parsed === null ? null : parsed.error.type });
      return this.#sendError(connection, 'INVALID_MESSAGE', requestId);
    }
    this.#route(connection, connection.session, parsed.value, receivedAtMs);
  }

  /** Token bucket, per connection — hence per player, an account having one session. */
  #takeRequestToken(connection: Connection, nowMs: number): boolean {
    const elapsedMs = Math.max(0, nowMs - connection.refilledAtMs);
    connection.tokens = Math.min(this.#settings.rateLimitBurst, connection.tokens + (elapsedMs * this.#settings.requestsPerSecond) / 1_000);
    connection.refilledAtMs = nowMs;
    if (connection.tokens < 1) return false;
    connection.tokens -= 1;
    return true;
  }

  /** `playerId` always comes from `session`, never from `message`. */
  #route(connection: Connection, session: VerifiedSession, message: ClientMessage, receivedAtMs: number): void {
    switch (message.type) {
      case 'bet.cashout': {
        // NO ASYNCHRONOUS STEP BEFORE THIS WRITE (SPEC §3, D-013): the command leaves in the
        // same turn of the event loop as the frame arrived.
        const command = validate(gatewayCashoutRequestedSchema, { type: 'gateway.cashout_requested', requestId: message.requestId, playerId: session.playerId, betId: message.betId, gatewayReceivedAtMs: receivedAtMs });
        if (!command.ok) return this.#sendError(connection, 'INTERNAL_ERROR', message.requestId);
        this.#awaitCashoutAnswer(connection, message.requestId);
        this.#store.appendEngineCommand(JSON.stringify(command.value)).catch((error: unknown) => {
          this.#logger.error('cashout_command_failed', { error: errorName(error), connectionId: connection.id });
          if (this.#settleCashout(connection, message.requestId)) this.#sendError(connection, 'SERVICE_UNAVAILABLE', message.requestId);
        });
        return;
      }
      case 'bet.place':
        return void this.#guarded(connection, message.requestId, () => this.#placeBet(connection, session, message));
      case 'bet.cancel':
        return void this.#guarded(connection, null, async () => {
          const answer = await this.#bets.cancelBet({ playerId: session.playerId, betId: message.betId });
          if (!answer.ok) return this.#sendError(connection, 'SERVICE_UNAVAILABLE', null);
          this.#sendBuilt(connection, buildCancelAnswer(message.betId, answer.value), 'bet.cancel', null);
        });
      case 'state.request':
        return void this.#guarded(connection, null, async () => {
          // Never the wallet here (D-073): the balance is the last one the bets service knows.
          this.#sendBuilt(connection, await this.#buildSync(session.playerId, undefined), 'state.sync', null, 'SERVICE_UNAVAILABLE');
        });
      case 'parameters.request':
        return void this.#guarded(connection, null, async () => {
          const answer = await this.#bets.drawParameterSchedule();
          if (!answer.ok) return this.#sendError(connection, 'SERVICE_UNAVAILABLE', null);
          this.#sendBuilt(connection, buildParametersSchedule(answer.value, DRAW_PARAMETER_NOTICE_MS), 'parameters.schedule', null);
        });
      case 'voided.request':
        return void this.#guarded(connection, null, async () => {
          const answer = await this.#bets.voidedRounds({ limit: message.limit, beforeChainIndex: message.beforeChainIndex });
          if (!answer.ok) return this.#sendError(connection, 'SERVICE_UNAVAILABLE', null);
          const snapshot = await this.#readSnapshot();
          const openRoundId = snapshot !== null && (snapshot.state === 'BETTING' || snapshot.state === 'RUNNING') ? snapshot.roundId : null;
          this.#sendBuilt(connection, buildVoidedRounds(answer.value, message.beforeChainIndex, openRoundId), 'voided.rounds', null);
        });
      case 'session.open':
        // A token is presented once per connection.
        return this.#sendError(connection, 'INVALID_MESSAGE', null);
    }
  }

  /** Bounds the calls of one connection in flight towards the bets service, and never lets a failure escape. */
  async #guarded(connection: Connection, requestId: string | null, work: () => Promise<void>): Promise<void> {
    if (connection.inFlightBetsCalls >= this.#settings.maxInFlightBetsCalls) {
      this.#counters.rateLimited += 1;
      return this.#sendError(connection, 'RATE_LIMITED', requestId);
    }
    connection.inFlightBetsCalls += 1;
    try {
      await work();
    } catch (error) {
      this.#logger.error('request_failed', { error: errorName(error), connectionId: connection.id });
      this.#sendError(connection, 'SERVICE_UNAVAILABLE', requestId);
    } finally {
      connection.inFlightBetsCalls -= 1;
    }
  }

  #sendBuilt(connection: Connection, message: ServerMessage | null, what: string, requestId: string | null, onFailure: ErrorCode = 'INTERNAL_ERROR'): void {
    if (message === null) {
      this.#logger.error('message_not_buildable', { type: what, connectionId: connection.id });
      return this.#sendError(connection, onFailure, requestId);
    }
    this.#send(connection, message);
  }

  async #placeBet(connection: Connection, session: VerifiedSession, message: Extract<ClientMessage, { type: 'bet.place' }>): Promise<void> {
    // EC-57: a bet on a round this gateway never announced does not reach the bets service,
    // where it would hold a request for up to 400 ms (D-083). The public state is read once
    // more first: an announcement may have been lost (Pub/Sub).
    if (!this.#announcedRounds.includes(message.roundId)) await this.#refreshAnnouncedRounds();
    if (!this.#announcedRounds.includes(message.roundId)) {
      return this.#send(connection, { type: 'bet.rejected', requestId: message.requestId, roundId: message.roundId, slot: message.slot, code: 'ROUND_NOT_FOUND', betId: null, balance: null });
    }
    const answer = await this.#bets.placeBet({
      requestId: message.requestId,
      playerId: session.playerId,
      roundId: message.roundId,
      slot: message.slot,
      amount: message.amount,
      autoCashoutCents: message.autoCashout,
    });
    // D-083: nothing is replayed nor delayed here; `ROUND_NOT_FOUND` goes to the player as it is.
    if (!answer.ok) return this.#sendError(connection, 'SERVICE_UNAVAILABLE', message.requestId);
    this.#sendBuilt(connection, buildPlaceAnswer(message, answer.value), 'bet.place', message.requestId);
  }

  /** D-080: the player is told `SERVICE_UNAVAILABLE` when neither a decision nor a refusal came back in time; he replays. */
  #awaitCashoutAnswer(connection: Connection, requestId: string): void {
    const previous = connection.pendingCashouts.get(requestId);
    if (previous !== undefined) clearTimeout(previous);
    connection.pendingCashouts.set(
      requestId,
      setTimeout(() => {
        connection.pendingCashouts.delete(requestId);
        this.#counters.cashoutsUnanswered += 1;
        this.#logger.warn('cashout_unanswered', { connectionId: connection.id, sessionId: connection.session?.sessionId ?? null });
        this.#sendError(connection, 'SERVICE_UNAVAILABLE', requestId);
      }, this.#settings.cashoutAnswerTimeoutMs),
    );
  }

  #settleCashout(connection: Connection, requestId: string | null): boolean {
    if (requestId === null) return false;
    const timer = connection.pendingCashouts.get(requestId);
    if (timer === undefined) return false;
    clearTimeout(timer);
    connection.pendingCashouts.delete(requestId);
    return true;
  }

  // ---------------------------------------------------------------------------------------
  // What is read to build a message
  // ---------------------------------------------------------------------------------------

  async #readSnapshot(): Promise<PublicRoundSnapshot | null> {
    const raw = await this.#store.readRoundSnapshot();
    if (raw === null) return null;
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw);
    } catch {
      decoded = null;
    }
    const snapshot = validate(publicRoundSnapshotSchema, decoded);
    if (!snapshot.ok) {
      this.#logger.error('round_snapshot_invalid', { fields: snapshot.error.map((issue) => issue.path).join(',') });
      return null;
    }
    this.#announce(snapshot.value.roundId);
    return snapshot.value;
  }

  #announce(roundId: string): void {
    if (this.#announcedRounds.includes(roundId)) return;
    this.#announcedRounds.push(roundId);
    while (this.#announcedRounds.length > this.#settings.announcedRoundsKept) this.#announcedRounds.shift();
  }

  /** One read of the public state at a time, whatever the number of bets that ask for it. */
  #refreshAnnouncedRounds(): Promise<void> {
    this.#snapshotRefresh ??= this.#readSnapshot()
      .then(() => undefined)
      .catch((error: unknown) => {
        this.#logger.warn('round_snapshot_unreadable', { error: errorName(error) });
      })
      .finally(() => {
        this.#snapshotRefresh = null;
      });
    return this.#snapshotRefresh;
  }

  /** The bets of the player FIRST, the round after (PROTOCOL.md §7.1): a status never runs ahead of its round. */
  async #buildSync(playerId: string, walletBalance: number | undefined): Promise<Extract<ServerMessage, { type: 'state.sync' }> | null> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const player = await this.#bets.playerState(playerId);
      if (!player.ok) return null;
      let snapshot: PublicRoundSnapshot | null;
      try {
        snapshot = await this.#readSnapshot();
      } catch (error) {
        this.#logger.warn('round_snapshot_unreadable', { error: errorName(error) });
        return null;
      }
      const sync = buildStateSync({ player: player.value, snapshot, serverTime: this.#nowMs(), walletBalance });
      if (sync !== null) return sync;
      // The two sources disagreed for an instant (a state the schema refuses, EC-38): read again once.
      this.#logger.warn('state_sync_inconsistent', { attempt });
    }
    return null;
  }

  /** `recentRounds`, kept the time of a round (D-047): dropped at every `round.crashed`, `round.voided` and `round.betting`. */
  async #recentRounds(): Promise<RecentRoundsResponse | null> {
    const now = this.#nowMs();
    if (this.#history !== null && now - this.#history.atMs < this.#settings.historyCacheMs) return this.#history.value;
    const answer = await this.#bets.recentRounds(HISTORY_MAX_ROUNDS);
    if (!answer.ok) return null;
    this.#history = { value: answer.value, atMs: now };
    return answer.value;
  }
}

function rawToText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return Buffer.isBuffer(data) ? data.toString('utf8') : Buffer.from(data).toString('utf8');
}
