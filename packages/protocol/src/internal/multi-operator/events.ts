import * as v from 'valibot';

import { roomGameConfigSchema, roomGameConfigSnapshotSchema } from '../../shared/config-scopes.js';
import { operatorCurrencySchema } from '../../shared/enums.js';
import { operatorIdSchema, roomIdSchema } from '../../shared/operators.js';
import { requestIdSchema, wallClockMsSchema } from '../../shared/primitives.js';
import {
  betsBetPlacedSchema as singleBetsBetPlaced,
  betsCancelRequestedSchema as singleBetsCancelRequested,
  betsRoundClosedSchema as singleBetsRoundClosed,
} from '../bets-events.js';
import { gatewayCashoutRequestedSchema as singleCashoutRequested } from '../engine-commands.js';
import {
  engineBetRefusedSchema as singleBetRefused,
  engineBetRegisteredSchema as singleBetRegistered,
  engineBetUnregisteredSchema as singleBetUnregistered,
  engineCancelRefusedSchema as singleCancelRefused,
  engineCashoutDecidedSchema as singleCashoutDecided,
  engineRoundCrashedSchema as singleRoundCrashed,
  engineRoundOpenedSchema as singleRoundOpened,
  engineRoundSettledSchema as singleRoundSettled,
  engineRoundStartedSchema as singleRoundStarted,
  engineRoundVoidedSchema as singleRoundVoided,
} from '../engine-events.js';
import { reasonSchema, userIdSchema } from './identifiers.js';

/**
 * Durable messages of the multi-operator platform (D-101, D-102, D-107, D-118): the messages of
 * `../engine-events.ts`, `../bets-events.ts` and `../engine-commands.ts`, with every rule of
 * those files (order, epoch, secrecy, idempotence), and these changes:
 * - every message carries the `roomId` of the streams it travels on (`roomRedisStreams`): a
 *   message read on the streams of another room is refused by its reader;
 * - every message that names a player names its operator (`operatorId`);
 * - the engine receives and publishes the configuration of its ROOM only
 *   (`roomGameConfigSchema`): the limits of the operators are none of its business;
 * - two new durable commands, `ops.room_pause_requested` and `ops.room_resume_requested`
 *   (D-107), written by the back-office API on the commands stream of the room.
 * Same names as the single-operator schemas: migrating is changing the import.
 */

const room = { roomId: roomIdSchema };

// --- Engine -> bets service ---

export const engineRoundOpenedSchema = v.strictObject({
  ...singleRoundOpened.entries,
  ...room,
  /** The configuration of the ROOM the round runs with (D-106); `configVersion` is the room's. */
  config: roomGameConfigSchema,
});
export type EngineRoundOpened = v.InferOutput<typeof engineRoundOpenedSchema>;

export const engineBetRegisteredSchema = v.strictObject({ ...singleBetRegistered.entries, ...room });
export const engineBetRefusedSchema = v.strictObject({ ...singleBetRefused.entries, ...room });
export const engineBetUnregisteredSchema = v.strictObject({ ...singleBetUnregistered.entries, ...room });
export const engineCancelRefusedSchema = v.strictObject({ ...singleCancelRefused.entries, ...room });
export const engineRoundStartedSchema = v.strictObject({ ...singleRoundStarted.entries, ...room });

/** The owner of the bet is (operator, player): the bets service cross-checks both (D-060). */
export const engineCashoutDecidedSchema = v.strictObject({
  ...singleCashoutDecided.entries,
  ...room,
  operatorId: operatorIdSchema,
});
export type EngineCashoutDecided = v.InferOutput<typeof engineCashoutDecidedSchema>;

/** Reveals the outcome. */
export const engineRoundCrashedSchema = v.strictObject({ ...singleRoundCrashed.entries, ...room });
/** Reveals the outcome. */
export const engineRoundVoidedSchema = v.strictObject({ ...singleRoundVoided.entries, ...room });
export const engineRoundSettledSchema = v.strictObject({ ...singleRoundSettled.entries, ...room });

export const engineEventSchema = v.variant('type', [
  engineRoundOpenedSchema,
  engineBetRegisteredSchema,
  engineBetRefusedSchema,
  engineBetUnregisteredSchema,
  engineCancelRefusedSchema,
  engineRoundStartedSchema,
  engineCashoutDecidedSchema,
  engineRoundCrashedSchema,
  engineRoundVoidedSchema,
  engineRoundSettledSchema,
]);
export type EngineEvent = v.InferOutput<typeof engineEventSchema>;

// --- Bets service -> engine ---

/**
 * A bet was debited and asks to join the round. `amount` is an integer of minor units of
 * `currency`: opaque to the engine, which does no money arithmetic (D-032); it receives the
 * forced-cashout threshold as a multiplier, computed by the bets service in minor units.
 */
export const betsBetPlacedSchema = v.strictObject({
  ...singleBetsBetPlaced.entries,
  ...room,
  operatorId: operatorIdSchema,
  currency: operatorCurrencySchema,
});
export type BetsBetPlaced = v.InferOutput<typeof betsBetPlacedSchema>;

export const betsCancelRequestedSchema = v.strictObject({
  ...singleBetsCancelRequested.entries,
  ...room,
  operatorId: operatorIdSchema,
});
export type BetsCancelRequested = v.InferOutput<typeof betsCancelRequestedSchema>;

export const betsRoundClosedSchema = v.strictObject({ ...singleBetsRoundClosed.entries, ...room });

/** The configuration of a room changed, or the bets service (re)started (D-030 per room). */
export const betsRoomConfigPublishedSchema = v.strictObject({
  type: v.literal('bets.room_config_published'),
  emittedAtMs: wallClockMsSchema,
  ...room,
  snapshot: roomGameConfigSnapshotSchema,
});
export type BetsRoomConfigPublished = v.InferOutput<typeof betsRoomConfigPublishedSchema>;

export const betsEventSchema = v.pipe(
  v.variant('type', [betsBetPlacedSchema, betsCancelRequestedSchema, betsRoundClosedSchema, betsRoomConfigPublishedSchema]),
  v.check((event) => event.type !== 'bets.room_config_published' || event.snapshot.roomId === event.roomId, 'a room configuration is published on the streams of its own room'),
);
export type BetsEvent = v.InferOutput<typeof betsEventSchema>;

// --- Commands to the engine of a room ---

/** A player's cashout request, written by the gateway; the engine refuses a bet that is not this player's. */
export const gatewayCashoutRequestedSchema = v.strictObject({
  ...singleCashoutRequested.entries,
  ...room,
  operatorId: operatorIdSchema,
});
export type GatewayCashoutRequested = v.InferOutput<typeof gatewayCashoutRequestedSchema>;

/**
 * Pause of the room (D-107), written by the back-office API: the round in progress goes to its
 * end, then no round opens (recommendation of Q-27, PROVISIONAL). Idempotent by `requestId`: a
 * replayed command has one effect. The engine publishes the state (`roomPlayStateSchema`).
 */
export const opsRoomPauseRequestedSchema = v.strictObject({
  type: v.literal('ops.room_pause_requested'),
  requestId: requestIdSchema,
  ...room,
  requestedBy: userIdSchema,
  reason: reasonSchema,
  requestedAtMs: wallClockMsSchema,
});
export type OpsRoomPauseRequested = v.InferOutput<typeof opsRoomPauseRequestedSchema>;

/** Resume of the room (D-107): the engine opens the next round at the next chain index. */
export const opsRoomResumeRequestedSchema = v.strictObject({
  type: v.literal('ops.room_resume_requested'),
  requestId: requestIdSchema,
  ...room,
  requestedBy: userIdSchema,
  reason: reasonSchema,
  requestedAtMs: wallClockMsSchema,
});
export type OpsRoomResumeRequested = v.InferOutput<typeof opsRoomResumeRequestedSchema>;

export const engineCommandSchema = v.variant('type', [gatewayCashoutRequestedSchema, opsRoomPauseRequestedSchema, opsRoomResumeRequestedSchema]);
export type EngineCommand = v.InferOutput<typeof engineCommandSchema>;
