export * from './guards.js';
export * from './ledger.js';
export * from './platform.js';
export * from './session-token.js';
export { createSimulatedWallet, resolveSimulatedSettings } from './simulated-wallet.js';
export type {
  ReceivedWalletRequest,
  SimulatedAnswer,
  SimulatedFault,
  SimulatedFaultRule,
  SimulatedWallet,
  SimulatedWalletOptions,
} from './simulated-wallet.js';
export * from './simulated-bet360.js';

// J3-M1: development tool, the balance of a demonstration player read at the simulated wallet.
export type { DemoBalance } from './balance.js';
export { readDemoBalance } from './balance.js';

// J6-M2: the simulated OPERATORS of the multi-operator platform (demo-xof, demo-eur), contract 1.1.
export * from './simulated-operators.js';
