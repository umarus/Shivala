import * as v from 'valibot';

import { gameConfigScopeSchema, operatorGameConfigSchema, scopedGameConfigEntrySchema } from '../../shared/config-scopes.js';
import { OPERATOR_FIXED_GAME_CONFIG_KEYS } from '../../shared/config-scopes.js';
import { operatorCurrencySchema } from '../../shared/enums.js';
import { nonNegativeMinorUnitsSchema } from '../../shared/money.js';
import { operatorIdSchema } from '../../shared/operators.js';
import { betIdSchema, playerIdSchema, requestIdSchema, roundIdSchema, wallClockMsSchema } from '../../shared/primitives.js';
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

// ---------------------------------------------------------------------------
// Additions of J6-A3 (D-119, D-126): requests of Yao (J6-Y2, points 2 and 4)
// ---------------------------------------------------------------------------

/**
 * Operation routes added after J6-A1, kept apart from `BETS_OPS_API` (D-119) so that no list
 * a service already counts changes under its feet. Same rules: signed with the key of the
 * back-office API (D-093), idempotent by `requestId` for the writes. They merge into
 * `BETS_OPS_API` at J6-A2.
 * - `initializeOperatorConfig`: the FIRST configuration of an operator, currency included,
 *   when its creation is approved (`OPERATOR_CREATION`).
 * - `playerBalance`: the balance of a player read from the wallet of his operator (screen D2,
 *   `READ_PLAYER_BALANCE`): the bets service holds the wallet clients and their keys, the
 *   back-office API holds none (D-110, D-127).
 * - `testOperatorWallet`: one signed call to the wallet of an operator, to see that address,
 *   key and answers are right (screen E2, `CONFIGURE_OPERATOR_WALLET`).
 */
export const BETS_OPS_API_ADDITIONS = {
  initializeOperatorConfig: { method: 'POST', path: '/ops/v2/operators/config/initialize' },
  playerBalance: { method: 'POST', path: '/ops/v2/players/balance' },
  testOperatorWallet: { method: 'POST', path: '/ops/v2/wallet/test' },
} as const;

/**
 * The first configuration of an operator (D-126). Not a change: the very first value of a key
 * is not announced (D-055) and takes effect at once; the currency is written here and never
 * again (`applyConfigChange` keeps refusing it, D-114). The bets service inserts the seven
 * operator keys under `shivala_config`, in one transaction, only if the operator has none yet.
 */
export const initializeOperatorConfigRequestSchema = v.pipe(
  v.strictObject({
    requestId: requestIdSchema,
    changeRequestId: requestIdSchema,
    operatorId: operatorIdSchema,
    config: operatorGameConfigSchema,
    proposedBy: userIdSchema,
    approvedBy: userIdSchema,
  }),
  v.check((request) => request.proposedBy !== request.approvedBy, 'a creation is approved by another person than its author (D-108)'),
);
export type InitializeOperatorConfigRequest = v.InferOutput<typeof initializeOperatorConfigRequestSchema>;

export const INITIALIZE_OPERATOR_CONFIG_REFUSAL_CODES = [
  /** The operator already has a configuration: what follows is a change (`applyConfigChange`). */
  'ALREADY_INITIALIZED',
  /** `config.currency` is not the currency the operator was created with (D-114). */
  'CURRENCY_MISMATCH',
  /** Unknown operator. */
  'SCOPE_UNKNOWN',
] as const;

export const initializeOperatorConfigResponseSchema = v.variant('outcome', [
  v.strictObject({ outcome: v.literal('APPLIED'), appliedAtMs: wallClockMsSchema }),
  v.strictObject({ outcome: v.literal('REJECTED'), code: v.picklist(INITIALIZE_OPERATOR_CONFIG_REFUSAL_CODES) }),
]);
export type InitializeOperatorConfigResponse = v.InferOutput<typeof initializeOperatorConfigResponseSchema>;

/** Balance of one player, read from his operator's wallet (`GET /balance` of the wallet contract). Read only: no `requestId`. */
export const playerBalanceRequestSchema = v.strictObject({ operatorId: operatorIdSchema, playerId: playerIdSchema });
export type PlayerBalanceRequest = v.InferOutput<typeof playerBalanceRequestSchema>;

export const playerBalanceResponseSchema = v.variant('outcome', [
  v.strictObject({
    outcome: v.literal('OK'),
    operatorId: operatorIdSchema,
    playerId: playerIdSchema,
    /** Always the operator's currency: an answer in another one is refused by the connector (D-114). */
    currency: operatorCurrencySchema,
    balance: nonNegativeMinorUnitsSchema,
    readAtMs: wallClockMsSchema,
  }),
  /** The wallet does not know the player. */
  v.strictObject({ outcome: v.literal('PLAYER_NOT_FOUND') }),
  /** No usable answer in time, or an answer that does not match the contract (alerted by the connector). */
  v.strictObject({ outcome: v.literal('WALLET_UNAVAILABLE') }),
]);
export type PlayerBalanceResponse = v.InferOutput<typeof playerBalanceResponseSchema>;

export const WALLET_ENVIRONMENTS = ['TEST', 'PRODUCTION'] as const;

/**
 * Test of the wallet of an operator for one environment (D-126). The bets service makes ONE
 * signed `GET /balance` for a player identifier that cannot exist (`WALLET_TEST_PLAYER_ID`) and
 * expects a signed, well-formed `PLAYER_NOT_FOUND`: it proves the address, the key, the
 * signature of the answer and the currency, and moves no money. Idempotent by `requestId`.
 */
export const WALLET_TEST_PLAYER_ID = 'shivala-wallet-test-0';

export const testOperatorWalletRequestSchema = v.strictObject({
  requestId: requestIdSchema,
  operatorId: operatorIdSchema,
  environment: v.picklist(WALLET_ENVIRONMENTS),
  requestedBy: userIdSchema,
});
export type TestOperatorWalletRequest = v.InferOutput<typeof testOperatorWalletRequestSchema>;

export const WALLET_TEST_FAILURES = [
  /** The bets service holds no client for this operator and environment (address or key not installed). */
  'NOT_CONFIGURED',
  /** No answer in time (connection refused, timeout). */
  'UNREACHABLE',
  /** The wallet refused our signature (`401`). */
  'SIGNATURE_REFUSED',
  /** The answer is not signed, or not by the expected key. */
  'ANSWER_NOT_SIGNED',
  /** The answer does not match the wallet contract. */
  'ANSWER_INVALID',
] as const;

export const testOperatorWalletResponseSchema = v.pipe(
  v.strictObject({
    operatorId: operatorIdSchema,
    environment: v.picklist(WALLET_ENVIRONMENTS),
    atMs: wallClockMsSchema,
    ok: v.boolean(),
    /** `null` exactly when `ok`. Never the text of the answer nor a header. */
    failure: v.nullable(v.picklist(WALLET_TEST_FAILURES)),
    /** Delay of the call, `null` when nothing answered. */
    latencyMs: v.nullable(v.pipe(v.number(), v.safeInteger(), v.minValue(0))),
  }),
  v.check((answer) => answer.ok === (answer.failure === null), 'a test fails with a reason, and succeeds without one'),
);
export type TestOperatorWalletResponse = v.InferOutput<typeof testOperatorWalletResponseSchema>;
