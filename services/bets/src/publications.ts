import type { BetView, BroadcastAudience, ServerMessage } from '@shivala/protocol';
import { REDIS_PUBSUB_CHANNELS, parseServerMessage } from '@shivala/protocol';
import { DB_LEGACY_OPERATOR_ID } from '@shivala/db';
import type { Redis } from 'ioredis';

import type { AppliedCashout } from './engine-events.js';
import type { BetsBroadcaster, BetsLogger, BroadcastRouting, PlayerNameMasker } from './ports.js';

/**
 * The server -> client messages the bets service builds (D-053; ARCHITECTURE §8.8):
 * `bet.cashed` and `feed.cashout` from a cashout decision and the payout computed for it,
 * `balance.updated` from the `OK` answer of the wallet to a credit or to a rollback.
 *
 * Renaming only: every number is the one recorded in the database, nothing is computed here.
 * Every message is validated against the client protocol (`parseServerMessage`) before it is
 * handed to the broadcast; a message the protocol refuses is not published, and is logged.
 */

/** `bet.cashed`: the personal result of the player. `balance` is the last balance a wallet answer gave, never one the game computed (D-062, EC-42). */
export function betCashedMessage(cashout: AppliedCashout, knownBalance: number | null): unknown {
  return {
    type: 'bet.cashed',
    betId: cashout.bet.id,
    roundId: cashout.bet.roundId,
    requestId: cashout.requestId,
    kind: cashout.kind,
    multiplier: cashout.multiplierCents,
    payout: cashout.payout,
    balance: knownBalance,
  };
}

/** `feed.cashout`: the public feed. Carries a masked nickname, never a `playerId`. */
export function feedCashoutMessage(cashout: AppliedCashout, maskedName: string): unknown {
  return { type: 'feed.cashout', roundId: cashout.bet.roundId, player: maskedName, amount: cashout.bet.amount, multiplier: cashout.multiplierCents, payout: cashout.payout };
}

/** `feed.bet`: someone placed a bet. Carries a masked nickname, never a `playerId`. */
export function feedBetMessage(bet: { readonly roundId: string; readonly amount: number }, maskedName: string): unknown {
  return { type: 'feed.bet', roundId: bet.roundId, player: maskedName, amount: bet.amount };
}

/** `balance.updated`: the wallet applied a credit or a rollback; `balance` is the one of that very answer. */
export function balanceUpdatedMessage(cause: 'CREDIT' | 'ROLLBACK', balance: number, bet: BetView): unknown {
  return {
    type: 'balance.updated',
    balance,
    cause,
    bet: {
      betId: bet.betId,
      roundId: bet.roundId,
      slot: bet.slot,
      amount: bet.amount,
      autoCashout: bet.autoCashoutCents,
      status: bet.status,
      multiplier: bet.cashoutMultiplierCents,
      payout: bet.payout,
    },
  };
}

/** Validates then publishes. Never throws: the broadcast is best effort (D-014). Returns whether the message left. */
export function publishValidated(broadcaster: BetsBroadcaster, logger: BetsLogger, audience: BroadcastAudience, message: unknown, routing?: BroadcastRouting): boolean {
  const parsed = parseServerMessage(message);
  if (!parsed.ok) {
    logger.error('broadcast_message_invalid', { reason: parsed.error.reason, type: parsed.error.type, fields: parsed.error.issues.map((issue) => issue.path).join(',') });
    return false;
  }
  try {
    if (routing === undefined) broadcaster.publish(audience, parsed.value);
    else broadcaster.publish(audience, parsed.value, routing);
    return true;
  } catch (error) {
    logger.warn('broadcast_failed', { error: error instanceof Error ? error.name : 'unknown' });
    return false;
  }
}

/** What a confirmed cashout publishes: `bet.cashed` to the player and, when a nickname is available (R-8), `feed.cashout` to all. */
export function publishCashout(
  broadcaster: BetsBroadcaster,
  logger: BetsLogger,
  cashout: AppliedCashout,
  knownBalance: number | null,
  maskPlayerName: PlayerNameMasker | undefined,
): void {
  const routing: BroadcastRouting = { operatorId: cashout.bet.operatorId, currency: cashout.bet.currency };
  publishValidated(broadcaster, logger, { kind: 'PLAYER', playerId: cashout.bet.playerId }, betCashedMessage(cashout, knownBalance), routing);
  const maskedName = maskPlayerName?.(cashout.bet.playerId) ?? null;
  if (maskedName !== null) publishValidated(broadcaster, logger, { kind: 'ALL' }, feedCashoutMessage(cashout, maskedName), routing);
}

/** A broadcaster that publishes nothing: the default until the process plugs Redis in. */
export const silentBroadcaster: BetsBroadcaster = Object.freeze({ publish: (): void => undefined });

/**
 * `BetsBroadcaster` on the Redis Pub/Sub channel of the gateways. The envelope is the one of
 * `@shivala/protocol` (`BroadcastEnvelope`): audience and message, as JSON.
 */
export class RedisBetsBroadcaster implements BetsBroadcaster {
  readonly #redis: Redis;
  readonly #channel: string;
  readonly #logger: BetsLogger | undefined;

  constructor(redis: Redis, options: { readonly channel?: string; readonly logger?: BetsLogger } = {}) {
    this.#redis = redis;
    this.#channel = options.channel ?? REDIS_PUBSUB_CHANNELS.broadcast;
    this.#logger = options.logger;
  }

  /**
   * J6-M3: a message about ANOTHER operator than the legacy one (its feed, the change of its
   * limits) has no audience in the single-operator contract — a client of that contract counts
   * in francs, for the legacy operator — and is not published (the room mode publishes it).
   */
  publish(audience: BroadcastAudience, message: ServerMessage, routing?: BroadcastRouting): void {
    if (routing !== undefined && routing.operatorId !== DB_LEGACY_OPERATOR_ID) return;
    this.#redis.publish(this.#channel, JSON.stringify({ audience, message })).catch((error: unknown) => {
      this.#logger?.warn('broadcast_failed', { error: error instanceof Error ? error.name : 'unknown' });
    });
  }
}
