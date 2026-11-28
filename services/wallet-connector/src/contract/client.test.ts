import { describe, expect, it } from 'vitest';

import { WALLET_UNKNOWN_REASONS, isKnownOutcome } from './client.js';
import type { WalletCallResult, WalletClient } from './client.js';
import { WALLET_API_EXAMPLES, WALLET_PROTOCOL_ERROR_EXAMPLE } from './examples.js';
import type { DebitResponse } from './schemas.js';

/** What a caller is allowed to conclude from each outcome of a money call. */
const describeOutcome = (result: WalletCallResult<DebitResponse>): string => {
  switch (result.outcome) {
    case 'OK':
      return `debited, balance ${result.balance}`;
    case 'REFUSED':
      return `refused: ${result.code}`;
    case 'ERROR':
      return `request rejected: ${result.code}`;
    case 'UNKNOWN':
      return `replay the same txId: ${result.reason}`;
    default: {
      const exhaustive: never = result;
      return exhaustive;
    }
  }
};

describe('WalletClient contract', () => {
  it('treats a timeout as neither a success nor a failure (CONVENTIONS §7)', () => {
    for (const reason of WALLET_UNKNOWN_REASONS) {
      const result: WalletCallResult<DebitResponse> = { outcome: 'UNKNOWN', reason };
      expect(isKnownOutcome(result)).toBe(false);
      expect(describeOutcome(result)).toBe(`replay the same txId: ${reason}`);
    }
  });

  it('treats OK, REFUSED and ERROR as known outcomes', () => {
    const known: WalletCallResult<DebitResponse>[] = [
      WALLET_API_EXAMPLES.debit.ok,
      WALLET_API_EXAMPLES.debit.refused,
      WALLET_PROTOCOL_ERROR_EXAMPLE,
    ];
    expect(known.map((result) => isKnownOutcome(result))).toEqual([true, true, true]);
    expect(known.map(describeOutcome)).toEqual([
      'debited, balance 12000',
      'refused: INSUFFICIENT_FUNDS',
      'request rejected: INVALID_SIGNATURE',
    ]);
  });

  it('can be implemented by a double that answers the five calls (shape used by bets and gateway)', async () => {
    const unknown = { outcome: 'UNKNOWN', reason: 'TIMEOUT' } as const;
    const double: WalletClient = {
      validateSession: () => Promise.resolve(WALLET_API_EXAMPLES.sessionValidate.ok),
      getBalance: () => Promise.resolve(WALLET_API_EXAMPLES.balance.ok),
      debit: () => Promise.resolve(WALLET_API_EXAMPLES.debit.ok),
      credit: () => Promise.resolve(unknown),
      rollback: () => Promise.resolve(WALLET_API_EXAMPLES.rollback.ok),
    };
    await expect(double.debit(WALLET_API_EXAMPLES.debit.request)).resolves.toEqual(WALLET_API_EXAMPLES.debit.ok);
    await expect(double.credit(WALLET_API_EXAMPLES.credit.request)).resolves.toEqual(unknown);
    await expect(double.validateSession(WALLET_API_EXAMPLES.sessionValidate.request)).resolves.toMatchObject({ outcome: 'OK' });
    await expect(double.getBalance(WALLET_API_EXAMPLES.balance.request)).resolves.toMatchObject({ balance: 12_500 });
    await expect(double.rollback(WALLET_API_EXAMPLES.rollback.request)).resolves.toMatchObject({ outcome: 'OK' });
  });
});
