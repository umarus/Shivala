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

// --- Currency (SPEC §1) ---

export const CURRENCIES = ['XOF'] as const;
export const currencySchema = v.picklist(CURRENCIES);
export type Currency = v.InferOutput<typeof currencySchema>;
