import { describe, expect, it } from 'vitest';

import { validate } from '../shared/validation.js';
import { CLIENT_MESSAGE_CATALOG, SERVER_MESSAGE_TYPES } from './catalog.js';
import { SESSION_OPEN_TIMEOUT_MS, SESSION_OPEN_TOKEN_MAX_LENGTH, clientMessageSchema, sessionOpenMessageSchema } from './client-messages.js';
import { PROTOCOL_VERSION } from './common.js';
import { CLIENT_MESSAGE_EXAMPLES, STATE_SYNC_EXAMPLES } from './examples.js';
import { parseClientMessage, parseServerMessage } from './parse.js';
import { WS_CLOSE_CATALOG, WS_CLOSE_CODES } from './server-messages.js';

/**
 * Version 7 of the protocol (J3-Y1, D-096): `session.open`, first frame of every connection.
 * It is the only way a session token reaches the gateway: never the URL, never a header.
 */

const open = CLIENT_MESSAGE_EXAMPLES['session.open'];
const accepts = (message: unknown): boolean => validate(clientMessageSchema, message).ok;

describe('session.open (version 7, D-096)', () => {
  it('the protocol is at version 7, and state.sync announces it', () => {
    expect(PROTOCOL_VERSION).toBe(7);
    expect(STATE_SYNC_EXAMPLES.RUNNING.protocolVersion).toBe(7);
    expect(open.protocolVersion).toBe(PROTOCOL_VERSION);
  });

  it('is exactly { type, protocolVersion, token }: strict, nothing optional, no player and no idempotency key', () => {
    expect(Object.keys(sessionOpenMessageSchema.entries).sort()).toEqual(['protocolVersion', 'token', 'type']);
    expect(parseClientMessage(open)).toEqual({ ok: true, value: open });
    expect(parseClientMessage(JSON.stringify(open))).toEqual({ ok: true, value: open });
    for (const key of ['protocolVersion', 'token'] as const) {
      const { [key]: _removed, ...rest } = open;
      expect(accepts(rest), key).toBe(false);
    }
    for (const extra of ['playerId', 'requestId', 'sessionId', 'displayName']) {
      expect(accepts({ ...open, [extra]: 'x' }), extra).toBe(false);
    }
  });

  it('the token is an opaque, non-empty text of bounded length; the schema does not read it', () => {
    for (const token of ['x', 'a.b.c', 'shsim1.payload.signature', 'é'.repeat(10), 't'.repeat(SESSION_OPEN_TOKEN_MAX_LENGTH)]) {
      expect(accepts({ ...open, token }), token.slice(0, 12)).toBe(true);
    }
    for (const token of ['', 't'.repeat(SESSION_OPEN_TOKEN_MAX_LENGTH + 1), null, 42, ['x'], { token: 'x' }]) {
      expect(accepts({ ...open, token })).toBe(false);
    }
    expect(SESSION_OPEN_TOKEN_MAX_LENGTH).toBe(4_096);
  });

  it('the version is a positive integer: the schema accepts another version than ours, so that the gateway can answer 4005 instead of INVALID_MESSAGE', () => {
    for (const protocolVersion of [1, 6, PROTOCOL_VERSION, PROTOCOL_VERSION + 1]) {
      expect(accepts({ ...open, protocolVersion }), String(protocolVersion)).toBe(true);
    }
    for (const protocolVersion of [0, -1, 1.5, '7', null]) {
      expect(accepts({ ...open, protocolVersion }), String(protocolVersion)).toBe(false);
    }
  });

  it('a parse failure never echoes the token: the issues name paths and rules only', () => {
    const secret = 'shsim1.very-secret-token-value.0123456789abcdef';
    const parsed = parseClientMessage({ type: 'session.open', protocolVersion: 'seven', token: secret, more: secret });
    expect(parsed.ok).toBe(false);
    expect(JSON.stringify(parsed)).not.toContain(secret);
    expect(JSON.stringify(parsed)).not.toContain('very-secret');
  });

  it('is a client message only, reads nothing and moves no money', () => {
    expect(CLIENT_MESSAGE_CATALOG.find((descriptor) => descriptor.type === 'session.open')).toMatchObject({ inSpec: false, movesMoney: false });
    expect(SERVER_MESSAGE_TYPES as readonly string[]).not.toContain('session.open');
    expect(parseServerMessage(open).ok).toBe(false);
  });

  it('the gateway waits 5 seconds for it, and the close codes it leads to exist: 4002 with UNAUTHENTICATED, 4005 without a message', () => {
    expect(SESSION_OPEN_TIMEOUT_MS).toBe(5_000);
    expect(WS_CLOSE_CATALOG.find((entry) => entry.code === WS_CLOSE_CODES.unauthenticated)).toMatchObject({ lastMessageCode: 'UNAUTHENTICATED', reconnect: 'NEW_TOKEN' });
    expect(WS_CLOSE_CATALOG.find((entry) => entry.code === WS_CLOSE_CODES.protocolMismatch)).toMatchObject({ lastMessageCode: null, reconnect: 'RELOAD' });
  });
});
