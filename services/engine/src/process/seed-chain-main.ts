import { createSystemClock } from '../clock.js';
import { runSeedChainCli } from './seed-chain-cli.js';

/** Executable of `npm run seed-chain:demo -w @shivala/engine`. Everything is in `seed-chain-cli.ts`. */
process.exitCode = await runSeedChainCli({
  args: process.argv.slice(2),
  env: process.env,
  cwd: process.cwd(),
  nowMs: createSystemClock().wallClockMs(),
  writeLine: (line) => {
    process.stdout.write(`${line}\n`);
  },
});
