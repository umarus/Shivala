import * as v from 'valibot';

import { gameConfigScopeSchema, scopedGameConfigEntrySchema } from '../../shared/config-scopes.js';
import { OPERATOR_FIXED_GAME_CONFIG_KEYS } from '../../shared/config-scopes.js';
import { operatorCurrencySchema } from '../../shared/enums.js';
import { nonNegativeMinorUnitsSchema } from '../../shared/money.js';
import { operatorIdSchema } from '../../shared/operators.js';
import { betIdSchema, requestIdSchema, roundIdSchema, wallClockMsSchema } from '../../shared/primitives.js';
import { GAME_CONFIG_KEYS } from '../../shared/game-config.js';
import { userIdSchema } from './identifiers.js';
import { refusedCreditSchema } from './refused-credit.js';

/**
 * Operation routes of the bets service called by the back-office API (D-110): what touches a
 * money rule stays in the bets service. Signed internal calls (D-093) with a key of the
 * back-office API restricted to these routes. Every write is idempotent by `requestId`.
 * The single-operator routes (`/ops/v1/*`) stay until J6-A2.
 */
export const BETS_OPS_API = {
  applyConfigChange: { method: 'POST', path: '/ops/v2/config/apply' },
  measures: { method: 'POST', path: '/ops/v2/measures' },
  refusedCredits: { method: 'POST', path: '/ops/v2/refused-credits' },
  recordRefusedCreditPayout: { method: 'POST', path: '/ops/v2/refused-credits/payouts' },
} as const;

/**
 * Apply a change request validated by two people (D-106, D-108): the bets service inserts the
 * rows under `shivala_config`; the database takes the announcement instant and enforces the
 * notice of 24 hours, the four pending changes per (scope, key) and the coherence of the limits.
 * The back-office API has already checked the allowed ranges and, for the draw parameters of a
 * room, the contractual notice of 30 days (D-117).
 */
export const applyConfigChangeRequestSchema = v.pipe(
  v.strictObject({
    requestId: requestIdSchema,
    changeRequestId: requestIdSchema,
    scope: gameConfigScopeSchema,
    entries: v.pipe(v.array(scopedGameConfigEntrySchema), v.minLength(1), v.maxLength(GAME_CONFIG_KEYS.length)),
    /** Requested entry into force; the database refuses one earlier than its notice allows. */
    effectiveAtMs: wallClockMsSchema,
    proposedBy: userIdSchema,
    approvedBy: userIdSchema,
  }),
  v.check((request) => request.proposedBy !== request.approvedBy, 'a change is approved by another person than its author (D-108)'),
  v.check((request) => request.entries.every((entry) => JSON.stringify(entry.scope) === JSON.stringify(request.scope)), 'every entry has the scope of the request'),
  v.check((request) => new Set(request.entries.map((entry) => entry.key)).size === request.entries.length, 'a key once per request'),
  v.check((request) => request.entries.every((entry) => !(OPERATOR_FIXED_GAME_CONFIG_KEYS as readonly string[]).includes(entry.key)), 'the currency of an operator never changes'),
);
export type ApplyConfigChangeRequest = v.InferOutput<typeof applyConfigChangeRequestSchema>;

export const APPLY_CONFIG_REFUSAL_CODES = [
  /** Entry into force earlier than the notice of 24 hours allows (D-055, D-063). */
  'NOTICE_TOO_SHORT',
  /** A fifth pending change of a (scope, key) (D-071). */
  'PENDING_CHANGES_EXCEEDED',
  /** `minBet` <= `maxBet` <= `maxPayoutPerBet` would not hold at some future instant (D-063 rule 5). */
  'INCOHERENT_LIMITS',
  /** Unknown room or operator. */
  'SCOPE_UNKNOWN',
] as const;

export const applyConfigChangeResponseSchema = v.variant('outcome', [
  v.strictObject({ outcome: v.literal('APPLIED'), announcedAtMs: wallClockMsSchema, effectiveAtMs: wallClockMsSchema }),
  v.strictObject({ outcome: v.literal('REJECTED'), code: v.picklist(APPLY_CONFIG_REFUSAL_CODES) }),
]);
export type ApplyConfigChangeResponse = v.InferOutput<typeof applyConfigChangeResponseSchema>;

const count = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** Measures of one operator, for the live screen (A1); money in minor units of its currency. */
export const operatorMeasuresRequestSchema = v.strictObject({ operatorId: operatorIdSchema });
export const operatorMeasuresResponseSchema = v.strictObject({
  asOfMs: wallClockMsSchema,
  operatorId: operatorIdSchema,
  currency: operatorCurrencySchema,
  /** The round in progress for this operator, or `null` between rounds. */
  round: v.nullable(
    v.strictObject({
      roundId: roundIdSchema,
      betCount: count,
      staked: nonNegativeMinorUnitsSchema,
      exposure: nonNegativeMinorUnitsSchema,
      exposureCap: nonNegativeMinorUnitsSchema,
    }),
  ),
  creditsPending: count,
  refusedCreditsDue: count,
  refusedCreditsOverdue: count,
  debitsUnresolved: count,
  /** 95th percentile of the delay of the calls to the operator's wallet over the last minute; `null` without call. */
  walletLatencyP95Ms: v.nullable(count),
});
export type OperatorMeasuresResponse = v.InferOutput<typeof operatorMeasuresResponseSchema>;

export const refusedCreditsRequestSchema = v.strictObject({ operatorId: operatorIdSchema });
export const refusedCreditsResponseSchema = v.pipe(
  v.strictObject({ asOfMs: wallClockMsSchema, operatorId: operatorIdSchema, due: v.array(refusedCreditSchema) }),
  v.check(({ operatorId, due }) => due.every((entry) => entry.operatorId === operatorId && entry.status === 'DUE'), 'the gains still owed by this operator only'),
);

export const recordRefusedCreditPayoutRequestSchema = v.strictObject({
  requestId: requestIdSchema,
  operatorId: operatorIdSchema,
  betId: betIdSchema,
  paymentReference: v.pipe(v.string(), v.minLength(1), v.maxLength(128)),
  recordedBy: userIdSchema,
});
export const recordRefusedCreditPayoutResponseSchema = v.variant('outcome', [
  v.strictObject({ outcome: v.literal('RECORDED'), refusedCredit: refusedCreditSchema }),
  v.strictObject({ outcome: v.literal('REJECTED'), code: v.picklist(['NOT_FOUND', 'ALREADY_PAID']) }),
]);
