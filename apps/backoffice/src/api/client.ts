import * as v from 'valibot';

import { BACKOFFICE_API, backofficeErrorSchema, liveDashboardSchema, loginResponseSchema, meSchema, operatorSheetSchema, pageOf, emptyResponseSchema } from '@shivala/protocol/backoffice';
import type { BackofficeErrorCode, BackofficeRoute, BackofficeRouteName } from '@shivala/protocol/backoffice';

/**
 * The one door of the application to the back-office API (`/bo/v1`, D-110). Every call names a
 * route of the contract (`BACKOFFICE_API`): its parameters, query and body are checked against
 * the contract's STRICT schemas before anything leaves (a refused input is never sent), and the
 * answer is checked against the contract before anything is shown (an unreadable answer shows
 * nothing). Where the bytes go is the transport's business: the double of the API today
 * (`double.ts`), HTTP on the same origin once J6-Y2 exists (`http.ts`).
 *
 * No secret is kept in the browser beyond the session cookie (J6-I1): the anti-forgery value
 * lives in memory only, in this object, and is forgotten at logout.
 */

/** One request, as the transport receives it: already checked against the contract. */
export interface TransportRequest {
  readonly name: BackofficeRouteName;
  readonly method: BackofficeRoute['method'];
  /** Path with its parameters substituted (`/bo/v1/operators/demo-eur`). */
  readonly path: string;
  readonly params: unknown;
  readonly query: unknown;
  readonly body: unknown;
  /** Anti-forgery value, sent on every route that writes (`null` before the second factor). */
  readonly csrf: string | null;
}

export interface TransportResponse {
  readonly status: number;
  readonly body: unknown;
}

export interface Transport {
  send(request: TransportRequest): Promise<TransportResponse>;
}

export type ApiFailure =
  /** The API answered with an error of the contract. */
  | { readonly kind: 'API'; readonly code: BackofficeErrorCode; readonly status: number }
  /** No answer (network, server down). */
  | { readonly kind: 'NETWORK' }
  /** An answer that does not match the contract: nothing of it is used. */
  | { readonly kind: 'UNREADABLE' }
  /** The input does not match the contract: nothing was sent. */
  | { readonly kind: 'INVALID_INPUT'; readonly issues: readonly string[] };

export type ApiResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: ApiFailure };

export interface RouteInput {
  readonly params?: unknown;
  readonly query?: unknown;
  readonly body?: unknown;
}

/**
 * The TypeScript type of the answers the application reads. The contract keeps its route table
 * as plain `GenericSchema`s; these are the same schemas of the contract (a test checks that every
 * example answer of the contract passes both), used here for their types only: the CHECK is
 * always made with the schema of the route itself.
 */
const TYPED_RESPONSES = {
  login: loginResponseSchema,
  secondFactor: meSchema,
  reauthenticate: meSchema,
  logout: emptyResponseSchema,
  me: meSchema,
  live: liveDashboardSchema,
  operators: pageOf(operatorSheetSchema),
} as const satisfies Partial<Record<BackofficeRouteName, v.GenericSchema>>;

export type TypedRouteName = keyof typeof TYPED_RESPONSES;
export type ResponseOf<TName extends TypedRouteName> = v.InferOutput<(typeof TYPED_RESPONSES)[TName]>;
export const TYPED_ROUTE_NAMES = Object.keys(TYPED_RESPONSES) as readonly TypedRouteName[];
export function typedResponseSchema(name: TypedRouteName): v.GenericSchema {
  return TYPED_RESPONSES[name];
}

function issuesOf(result: v.SafeParseResult<v.GenericSchema>): string[] {
  return result.success ? [] : result.issues.map((issue) => `${v.getDotPath(issue) ?? '(racine)'} : ${issue.message}`);
}

/** `/bo/v1/operators/{operatorId}` + `{ operatorId: 'demo-eur' }` -> `/bo/v1/operators/demo-eur`. */
export function fillPath(template: string, params: unknown): string {
  return template.replace(/\{([A-Za-z]+)\}/g, (_whole, key: string) => {
    const value = typeof params === 'object' && params !== null ? (params as Record<string, unknown>)[key] : undefined;
    if (typeof value !== 'string') throw new TypeError(`fillPath: missing parameter ${key}`);
    return encodeURIComponent(value);
  });
}

export class ApiClient {
  #csrf: string | null = null;
  readonly #transport: Transport;

  constructor(transport: Transport) {
    this.#transport = transport;
  }

  /** The anti-forgery value given by the API with `me` (memory only). */
  setCsrf(value: string | null): void {
    this.#csrf = value;
  }

  get hasCsrf(): boolean {
    return this.#csrf !== null;
  }

  /** Calls a route the application reads, typed. */
  async call<TName extends TypedRouteName>(name: TName, input: RouteInput = {}): Promise<ApiResult<ResponseOf<TName>>> {
    return (await this.callRoute(name, input)) as ApiResult<ResponseOf<TName>>;
  }

  /** Calls any route of the contract; the answer is checked, its type left to the caller. */
  async callRoute(name: BackofficeRouteName, input: RouteInput = {}): Promise<ApiResult<unknown>> {
    const route: BackofficeRoute = BACKOFFICE_API[name];
    const issues: string[] = [];
    for (const [part, schema, value] of [
      ['params', route.params, input.params],
      ['query', route.query, input.query],
      ['body', route.body, input.body],
    ] as const) {
      if (schema === null) {
        if (value !== undefined) issues.push(`${part} : non prévu par le contrat`);
        continue;
      }
      issues.push(...issuesOf(v.safeParse(schema, value)).map((issue) => `${part}.${issue}`));
    }
    if (issues.length > 0) return { ok: false, error: { kind: 'INVALID_INPUT', issues } };

    let response: TransportResponse;
    try {
      response = await this.#transport.send({
        name,
        method: route.method,
        path: fillPath(route.path, input.params),
        params: input.params ?? null,
        query: input.query ?? null,
        body: input.body ?? null,
        csrf: route.writes ? this.#csrf : null,
      });
    } catch {
      return { ok: false, error: { kind: 'NETWORK' } };
    }

    if (response.status === 200) {
      const parsed = v.safeParse(route.response, response.body);
      if (!parsed.success) return { ok: false, error: { kind: 'UNREADABLE' } };
      if (name === 'secondFactor' || name === 'reauthenticate' || name === 'me') this.#csrf = v.parse(meSchema, parsed.output).csrf;
      if (name === 'logout') this.#csrf = null;
      return { ok: true, value: parsed.output };
    }
    const failure = v.safeParse(backofficeErrorSchema, response.body);
    if (!failure.success) return { ok: false, error: { kind: 'UNREADABLE' } };
    if (failure.output.error === 'UNAUTHENTICATED') this.#csrf = null;
    return { ok: false, error: { kind: 'API', code: failure.output.error, status: response.status } };
  }
}
