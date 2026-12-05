import { deriveTxId } from '@shivala/protocol';

import type {
  BalanceRequest,
  BalanceResponse,
  CreditRequest,
  CreditResponse,
  DebitRequest,
  DebitResponse,
  RollbackRequest,
  RollbackResponse,
  SessionValidateRequest,
  SessionValidateResponse,
  WalletProtocolError,
} from './schemas.js';
import type {
  BalanceResponseV11,
  CreditRequestV11,
  CreditResponseV11,
  DebitRequestV11,
  DebitResponseV11,
  RollbackRequestV11,
  RollbackResponseV11,
  SessionValidateResponseV11,
} from './schemas-v1-1.js';
import type { WalletSignedParts } from './signature.js';

/**
 * One valid example per request and per kind of answer. Exported: they document the contract,
 * feed the tests and can seed the simulated wallet. Every value is fictitious; the token is a
 * filler string, not a real session token.
 */

const ROUND_ID = 'r-000042';
const BET_ID = '3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11';
const PLAYER_ID = 'player-1001';

export const WALLET_API_EXAMPLES = {
  sessionValidate: {
    request: { token: 'example-session-token-not-a-real-one' } satisfies SessionValidateRequest,
    ok: { outcome: 'OK', playerId: PLAYER_ID, currency: 'XOF', limits: {} } satisfies SessionValidateResponse,
    refused: { outcome: 'REFUSED', code: 'SESSION_EXPIRED' } satisfies SessionValidateResponse,
  },
  balance: {
    request: { playerId: PLAYER_ID } satisfies BalanceRequest,
    ok: { outcome: 'OK', balance: 12_500 } satisfies BalanceResponse,
    refused: { outcome: 'REFUSED', code: 'PLAYER_NOT_FOUND' } satisfies BalanceResponse,
  },
  debit: {
    request: {
      txId: deriveTxId(BET_ID, 'DEBIT'),
      playerId: PLAYER_ID,
      roundId: ROUND_ID,
      betId: BET_ID,
      amount: 500,
    } satisfies DebitRequest,
    ok: { outcome: 'OK', txId: deriveTxId(BET_ID, 'DEBIT'), balance: 12_000 } satisfies DebitResponse,
    refused: { outcome: 'REFUSED', code: 'INSUFFICIENT_FUNDS' } satisfies DebitResponse,
  },
  credit: {
    request: {
      txId: deriveTxId(BET_ID, 'CREDIT'),
      playerId: PLAYER_ID,
      roundId: ROUND_ID,
      betId: BET_ID,
      amount: 1_185,
    } satisfies CreditRequest,
    ok: { outcome: 'OK', txId: deriveTxId(BET_ID, 'CREDIT'), balance: 13_185 } satisfies CreditResponse,
    refused: { outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' } satisfies CreditResponse,
  },
  rollback: {
    request: {
      txId: deriveTxId(BET_ID, 'ROLLBACK'),
      originalTxId: deriveTxId(BET_ID, 'DEBIT'),
      playerId: PLAYER_ID,
    } satisfies RollbackRequest,
    ok: {
      outcome: 'OK',
      txId: deriveTxId(BET_ID, 'ROLLBACK'),
      originalTxId: deriveTxId(BET_ID, 'DEBIT'),
      balance: 12_500,
    } satisfies RollbackResponse,
    refused: { outcome: 'REFUSED', code: 'DEBIT_ALREADY_CREDITED' } satisfies RollbackResponse,
  },
} as const;

/**
 * Contract 1.1 (WALLET-API.md §12): the examples of an operator in EUR, amounts in cents —
 * 12,34 € is `1234`, and its gain at 1.37x, rounded down to the cent, is `1690` (D-114) —, and
 * a debit of an operator in XOF, whose amounts are francs as in 1.0. Fictitious values.
 */
const BET_ID_EUR = '8a41d7c2-0f3e-4b9a-b6d2-5c7e9f1a2b34';
const PLAYER_ID_EUR = 'player-2002';

export const WALLET_API_EXAMPLES_V1_1 = {
  sessionValidate: {
    request: { token: 'example-session-token-not-a-real-one' } satisfies SessionValidateRequest,
    // `displayName` is optional (D-124): the nickname the operator gives its player.
    ok: { outcome: 'OK', playerId: PLAYER_ID_EUR, currency: 'EUR', limits: {}, displayName: 'Awa K.' } satisfies SessionValidateResponseV11,
    refused: { outcome: 'REFUSED', code: 'SESSION_EXPIRED' } satisfies SessionValidateResponseV11,
  },
  balance: {
    request: { playerId: PLAYER_ID_EUR } satisfies BalanceRequest,
    ok: { outcome: 'OK', balance: 500_000, currency: 'EUR' } satisfies BalanceResponseV11,
    refused: { outcome: 'REFUSED', code: 'PLAYER_NOT_FOUND' } satisfies BalanceResponseV11,
  },
  debit: {
    request: {
      txId: deriveTxId(BET_ID_EUR, 'DEBIT'),
      playerId: PLAYER_ID_EUR,
      roundId: ROUND_ID,
      betId: BET_ID_EUR,
      amount: 1_234,
      currency: 'EUR',
    } satisfies DebitRequestV11,
    ok: { outcome: 'OK', txId: deriveTxId(BET_ID_EUR, 'DEBIT'), balance: 498_766, currency: 'EUR' } satisfies DebitResponseV11,
    refused: { outcome: 'REFUSED', code: 'INSUFFICIENT_FUNDS' } satisfies DebitResponseV11,
  },
  credit: {
    request: {
      txId: deriveTxId(BET_ID_EUR, 'CREDIT'),
      playerId: PLAYER_ID_EUR,
      roundId: ROUND_ID,
      betId: BET_ID_EUR,
      amount: 1_690,
      currency: 'EUR',
    } satisfies CreditRequestV11,
    ok: { outcome: 'OK', txId: deriveTxId(BET_ID_EUR, 'CREDIT'), balance: 500_456, currency: 'EUR' } satisfies CreditResponseV11,
    refused: { outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' } satisfies CreditResponseV11,
  },
  rollback: {
    request: {
      txId: deriveTxId(BET_ID_EUR, 'ROLLBACK'),
      originalTxId: deriveTxId(BET_ID_EUR, 'DEBIT'),
      playerId: PLAYER_ID_EUR,
      currency: 'EUR',
    } satisfies RollbackRequestV11,
    ok: {
      outcome: 'OK',
      txId: deriveTxId(BET_ID_EUR, 'ROLLBACK'),
      originalTxId: deriveTxId(BET_ID_EUR, 'DEBIT'),
      balance: 500_000,
      currency: 'EUR',
    } satisfies RollbackResponseV11,
    refused: { outcome: 'REFUSED', code: 'DEBIT_ALREADY_CREDITED' } satisfies RollbackResponseV11,
  },
  /** The same debit as 1.0's example, for an operator in XOF: francs, and `currency`. */
  debitXof: {
    request: { ...WALLET_API_EXAMPLES.debit.request, currency: 'XOF' } satisfies DebitRequestV11,
    ok: { ...WALLET_API_EXAMPLES.debit.ok, currency: 'XOF' } satisfies DebitResponseV11,
  },
} as const;

export const WALLET_PROTOCOL_ERROR_EXAMPLE = {
  outcome: 'ERROR',
  code: 'INVALID_SIGNATURE',
} as const satisfies WalletProtocolError;

/**
 * Parts of the signature example of WALLET-API.md §7.5, for the `POST /debit` example above,
 * whose body is `JSON.stringify(WALLET_API_EXAMPLES.debit.request)` in UTF-8. There is no
 * secret here: a test key is generated by the tests and never stored.
 */
export const WALLET_SIGNATURE_EXAMPLE_PARTS = {
  keyId: 'game-crash-example',
  timestampMs: 1_795_000_000_000,
  nonce: 'q3J5kZ0mXv8sT1yB4nA7cw',
  method: 'POST',
  requestTarget: '/debit',
} as const satisfies Omit<WalletSignedParts, 'body'>;
