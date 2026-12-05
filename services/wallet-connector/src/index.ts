/** Package version marker. */
export const VERSION = '0.0.0';

// J1-M1: contract of the wallet API (SPEC §6, docs/WALLET-API.md).
export * from './contract/index.js';

// J2-M2: signed HTTP client of the contract, and its report port (journal, measures, alerts).
export * from './client/index.js';

// J3-M1: the published development key of the wallet API (a public constant, no simulator code).
export { SIMULATOR_DEV_OPERATOR_WALLET_KEYS, SIMULATOR_DEV_WALLET_KEY } from './dev-wallet-key.js';

// J2-M2: simulated wallet, for tests and development only (D-097: it refuses to be created
// outside NODE_ENV=development|test with BET360_INTEGRATION_MODE=simulated).
// J3-M0: the simulated Bet360 PLATFORM (session tokens, `POST /sim/session`) is NOT exported
// here: `@shivala/wallet-connector/simulated` only.
export * from './simulated/ledger.js';
export { SimulatedWalletForbiddenError } from './simulated/guards.js';
export { createSimulatedWallet } from './simulated/simulated-wallet.js';
export type {
  ReceivedWalletRequest,
  SimulatedAnswer,
  SimulatedFault,
  SimulatedFaultRule,
  SimulatedWallet,
  SimulatedWalletOptions,
} from './simulated/simulated-wallet.js';

// J3-M2: the statement of a wallet (what the daily reconciliation reads; P-9 open).
export * from './statement.js';
