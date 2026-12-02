import { SIMULATED_PLATFORM_EXAMPLES } from '@shivala/protocol/simulated';
import { describe, expect, it } from 'vitest';

import type { FetchLike, SessionSettings } from './session.js';
import { firstFrameFor, gatewayUrlFor, readSessionSettings, requestSessionTicket, SessionError } from './session.js';

const LOCATION = { protocol: 'http:', host: '127.0.0.1:5273' };
const ANSWER = SIMULATED_PLATFORM_EXAMPLES.response;

function fakeFetch(answers: { status: number; body: unknown }[]): { fetch: FetchLike; calls: { url: string; body: unknown }[] } {
  const calls: { url: string; body: unknown }[] = [];
  const fetch: FetchLike = (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) as unknown });
    const answer = answers.shift() ?? { status: 500, body: null };
    return Promise.resolve({ ok: answer.status === 200, status: answer.status, json: () => Promise.resolve(answer.body) });
  };
  return { fetch, calls };
}

describe('session settings (VITE_…)', () => {
  it('defaults to Jon Do, the proxied platform route and the scripted server', () => {
    const settings = readSessionSettings({}, LOCATION);
    expect(settings).toMatchObject({
      platformUrl: '/sim/session',
      gatewayUrl: 'ws://127.0.0.1:5273/ws',
      playerId: 'sim-jon-do',
      tokenTransport: 'first-message',
    });
  });

  it('reads every setting from the environment', () => {
    const settings = readSessionSettings(
      {
        VITE_PLATFORM_URL: 'http://127.0.0.1:4100/sim/session',
        VITE_GATEWAY_URL: 'ws://127.0.0.1:4000/ws',
        VITE_PLAYER_ID: 'sim-other',
        VITE_TOKEN_TRANSPORT: 'query',
        VITE_TOKEN_QUERY_PARAM: 't',
        VITE_AUTH_MESSAGE_TEMPLATE: '{"type":"auth","jwt":"$TOKEN"}',
      },
      LOCATION,
    );
    expect(settings).toEqual({
      platformUrl: 'http://127.0.0.1:4100/sim/session',
      gatewayUrl: 'ws://127.0.0.1:4000/ws',
      playerId: 'sim-other',
      tokenTransport: 'query',
      tokenQueryParam: 't',
      authMessageTemplate: '{"type":"auth","jwt":"$TOKEN"}',
    });
  });

  it('uses wss on an https page', () => {
    expect(readSessionSettings({}, { protocol: 'https:', host: 'jeu.example' }).gatewayUrl).toBe('wss://jeu.example/ws');
  });
});

describe('session token (INTEGRATION-SIMULEE §B.2)', () => {
  const settings: SessionSettings = readSessionSettings({}, LOCATION);

  it('asks a new session first, then a fresh token of the same session', async () => {
    const { fetch, calls } = fakeFetch([
      { status: 200, body: ANSWER },
      { status: 200, body: ANSWER },
    ]);
    const first = await requestSessionTicket(settings, fetch, null);
    await requestSessionTicket(settings, fetch, first.sessionId);
    expect(calls.map((call) => call.body)).toEqual([
      { playerId: 'sim-jon-do', sessionId: null },
      { playerId: 'sim-jon-do', sessionId: first.sessionId },
    ]);
    expect(first.displayName).toBe('Jon Do');
  });

  it('opens a new session when the platform no longer knows the old one', async () => {
    const { fetch, calls } = fakeFetch([
      { status: 404, body: { code: 'UNKNOWN_SESSION' } },
      { status: 200, body: ANSWER },
    ]);
    await requestSessionTicket(settings, fetch, 'sim-session-0009');
    expect(calls.map((call) => call.body)).toEqual([
      { playerId: 'sim-jon-do', sessionId: 'sim-session-0009' },
      { playerId: 'sim-jon-do', sessionId: null },
    ]);
  });

  it('refuses an answer that is not the contract', async () => {
    const { fetch } = fakeFetch([{ status: 200, body: { token: 'x' } }]);
    await expect(requestSessionTicket(settings, fetch, null)).rejects.toBeInstanceOf(SessionError);
  });

  it('reports a refusal and a network failure without leaking a token', async () => {
    const { fetch } = fakeFetch([{ status: 404, body: { code: 'UNKNOWN_DEMO_PLAYER' } }]);
    await expect(requestSessionTicket(settings, fetch, null)).rejects.toMatchObject({ reason: 'REFUSED' });
    const failing: FetchLike = () => Promise.reject(new TypeError('fetch failed'));
    await expect(requestSessionTicket(settings, failing, null)).rejects.toMatchObject({ reason: 'NETWORK' });
  });

  it('never puts the token in the URL unless asked to', async () => {
    const { fetch } = fakeFetch([{ status: 200, body: ANSWER }]);
    const ticket = await requestSessionTicket(settings, fetch, null);
    expect(gatewayUrlFor(settings, ticket)).toBe('ws://127.0.0.1:5273/ws');
    const frame = firstFrameFor(settings, ticket);
    expect(JSON.parse(frame ?? '')).toEqual({ type: 'session.open', token: ticket.token, protocolVersion: 7 });
    const byQuery: SessionSettings = { ...settings, tokenTransport: 'query' };
    expect(gatewayUrlFor(byQuery, ticket)).toBe(`ws://127.0.0.1:5273/ws?token=${encodeURIComponent(ticket.token)}`);
    expect(firstFrameFor(byQuery, ticket)).toBeNull();
  });
});
