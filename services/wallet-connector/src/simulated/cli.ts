import { JON_DO_DEMO_ACCOUNT, SIMULATED_PLATFORM_API } from '@shivala/protocol/simulated';

import { startSimulatorFromEnv } from './simulated-bet360.js';

/**
 * Development entry point of the simulated Bet360 (`npm run simulator -w @shivala/wallet-connector`).
 * It prints where it listens and how to ask for a token; it never prints a token.
 */
try {
  const running = await startSimulatorFromEnv(process.env);
  const { path } = SIMULATED_PLATFORM_API.issueSession;
  process.stdout.write(
    [
      'SIMULATED Bet360 — development only, play money (docs/INTEGRATION-SIMULEE.md).',
      `Wallet API:  ${running.walletBaseUrl}  (key ${running.walletKeyId})`,
      `Platform:    POST ${running.platformUrl}${path}`,
      `Demo account: ${JON_DO_DEMO_ACCOUNT.playerId} ("${JON_DO_DEMO_ACCOUNT.displayName}"), ${String(JON_DO_DEMO_ACCOUNT.openingBalance)} ${JON_DO_DEMO_ACCOUNT.currency}`,
      `A token:     curl -s -X POST ${running.platformUrl}${path} -H 'content-type: application/json' -d '{"playerId":"${JON_DO_DEMO_ACCOUNT.playerId}","sessionId":null}'`,
      '',
    ].join('\n'),
  );
  const stop = (): void => {
    void running.simulator.close().then(() => process.exit(0));
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? `${error.name}: ${error.message}` : 'the simulator could not start'}\n`);
  process.exit(1);
}
