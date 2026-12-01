import { describe, expect, it } from 'vitest';

import { VERSION } from './index.js';

describe('@shivala/wallet-connector skeleton', () => {
  it('exposes a version string', () => {
    expect(VERSION).toBe('0.0.0');
  });
});

describe('@shivala/wallet-connector/simulated', () => {
  it('exposes the simulated wallet under an entry of its own (review of wave 1), still re-exported by the main entry for now', async () => {
    const simulated = await import('@shivala/wallet-connector/simulated');
    const main = await import('./index.js');
    expect(typeof simulated.createSimulatedWallet).toBe('function');
    expect(simulated.createSimulatedWallet).toBe(main.createSimulatedWallet);
  });
});
