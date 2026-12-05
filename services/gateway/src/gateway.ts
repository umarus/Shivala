import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';

import {
  DEFAULT_ROOM_ID,
  DRAW_PARAMETER_NOTICE_MS,
  HISTORY_MAX_ROUNDS,
  PROTOCOL_VERSION as PROTOCOL_VERSION_V7,
  SESSION_HOLDER_DEFAULTS,
  SESSION_OPEN_TIMEOUT_MS,
  WS_CLOSE_CODES,
  formatPlayerRef,
  gatewayCashoutRequestedSchema as legacyCashoutRequestedSchema,
  parseClientMessage as parseClientMessageV7,
  protocolV8,
  validate,
} from '@shivala/protocol';
import type { OperatorPublicConfig, PlayerRef, RecentRoundsResponse } from '@shivala/protocol';
import { gatewayCashoutRequestedSchema, gatewaySessionSignalSchema, roomPlayStateSchema, sessionIsReplacedBy, verifiedSessionSchema } from '@shivala/protocol/multi-operator';
import type { PlayerStateResponse, PublicRoundSnapshot, VerifiedSession } from '@shivala/protocol/multi-operator';
import { WebSocketServer } from 'ws';
import type { RawData, WebSocket } from 'ws';

import type { BetsApi } from './bets-client.js';
import { GameStateBook } from './game-state.js';
import { Launcher } from './launcher.js';
import type { LauncherSettings, TicketStore } from './launcher.js';
import type { GatewayLogger } from './logger.js';
import { errorName, silentLogger } from './logger.js';
import type { GatewayOperator, OperatorRegistry } from './operators.js';
import { isOriginAllowed, parseOriginRules } from './origin.js';
import type { OriginRule } from './origin.js';
import type { AcceptedSession, SessionStore } from './session-registry.js';
import type { AdmissionRefusalReason } from './session-verifier.js';
import { readRoomEnvelope, readRoomSnapshot, toVersion7, upgradeLegacyEnvelope, upgradeLegacySnapshot } from './versions.js';
import type { Envelope, ServerMessageV8 } from './versions.js';
import { buildCancelAnswer, buildHistoryRounds, buildParametersSchedule, buildPlaceAnswer, buildPlaceRefusal, buildStateSync, buildVoidedRounds } from './views.js';

/**
 * The real-time gateway (SPEC §5, §8; PLAN J3-Y1, J3-Y2, J3-Y3; MULTI-OPERATOR since J6-Y1).
 *
 * It holds the WebSocket connections, admits a player on the credential of its first frame (a
 * launch ticket or a session token, of ONE operator), routes the requests (`bet.place` and
 * `bet.cancel` to the bets service over signed HTTP, `bet.cashout` to the engine through the
 * durable stream), forwards the broadcast, builds `state.sync`, and serves the launcher of the
 * operators (`POST /operator/v1/launch`, `launcher.ts`).
 *
 * A PLAYER IS (operatorId, playerId) (D-101): sessions, evictions, routing of a message to a
 * player, all go by the pair. Each player receives the configuration and the state of HIS
 * operator, never another's. Connections are counted per operator.
 *
 * TWO VERSIONS OF THE PROTOCOL, ONE MODEL (J6-Y1 to J6-I7). Inside, everything is version 8; a
 * client of version 7 is a player of the default operator, in XOF, and receives each message
 * through `toVersion7`. Two generations of neighbours: the single-operator engine and bets
 * service (global Redis names, `/internal/v1/`) and the multi-operator ones (room names,
 * `/internal/v2/`); `versions.ts` and `bets-client.ts` translate at the edges.
 *
 * WHAT IT NEVER DOES. No rule of the game: it computes no payout, no multiplier, converts no
 * money, decides no bet; the only refusals of its own are about transport (malformed message,
 * rate, a bet on a round it never announced — EC-57) and the state of the game it was told
 * (suspension, exclusion: the bets service refuses those anyway). The player of every request
 * comes from the verified session, never from a message. It reads no credential itself:
 * `session-verifier.ts` reads tokens, `launcher.ts` tickets.
 */

/** Standard close code "try again later": the gateway could not open the session for a reason that is not the player's. */
export const WS_CLOSE_TRY_AGAIN_LATER = 1013;
/** Standard close code "going away": the gateway stops. */
export const WS_CLOSE_GOING_AWAY = 1001;

export const GATEWAY_WS_PATH = '/ws';
export const GATEWAY_HEALTH_PATH = '/healthz';

/** The versions of the protocol this gateway speaks: 7 until the game client moves (J6-I7), and 8. */
export const SPOKEN_PROTOCOL_VERSIONS = [PROTOCOL_VERSION_V7, protocolV8.PROTOCOL_VERSION] as const;
export type SpokenVersion = (typeof SPOKEN_PROTOCOL_VERSIONS)[number];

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

/**
 * Which generation of the engine a name or a message belongs to: `ROOM` (multi-operator, room
 * `main`, J6-K1) or `LEGACY` (single-operator, global names).
 */
export type EngineGeneration = 'ROOM' | 'LEGACY';

/** The public state the gateway reads in Redis, raw: the two round snapshots and the play state of the room. */
export interface PublicStateRead {
  readonly roomSnapshot: string | null;
  readonly legacySnapshot: string | null;
  readonly roomPlayState: string | null;
}

/** What the gateway reads and writes in Redis besides the sessions and the tickets (`redis-adapters.ts`). */
export interface GatewayStore {
  readPublicState(): Promise<PublicStateRead>;
  /** Appends one entry to the engine commands stream of `target`, with the one field `STREAM_PAYLOAD_FIELD` (D-078). */
  appendEngineCommand(target: EngineGeneration, payloadJson: string): Promise<void>;
}

/** The broadcast channels (the room's and the single-operator one) and the session signals. */
export interface GatewayPubSub {
  subscribe(onBroadcast: (raw: string, source: EngineGeneration) => void, onSessionSignal: (raw: string) => void): Promise<void>;
  unsubscribe(): Promise<void>;
}

export interface GatewayDependencies {
  readonly store: GatewayStore;
  readonly pubsub: GatewayPubSub;
  /** "One account, one session" (`session-registry.ts`); it carries the identifier of this gateway. */
  readonly sessions: SessionStore;
  /** Where launch tickets wait (their digest only). */
  readonly tickets: TicketStore;
  readonly bets: BetsApi;
  /** The operators served, their wallets and verifiers; the default one speaks version 7. */
  readonly operators: OperatorRegistry;
  /** Keys of the operators' servers and the game URL; `null`: the launch route answers 404. */
  readonly launcher: LauncherSettings | null;
  readonly logger?: GatewayLogger;
  readonly settings?: Partial<GatewaySettings>;
  /** Wall clock, Unix ms: `serverTime`, `openedAtMs` of a holder, the transit measure of a cashout, tickets. */
  readonly nowMs?: () => number;
}

/** Counters of the gateway since it started (ARCHITECTURE §7: "nombre de connexions" and what explains it). */
export interface GatewayMeasures {
  readonly connections: number;
  readonly sessionsOpen: number;
  /** Open sessions per operator (J6-Y1). */
  readonly sessionsByOperator: Readonly<Record<string, number>>;
  /** Open sessions per version of the protocol. */
  readonly sessionsByVersion: Readonly<Record<string, number>>;
  readonly connectionsAccepted: number;
  readonly sessionsRefused: Readonly<Record<string, number>>;
  readonly evictions: number;
  readonly counterRegressions: number;
  readonly slowConsumers: number;
  readonly rateLimited: number;
  readonly handshakesRefused: number;
  readonly cashoutsUnanswered: number;
  readonly launches: { readonly launched: Readonly<Record<string, number>>; readonly refused: Readonly<Record<string, number>> };
}

type Phase = 'AWAITING_OPEN' | 'ADMITTING' | 'SYNCING' | 'OPEN' | 'CLOSED';

interface Connection {
  readonly id: string;
  readonly ws: WebSocket;
  readonly address: string;
  phase: Phase;
  version: SpokenVersion | null;
  session: VerifiedSession | null;
  /** `formatPlayerRef` of the session. */
  playerKey: string | null;
  accepted: AcceptedSession | null;
  openTimer: NodeJS.Timeout | null;
  /** Broadcast messages received between the admission and `state.sync`; flushed right after it. */
  buffered: ServerMessageV8[] | null;
  tokens: number;
  refilledAtMs: number;
  strikes: number;
  lastStrikeAtMs: number;
  inFlightBetsCalls: number;
  readonly pendingCashouts: Map<string, NodeJS.Timeout>;
  alive: boolean;
}

/** What `session.open` presented, once its version is known. */
type Credential =
  | { readonly kind: 'V7_TOKEN'; readonly token: string }
  | { readonly kind: 'TOKEN'; readonly operatorId: string; readonly token: string }
  | { readonly kind: 'TICKET'; readonly operatorId: string; readonly ticket: string };

type GatewayRefusalReason =
  | AdmissionRefusalReason
  | 'REGISTRY_UNAVAILABLE'
  | 'STATE_UNAVAILABLE'
  | 'OPERATOR_UNKNOWN'
  | 'OPERATOR_NOT_LIVE'
  | 'CURRENCY_MISMATCH'
  | 'TICKET_UNKNOWN'
  | 'TICKET_EXPIRED'
  | 'TICKET_OTHER_OPERATOR'
  | 'TICKET_STORE_UNAVAILABLE';

type ClientMessageV8 = protocolV8.ClientMessage;
type ErrorCodeV8 = protocolV8.ErrorCodeV8;

const BUFFERED_BROADCAST_MAX = 512;

/** The round of the room, and the state of the room when the engine wrote it. */
interface PublicStateNow {
  readonly snapshot: PublicRoundSnapshot | null;
  readonly room: protocolV8.GameState['room'] | null;
}

export class Gateway {
  readonly #store: GatewayStore;
  readonly #pubsub: GatewayPubSub;
  readonly #bets: BetsApi;
  readonly #operators: OperatorRegistry;
  readonly #logger: GatewayLogger;
  readonly #settings: GatewaySettings;
  readonly #origins: readonly OriginRule[];
  readonly #nowMs: () => number;
  readonly #registry: SessionStore;
  readonly #launcher: Launcher | null;
  readonly #tickets: TicketStore;
  readonly #wss: WebSocketServer;
  readonly #http: Server;
  readonly #gameState = new GameStateBook();

  readonly #connections = new Set<Connection>();
  readonly #byPlayer = new Map<string, Set<Connection>>();
  readonly #byOperator = new Map<string, Set<Connection>>();
  readonly #byAddress = new Map<string, number>();
  readonly #announcedRounds: string[] = [];
  /** Limits of an operator as the single-operator engine publishes them with its round (the default operator only). */
  readonly #liveLimits = new Map<string, OperatorPublicConfig>();
  /** Routes of J6-A3 the bets service answered `NOT_SERVED`: not called again by this process. */
  readonly #notServed = new Set<'playerStateV2' | 'drawParameterScheduleV2'>();
  /** Where the engine is: the generation of the last round snapshot or round message seen. */
  #engine: EngineGeneration = 'LEGACY';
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
    this.#operators = deps.operators;
    this.#tickets = deps.tickets;
    this.#logger = deps.logger ?? silentLogger;
    this.#settings = { ...DEFAULT_GATEWAY_SETTINGS, ...deps.settings };
    if (this.#registry.holderLifeMs < 3 * this.#settings.holderRecheckMs) throw new RangeError('gateway: a session holder must outlive three re-reads (holderLifeMs >= 3 * holderRecheckMs)');
    this.#origins = parseOriginRules(this.#settings.allowedOrigins);
    this.#nowMs = deps.nowMs ?? ((): number => Date.now());
    this.#launcher =
      deps.launcher === null
        ? null
        : new Launcher({ operators: this.#operators, tickets: this.#tickets, gameState: this.#gameState, settings: deps.launcher, logger: this.#logger, nowMs: this.#nowMs });
    this.#wss = new WebSocketServer({ noServer: true, maxPayload: this.#settings.maxMessageBytes, perMessageDeflate: false });
    this.#http = createServer((request, response) => {
      // Never the URL of a request in a log (it could hold a token put there by mistake).
      if (request.method === 'GET' && request.url === GATEWAY_HEALTH_PATH) {
        response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        response.end(JSON.stringify({ status: 'ok', connections: this.#connections.size }));
        return;
      }
      if (this.#launcher !== null && Launcher.handles(request)) {
        void this.#launcher.handle(request, response);
        return;
      }
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end('{"error":"NOT_FOUND"}');
      request.resume();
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
    const byOperator: Record<string, number> = {};
    const byVersion: Record<string, number> = {};
    for (const connection of this.#connections) {
      if (connection.phase !== 'OPEN' || connection.session === null) continue;
      sessionsOpen += 1;
      byOperator[connection.session.operatorId] = (byOperator[connection.session.operatorId] ?? 0) + 1;
      byVersion[String(connection.version)] = (byVersion[String(connection.version)] ?? 0) + 1;
    }
    return {
      connections: this.#connections.size,
      sessionsOpen,
      sessionsByOperator: byOperator,
      sessionsByVersion: byVersion,
      sessionsRefused: Object.fromEntries(this.#refused),
      ...this.#counters,
      launches: this.#launcher?.measures() ?? { launched: {}, refused: {} },
    };
  }

  /** Subscribes to the broadcasts and to the session signals, then listens. Returns the port bound. */
  async listen(port: number, host: string): Promise<number> {
    if (this.#started) throw new Error('gateway: already started');
    this.#started = true;
    await this.#pubsub.subscribe(
      (raw, source) => {
        this.#onBroadcast(raw, source);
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
    this.#logger.info('gateway_listening', {
      host,
      port: bound,
      gatewayId: this.gatewayId,
      protocolVersions: SPOKEN_PROTOCOL_VERSIONS.join(','),
      operators: this.#operators.all().map((operator) => operator.operatorId).join(','),
      defaultOperatorId: this.#operators.defaultOperatorId,
      launcher: this.#launcher !== null,
    });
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
      version: null,
      session: null,
      playerKey: null,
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

  #unregister(connection: Connection): void {
    if (connection.playerKey !== null) {
      const ofPlayer = this.#byPlayer.get(connection.playerKey);
      ofPlayer?.delete(connection);
      if (ofPlayer?.size === 0) this.#byPlayer.delete(connection.playerKey);
    }
    if (connection.session !== null) {
      const ofOperator = this.#byOperator.get(connection.session.operatorId);
      ofOperator?.delete(connection);
      if (ofOperator?.size === 0) this.#byOperator.delete(connection.session.operatorId);
    }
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
    this.#unregister(connection);
    // Rule 4: the holder is deleted only if it still names this connection.
    if (connection.accepted !== null) void this.#registry.release(connection.accepted);
    this.#logger.info('connection_closed', {
      connectionId: connection.id,
      code,
      operatorId: connection.session?.operatorId ?? null,
      sessionId: connection.session?.sessionId ?? null,
      connections: this.#connections.size,
    });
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

  /** The text of a version 8 message for a connection of `version`, or `null` when that version has no form of it. */
  #render(message: ServerMessageV8, version: SpokenVersion | null): string | null {
    if (version !== PROTOCOL_VERSION_V7) return JSON.stringify(message);
    const old = toVersion7(message, this.#operatorConfig(this.#operators.defaultOperatorId));
    return old === null ? null : JSON.stringify(old);
  }

  #send(connection: Connection, message: ServerMessageV8): void {
    const text = this.#render(message, connection.version);
    if (text === null) {
      if (message.type !== 'game.state' && message.type !== 'feed.bet' && message.type !== 'feed.cashout') this.#logger.error('message_not_renderable', { type: message.type, version: connection.version, connectionId: connection.id });
      return;
    }
    this.#sendText(connection, text);
  }

  #sendError(connection: Connection, code: ErrorCodeV8, requestId: string | null): void {
    this.#send(connection, { type: 'error', code, requestId });
  }

  /** Last message (if any), then the close. The connection takes no frame and no broadcast any more. */
  #end(connection: Connection, code: number, last: ServerMessageV8 | null): void {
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
  // Admission (J3-Y1; tickets and operators: J6-Y1)
  // ---------------------------------------------------------------------------------------

  /** Whatever the reason, the player reads the same thing (D-096); the reason goes to the journal, with `sessionId`, never with a credential. */
  #refuseSession(connection: Connection, reason: GatewayRefusalReason, code: 'UNAUTHENTICATED' | 'PLAYER_BLOCKED' | 'SERVICE_UNAVAILABLE', sessionId: string | null, operatorId: string | null = null): void {
    if (connection.phase === 'CLOSED') return;
    this.#refused.set(reason, (this.#refused.get(reason) ?? 0) + 1);
    this.#logger.warn('session_refused', { reason, sessionId, operatorId, connectionId: connection.id });
    this.#end(connection, code === 'SERVICE_UNAVAILABLE' ? WS_CLOSE_TRY_AGAIN_LATER : WS_CLOSE_CODES.unauthenticated, { type: 'error', code, requestId: null });
  }

  /**
   * The first frame. Its `protocolVersion` decides how it is read: 7 (the token alone, the
   * default operator) or 8 (an operator and a ticket or a token); any other number: close 4005,
   * nothing read. A frame that is not a well-formed `session.open` of its version: 4002.
   */
  #onOpeningFrame(connection: Connection, text: string | null): void {
    let decoded: unknown = null;
    if (text !== null) {
      try {
        decoded = JSON.parse(text);
      } catch {
        decoded = null;
      }
    }
    const record = typeof decoded === 'object' && decoded !== null && !Array.isArray(decoded) ? (decoded as Record<string, unknown>) : null;
    if (record === null || record['type'] !== 'session.open') return this.#refuseSession(connection, 'TOKEN_MISSING', 'UNAUTHENTICATED', null);
    const version = record['protocolVersion'];
    if (typeof version === 'number' && Number.isSafeInteger(version) && version >= 1 && !(SPOKEN_PROTOCOL_VERSIONS as readonly number[]).includes(version)) {
      this.#logger.warn('protocol_mismatch', { connectionId: connection.id, clientVersion: version });
      return this.#end(connection, WS_CLOSE_CODES.protocolMismatch, null);
    }
    // A frame of the form of the OTHER version than it announces (a version 7 frame announcing 8,
    // or the reverse) is a client built against another version: 4005, it reloads.
    const formOf = 'credential' in record && !('token' in record) ? protocolV8.PROTOCOL_VERSION : 'token' in record && !('credential' in record) ? PROTOCOL_VERSION_V7 : null;
    if (formOf !== null && typeof version === 'number' && formOf !== version) {
      this.#logger.warn('protocol_mismatch', { connectionId: connection.id, clientVersion: version, frameVersion: formOf });
      return this.#end(connection, WS_CLOSE_CODES.protocolMismatch, null);
    }
    let credential: Credential | null = null;
    if (version === PROTOCOL_VERSION_V7) {
      const parsed = parseClientMessageV7(decoded);
      if (parsed.ok && parsed.value.type === 'session.open') credential = { kind: 'V7_TOKEN', token: parsed.value.token };
    } else if (version === protocolV8.PROTOCOL_VERSION) {
      const parsed = protocolV8.parseClientMessage(decoded);
      if (parsed.ok && parsed.value.type === 'session.open') {
        const { operatorId, credential: presented } = parsed.value;
        credential = presented.kind === 'TICKET' ? { kind: 'TICKET', operatorId, ticket: presented.ticket } : { kind: 'TOKEN', operatorId, token: presented.token };
      }
    }
    if (credential === null) return this.#refuseSession(connection, 'TOKEN_MALFORMED', 'UNAUTHENTICATED', null);
    connection.version = version === PROTOCOL_VERSION_V7 ? PROTOCOL_VERSION_V7 : protocolV8.PROTOCOL_VERSION;
    void this.#admit(connection, credential).catch((error: unknown) => {
      this.#logger.error('admission_failed', { error: errorName(error), connectionId: connection.id });
      this.#refuseSession(connection, 'STATE_UNAVAILABLE', 'SERVICE_UNAVAILABLE', connection.session?.sessionId ?? null);
    });
  }

  /** The verified session of a credential, with the instant it was issued, or the refusal already sent. */
  async #verify(connection: Connection, credential: Credential): Promise<{ readonly session: VerifiedSession; readonly issuedAtMs: number; readonly operator: GatewayOperator } | null> {
    const operatorId = credential.kind === 'V7_TOKEN' ? this.#operators.defaultOperatorId : credential.operatorId;
    const operator = this.#operators.get(operatorId);
    if (operator === null) {
      this.#refuseSession(connection, 'OPERATOR_UNKNOWN', 'UNAUTHENTICATED', null);
      return null;
    }
    if (!operator.live) {
      this.#refuseSession(connection, 'OPERATOR_NOT_LIVE', 'UNAUTHENTICATED', null, operatorId);
      return null;
    }
    if (credential.kind === 'TICKET') {
      let redeemed: Awaited<ReturnType<Launcher['redeem']>>;
      try {
        if (this.#launcher === null) {
          this.#refuseSession(connection, 'TICKET_UNKNOWN', 'UNAUTHENTICATED', null, operatorId);
          return null;
        }
        redeemed = await this.#launcher.redeem(credential.ticket, operatorId);
      } catch (error) {
        this.#logger.error('ticket_store_failed', { error: errorName(error), connectionId: connection.id });
        this.#refuseSession(connection, 'TICKET_STORE_UNAVAILABLE', 'SERVICE_UNAVAILABLE', null, operatorId);
        return null;
      }
      if (!redeemed.ok) {
        this.#refuseSession(connection, redeemed.reason, 'UNAUTHENTICATED', null, operatorId);
        return null;
      }
      return { session: redeemed.session, issuedAtMs: redeemed.issuedAtMs, operator };
    }
    // Checks 0 to 5 (D-096), by the verifier of THIS operator, which asks THIS operator's wallet.
    const admission = await operator.verifier.verify(credential.token);
    if (!admission.ok) {
      this.#refuseSession(connection, admission.reason, admission.code, admission.sessionId, operatorId);
      return null;
    }
    if (admission.session.currency !== operator.currency) {
      this.#refuseSession(connection, 'CURRENCY_MISMATCH', 'UNAUTHENTICATED', admission.session.sessionId, operatorId);
      return null;
    }
    const session = validate(verifiedSessionSchema, { operatorId, ...admission.session });
    if (!session.ok) {
      this.#refuseSession(connection, 'TOKEN_MALFORMED', 'UNAUTHENTICATED', admission.session.sessionId, operatorId);
      return null;
    }
    return { session: session.value, issuedAtMs: session.value.issuedAtMs, operator };
  }

  async #admit(connection: Connection, credential: Credential): Promise<void> {
    connection.phase = 'ADMITTING';
    if (connection.openTimer !== null) clearTimeout(connection.openTimer);
    const verified = await this.#verify(connection, credential);
    if (verified === null) return;
    const { session, operator } = verified;
    // Check 6 and "one account, one session", in one atomic step, for the pair (operator, player).
    let accepted: AcceptedSession;
    try {
      const outcome = await this.#registry.accept({ operatorId: session.operatorId, playerId: session.playerId, connectionId: connection.id, issuedAtMs: verified.issuedAtMs, openedAtMs: this.#nowMs() });
      if (!outcome.accepted) return this.#refuseSession(connection, 'TOKEN_OLDER_THAN_SESSION', 'UNAUTHENTICATED', session.sessionId, session.operatorId);
      accepted = outcome.session;
    } catch (error) {
      this.#logger.error('session_registry_failed', { error: errorName(error), connectionId: connection.id });
      return this.#refuseSession(connection, 'REGISTRY_UNAVAILABLE', 'SERVICE_UNAVAILABLE', session.sessionId, session.operatorId);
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
    connection.playerKey = formatPlayerRef(session);
    const ofPlayer = this.#byPlayer.get(connection.playerKey) ?? new Set<Connection>();
    ofPlayer.add(connection);
    this.#byPlayer.set(connection.playerKey, ofPlayer);
    const ofOperator = this.#byOperator.get(session.operatorId) ?? new Set<Connection>();
    ofOperator.add(connection);
    this.#byOperator.set(session.operatorId, ofOperator);
    this.#counters.connectionsAccepted += 1;
    this.#logger.info('session_opened', {
      operatorId: session.operatorId,
      sessionId: session.sessionId,
      playerId: session.playerId,
      connectionId: connection.id,
      generation: accepted.holder.generation,
      protocolVersion: connection.version,
      credential: credential.kind === 'TICKET' ? 'TICKET' : 'TOKEN',
    });

    // The first `state.sync` carries the balance read at the wallet of the player's operator, once (D-073).
    let walletBalance: number | undefined;
    try {
      const balance = await operator.wallet.getBalance({ playerId: session.playerId });
      if (balance.outcome === 'OK') walletBalance = balance.balance;
    } catch (error) {
      this.#logger.warn('balance_read_failed', { error: errorName(error), connectionId: connection.id });
    }
    const sync = await this.#buildSync(session, walletBalance);
    if ((connection.phase as Phase) === 'CLOSED') return;
    if (sync === null) return this.#refuseSession(connection, 'STATE_UNAVAILABLE', 'SERVICE_UNAVAILABLE', session.sessionId, session.operatorId);
    this.#send(connection, sync);
    const buffered = connection.buffered;
    connection.buffered = null;
    connection.phase = 'OPEN';
    for (const message of buffered) this.#send(connection, message);
    // A signal published while this connection was not yet registered is caught up now, not in 5 s.
    void this.#recheckHolder(connection);

    const recent = await this.#recentRounds();
    if (recent !== null && (connection.phase as Phase) === 'OPEN') {
      const history = buildHistoryRounds(recent, protocolV8.openRoundIdOf(sync));
      if (history === null) this.#logger.error('message_not_buildable', { type: 'history.rounds', connectionId: connection.id });
      else this.#send(connection, history);
    }
  }

  // ---------------------------------------------------------------------------------------
  // One account, one session (D-092, D-095), an account being (operator, player)
  // ---------------------------------------------------------------------------------------

  #evict(connection: Connection, cause: 'SIGNAL' | 'EVICT' | 'EVICT_COUNTER_REGRESSED'): void {
    if (connection.phase === 'CLOSED') return;
    this.#counters.evictions += 1;
    if (cause === 'EVICT_COUNTER_REGRESSED') {
      this.#counters.counterRegressions += 1;
      this.#logger.error('session_counter_regressed', { connectionId: connection.id, sessionId: connection.session?.sessionId ?? null, generation: connection.accepted?.holder.generation ?? null });
    }
    this.#logger.info('session_evicted', { cause, connectionId: connection.id, operatorId: connection.session?.operatorId ?? null, sessionId: connection.session?.sessionId ?? null });
    this.#end(connection, WS_CLOSE_CODES.sessionReplaced, { type: 'session.replaced', code: 'SESSION_REPLACED' });
  }

  /** Rule 2: a signal is judged by generation (`sessionIsReplacedBy`, which compares operator AND player), because a signal can be late. */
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
    for (const connection of [...(this.#byPlayer.get(formatPlayerRef(signal.value)) ?? [])]) {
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
  // Broadcast (J3-Y2; rooms and operators: J6-Y1)
  // ---------------------------------------------------------------------------------------

  #onBroadcast(raw: string, source: EngineGeneration): void {
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw);
    } catch {
      decoded = null;
    }
    const read = source === 'ROOM' ? readRoomEnvelope(decoded) : upgradeLegacyEnvelope(decoded, this.#operators.defaultOperatorId);
    if ('invalid' in read) {
      // Paths only: a message that is not of the protocol is never forwarded, never quoted.
      this.#logger.error('broadcast_invalid', { source, fields: read.invalid.join(',') });
      return;
    }
    if (read.limits !== undefined) this.#liveLimits.set(this.#operators.defaultOperatorId, read.limits);
    const { audience, message } = read.envelope;
    if (message.type === 'game.state' && !this.#gameState.apply(read.envelope)) {
      this.#logger.error('broadcast_invalid', { source, fields: 'audience' });
      return;
    }
    if (message.type.startsWith('round.')) this.#engine = source;
    if (message.type === 'round.betting') this.#announce(message.roundId);
    if (message.type === 'round.crashed' || message.type === 'round.voided' || message.type === 'round.betting') this.#history = null;
    this.#deliver(read.envelope);
    if (audience.kind === 'OPERATOR' && message.type === 'game.state') this.#logger.info('game_state_forwarded', { scope: message.scope, state: message.state, operatorId: audience.operatorId, sessions: this.#byOperator.get(audience.operatorId)?.size ?? 0 });
  }

  /** The message to its audience, as it is (version 8), or in its version 7 form for a client of version 7. */
  #deliver(envelope: Envelope): void {
    const { audience, message } = envelope;
    const targets =
      audience.kind === 'ALL'
        ? this.#connections
        : audience.kind === 'OPERATOR'
          ? (this.#byOperator.get(audience.operatorId) ?? [])
          : (this.#byPlayer.get(formatPlayerRef(audience)) ?? []);
    const answered = audience.kind === 'PLAYER' && (message.type === 'bet.cashed' || message.type === 'bet.cashout_rejected') ? message.requestId : null;
    const texts = new Map<SpokenVersion | null, string | null>();
    const textFor = (version: SpokenVersion | null): string | null => {
      if (!texts.has(version)) texts.set(version, this.#render(message, version));
      return texts.get(version) ?? null;
    };
    for (const connection of targets) {
      if (answered !== null) this.#settleCashout(connection, answered);
      if (connection.phase === 'OPEN') {
        const text = textFor(connection.version);
        if (text !== null) this.#sendText(connection, text);
      } else if (connection.phase === 'SYNCING' && connection.buffered !== null && connection.buffered.length < BUFFERED_BROADCAST_MAX) {
        connection.buffered.push(message);
      }
    }
  }

  // ---------------------------------------------------------------------------------------
  // Incoming frames
  // ---------------------------------------------------------------------------------------

  #onFrame(connection: Connection, data: RawData, isBinary: boolean): void {
    // Taken first thing: the transit measure of a cashout starts here (D-013: it decides nothing).
    const receivedAtMs = this.#nowMs();
    if (connection.phase === 'CLOSED') return;
    const text = isBinary ? null : rawToText(data);
    if (connection.phase === 'AWAITING_OPEN') return this.#onOpeningFrame(connection, text);
    if (connection.phase !== 'OPEN' || connection.session === null) {
      // A frame while the session is being opened: the client did not wait for `state.sync`.
      return this.#refuseSession(connection, 'TOKEN_MISSING', 'UNAUTHENTICATED', connection.session?.sessionId ?? null);
    }
    // Each connection is read in its version. The two differ by `session.open` only (`bet.place`
    // has the same fields; its amount is in minor units of the session's currency).
    const parsed = text === null ? null : connection.version === PROTOCOL_VERSION_V7 ? parseClientMessageV7(text) : protocolV8.parseClientMessage(text);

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
    if (parsed.value.type === 'session.open') {
      // A credential is presented once per connection.
      return this.#sendError(connection, 'INVALID_MESSAGE', null);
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

  /** The cashout command for the engine of its generation; `null` when it cannot be written for this player. */
  #cashoutCommand(session: VerifiedSession, message: Extract<ClientMessageV8, { type: 'bet.cashout' }>, receivedAtMs: number): { readonly target: EngineGeneration; readonly payload: string } | null {
    const base = { type: 'gateway.cashout_requested', requestId: message.requestId, playerId: session.playerId, betId: message.betId, gatewayReceivedAtMs: receivedAtMs };
    if (this.#engine === 'ROOM') {
      const command = validate(gatewayCashoutRequestedSchema, { ...base, roomId: DEFAULT_ROOM_ID, operatorId: session.operatorId });
      return command.ok ? { target: 'ROOM', payload: JSON.stringify(command.value) } : null;
    }
    // The single-operator engine knows the players of the default operator only.
    if (session.operatorId !== this.#operators.defaultOperatorId) return null;
    const command = validate(legacyCashoutRequestedSchema, base);
    return command.ok ? { target: 'LEGACY', payload: JSON.stringify(command.value) } : null;
  }

  /** The player always comes from `session` (operator and identifier), never from `message`. */
  #route(connection: Connection, session: VerifiedSession, message: Exclude<ClientMessageV8, { type: 'session.open' }>, receivedAtMs: number): void {
    switch (message.type) {
      case 'bet.cashout': {
        // NO ASYNCHRONOUS STEP BEFORE THIS WRITE (SPEC §3, D-013): the command leaves in the
        // same turn of the event loop as the frame arrived.
        const command = this.#cashoutCommand(session, message, receivedAtMs);
        if (command === null) return this.#sendError(connection, 'SERVICE_UNAVAILABLE', message.requestId);
        this.#awaitCashoutAnswer(connection, message.requestId);
        this.#store.appendEngineCommand(command.target, command.payload).catch((error: unknown) => {
          this.#logger.error('cashout_command_failed', { error: errorName(error), connectionId: connection.id });
          if (this.#settleCashout(connection, message.requestId)) this.#sendError(connection, 'SERVICE_UNAVAILABLE', message.requestId);
        });
        return;
      }
      case 'bet.place':
        return void this.#guarded(connection, message.requestId, () => this.#placeBet(connection, session, message));
      case 'bet.cancel':
        return void this.#guarded(connection, null, async () => {
          const answer = await this.#bets.cancelBet({ operatorId: session.operatorId, playerId: session.playerId, betId: message.betId });
          if (!answer.ok) return this.#sendError(connection, 'SERVICE_UNAVAILABLE', null);
          this.#sendBuilt(connection, buildCancelAnswer(message.betId, answer.value), 'bet.cancel', null);
        });
      case 'state.request':
        return void this.#guarded(connection, null, async () => {
          // Never the wallet here (D-073): the balance is the last one the bets service knows.
          this.#sendBuilt(connection, await this.#buildSync(session, undefined), 'state.sync', null, 'SERVICE_UNAVAILABLE');
        });
      case 'parameters.request':
        return void this.#guarded(connection, null, async () => {
          const answer = await this.#bets.drawParameterSchedule(session.operatorId);
          if (!answer.ok) return this.#sendError(connection, 'SERVICE_UNAVAILABLE', null);
          if (answer.value.operatorId !== session.operatorId || answer.value.currency !== session.currency) {
            this.#logger.error('bets_answer_of_another_operator', { route: 'drawParameterSchedule', connectionId: connection.id });
            return this.#sendError(connection, 'SERVICE_UNAVAILABLE', null);
          }
          this.#sendBuilt(connection, buildParametersSchedule(answer.value, DRAW_PARAMETER_NOTICE_MS), 'parameters.schedule', null);
        });
      case 'voided.request':
        return void this.#guarded(connection, null, async () => {
          const answer = await this.#bets.voidedRounds({ roomId: DEFAULT_ROOM_ID, limit: message.limit, beforeChainIndex: message.beforeChainIndex });
          if (!answer.ok) return this.#sendError(connection, 'SERVICE_UNAVAILABLE', null);
          const snapshot = await this.#readSnapshot();
          const openRoundId = snapshot !== null && (snapshot.state === 'BETTING' || snapshot.state === 'RUNNING') ? snapshot.roundId : null;
          this.#sendBuilt(connection, buildVoidedRounds(answer.value, message.beforeChainIndex, openRoundId), 'voided.rounds', null);
        });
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

  #sendBuilt(connection: Connection, message: ServerMessageV8 | null, what: string, requestId: string | null, onFailure: ErrorCodeV8 = 'INTERNAL_ERROR'): void {
    if (message === null) {
      this.#logger.error('message_not_buildable', { type: what, connectionId: connection.id });
      return this.#sendError(connection, onFailure, requestId);
    }
    this.#send(connection, message);
  }

  async #placeBet(connection: Connection, session: VerifiedSession, message: Extract<ClientMessageV8, { type: 'bet.place' }>): Promise<void> {
    // D-107: the gateway knows the operator is suspended or the player excluded. The bets service
    // would refuse the same (J6-M3); nothing is debited either way.
    const refusal = this.#gameState.refusalFor(session);
    if (refusal !== null) return this.#sendBuilt(connection, buildPlaceRefusal(message, refusal), 'bet.place', message.requestId);
    // EC-57: a bet on a round this gateway never announced does not reach the bets service,
    // where it would hold a request for up to 400 ms (D-083). The public state is read once
    // more first: an announcement may have been lost (Pub/Sub).
    if (!this.#announcedRounds.includes(message.roundId)) await this.#refreshAnnouncedRounds();
    if (!this.#announcedRounds.includes(message.roundId)) return this.#sendBuilt(connection, buildPlaceRefusal(message, 'ROUND_NOT_FOUND'), 'bet.place', message.requestId);
    const answer = await this.#bets.placeBet({
      requestId: message.requestId,
      operatorId: session.operatorId,
      playerId: session.playerId,
      roundId: message.roundId,
      slot: message.slot,
      // The amount is in minor units of the session's currency, and says so (D-114).
      currency: session.currency,
      amount: message.amount,
      autoCashoutCents: message.autoCashout,
    });
    // D-083: nothing is replayed nor delayed here; `ROUND_NOT_FOUND` goes to the player as it is.
    if (!answer.ok) return this.#sendError(connection, 'SERVICE_UNAVAILABLE', message.requestId);
    if (answer.value.outcome === 'ACCEPTED' && answer.value.bet.currency !== session.currency) {
      this.#logger.error('bets_answer_of_another_operator', { route: 'placeBet', connectionId: connection.id });
      return this.#sendError(connection, 'SERVICE_UNAVAILABLE', message.requestId);
    }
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

  /** Public configuration of an operator: as its round says (single-operator engine), else the development fallback, else none. */
  #operatorConfig(operatorId: string): OperatorPublicConfig | null {
    return this.#liveLimits.get(operatorId) ?? this.#operators.get(operatorId)?.fallbackPublicConfig ?? null;
  }

  /** The room snapshot (multi-operator engine) when there is one, else the single-operator one, translated. */
  async #readPublicState(): Promise<PublicStateNow> {
    const read = await this.#store.readPublicState();
    const parse = (raw: string | null): unknown => {
      if (raw === null) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return undefined;
      }
    };
    let room: protocolV8.GameState['room'] | null = null;
    const playState = parse(read.roomPlayState);
    if (playState !== null) {
      const state = validate(roomPlayStateSchema, playState);
      if (state.ok && state.value.roomId === DEFAULT_ROOM_ID) room = state.value.state;
      else this.#logger.error('room_play_state_invalid', {});
    }
    let snapshot: PublicRoundSnapshot | null = null;
    if (read.roomSnapshot !== null) {
      snapshot = readRoomSnapshot(parse(read.roomSnapshot));
      if (snapshot === null || snapshot.roomId !== DEFAULT_ROOM_ID) {
        this.#logger.error('round_snapshot_invalid', { source: 'ROOM' });
        snapshot = null;
      } else this.#engine = 'ROOM';
    } else if (read.legacySnapshot !== null) {
      const upgraded = upgradeLegacySnapshot(parse(read.legacySnapshot));
      if (upgraded === null) this.#logger.error('round_snapshot_invalid', { source: 'LEGACY' });
      else {
        snapshot = upgraded.snapshot;
        this.#liveLimits.set(this.#operators.defaultOperatorId, upgraded.limits);
        this.#engine = 'LEGACY';
      }
    }
    if (snapshot !== null) this.#announce(snapshot.roundId);
    return { snapshot, room };
  }

  async #readSnapshot(): Promise<PublicRoundSnapshot | null> {
    return (await this.#readPublicState()).snapshot;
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

  /**
   * The bets of the player FIRST, the round after (PROTOCOL.md §7.1): a status never runs ahead
   * of its round. The configuration and the state are those of the player's operator.
   */
  /**
   * The state of a player from the bets service: `playerStateV2` (limits of his operator and
   * state of the game, durable, D-122) while the bets service serves it; once it answers
   * `NOT_SERVED`, `playerState` of J6-Y1 for the life of the process (logged once); another
   * refusal of the v2 route falls back for that call only.
   */
  async #playerStateOf(player: PlayerRef): Promise<{ readonly state: PlayerStateResponse; readonly durable: { readonly operatorConfig: OperatorPublicConfig; readonly gameState: protocolV8.GameState } | null } | null> {
    if (this.#bets.playerStateV2 !== undefined && !this.#notServed.has('playerStateV2')) {
      const answer = await this.#bets.playerStateV2(player);
      if (answer.ok) {
        const { roomId: _room, operatorConfig, gameState, ...state } = answer.value;
        return { state, durable: { operatorConfig, gameState } };
      }
      // The bets service is not there: neither route would answer.
      if (answer.reason === 'TIMEOUT' || answer.reason === 'NETWORK_ERROR') return null;
      if (answer.reason === 'NOT_SERVED') {
        this.#notServed.add('playerStateV2');
        this.#logger.warn('bets_route_not_served', { route: 'playerStateV2' });
      }
      // Any other refusal (a key not yet allowed on the route, an answer out of the contract): the route of J6-Y1 for this call.
    }
    const state = await this.#bets.playerState(player);
    return state.ok ? { state: state.value, durable: null } : null;
  }

  /**
   * The limits of an operator in force, refreshed from `drawParameterScheduleV2` (D-122) when the
   * bets service serves it: `maxBet` and `maxPayoutPerBet` of the schedule, `minBet` from what
   * the gateway knows (it is not bound by the notice, hence not in the schedule).
   */
  async #refreshLimits(operatorId: string, currency: string): Promise<void> {
    if (this.#bets.drawParameterScheduleV2 === undefined || this.#notServed.has('drawParameterScheduleV2')) return;
    const known = this.#operatorConfig(operatorId);
    if (known === null) return;
    const answer = await this.#bets.drawParameterScheduleV2(operatorId);
    if (!answer.ok) {
      if (answer.reason === 'NOT_SERVED') {
        this.#notServed.add('drawParameterScheduleV2');
        this.#logger.warn('bets_route_not_served', { route: 'drawParameterScheduleV2' });
      }
      return;
    }
    if (answer.value.operatorId !== operatorId || answer.value.currency !== currency) {
      this.#logger.error('bets_answer_of_another_operator', { route: 'drawParameterScheduleV2', operatorId });
      return;
    }
    const { maxBet, maxPayoutPerBet } = answer.value.currentLimits;
    if (known.minBet <= maxBet) this.#liveLimits.set(operatorId, { ...known, maxBet, maxPayoutPerBet });
  }

  async #buildSync(session: VerifiedSession, walletBalance: number | undefined): Promise<Extract<ServerMessageV8, { type: 'state.sync' }> | null> {
    const player: PlayerRef = { operatorId: session.operatorId, playerId: session.playerId };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const read0 = await this.#playerStateOf(player);
      if (read0 === null) return null;
      const state = { ok: true as const, value: read0.state };
      if (read0.durable === null) await this.#refreshLimits(session.operatorId, session.currency);
      if (state.value.operatorId !== session.operatorId || state.value.playerId !== session.playerId || state.value.currency !== session.currency) {
        this.#logger.error('bets_answer_of_another_operator', { route: 'playerState', operatorId: session.operatorId });
        return null;
      }
      let read: PublicStateNow;
      try {
        read = await this.#readPublicState();
      } catch (error) {
        this.#logger.warn('round_snapshot_unreadable', { error: errorName(error) });
        return null;
      }
      const operatorConfig = read0.durable?.operatorConfig ?? this.#operatorConfig(session.operatorId);
      if (operatorConfig === null || operatorConfig.currency !== session.currency) {
        this.#logger.error('operator_config_unknown', { operatorId: session.operatorId });
        return null;
      }
      const sync = buildStateSync({
        player: state.value,
        snapshot: read.snapshot,
        serverTime: this.#nowMs(),
        walletBalance,
        operatorConfig,
        // The room as the gateway reads it now; the operator and the player as the bets service keeps them, when it says.
        gameState: read0.durable === null ? this.#gameState.forPlayer(player, read.room) : { ...read0.durable.gameState, room: this.#gameState.forPlayer(player, read.room).room },
        displayName: session.displayName,
      });
      if (sync !== null) return sync;
      // The two sources disagreed for an instant (a state the schema refuses, EC-38): read again once.
      this.#logger.warn('state_sync_inconsistent', { attempt });
    }
    return null;
  }

  /** `recentRounds` of the room, kept the time of a round (D-047): dropped at every `round.crashed`, `round.voided` and `round.betting`. */
  async #recentRounds(): Promise<RecentRoundsResponse | null> {
    const now = this.#nowMs();
    if (this.#history !== null && now - this.#history.atMs < this.#settings.historyCacheMs) return this.#history.value;
    const answer = await this.#bets.recentRounds({ roomId: DEFAULT_ROOM_ID, limit: HISTORY_MAX_ROUNDS });
    if (!answer.ok) return null;
    this.#history = { value: answer.value, atMs: now };
    return answer.value;
  }
}

function rawToText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return Buffer.isBuffer(data) ? data.toString('utf8') : Buffer.from(data).toString('utf8');
}
