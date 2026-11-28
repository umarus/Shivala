import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { parseCliOptions } from './cli-options.js';
import { formatJsonReport, formatTextReport } from './report.js';
import { createTerminalSeed, ephemeralSeedChain } from './seed-chain.js';
import { runSimulation } from './simulate.js';
import { createReferenceSource } from './sources.js';

const WORKSPACE_DIRECTORY = fileURLToPath(new URL('..', import.meta.url));

describe('simulator command line', () => {
  it('has the defaults of PLAN J1-S3', () => {
    expect(parseCliOptions([])).toEqual({
      help: false,
      rounds: 1_000_000,
      houseEdge: '0.03',
      maxMultiplierCents: 100_000,
      targetsCents: [101, 200, 1_000, 10_000],
      tieRule: 'win',
      source: 'reference',
      crossCheck: false,
      publicSalt: 'shivala-simulation-salt-not-a-real-block-hash',
      chainLabel: null,
      json: false,
    });
  });

  it('parses every option', () => {
    expect(
      parseCliOptions(['--rounds', '500', '--house-edge', '0.01', '--max-multiplier', '50.5', '--targets', '1.5, 3', '--tie-rule', 'lose', '--source', 'fairness', '--cross-check', '--salt', 's', '--chain-label', 'x', '--json']),
    ).toMatchObject({ rounds: 500, houseEdge: '0.01', maxMultiplierCents: 5_050, targetsCents: [150, 300], tieRule: 'lose', source: 'fairness', crossCheck: true, publicSalt: 's', chainLabel: 'x', json: true });
  });

  it('rejects invalid options', () => {
    expect(() => parseCliOptions(['--rounds', '0'])).toThrow(RangeError);
    expect(() => parseCliOptions(['--rounds', '1e6'])).toThrow(RangeError);
    expect(() => parseCliOptions(['--house-edge', '1.5'])).toThrow(RangeError);
    expect(() => parseCliOptions(['--targets', '2,abc'])).toThrow(RangeError);
    expect(() => parseCliOptions(['--tie-rule', 'maybe'])).toThrow(RangeError);
    expect(() => parseCliOptions(['--source', 'other'])).toThrow(RangeError);
    expect(() => parseCliOptions(['--unknown'])).toThrow();
  });

  it('renders a text report and a JSON report without any seed', () => {
    const terminalSeed = createTerminalSeed('report-unit-test');
    const chain = [...ephemeralSeedChain(2_000, terminalSeed)];
    const result = runSimulation(chain, createReferenceSource({ houseEdge: '0.03', maxMultiplierCents: 100_000, publicSalt: 's' }), {
      houseEdge: '0.03',
      maxMultiplierCents: 100_000,
      targetsCents: [101, 200],
      tieRule: 'win',
    });
    const metadata = { chainLabel: 'report-unit-test', publicSalt: 's', elapsedMs: 12, crossCheck: null };
    const text = formatTextReport(result, metadata);
    expect(text).toContain('source            : reference');
    expect(text).toContain('99 % CI');
    expect(text).toContain('Share of rounds stopped at 1.00x');
    expect(text).not.toContain('cross-check');
    const mismatch = { roundIndex: 7, seed: 'cd'.repeat(32), primaryCents: 150, otherCents: 151 };
    const agreeing = formatTextReport(result, { ...metadata, crossCheck: { primary: 'reference', other: 'fairness', rounds: 2_000, mismatches: 0, firstMismatches: [] } });
    expect(agreeing).toContain('disagreements     : 0 (identical round for round)');
    const differing = formatTextReport(result, { ...metadata, crossCheck: { primary: 'reference', other: 'fairness', rounds: 2_000, mismatches: 1, firstMismatches: [mismatch] } });
    expect(differing).toContain('THE TWO SOURCES DIFFER');
    expect(differing).toContain(`round 7 seed ${'cd'.repeat(32)}: reference=150 fairness=151 (cents)`);
    const json = formatJsonReport(result, metadata);
    expect(JSON.parse(json)).toMatchObject({ tool: '@shivala/simulation', source: 'reference', rounds: 2_000, chainLabel: 'report-unit-test' });
    for (const seed of chain.slice(0, 50)) {
      expect(text).not.toContain(seed);
      expect(json).not.toContain(seed);
    }
  });

  it('runs end to end through the npm "simulate" script command line (JSON output)', () => {
    const manifest: unknown = JSON.parse(readFileSync(`${WORKSPACE_DIRECTORY}package.json`, 'utf8'));
    const script =
      typeof manifest === 'object' && manifest !== null && 'scripts' in manifest && typeof manifest.scripts === 'object' && manifest.scripts !== null && 'simulate' in manifest.scripts
        ? manifest.scripts.simulate
        : undefined;
    if (typeof script !== 'string') {
      throw new Error('package.json has no "simulate" script');
    }
    const [command, ...scriptArguments] = script.split(' ');
    expect(command).toBe('node');
    const output = execFileSync(process.execPath, [...scriptArguments, '--rounds', '3000', '--chain-label', 'cli-unit-test', '--json'], {
      cwd: WORKSPACE_DIRECTORY,
      encoding: 'utf8',
    });
    const parsed: unknown = JSON.parse(output);
    expect(parsed).toMatchObject({ source: 'reference', rounds: 3_000, parameters: { houseEdge: '0.03', maxMultiplierCents: 100_000 }, crossCheck: null });
    const crossChecked: unknown = JSON.parse(
      execFileSync(process.execPath, [...scriptArguments, '--rounds', '3000', '--chain-label', 'cli-unit-test', '--source', 'fairness', '--cross-check', '--json'], {
        cwd: WORKSPACE_DIRECTORY,
        encoding: 'utf8',
      }),
    );
    expect(crossChecked).toMatchObject({
      source: 'fairness',
      rounds: 3_000,
      crossCheck: { primary: 'fairness', other: 'reference', rounds: 3_000, mismatches: 0, firstMismatches: [] },
    });
    expect({ ...Object(crossChecked), source: null, crossCheck: null, elapsedMs: null }).toEqual({ ...Object(parsed), source: null, crossCheck: null, elapsedMs: null });
  });
});
