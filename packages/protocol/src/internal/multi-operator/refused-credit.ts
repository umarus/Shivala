import * as v from 'valibot';

import { operatorCurrencySchema } from '../../shared/enums.js';
import { minorUnitsSchema } from '../../shared/money.js';
import { operatorIdSchema } from '../../shared/operators.js';
import { betIdSchema, playerIdSchema, roundIdSchema, wallClockMsSchema } from '../../shared/primitives.js';
import { refusedCreditPayoutDueAtMs, refusedCreditPayoutStatusSchema } from '../../shared/refused-credit.js';
import { deriveTxId, txIdSchema } from '../../shared/tx-id.js';

/**
 * A gain whose credit the wallet refused for good (D-066), on the multi-operator platform: the
 * customer service of THE PLAYER'S OPERATOR pays it by hand within 24 hours. Same content and
 * rules as `refusedCreditSchema` of the root, plus the operator, and the gain in minor units of
 * its currency (D-114).
 */
export const refusedCreditSchema = v.pipe(
  v.strictObject({
    betId: betIdSchema,
    roundId: roundIdSchema,
    operatorId: operatorIdSchema,
    playerId: playerIdSchema,
    txId: txIdSchema,
    currency: operatorCurrencySchema,
    /** The gain owed, in minor units of `currency`. */
    amount: minorUnitsSchema,
    walletRefusalCode: v.pipe(v.string(), v.regex(/^[A-Z][A-Z0-9_]{0,63}$/, 'wallet refusal code')),
    refusedAtMs: wallClockMsSchema,
    payoutDueAtMs: wallClockMsSchema,
    status: refusedCreditPayoutStatusSchema,
    paidAtMs: v.nullable(wallClockMsSchema),
    /** Reference of the payment at the operator, as typed by its customer service; `null` while `DUE`. */
    paymentReference: v.nullable(v.pipe(v.string(), v.minLength(1), v.maxLength(128))),
  }),
  v.check((entry) => entry.txId === deriveTxId(entry.betId, 'CREDIT'), 'txId must be the credit of the bet'),
  v.check((entry) => entry.payoutDueAtMs === refusedCreditPayoutDueAtMs(entry.refusedAtMs), 'payoutDueAtMs is refusedAtMs + 24 h (D-066)'),
  v.check(
    (entry) => (entry.status === 'PAID') === (entry.paidAtMs !== null) && (entry.status === 'PAID') === (entry.paymentReference !== null),
    'paidAtMs and paymentReference are set when, and only when, the status is PAID',
  ),
  v.check((entry) => entry.paidAtMs === null || entry.paidAtMs >= entry.refusedAtMs, 'a payment follows the refusal'),
);
export type RefusedCredit = v.InferOutput<typeof refusedCreditSchema>;
