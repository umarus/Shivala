import * as v from 'valibot';

import { operatorCurrencySchema } from '@shivala/protocol';
import {
  BACKOFFICE_API,
  accountingDaySchema,
  auditChainCheckSchema,
  auditEntrySchema,
  backofficeErrorSchema,
  backofficeUserSchema,
  changeRequestSchema,
  consolidatedAmountSchema,
  createUserResponseSchema,
  emptyResponseSchema,
  exportStatusSchema,
  finishedRoundRowSchema,
  fxRateSchema,
  liveDashboardSchema,
  loginResponseSchema,
  meSchema,
  monthlyStatementSchema,
  operatorSheetSchema,
  operatorWalletSchema,
  pageOf,
  playerBalanceSchema,
  playerBetRowSchema,
  playerNoteSchema,
  playerSheetSchema,
  playerSummarySchema,
  reportSummaryResponseSchema,
  roundBetRowSchema,
  roundVerificationSchema,
  settingsViewSchema,
} from '@shivala/protocol/backoffice';
import { operatorPlayStateSchema, playerBlockStateSchema, refusedCreditSchema, roomPlayStateSchema } from '@shivala/protocol/multi-operator';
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
  /**
   * Opens a stream of server events (`GET /bo/v1/live/stream`, SSE): `onData` receives the body of
   * each event (unchecked), `onError` once the stream is lost for good. Returns the closer. A
   * transport without streams (none today) leaves the caller to poll.
   */
  stream?(request: TransportRequest, onData: (body: unknown) => void, onError: () => void): () => void;
}

/** Routes that answer as a stream of events rather than one answer. */
export const STREAM_ROUTES = ['liveStream'] as const satisfies readonly BackofficeRouteName[];
export type StreamRouteName = (typeof STREAM_ROUTES)[number];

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
  liveStream: liveDashboardSchema,
  currentRoundBets: pageOf(roundBetRowSchema),
  rounds: pageOf(finishedRoundRowSchema),
  pauseRoom: roomPlayStateSchema,
  resumeRoom: roomPlayStateSchema,
  suspendOperator: operatorPlayStateSchema,
  resumeOperator: operatorPlayStateSchema,
  roomSettings: settingsViewSchema,
  operatorSettings: settingsViewSchema,
  changeRequests: pageOf(changeRequestSchema),
  proposeChangeRequest: changeRequestSchema,
  approveChangeRequest: changeRequestSchema,
  rejectChangeRequest: changeRequestSchema,
  withdrawChangeRequest: changeRequestSchema,
  reportSummary: reportSummaryResponseSchema,
  reportDays: pageOf(accountingDaySchema),
  reportRound: finishedRoundRowSchema,
  reportMonthly: v.strictObject({ statements: v.array(monthlyStatementSchema) }),
  reportConsolidated: v.strictObject({ referenceCurrency: operatorCurrencySchema, ggr: v.array(consolidatedAmountSchema) }),
  createExport: exportStatusSchema,
  exportStatus: exportStatusSchema,
  fxRates: pageOf(fxRateSchema),
  searchPlayers: pageOf(playerSummarySchema),
  playerSheet: playerSheetSchema,
  playerBets: pageOf(playerBetRowSchema),
  playerBalance: playerBalanceSchema,
  blockPlayer: playerBlockStateSchema,
  playerNotes: pageOf(playerNoteSchema),
  addPlayerNote: playerNoteSchema,
  refusedCredits: pageOf(refusedCreditSchema),
  recordRefusedCreditPayout: refusedCreditSchema,
  verifyRound: roundVerificationSchema,
  operators: pageOf(operatorSheetSchema),
  operator: operatorSheetSchema,
  operatorWallet: v.strictObject({ environments: v.array(operatorWalletSchema) }),
  testOperatorWallet: operatorWalletSchema,
  users: pageOf(backofficeUserSchema),
  createUser: createUserResponseSchema,
  disableUser: backofficeUserSchema,
  auditLog: pageOf(auditEntrySchema),
  auditChainCheck: auditChainCheckSchema,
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

/** Every way `input` does not match the strict schemas of `route` (empty when it may be sent). */
export function inputIssues(route: BackofficeRoute, input: RouteInput): string[] {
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
  return issues;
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

  /**
   * Opens the stream of a streaming route: every event is checked against the contract before
   * `onValue` sees it; an unreadable event or a lost stream calls `onFailure`. Returns the closer,
   * or `null` when the transport has no streams (the caller polls instead).
   */
  stream<TName extends StreamRouteName & TypedRouteName>(name: TName, input: RouteInput, onValue: (value: ResponseOf<TName>) => void, onFailure: (failure: ApiFailure) => void): (() => void) | null {
    const route: BackofficeRoute = BACKOFFICE_API[name];
    const issues = inputIssues(route, input);
    if (issues.length > 0) {
      onFailure({ kind: 'INVALID_INPUT', issues });
      return () => undefined;
    }
    if (this.#transport.stream === undefined) return null;
    let open = true;
    const close = this.#transport.stream(
      { name, method: route.method, path: fillPath(route.path, input.params), params: input.params ?? null, query: input.query ?? null, body: null, csrf: null },
      (body) => {
        if (!open) return;
        const parsed = v.safeParse(route.response, body);
        if (parsed.success) onValue(parsed.output as ResponseOf<TName>);
        else onFailure({ kind: 'UNREADABLE' });
      },
      () => {
        if (open) onFailure({ kind: 'NETWORK' });
      },
    );
    return () => {
      open = false;
      close();
    };
  }

  /** Calls any route of the contract; the answer is checked, its type left to the caller. */
  async callRoute(name: BackofficeRouteName, input: RouteInput = {}): Promise<ApiResult<unknown>> {
    const route: BackofficeRoute = BACKOFFICE_API[name];
    const issues = inputIssues(route, input);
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
