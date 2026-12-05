import { describe, expect, it } from 'vitest';

import { silentLogger } from './logger.js';
import { GATEWAY_PRESENCE_KEY_PREFIX, PRESENCE_TTL_MS, publishPresence, startPresence } from './presence.js';
import type { PresenceRedis } from './presence.js';

function recordingRedis() {
  const calls: unknown[][] = [];
  const transaction = {
    del: (...args: unknown[]) => (calls.push(['del', ...args]), transaction),
    hset: (...args: unknown[]) => (calls.push(['hset', ...args]), transaction),
    pexpire: (...args: unknown[]) => (calls.push(['pexpire', ...args]), transaction),
    exec: () => (calls.push(['exec']), Promise.resolve([])),
  };
  return { calls, redis: { multi: () => transaction } as unknown as PresenceRedis };
}

describe('presence of a gateway for the back-office (J6-Y2)', () => {
  it('replaces its hash of counts per operator, which expires by itself', async () => {
    const { calls, redis } = recordingRedis();
    await publishPresence(redis, 'gw-1', { 'demo-xof': 3, 'demo-eur': 0, 'demo-usd': 2 });
    const key = `${GATEWAY_PRESENCE_KEY_PREFIX}gw-1`;
    expect(calls).toEqual([['del', key], ['hset', key, { 'demo-xof': '3', 'demo-usd': '2' }], ['pexpire', key, PRESENCE_TTL_MS], ['exec']]);
  });

  it('writes nothing but the deletion when no session is open, and publishes at once then periodically', async () => {
    const { calls, redis } = recordingRedis();
    await publishPresence(redis, 'gw-2', {});
    expect(calls).toEqual([['del', `${GATEWAY_PRESENCE_KEY_PREFIX}gw-2`], ['exec']]);
    const stop = startPresence(redis, 'gw-2', () => ({ 'demo-xof': 1 }), silentLogger, 10);
    await new Promise((resolve) => setTimeout(resolve, 35));
    stop();
    expect(calls.filter((call) => call[0] === 'hset').length).toBeGreaterThanOrEqual(2);
  });
});
