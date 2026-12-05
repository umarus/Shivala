import { protocolV8 } from '@shivala/protocol';
import { SIMULATED_PLATFORM_EXAMPLES } from '@shivala/protocol/simulated';
import { describe, expect, it } from 'vitest';

import { parseClientMessage } from './protocol.js';
import type { FetchLike, SessionSettings } from './session.js';
import {
  CredentialSource,
  DEFAULT_OPERATOR_ID,
  readLaunch,
  readSessionSettings,
  requestSessionTicket,
  SessionError,
  sessionOpenFrame,
  withoutFragment,
} from './session.js';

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
  it('defaults to Jon Do, his operator demo-xof, the proxied platform route and the gateway of the page', () => {
    const settings = readSessionSettings({}, LOCATION);
    expect(settings).toEqual({
      platformUrl: '/sim/session',
      gatewayUrl: 'ws://127.0.0.1:5273/ws',
      playerId: 'sim-jon-do',
      operatorId: 'demo-xof',
    });
    expect(DEFAULT_OPERATOR_ID).toBe('demo-xof');
  });

  it('reads every setting from the environment', () => {
    const settings = readSessionSettings(
      {
        VITE_PLATFORM_URL: 'http://127.0.0.1:4100/sim/session',
        VITE_GATEWAY_URL: 'ws://127.0.0.1:4000/ws',
        VITE_PLAYER_ID: 'sim-other',
        VITE_OPERATOR_ID: 'demo-eur',
      },
      LOCATION,
    );
    expect(settings).toEqual({
      platformUrl: 'http://127.0.0.1:4100/sim/session',
      gatewayUrl: 'ws://127.0.0.1:4000/ws',
      playerId: 'sim-other',
      operatorId: 'demo-eur',
    });
  });

  it('takes the operator of the launch URL first, and ignores a malformed one', () => {
    const launch = { operatorId: 'demo-eur', ticket: null };
    expect(readSessionSettings({ VITE_OPERATOR_ID: 'other' }, LOCATION, launch).operatorId).toBe('demo-eur');
    expect(readSessionSettings({ VITE_OPERATOR_ID: 'Not An Id' }, LOCATION).operatorId).toBe('demo-xof');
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

  it('without a ticket, each connection opens with a FRESH token of the platform, in a version 8 session.open', async () => {
    const { fetch, calls } = fakeFetch([
      { status: 200, body: ANSWER },
      { status: 200, body: ANSWER },
    ]);
    const source = new CredentialSource(settings, fetch, null);
    const first = await source.next(null);
    expect(first).toEqual({ credential: { kind: 'TOKEN', token: ANSWER.token }, sessionId: ANSWER.sessionId, displayName: 'Jon Do' });
    await source.next(first.sessionId);
    expect(calls).toHaveLength(2);
    const frame: unknown = JSON.parse(sessionOpenFrame(settings, first));
    expect(frame).toEqual({ type: 'session.open', protocolVersion: 8, operatorId: 'demo-xof', credential: { kind: 'TOKEN', token: ANSWER.token } });
    expect(parseClientMessage(frame).ok).toBe(true);
  });
});

describe('launch by ticket (PROTOCOL §9.1, D-111)', () => {
  const TICKET = protocolV8.CLIENT_MESSAGE_EXAMPLES['session.open'].credential.ticket;

  it('reads the operator of the query and the ticket of the fragment, and nothing malformed', () => {
    expect(readLaunch({ search: '?operator=demo-eur', hash: `#ticket=${TICKET}` })).toEqual({ operatorId: 'demo-eur', ticket: TICKET });
    expect(readLaunch({ search: '', hash: '' })).toEqual({ operatorId: null, ticket: null });
    expect(readLaunch({ search: '?operator=DEMO', hash: '#ticket=short' })).toEqual({ operatorId: null, ticket: null });
    // A ticket in the query (sent to servers) is not read: only the fragment.
    expect(readLaunch({ search: `?operator=demo-eur&ticket=${TICKET}`, hash: '' }).ticket).toBeNull();
  });

  it('erases the fragment from the address', () => {
    expect(withoutFragment(`https://jeu.example/?operator=demo-eur#ticket=${TICKET}`)).toBe('https://jeu.example/?operator=demo-eur');
    expect(withoutFragment('http://127.0.0.1:5273/')).toBe('http://127.0.0.1:5273/');
  });

  it('sends the ticket ONCE, asks no token of the platform, then needs a new launch', async () => {
    const { fetch, calls } = fakeFetch([{ status: 200, body: ANSWER }]);
    const launched = readSessionSettings({}, LOCATION, { operatorId: 'demo-eur', ticket: TICKET });
    const source = new CredentialSource(launched, fetch, TICKET);
    expect(source.launchedByTicket).toBe(true);
    const grant = await source.next(null);
    expect(grant).toEqual({ credential: { kind: 'TICKET', ticket: TICKET }, sessionId: null, displayName: null });
    expect(JSON.parse(sessionOpenFrame(launched, grant))).toEqual(protocolV8.CLIENT_MESSAGE_EXAMPLES['session.open']);
    await expect(source.next(null)).rejects.toMatchObject({ reason: 'RELAUNCH' });
    expect(calls).toHaveLength(0);
  });
});
