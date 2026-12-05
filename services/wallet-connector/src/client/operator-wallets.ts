import { timingSafeEqual } from 'node:crypto';

import { CURRENCIES, OPERATOR_ID_PATTERN, isDevelopmentEnvironment, isDevelopmentSecret } from '@shivala/protocol';
import type { OperatorCurrency, OperatorId } from '@shivala/protocol';

import { WALLET_CALLS_V1_1, buildBalancePath } from '../contract/api.js';
import type { WalletCallName } from '../contract/api.js';
import type { WalletCallResult } from '../contract/client.js';
import { readWalletResponseV11 } from '../contract/response.js';
import type { WalletRequestOfV11, WalletResponseOfV11 } from '../contract/response.js';
import type {
  BalanceRequestV11,
  BalanceResponseV11,
  CreditRequestV11,
  CreditResponseV11,
  DebitRequestV11,
  DebitResponseV11,
  RollbackRequestV11,
  RollbackResponseV11,
  SessionValidateRequestV11,
  SessionValidateResponseV11,
} from '../contract/schemas-v1-1.js';
import { WALLET_KEY_ID_PATTERN, WALLET_SIGNATURE_MIN_SECRET_BYTES } from '../contract/signature.js';
import { SIMULATOR_DEV_OPERATOR_WALLET_KEYS } from '../dev-wallet-key.js';
import { WalletClientConfigError, WalletHttpTransport, checkedWalletRequest } from './http-wallet-client.js';
import type { HttpWalletClientOptions } from './http-wallet-client.js';
import { createWalletCallRecorder } from './observer.js';
import type { WalletCallMeasures, WalletCallRecorder, WalletCallReport } from './observer.js';

/**
 * THE WALLETS OF THE OPERATORS (J6-M2; D-101, D-105, D-111, D-114): one signed client per
 * operator — its URL, its key, its timeouts, its measures — chosen by `operatorId`, speaking
 * contract 1.1 (amounts in minor units of the operator's currency, `currency` in every
 * movement and echoed by every answer).
 *
 * What it guarantees to its caller:
 * - NO CALL WITHOUT AN OPERATOR: every call names one; an operator the connector does not hold
 *   (unknown, inactive) is refused before anything is sent (`WalletOperatorUnknownError`);
 * - a movement goes to the URL of ITS operator, signed with THAT operator's key, never another;
 * - a movement in another currency than its operator's is refused before anything is sent;
 * - an answer of another operator's wallet is unreadable: its `txId` or its `currency` is not
 *   the one of the request (`ECHO_MISMATCH`), never a success;
 * - a session whose wallet answers another currency than the operator's is refused
 *   (`CURRENCY_MISMATCH`, the refusal of the launcher, D-111);
 * - the clients share nothing: their own connections, timeouts and journals; a wallet that
 *   does not answer delays the calls of its own operator only;
 * - outside development, it refuses to start when an active operator has no key, or shares a
 *   key identifier or a secret with another operator.
 */

/** The configuration of the wallet of one operator. The secret comes from the vault, never from the repository. */
export interface OperatorWalletConfig {
  readonly operatorId: OperatorId;
  /** The currency of the operator, fixed at its creation (D-114). */
  readonly currency: OperatorCurrency;
  /** An inactive operator (draft, closed) gets no client: a call for it is refused. */
  readonly active: boolean;
  readonly baseUrl: string;
  /** `X-Game-Key-Id` of the calls to this operator's wallet; `null` when not configured. */
  readonly keyId: string | null;
  /** At least 32 bytes; `null` when not configured. */
  readonly secret: Uint8Array | null;
  readonly timeoutsMs?: HttpWalletClientOptions['timeoutsMs'];
  readonly allowInsecureHttp?: boolean;
  readonly maxSockets?: number;
}

/** A report of `WalletCallReport`, with the operator whose wallet was called. */
export interface OperatorWalletCallReport extends WalletCallReport {
  readonly operatorId: OperatorId;
}

/** Port of the journal, the measures and the alerts of the caller, per operator. Must not throw. */
export interface OperatorWalletObserver {
  onCall(report: OperatorWalletCallReport): void;
}

/** Why the configuration of the wallets is refused. Names an operator and a reason, never a secret. */
export class OperatorWalletsConfigError extends Error {
  override readonly name = 'OperatorWalletsConfigError';
}

/** A call for an operator the connector does not hold: nothing was sent. */
export class WalletOperatorUnknownError extends Error {
  override readonly name = 'WalletOperatorUnknownError';
  readonly operatorId: string;

  constructor(operatorId: string) {
    super('wallet: no active wallet for this operator; nothing was sent');
    this.operatorId = operatorId;
  }
}

/** A movement in another currency than its operator's: a defect of the caller, nothing was sent. */
export class WalletCurrencyError extends Error {
  override readonly name = 'WalletCurrencyError';
}

/** The answer of `validateSession` when the wallet named another currency than the operator's. */
export interface WalletSessionCurrencyMismatch {
  readonly outcome: 'CURRENCY_MISMATCH';
  readonly expected: OperatorCurrency;
  readonly received: OperatorCurrency;
}

/** The wallet of one operator, contract 1.1. */
export class OperatorWalletClient {
  readonly operatorId: OperatorId;
  readonly currency: OperatorCurrency;
  readonly keyId: string;
  readonly #transport: WalletHttpTransport;

  constructor(config: OperatorWalletConfig & { readonly keyId: string; readonly secret: Uint8Array }, observer: OperatorWalletObserver) {
    this.operatorId = config.operatorId;
    this.currency = config.currency;
    this.keyId = config.keyId;
    const operatorId = config.operatorId;
    this.#transport = new WalletHttpTransport({
      baseUrl: config.baseUrl,
      keyId: config.keyId,
      secret: config.secret,
      observer: {
        onCall(report) {
          observer.onCall({ ...report, operatorId });
        },
      },
      ...(config.timeoutsMs === undefined ? {} : { timeoutsMs: config.timeoutsMs }),
      ...(config.allowInsecureHttp === undefined ? {} : { allowInsecureHttp: config.allowInsecureHttp }),
      ...(config.maxSockets === undefined ? {} : { maxSockets: config.maxSockets }),
    });
  }

  /** `POST /session/validate`: the player and the currency of the token. Another currency than the operator's is refused. */
  async validateSession(request: SessionValidateRequestV11): Promise<WalletCallResult<SessionValidateResponseV11> | WalletSessionCurrencyMismatch> {
    const valid = checkedWalletRequest('sessionValidate', WALLET_CALLS_V1_1.sessionValidate.requestSchema, request);
    const result = await this.#send('sessionValidate', valid, WALLET_CALLS_V1_1.sessionValidate.path, null);
    if (result.outcome === 'OK' && result.currency !== this.currency) {
      return { outcome: 'CURRENCY_MISMATCH', expected: this.currency, received: result.currency };
    }
    return result;
  }

  /** `GET /balance`. Display only. */
  async getBalance(request: BalanceRequestV11): Promise<WalletCallResult<BalanceResponseV11> | WalletSessionCurrencyMismatch> {
    const valid = checkedWalletRequest('balance', WALLET_CALLS_V1_1.balance.requestSchema, request);
    const result = await this.#send('balance', valid, buildBalancePath(valid.playerId), null);
    if (result.outcome === 'OK' && result.currency !== this.currency) {
      return { outcome: 'CURRENCY_MISMATCH', expected: this.currency, received: result.currency };
    }
    return result;
  }

  async debit(request: DebitRequestV11): Promise<WalletCallResult<DebitResponseV11>> {
    const valid = this.#inCurrency('debit', checkedWalletRequest('debit', WALLET_CALLS_V1_1.debit.requestSchema, request));
    return this.#send('debit', valid, WALLET_CALLS_V1_1.debit.path, valid.txId);
  }

  async credit(request: CreditRequestV11): Promise<WalletCallResult<CreditResponseV11>> {
    const valid = this.#inCurrency('credit', checkedWalletRequest('credit', WALLET_CALLS_V1_1.credit.requestSchema, request));
    return this.#send('credit', valid, WALLET_CALLS_V1_1.credit.path, valid.txId);
  }

  async rollback(request: RollbackRequestV11): Promise<WalletCallResult<RollbackResponseV11>> {
    const valid = this.#inCurrency('rollback', checkedWalletRequest('rollback', WALLET_CALLS_V1_1.rollback.requestSchema, request));
    return this.#send('rollback', valid, WALLET_CALLS_V1_1.rollback.path, valid.txId);
  }

  close(): void {
    this.#transport.close();
  }

  #inCurrency<TRequest extends { readonly currency: OperatorCurrency }>(call: WalletCallName, request: TRequest): TRequest {
    if (request.currency !== this.currency) {
      throw new WalletCurrencyError(`wallet ${call}: operator ${this.operatorId} plays in ${this.currency}, the movement is in ${request.currency}; nothing was sent (D-114)`);
    }
    return request;
  }

  #send<TName extends WalletCallName>(name: TName, request: WalletRequestOfV11<TName>, path: string, txId: string | null): Promise<WalletCallResult<WalletResponseOfV11<TName>>> {
    return this.#transport.call(name, request, path, txId, (status, body) => readWalletResponseV11(name, request, status, body));
  }
}

/** The wallets of every active operator, chosen by `operatorId`. */
export interface OperatorWallets {
  /** Operators that have a client, in the order of the configuration. */
  readonly operatorIds: readonly OperatorId[];
  /** The wallet of an operator; throws `WalletOperatorUnknownError` (nothing sent) when it has none. */
  of(operatorId: string): OperatorWalletClient;
  validateSession(operatorId: string, request: SessionValidateRequestV11): ReturnType<OperatorWalletClient['validateSession']>;
  getBalance(operatorId: string, request: BalanceRequestV11): ReturnType<OperatorWalletClient['getBalance']>;
  debit(operatorId: string, request: DebitRequestV11): Promise<WalletCallResult<DebitResponseV11>>;
  credit(operatorId: string, request: CreditRequestV11): Promise<WalletCallResult<CreditResponseV11>>;
  rollback(operatorId: string, request: RollbackRequestV11): Promise<WalletCallResult<RollbackResponseV11>>;
  close(): void;
}

export interface CreateOperatorWalletsOptions {
  readonly operators: readonly OperatorWalletConfig[];
  readonly observer: OperatorWalletObserver;
  /** Environment read for `NODE_ENV` (the start checks); defaults to the environment of the process. */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.byteLength === b.byteLength && timingSafeEqual(a, b);

/**
 * Every reason why these wallets must not start, in the order of the configuration; empty
 * when they may. Never quotes a secret. Outside development: an active operator without key,
 * a key identifier or a secret shared between two operators, a development secret.
 */
export function listOperatorWalletsRefusals(operators: readonly OperatorWalletConfig[], env: Readonly<Record<string, string | undefined>>): readonly string[] {
  const refusals: string[] = [];
  const development = isDevelopmentEnvironment(env);
  const seen = new Set<string>();
  const active = operators.filter((operator) => operator.active);
  for (const operator of operators) {
    if (!OPERATOR_ID_PATTERN.test(operator.operatorId)) refusals.push(`an operator identifier is malformed`);
    else if (seen.has(operator.operatorId)) refusals.push(`${operator.operatorId}: configured twice`);
    seen.add(operator.operatorId);
    if (!(CURRENCIES as readonly string[]).includes(operator.currency)) refusals.push(`${operator.operatorId}: unknown currency`);
  }
  for (const operator of active) {
    if (operator.keyId === null || operator.secret === null) {
      refusals.push(`${operator.operatorId}: active without its wallet key`);
      continue;
    }
    if (!WALLET_KEY_ID_PATTERN.test(operator.keyId)) refusals.push(`${operator.operatorId}: malformed key identifier`);
    if (operator.secret.byteLength < WALLET_SIGNATURE_MIN_SECRET_BYTES) refusals.push(`${operator.operatorId}: secret shorter than ${String(WALLET_SIGNATURE_MIN_SECRET_BYTES)} bytes`);
    if (!development && isDevelopmentSecret(operator.secret)) refusals.push(`${operator.operatorId}: a development secret outside development`);
  }
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const a = active[i];
      const b = active[j];
      if (a === undefined || b === undefined || a.keyId === null || b.keyId === null || a.secret === null || b.secret === null) continue;
      if (a.keyId === b.keyId) refusals.push(`${a.operatorId} and ${b.operatorId}: one key identifier for two operators`);
      if (!development && sameBytes(a.secret, b.secret)) refusals.push(`${a.operatorId} and ${b.operatorId}: one secret for two operators`);
    }
  }
  return refusals;
}

/**
 * The wallets of the active operators. Throws `OperatorWalletsConfigError` naming every
 * refusal of `listOperatorWalletsRefusals` before any client is built.
 */
export function createOperatorWallets(options: CreateOperatorWalletsOptions): OperatorWallets {
  const env = options.env ?? process.env;
  const refusals = listOperatorWalletsRefusals(options.operators, env);
  if (refusals.length > 0) {
    throw new OperatorWalletsConfigError(`the wallets of the operators refuse to start: ${refusals.join('; ')}`);
  }
  const clients = new Map<string, OperatorWalletClient>();
  try {
    for (const operator of options.operators) {
      if (!operator.active || operator.keyId === null || operator.secret === null) continue;
      clients.set(operator.operatorId, new OperatorWalletClient({ ...operator, keyId: operator.keyId, secret: operator.secret }, options.observer));
    }
  } catch (error) {
    for (const client of clients.values()) client.close();
    if (error instanceof WalletClientConfigError) throw new OperatorWalletsConfigError(`the wallets of the operators refuse to start: ${error.message}`);
    throw error;
  }
  const of = (operatorId: string): OperatorWalletClient => {
    const client = clients.get(operatorId);
    if (client === undefined) throw new WalletOperatorUnknownError(operatorId);
    return client;
  };
  return {
    operatorIds: [...clients.keys()],
    of,
    // Asynchronous, so that an unknown operator is a rejected call like any other refusal before sending.
    validateSession: async (operatorId, request) => of(operatorId).validateSession(request),
    getBalance: async (operatorId, request) => of(operatorId).getBalance(request),
    debit: async (operatorId, request) => of(operatorId).debit(request),
    credit: async (operatorId, request) => of(operatorId).credit(request),
    rollback: async (operatorId, request) => of(operatorId).rollback(request),
    close() {
      for (const client of clients.values()) client.close();
    },
  };
}

// ---------------------------------------------------------------------------
// Configuration from the environment
// ---------------------------------------------------------------------------

/** `demo-xof` -> `DEMO_XOF`: the part of the variable names that names an operator. */
export function operatorEnvName(operatorId: string): string {
  return operatorId.toUpperCase().replace(/-/g, '_');
}

/**
 * The wallets of the operators, read from the environment:
 * - `WALLET_OPERATORS`: the active operators, separated by commas (`demo-xof,demo-eur`);
 * - for each, `WALLET_<OP>_CURRENCY`, `WALLET_<OP>_BASE_URL`, `WALLET_<OP>_KEY_ID`,
 *   `WALLET_<OP>_HMAC_KEY` (`<OP>`: `operatorEnvName`).
 * In development, a demonstration operator (`demo-xof`, `demo-eur`) without key takes its
 * PUBLISHED development key (`SIMULATOR_DEV_OPERATOR_WALLET_KEYS`); nowhere else is a key
 * defaulted. The checks of `listOperatorWalletsRefusals` apply to the result.
 */
export function readOperatorWalletConfigs(env: Readonly<Record<string, string | undefined>>): readonly OperatorWalletConfig[] {
  const present = (name: string): string | null => (env[name] === undefined || env[name] === '' ? null : (env[name] ?? null));
  const list = present('WALLET_OPERATORS');
  if (list === null) throw new OperatorWalletsConfigError('WALLET_OPERATORS is not set: name the active operators, separated by commas');
  const development = isDevelopmentEnvironment(env);
  return list.split(',').map((raw) => {
    const operatorId = raw.trim();
    if (!OPERATOR_ID_PATTERN.test(operatorId)) throw new OperatorWalletsConfigError('WALLET_OPERATORS: an operator identifier is malformed');
    const name = operatorEnvName(operatorId);
    const currency = present(`WALLET_${name}_CURRENCY`);
    if (currency === null || !(CURRENCIES as readonly string[]).includes(currency)) {
      throw new OperatorWalletsConfigError(`WALLET_${name}_CURRENCY must be one of ${CURRENCIES.join(', ')}`);
    }
    const baseUrl = present(`WALLET_${name}_BASE_URL`);
    if (baseUrl === null) throw new OperatorWalletsConfigError(`WALLET_${name}_BASE_URL is not set`);
    const devKey = development ? SIMULATOR_DEV_OPERATOR_WALLET_KEYS[operatorId as keyof typeof SIMULATOR_DEV_OPERATOR_WALLET_KEYS] : undefined;
    const keyId = present(`WALLET_${name}_KEY_ID`) ?? devKey?.keyId ?? null;
    const secretText = present(`WALLET_${name}_HMAC_KEY`) ?? devKey?.secret ?? null;
    return {
      operatorId,
      currency: currency as OperatorCurrency,
      active: true,
      baseUrl,
      keyId,
      secret: secretText === null ? null : new TextEncoder().encode(secretText),
      allowInsecureHttp: development,
    };
  });
}

// ---------------------------------------------------------------------------
// Measures per operator
// ---------------------------------------------------------------------------

export interface OperatorWalletCallRecorder extends OperatorWalletObserver {
  /** The measures of `createWalletCallRecorder`, one set per operator. */
  measures(): Readonly<Record<string, WalletCallMeasures>>;
  reports(): readonly OperatorWalletCallReport[];
}

/** In-memory counters per operator: the measures of one wallet never mix with another's. */
export function createOperatorWalletCallRecorder(maxReports = 1_000): OperatorWalletCallRecorder {
  const byOperator = new Map<string, WalletCallRecorder>();
  const reports: OperatorWalletCallReport[] = [];
  return {
    onCall(report) {
      const recorder = byOperator.get(report.operatorId) ?? createWalletCallRecorder(maxReports);
      byOperator.set(report.operatorId, recorder);
      recorder.onCall(report);
      reports.push(report);
      if (reports.length > maxReports) reports.shift();
    },
    measures: () => Object.fromEntries([...byOperator].map(([operatorId, recorder]) => [operatorId, recorder.measures()])),
    reports: () => [...reports],
  };
}

