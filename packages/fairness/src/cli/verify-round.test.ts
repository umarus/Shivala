import { describe, expect, it } from 'vitest';

import { loadVectorJson } from '../test-support/load-vectors.js';
import { parseChainVector } from '../vectors.js';
import {
  EXIT_CHAIN_ONLY,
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

  it('without a claimed crash point: checks the chain link only, distinct label, exit code 3 (D-052)', () => {
    const result = runVerifyRoundCli(args(round(0).seed, chain.commitment));
    expect(EXIT_CHAIN_ONLY).toBe(3);
    expect(result.exitCode).toBe(EXIT_CHAIN_ONLY);
    expect(result.stdout).toContain('chaîne valide');
    expect(result.stdout).toContain(`(${round(0).crashPointCents} centièmes)`);
    expect(result.stdout).toContain('Résultat : chaînage vérifié ; point d’arrêt recalculé, non comparé');
    expect(result.stdout).not.toContain('manche vérifiée');
  });

  it('EC-20: example seeds, edge 500 instead of 300, no --crash-point: not "manche vérifiée", exit code 3', () => {
    const wrongEdge = args(round(8).seed, round(7).seed).map((value, i) => (i === 7 ? '500' : value));
    const blind = runVerifyRoundCli(wrongEdge);
    expect(blind.stdout).toContain('24,01x (2401 centièmes)');
    expect(blind.stdout).not.toContain('manche vérifiée');
    expect(blind.exitCode).toBe(3);
    // With the published crash point, the wrong edge is a failure; with the right edge, a success.
    const compared = runVerifyRoundCli([...wrongEdge, '--crash-point', '24.51']);
    expect(compared.exitCode).toBe(EXIT_VERIFICATION_FAILED);
    expect(compared.stdout).toContain('NON CONFORME');
    expect(compared.stdout).toContain('ÉCHEC DE LA VÉRIFICATION');
    expect(compared.stdout).not.toContain('manche vérifiée');
    expect(runVerifyRoundCli(args(round(8).seed, round(7).seed, ['--crash-point', '24.51'])).exitCode).toBe(0);
  });

  it('a broken chain link without --crash-point is a failure (exit code 1), not exit code 3', () => {
    const result = runVerifyRoundCli(args(round(8).seed, round(5).seed));
    expect(result.exitCode).toBe(EXIT_VERIFICATION_FAILED);
    expect(result.stdout).toContain('ÉCHEC DE LA VÉRIFICATION');
    expect(result.stdout).not.toContain('chaînage vérifié');
  });

  it('always recalls the parameters used: salt, edge, maximum multiplier', () => {
    const outputs = [
      runVerifyRoundCli(args(round(8).seed, round(7).seed, ['--crash-point', '24.51'])),
      runVerifyRoundCli(args(round(8).seed, round(7).seed)),
      runVerifyRoundCli(args(round(8).seed, round(7).seed, ['--crash-point', '24.52'])),
      runVerifyRoundCli(args(round(8).seed, round(5).seed)),
    ];
    for (const { stdout } of outputs) {
      expect(stdout).toContain(`sel public             : ${chain.publicSalt}`);
      expect(stdout).toContain(`marge                  : ${String(chain.houseEdgeBps)} points de base`);
      expect(stdout).toContain(`(${String(chain.maxMultiplierCents)} centièmes)`);
    }
  });

  it('prints exactly one result line, and "manche vérifiée" only with exit code 0', () => {
    const runs = [
      runVerifyRoundCli(args(round(8).seed, round(7).seed, ['--crash-point', '24.51'])),
      runVerifyRoundCli(args(round(8).seed, round(7).seed)),
      runVerifyRoundCli(args(round(8).seed, round(7).seed, ['--crash-point', '24.52'])),
      runVerifyRoundCli(args(round(8).seed, round(5).seed, ['--crash-point', '24.51'])),
    ];
    expect(runs.map((run) => run.exitCode)).toEqual([0, 3, 1, 1]);
    for (const run of runs) {
      expect(run.stdout.split('\n').filter((line) => line.startsWith('Résultat :'))).toHaveLength(1);
      expect(run.stdout.includes('manche vérifiée')).toBe(run.exitCode === 0);
    }
  });

  it('documents the four exit codes in the usage text', () => {
    const usage = runVerifyRoundCli(['--help']).stdout;
    expect(usage).toContain('0 manche vérifiée');
    expect(usage).toContain('3 chaînage vérifié');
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
