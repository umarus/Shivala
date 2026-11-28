import * as v from 'valibot';

import { amountXofSchema, betIdSchema, playerIdSchema, roundIdSchema, wallClockMsSchema } from './primitives.js';
import { deriveTxId, txIdSchema } from './tx-id.js';

/**
 * Gains whose credit the wallet refused for good (product decision D-066, answers Q-20 and
 * the rest of EC-39).
 *
 * A refused credit is not replayed (D-062): the wallet would give the same answer. The gain is
 * owed all the same, and Bet360 customer service pays it by hand within 24 hours. The game
 * therefore owes customer service two things: an immediate alert (`CREDIT_REFUSED_PAYOUT_DUE`)
 * and a state it can consult at any time, described here.
 *
 * Times are those of the database clock: this is a calendar rule, like the notice period.
 */
export const REFUSED_CREDIT_PAYOUT_DEADLINE_MS = 24 * 60 * 60 * 1_000;

/** Instant by which customer service must have paid a gain whose credit was refused at `refusedAtMs`. */
export function refusedCreditPayoutDueAtMs(refusedAtMs: number): number {
  return refusedAtMs + REFUSED_CREDIT_PAYOUT_DEADLINE_MS;
}

/**
 * - `DUE`: the gain is owed and not recorded as paid.
 * - `PAID`: customer service recorded the payment (who, when, its reference at Bet360). The
 *   record is added, never edited: neither the `wallet_tx` row nor the bet changes (D-027).
 */
export const REFUSED_CREDIT_PAYOUT_STATUSES = ['DUE', 'PAID'] as const;
export const refusedCreditPayoutStatusSchema = v.picklist(REFUSED_CREDIT_PAYOUT_STATUSES);
export type RefusedCreditPayoutStatus = v.InferOutput<typeof refusedCreditPayoutStatusSchema>;

/** A refusal code of the wallet, kept as received. Shown to the operator, never to a player (D-050). */
const walletRefusalCodeSchema = v.pipe(v.string(), v.regex(/^[A-Z][A-Z0-9_]{0,63}$/, 'wallet refusal code'));

/**
 * One gain whose credit was refused, as customer service reads it: enough to find the player
 * and the bet, to know how much is owed and by when. The same content travels in the
 * `CREDIT_REFUSED_PAYOUT_DUE` alert. No field can carry a seed or a crash point: a credit only
 * exists after a cashout decision.
 */
export const refusedCreditSchema = v.pipe(
  v.strictObject({
    betId: betIdSchema,
    roundId: roundIdSchema,
    playerId: playerIdSchema,
    /** `txId` of the refused credit (`<betId>:credit`). */
    txId: txIdSchema,
    /** The gain owed, in XOF: the amount of the refused credit, computed once (D-021, D-032). */
    amount: amountXofSchema,
    walletRefusalCode: walletRefusalCodeSchema,
    /** Instant the refusal was recorded (database clock). */
    refusedAtMs: wallClockMsSchema,
    /** `refusedAtMs` + 24 h. */
    payoutDueAtMs: wallClockMsSchema,
    status: refusedCreditPayoutStatusSchema,
    /** Instant the payment was recorded; `null` while `DUE`. */
    paidAtMs: v.nullable(wallClockMsSchema),
    /** Reference of the payment at Bet360, as typed by customer service; `null` while `DUE`. */
    paymentReference: v.nullable(v.pipe(v.string(), v.minLength(1), v.maxLength(128))),
  }),
  v.check((entry) => entry.txId === deriveTxId(entry.betId, 'CREDIT'), 'txId must be the credit of the bet'),
  v.check(
    (entry) => entry.payoutDueAtMs === refusedCreditPayoutDueAtMs(entry.refusedAtMs),
    'payoutDueAtMs is refusedAtMs + 24 h (D-066)',
  ),
  v.check(
    (entry) => (entry.status === 'PAID') === (entry.paidAtMs !== null) && (entry.status === 'PAID') === (entry.paymentReference !== null),
    'paidAtMs and paymentReference are set when, and only when, the status is PAID',
  ),
  v.check((entry) => entry.paidAtMs === null || entry.paidAtMs >= entry.refusedAtMs, 'a payment follows the refusal'),
);
export type RefusedCredit = v.InferOutput<typeof refusedCreditSchema>;

/** `true` when a gain is still owed after its deadline: alert `REFUSED_CREDIT_PAYOUT_OVERDUE`. */
export function isRefusedCreditPayoutOverdue(entry: Pick<RefusedCredit, 'status' | 'payoutDueAtMs'>, nowMs: number): boolean {
  return entry.status === 'DUE' && nowMs > entry.payoutDueAtMs;
}

/**
 * The state customer service consults: every gain still owed, oldest refusal first, and the
 * counts. How it is served (query, export, operator route) is decided by J2-M4 and J3-M1; it
 * is not a route of the gateway and never reaches a player.
 */
export const refusedCreditsReportSchema = v.pipe(
  v.strictObject({
    /** Database clock when the report was built. */
    asOfMs: wallClockMsSchema,
    /** Every entry whose status is `DUE`: the list is complete, never truncated. */
    due: v.array(refusedCreditSchema),
    totals: v.strictObject({
      due: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
      overdue: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
      paid: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
    }),
  }),
  v.check((report) => report.due.every((entry) => entry.status === 'DUE'), 'the list holds the gains still owed only'),
  v.check((report) => report.totals.due === report.due.length, 'totals.due counts the list'),
  v.check(
    (report) => report.totals.overdue === report.due.filter((entry) => isRefusedCreditPayoutOverdue(entry, report.asOfMs)).length,
    'totals.overdue counts the entries past their deadline',
  ),
  v.check((report) => new Set(report.due.map((entry) => entry.betId)).size === report.due.length, 'one entry per bet'),
);
export type RefusedCreditsReport = v.InferOutput<typeof refusedCreditsReportSchema>;

export const REFUSED_CREDIT_EXAMPLE = Object.freeze({
  betId: 'b-7',
  roundId: 'r-42',
  playerId: 'player-123',
  txId: 'b-7:credit',
  amount: 1_370,
  walletRefusalCode: 'DEBIT_NOT_FOUND',
  refusedAtMs: 1_795_000_000_000,
  payoutDueAtMs: 1_795_086_400_000,
  status: 'DUE',
  paidAtMs: null,
  paymentReference: null,
}) satisfies RefusedCredit;
