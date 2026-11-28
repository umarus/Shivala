import * as v from 'valibot';

import { betIdSchema, playerIdSchema, requestIdSchema, wallClockMsSchema } from '../shared/primitives.js';

/**
 * Commands gateways -> engine (`REDIS_STREAMS.engineCommands`, D-036).
 *
 * The time that counts for a cashout is taken by the engine when it reads the command, on its
 * own monotonic clock, before any asynchronous work (D-013). Nothing in the command can
 * influence that time.
 *
 * There is no synchronous answer:
 * - accepted: `engine.cashout_decided` (durable) -> bets service -> `bet.cashed` to the player;
 * - refused: a refusal message sent to the player through the broadcast channel, carrying a
 *   `CashoutRejectionCode`.
 * Replaying the command (same `betId`) gives the same decision: a bet is cashed out once.
 */
export const gatewayCashoutRequestedSchema = v.strictObject({
  type: v.literal('gateway.cashout_requested'),
  /** Idempotency key of the player's `bet.cashout` (SPEC §5). */
  requestId: requestIdSchema,
  /** Player authenticated by the gateway. The engine refuses a bet that is not this player's. */
  playerId: playerIdSchema,
  betId: betIdSchema,
  /**
   * Wall-clock time at which the gateway received the message. Metric only (transit delay
   * gateway -> engine); it never takes part in the decision.
   */
  gatewayReceivedAtMs: wallClockMsSchema,
});
export type GatewayCashoutRequested = v.InferOutput<typeof gatewayCashoutRequestedSchema>;

export const engineCommandSchema = v.variant('type', [gatewayCashoutRequestedSchema]);
export type EngineCommand = v.InferOutput<typeof engineCommandSchema>;
export type EngineCommandType = EngineCommand['type'];
