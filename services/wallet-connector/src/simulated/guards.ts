import { JON_DO_DEMO_ACCOUNT, SIMULATED_PLATFORM_DEV_KEY, demoAccountSchema, listSimulationStartRefusals } from '@shivala/protocol/simulated';
import type { DemoAccount, SimulationStartRefusal } from '@shivala/protocol/simulated';
import { validate } from '@shivala/protocol';

/**
 * Guards of the simulation (D-097): the simulated Bet360 platform and the simulated wallet are
 * never created outside development. Both go through `assertSimulationMayStart` BEFORE they
 * build anything: no server, no account, no key in memory when a guard says no.
 */

/** A key that signs simulated session tokens. Only a development key is ever accepted (D-097, lock 4). */
export interface SimulationSigningKey {
  readonly keyId: string;
  /** Text (used as UTF-8 bytes) or bytes. */
  readonly secret: string | Uint8Array;
}

/**
 * The simulated wallet or the simulated platform was asked to start where it must not.
 * `refusals` lists EVERY reason, in the order of the contract; the message names them and
 * never quotes a secret.
 */
export class SimulatedWalletForbiddenError extends Error {
  override readonly name = 'SimulatedWalletForbiddenError';
  readonly refusals: readonly SimulationStartRefusal[];

  constructor(refusals: readonly SimulationStartRefusal[]) {
    super(
      `The simulated Bet360 (wallet, platform, play money) refuses to start: ${refusals.join(', ')}. ` +
        'It needs NODE_ENV=development or test AND BET360_INTEGRATION_MODE=simulated, a development key (dev-sim-…, dev-only-not-a-secret…) and demonstration accounts (sim-…) only.',
    );
    this.refusals = [...refusals];
  }
}

export interface SimulationStartOptions {
  /** Environment read for `NODE_ENV` and `BET360_INTEGRATION_MODE`; defaults to the environment of the process. */
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  /** Key that signs the session tokens; defaults to the published development key. */
  readonly sessionKey?: SimulationSigningKey | undefined;
  /** Demonstration accounts; defaults to Jon Do alone. */
  readonly accounts?: readonly DemoAccount[] | undefined;
}

export interface SimulationStart {
  readonly sessionKey: SimulationSigningKey;
  readonly accounts: readonly DemoAccount[];
}

/**
 * Throws `SimulatedWalletForbiddenError` when `listSimulationStartRefusals` gives any reason;
 * otherwise returns the key and the accounts the simulation runs with. An account that is a
 * demonstration account by its name but malformed otherwise is a `RangeError`.
 */
export function assertSimulationMayStart(options: SimulationStartOptions): SimulationStart {
  const sessionKey = options.sessionKey ?? SIMULATED_PLATFORM_DEV_KEY;
  const accounts = options.accounts ?? [JON_DO_DEMO_ACCOUNT];
  const refusals = listSimulationStartRefusals({ env: options.env ?? process.env, key: sessionKey, accounts });
  if (refusals.length > 0) {
    throw new SimulatedWalletForbiddenError(refusals);
  }
  const seen = new Set<string>();
  for (const account of accounts) {
    const checked = validate(demoAccountSchema, account);
    if (!checked.ok) {
      throw new RangeError(`simulated Bet360: malformed demonstration account (${checked.error.map((issue) => issue.path).join(', ')})`);
    }
    if (seen.has(account.playerId)) {
      throw new RangeError('simulated Bet360: a demonstration account is configured twice');
    }
    seen.add(account.playerId);
  }
  return { sessionKey: { keyId: sessionKey.keyId, secret: sessionKey.secret }, accounts: accounts.map((account) => ({ ...account })) };
}
