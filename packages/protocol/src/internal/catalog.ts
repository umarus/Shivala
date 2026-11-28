import type * as v from 'valibot';

import {
  betsBetPlacedSchema,
  betsCancelRequestedSchema,
  betsConfigPublishedSchema,
  betsRoundClosedSchema,
} from './bets-events.js';
import type { REDIS_STREAMS } from './channels.js';
import { gatewayCashoutRequestedSchema } from './engine-commands.js';
import {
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
} from './engine-events.js';

export type InternalService = 'engine' | 'bets' | 'gateway';

export interface InternalMessageDescriptor {
  readonly type: string;
  readonly schema: v.GenericSchema;
  readonly stream: keyof typeof REDIS_STREAMS;
  readonly from: InternalService;
  readonly to: InternalService;
  /**
   * `true` when the message may carry the crash point and the seed, because it is emitted at
   * or after the end of the run. Every other message can be emitted while the round is in
   * `BETTING` or `RUNNING` and must carry neither (SPEC §3). Checked by a test on the schemas.
   */
  readonly revealsOutcome: boolean;
}

/** Every durable message exchanged between services, as data. */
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
  { type: 'bets.config_published', schema: betsConfigPublishedSchema, stream: 'betsEvents', from: 'bets', to: 'engine', revealsOutcome: false },
  { type: 'gateway.cashout_requested', schema: gatewayCashoutRequestedSchema, stream: 'engineCommands', from: 'gateway', to: 'engine', revealsOutcome: false },
] as const satisfies readonly InternalMessageDescriptor[];

export type InternalMessageType = (typeof INTERNAL_MESSAGE_CATALOG)[number]['type'];
