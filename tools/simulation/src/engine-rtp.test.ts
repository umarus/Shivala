import { TEST_GAME_CONFIG } from '@shivala/protocol';
import type { GameConfig } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { defaultStrategies, expectedRtpOf, forcedCashoutCentsOf, payoutOf, runEngineRtp } from './engine-rtp.js';

/**
 * J2-S2 — the simulation that plays the REAL state machine of the engine. Short runs only here
 * (deterministic chain); the long ones are `npm run simulate:engine` and are reported in
 * docs/TEST-REPORT.md §10.
 */

const CONFIG: GameConfig = { ...TEST_GAME_CONFIG, growthRatePerMs: 0.003, bettingDurationMs: 1_000, crashedDurationMs: 100 };
const SALT = 'j2-s2-fictitious-public-salt';

describe('RTP through the engine (J2-S2)', () => {
  it('3 000 rounds: every decision of the engine is the one of the direct simulation, bet by bet, and every crash point is the oracle\'s', () => {
    const result = runEngineRtp({ rounds: 3_000, config: CONFIG, publicSalt: SALT, chainLabel: 'unit', strategies: defaultStrategies(CONFIG), prngSeed: 1 });
    expect(result.firstDisagreements).toEqual([]);
    expect(result.disagreements).toBe(0);
    expect(result.crashPointDisagreements).toBe(0);
    expect(result.ambiguous).toBe(0);
    expect(result.strategies.every((strategy) => strategy.bets === 3_000)).toBe(true);
    // Each fixed strategy is within its own 99 % interval of the RTP the rules predict.
    for (const strategy of result.strategies) {
      if (strategy.expectedRtp !== null && strategy.wins >= 30) {
        expect(strategy.rtpInterval.low, strategy.name).toBeLessThanOrEqual(strategy.expectedRtp);
        expect(strategy.rtpInterval.high, strategy.name).toBeGreaterThanOrEqual(strategy.expectedRtp);
      }
    }
    // The kinds of decision are the ones each strategy can get.
    const kinds = Object.fromEntries(result.strategies.map((strategy) => [strategy.name, Object.keys(strategy.decisionsByKind).sort()]));
    expect(kinds['auto 2.00x']).toEqual(['AUTO']);
    expect(kinds['manual at the instant of 2.00x']).toEqual(['MANUAL']);
    expect(kinds[`auto 100x, stake ${String(CONFIG.maxBet)} (maximum payout)`]).toEqual(['MAX_PAYOUT']);
  });

  it('with a low maximum multiplier, a bet that never cashes out is paid at the maximum when the round reaches it (D-019), and only then', () => {
    const config: GameConfig = { ...CONFIG, maxMultiplierCents: 300 };
    const result = runEngineRtp({ rounds: 2_000, config, publicSalt: SALT, chainLabel: 'unit-max', strategies: [{ kind: 'HOLD', name: 'hold', stake: 100 }], prngSeed: 1 });
    const [hold] = result.strategies;
    expect(result.disagreements).toBe(0);
    expect(hold?.wins).toBe(result.roundsAtMaximum);
    expect(hold?.decisionsByKind).toEqual({ MAX_MULTIPLIER: result.roundsAtMaximum });
    expect(hold?.paid).toBe(result.roundsAtMaximum * 300);
    expect(result.roundsAtMaximum).toBeGreaterThan(500);
  });

  it('the arithmetic of the caps: forced cashout at the first hundredth that reaches the maximum payout, gain never above it', () => {
    expect(forcedCashoutCentsOf(100_000, 5_000_000)).toBe(5_000);
    expect(forcedCashoutCentsOf(70_000, 5_000_000)).toBe(7_143);
    expect(payoutOf(70_000, 7_143, 5_000_000)).toBe(5_000_000);
    expect(payoutOf(70_000, 7_142, 5_000_000)).toBe(4_999_400);
    expect(payoutOf(1_333, 150, 5_000_000)).toBe(1_999);
    // An automatic target pays 97 % whatever the target; a manual cashout sent at the instant of
    // 2.00x needs the round to go strictly beyond: 2.00 x 0.97 / 2.01.
    expect(expectedRtpOf({ kind: 'AUTO', name: 'a', stake: 1_000, targetCents: 200 }, CONFIG)).toBeCloseTo(0.97, 12);
    expect(expectedRtpOf({ kind: 'MANUAL_AT', name: 'm', stake: 1_000, atCents: 200 }, CONFIG)).toBeCloseTo((2 * 0.97) / 2.01, 12);
  });
});
