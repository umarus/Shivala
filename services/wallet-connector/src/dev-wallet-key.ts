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
