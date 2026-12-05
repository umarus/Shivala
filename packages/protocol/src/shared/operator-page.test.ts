import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import {
  OPERATOR_PAGE_PROTOCOL,
  OPERATOR_PAGE_TICKET_REQUESTS_PER_HOUR,
  OPERATOR_PAGE_TICKET_TIMEOUT_MS,
  gameToOperatorPageMessageSchema,
  operatorPageOriginSchema,
  operatorPageToGameMessageSchema,
  readLaunchLocation,
} from './operator-page.js';

const TICKET = 'Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0Z2FyYnk';
const NONCE = 'q2Vt9LwXc0aR7bYz';
const request = { type: 'shivala.ticket_request', protocol: OPERATOR_PAGE_PROTOCOL, operatorId: 'demo-eur', nonce: NONCE, reason: 'RECONNECT' } as const;

describe('J6-A3 — a new ticket handed by the operator\'s page (request of Inès, J6-I7 point 2; D-123)', () => {
  it('the request of the game carries no secret; the answers are a ticket, a token, or « unavailable »', () => {
    expect(v.is(gameToOperatorPageMessageSchema, request)).toBe(true);
    expect(Object.keys(request).sort()).toEqual(['nonce', 'operatorId', 'protocol', 'reason', 'type']);
    for (const answer of [
      { type: 'shivala.ticket', protocol: 1, operatorId: 'demo-eur', nonce: NONCE, ticket: TICKET },
      { type: 'shivala.token', protocol: 1, operatorId: 'demo-eur', nonce: NONCE, token: 'op-token-2f9c7e1a4b8d6f3e' },
      { type: 'shivala.ticket_unavailable', protocol: 1, operatorId: 'demo-eur', nonce: NONCE },
    ]) expect(v.is(operatorPageToGameMessageSchema, answer), answer.type).toBe(true);
  });

  it('refuses another protocol, a malformed ticket, a missing nonce, an extra field, a request disguised as an answer', () => {
    const ticket = { type: 'shivala.ticket', protocol: 1, operatorId: 'demo-eur', nonce: NONCE, ticket: TICKET };
    expect(v.is(operatorPageToGameMessageSchema, { ...ticket, protocol: 2 })).toBe(false);
    expect(v.is(operatorPageToGameMessageSchema, { ...ticket, ticket: 'short' })).toBe(false);
    const { nonce: _nonce, ...withoutNonce } = ticket;
    expect(v.is(operatorPageToGameMessageSchema, withoutNonce)).toBe(false);
    expect(v.is(operatorPageToGameMessageSchema, { ...ticket, playerId: 'p-1' })).toBe(false);
    expect(v.is(operatorPageToGameMessageSchema, request)).toBe(false);
    expect(v.is(gameToOperatorPageMessageSchema, ticket)).toBe(false);
  });

  it('bounds: one answer within 10 seconds, ten requests an hour', () => {
    expect(OPERATOR_PAGE_TICKET_TIMEOUT_MS).toBe(10_000);
    expect(OPERATOR_PAGE_TICKET_REQUESTS_PER_HOUR).toBe(10);
  });

  it('the launch URL is read once: operator and origin in the query, ticket in the fragment only', () => {
    expect(readLaunchLocation({ search: '?operator=demo-eur&embedOrigin=https%3A%2F%2Foperateur.example', hash: `#ticket=${TICKET}` })).toEqual({
      operatorId: 'demo-eur',
      ticket: TICKET,
      embedOrigin: 'https://operateur.example',
    });
    expect(readLaunchLocation({ search: `?operator=demo-eur&ticket=${TICKET}`, hash: '' })).toEqual({ operatorId: 'demo-eur', ticket: null, embedOrigin: null });
    expect(readLaunchLocation({ search: '?operator=DEMO&embedOrigin=*', hash: '#ticket=short' })).toEqual({ operatorId: null, ticket: null, embedOrigin: null });
    expect(v.is(operatorPageOriginSchema, 'http://127.0.0.1:5173')).toBe(true);
    expect(v.is(operatorPageOriginSchema, 'https://operateur.example/')).toBe(false);
  });
});
