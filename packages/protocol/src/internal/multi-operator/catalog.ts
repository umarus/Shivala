import type * as v from 'valibot';

import {
  betsBetPlacedSchema,
  betsCancelRequestedSchema,
  betsRoomConfigPublishedSchema,
  betsRoundClosedSchema,
  engineBetRefusedSchema,
  engineBetRegisteredSchema,
  engineBetUnregisteredSchema,
  engineCancelRefusedSchema,
  engineCashoutDecidedSchema,
  engineRoundCrashedSchema,
  engineRoundOpenedSchema,
  engineRoundSettledSchema,
  engineRoundStartedSchema,
  engineRoundVoidedSchema,
  gatewayCashoutRequestedSchema,
  opsRoomPauseRequestedSchema,
  opsRoomResumeRequestedSchema,
} from './events.js';

export type InternalService = 'engine' | 'bets' | 'gateway' | 'backoffice';
export type RoomStream = 'engineEvents' | 'betsEvents' | 'engineCommands';

export interface InternalMessageDescriptor {
  readonly type: string;
  readonly schema: v.GenericSchema;
  /** Stream of the room (`roomRedisStreams(roomId)[stream]`). */
  readonly stream: RoomStream;
  readonly from: InternalService;
  readonly to: InternalService;
  /** `true` only for the messages emitted at or after the end of the run (SPEC §3). */
  readonly revealsOutcome: boolean;
}

/** Every durable message of a room, as data (multi-operator version of `INTERNAL_MESSAGE_CATALOG`). */
export const INTERNAL_MESSAGE_CATALOG = [
  { type: 'engine.round_opened', schema: engineRoundOpenedSchema, stream: 'engineEvents', from: 'engine', to: 'bets', revealsOutcome: false },
  { type: 'engine.bet_registered', schema: engineBetRegisteredSchema, stream: 'engineEvents', from: 'engine', to: 'bets', revealsOutcome: false },
  { type: 'engine.bet_refused', schema: engineBetRefusedSchema, stream: 'engineEvents', from: 'engine', to: 'bets', revealsOutcome: false },
  { type: 'engine.bet_unregistered', schema: engineBetUnregisteredSchema, stream: 'engineEvents', from: 'engine', to: 'bets', revealsOutcome: false },
  { type: 'engine.cancel_refused', schema: engineCancelRefusedSchema, stream: 'engineEvents', from: 'engine', to: 'bets', revealsOutcome: false },
  { type: 'engine.round_started', schema: engineRoundStartedSchema, stream: 'engineEvents', from: 'engine', to: 'bets', revealsOutcome: false },
  { type: 'engine.cashout_decided', schema: engineCashoutDecidedSchema, stream: 'engineEvents', from: 'engine', to: 'bets', revealsOutcome: false },
  { type: 'engine.round_crashed', schema: engineRoundCrashedSchema, stream: 'engineEvents', from: 'engine', to: 'bets', revealsOutcome: true },
  { type: 'engine.round_voided', schema: engineRoundVoidedSchema, stream: 'engineEvents', from: 'engine', to: 'bets', revealsOutcome: true },
  { type: 'engine.round_settled', schema: engineRoundSettledSchema, stream: 'engineEvents', from: 'engine', to: 'bets', revealsOutcome: false },
  { type: 'bets.bet_placed', schema: betsBetPlacedSchema, stream: 'betsEvents', from: 'bets', to: 'engine', revealsOutcome: false },
  { type: 'bets.cancel_requested', schema: betsCancelRequestedSchema, stream: 'betsEvents', from: 'bets', to: 'engine', revealsOutcome: false },
  { type: 'bets.round_closed', schema: betsRoundClosedSchema, stream: 'betsEvents', from: 'bets', to: 'engine', revealsOutcome: false },
  { type: 'bets.room_config_published', schema: betsRoomConfigPublishedSchema, stream: 'betsEvents', from: 'bets', to: 'engine', revealsOutcome: false },
  { type: 'gateway.cashout_requested', schema: gatewayCashoutRequestedSchema, stream: 'engineCommands', from: 'gateway', to: 'engine', revealsOutcome: false },
  { type: 'ops.room_pause_requested', schema: opsRoomPauseRequestedSchema, stream: 'engineCommands', from: 'backoffice', to: 'engine', revealsOutcome: false },
  { type: 'ops.room_resume_requested', schema: opsRoomResumeRequestedSchema, stream: 'engineCommands', from: 'backoffice', to: 'engine', revealsOutcome: false },
] as const satisfies readonly InternalMessageDescriptor[];

export type InternalMessageType = (typeof INTERNAL_MESSAGE_CATALOG)[number]['type'];
