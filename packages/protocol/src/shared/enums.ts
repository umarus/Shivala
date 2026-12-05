import * as v from 'valibot';

/**
 * Cross-cutting enumerations. Each one is a readonly tuple (iterable at run time, usable in a
 * SQL CHECK constraint), a schema and a union type.
 */

// --- Round states (SPEC §3): always in this order, changed by the engine only. ---

export const ROUND_STATES = ['BETTING', 'RUNNING', 'CRASHED', 'SETTLED'] as const;
export const roundStateSchema = v.picklist(ROUND_STATES);
export type RoundState = v.InferOutput<typeof roundStateSchema>;

// --- Bet statuses (SPEC §7) ---

export const BET_STATUSES = ['PENDING', 'ACTIVE', 'CASHED', 'LOST', 'CANCELLED', 'REFUNDED'] as const;
export const betStatusSchema = v.picklist(BET_STATUSES);
export type BetStatus = v.InferOutput<typeof betStatusSchema>;

// --- Wallet movement types (SPEC §6, §7: `wallet_tx.type`) ---

export const WALLET_TX_TYPES = ['DEBIT', 'CREDIT', 'ROLLBACK'] as const;
export const walletTxTypeSchema = v.picklist(WALLET_TX_TYPES);
export type WalletTxType = v.InferOutput<typeof walletTxTypeSchema>;

// --- Status of a wallet movement (`wallet_tx.status`, D-070) ---

/**
 * Status of a `wallet_tx` row. Defined by Mariam with the schema (J2-M1), carried here so that
 * the database, the bets service and the reconciliation share one list (D-070).
 *
 * - `PENDING`: no final answer yet. To send, or to replay with the same `txId`.
 * - `SUCCEEDED`: the wallet answered `OK` to this `txId`.
 * - `REFUSED`: the wallet answered `REFUSED` (a business refusal, HTTP 200). Final, never
 *   replayed (D-062). A refused credit is a payout due by the customer service (D-066).
 *   NEVER the status of a rejected request (`ERROR`) nor of an unknown outcome: a rejected debit
 *   is `UNRESOLVED` (D-067), a rejected credit or rollback stays `PENDING` and is replayed.
 * - `NOT_APPLICABLE`: nothing to move. Only a rollback whose debit the wallet declares it never
 *   applied (`DEBIT_NOT_FOUND`, D-050), and only when that debit never had an `OK` outcome.
 * - `UNRESOLVED`: a debit cancelled while its outcome was never known, or rejected (D-057,
 *   D-067). Never sent again; on the watch list until the reconciliation settles it.
 */
export const WALLET_TX_STATUSES = ['PENDING', 'SUCCEEDED', 'REFUSED', 'NOT_APPLICABLE', 'UNRESOLVED'] as const;
export const walletTxStatusSchema = v.picklist(WALLET_TX_STATUSES);
export type WalletTxStatus = v.InferOutput<typeof walletTxStatusSchema>;

/** Statuses a `wallet_tx` row never leaves. `UNRESOLVED` leaves by the reconciliation only. */
export const FINAL_WALLET_TX_STATUSES = [
  'SUCCEEDED',
  'REFUSED',
  'NOT_APPLICABLE',
] as const satisfies readonly WalletTxStatus[];

/** Statuses each movement type may take (D-070): a credit is always due, only a debit is unresolved. */
export const WALLET_TX_STATUSES_BY_TYPE = {
  DEBIT: ['PENDING', 'SUCCEEDED', 'REFUSED', 'UNRESOLVED'],
  CREDIT: ['PENDING', 'SUCCEEDED', 'REFUSED'],
  ROLLBACK: ['PENDING', 'SUCCEEDED', 'REFUSED', 'NOT_APPLICABLE'],
} as const satisfies Record<WalletTxType, readonly WalletTxStatus[]>;

// --- How a cashout was decided (SPEC §8, GAME-RULES §3) ---

/**
 * - `MANUAL`: asked by the player; multiplier computed at the reception time by the engine.
 * - `AUTO`: the round reached the player's `autoCashout` target.
 * - `MAX_PAYOUT`: forced, `amount x multiplier` reached the maximum payout per bet.
 * - `MAX_MULTIPLIER`: forced, the round reached the maximum multiplier (GAME-RULES R-1).
 */
export const CASHOUT_KINDS = ['MANUAL', 'AUTO', 'MAX_PAYOUT', 'MAX_MULTIPLIER'] as const;
export const cashoutKindSchema = v.picklist(CASHOUT_KINDS);
export type CashoutKind = v.InferOutput<typeof cashoutKindSchema>;

// --- Why a round was voided (SPEC §8, "Pannes") ---

/**
 * - `ENGINE_FAILOVER`: the active engine was lost; the standby voids the interrupted round.
 * - `ENGINE_ABORT`: the active engine itself gave up the round (for instance it lost its
 *   durable channel and can no longer guarantee that its decisions are delivered).
 */
export const ROUND_VOID_REASONS = ['ENGINE_FAILOVER', 'ENGINE_ABORT'] as const;
export const roundVoidReasonSchema = v.picklist(ROUND_VOID_REASONS);
export type RoundVoidReason = v.InferOutput<typeof roundVoidReasonSchema>;

// --- Currencies (SPEC §1; D-114, 2026-12-04) ---

/**
 * Currencies an operator may play in (D-114: "XOF, euro, dollars"). One operator, one currency,
 * fixed when the operator is created; money is never converted. Each has its ISO 4217 exponent
 * in `CURRENCY_EXPONENTS` (`money.ts`): every amount is an integer of MINOR units of its
 * currency. Adding a currency is one line here, one line there, and a decision.
 */
export const CURRENCIES = ['XOF', 'EUR', 'USD'] as const;
export const operatorCurrencySchema = v.picklist(CURRENCIES);
export type OperatorCurrency = v.InferOutput<typeof operatorCurrencySchema>;

/**
 * COMPATIBILITY (D-118): the one currency the single-operator code accepts, whose amounts are
 * whole CFA francs. `currencySchema` and `Currency` keep this meaning until every service has
 * moved to the multi-operator contracts (J6-A2): a wallet or a session token that answered EUR
 * or USD is still refused by the code that counts in francs.
 */
export const SINGLE_OPERATOR_CURRENCIES = ['XOF'] as const satisfies readonly OperatorCurrency[];
export const currencySchema = v.picklist(SINGLE_OPERATOR_CURRENCIES);
export type Currency = v.InferOutput<typeof currencySchema>;
