import { SIMULATED_PLATFORM_API } from '@shivala/protocol/simulated';

import { WALLET_SIGNATURE_MIN_SECRET_BYTES } from '../contract/signature.js';
import { createSimulatedPlatform } from './platform.js';
import type { SimulatedPlatform } from './platform.js';
import { buildSimulatedWallet, resolveSimulatedSettings } from './simulated-wallet.js';
import type { SimulatedAnswer, SimulatedWallet, SimulatedWalletOptions } from './simulated-wallet.js';

/**
 * THE SIMULATED BET360 (D-096 to D-098, docs/INTEGRATION-SIMULEE.md part B): the simulated
 * platform and the simulated wallet in ONE process and on ONE local server —
 * `POST /sim/session` issues a session token to a demonstration player, the five calls of the
 * wallet hold his account, and `POST /session/validate` recognises the token.
 *
 * FOR TESTS AND DEVELOPMENT ONLY. Exported by `@shivala/wallet-connector/simulated` only.
 */

export interface SimulatedBet360Options extends SimulatedWalletOptions {
  /** Identifier of a new Bet360 session. Injected in tests; random by default. */
  readonly newSessionId?: () => string;
}

export interface SimulatedBet360 {
  readonly wallet: SimulatedWallet;
  readonly platform: SimulatedPlatform;
  /**
   * Starts listening on `127.0.0.1` only. `walletBaseUrl` is what the wallet client is given
   * (it carries `basePath`); `platformUrl` is the origin that serves `POST /sim/session`.
   */
  listen(port?: number): Promise<{ readonly walletBaseUrl: string; readonly platformUrl: string }>;
  close(): Promise<void>;
}

const JSON_BODY_LIMIT_BYTES = 4_096;

export function createSimulatedBet360(options: SimulatedBet360Options): SimulatedBet360 {
  // The platform is created first: its guards (D-097) speak before anything else exists.
  const platform = createSimulatedPlatform({
    env: options.env,
    sessionKey: options.sessionKey,
    accounts: options.accounts,
    tokenLifeMs: resolveSimulatedSettings(options.settings).tokenLifeMs,
    nowMs: options.nowMs,
    newSessionId: options.newSessionId,
  });

  const issue = (body: Uint8Array): SimulatedAnswer => {
    let parsed: unknown;
    try {
      // An unreadable or oversized body is `undefined`, which the contract refuses: INVALID_REQUEST.
      parsed = body.byteLength > JSON_BODY_LIMIT_BYTES ? undefined : (JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) as unknown);
    } catch {
      parsed = undefined;
    }
    const answer = platform.issueSession(parsed);
    return { status: answer.status, body: JSON.stringify(answer.body) };
  };

  const { method, path } = SIMULATED_PLATFORM_API.issueSession;
  const wallet = buildSimulatedWallet({ ...options, sessionKey: platform.sessionKey, accounts: platform.accounts }, [{ method, path, handle: issue }]);

  return {
    wallet,
    platform,
    async listen(port = 0) {
      const walletBaseUrl = await wallet.listen(port);
      return { walletBaseUrl, platformUrl: new URL(walletBaseUrl).origin };
    },
    close: () => wallet.close(),
  };
}

// ---------------------------------------------------------------------------
// Starting the simulator from the environment (development)
// ---------------------------------------------------------------------------

/** Published development key of the wallet API, used when `WALLET_HMAC_KEY` is not set. NOT A SECRET. */
export const SIMULATOR_DEV_WALLET_KEY = {
  keyId: 'game-crash-dev',
  secret: 'dev-only-not-a-secret:shivala-simulated-wallet-api:v1',
} as const;

export const SIMULATOR_DEFAULT_PORT = 8082;

/** The simulator cannot start with this environment. The message names the variable, never a value. */
export class SimulatorConfigError extends Error {
  override readonly name = 'SimulatorConfigError';
}

export interface RunningSimulator {
  readonly simulator: SimulatedBet360;
  readonly walletBaseUrl: string;
  readonly platformUrl: string;
  /** Identifier of the wallet API key the simulator accepts. */
  readonly walletKeyId: string;
}

/**
 * The simulator of a developer's machine, configured by environment variables (`.env.example`):
 * `NODE_ENV` and `BET360_INTEGRATION_MODE` (the two keys of D-097), `SIM_SESSION_KEY_ID` and
 * `SIM_SESSION_KEY_SECRET` (default: the published development key), `WALLET_KEY_ID` and
 * `WALLET_HMAC_KEY` (default: `SIMULATOR_DEV_WALLET_KEY`), `WALLET_CONNECTOR_PORT` (default 8082).
 */
export async function startSimulatorFromEnv(env: Readonly<Record<string, string | undefined>>): Promise<RunningSimulator> {
  const present = (name: string): string | undefined => (env[name] === undefined || env[name] === '' ? undefined : env[name]);
  const sessionKeyId = present('SIM_SESSION_KEY_ID');
  const sessionSecret = present('SIM_SESSION_KEY_SECRET');
  if ((sessionKeyId === undefined) !== (sessionSecret === undefined)) {
    throw new SimulatorConfigError('SIM_SESSION_KEY_ID and SIM_SESSION_KEY_SECRET go together: set both, or neither for the published development key');
  }
  const walletKeyId = present('WALLET_KEY_ID') ?? SIMULATOR_DEV_WALLET_KEY.keyId;
  const walletSecret = new TextEncoder().encode(present('WALLET_HMAC_KEY') ?? SIMULATOR_DEV_WALLET_KEY.secret);
  if (walletSecret.byteLength < WALLET_SIGNATURE_MIN_SECRET_BYTES) {
    throw new SimulatorConfigError(`WALLET_HMAC_KEY must be at least ${String(WALLET_SIGNATURE_MIN_SECRET_BYTES)} bytes long (docs/WALLET-API.md §7); unset it to use the published development key`);
  }
  const rawPort = present('WALLET_CONNECTOR_PORT');
  const port = rawPort === undefined ? SIMULATOR_DEFAULT_PORT : Number(rawPort);
  if (!Number.isSafeInteger(port) || port < 0 || port > 65_535 || (rawPort !== undefined && !/^[0-9]{1,5}$/.test(rawPort))) {
    throw new SimulatorConfigError('WALLET_CONNECTOR_PORT must be a port number');
  }
  const simulator = createSimulatedBet360({
    env,
    keys: { [walletKeyId]: walletSecret },
    ...(sessionKeyId === undefined || sessionSecret === undefined ? {} : { sessionKey: { keyId: sessionKeyId, secret: sessionSecret } }),
  });
  const { walletBaseUrl, platformUrl } = await simulator.listen(port);
  return { simulator, walletBaseUrl, platformUrl, walletKeyId };
}
