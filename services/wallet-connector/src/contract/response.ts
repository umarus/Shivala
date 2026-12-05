import * as v from 'valibot';

import { WALLET_CALLS, WALLET_CALLS_V1_1 } from './api.js';
import type { WalletCallName } from './api.js';
import type { WalletCallResult } from './client.js';
import { WALLET_PROTOCOL_ERROR_HTTP_STATUS } from './codes.js';
import { listIgnoredResponseFields, walletProtocolErrorSchema } from './schemas.js';

/**
 * Reading of a wallet answer: the ONLY way an HTTP status and a body become the outcome of a
 * call (D-049, gap EC-31). The signed HTTP client of milestone 2 calls it for every answer.
 *
 * - HTTP 200: the body must match the response schema of the call. Unknown fields are ignored
 *   and named; a missing or mistyped field, an unknown `outcome` or an unknown code make the
 *   answer unreadable.
 * - An `OK` answer must echo the identifiers of the request (`txId`, and `originalTxId` for a
 *   rollback). An answer that names another movement is a crossed or forged answer: it is
 *   unreadable, never a success.
 * - HTTP 400, 401, 409: a rejected request (`outcome: 'ERROR'`), when the body says so.
 * - Any other status: unknown outcome.
 *
 * An unreadable answer is an UNKNOWN outcome, never a success nor a failure. Unlike a timeout,
 * a replay will not cure it: on a money call answered with a 200, the alert is immediate.
 */

export const WALLET_INVALID_RESPONSE_CAUSES = [
  /** The body is not JSON. */
  'NOT_JSON',
  /** The body is JSON and does not match the schema expected for this HTTP status. */
  'SCHEMA_MISMATCH',
  /** An `OK` answer whose `txId` or `originalTxId` (and, contract 1.1, `currency`) is not the one of the request. */
  'ECHO_MISMATCH',
  /**
   * A rejected request whose code does not go with its HTTP status (`TX_ID_CONFLICT` under a
   * 401, `REPLAYED_REQUEST` under a 409…): the answer contradicts itself (EC-50 (c), D-067).
   */
  'STATUS_CODE_MISMATCH',
] as const;
export type WalletInvalidResponseCause = (typeof WALLET_INVALID_RESPONSE_CAUSES)[number];

/** Identifiers an `OK` answer repeats from its request, when its schema has them. */
export const WALLET_ECHOED_FIELDS = ['txId', 'originalTxId'] as const;

/**
 * Contract 1.1 (multi-operator): the identifiers, and the currency of the movement. An answer in
 * another currency belongs to another operator's movement, or to none. `session/validate` and
 * `balance` carry no currency in their request: nothing to echo there.
 */
export const WALLET_ECHOED_FIELDS_V1_1 = ['txId', 'originalTxId', 'currency'] as const;

export type WalletRequestOf<TName extends WalletCallName> = v.InferOutput<(typeof WALLET_CALLS)[TName]['requestSchema']>;
export type WalletResponseOf<TName extends WalletCallName> = v.InferOutput<(typeof WALLET_CALLS)[TName]['responseSchema']>;

export interface WalletResponseReading<TResponse> {
  /** `OK`, `REFUSED`, `ERROR`, or `UNKNOWN` with reason `HTTP_ERROR` or `INVALID_RESPONSE`. */
  readonly result: WalletCallResult<TResponse>;
  /** Why the answer is unreadable; `null` unless the reason is `INVALID_RESPONSE`. */
  readonly invalidResponseCause: WalletInvalidResponseCause | null;
  /** Names (never values) of the unknown fields that were ignored: to log and to count. */
  readonly ignoredFields: readonly string[];
  /**
   * `true` for an unreadable 200 answer to a money call (D-049, point 4): alert at the first
   * occurrence, without waiting for the credit alert delay. The caller still replays.
   */
  readonly immediateAlert: boolean;
}

type JsonObject = Readonly<Record<string, unknown>>;

const PROTOCOL_ERROR_STATUSES: ReadonlySet<number> = new Set(Object.values(WALLET_PROTOCOL_ERROR_HTTP_STATUS));

const parseJson = (text: string): { readonly ok: true; readonly value: unknown } | { readonly ok: false } => {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
};

/** The calls of one version of the contract: what `read` needs of each. */
type WalletCallsTable = Readonly<Record<WalletCallName, { readonly idempotentByTxId: boolean; readonly responseSchema: v.GenericSchema }>>;

const read = (
  calls: WalletCallsTable,
  echoed: readonly string[],
  name: WalletCallName,
  request: JsonObject,
  httpStatus: number,
  bodyText: string,
): WalletResponseReading<JsonObject> => {
  const call = calls[name];
  const unreadable = (cause: WalletInvalidResponseCause): WalletResponseReading<JsonObject> => ({
    result: { outcome: 'UNKNOWN', reason: 'INVALID_RESPONSE' },
    invalidResponseCause: cause,
    ignoredFields: [],
    immediateAlert: call.idempotentByTxId && httpStatus === 200,
  });

  const isProtocolError = PROTOCOL_ERROR_STATUSES.has(httpStatus);
  if (httpStatus !== 200 && !isProtocolError) {
    return { result: { outcome: 'UNKNOWN', reason: 'HTTP_ERROR' }, invalidResponseCause: null, ignoredFields: [], immediateAlert: false };
  }

  const json = parseJson(bodyText);
  if (!json.ok) {
    return unreadable('NOT_JSON');
  }

  if (isProtocolError) {
    const parsed = v.safeParse(walletProtocolErrorSchema, json.value);
    if (!parsed.success) {
      return unreadable('SCHEMA_MISMATCH');
    }
    // EC-50 (c): the code of a rejection is cross-checked with its HTTP status. An answer that
    // contradicts itself tells nothing: unknown outcome, never a known rejection.
    if (WALLET_PROTOCOL_ERROR_HTTP_STATUS[parsed.output.code] !== httpStatus) {
      return unreadable('STATUS_CODE_MISMATCH');
    }
    return {
      result: parsed.output,
      invalidResponseCause: null,
      ignoredFields: listIgnoredResponseFields(json.value, parsed.output),
      immediateAlert: false,
    };
  }

  const schema = call.responseSchema as v.GenericSchema<unknown, JsonObject>;
  const parsed = v.safeParse(schema, json.value);
  if (!parsed.success) {
    return unreadable('SCHEMA_MISMATCH');
  }
  const response = parsed.output;
  if (response['outcome'] === 'OK') {
    for (const field of echoed) {
      if (Object.hasOwn(response, field) && Object.hasOwn(request, field) && response[field] !== request[field]) {
        return unreadable('ECHO_MISMATCH');
      }
    }
  }
  return {
    result: response,
    invalidResponseCause: null,
    ignoredFields: listIgnoredResponseFields(json.value, response),
    immediateAlert: false,
  };
};

/**
 * Turns the HTTP status and the body text of a wallet answer into the outcome of the call.
 * Never throws. `request` is the request that was sent: the answer is checked against it.
 */
export function readWalletResponse<TName extends WalletCallName>(
  name: TName,
  request: WalletRequestOf<TName>,
  httpStatus: number,
  bodyText: string,
): WalletResponseReading<WalletResponseOf<TName>> {
  return read(WALLET_CALLS, WALLET_ECHOED_FIELDS, name, request as JsonObject, httpStatus, bodyText) as WalletResponseReading<WalletResponseOf<TName>>;
}

export type WalletRequestOfV11<TName extends WalletCallName> = v.InferOutput<(typeof WALLET_CALLS_V1_1)[TName]['requestSchema']>;
export type WalletResponseOfV11<TName extends WalletCallName> = v.InferOutput<(typeof WALLET_CALLS_V1_1)[TName]['responseSchema']>;

/** `readWalletResponse` for contract 1.1 (multi-operator): same rules, `currency` echoed too. */
export function readWalletResponseV11<TName extends WalletCallName>(
  name: TName,
  request: WalletRequestOfV11<TName>,
  httpStatus: number,
  bodyText: string,
): WalletResponseReading<WalletResponseOfV11<TName>> {
  return read(WALLET_CALLS_V1_1, WALLET_ECHOED_FIELDS_V1_1, name, request as JsonObject, httpStatus, bodyText) as WalletResponseReading<WalletResponseOfV11<TName>>;
}
