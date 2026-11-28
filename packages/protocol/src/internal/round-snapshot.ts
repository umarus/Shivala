import * as v from 'valibot';

import { publicGameConfigSchema, roundDrawParametersSchema } from '../shared/game-config.js';
import {
  chainIndexSchema,
  multiplierCentsSchema,
  roundIdSchema,
  seedHashSchema,
  seedSchema,
  wallClockMsSchema,
} from '../shared/primitives.js';

/**
 * Public state of the current round, kept in Redis by the active engine
 * (`REDIS_KEYS.roundSnapshot`) and read by the gateways to build `state.sync`.
 *
 * One variant per state, so that the crash point and the seed cannot be written before the
 * round has crashed or has been voided: the `BETTING` and `RUNNING` variants have no such field.
 *
 * Every variant carries the two published parameters of the draw (`houseEdgeBps`,
 * `maxMultiplierCents`, D-039): a player who connects in the middle of a round must be able to
 * read them, and they are needed to verify the round once the seed is revealed.
 *
 * Every variant also carries the public part of the round's configuration (`publicConfig`,
 * D-046): growth rate of the curve and stake limits, which the client needs to animate the
 * run and to bound the stake input. They are the values of `engine.round_opened.config`.
 *
 * The snapshot is a convenience for display. The bets service does not rely on it: it follows
 * the durable engine events.
 */

const common = {
  roundId: roundIdSchema,
  seedHash: seedHashSchema,
  openedAtMs: wallClockMsSchema,
  closesAtMs: wallClockMsSchema,
  configVersion: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  /** Draw parameters of this round, as published in `round.betting` (D-039). */
  ...roundDrawParametersSchema.entries,
  /** Public part of this round's configuration, as published in `round.betting` (D-046). */
  publicConfig: publicGameConfigSchema,
};

export const bettingRoundSnapshotSchema = v.strictObject({
  state: v.literal('BETTING'),
  ...common,
});

export const runningRoundSnapshotSchema = v.strictObject({
  state: v.literal('RUNNING'),
  ...common,
  startedAtMs: wallClockMsSchema,
});

export const crashedRoundSnapshotSchema = v.strictObject({
  state: v.literal('CRASHED'),
  ...common,
  startedAtMs: wallClockMsSchema,
  crashedAtMs: wallClockMsSchema,
  crashPointCents: multiplierCentsSchema,
  seed: seedSchema,
});

export const settledRoundSnapshotSchema = v.strictObject({
  state: v.literal('SETTLED'),
  ...common,
  /** `null` when the round was voided during `BETTING`. */
  startedAtMs: v.nullable(wallClockMsSchema),
  /** `true` when the round was voided: it has no crash instant, bets were refunded. */
  voided: v.boolean(),
  crashPointCents: multiplierCentsSchema,
  seed: seedSchema,
  settledAtMs: wallClockMsSchema,
});

export const publicRoundSnapshotSchema = v.variant('state', [
  bettingRoundSnapshotSchema,
  runningRoundSnapshotSchema,
  crashedRoundSnapshotSchema,
  settledRoundSnapshotSchema,
]);
export type PublicRoundSnapshot = v.InferOutput<typeof publicRoundSnapshotSchema>;

/**
 * Position of the engine in the seed chain (`REDIS_KEYS.chainCursor`, D-030). Written by the
 * active engine BEFORE it publishes `engine.round_opened` for that index. An index is never
 * used twice: reusing a seed would make a round predictable.
 */
export const chainCursorSchema = v.strictObject({
  /** Index of the seed of the most recent round created. */
  chainIndex: chainIndexSchema,
  roundId: roundIdSchema,
  updatedAtMs: wallClockMsSchema,
});
export type ChainCursor = v.InferOutput<typeof chainCursorSchema>;
