import { OPERATOR_ID_PATTERN, operatorPublicConfigSchema, validate } from '@shivala/protocol';
import type { OperatorCurrency, OperatorPublicConfig } from '@shivala/protocol';
import type { WalletClient } from '@shivala/wallet-connector';

import type { SessionVerifier } from './session-verifier.js';

/**
 * The operators this gateway serves (D-101, D-111; J6-Y1). For each: its currency, whether it
 * may launch sessions, ITS wallet (session/validate and balance are asked to the wallet of the
 * player's operator, never to another one) and the verifier of its session tokens.
 *
 * The DEFAULT operator is the one of the sessions of protocol version 7 (the game client before
 * J6-I7) and the one the single-operator bets service plays for (`/internal/v1/`). It is in XOF:
 * version 7 counts in francs.
 *
 * Wallets, keys and URLs come from the configuration of the process (`config.ts`); this module
 * holds no secret of its own and logs nothing.
 */
export interface GatewayOperator {
  readonly operatorId: string;
  readonly currency: OperatorCurrency;
  /** `false`: the operator is not in service on this environment (draft, test, closed): no launch, no session. */
  readonly live: boolean;
  readonly wallet: Pick<WalletClient, 'validateSession' | 'getBalance'>;
  /** Reads the session tokens of this operator (`session-verifier.ts`). */
  readonly verifier: SessionVerifier;
  /**
   * Public configuration (currency and limits) used when no live source gives one. DEVELOPMENT
   * ONLY (`config.ts` refuses it elsewhere): the limits of an operator change with notice and
   * are the bets service's to tell. Until the internal contract carries them (request to Awa,
   * journal J6-Y1), the live source is the round snapshot of the single-operator engine, for
   * the default operator only.
   */
  readonly fallbackPublicConfig: OperatorPublicConfig | null;
}

export interface OperatorRegistry {
  readonly defaultOperatorId: string;
  get(operatorId: string): GatewayOperator | null;
  all(): readonly GatewayOperator[];
}

export function createOperatorRegistry(operators: readonly GatewayOperator[], defaultOperatorId: string): OperatorRegistry {
  const byId = new Map<string, GatewayOperator>();
  for (const operator of operators) {
    if (!OPERATOR_ID_PATTERN.test(operator.operatorId)) throw new RangeError('operators: malformed operator identifier');
    if (byId.has(operator.operatorId)) throw new RangeError(`operators: ${operator.operatorId} is listed twice`);
    if (operator.fallbackPublicConfig !== null) {
      if (!validate(operatorPublicConfigSchema, operator.fallbackPublicConfig).ok || operator.fallbackPublicConfig.currency !== operator.currency) {
        throw new RangeError(`operators: the public configuration of ${operator.operatorId} is not one of its currency`);
      }
    }
    byId.set(operator.operatorId, operator);
  }
  const fallback = byId.get(defaultOperatorId);
  if (fallback === undefined) throw new RangeError('operators: the default operator is not listed');
  if (fallback.currency !== 'XOF') throw new RangeError('operators: the default operator serves protocol version 7, which counts in XOF');
  const list = [...byId.values()];
  return {
    defaultOperatorId,
    get: (operatorId) => byId.get(operatorId) ?? null,
    all: () => list,
  };
}
