import { WS_CLOSE_CATALOG } from '@shivala/protocol';

import { parseServerMessage } from './protocol.js';
import type { ClientMessage, ProtocolParseError, ServerMessage, WsReconnectPolicy } from './protocol.js';
import type { ConnectionStatus } from '../state/store.js';
import { SessionError } from './session.js';
import type { SessionGrant } from './session.js';

/**
 * Life of the connection (J4-I2, J6-I7): a fresh credential before EVERY connection, automatic
 * reconnection with a growing delay, and the conduct PROTOCOL §6.16 gives for each close code.
 * No message is handed to the game without passing through `parseServerMessage`.
 */

/** The part of a browser `WebSocket` this module uses. */
export interface SocketLike {
  onopen: (() => void) | null;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onclose: ((event: { readonly code: number }) => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(code?: number): void;
}

export interface ConnectionDeps {
  /**
   * Gets the credential of the next connection; `previousSessionId` is the operator's session to
   * renew, or `null`. A `SessionError` `RELAUNCH` (launch ticket already used) stops the connection.
   */
  readonly requestTicket: (previousSessionId: string | null) => Promise<SessionGrant>;
  readonly openSocket: (grant: SessionGrant) => SocketLike;
  /** First frame: `session.open` with the credential. */
  readonly firstFrame: (grant: SessionGrant) => string | null;
  readonly setTimeout: (callback: () => void, ms: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
  /** In [0, 1): spreads the reconnections of many clients. Not a security use. */
  readonly jitter: () => number;
  readonly onStatus: (status: ConnectionStatus) => void;
  readonly onMessage: (message: ServerMessage) => void;
  readonly onTicket: (grant: SessionGrant) => void;
  /** A frame the client cannot validate (PROTOCOL §3): logged, never shown. */
  readonly onInvalidFrame: (error: ProtocolParseError) => void;
}

export const RECONNECT_BASE_MS = 500;
export const RECONNECT_MAX_MS = 8_000;
/** The server beats every second: this long without any frame means the link is dead. */
export const SILENCE_LIMIT_MS = 6_000;
const NORMAL_CLOSE = 1000;

export function reconnectPolicyFor(closeCode: number): WsReconnectPolicy {
  return WS_CLOSE_CATALOG.find((entry) => entry.code === closeCode)?.reconnect ?? 'BACKOFF';
}

/** Delay before attempt number `attempt` (0 for the first retry): 0,5 s, 1 s, 2 s… capped at 8 s. */
export function reconnectDelayMs(attempt: number, jitter: number): number {
  const base = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** Math.min(attempt, 10));
  return Math.round(base * (0.75 + 0.5 * jitter));
}

export class GameConnection {
  readonly #deps: ConnectionDeps;
  #socket: SocketLike | null = null;
  #sessionId: string | null = null;
  #attempt = 0;
  #generation = 0;
  #retryTimer: unknown = null;
  #silenceTimer: unknown = null;
  #status: ConnectionStatus = 'CONNECTING';
  #stopped = true;
  #synced = false;

  constructor(deps: ConnectionDeps) {
    this.#deps = deps;
  }

  get status(): ConnectionStatus {
    return this.#status;
  }

  /** Starts (or restarts, after 4001, on a player's action) the connection. */
  start(): void {
    this.#stopped = false;
    this.#attempt = 0;
    this.#connect();
  }

  stop(): void {
    this.#stopped = true;
    this.#generation += 1;
    this.#clearTimers();
    this.#closeSocket();
  }

  /** Drops the link and reconnects at once: used when a received list breaks the protocol. */
  reconnectNow(): void {
    if (this.#stopped || this.#status === 'REPLACED' || this.#status === 'OUTDATED' || this.#status === 'RELAUNCH') return;
    this.#generation += 1;
    this.#clearTimers();
    this.#closeSocket();
    this.#setStatus('RECONNECTING');
    this.#connect();
  }

  /** Sends a request. `false` when the link is not usable: the caller keeps it pending. */
  send(message: ClientMessage): boolean {
    if (this.#socket === null || !this.#synced || this.#status !== 'ONLINE') return false;
    try {
      this.#socket.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  #setStatus(status: ConnectionStatus): void {
    if (this.#status === status) return;
    this.#status = status;
    this.#deps.onStatus(status);
  }

  #clearTimers(): void {
    if (this.#retryTimer !== null) this.#deps.clearTimeout(this.#retryTimer);
    if (this.#silenceTimer !== null) this.#deps.clearTimeout(this.#silenceTimer);
    this.#retryTimer = null;
    this.#silenceTimer = null;
  }

  #closeSocket(): void {
    const socket = this.#socket;
    this.#socket = null;
    this.#synced = false;
    if (socket === null) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close(NORMAL_CLOSE);
    } catch {
      // Already closed: nothing to release.
    }
  }

  #armSilenceTimer(generation: number): void {
    if (this.#silenceTimer !== null) this.#deps.clearTimeout(this.#silenceTimer);
    this.#silenceTimer = this.#deps.setTimeout(() => {
      if (generation !== this.#generation) return;
      this.#closeSocket();
      this.#scheduleRetry();
    }, SILENCE_LIMIT_MS);
  }

  #scheduleRetry(): void {
    if (this.#stopped) return;
    this.#setStatus('RECONNECTING');
    const delay = reconnectDelayMs(this.#attempt, this.#deps.jitter());
    this.#attempt += 1;
    if (this.#retryTimer !== null) this.#deps.clearTimeout(this.#retryTimer);
    this.#retryTimer = this.#deps.setTimeout(() => {
      this.#retryTimer = null;
      this.#connect();
    }, delay);
  }

  #connect(): void {
    if (this.#stopped) return;
    this.#generation += 1;
    const generation = this.#generation;
    if (this.#status !== 'RECONNECTING') this.#setStatus('CONNECTING');
    this.#deps.requestTicket(this.#sessionId).then(
      (ticket) => {
        if (generation !== this.#generation || this.#stopped) return;
        this.#sessionId = ticket.sessionId;
        this.#deps.onTicket(ticket);
        this.#open(ticket, generation);
      },
      (error: unknown) => {
        if (generation !== this.#generation) return;
        if (error instanceof SessionError && error.reason === 'RELAUNCH') {
          // A launch ticket serves once (D-111): only a new launch from the operator's site helps.
          this.#stopped = true;
          this.#setStatus('RELAUNCH');
          return;
        }
        this.#scheduleRetry();
      },
    );
  }

  #open(ticket: SessionGrant, generation: number): void {
    let socket: SocketLike;
    try {
      socket = this.#deps.openSocket(ticket);
    } catch {
      this.#scheduleRetry();
      return;
    }
    this.#socket = socket;
    this.#synced = false;
    this.#armSilenceTimer(generation);
    socket.onopen = () => {
      if (generation !== this.#generation) return;
      const frame = this.#deps.firstFrame(ticket);
      if (frame !== null) socket.send(frame);
    };
    socket.onmessage = (event) => {
      if (generation !== this.#generation) return;
      this.#armSilenceTimer(generation);
      const parsed = parseServerMessage(event.data);
      if (!parsed.ok) {
        // PROTOCOL §3: a message this client cannot validate. It sends nothing more.
        this.#deps.onInvalidFrame(parsed.error);
        this.#generation += 1;
        this.#clearTimers();
        this.#closeSocket();
        this.#setStatus('OUTDATED');
        return;
      }
      if (parsed.value.type === 'state.sync') {
        this.#synced = true;
        this.#attempt = 0;
        this.#setStatus('ONLINE');
      }
      this.#deps.onMessage(parsed.value);
    };
    socket.onerror = () => {
      // A close event always follows; the decision is taken there.
    };
    socket.onclose = (event) => {
      if (generation !== this.#generation) return;
      this.#generation += 1;
      this.#clearTimers();
      this.#socket = null;
      this.#synced = false;
      switch (reconnectPolicyFor(event.code)) {
        case 'PLAYER_ACTION':
          // 4001: never on its own, or two tabs would evict each other without end.
          this.#stopped = true;
          this.#setStatus('REPLACED');
          return;
        case 'RELOAD':
          this.#stopped = true;
          this.#setStatus('OUTDATED');
          return;
        case 'NEW_TOKEN':
        case 'BACKOFF':
          // A fresh token is asked before every connection anyway (INTEGRATION-SIMULEE §B.1.4).
          this.#scheduleRetry();
          return;
      }
    };
  }
}
