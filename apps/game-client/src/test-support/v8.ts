import { CURRENCY_EXPONENTS, TEST_OPERATOR_GAME_CONFIGS, toOperatorPublicConfig } from '@shivala/protocol';
import type { ServerMessage as ServerMessageV7, StateSyncMessage as StateSyncMessageV7 } from '@shivala/protocol';

import { GAME_STATE_OPEN } from '../net/protocol.js';
import type { PlayState, ServerMessage, StateSyncMessage } from '../net/protocol.js';

/**
 * Tests only: the version 7 examples of the protocol, as a server of version 8 says them
 * (PROTOCOL §9.1) — the limits leave `publicConfig` for `state.sync.operatorConfig`, the feed
 * carries its currency. Amounts are unchanged: in XOF a minor unit is a franc.
 */

export type TestOperator = keyof typeof TEST_OPERATOR_GAME_CONFIGS;

function roomConfig(config: { readonly growthRatePerMs: number }): { growthRatePerMs: number } {
  return { growthRatePerMs: config.growthRatePerMs };
}

/** A `state.sync` of version 7 as version 8 says it, for a player of `operator`. */
export function syncV8(sync: StateSyncMessageV7, operator: TestOperator = 'demo-xof', gameState: PlayState = GAME_STATE_OPEN): StateSyncMessage {
  const config = toOperatorPublicConfig(TEST_OPERATOR_GAME_CONFIGS[operator]);
  const round = sync.round === null ? null : { ...sync.round, publicConfig: roomConfig(sync.round.publicConfig) };
  return {
    ...sync,
    protocolVersion: 8,
    round,
    currency: config.currency,
    currencyExponent: CURRENCY_EXPONENTS[config.currency],
    operatorConfig: config,
    gameState,
  };
}

/** Any version 7 server message as version 8 says it (XOF). */
export function toV8(message: ServerMessageV7): ServerMessage {
  switch (message.type) {
    case 'state.sync':
      return syncV8(message);
    case 'round.betting':
      return { ...message, publicConfig: roomConfig(message.publicConfig) };
    case 'feed.bet':
    case 'feed.cashout':
      return { ...message, currency: 'XOF' };
    default:
      return message;
  }
}
