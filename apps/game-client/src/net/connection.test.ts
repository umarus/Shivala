import { CLIENT_MESSAGE_EXAMPLES, STATE_SYNC_EXAMPLES } from '@shivala/protocol';
import type { ServerMessage } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import type { ConnectionStatus } from '../state/store.js';
import { FakeTime } from '../test-support/fake-time.js';
import { GameConnection, reconnectDelayMs, reconnectPolicyFor, SILENCE_LIMIT_MS } from './connection.js';
import type { SocketLike } from './connection.js';
import type { SessionTicket } from './session.js';

class FakeSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onmessage: ((event: { readonly data: unknown }) => void) | null = null;
  onclose: ((event: { readonly code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  readonly sent: string[] = [];
  closedWith: number | null = null;
  send(data: string): void {
    this.sent.push(data);
  }
  close(code?: number): void {
    this.closedWith = code ?? 1005;
  }
  open(): void {
    this.onopen?.();
  }
  deliver(message: unknown): void {
    this.onmessage?.({ data: typeof message === 'string' ? message : JSON.stringify(message) });
  }
  serverClose(code: number): void {
    this.onclose?.({ code });
  }
}

const SYNC = Object.values(STATE_SYNC_EXAMPLES)[0];

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

function setup(options: { failTickets?: number } = {}) {
  const time = new FakeTime();
  const sockets: FakeSocket[] = [];
  const statuses: ConnectionStatus[] = [];
  const messages: ServerMessage[] = [];
  const ticketRequests: (string | null)[] = [];
  let invalid = 0;
  let failures = options.failTickets ?? 0;
  const connection = new GameConnection({
    requestTicket: (previousSessionId) => {
      ticketRequests.push(previousSessionId);
      if (failures > 0) {
        failures -= 1;
        return Promise.reject(new Error('platform down'));
      }
      const ticket: SessionTicket = {
        token: `token-${ticketRequests.length}`,
        sessionId: 'sim-session-0001',
        playerId: 'sim-jon-do',
        displayName: 'Jon Do',
        expiresAtMs: time.now() + 300_000,
      };
      return Promise.resolve(ticket);
    },
    openSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    firstFrame: (ticket) => JSON.stringify({ type: 'session.open', token: ticket.token }),
    setTimeout: time.setTimeout,
    clearTimeout: time.clearTimeout,
    jitter: () => 0.5,
    onStatus: (status) => statuses.push(status),
    onMessage: (message) => messages.push(message),
    onTicket: () => undefined,
    onInvalidFrame: () => {
      invalid += 1;
    },
  });
  const latest = (): FakeSocket => {
    const socket = sockets.at(-1);
    if (socket === undefined) throw new Error('no socket opened');
    return socket;
  };
  return { time, sockets, statuses, messages, ticketRequests, connection, latest, invalidCount: () => invalid };
}

describe('connection: token, first frame, state.sync (J4-I2)', () => {
  it('asks a token, opens the socket, sends the token first and is online at state.sync', async () => {
    const s = setup();
    s.connection.start();
    await settle();
    expect(s.ticketRequests).toEqual([null]);
    s.latest().open();
    expect(s.latest().sent).toEqual(['{"type":"session.open","token":"token-1"}']);
    expect(s.connection.send(CLIENT_MESSAGE_EXAMPLES['state.request'])).toBe(false);
    s.latest().deliver(SYNC);
    expect(s.connection.status).toBe('ONLINE');
    expect(s.messages.map((message) => message.type)).toEqual(['state.sync']);
    expect(s.connection.send(CLIENT_MESSAGE_EXAMPLES['state.request'])).toBe(true);
  });

  it('hands no frame to the game without validating it; an invalid frame stops the client (PROTOCOL §3)', async () => {
    const s = setup();
    s.connection.start();
    await settle();
    s.latest().open();
    s.latest().deliver(SYNC);
    s.latest().deliver({ type: 'round.started', roundId: 'r-1', startedAt: 1, crashPoint: 250 });
    expect(s.messages.map((message) => message.type)).toEqual(['state.sync']);
    expect(s.invalidCount()).toBe(1);
    expect(s.connection.status).toBe('OUTDATED');
    expect(s.connection.send(CLIENT_MESSAGE_EXAMPLES['state.request'])).toBe(false);
    s.time.advance(60_000);
    expect(s.sockets).toHaveLength(1);
  });
});

describe('connection: reconnection (PROTOCOL §6.16)', () => {
  it('reconnects after a network close with a growing delay and a FRESH token each time', async () => {
    const s = setup();
    s.connection.start();
    await settle();
    s.latest().open();
    s.latest().deliver(SYNC);
    s.latest().serverClose(1006);
    expect(s.connection.status).toBe('RECONNECTING');
    s.time.advance(499);
    await settle();
    expect(s.sockets).toHaveLength(1);
    s.time.advance(1);
    await settle();
    expect(s.sockets).toHaveLength(2);
    expect(s.ticketRequests).toEqual([null, 'sim-session-0001']);
    s.latest().serverClose(1006);
    s.time.advance(999);
    await settle();
    expect(s.sockets).toHaveLength(2);
    s.time.advance(1);
    await settle();
    expect(s.sockets).toHaveLength(3);
    s.latest().open();
    expect(s.latest().sent[0]).toContain('token-3');
    s.latest().deliver(SYNC);
    expect(s.connection.status).toBe('ONLINE');
  });

  it('does NOT reconnect on its own after 4001 (session opened elsewhere)', async () => {
    const s = setup();
    s.connection.start();
    await settle();
    s.latest().open();
    s.latest().deliver(SYNC);
    s.latest().deliver({ type: 'session.replaced', code: 'SESSION_REPLACED' });
    s.latest().serverClose(4001);
    expect(s.connection.status).toBe('REPLACED');
    s.time.advance(120_000);
    await settle();
    expect(s.sockets).toHaveLength(1);
    // The player asks to take the session back.
    s.connection.start();
    await settle();
    expect(s.sockets).toHaveLength(2);
  });

  it('gets a new token and reconnects after 4002', async () => {
    const s = setup();
    s.connection.start();
    await settle();
    s.latest().open();
    s.latest().deliver({ type: 'error', code: 'UNAUTHENTICATED', requestId: null });
    s.latest().serverClose(4002);
    s.time.advance(1_000);
    await settle();
    expect(s.ticketRequests).toHaveLength(2);
    expect(s.sockets).toHaveLength(2);
  });

  it('asks to reload after 4005 and stays down', async () => {
    const s = setup();
    s.connection.start();
    await settle();
    s.latest().serverClose(4005);
    expect(s.connection.status).toBe('OUTDATED');
    s.time.advance(60_000);
    await settle();
    expect(s.sockets).toHaveLength(1);
  });

  it('retries when the platform gives no token', async () => {
    const s = setup({ failTickets: 2 });
    s.connection.start();
    await settle();
    expect(s.sockets).toHaveLength(0);
    s.time.advance(500);
    await settle();
    s.time.advance(1_000);
    await settle();
    expect(s.sockets).toHaveLength(1);
  });

  it('treats a silent link as dead and reconnects', async () => {
    const s = setup();
    s.connection.start();
    await settle();
    s.latest().open();
    s.latest().deliver(SYNC);
    s.time.advance(SILENCE_LIMIT_MS);
    expect(s.connection.status).toBe('RECONNECTING');
    expect(s.sockets[0]?.closedWith).not.toBeNull();
    s.time.advance(500);
    await settle();
    expect(s.sockets).toHaveLength(2);
  });

  it('knows the conduct of every close code', () => {
    expect([4001, 4002, 4003, 4004, 4005, 1006].map(reconnectPolicyFor)).toEqual([
      'PLAYER_ACTION',
      'NEW_TOKEN',
      'BACKOFF',
      'BACKOFF',
      'RELOAD',
      'BACKOFF',
    ]);
    expect([0, 1, 2, 3, 4, 5, 9].map((attempt) => reconnectDelayMs(attempt, 0.5))).toEqual([500, 1_000, 2_000, 4_000, 8_000, 8_000, 8_000]);
  });
});
