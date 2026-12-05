import { BACKOFFICE_API_ALL } from '@shivala/protocol/backoffice';
import type { BackofficeAnyRouteName, BackofficeRoute } from '@shivala/protocol/backoffice';
import type * as v from 'valibot';

/**
 * How a request reaches the routes of the contract (`BACKOFFICE_API_ALL`: the 47 routes and the additions of J6-A3), decided here and written
 * in the README of the service (J6-Y2, asked by Inès in J6-I1):
 *
 * - the anti-forgery value travels in the header `X-CSRF-Token` on every route that writes;
 * - a `GET` query is ONE KEY PER NON-NULL FIELD: a `null` field is left out (and read back as
 *   `null`), an array repeats its key (`operatorIds=a&operatorIds=b`, one element = one key), a
 *   number is written in decimal digits, a boolean `true` or `false`. A key given twice for a
 *   field that is not an array, a number that is not an integer, an unknown key: the query is
 *   refused (the strict schema of the route says so).
 */
export const CSRF_HEADER = 'x-csrf-token';

type AnySchema = v.GenericSchema & { readonly type: string; readonly wrapped?: AnySchema; readonly entries?: Record<string, AnySchema> };

type FieldKind = 'string' | 'number' | 'boolean' | 'array' | 'other';

function unwrap(schema: AnySchema): { readonly kind: FieldKind; readonly nullable: boolean } {
  let current = schema;
  let nullable = false;
  while ((current.type === 'nullable' || current.type === 'optional' || current.type === 'nullish') && current.wrapped !== undefined) {
    nullable = true;
    current = current.wrapped;
  }
  const kind: FieldKind = current.type === 'string' || current.type === 'picklist' ? 'string' : current.type === 'number' ? 'number' : current.type === 'boolean' ? 'boolean' : current.type === 'array' ? 'array' : 'other';
  return { kind, nullable };
}

/** Sentinel for a value that cannot be what the schema wants: makes the strict check fail. */
const REFUSED = Symbol('refused');

function decodeScalar(kind: FieldKind, text: string): unknown {
  switch (kind) {
    case 'number':
      return /^-?(0|[1-9]\d{0,15})$/.test(text) ? Number(text) : REFUSED;
    case 'boolean':
      return text === 'true' ? true : text === 'false' ? false : REFUSED;
    default:
      return text;
  }
}

/**
 * The object a query string stands for, under the conventions above, to be checked by the
 * route's strict schema. Never throws: what does not decode becomes a value the schema refuses.
 */
export function decodeQuery(schema: v.GenericSchema | null, search: URLSearchParams): unknown {
  const entries = (schema as AnySchema | null)?.entries;
  const keys = new Set(search.keys());
  if (entries === undefined) return keys.size === 0 ? null : Object.fromEntries(search);
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(entries)) {
    const { kind, nullable } = unwrap(entry);
    const values = search.getAll(key);
    if (values.length === 0) {
      if (kind === 'array') continue;
      if (nullable) result[key] = null;
      continue;
    }
    if (kind === 'array') {
      result[key] = values;
      continue;
    }
    result[key] = values.length === 1 ? decodeScalar(kind, values[0] ?? '') : REFUSED;
  }
  for (const key of keys) if (!(key in entries)) result[key] = search.get(key);
  return result;
}

/** The inverse of `decodeQuery`, for the tests and the clients written in this repository. */
export function encodeQuery(query: unknown): string {
  if (query === null || typeof query !== 'object') return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query as Record<string, unknown>)) {
    for (const item of Array.isArray(value) ? (value as unknown[]) : [value]) {
      if (item === null || item === undefined) continue;
      search.append(key, String(item as string | number | boolean));
    }
  }
  return search.toString();
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

export interface MatchedRoute {
  readonly name: BackofficeAnyRouteName;
  readonly route: BackofficeRoute;
  readonly params: Record<string, string> | null;
}

interface CompiledRoute {
  readonly name: BackofficeAnyRouteName;
  readonly route: BackofficeRoute;
  readonly pattern: RegExp;
  readonly keys: readonly string[];
  /** Literal segments first: `/rounds/current/bets` wins over `/rounds/{roundId}/…`. */
  readonly literalCount: number;
}

const COMPILED: readonly CompiledRoute[] = (Object.entries(BACKOFFICE_API_ALL) as [BackofficeAnyRouteName, BackofficeRoute][])
  .map(([name, route]) => {
    const keys: string[] = [];
    const source = route.path
      .split('/')
      .map((segment) => {
        const parameter = /^\{([A-Za-z]+)\}$/.exec(segment);
        if (parameter === null) return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        keys.push(parameter[1] ?? '');
        return '([^/]+)';
      })
      .join('/');
    return { name, route, pattern: new RegExp(`^${source}$`), keys, literalCount: route.path.split('/').length - keys.length };
  })
  .sort((a, b) => b.literalCount - a.literalCount);

/** Paths of the service besides the contract's: the download of an export file. */
export type PathMatch = { readonly kind: 'ROUTE'; readonly match: MatchedRoute } | { readonly kind: 'METHOD_NOT_ALLOWED' } | { readonly kind: 'NONE' };

/** The route of the contract a method and a path name; parameters URL-decoded (a malformed escape: no route). */
export function matchRoute(method: string, pathname: string): PathMatch {
  let sameMethodMissing = false;
  for (const compiled of COMPILED) {
    const found = compiled.pattern.exec(pathname);
    if (found === null) continue;
    if (compiled.route.method !== method) {
      sameMethodMissing = true;
      continue;
    }
    const params: Record<string, string> = {};
    try {
      compiled.keys.forEach((key, index) => {
        params[key] = decodeURIComponent(found[index + 1] ?? '');
      });
    } catch {
      return { kind: 'NONE' };
    }
    return { kind: 'ROUTE', match: { name: compiled.name, route: compiled.route, params: compiled.keys.length === 0 ? null : params } };
  }
  return sameMethodMissing ? { kind: 'METHOD_NOT_ALLOWED' } : { kind: 'NONE' };
}
