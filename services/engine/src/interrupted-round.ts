import type { AnyEngineEvent } from './room.js';

type EngineRoundOpened = Extract<AnyEngineEvent, { type: 'engine.round_opened' }>;
type EngineRoundCrashed = Extract<AnyEngineEvent, { type: 'engine.round_crashed' }>;
type EngineRoundVoided = Extract<AnyEngineEvent, { type: 'engine.round_voided' }>;

/**
 * The round an engine left unfinished when it stopped, as its successor finds it in Redis
 * (PLAN J3-K1; SPEC §8 "Pannes"; D-037, D-059 E-4, D-086 point 3; EC-52, EC-53).
 *
 * `left` is the last thing the stopped engine WROTE about the round, never what it knew: a
 * transition that stayed in its memory never happened.
 *
 * - `BETTING`, `RUNNING`: the round is voided by the engine that takes over
 *   (`ENGINE_FAILOVER`); its seed, still secret, is revealed by that invalidation.
 * - `CRASHED`: the result stands (D-037); the round only waits for its settlement.
 * - `VOIDED`: already voided (by the stopped engine, or by a successor that stopped in turn)
 *   and not settled yet; it only waits for its settlement. Nothing is voided twice.
 *
 * Everything here is PUBLIC: it was read from the durable events. The seed of a round left in
 * `BETTING` or `RUNNING` is not in it; it comes from the seed source, inside the machine.
 *
 * The events are those of the engine's contract (J6-K1): single-operator, or of a room.
 */
export type InterruptedRound =
  | { readonly left: 'BETTING'; readonly opened: EngineRoundOpened }
  | { readonly left: 'RUNNING'; readonly opened: EngineRoundOpened; readonly startedAtMs: number }
  | { readonly left: 'CRASHED'; readonly opened: EngineRoundOpened; readonly startedAtMs: number; readonly crashed: EngineRoundCrashed }
  | { readonly left: 'VOIDED'; readonly opened: EngineRoundOpened; readonly startedAtMs: number | null; readonly voided: EngineRoundVoided };

/** Whether the seed of the interrupted round is still secret: the engine that takes over reveals it. */
export function isSealed(interrupted: InterruptedRound): interrupted is Extract<InterruptedRound, { left: 'BETTING' | 'RUNNING' }> {
  return interrupted.left === 'BETTING' || interrupted.left === 'RUNNING';
}
