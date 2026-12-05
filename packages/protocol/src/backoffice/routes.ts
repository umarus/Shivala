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

const route = (r: BackofficeRoute): BackofficeRoute => r;
const get = (path: string, action: BackofficeAction | null, target: RouteTarget, response: v.GenericSchema, params: v.GenericSchema | null = null, query: v.GenericSchema | null = null) =>
  route({ method: 'GET', path, action, target, params, query, body: null, response, writes: false });
const post = (path: string, action: BackofficeAction | null, target: RouteTarget, body: v.GenericSchema, response: v.GenericSchema, params: v.GenericSchema | null = null) =>
  route({ method: 'POST', path, action, target, params, query: null, body, response, writes: true });

export const BACKOFFICE_API = {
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

export type BackofficeRouteName = keyof typeof BACKOFFICE_API;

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

