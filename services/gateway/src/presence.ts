import type { Redis } from 'ioredis';

import type { GatewayLogger } from './logger.js';
import { errorName } from './logger.js';

/**
 * Presence of a gateway for the back-office (J6-Y2, live screen A1: connected players per
 * operator). Every `PRESENCE_INTERVAL_MS`, the gateway writes ONE hash,
 * `GATEWAY_PRESENCE_KEY_PREFIX` + its identifier, field = operator, value = sessions open on this
 * gateway, which lives `PRESENCE_TTL_MS`: a gateway that stops disappears from the sum by itself.
 * Counts only: no player, no session, no token.
 *
 * Not in the contract yet (request to Awa, journal J6-Y2); the back-office API reads the same
 * prefix (`services/backoffice-api/src/handlers/live.ts`, checked equal by its test).
 */
export const GATEWAY_PRESENCE_KEY_PREFIX = 'shivala:gateway:presence:';
export const PRESENCE_INTERVAL_MS = 5_000;
export const PRESENCE_TTL_MS = 15_000;

export type PresenceRedis = Pick<Redis, 'multi'>;

/** Writes the counts of one gateway (replaces the previous hash, then sets its life). */
export async function publishPresence(redis: PresenceRedis, gatewayId: string, sessionsByOperator: Readonly<Record<string, number>>): Promise<void> {
  const key = `${GATEWAY_PRESENCE_KEY_PREFIX}${gatewayId}`;
  const entries = Object.entries(sessionsByOperator).filter(([, count]) => Number.isSafeInteger(count) && count > 0);
  const transaction = redis.multi().del(key);
  if (entries.length > 0) transaction.hset(key, Object.fromEntries(entries.map(([operatorId, count]) => [operatorId, String(count)]))).pexpire(key, PRESENCE_TTL_MS);
  await transaction.exec();
}

/** Starts the periodic publication; returns its stop. A failure is logged, never thrown. */
export function startPresence(redis: PresenceRedis, gatewayId: string, measure: () => Readonly<Record<string, number>>, logger: GatewayLogger, intervalMs: number = PRESENCE_INTERVAL_MS): () => void {
  const publish = (): void => {
    publishPresence(redis, gatewayId, measure()).catch((error: unknown) => logger.warn('presence_publish_failed', { error: errorName(error) }));
  };
  publish();
  const timer = setInterval(publish, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
