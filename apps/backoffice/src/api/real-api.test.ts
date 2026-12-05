import { describe, expect, it, vi } from 'vitest';

import { BACKOFFICE_EXAMPLES } from '@shivala/protocol/backoffice';

import { ApiClient } from './client.js';
import type { Transport } from './client.js';
import { DOUBLE_STREAM_INTERVAL_MS, createDoubleTransport } from './double.js';
import { LIVE_EVENT, createHttpTransport, probeApi } from './http.js';
import type { EventSourceLike } from './http.js';
import { chooseApiMode } from './mode.js';
import { DOUBLE_CODES, DOUBLE_PASSWORD } from './personas.js';

/** J6-I2: the page on the real API (J6-Y2), the double kept as an explicit development mode. */

const json = (status: number, body: unknown) => async () => ({ status, json: async () => body });

describe('which API the page talks to (src/api/mode.ts)', () => {
  const never = async (): Promise<boolean> => {
    throw new Error('must not probe');
  };

  it('a build for a real platform talks to the real API, never to the double', async () => {
    expect(await chooseApiMode({ configured: 'http', production: false, search: '?doublure', probe: never })).toEqual({ kind: 'HTTP' });
    expect(await chooseApiMode({ configured: undefined, production: true, search: '?doublure', probe: never })).toEqual({ kind: 'HTTP' });
  });

  it('the double is a mode that is asked for: variable, or the address', async () => {
    expect(await chooseApiMode({ configured: 'double', production: true, search: '', probe: never })).toEqual({ kind: 'DOUBLE', reason: 'ASKED' });
    expect(await chooseApiMode({ configured: undefined, production: false, search: '?doublure=vide', probe: never })).toEqual({ kind: 'DOUBLE', reason: 'ASKED' });
    expect(await chooseApiMode({ configured: undefined, production: false, search: '?doublure', probe: never })).toEqual({ kind: 'DOUBLE', reason: 'ASKED' });
  });

  it('in development the real API wins when it answers; the double only when nothing answers', async () => {
    expect(await chooseApiMode({ configured: undefined, production: false, search: '', probe: async () => true })).toEqual({ kind: 'HTTP' });
    expect(await chooseApiMode({ configured: undefined, production: false, search: '', probe: async () => false })).toEqual({ kind: 'DOUBLE', reason: 'NO_API' });
  });

  it('probes GET /bo/v1/me: an error of the contract or a session means an API', async () => {
    const seen: string[] = [];
    expect(await probeApi(async (input) => (seen.push(input), { status: 401, json: async () => ({ error: 'UNAUTHENTICATED', requestId: null }) }))).toBe(true);
    expect(seen).toEqual(['/bo/v1/me']);
    expect(await probeApi(json(200, BACKOFFICE_EXAMPLES.me.response))).toBe(true);
  });

  it('a page of a static server, a proxy with nobody behind, or no answer: no API', async () => {
    expect(await probeApi(async () => ({ status: 404, json: async () => Promise.reject(new SyntaxError('html')) }))).toBe(false);
    expect(await probeApi(json(502, null))).toBe(false);
    expect(await probeApi(json(200, { hello: 'world' }))).toBe(false);
    expect(await probeApi(async () => Promise.reject(new TypeError('network')))).toBe(false);
  });
});

class FakeEventSource implements EventSourceLike {
  readyState = 0;
  closed = false;
  readonly listeners = new Map<string, ((event: { readonly data?: unknown }) => void)[]>();
  constructor(readonly url: string) {}
  addEventListener(type: string, listener: (event: { readonly data?: unknown }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string, data?: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener({ data });
  }
  close(): void {
    this.closed = true;
    this.readyState = 2;
  }
}

describe('live stream over HTTP (server-sent events `live`)', () => {
  function setUp() {
    const sources: FakeEventSource[] = [];
    const transport = createHttpTransport(json(200, null), (url) => {
      const source = new FakeEventSource(url);
      sources.push(source);
      return source;
    });
    return { client: new ApiClient(transport), sources };
  }

  it('opens /bo/v1/live/stream with the query of the contract and checks every event', () => {
    const { client, sources } = setUp();
    const values: unknown[] = [];
    const failures: unknown[] = [];
    const close = client.stream('liveStream', { query: { operatorId: 'demo-eur' } }, (value) => values.push(value), (failure) => failures.push(failure));
    expect(sources[0]?.url).toBe('/bo/v1/live/stream?operatorId=demo-eur');
    sources[0]?.emit(LIVE_EVENT, JSON.stringify(BACKOFFICE_EXAMPLES.live.response));
    expect(values).toHaveLength(1);
    // An event the contract does not know is never shown.
    sources[0]?.emit(LIVE_EVENT, JSON.stringify({ ...BACKOFFICE_EXAMPLES.live.response, round: { ...BACKOFFICE_EXAMPLES.live.response.round, crashPointCents: 250 } }));
    sources[0]?.emit(LIVE_EVENT, 'not json');
    expect(values).toHaveLength(1);
    expect(failures).toEqual([{ kind: 'UNREADABLE' }, { kind: 'UNREADABLE' }]);
    close?.();
    expect(sources[0]?.closed).toBe(true);
  });

  it('a cut the browser reconnects is not a loss; a stream closed for good is reported once', () => {
    const { client, sources } = setUp();
    const failures: unknown[] = [];
    client.stream('liveStream', { query: { operatorId: null } }, () => undefined, (failure) => failures.push(failure));
    const source = sources[0] as FakeEventSource;
    source.readyState = 0; // CONNECTING: the browser tries again
    source.emit('error');
    expect(failures).toEqual([]);
    source.readyState = 2; // CLOSED: 401, or the server is gone
    source.emit('error');
    source.emit('error');
    expect(failures).toEqual([{ kind: 'NETWORK' }]);
  });

  it('refuses a query outside the contract before opening anything', () => {
    const { client, sources } = setUp();
    const failures: { kind: string }[] = [];
    client.stream('liveStream', { query: { operatorId: 'Not An Id!' } }, () => undefined, (failure) => failures.push(failure));
    expect(sources).toEqual([]);
    expect(failures[0]?.kind).toBe('INVALID_INPUT');
  });

  it('a transport without streams lets the screen poll', () => {
    const transport: Transport = { send: async () => ({ status: 200, body: null }) };
    expect(new ApiClient(transport).stream('liveStream', { query: { operatorId: null } }, () => undefined, () => undefined)).toBeNull();
  });
});

describe('the double streams too (development mode)', () => {
  it('sends the live dashboard every second, and stops on an error', async () => {
    vi.useFakeTimers();
    try {
      const client = new ApiClient(createDoubleTransport());
      expect((await client.call('login', { body: { email: 'plateforme@plateforme.example', password: DOUBLE_PASSWORD } })).ok).toBe(true);
      expect((await client.call('secondFactor', { body: { code: DOUBLE_CODES[0] ?? '' } })).ok).toBe(true);
      const values: unknown[] = [];
      const failures: unknown[] = [];
      const close = client.stream('liveStream', { query: { operatorId: null } }, (value) => values.push(value), (failure) => failures.push(failure));
      await vi.advanceTimersByTimeAsync(DOUBLE_STREAM_INTERVAL_MS * 2 + 10);
      expect(values.length).toBeGreaterThanOrEqual(3);
      await client.call('logout', { body: {} });
      await vi.advanceTimersByTimeAsync(DOUBLE_STREAM_INTERVAL_MS + 10);
      expect(failures).toEqual([{ kind: 'NETWORK' }]);
      close?.();
    } finally {
      vi.useRealTimers();
    }
  });
});
