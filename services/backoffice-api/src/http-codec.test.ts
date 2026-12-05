import { BACKOFFICE_API, BACKOFFICE_EXAMPLES, playerSearchQuerySchema } from '@shivala/protocol/backoffice';
import type { BackofficeRouteName } from '@shivala/protocol/backoffice';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { decodeQuery, encodeQuery, matchRoute } from './http-codec.js';

const ROUTE_NAMES = Object.keys(BACKOFFICE_API) as BackofficeRouteName[];
type Example = { readonly params?: Record<string, string>; readonly query?: unknown };
const example = (name: BackofficeRouteName): Example => (BACKOFFICE_EXAMPLES as Record<string, Example>)[name] ?? {};

const fill = (template: string, params: Record<string, string> | undefined): string =>
  template.replace(/\{([A-Za-z]+)\}/g, (_whole, key: string) => encodeURIComponent(params?.[key] ?? 'x'));

describe('routing of the contract', () => {
  it('finds every route of BACKOFFICE_API by its method and its example path, with its parameters', () => {
    expect(ROUTE_NAMES).toHaveLength(47);
    for (const name of ROUTE_NAMES) {
      const route = BACKOFFICE_API[name];
      const params = example(name).params;
      const found = matchRoute(route.method, fill(route.path, params));
      expect(found.kind, name).toBe('ROUTE');
      if (found.kind !== 'ROUTE') continue;
      expect(found.match.name).toBe(name);
      expect(found.match.params ?? undefined).toEqual(params);
    }
  });

  it('says when the path exists under another method, and decodes an escaped player identifier', () => {
    expect(matchRoute('DELETE', '/bo/v1/me').kind).toBe('METHOD_NOT_ALLOWED');
    expect(matchRoute('GET', '/bo/v1/nothing').kind).toBe('NONE');
    const found = matchRoute('GET', '/bo/v1/operators/demo-xof/players/a%2Fb');
    expect(found.kind === 'ROUTE' && found.match.params).toEqual({ operatorId: 'demo-xof', playerId: 'a/b' });
    expect(matchRoute('GET', '/bo/v1/operators/demo-xof/players/%E0%A4').kind).toBe('NONE');
  });
});

describe('encoding of a GET query (decided for Inès, J6-I1)', () => {
  it('round-trips the example query of every GET route through its strict schema', () => {
    for (const name of ROUTE_NAMES) {
      const route = BACKOFFICE_API[name];
      const query = example(name).query;
      if (route.method !== 'GET' || route.query === null || query === undefined) continue;
      const decoded = decodeQuery(route.query, new URLSearchParams(encodeQuery(query)));
      expect(decoded, name).toEqual(query);
      expect(v.safeParse(route.query, decoded).success, name).toBe(true);
    }
  });

  it('reads a left-out field as null, one array element as an array, and refuses what is not the schema', () => {
    const schema = BACKOFFICE_API.reportDays.query;
    expect(decodeQuery(schema, new URLSearchParams('operatorIds=demo-xof&from=2026-12-01&to=2026-12-02&limit=10'))).toEqual({
      operatorIds: ['demo-xof'],
      from: '2026-12-01',
      to: '2026-12-02',
      cursor: null,
      limit: 10,
    });
    const refuse = (text: string, routeSchema = schema) => v.safeParse(routeSchema as v.GenericSchema, decodeQuery(routeSchema, new URLSearchParams(text))).success;
    expect(refuse('operatorIds=demo-xof&from=2026-12-01&to=2026-12-02&limit=1.5')).toBe(false);
    expect(refuse('operatorIds=demo-xof&from=2026-12-01&to=2026-12-02&limit=10&limit=11')).toBe(false);
    expect(refuse('operatorIds=demo-xof&from=2026-12-01&to=2026-12-02&limit=10&extra=1')).toBe(false);
    expect(refuse('voidedOnly=yes&limit=10', BACKOFFICE_API.rounds.query)).toBe(false);
    expect(refuse('voidedOnly=true&limit=10', BACKOFFICE_API.rounds.query)).toBe(true);
    expect(refuse('playerId=p1&limit=5', playerSearchQuerySchema)).toBe(true);
  });
});
