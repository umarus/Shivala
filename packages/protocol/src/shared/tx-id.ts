import * as v from 'valibot';

import type { WalletTxType } from './enums.js';
import type { BetId } from './primitives.js';

/**
 * Deterministic derivation of wallet transaction identifiers (SPEC §1, §6; CONVENTIONS §4; D-034).
 *
 *     txId = <betId> ":" <suffix>      suffix = debit | credit | rollback
 *
 * A bet has at most one movement of each type: one debit (its stake), at most one credit (its
 * payout, when `CASHED`) and at most one rollback (when `CANCELLED` or `REFUNDED`). The `txId`
 * therefore depends on the bet and on the movement type only. It is never drawn at random and
 * never depends on the attempt number: a retry, or a restart after a crash, sends the very same
 * `txId`, and the wallet answers with its first response.
 *
 * `betId` cannot contain `:` (see `OPAQUE_ID_PATTERN`), so the derivation is injective.
 */
export const TX_ID_SUFFIX_BY_TYPE = {
  DEBIT: 'debit',
  CREDIT: 'credit',
  ROLLBACK: 'rollback',
} as const satisfies Record<WalletTxType, string>;

export const TX_ID_PATTERN = /^([A-Za-z0-9_-]{1,64}):(debit|credit|rollback)$/;

export const txIdSchema = v.pipe(v.string(), v.regex(TX_ID_PATTERN, 'txId: <betId>:debit|credit|rollback'));
export type TxId = v.InferOutput<typeof txIdSchema>;

/** The single place where a `txId` is built. `betId` must already be a validated `BetId`. */
export function deriveTxId(betId: BetId, type: WalletTxType): TxId {
  return `${betId}:${TX_ID_SUFFIX_BY_TYPE[type]}`;
}

const TYPE_BY_TX_ID_SUFFIX = {
  debit: 'DEBIT',
  credit: 'CREDIT',
  rollback: 'ROLLBACK',
} as const satisfies Record<string, WalletTxType>;

const isTxIdSuffix = (suffix: string): suffix is keyof typeof TYPE_BY_TX_ID_SUFFIX =>
  Object.hasOwn(TYPE_BY_TX_ID_SUFFIX, suffix);

/** Reads a `txId` back. Returns `null` when the string is not a well-formed `txId`. */
export function parseTxId(txId: string): { betId: BetId; type: WalletTxType } | null {
  const match = TX_ID_PATTERN.exec(txId);
  const betId = match?.[1];
  const suffix = match?.[2];
  if (betId === undefined || suffix === undefined || !isTxIdSuffix(suffix)) {
    return null;
  }
  return { betId, type: TYPE_BY_TX_ID_SUFFIX[suffix] };
}
