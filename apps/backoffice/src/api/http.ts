import type { Transport, TransportRequest, TransportResponse } from './client.js';

/**
 * Transport to the real API (J6-Y2), same origin, session cookie only (`HttpOnly`, set by the
 * API: the application never reads nor writes it). NOT USED in J6-I1, which runs against the
 * double: written now so that the switch is one line, and so its rules are tested.
 *
 * To agree with Yao when J6-Y2 lands (written in the journal): the name of the anti-forgery
 * header and the encoding of the query (here: one key per non-null field, arrays repeated).
 */
export const CSRF_HEADER = 'X-CSRF-Token';

type FetchLike = (input: string, init: RequestInit) => Promise<{ readonly status: number; json(): Promise<unknown> }>;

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

export function createHttpTransport(fetchImpl: FetchLike = (input, init) => fetch(input, init)): Transport {
  return {
    async send(request: TransportRequest): Promise<TransportResponse> {
      const query = request.method === 'GET' ? encodeQuery(request.query) : '';
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (request.method === 'POST') headers['Content-Type'] = 'application/json';
      if (request.csrf !== null) headers[CSRF_HEADER] = request.csrf;
      const response = await fetchImpl(`${request.path}${query === '' ? '' : `?${query}`}`, {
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
