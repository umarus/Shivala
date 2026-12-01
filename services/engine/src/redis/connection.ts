import { Redis } from 'ioredis';

/** Name the connections of the engine carry in Redis (`CLIENT LIST`), for operations and tests. */
export const ENGINE_CONNECTION_NAME = 'shivala-engine';

/**
 * Opens the Redis connection of the engine. Two settings matter for D-059:
 *
 * - a command whose reply was lost is NOT sent again by the client: the outcome of a write
 *   batch is then unknown, and the engine stops rather than write it twice;
 * - a command is not retried silently across reconnections either.
 *
 * Resolves once the connection is ready; rejects if Redis does not answer.
 */
export async function connectEngineRedis(url: string): Promise<Redis> {
  const redis = new Redis(url, {
    connectionName: ENGINE_CONNECTION_NAME,
    lazyConnect: true,
    autoResendUnfulfilledCommands: false,
    maxRetriesPerRequest: 0,
  });
  // Connection errors surface through the commands that fail; never an unhandled event.
  redis.on('error', () => undefined);
  await redis.connect();
  return redis;
}
