import * as v from 'valibot';

import { operatorIdSchema, roomIdSchema } from '../shared/operators.js';
import { betIdSchema, playerIdSchema, requestIdSchema, roundIdSchema } from '../shared/primitives.js';
import { operatorPlayStateSchema, playerBlockStateSchema } from '../internal/multi-operator/game-state.js';
import { refusedCreditSchema } from '../internal/multi-operator/refused-credit.js';
import { roomPlayStateSchema } from '../internal/multi-operator/rooms.js';
import { userIdSchema } from '../internal/multi-operator/identifiers.js';
import type { BackofficeAction } from './actions.js';
import { auditEntrySchema } from './actions.js';
import {
  approveChangeRequestBodySchema,
  changeRequestSchema,
  proposeChangeRequestBodySchema,
  rejectChangeRequestBodySchema,
  withdrawChangeRequestBodySchema,
} from './change-requests.js';
import { accountingDateSchema, accountingDaySchema, accountingMonthSchema, consolidatedAmountSchema, fxRateSchema, monthlyStatementSchema, reportSummaryResponseSchema } from './finance.js';
import { operatorCurrencySchema } from '../shared/enums.js';
import {
  confirmEnrollmentBodySchema,
  confirmEnrollmentResponseSchema,
  issueInvitationBodySchema,
  issueInvitationResponseSchema,
  startEnrollmentBodySchema,
  startEnrollmentResponseSchema,
} from './enrollment.js';
import { backofficeUserSchema } from './roles.js';
import {
  addPlayerNoteBodySchema,
  auditChainCheckSchema,
  auditQuerySchema,
  createUserBodySchema,
  createUserResponseSchema,
  disableUserBodySchema,
  emptyResponseSchema,
  exportRequestBodySchema,
  exportStatusSchema,
  finishedRoundRowSchema,
  gameStateActionBodySchema,
  liveDashboardSchema,
  loginBodySchema,
  loginResponseSchema,
  meSchema,
  operatorSheetSchema,
  operatorWalletSchema,
  pageOf,
  pageQuerySchema,
  playerBalanceSchema,
  playerBetRowSchema,
  playerNoteSchema,
  playerSearchQuerySchema,
  playerSheetSchema,
  playerSummarySchema,
  recordPayoutBodySchema,
  roundBetRowSchema,
  roundVerificationSchema,
  secondFactorBodySchema,
  settingsViewSchema,
} from './screens.js';

/**
 * Routes of the back-office API (`/bo/v1`, D-110), as DATA: the API serves exactly these, the
 * application calls exactly these, the tester attacks exactly these.
 *
 * - `action`: the right required (`BACKOFFICE_ACTIONS`); `null` for the session routes only.
 * - `target`: where the operator or room the right is checked against comes from.
 * - `params`, `query`, `body`: strict schemas (`null` when there is none); `response`: the
 *   schema of a `200`. Errors: `backofficeErrorSchema` with `BACKOFFICE_ERROR_HTTP_STATUS`.
 * - `writes`: the route changes something. A writing route carries a `requestId` (idempotent:
 *   replaying it returns the same answer and has no second effect) and the anti-forgery header.
 * - The live stream (`GET /bo/v1/live/stream`, SSE) sends `liveDashboardSchema` events.
 */
export type RouteTarget = 'SESSION' | 'PLATFORM' | 'PATH_OPERATOR' | 'PATH_ROOM' | 'QUERY_OPERATOR' | 'BODY';

export interface BackofficeRoute {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly action: BackofficeAction | null;
  readonly target: RouteTarget;
  readonly params: v.GenericSchema | null;
  readonly query: v.GenericSchema | null;
  readonly body: v.GenericSchema | null;
  readonly response: v.GenericSchema;
  readonly writes: boolean;
}

const operatorParams = v.strictObject({ operatorId: operatorIdSchema });
const roomParams = v.strictObject({ roomId: roomIdSchema });
const playerParams = v.strictObject({ operatorId: operatorIdSchema, playerId: playerIdSchema });
const roundParams = v.strictObject({ roundId: roundIdSchema });
const requestParams = v.strictObject({ changeRequestId: requestIdSchema });
const userParams = v.strictObject({ userId: userIdSchema });
const exportParams = v.strictObject({ exportId: requestIdSchema });
const operatorQuery = v.strictObject({ operatorId: v.nullable(operatorIdSchema) });
const periodQuery = v.strictObject({ operatorIds: v.pipe(v.array(operatorIdSchema), v.minLength(1), v.maxLength(100)), from: accountingDateSchema, to: accountingDateSchema });

/**
 * A route that KEEPS the type of each of its schemas (J6-A3, D-119; request of Inès, J6-I1): the
 * application and the service read the type of an answer from the contract
 * (`BackofficeResponse<'live'>`) instead of re-deriving it. Assignable to `BackofficeRoute`.
 */
export interface TypedBackofficeRoute<
  TParams extends v.GenericSchema | null,
  TQuery extends v.GenericSchema | null,
  TBody extends v.GenericSchema | null,
  TResponse extends v.GenericSchema,
> extends BackofficeRoute {
  readonly params: TParams;
  readonly query: TQuery;
  readonly body: TBody;
  readonly response: TResponse;
}

const route = <
  const TMethod extends 'GET' | 'POST',
  TParams extends v.GenericSchema | null,
  TQuery extends v.GenericSchema | null,
  TBody extends v.GenericSchema | null,
  TResponse extends v.GenericSchema,
>(r: {
  readonly method: TMethod;
  readonly path: string;
  readonly action: BackofficeAction | null;
  readonly target: RouteTarget;
  readonly params: TParams;
  readonly query: TQuery;
  readonly body: TBody;
  readonly response: TResponse;
  readonly writes: boolean;
}): TypedBackofficeRoute<TParams, TQuery, TBody, TResponse> & { readonly method: TMethod } => r;
const get = <TResponse extends v.GenericSchema, TParams extends v.GenericSchema | null = null, TQuery extends v.GenericSchema | null = null>(
  path: string,
  action: BackofficeAction | null,
  target: RouteTarget,
  response: TResponse,
  params?: TParams,
  query?: TQuery,
) => route({ method: 'GET', path, action, target, params: (params ?? null) as TParams, query: (query ?? null) as TQuery, body: null, response, writes: false });
const post = <TBody extends v.GenericSchema, TResponse extends v.GenericSchema, TParams extends v.GenericSchema | null = null>(
  path: string,
  action: BackofficeAction | null,
  target: RouteTarget,
  body: TBody,
  response: TResponse,
  params?: TParams,
) => route({ method: 'POST', path, action, target, params: (params ?? null) as TParams, query: null, body, response, writes: true });

/**
 * `BACKOFFICE_API` with the type of every schema kept (J6-A3, D-119): the SAME objects. Read the
 * types of a route from it (`BackofficeResponse<'live'>`); `BACKOFFICE_API` keeps the type it had
 * (each route a `BackofficeRoute`), so that no code written against it changes.
 */
export const BACKOFFICE_API_TYPED = {
  // --- Session (D-110) ---
  login: route({ method: 'POST', path: '/bo/v1/auth/login', action: null, target: 'SESSION', params: null, query: null, body: loginBodySchema, response: loginResponseSchema, writes: false }),
  secondFactor: route({ method: 'POST', path: '/bo/v1/auth/second-factor', action: null, target: 'SESSION', params: null, query: null, body: secondFactorBodySchema, response: meSchema, writes: false }),
  reauthenticate: route({ method: 'POST', path: '/bo/v1/auth/reauth', action: null, target: 'SESSION', params: null, query: null, body: secondFactorBodySchema, response: meSchema, writes: false }),
  logout: route({ method: 'POST', path: '/bo/v1/auth/logout', action: null, target: 'SESSION', params: null, query: null, body: v.strictObject({}), response: emptyResponseSchema, writes: false }),
  me: get('/bo/v1/me', null, 'SESSION', meSchema),

  // --- A. Live and exposure ---
  live: get('/bo/v1/live', 'VIEW_LIVE', 'QUERY_OPERATOR', liveDashboardSchema, null, operatorQuery),
  liveStream: get('/bo/v1/live/stream', 'VIEW_LIVE', 'QUERY_OPERATOR', liveDashboardSchema, null, operatorQuery),
  currentRoundBets: get('/bo/v1/rounds/current/bets', 'VIEW_LIVE', 'QUERY_OPERATOR', pageOf(roundBetRowSchema), null, v.strictObject({ ...operatorQuery.entries, ...pageQuerySchema.entries })),
  rounds: get('/bo/v1/rounds', 'VIEW_ROUNDS', 'QUERY_OPERATOR', pageOf(finishedRoundRowSchema), null, v.strictObject({ ...operatorQuery.entries, voidedOnly: v.boolean(), ...pageQuerySchema.entries })),
  pauseRoom: post('/bo/v1/rooms/{roomId}/pause', 'PAUSE_ROOM', 'PATH_ROOM', gameStateActionBodySchema, roomPlayStateSchema, roomParams),
  resumeRoom: post('/bo/v1/rooms/{roomId}/resume', 'RESUME_ROOM', 'PATH_ROOM', gameStateActionBodySchema, roomPlayStateSchema, roomParams),
  suspendOperator: post('/bo/v1/operators/{operatorId}/suspend', 'SUSPEND_OPERATOR', 'PATH_OPERATOR', gameStateActionBodySchema, operatorPlayStateSchema, operatorParams),
  resumeOperator: post('/bo/v1/operators/{operatorId}/resume', 'RESUME_OPERATOR', 'PATH_OPERATOR', gameStateActionBodySchema, operatorPlayStateSchema, operatorParams),

  // --- B. Settings ---
  roomSettings: get('/bo/v1/rooms/{roomId}/settings', 'VIEW_SETTINGS', 'PATH_ROOM', settingsViewSchema, roomParams),
  operatorSettings: get('/bo/v1/operators/{operatorId}/settings', 'VIEW_SETTINGS', 'PATH_OPERATOR', settingsViewSchema, operatorParams),
  changeRequests: get('/bo/v1/change-requests', 'VIEW_SETTINGS', 'QUERY_OPERATOR', pageOf(changeRequestSchema), null, v.strictObject({ ...operatorQuery.entries, pendingOnly: v.boolean(), ...pageQuerySchema.entries })),
  /** The right checked is the one of the payload's kind (`changeRequestAction`), on the payload's target. */
  proposeChangeRequest: post('/bo/v1/change-requests', null, 'BODY', proposeChangeRequestBodySchema, changeRequestSchema),
  approveChangeRequest: post('/bo/v1/change-requests/{changeRequestId}/approve', null, 'BODY', approveChangeRequestBodySchema, changeRequestSchema, requestParams),
  rejectChangeRequest: post('/bo/v1/change-requests/{changeRequestId}/reject', null, 'BODY', rejectChangeRequestBodySchema, changeRequestSchema, requestParams),
  withdrawChangeRequest: post('/bo/v1/change-requests/{changeRequestId}/withdraw', null, 'BODY', withdrawChangeRequestBodySchema, changeRequestSchema, requestParams),

  // --- C. Reports and finance (generic exports only, D-116) ---
  reportSummary: get('/bo/v1/reports/summary', 'VIEW_REPORTS', 'QUERY_OPERATOR', reportSummaryResponseSchema, null, periodQuery),
  reportDays: get('/bo/v1/reports/days', 'VIEW_REPORTS', 'QUERY_OPERATOR', pageOf(accountingDaySchema), null, v.strictObject({ ...periodQuery.entries, ...pageQuerySchema.entries })),
  reportRound: get('/bo/v1/reports/rounds/{roundId}', 'VIEW_REPORTS', 'QUERY_OPERATOR', finishedRoundRowSchema, roundParams),
  reportMonthly: get('/bo/v1/reports/monthly', 'VIEW_REPORTS', 'QUERY_OPERATOR', v.strictObject({ statements: v.array(monthlyStatementSchema) }), null, v.strictObject({ operatorIds: periodQuery.entries.operatorIds, month: accountingMonthSchema })),
  reportConsolidated: get('/bo/v1/reports/consolidated', 'VIEW_CONSOLIDATED', 'PLATFORM', v.strictObject({ referenceCurrency: operatorCurrencySchema, ggr: v.array(consolidatedAmountSchema) }), null, v.strictObject({ ...periodQuery.entries, referenceCurrency: operatorCurrencySchema })),
  createExport: post('/bo/v1/exports', 'EXPORT_REPORTS', 'BODY', exportRequestBodySchema, exportStatusSchema),
  exportStatus: get('/bo/v1/exports/{exportId}', 'EXPORT_REPORTS', 'SESSION', exportStatusSchema, exportParams),
  fxRates: get('/bo/v1/fx-rates', 'VIEW_CONSOLIDATED', 'PLATFORM', pageOf(fxRateSchema), null, pageQuerySchema),

  // --- D. Players and customer service ---
  searchPlayers: get('/bo/v1/players/search', 'VIEW_PLAYER', 'QUERY_OPERATOR', pageOf(playerSummarySchema), null, playerSearchQuerySchema),
  playerSheet: get('/bo/v1/operators/{operatorId}/players/{playerId}', 'VIEW_PLAYER', 'PATH_OPERATOR', playerSheetSchema, playerParams),
  playerBets: get('/bo/v1/operators/{operatorId}/players/{playerId}/bets', 'VIEW_PLAYER', 'PATH_OPERATOR', pageOf(playerBetRowSchema), playerParams, pageQuerySchema),
  playerBalance: get('/bo/v1/operators/{operatorId}/players/{playerId}/balance', 'READ_PLAYER_BALANCE', 'PATH_OPERATOR', playerBalanceSchema, playerParams),
  blockPlayer: post('/bo/v1/operators/{operatorId}/players/{playerId}/block', 'BLOCK_PLAYER', 'PATH_OPERATOR', gameStateActionBodySchema, playerBlockStateSchema, playerParams),
  playerNotes: get('/bo/v1/operators/{operatorId}/players/{playerId}/notes', 'VIEW_PLAYER', 'PATH_OPERATOR', pageOf(playerNoteSchema), playerParams, pageQuerySchema),
  addPlayerNote: post('/bo/v1/operators/{operatorId}/players/{playerId}/notes', 'ADD_PLAYER_NOTE', 'PATH_OPERATOR', addPlayerNoteBodySchema, playerNoteSchema, playerParams),
  refusedCredits: get('/bo/v1/refused-credits', 'VIEW_PLAYER', 'QUERY_OPERATOR', pageOf(refusedCreditSchema), null, v.strictObject({ ...operatorQuery.entries, ...pageQuerySchema.entries })),
  recordRefusedCreditPayout: post('/bo/v1/operators/{operatorId}/refused-credits/{betId}/payouts', 'RECORD_REFUSED_CREDIT_PAYOUT', 'PATH_OPERATOR', recordPayoutBodySchema, refusedCreditSchema, v.strictObject({ operatorId: operatorIdSchema, betId: betIdSchema })),
  verifyRound: get('/bo/v1/rounds/{roundId}/verification', 'VERIFY_ROUND', 'SESSION', roundVerificationSchema, roundParams),

  // --- E. Administration ---
  operators: get('/bo/v1/operators', 'VIEW_OPERATORS', 'QUERY_OPERATOR', pageOf(operatorSheetSchema), null, pageQuerySchema),
  operator: get('/bo/v1/operators/{operatorId}', 'VIEW_OPERATORS', 'PATH_OPERATOR', operatorSheetSchema, operatorParams),
  operatorWallet: get('/bo/v1/operators/{operatorId}/wallet', 'VIEW_OPERATORS', 'PATH_OPERATOR', v.strictObject({ environments: v.array(operatorWalletSchema) }), operatorParams),
  testOperatorWallet: post('/bo/v1/operators/{operatorId}/wallet/test', 'CONFIGURE_OPERATOR_WALLET', 'PATH_OPERATOR', v.strictObject({ requestId: requestIdSchema, environment: v.picklist(['TEST', 'PRODUCTION']) }), operatorWalletSchema, operatorParams),
  users: get('/bo/v1/users', 'VIEW_USERS', 'QUERY_OPERATOR', pageOf(backofficeUserSchema), null, v.strictObject({ ...operatorQuery.entries, ...pageQuerySchema.entries })),
  createUser: post('/bo/v1/users', 'MANAGE_USER', 'BODY', createUserBodySchema, createUserResponseSchema),
  disableUser: post('/bo/v1/users/{userId}/disable', 'MANAGE_USER', 'BODY', disableUserBodySchema, backofficeUserSchema, userParams),
  auditLog: get('/bo/v1/audit', 'READ_AUDIT_LOG', 'QUERY_OPERATOR', pageOf(auditEntrySchema), null, auditQuerySchema),
  auditChainCheck: get('/bo/v1/audit/chain', 'READ_AUDIT_LOG', 'PLATFORM', auditChainCheckSchema, null, v.strictObject({ fromMs: auditQuerySchema.entries.fromMs, toMs: auditQuerySchema.entries.toMs })),
} as const satisfies Record<string, BackofficeRoute>;

export const BACKOFFICE_API: { readonly [TName in keyof typeof BACKOFFICE_API_TYPED]: BackofficeRoute } = BACKOFFICE_API_TYPED;

export type BackofficeRouteName = keyof typeof BACKOFFICE_API;

/**
 * Routes of `/bo/v1` added after J6-A1 (J6-A3, D-119, D-120), kept APART from `BACKOFFICE_API`
 * so that the lists the service and the application already count (47 routes) do not change
 * under their feet. Same rules, same checks, same error codes. The service serves them, the
 * application stubs them, and they join `BACKOFFICE_API` at J6-A2 (the counts move then).
 * `BACKOFFICE_API_ALL` is both records.
 */
export const BACKOFFICE_API_ADDITIONS_TYPED = {
  // --- Enrolment of a user created by the API (D-120) ---
  issueInvitation: post('/bo/v1/users/{userId}/invitation', 'MANAGE_USER', 'BODY', issueInvitationBodySchema, issueInvitationResponseSchema, userParams),
  startEnrollment: route({ method: 'POST', path: '/bo/v1/auth/enrollment/start', action: null, target: 'SESSION', params: null, query: null, body: startEnrollmentBodySchema, response: startEnrollmentResponseSchema, writes: false }),
  confirmEnrollment: route({ method: 'POST', path: '/bo/v1/auth/enrollment/confirm', action: null, target: 'SESSION', params: null, query: null, body: confirmEnrollmentBodySchema, response: confirmEnrollmentResponseSchema, writes: false }),
} as const satisfies Record<string, BackofficeRoute>;

export const BACKOFFICE_API_ADDITIONS: { readonly [TName in keyof typeof BACKOFFICE_API_ADDITIONS_TYPED]: BackofficeRoute } = BACKOFFICE_API_ADDITIONS_TYPED;

export type BackofficeAdditionRouteName = keyof typeof BACKOFFICE_API_ADDITIONS;

/** Every route of `/bo/v1`: those of J6-A1 and the additions. */
export const BACKOFFICE_API_ALL = { ...BACKOFFICE_API, ...BACKOFFICE_API_ADDITIONS } as const;
export type BackofficeAnyRouteName = keyof typeof BACKOFFICE_API_ALL;

// ---------------------------------------------------------------------------
// Types of each part of each route (J6-A3, D-119; request of Inès, J6-I1)
// ---------------------------------------------------------------------------

type PartType<TSchema, TFallback> = TSchema extends v.GenericSchema ? v.InferOutput<TSchema> : TFallback;
type RouteRecord = Record<string, { readonly params: unknown; readonly query: unknown; readonly body: unknown; readonly response: v.GenericSchema }>;

/** What a `200` of a route carries (`BackofficeResponseOf<typeof BACKOFFICE_API_TYPED, 'live'>`). */
export type BackofficeResponseOf<TRoutes extends RouteRecord, TName extends keyof TRoutes> = v.InferOutput<TRoutes[TName]['response']>;
/** The body a route accepts; `never` for a route without a body. */
export type BackofficeBodyOf<TRoutes extends RouteRecord, TName extends keyof TRoutes> = PartType<TRoutes[TName]['body'], never>;
/** The query of a route; `never` without one. */
export type BackofficeQueryOf<TRoutes extends RouteRecord, TName extends keyof TRoutes> = PartType<TRoutes[TName]['query'], never>;
/** The path parameters of a route; `never` without them. */
export type BackofficeParamsOf<TRoutes extends RouteRecord, TName extends keyof TRoutes> = PartType<TRoutes[TName]['params'], never>;

/** Shorthands over the 47 routes: `BackofficeResponse<'live'>` is a `LiveDashboard`. */
export type BackofficeResponse<TName extends BackofficeRouteName> = BackofficeResponseOf<typeof BACKOFFICE_API_TYPED, TName>;
export type BackofficeBody<TName extends BackofficeRouteName> = BackofficeBodyOf<typeof BACKOFFICE_API_TYPED, TName>;
export type BackofficeQuery<TName extends BackofficeRouteName> = BackofficeQueryOf<typeof BACKOFFICE_API_TYPED, TName>;
export type BackofficeParams<TName extends BackofficeRouteName> = BackofficeParamsOf<typeof BACKOFFICE_API_TYPED, TName>;
/** The same, over every route, additions included. */
type AllTypedRoutes = typeof BACKOFFICE_API_TYPED & typeof BACKOFFICE_API_ADDITIONS_TYPED;
export type BackofficeAnyResponse<TName extends BackofficeAnyRouteName> = BackofficeResponseOf<AllTypedRoutes, TName>;
export type BackofficeAnyBody<TName extends BackofficeAnyRouteName> = BackofficeBodyOf<AllTypedRoutes, TName>;
export type BackofficeAnyQuery<TName extends BackofficeAnyRouteName> = BackofficeQueryOf<AllTypedRoutes, TName>;
export type BackofficeAnyParams<TName extends BackofficeAnyRouteName> = BackofficeParamsOf<AllTypedRoutes, TName>;

/**
 * The right a change request needs, from the kind of its payload (proposal and approval): the
 * route is generic, the right is not.
 */
export const CHANGE_REQUEST_ACTIONS = {
  SETTING: 'CHANGE_OPERATOR_SETTING',
  ALLOWED_RANGES: 'SET_ALLOWED_RANGES',
  PLAYER_UNBLOCK: 'UNBLOCK_PLAYER',
  FX_RATE: 'ENTER_FX_RATE',
  PLATFORM_FEE: 'SET_PLATFORM_FEE',
  OPERATOR_CREATION: 'CREATE_OPERATOR',
  OPERATOR_STATUS: 'CHANGE_OPERATOR_STATUS',
  OPERATOR_WALLET: 'CONFIGURE_OPERATOR_WALLET',
  KEY_ROTATION: 'ROTATE_OPERATOR_KEYS',
  ROLE_ASSIGNMENT: 'ASSIGN_SENSITIVE_ROLE',
  ROLE_REMOVAL: 'MANAGE_USER',
  SECOND_FACTOR_RESET: 'RESET_SECOND_FACTOR',
} as const satisfies Record<string, BackofficeAction>;

/** Refinements of `CHANGE_REQUEST_ACTIONS` that depend on the content of the payload. */
export function changeRequestAction(payload: { readonly kind: keyof typeof CHANGE_REQUEST_ACTIONS; readonly scope?: { readonly kind: string }; readonly assignment?: { readonly role: string } }): BackofficeAction {
  if (payload.kind === 'SETTING' && payload.scope?.kind === 'ROOM') return 'CHANGE_ROOM_SETTING';
  if (payload.kind === 'ROLE_ASSIGNMENT' && (payload.assignment?.role === 'OPERATOR_ADMIN' || payload.assignment?.role === 'PLATFORM_SUPER_ADMIN')) return 'ASSIGN_ADMIN_ROLE';
  return CHANGE_REQUEST_ACTIONS[payload.kind];
}

