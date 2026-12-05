import * as v from 'valibot';

import { roomPublicConfigSchema } from '../../shared/config-scopes.js';
import { roomIdSchema } from '../../shared/operators.js';
import {
  bettingRoundSnapshotSchema as singleBetting,
  crashedRoundSnapshotSchema as singleCrashed,
  runningRoundSnapshotSchema as singleRunning,
  settledRoundSnapshotSchema as singleSettled,
} from '../round-snapshot.js';

/**
 * Public state of the current round of a ROOM (`roomRedisKeys(roomId).roundSnapshot`): the
 * single-operator snapshot with every rule of `../round-snapshot.ts` (one variant per state, no
 * crash point nor seed before `CRASHED`), plus `roomId`, and with the public configuration of
 * the ROOM only (the growth rate). The limits are those of each player's operator: the gateway
 * sends them to each player (protocol version 8, `operatorPublicConfigSchema`).
 */
const roomPart = { roomId: roomIdSchema, publicConfig: roomPublicConfigSchema };

export const bettingRoundSnapshotSchema = v.strictObject({ ...singleBetting.entries, ...roomPart });
export const runningRoundSnapshotSchema = v.strictObject({ ...singleRunning.entries, ...roomPart });
export const crashedRoundSnapshotSchema = v.strictObject({ ...singleCrashed.entries, ...roomPart });
export const settledRoundSnapshotSchema = v.strictObject({ ...singleSettled.entries, ...roomPart });

export const publicRoundSnapshotSchema = v.variant('state', [
  bettingRoundSnapshotSchema,
  runningRoundSnapshotSchema,
  crashedRoundSnapshotSchema,
  settledRoundSnapshotSchema,
]);
export type PublicRoundSnapshot = v.InferOutput<typeof publicRoundSnapshotSchema>;
