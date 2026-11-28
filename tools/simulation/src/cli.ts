/**
 * RTP simulator, command line entry point (PLAN J1-S3).
 * Run with: npm run simulate -w @shivala/simulation -- --rounds 1000000
 */
import { performance } from 'node:perf_hooks';
import process from 'node:process';

import { USAGE, parseCliOptions } from './cli-options.js';
import { formatJsonReport, formatTextReport } from './report.js';
import { createTerminalSeed, ephemeralSeedChain } from './seed-chain.js';
import { runSimulation } from './simulate.js';
import { createCrossCheckedSource, createSource } from './sources.js';

function main(argv: readonly string[]): number {
  const options = parseCliOptions(argv);
  if (options.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  const drawParameters = {
    houseEdge: options.houseEdge,
    maxMultiplierCents: options.maxMultiplierCents,
    publicSalt: options.publicSalt,
  };
  const primary = createSource(options.source, drawParameters);
  const crossChecked = options.crossCheck
    ? createCrossCheckedSource(primary, createSource(options.source === 'reference' ? 'fairness' : 'reference', drawParameters))
    : null;
  const source = crossChecked ?? primary;
  const terminalSeed = createTerminalSeed(options.chainLabel ?? undefined);
  const startedAtMs = performance.now();
  const result = runSimulation(ephemeralSeedChain(options.rounds, terminalSeed), source, {
    houseEdge: options.houseEdge,
    maxMultiplierCents: options.maxMultiplierCents,
    targetsCents: options.targetsCents,
    tieRule: options.tieRule,
  });
  const metadata = {
    chainLabel: options.chainLabel,
    publicSalt: options.publicSalt,
    elapsedMs: Math.round(performance.now() - startedAtMs),
    crossCheck: crossChecked?.summary() ?? null,
  };
  process.stdout.write(options.json ? formatJsonReport(result, metadata) : formatTextReport(result, metadata));
  return metadata.crossCheck !== null && metadata.crossCheck.mismatches > 0 ? 1 : 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`simulate: ${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
  process.exitCode = 2;
}
