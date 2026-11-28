#!/usr/bin/env node
/**
 * Executable wrapper of the round verification tool. Node only.
 * Run it with: npm run verify-round -w @shivala/fairness -- --seed ... (see README.md).
 */
import { runVerifyRoundCli } from './verify-round.js';

const result = runVerifyRoundCli(process.argv.slice(2));
if (result.stdout !== '') {
  process.stdout.write(result.stdout);
}
if (result.stderr !== '') {
  process.stderr.write(result.stderr);
}
process.exitCode = result.exitCode;
