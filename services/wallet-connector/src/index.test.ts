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

  it('exports the simulated Bet360 platform from the simulated entry ONLY (J3-M0): the main entry cannot issue or sign a session token', async () => {
    const simulated = await import('@shivala/wallet-connector/simulated');
    const main: Record<string, unknown> = await import('./index.js');
    for (const name of ['createSimulatedBet360', 'createSimulatedPlatform', 'signSimulatedSessionToken', 'verifySimulatedSessionToken', 'startSimulatorFromEnv', 'assertSimulationMayStart'] as const) {
      expect(typeof simulated[name], name).toBe('function');
      expect(main[name], name).toBeUndefined();
    }
    expect(Object.keys(main).filter((name) => /platform|token|bet360/i.test(name))).toEqual(['SESSION_TOKEN_MAX_LENGTH', 'sessionTokenSchema']);
  });
});
