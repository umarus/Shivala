/**
 * RTP through the engine, command line entry point (PLAN J2-S2).
 * Run with: npm run simulate:engine -w @shivala/simulation -- --rounds 1000000 [--caps off] [--chain-label x] [--json]
 */
import { performance } from 'node:perf_hooks';
import process from 'node:process';

import { TEST_GAME_CONFIG } from '@shivala/protocol';
import type { GameConfig } from '@shivala/protocol';

import { defaultStrategies, runEngineRtp } from './engine-rtp.js';

const USAGE = `Usage: simulate:engine [--rounds N] [--caps on|off] [--chain-label LABEL] [--json]

Plays N rounds on the real state machine of the engine (simulated clock) with fixed strategies
and prints, per strategy, the measured RTP with its 99 % confidence interval, the RTP the rules
predict, and the number of bets whose outcome differs from the tester's direct simulation.

  --rounds       number of rounds (default 100000)
  --caps on      maximum multiplier 1000x and maximum payout 5 000 000 (test configuration; default)
  --caps off     both caps pushed out of reach (maximum multiplier 1 000 000x, payout 10^15)
  --chain-label  label the throwaway seed chain is derived from (default "j2-s2")
  --json         JSON output
`;

function main(argv: readonly string[]): number {
  let rounds = 100_000;
  let caps = true;
  let chainLabel = 'j2-s2';
  let json = false;
  for (let at = 0; at < argv.length; at += 1) {
    const flag = argv[at];
    const value = argv[at + 1];
    if (flag === '--json') {
      json = true;
    } else if (flag === '--rounds' && value !== undefined && /^[1-9][0-9]{0,8}$/.test(value)) {
      rounds = Number(value);
      at += 1;
    } else if (flag === '--caps' && (value === 'on' || value === 'off')) {
      caps = value === 'on';
      at += 1;
    } else if (flag === '--chain-label' && value !== undefined && value !== '') {
      chainLabel = value;
      at += 1;
    } else {
      process.stderr.write(USAGE);
      return 2;
    }
  }
  // The curve only sets the instants: a fast one keeps the simulated instants small.
  const base: GameConfig = { ...TEST_GAME_CONFIG, growthRatePerMs: 0.003, bettingDurationMs: 1_000, crashedDurationMs: 100 };
  const config: GameConfig = caps ? base : { ...base, maxMultiplierCents: 100_000_000, maxPayoutPerBet: 1_000_000_000_000_000, maxRoundExposure: 9_000_000_000_000_000 };
  const startedAt = performance.now();
  const result = runEngineRtp({ rounds, config, publicSalt: 'j2-s2-fictitious-public-salt', chainLabel, strategies: defaultStrategies(config), prngSeed: 20_261_130 });
  const seconds = (performance.now() - startedAt) / 1_000;
  if (json) {
    process.stdout.write(`${JSON.stringify({ caps, chainLabel, seconds, config: { houseEdgeBps: config.houseEdgeBps, maxMultiplierCents: config.maxMultiplierCents, maxPayoutPerBet: config.maxPayoutPerBet }, ...result })}\n`);
    return result.disagreements === 0 && result.crashPointDisagreements === 0 ? 0 : 1;
  }
  const percent = (value: number): string => `${(value * 100).toFixed(3)} %`;
  const lines = [
    `RTP through the engine — ${String(result.rounds)} rounds, caps ${caps ? 'ON (1000x, 5 000 000)' : 'OFF'}, chain "${chainLabel}", ${seconds.toFixed(1)} s`,
    `engine events: ${String(result.events)}; rounds at 1.00x: ${String(result.roundsAtFloor)}; rounds at the maximum multiplier: ${String(result.roundsAtMaximum)}`,
    `bets that differ from the direct simulation: ${String(result.disagreements)}; crash points that differ from the oracle: ${String(result.crashPointDisagreements)}; left out (boundary): ${String(result.ambiguous)}`,
    '',
    ...result.strategies.map(
      (strategy) =>
        `${strategy.name.padEnd(52)} RTP ${percent(strategy.rtp)}  CI99 [${percent(strategy.rtpInterval.low)}, ${percent(strategy.rtpInterval.high)}]  predicted ${strategy.expectedRtp === null ? 'n/a' : percent(strategy.expectedRtp)}  wins ${String(strategy.wins)}/${String(strategy.bets)}  ${JSON.stringify(strategy.decisionsByKind)}`,
    ),
    ...result.firstDisagreements,
  ];
  process.stdout.write(`${lines.join('\n')}\n`);
  return result.disagreements === 0 && result.crashPointDisagreements === 0 ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
