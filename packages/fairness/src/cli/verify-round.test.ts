import { describe, expect, it } from 'vitest';

import { loadVectorJson } from '../test-support/load-vectors.js';
import { parseChainVector } from '../vectors.js';
import {
  EXIT_USAGE,
  EXIT_VERIFICATION_FAILED,
  EXIT_VERIFIED,
  parseMultiplierToCents,
  runVerifyRoundCli,
} from './verify-round.js';

const chain = parseChainVector(loadVectorJson('chain.json'));

function round(index: number): (typeof chain.rounds)[number] {
  const value = chain.rounds[index];
  if (value === undefined) {
    throw new Error(`missing round ${index} in chain vector`);
  }
  return value;
}

function args(seed: string, previousSeed: string, extra: readonly string[] = []): string[] {
  return [
    '--seed',
    seed,
    '--previous-seed',
    previousSeed,
    '--salt',
    chain.publicSalt,
    '--house-edge-bps',
    String(chain.houseEdgeBps),
    '--max-multiplier-cents',
    String(chain.maxMultiplierCents),
    ...extra,
  ];
}

describe('verify-round command line (J1-K2)', () => {
  it('prints the expected crash point and "chaîne valide" for a test round, exit code 0', () => {
    const result = runVerifyRoundCli(args(round(8).seed, round(7).seed, ['--crash-point', '24.51']));
    expect(round(8).crashPointCents).toBe(2451);
    expect(result.exitCode).toBe(EXIT_VERIFIED);
    expect(result.stdout).toContain('chaîne valide');
    expect(result.stdout).toContain('24,51x (2451 centièmes)');
    expect(result.stdout).toContain('conforme');
    expect(result.stdout).toContain('Résultat : manche vérifiée');
    expect(result.stderr).toBe('');
  });

  it('verifies the first round against the published commitment, without a claimed crash point', () => {
    const result = runVerifyRoundCli(args(round(0).seed, chain.commitment));
    expect(result.exitCode).toBe(EXIT_VERIFIED);
    expect(result.stdout).toContain('chaîne valide');
    expect(result.stdout).toContain(`(${round(0).crashPointCents} centièmes)`);
  });

  it('fails with a non-zero exit code when the seed is altered', () => {
    const altered = `${round(8).seed.slice(0, -1)}${round(8).seed.endsWith('0') ? '1' : '0'}`;
    const result = runVerifyRoundCli(args(altered, round(7).seed, ['--crash-point', '24.51']));
    expect(result.exitCode).toBe(EXIT_VERIFICATION_FAILED);
    expect(result.stdout).toContain('CHAÎNE INVALIDE');
    expect(result.stdout).toContain('ÉCHEC DE LA VÉRIFICATION');
    expect(result.stdout).not.toContain('chaîne valide');
  });

  it('fails when the announced crash point differs from the recomputed one', () => {
    const result = runVerifyRoundCli(args(round(8).seed, round(7).seed, ['--crash-point', '24.52']));
    expect(result.exitCode).toBe(EXIT_VERIFICATION_FAILED);
    expect(result.stdout).toContain('chaîne valide');
    expect(result.stdout).toContain('NON CONFORME');
  });

  it('reports invalid or missing arguments with exit code 2', () => {
    expect(runVerifyRoundCli([]).exitCode).toBe(EXIT_USAGE);
    expect(runVerifyRoundCli(['--seed', 'abcd']).exitCode).toBe(EXIT_USAGE);
    expect(runVerifyRoundCli(args('xyz', round(7).seed)).exitCode).toBe(EXIT_USAGE);
    expect(runVerifyRoundCli(['--unknown', '1']).exitCode).toBe(EXIT_USAGE);
    expect(runVerifyRoundCli(args(round(8).seed, round(7).seed, ['--seed', round(8).seed])).exitCode).toBe(EXIT_USAGE);
    expect(runVerifyRoundCli(args(round(8).seed, round(7).seed, ['--crash-point'])).exitCode).toBe(EXIT_USAGE);
    expect(runVerifyRoundCli(args(round(8).seed, round(7).seed, ['--crash-point', '2.345'])).exitCode).toBe(EXIT_USAGE);
    const missingSalt = args(round(8).seed, round(7).seed).filter((_, i) => i !== 4 && i !== 5);
    const result = runVerifyRoundCli(missingSalt);
    expect(result.exitCode).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('--salt');
  });

  it('prints the usage on --help', () => {
    const result = runVerifyRoundCli(['--help']);
    expect(result.exitCode).toBe(EXIT_VERIFIED);
    expect(result.stdout).toContain('Usage');
  });
});

describe('parseMultiplierToCents', () => {
  it('parses a displayed multiplier without floating-point arithmetic', () => {
    expect(parseMultiplierToCents('2.37')).toBe(237);
    expect(parseMultiplierToCents('2,37')).toBe(237);
    expect(parseMultiplierToCents('2.3')).toBe(230);
    expect(parseMultiplierToCents('2')).toBe(200);
    expect(parseMultiplierToCents('1000.00x')).toBe(100_000);
    expect(parseMultiplierToCents('1.15')).toBe(115);
    expect(parseMultiplierToCents('0.29')).toBe(29);
  });
});
