import { SIMULATOR_DEV_OPERATOR_WALLET_KEYS } from '../dev-wallet-key.js';
import { operatorEnvName } from '../client/operator-wallets.js';
import { DEMO_OPERATORS, SIMULATED_OPERATOR_ROUTES, startSimulatedOperatorsFromEnv } from './simulated-operators.js';

/**
 * Development entry point of the two simulated operators (`npm run simulator:operators -w
 * @shivala/wallet-connector`). Prints where each listens and the variables of its wallet
 * client; never prints a token nor a secret.
 */
try {
  const { simulated, addresses } = await startSimulatedOperatorsFromEnv(process.env);
  const lines = ['SIMULATED OPERATORS — development only, play money (J6-M2, BACKOFFICE.md §8.3).', `WALLET_OPERATORS=${DEMO_OPERATORS.map((spec) => spec.operatorId).join(',')}`];
  for (const spec of DEMO_OPERATORS) {
    const address = addresses.get(spec.operatorId);
    const name = operatorEnvName(spec.operatorId);
    const accounts = spec.accounts.map((account) => `${account.playerId} ("${account.displayName}") ${String(account.openingBalance)} minor units of ${spec.currency}`).join(', ');
    lines.push(
      `# ${spec.operatorId} (${spec.currency}): ${accounts}`,
      `WALLET_${name}_CURRENCY=${spec.currency}`,
      `WALLET_${name}_BASE_URL=${address?.walletBaseUrl ?? ''}`,
      `WALLET_${name}_KEY_ID=${SIMULATOR_DEV_OPERATOR_WALLET_KEYS[spec.operatorId as keyof typeof SIMULATOR_DEV_OPERATOR_WALLET_KEYS].keyId}`,
      `#   a token: curl -s -X POST ${address?.origin ?? ''}${SIMULATED_OPERATOR_ROUTES.session} -H 'content-type: application/json' -d '{"playerId":"${spec.accounts[0]?.playerId ?? ''}"}'`,
      `#   a launch: curl -s -X POST ${address?.origin ?? ''}${SIMULATED_OPERATOR_ROUTES.launch} -H 'content-type: application/json' -d '{"playerId":"${spec.accounts[0]?.playerId ?? ''}"}'`,
    );
  }
  process.stdout.write(`${lines.join('\n')}\n`);
  const stop = (): void => {
    void simulated.close().then(() => process.exit(0));
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? `${error.name}: ${error.message}` : 'the simulated operators could not start'}\n`);
  process.exit(1);
}
