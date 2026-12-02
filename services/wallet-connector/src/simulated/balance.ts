import { isDevelopmentEnvironment, resolveIntegrationMode } from '@shivala/protocol';
import { JON_DO_DEMO_ACCOUNT } from '@shivala/protocol/simulated';

import { HttpWalletClient } from '../client/http-wallet-client.js';
import { createWalletCallRecorder } from '../client/observer.js';
import { WALLET_SIGNATURE_MIN_SECRET_BYTES } from '../contract/signature.js';
import { SIMULATOR_DEV_WALLET_KEY } from '../dev-wallet-key.js';
import { SIMULATOR_DEFAULT_PORT, SimulatorConfigError } from './simulated-bet360.js';

/**
 * Development tool (`npm run balance -w @shivala/wallet-connector`): the balance of a
 * demonstration player, read AT THE SIMULATED WALLET with the real signed client — what a
 * person who plays as Jon Do checks against what the game shows.
 *
 * It only talks to a simulated wallet: it refuses to run outside development with the
 * simulated Bet360 (the two keys of D-097), and it never prints a key.
 */

export interface DemoBalance {
  readonly playerId: string;
  /** Whole XOF, as the wallet answered it. */
  readonly balance: number;
}

export async function readDemoBalance(env: Readonly<Record<string, string | undefined>>, playerId: string = JON_DO_DEMO_ACCOUNT.playerId): Promise<DemoBalance> {
  const mode = resolveIntegrationMode(env);
  if (!isDevelopmentEnvironment(env) || !mode.ok || mode.mode !== 'simulated') {
    throw new SimulatorConfigError('this tool reads the SIMULATED wallet only: it needs NODE_ENV=development or test AND BET360_INTEGRATION_MODE=simulated');
  }
  const present = (name: string): string | undefined => (env[name] === undefined || env[name] === '' ? undefined : env[name]);
  const secret = new TextEncoder().encode(present('WALLET_HMAC_KEY') ?? SIMULATOR_DEV_WALLET_KEY.secret);
  if (secret.byteLength < WALLET_SIGNATURE_MIN_SECRET_BYTES) throw new SimulatorConfigError(`WALLET_HMAC_KEY must be at least ${String(WALLET_SIGNATURE_MIN_SECRET_BYTES)} bytes long; unset it to use the published development key`);
  const client = new HttpWalletClient({
    baseUrl: present('WALLET_BASE_URL') ?? `http://127.0.0.1:${String(SIMULATOR_DEFAULT_PORT)}`,
    keyId: present('WALLET_KEY_ID') ?? SIMULATOR_DEV_WALLET_KEY.keyId,
    secret,
    observer: createWalletCallRecorder(),
    allowInsecureHttp: true,
  });
  try {
    const answer = await client.getBalance({ playerId });
    if (answer.outcome === 'OK') return { playerId, balance: answer.balance };
    // The outcome and its code only: never a body, never a key.
    const detail = answer.outcome === 'UNKNOWN' ? answer.reason : answer.code;
    throw new Error(`the simulated wallet did not give the balance: ${answer.outcome} ${detail}`);
  } finally {
    client.close();
  }
}
