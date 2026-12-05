/**
 * Published DEVELOPMENT key of the wallet API: the key the local simulator accepts when
 * `WALLET_HMAC_KEY` is not set, and the key a service in SIMULATED mode signs with when it is
 * given none. NOT A SECRET: it starts with the development marker, so every service refuses it
 * outside development (D-097, lock 6). It lives here, outside `simulated/`, so that a service
 * can name it without importing the simulator.
 */
export const SIMULATOR_DEV_WALLET_KEY = {
  keyId: 'game-crash-dev',
  secret: 'dev-only-not-a-secret:shivala-simulated-wallet-api:v1',
} as const;

/**
 * Published DEVELOPMENT keys of the wallets of the two demonstration operators (J6-M2,
 * BACKOFFICE.md §8.3): one per operator, two different secrets, so that development too runs
 * with "one operator, one key". NOT SECRETS: the development marker makes every service refuse
 * them outside development (D-097).
 */
export const SIMULATOR_DEV_OPERATOR_WALLET_KEYS = {
  'demo-xof': { keyId: 'game-crash-dev-demo-xof', secret: 'dev-only-not-a-secret:shivala-simulated-wallet:demo-xof:v1' },
  'demo-eur': { keyId: 'game-crash-dev-demo-eur', secret: 'dev-only-not-a-secret:shivala-simulated-wallet:demo-eur:v1' },
} as const;
