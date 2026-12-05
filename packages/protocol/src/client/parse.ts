import type * as v from 'valibot';

import { OPAQUE_ID_PATTERN } from '../shared/primitives.js';
import type { RequestId } from '../shared/primitives.js';
import { validate } from '../shared/validation.js';
import type { Result, ValidationIssue } from '../shared/validation.js';
import { CLIENT_MESSAGE_TYPES, SERVER_MESSAGE_TYPES } from './catalog.js';
import { clientMessageSchema } from './client-messages.js';
import type { ClientMessage } from './client-messages.js';
import { serverMessageSchema } from './server-messages.js';
import type { ServerMessage } from './server-messages.js';

/**
 * Why a frame is not a message of the protocol.
 * - `INVALID_JSON`: the text is not JSON.
 * - `NOT_AN_OBJECT`: the JSON value is not an object with a string `type`.
 * - `UNKNOWN_TYPE`: `type` is not a message of this direction.
 * - `INVALID_FIELDS`: a field is missing, unknown or has a wrong value.
 */
export type ProtocolParseErrorReason = 'INVALID_JSON' | 'NOT_AN_OBJECT' | 'UNKNOWN_TYPE' | 'INVALID_FIELDS';

/** Typed error of `parseClientMessage` / `parseServerMessage`. */
export interface ProtocolParseError {
  /** Stable code to answer with (`error` message). */
  readonly code: 'INVALID_MESSAGE';
  readonly reason: ProtocolParseErrorReason;
  /** `type` of the faulty message when it is a known type of this direction, otherwise `null`. */
  readonly type: string | null;
  /** `requestId` of the faulty message when it is well formed, otherwise `null`. */
  readonly requestId: RequestId | null;
  /** Details, safe to log, never sent to a player. */
  readonly issues: readonly ValidationIssue[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function failure(
  reason: ProtocolParseErrorReason,
  type: string | null,
  requestId: RequestId | null,
  issues: readonly ValidationIssue[],
): { readonly ok: false; readonly error: ProtocolParseError } {
  return { ok: false, error: { code: 'INVALID_MESSAGE', reason, type, requestId, issues } };
}

/**
 * The parser of both versions of the protocol: decodes, checks `type` against the types of one
 * direction, then validates. Never throws. Used by `parseClientMessage`, `parseServerMessage`
 * and their version 8 equivalents (`protocolV8`).
 */
export function parseProtocolMessage<const TSchema extends v.GenericSchema>(
  schema: TSchema,
  knownTypes: readonly string[],
  input: unknown,
): Result<v.InferOutput<TSchema>, ProtocolParseError> {
  let decoded = input;
  if (typeof input === 'string') {
    try {
      decoded = JSON.parse(input);
    } catch {
      return failure('INVALID_JSON', null, null, [{ path: '', message: 'not valid JSON' }]);
    }
  }
  if (!isRecord(decoded) || typeof decoded['type'] !== 'string') {
    return failure('NOT_AN_OBJECT', null, null, [{ path: '', message: 'expected an object with a string "type"' }]);
  }
  const type = decoded['type'];
  const rawRequestId = decoded['requestId'];
  const requestId = typeof rawRequestId === 'string' && OPAQUE_ID_PATTERN.test(rawRequestId) ? rawRequestId : null;
  if (!knownTypes.includes(type)) {
    return failure('UNKNOWN_TYPE', null, requestId, [{ path: 'type', message: 'unknown message type' }]);
  }
  const result = validate(schema, decoded);
  if (!result.ok) {
    return failure('INVALID_FIELDS', type, requestId, result.error);
  }
  return result;
}

/**
 * Validates a frame received by the gateway. `input` is the text of the frame, or a value
 * already decoded from JSON. Never throws.
 */
export function parseClientMessage(input: unknown): Result<ClientMessage, ProtocolParseError> {
  return parseProtocolMessage(clientMessageSchema, CLIENT_MESSAGE_TYPES, input);
}

/**
 * Validates a frame received by the game client (or a message about to be sent by a service).
 * `input` is the text of the frame, or a value already decoded from JSON. Never throws.
 */
export function parseServerMessage(input: unknown): Result<ServerMessage, ProtocolParseError> {
  return parseProtocolMessage(serverMessageSchema, SERVER_MESSAGE_TYPES, input);
}
