import { WS_CLOSE_CODES } from '@shivala/protocol';
import { createSimulatedBet360 } from '@shivala/wallet-connector/simulated';
import type { SimulatedBet360 } from '@shivala/wallet-connector/simulated';
import { afterEach, describe, expect, it } from 'vitest';

import { GATEWAY_DEV_DEFAULTS, readGatewayConfig } from './config.js';
import { WS_CLOSE_TRY_AGAIN_LATER } from './gateway.js';
import { startGateway } from './main.js';
import type { RunningGateway } from './main.js';
import { CapturedLog, TestClient, TestClientV8, callLaunch, eventually, launchBody, ticketOf } from './testing/doubles.js';
import { requireEnv } from './testing/stack.js';

// THE ASSEMBLY OF THE PROCESS (`main.ts`): the configuration read from the environment, the
// real Redis connections, the real signed wallet client against the simulated Bet360 started
// with its published development keys — exactly what `npm run start -w @shivala/gateway` runs
// in development. The bets service is absent here: its absence must be survivable.

let running: RunningGateway | null = null;
let simulator: SimulatedBet360 | null = null;
const clients: TestClient[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) client.terminate();
  await running?.stop();
  await simulator?.close();
  running = null;
  simulator = null;
});

describe('the gateway process, assembled from its environment', () => {
  it('starts in development with the simulated integration, admits Jon Do on a token of the platform, survives the absence of the bets service, refuses a foreign origin, and stops cleanly', async () => {
    const simulationEnv = { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated' };
    simulator = createSimulatedBet360({ env: simulationEnv, keys: { [GATEWAY_DEV_DEFAULTS.walletKeyId]: new TextEncoder().encode(GATEWAY_DEV_DEFAULTS.walletSecret) } });
    const { walletBaseUrl, platformUrl } = await simulator.listen();
    const env = {
      ...simulationEnv,
      REDIS_URL: requireEnv('REDIS_URL'),
      GATEWAY_PORT: '0',
      WALLET_BASE_URL: walletBaseUrl,
      // Nobody listens there.
      BETS_BASE_URL: 'http://127.0.0.1:1',
      GATEWAY_ALLOWED_ORIGINS: 'http://localhost:5173',
      GATEWAY_ID: 'gw-process-it',
    };
    const log = new CapturedLog();
    running = await startGateway(readGatewayConfig(env), env, log);
    expect(running.port).toBeGreaterThan(0);
    expect(log.of('gateway_listening')).toEqual([expect.objectContaining({ host: '127.0.0.1', port: running.port, gatewayId: 'gw-process-it' })]);
    const url = `ws://127.0.0.1:${String(running.port)}/ws`;
    expect(await (await fetch(`http://127.0.0.1:${String(running.port)}/healthz`)).json()).toEqual({ status: 'ok', connections: 0 });

    // The page of the game, served locally by Vite, with a token of the simulated platform.
    const issued = (await (await fetch(`${platformUrl}/sim/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ playerId: 'sim-jon-do', sessionId: null }) })).json()) as { token: string; sessionId: string };
    const jon = new TestClient(url, { origin: 'http://localhost:5173' });
    clients.push(jon);
    await jon.opened();
    jon.open(issued.token);
    // The token was verified, the wallet validated it, the session was registered — and the bets service does not answer.
    expect(await jon.closed()).toBe(WS_CLOSE_TRY_AGAIN_LATER);
    expect(jon.received).toEqual([{ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: null }]);
    expect(log.of('session_opened')).toEqual([expect.objectContaining({ sessionId: issued.sessionId, playerId: 'sim-jon-do' })]);
    expect(log.of('session_refused')).toEqual([expect.objectContaining({ reason: 'STATE_UNAVAILABLE' })]);

    // A token the platform never signed, and a page of another origin.
    const forged = new TestClient(url, { origin: 'http://localhost:5173' });
    clients.push(forged);
    await forged.opened();
    forged.open(`${issued.token.slice(0, -1)}${issued.token.endsWith('0') ? '1' : '0'}`);
    expect(await forged.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    await expect(new TestClient(url, { origin: 'https://evil.example' }).opened()).rejects.toThrow('403');
    expect(log.text()).not.toContain(issued.token.split('.')[1] ?? 'x');

    const stopping = running;
    await eventually('no connection is left', () => stopping.gateway.measures().connections === 0);
    await running.stop();
    await running.stop();
    expect(log.of('gateway_stopped')).toHaveLength(1);
    await expect(new TestClient(url, { origin: 'http://localhost:5173' }).opened()).rejects.toThrow();
  });

  it('J6-Y1 — the launcher of the process: a launch signed with the development key of demo-xof gives a ticket kept in Redis as its digest only; the ticket opens a version 8 session once', async () => {
    const simulationEnv = { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated' };
    simulator = createSimulatedBet360({ env: simulationEnv, keys: { [GATEWAY_DEV_DEFAULTS.walletKeyId]: new TextEncoder().encode(GATEWAY_DEV_DEFAULTS.walletSecret) } });
    const { walletBaseUrl, platformUrl } = await simulator.listen();
    const env = { ...simulationEnv, REDIS_URL: requireEnv('REDIS_URL'), GATEWAY_PORT: '0', WALLET_BASE_URL: walletBaseUrl, BETS_BASE_URL: 'http://127.0.0.1:1', GATEWAY_ID: 'gw-process-launch' };
    const config = readGatewayConfig(env);
    const log = new CapturedLog();
    running = await startGateway(config, env, log);
    const httpUrl = `http://127.0.0.1:${String(running.port)}`;
    const issued = (await (await fetch(`${platformUrl}/sim/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ playerId: 'sim-jon-do', sessionId: null }) })).json()) as { token: string; sessionId: string };
    const key = config.launchKeys[0];
    if (key === undefined) throw new Error('a development launch key is expected');
    const answer = await callLaunch(httpUrl, key, launchBody('demo-xof', issued.token));
    expect(answer.status).toBe(200);
    const launchUrl = (answer.body as { launchUrl: string }).launchUrl;
    expect(launchUrl.startsWith(GATEWAY_DEV_DEFAULTS.gameUrl)).toBe(true);
    const ticket = ticketOf(launchUrl);
    // The ticket and the token are not in the journal; the wallet of demo-xof validated the token.
    expect(log.text()).not.toContain(ticket);
    expect(log.text()).not.toContain(issued.token);
    expect(log.of('launch_issued')).toEqual([expect.objectContaining({ operatorId: 'demo-xof', sessionId: issued.sessionId })]);
    const client = new TestClientV8(`ws://127.0.0.1:${String(running.port)}/ws`);
    await client.opened();
    client.openWithTicket('demo-xof', ticket);
    // Admitted (the bets service is absent: the state cannot be read, 1013 as in version 7).
    expect(await client.closed()).toBe(WS_CLOSE_TRY_AGAIN_LATER);
    expect(log.of('session_opened')).toEqual([expect.objectContaining({ operatorId: 'demo-xof', credential: 'TICKET', protocolVersion: 8 })]);
    const again = new TestClientV8(`ws://127.0.0.1:${String(running.port)}/ws`);
    await again.opened();
    again.openWithTicket('demo-xof', ticket);
    expect(await again.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(log.of('session_refused').map((line) => line['reason'])).toEqual(['STATE_UNAVAILABLE', 'TICKET_UNKNOWN']);
  });
});
