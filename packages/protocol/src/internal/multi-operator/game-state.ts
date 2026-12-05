import * as v from 'valibot';

import { operatorIdSchema } from '../../shared/operators.js';
import { playerIdSchema, wallClockMsSchema } from '../../shared/primitives.js';
import { reasonSchema, userIdSchema } from './identifiers.js';

/**
 * Suspension of an operator and block of a player (D-107). Written by the back-office API in
 * its own tables, append-only; the bets service reads them at each bet and refuses with
 * `GAME_SUSPENDED` or `PLAYER_EXCLUDED`; the gateway tells the players concerned. Bets already
 * accepted go to the end of their round, and their gains are credited.
 */
export const OPERATOR_PLAY_STATES = ['ACTIVE', 'SUSPENDED'] as const;

export const operatorPlayStateSchema = v.pipe(
  v.strictObject({
    operatorId: operatorIdSchema,
    state: v.picklist(OPERATOR_PLAY_STATES),
    sinceMs: wallClockMsSchema,
    /** Who changed the state last, and why; `null` only for the state an operator is created in. */
    changedBy: v.nullable(userIdSchema),
    reason: v.nullable(reasonSchema),
  }),
  v.check((state) => (state.changedBy === null) === (state.reason === null), 'a change of state names its author and its reason'),
);
export type OperatorPlayState = v.InferOutput<typeof operatorPlayStateSchema>;

export const playerBlockStateSchema = v.pipe(
  v.strictObject({
    operatorId: operatorIdSchema,
    playerId: playerIdSchema,
    blocked: v.boolean(),
    sinceMs: wallClockMsSchema,
    changedBy: v.nullable(userIdSchema),
    reason: v.nullable(reasonSchema),
  }),
  v.check((state) => (state.changedBy === null) === (state.reason === null), 'a change of state names its author and its reason'),
  v.check((state) => !state.blocked || state.changedBy !== null, 'a block always names its author'),
);
export type PlayerBlockState = v.InferOutput<typeof playerBlockStateSchema>;
