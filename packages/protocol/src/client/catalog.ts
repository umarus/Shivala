import type * as v from 'valibot';

import {
  betCancelMessageSchema,
  betCashoutMessageSchema,
  betPlaceMessageSchema,
  parametersRequestMessageSchema,
  sessionOpenMessageSchema,
  stateRequestMessageSchema,
  voidedRequestMessageSchema,
} from './client-messages.js';
import {
  balanceUpdatedMessageSchema,
  betAcceptedMessageSchema,
  betCancelRejectedMessageSchema,
  betCancelledMessageSchema,
  betCashedMessageSchema,
  betCashoutRejectedMessageSchema,
  betRejectedMessageSchema,
  errorMessageSchema,
  feedBetMessageSchema,
  feedCashoutMessageSchema,
  historyRoundsMessageSchema,
  parametersAnnouncedMessageSchema,
  parametersScheduleMessageSchema,
  roundBettingMessageSchema,
  roundCrashedMessageSchema,
  roundStartedMessageSchema,
  roundVoidedMessageSchema,
  sessionReplacedMessageSchema,
  stateSyncMessageSchema,
  syncHeartbeatMessageSchema,
  voidedRoundsMessageSchema,
} from './server-messages.js';
import type { ClientMessageType } from './client-messages.js';
import type { ServerMessageType } from './server-messages.js';

export interface ClientMessageDescriptor {
  readonly type: ClientMessageType;
  readonly schema: v.GenericSchema;
  /** `true` when the message is listed in SPEC §5; `false` for an addition (PROTOCOL.md §6). */
  readonly inSpec: boolean;
  /**
   * `true` when the request moves money: it carries an idempotency key (SPEC §1; `bet.cancel`:
   * the bet itself, D-062). `false` for a request that only reads.
   */
  readonly movesMoney: boolean;
}

/** Every client -> server message, as data. */
export const CLIENT_MESSAGE_CATALOG = [
  { type: 'bet.place', schema: betPlaceMessageSchema, inSpec: true, movesMoney: true },
  { type: 'bet.cancel', schema: betCancelMessageSchema, inSpec: true, movesMoney: true },
  { type: 'bet.cashout', schema: betCashoutMessageSchema, inSpec: true, movesMoney: true },
  { type: 'state.request', schema: stateRequestMessageSchema, inSpec: false, movesMoney: false },
  { type: 'parameters.request', schema: parametersRequestMessageSchema, inSpec: false, movesMoney: false },
  { type: 'voided.request', schema: voidedRequestMessageSchema, inSpec: false, movesMoney: false },
  { type: 'session.open', schema: sessionOpenMessageSchema, inSpec: false, movesMoney: false },
] as const satisfies readonly ClientMessageDescriptor[];

export interface ServerMessageDescriptor {
  readonly type: ServerMessageType;
  readonly schema: v.GenericSchema;
  /** `ALL`: every connected player. `PLAYER`: the current session of one player. */
  readonly audience: 'ALL' | 'PLAYER';
  /** `true` when the message is listed in SPEC §5; `false` for an addition (PROTOCOL.md §6). */
  readonly inSpec: boolean;
  /**
   * `false`: the message can be sent before `round.crashed` and has no field able to hold a
   * crash point or a seed. `true`: the message is sent at or after the end of a round, or about
   * finished rounds only. `state.sync` is `true` because of its `CRASHED` and `SETTLED` round
   * variants; its `BETTING` and `RUNNING` variants are checked apart (`secrecy.test.ts`).
   * `history.rounds` and `voided.rounds` are `true` and are sent while a round may be in
   * progress: their schema refuses a list that contains the round it names as in progress
   * (`openRoundId`, EC-25).
   */
  readonly mayCarryOutcome: boolean;
}

/** Every server -> client message, as data. */
export const SERVER_MESSAGE_CATALOG = [
  { type: 'round.betting', schema: roundBettingMessageSchema, audience: 'ALL', inSpec: true, mayCarryOutcome: false },
  { type: 'round.started', schema: roundStartedMessageSchema, audience: 'ALL', inSpec: true, mayCarryOutcome: false },
  { type: 'round.crashed', schema: roundCrashedMessageSchema, audience: 'ALL', inSpec: true, mayCarryOutcome: true },
  { type: 'round.voided', schema: roundVoidedMessageSchema, audience: 'ALL', inSpec: false, mayCarryOutcome: true },
  { type: 'feed.bet', schema: feedBetMessageSchema, audience: 'ALL', inSpec: true, mayCarryOutcome: false },
  { type: 'feed.cashout', schema: feedCashoutMessageSchema, audience: 'ALL', inSpec: true, mayCarryOutcome: false },
  { type: 'bet.accepted', schema: betAcceptedMessageSchema, audience: 'PLAYER', inSpec: true, mayCarryOutcome: false },
  { type: 'bet.rejected', schema: betRejectedMessageSchema, audience: 'PLAYER', inSpec: true, mayCarryOutcome: false },
  { type: 'bet.cashed', schema: betCashedMessageSchema, audience: 'PLAYER', inSpec: true, mayCarryOutcome: false },
  { type: 'bet.cancelled', schema: betCancelledMessageSchema, audience: 'PLAYER', inSpec: false, mayCarryOutcome: false },
  { type: 'bet.cancel_rejected', schema: betCancelRejectedMessageSchema, audience: 'PLAYER', inSpec: false, mayCarryOutcome: false },
  { type: 'bet.cashout_rejected', schema: betCashoutRejectedMessageSchema, audience: 'PLAYER', inSpec: false, mayCarryOutcome: false },
  { type: 'state.sync', schema: stateSyncMessageSchema, audience: 'PLAYER', inSpec: true, mayCarryOutcome: true },
  { type: 'sync.heartbeat', schema: syncHeartbeatMessageSchema, audience: 'ALL', inSpec: false, mayCarryOutcome: false },
  { type: 'error', schema: errorMessageSchema, audience: 'PLAYER', inSpec: false, mayCarryOutcome: false },
  { type: 'session.replaced', schema: sessionReplacedMessageSchema, audience: 'PLAYER', inSpec: false, mayCarryOutcome: false },
  { type: 'history.rounds', schema: historyRoundsMessageSchema, audience: 'PLAYER', inSpec: false, mayCarryOutcome: true },
  { type: 'balance.updated', schema: balanceUpdatedMessageSchema, audience: 'PLAYER', inSpec: false, mayCarryOutcome: false },
  { type: 'parameters.announced', schema: parametersAnnouncedMessageSchema, audience: 'ALL', inSpec: false, mayCarryOutcome: false },
  { type: 'parameters.schedule', schema: parametersScheduleMessageSchema, audience: 'PLAYER', inSpec: false, mayCarryOutcome: false },
  { type: 'voided.rounds', schema: voidedRoundsMessageSchema, audience: 'PLAYER', inSpec: false, mayCarryOutcome: true },
] as const satisfies readonly ServerMessageDescriptor[];

export const CLIENT_MESSAGE_TYPES: readonly ClientMessageType[] = CLIENT_MESSAGE_CATALOG.map(
  (descriptor) => descriptor.type,
);
export const SERVER_MESSAGE_TYPES: readonly ServerMessageType[] = SERVER_MESSAGE_CATALOG.map(
  (descriptor) => descriptor.type,
);
