import type { Transport, TransportRequest, TransportResponse } from './client.js';

/**
 * Transport to the real API (J6-Y2, `services/backoffice-api`), SAME ORIGIN (in development the
 * Vite proxy sends `/bo/v1` to the API), session cookie only (`HttpOnly`, set by the API: the
 * application never reads nor writes it). Agreed with Yao (J6-Y2): the anti-forgery header is
 * `X-CSRF-Token`, its value `me.csrf`, on every route that writes; a `GET` carries one key per
 * non-null field, an array repeats its key, numbers in decimal digits, booleans `true`/`false`.
 * The live stream is a server-sent event stream whose events are named `live`.
 */
export const CSRF_HEADER = 'X-CSRF-Token';
/** Name of the events of `GET /bo/v1/live/stream` (README of the API). */
export const LIVE_EVENT = 'live';

type FetchLike = (input: string, init: RequestInit) => Promise<{ readonly status: number; json(): Promise<unknown> }>;

/** What the transport needs of `EventSource` (a test hands it a fake). */
export interface EventSourceLike {
  readonly readyState: number;
  addEventListener(type: string, listener: (event: { readonly data?: unknown }) => void): void;
  close(): void;
}
type EventSourceFactory = (url: string) => EventSourceLike;
const EVENT_SOURCE_CLOSED = 2;

function urlOf(path: string, query: unknown): string {
  const search = encodeQuery(query);
  return `${path}${search === '' ? '' : `?${search}`}`;
}

/**
 * Does the real API answer at this origin? `GET /bo/v1/me` answers `200` (a session is open) or
 * an error of the contract (`401 UNAUTHENTICATED`). Anything else (no answer, the HTML page of a
 * static server, a proxy that finds nobody behind it) means no API.
 */
export async function probeApi(fetchImpl: FetchLike = (input, init) => fetch(input, init)): Promise<boolean> {
  try {
    const response = await fetchImpl('/bo/v1/me', { method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json' } });
    const body: unknown = await response.json().catch(() => null);
    if (response.status === 200) return typeof body === 'object' && body !== null && 'user' in body;
    return typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string';
  } catch {
    return false;
  }
}

/** `{ operatorIds: ['a', 'b'], cursor: null, limit: 50 }` -> `operatorIds=a&operatorIds=b&limit=50`. */
export function encodeQuery(query: unknown): string {
  if (query === null || typeof query !== 'object') return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query as Record<string, unknown>)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item === null || item === undefined) continue;
      if (typeof item !== 'string' && typeof item !== 'number' && typeof item !== 'boolean') throw new TypeError(`encodeQuery: ${key} is not a plain value`);
      search.append(key, String(item));
    }
  }
  return search.toString();
}

export function createHttpTransport(fetchImpl: FetchLike = (input, init) => fetch(input, init), eventSource: EventSourceFactory = (url) => new EventSource(url)): Transport {
  return {
    stream(request: TransportRequest, onData: (body: unknown) => void, onError: () => void): () => void {
      const source = eventSource(urlOf(request.path, request.query));
      let closed = false;
      source.addEventListener(LIVE_EVENT, (event) => {
        if (closed || typeof event.data !== 'string') return;
        let body: unknown;
        try {
          body = JSON.parse(event.data);
        } catch {
          body = null;
        }
        onData(body);
      });
      // The browser reconnects by itself after a cut; once it gives up (401, server gone), say so once.
      source.addEventListener('error', () => {
        if (closed || source.readyState !== EVENT_SOURCE_CLOSED) return;
        closed = true;
        onError();
      });
      return () => {
        closed = true;
        source.close();
      };
    },
    async send(request: TransportRequest): Promise<TransportResponse> {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (request.method === 'POST') headers['Content-Type'] = 'application/json';
      if (request.csrf !== null) headers[CSRF_HEADER] = request.csrf;
      const response = await fetchImpl(request.method === 'GET' ? urlOf(request.path, request.query) : request.path, {
        method: request.method,
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers,
        ...(request.method === 'POST' ? { body: JSON.stringify(request.body ?? {}) } : {}),
      });
      const body: unknown = await response.json().catch(() => null);
      return { status: response.status, body };
    },
  };
}
