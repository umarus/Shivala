import type { Result } from '../../shared/validation.js';
import { parseProtocolMessage } from '../parse.js';
import type { ProtocolParseError } from '../parse.js';
import { CLIENT_MESSAGE_TYPES, SERVER_MESSAGE_TYPES } from './catalog.js';
import { clientMessageSchema, serverMessageSchema } from './messages.js';
import type { ClientMessage, ServerMessage } from './messages.js';

/** Validates a version 8 frame received by the gateway. Never throws. */
export function parseClientMessage(input: unknown): Result<ClientMessage, ProtocolParseError> {
  return parseProtocolMessage(clientMessageSchema, CLIENT_MESSAGE_TYPES, input);
}

/** Validates a version 8 frame received by the game client, or about to be sent by a service. Never throws. */
export function parseServerMessage(input: unknown): Result<ServerMessage, ProtocolParseError> {
  return parseProtocolMessage(serverMessageSchema, SERVER_MESSAGE_TYPES, input);
}
