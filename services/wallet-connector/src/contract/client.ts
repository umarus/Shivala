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

/**
 * Why the outcome of a call is unknown.
 * - `TIMEOUT`: no complete answer before the timeout of the call.
 * - `NETWORK_ERROR`: connection refused, reset or cut.
 * - `HTTP_ERROR`: any HTTP status other than 200, 400, 401 and 409 (5xx, 429, redirect…).
 * - `INVALID_RESPONSE`: a body that is not JSON, that does not match the schema of the call
 *   (missing or mistyped field, unknown `outcome`, unknown code), or an `OK` answer that does
 *   not echo the `txId` of the request. An unknown extra field is NOT a defect (D-049).
 *   A replay will not cure it: on a money call, alert at once (`readWalletResponse`).
 */
export const WALLET_UNKNOWN_REASONS = ['TIMEOUT', 'NETWORK_ERROR', 'HTTP_ERROR', 'INVALID_RESPONSE'] as const;
export type WalletUnknownReason = (typeof WALLET_UNKNOWN_REASONS)[number];

/**
 * The call got no usable answer: NEITHER A SUCCESS NOR A FAILURE (CONVENTIONS §7). The
 * movement may or may not have been applied by the wallet. The caller replays the same
 * request, with the same `txId`, until it gets a known outcome; it never guesses.
 */
export interface WalletUnknownOutcome {
  readonly outcome: 'UNKNOWN';
  readonly reason: WalletUnknownReason;
}

/**
 * Outcome of a wallet call, discriminated on `outcome`:
 * - `OK`: done (or already done: replay of the first answer);
 * - `REFUSED`: final business refusal, with a stable code;
 * - `ERROR`: the wallet rejected the request itself (invalid, badly signed, `txId` conflict).
 *   It is a defect on our side: alert, do not replay as is. A rejection does NOT prove that
 *   nothing was done (D-067): `REPLAYED_REQUEST` says a first copy of the request was received.
 *   For a debit the caller handles it as an unknown outcome (`ROLLBACK_DUTY_BY_DEBIT_OUTCOME`);
 * - `UNKNOWN`: see `WalletUnknownOutcome`.
 */
export type WalletCallResult<TResponse> = TResponse | WalletProtocolError | WalletUnknownOutcome;

/**
 * What the bets service and the gateway use to talk to the wallet (SPEC §6). Implemented in
 * milestone 2 by the signed HTTP client and exercised against the simulated wallet.
 *
 * Rules every implementation follows:
 * - no method throws for an expected situation: refusals, protocol errors, timeouts and
 *   network failures are returned values;
 * - every call has a timeout (`WALLET_CALL_TIMEOUTS_MS`);
 * - every answer goes through `readWalletResponse`, and through nothing else: it ignores
 *   unknown fields, refuses an `OK` that names another `txId` than the request (unknown
 *   outcome, immediate alert) and tells which unreadable answers must raise an alert at once;
 * - the client never retries a money call by itself with another `txId`, and never turns an
 *   `UNKNOWN` into a success or a failure: the replay policy belongs to the caller.
 */
export interface WalletClient {
  /** `POST /session/validate`. Called by the gateway at each connection. */
  validateSession(request: SessionValidateRequest): Promise<WalletCallResult<SessionValidateResponse>>;
  /** `GET /balance`. Display only: never used to decide whether a bet is accepted. */
  getBalance(request: BalanceRequest): Promise<WalletCallResult<BalanceResponse>>;
  /** `POST /debit`. A bet is accepted only after an `OK` answer. */
  debit(request: DebitRequest): Promise<WalletCallResult<DebitResponse>>;
  /** `POST /credit`. Replayed until `OK` (persistent queue, alert after a few minutes). */
  credit(request: CreditRequest): Promise<WalletCallResult<CreditResponse>>;
  /** `POST /rollback`. Cancels a debit: bet cancelled, or round voided. */
  rollback(request: RollbackRequest): Promise<WalletCallResult<RollbackResponse>>;
}

/** `true` when the call is settled; `false` when it must be replayed with the same identifier. */
export function isKnownOutcome<TResponse extends { readonly outcome: string }>(
  result: WalletCallResult<TResponse>,
): result is Exclude<WalletCallResult<TResponse>, WalletUnknownOutcome> {
  return result.outcome !== 'UNKNOWN';
}
