/** Package version marker. */
export const VERSION = '0.0.0';

// J1-M1: contract of the wallet API (SPEC §6, docs/WALLET-API.md).
export * from './contract/index.js';

// J2-M2: signed HTTP client of the contract, and its report port (journal, measures, alerts).
export * from './client/index.js';

// J2-M2: simulated wallet, for tests and development only (refuses NODE_ENV=production).
export * from './simulated/index.js';
