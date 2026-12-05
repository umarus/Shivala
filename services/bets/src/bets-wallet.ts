import type { OperatorCurrency } from '@shivala/protocol';
import type {
  CreditRequest,
  CreditResponse,
  DebitRequest,
  DebitResponse,
  OperatorWallets,
  RollbackRequest,
  RollbackResponse,
  WalletCallResult,
  WalletClient,
} from '@shivala/wallet-connector';

/**
 * J6-M3 — the wallet as the bets service sees it: every money call names the OPERATOR of its
 * bet and its CURRENCY, and goes to the wallet of that operator only (D-111). Two
 * implementations:
 *
 * - `singleOperatorBetsWallet`: the code written for one operator (contract 1.0, XOF): one
 *   client, for the legacy operator only (D-118). A call for another operator is a defect of
 *   the game: it throws before anything is sent.
 * - `operatorBetsWallet`: one client per operator (contract 1.1, J6-M2): `currency` added to the
 *   request, checked against the operator's by the connector, and echoed by the wallet. The
 *   answer comes back in the shape of 1.0 (amounts in minor units of the bet's currency).
 */

/** Whose money: the operator of the bet and its currency (the bet's row carries both). */
export interface WalletTarget {
  readonly operatorId: string;
  readonly currency: OperatorCurrency;
}

export interface BetsWallet {
  debit(target: WalletTarget, request: DebitRequest): Promise<WalletCallResult<DebitResponse>>;
  credit(target: WalletTarget, request: CreditRequest): Promise<WalletCallResult<CreditResponse>>;
  rollback(target: WalletTarget, request: RollbackRequest): Promise<WalletCallResult<RollbackResponse>>;
}

/** A money call for an operator this wallet does not serve: a defect of the caller, nothing is sent. */
export class WalletTargetError extends Error {
  override readonly name = 'WalletTargetError';
}

export function singleOperatorBetsWallet(client: WalletClient, operatorId: string): BetsWallet {
  const check = (target: WalletTarget): void => {
    if (target.operatorId !== operatorId || target.currency !== 'XOF') {
      throw new WalletTargetError(`the wallet of contract 1.0 serves ${operatorId} in XOF only, not ${target.operatorId} in ${target.currency}`);
    }
  };
  return {
    debit: (target, request) => {
      check(target);
      return client.debit(request);
    },
    credit: (target, request) => {
      check(target);
      return client.credit(request);
    },
    rollback: (target, request) => {
      check(target);
      return client.rollback(request);
    },
  };
}

/** `currency` of an `OK` answer of 1.1 is already checked against the request (echo); the rest is 1.0's shape. */
const withoutCurrency = <TAnswer extends { readonly outcome: string }>(answer: TAnswer): TAnswer => {
  if (answer.outcome !== 'OK' || !('currency' in answer)) return answer;
  const { currency: _currency, ...rest } = answer as TAnswer & { readonly currency: unknown };
  return rest as unknown as TAnswer;
};

export function operatorBetsWallet(wallets: OperatorWallets): BetsWallet {
  return {
    debit: async (target, request) => withoutCurrency(await wallets.debit(target.operatorId, { ...request, currency: target.currency })) as WalletCallResult<DebitResponse>,
    credit: async (target, request) => withoutCurrency(await wallets.credit(target.operatorId, { ...request, currency: target.currency })) as WalletCallResult<CreditResponse>,
    rollback: async (target, request) =>
      withoutCurrency(await wallets.rollback(target.operatorId, { ...request, currency: target.currency })) as WalletCallResult<RollbackResponse>,
  };
}
