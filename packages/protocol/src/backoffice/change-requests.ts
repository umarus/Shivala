import * as v from 'valibot';

import {
  OPERATOR_FIXED_GAME_CONFIG_KEYS,
  ROOM_NOTICE_BOUND_GAME_CONFIG_KEYS,
  gameConfigScopeSchema,
  operatorAllowedRangesSchema,
  operatorGameConfigSchema,
  scopedGameConfigEntrySchema,
} from '../shared/config-scopes.js';
import type { GameConfigScope } from '../shared/config-scopes.js';
import { DRAW_PARAMETER_NOTICE_MS, isNoticeBoundGameConfigKey } from '../shared/draw-parameter-notice.js';
import { operatorCurrencySchema } from '../shared/enums.js';
import type { GameConfigKey } from '../shared/game-config.js';
import { GAME_CONFIG_KEYS } from '../shared/game-config.js';
import { operatorIdSchema, playerRefSchema, roomIdSchema } from '../shared/operators.js';
import { requestIdSchema, wallClockMsSchema } from '../shared/primitives.js';
import { reasonSchema, userIdSchema } from '../internal/multi-operator/identifiers.js';
import { accountingDateSchema, fxRateTextSchema, MAX_PLATFORM_FEE_BPS, timeZoneSchema } from './finance.js';
import { backofficeRoleSchema, roleAssignmentSchema } from './roles.js';

/**
 * Requests at two people (D-108, BACKOFFICE.md §4.3): proposed by one person, approved by
 * ANOTHER (second factor asked again), refused with a reason, withdrawn by its author, or
 * expired after 72 hours. A request not yet approved is NOT an announcement: the notice of a
 * setting runs from the approval, which inserts the rows (D-106).
 */
export const CHANGE_REQUEST_TTL_MS = 72 * 60 * 60 * 1_000;

/**
 * Contractual notice given to the operators of a room before a change of its draw parameters
 * (`houseEdgeBps`, `maxMultiplierCents`): 30 days (Q-35, D-117). Applied by the back-office
 * (`OPERATOR_NOTICE_TOO_SHORT`); the database keeps enforcing the 24 hours owed to the players.
 */
export const ROOM_DRAW_PARAMETER_OPERATOR_NOTICE_MS = 30 * 24 * 60 * 60 * 1_000;

/**
 * Margin added to the 24 hours owed to the players when the back-office picks the earliest
 * entry into force of a change of a bound key (D-130). The approval is timed on the clock of
 * the back-office API (`approvedAtMs`); the database times the announcement on ITS clock, when
 * the row is inserted, a call later (`game_config.created_at`), and refuses any `valid_from`
 * earlier than that instant + 24 hours (`game_config_draw_parameter_notice`). Without a margin
 * the earliest instant was always refused. The margin covers the call to the bets service and
 * the difference between the two clocks (agreed within 5 s, D-071 rule 6). It never shortens
 * the notice: the database keeps judging exactly 24 hours, the players get 24 hours + at most
 * this margin. A constant of the code, like the notice itself.
 */
export const SETTING_NOTICE_CLOCK_MARGIN_MS = 60_000;

/**
 * Earliest entry into force of a change of `keys` in `scope` approved at `approvedAtMs` (clock
 * of the back-office API): 30 days for a draw parameter of a room (contractual, judged by the
 * back-office alone at its own clock); 24 hours + `SETTING_NOTICE_CLOCK_MARGIN_MS` for any other
 * bound key (judged again by the database at its clock, D-130); otherwise the approval itself
 * (the change applies to the next round). What the screen shows before approval, and the
 * instant the API sends when `requestedEffectiveAtMs` is `null`.
 */
export function earliestSettingEffectiveAtMs(scope: GameConfigScope, keys: readonly GameConfigKey[], approvedAtMs: number): number {
  const roomDraw = scope.kind === 'ROOM' && keys.some((key) => (ROOM_NOTICE_BOUND_GAME_CONFIG_KEYS as readonly string[]).includes(key));
  if (roomDraw) return approvedAtMs + ROOM_DRAW_PARAMETER_OPERATOR_NOTICE_MS;
  if (keys.some(isNoticeBoundGameConfigKey)) return approvedAtMs + DRAW_PARAMETER_NOTICE_MS + SETTING_NOTICE_CLOCK_MARGIN_MS;
  return approvedAtMs;
}

/**
 * The refusal the back-office API owes, at approval, to an entry into force `effectiveAtMs`
 * (requested or earliest) of `keys` in `scope` approved at `approvedAtMs`, or `null` when it is
 * acceptable (D-117, D-130). An explicit date is held to the same earliest instant as `null`:
 * a date the database could refuse a call later is refused here, with the same code, before
 * anything is written.
 */
export function settingNoticeRefusal(
  scope: GameConfigScope,
  keys: readonly GameConfigKey[],
  effectiveAtMs: number,
  approvedAtMs: number,
): 'OPERATOR_NOTICE_TOO_SHORT' | 'NOTICE_TOO_SHORT' | null {
  if (effectiveAtMs >= earliestSettingEffectiveAtMs(scope, keys, approvedAtMs)) return null;
  const roomDraw = scope.kind === 'ROOM' && keys.some((key) => (ROOM_NOTICE_BOUND_GAME_CONFIG_KEYS as readonly string[]).includes(key));
  return roomDraw ? 'OPERATOR_NOTICE_TOO_SHORT' : 'NOTICE_TOO_SHORT';
}

const settingChange = v.pipe(
  v.strictObject({
    kind: v.literal('SETTING'),
    scope: gameConfigScopeSchema,
    /** Keys that depend on each other are proposed together and approved as one (D-063 rule 5). */
    entries: v.pipe(v.array(scopedGameConfigEntrySchema), v.minLength(1), v.maxLength(GAME_CONFIG_KEYS.length)),
    /** A later entry into force than the earliest, or `null` for the earliest. */
    requestedEffectiveAtMs: v.nullable(wallClockMsSchema),
  }),
  v.check((change) => change.entries.every((entry) => JSON.stringify(entry.scope) === JSON.stringify(change.scope)), 'every entry has the scope of the request'),
  v.check((change) => new Set(change.entries.map((entry) => entry.key)).size === change.entries.length, 'a key once per request'),
  v.check((change) => change.entries.every((entry) => !(OPERATOR_FIXED_GAME_CONFIG_KEYS as readonly string[]).includes(entry.key)), 'the currency of an operator never changes (D-114)'),
);

/** The kinds of requests, with what each carries. */
export const changeRequestPayloadSchema = v.variant('kind', [
  settingChange,
  v.strictObject({ kind: v.literal('ALLOWED_RANGES'), operatorId: operatorIdSchema, ranges: operatorAllowedRangesSchema }),
  v.strictObject({ kind: v.literal('PLAYER_UNBLOCK'), player: playerRefSchema }),
  v.pipe(
    v.strictObject({ kind: v.literal('FX_RATE'), from: operatorCurrencySchema, to: operatorCurrencySchema, rate: fxRateTextSchema, effectiveDate: accountingDateSchema }),
    v.check((change) => change.from !== change.to, 'a rate converts between two different currencies'),
  ),
  v.strictObject({
    kind: v.literal('PLATFORM_FEE'),
    operatorId: operatorIdSchema,
    feeRateBps: v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(MAX_PLATFORM_FEE_BPS)),
    /** First month the rate applies to. */
    fromMonth: v.pipe(v.string(), v.regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'YYYY-MM')),
  }),
  v.pipe(
    v.strictObject({
      kind: v.literal('OPERATOR_CREATION'),
      operatorId: operatorIdSchema,
      name: v.pipe(v.string(), v.minLength(1), v.maxLength(80)),
      legalEntity: v.pipe(v.string(), v.minLength(1), v.maxLength(160)),
      /** ISO 3166-1 alpha-2. */
      country: v.pipe(v.string(), v.regex(/^[A-Z]{2}$/, 'ISO 3166-1 alpha-2')),
      /** Fixed for ever (D-114). */
      currency: operatorCurrencySchema,
      timeZone: timeZoneSchema,
      roomId: roomIdSchema,
      ranges: operatorAllowedRangesSchema,
      initialConfig: operatorGameConfigSchema,
      feeRateBps: v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(MAX_PLATFORM_FEE_BPS)),
    }),
    v.check((change) => change.initialConfig.currency === change.currency, 'the initial configuration is in the currency of the operator'),
  ),
  v.strictObject({ kind: v.literal('OPERATOR_STATUS'), operatorId: operatorIdSchema, status: v.picklist(['TEST', 'LIVE', 'CLOSED']) }),
  v.strictObject({
    kind: v.literal('OPERATOR_WALLET'),
    operatorId: operatorIdSchema,
    environment: v.picklist(['TEST', 'PRODUCTION']),
    baseUrl: v.pipe(v.string(), v.maxLength(2_048), v.regex(/^https:\/\/[\x21-\x7E]+$/, 'an https URL')),
  }),
  v.strictObject({ kind: v.literal('KEY_ROTATION'), operatorId: operatorIdSchema, environment: v.picklist(['TEST', 'PRODUCTION']) }),
  v.strictObject({ kind: v.literal('ROLE_ASSIGNMENT'), userId: userIdSchema, assignment: roleAssignmentSchema }),
  v.strictObject({ kind: v.literal('ROLE_REMOVAL'), userId: userIdSchema, role: backofficeRoleSchema }),
  v.strictObject({ kind: v.literal('SECOND_FACTOR_RESET'), userId: userIdSchema }),
]);
export type ChangeRequestPayload = v.InferOutput<typeof changeRequestPayloadSchema>;

export const CHANGE_REQUEST_STATES = ['PROPOSED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'] as const;

/** A request as the queue and the history show it. */
export const changeRequestSchema = v.pipe(
  v.strictObject({
    changeRequestId: requestIdSchema,
    payload: changeRequestPayloadSchema,
    state: v.picklist(CHANGE_REQUEST_STATES),
    reason: reasonSchema,
    proposedBy: userIdSchema,
    proposedAtMs: wallClockMsSchema,
    expiresAtMs: wallClockMsSchema,
    /** Who approved or refused; `null` while proposed, withdrawn or expired. */
    decidedBy: v.nullable(userIdSchema),
    decidedAtMs: v.nullable(wallClockMsSchema),
    refusalReason: v.nullable(reasonSchema),
    /** For an approved setting: the instants the database recorded (announcement, entry into force). */
    announcedAtMs: v.nullable(wallClockMsSchema),
    effectiveAtMs: v.nullable(wallClockMsSchema),
  }),
  v.check((request) => request.expiresAtMs === request.proposedAtMs + CHANGE_REQUEST_TTL_MS, 'a request expires 72 hours after its proposal'),
  v.check((request) => request.decidedBy === null || request.decidedBy !== request.proposedBy, 'nobody approves or refuses their own request (D-108)'),
  v.check((request) => (request.state === 'APPROVED' || request.state === 'REJECTED') === (request.decidedBy !== null), 'an approved or refused request names who decided'),
  v.check((request) => (request.state === 'REJECTED') === (request.refusalReason !== null), 'a refusal has a reason'),
);
export type ChangeRequest = v.InferOutput<typeof changeRequestSchema>;

export const proposeChangeRequestBodySchema = v.strictObject({ requestId: requestIdSchema, reason: reasonSchema, payload: changeRequestPayloadSchema });
export const approveChangeRequestBodySchema = v.strictObject({ requestId: requestIdSchema });
export const rejectChangeRequestBodySchema = v.strictObject({ requestId: requestIdSchema, reason: reasonSchema });
export const withdrawChangeRequestBodySchema = v.strictObject({ requestId: requestIdSchema });
