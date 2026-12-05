import { minorUnitsSchema, operatorCurrencySchema, operatorIdSchema, playerIdSchema, txIdSchema, walletTxTypeSchema } from '@shivala/protocol';
import type { OperatorCurrency } from '@shivala/protocol';
import * as v from 'valibot';

import type { SimulatedMovement } from './simulated/ledger.js';

/**
 * J3-M2 — the STATEMENT of a wallet: the movements it really applied over a period, for the
 * daily reconciliation (WALLET-API.md §9). How a real wallet gives it is question P-9, still
 * open: this shape is what the game reads, whatever the channel (file, export, call). The
 * simulated wallet produces it from its books (`statementOfSimulatedMovements`).
 *
 * - `movements`: every movement applied to a balance (refusals, rejections and replays are not
 *   movements), with its instant at the wallet. Amounts in minor units of `currency`.
 * - `manualPayouts`: the gains paid by hand by customer service for a refused credit (D-066),
 *   by their payment reference; `null` when the statement does not carry them (then a gain
 *   recorded "paid" cannot be checked, and the report says so).
 * - `fromMs` / `toMs`: the period the statement covers, `[fromMs, toMs)`: a movement outside it
 *   is not known to be missing.
 */

export const walletStatementMovementSchema = v.strictObject({
  txId: txIdSchema,
  type: walletTxTypeSchema,
  playerId: playerIdSchema,
  amount: minorUnitsSchema,
  currency: operatorCurrencySchema,
  appliedAtMs: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
});
export type WalletStatementMovement = v.InferOutput<typeof walletStatementMovementSchema>;

export const walletManualPayoutSchema = v.strictObject({
  reference: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
  playerId: playerIdSchema,
  amount: minorUnitsSchema,
  currency: operatorCurrencySchema,
});
export type WalletManualPayout = v.InferOutput<typeof walletManualPayoutSchema>;

export const walletStatementSchema = v.pipe(
  v.strictObject({
    operatorId: operatorIdSchema,
    currency: operatorCurrencySchema,
    fromMs: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
    toMs: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
    movements: v.array(walletStatementMovementSchema),
    manualPayouts: v.nullable(v.array(walletManualPayoutSchema)),
  }),
  v.check((statement) => statement.fromMs < statement.toMs, 'fromMs must be before toMs'),
  v.check((statement) => statement.movements.every((movement) => movement.currency === statement.currency), 'every movement is in the currency of the statement'),
  v.check(
    (statement) => statement.movements.every((movement) => movement.appliedAtMs >= statement.fromMs && movement.appliedAtMs < statement.toMs),
    'every movement lies in [fromMs, toMs)',
  ),
);
export type WalletStatement = v.InferOutput<typeof walletStatementSchema>;

/**
 * Example of a statement (WALLET-API.md §12.8, D-128): one day of an operator in EUR, the debit
 * and the credit of the bet of the examples of contract 1.1, and one gain paid by hand.
 * Fictitious values.
 */
export const WALLET_STATEMENT_EXAMPLE = {
  operatorId: 'demo-eur',
  currency: 'EUR',
  fromMs: 1_796_425_200_000,
  toMs: 1_796_511_600_000,
  movements: [
    { txId: '8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34:debit', type: 'DEBIT', playerId: 'player-2002', amount: 1_234, currency: 'EUR', appliedAtMs: 1_796_462_102_120 },
    { txId: '8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34:credit', type: 'CREDIT', playerId: 'player-2002', amount: 1_690, currency: 'EUR', appliedAtMs: 1_796_462_111_480 },
  ],
  manualPayouts: [{ reference: 'PAY-2026-12-05-0001', playerId: 'player-2003', amount: 2_500, currency: 'EUR' }],
} as const satisfies WalletStatement;

/**
 * The statement of a simulated wallet over `[fromMs, toMs)`: its applied movements, as a real
 * wallet would list them. The simulated wallet records no manual payout: `manualPayouts` is
 * what the caller gives (`null` by default).
 */
export function statementOfSimulatedMovements(
  movements: readonly SimulatedMovement[],
  period: {
    readonly operatorId: string;
    readonly currency: OperatorCurrency;
    readonly fromMs: number;
    readonly toMs: number;
    readonly manualPayouts?: readonly WalletManualPayout[] | null;
  },
): WalletStatement {
  return {
    operatorId: period.operatorId,
    currency: period.currency,
    fromMs: period.fromMs,
    toMs: period.toMs,
    movements: movements
      .filter((movement) => movement.appliedAtMs >= period.fromMs && movement.appliedAtMs < period.toMs)
      .map((movement) => ({
        txId: movement.txId,
        type: movement.type,
        playerId: movement.playerId,
        amount: movement.amount,
        currency: period.currency,
        appliedAtMs: movement.appliedAtMs,
      })),
    manualPayouts: period.manualPayouts === undefined || period.manualPayouts === null ? null : [...period.manualPayouts],
  };
}
