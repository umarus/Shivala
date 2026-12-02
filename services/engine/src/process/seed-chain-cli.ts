import path from 'node:path';

import { isDevelopmentEnvironment } from '@shivala/protocol';

import { EngineStartupError } from '../seed-source.js';
import type { Environment } from './config.js';
import { DEFAULT_DEMO_CHAIN_FILE, DEFAULT_DEMO_CHAIN_LENGTH, writeDemoSeedChainFile } from './seed-chain-store.js';

/**
 * `npm run seed-chain:demo -w @shivala/engine [-- --out <file>] [--length <n>]` (PLAN J3-K2):
 * generates a DEMONSTRATION seed chain for development and writes it to a file the engine reads
 * with `SEED_CHAIN_SOURCE=file`. It prints the path, the length and the public commitment —
 * never the origin seed. Development only: refused unless `NODE_ENV` is `development` or
 * `test`. An existing file is never replaced.
 */

export interface SeedChainCliDeps {
  readonly args: readonly string[];
  readonly env: Environment;
  /** Directory relative paths are resolved from. */
  readonly cwd: string;
  readonly nowMs: number;
  readonly writeLine: (line: string) => void;
}

const USAGE = 'usage: seed-chain:demo [--out <file named seed-chain*.json or *.seed>] [--length <number of rounds>]';

function parseArgs(args: readonly string[]): { readonly out: string; readonly length: number } | null {
  let out = DEFAULT_DEMO_CHAIN_FILE;
  let length = DEFAULT_DEMO_CHAIN_LENGTH;
  for (let i = 0; i < args.length; i += 1) {
    const value = args[i + 1];
    if (args[i] === '--out' && value !== undefined && value !== '' && !value.startsWith('--')) {
      out = value;
    } else if (args[i] === '--length' && value !== undefined && /^\d{1,9}$/.test(value)) {
      length = Number(value);
    } else {
      return null;
    }
    i += 1;
  }
  return { out, length };
}

/** Returns the exit code: 0 written, 64 refused (the reason is printed as a JSON line). */
export async function runSeedChainCli(deps: SeedChainCliDeps): Promise<number> {
  const say = (line: Record<string, string | number>): void => {
    deps.writeLine(JSON.stringify(line));
  };
  if (!isDevelopmentEnvironment(deps.env)) {
    say({ event: 'seed_chain_refused', code: 'DEMO_CHAIN_FORBIDDEN_OUTSIDE_DEVELOPMENT', detail: 'NODE_ENV must be development or test' });
    return 64;
  }
  const parsed = parseArgs(deps.args);
  if (parsed === null) {
    say({ event: 'seed_chain_refused', code: 'ARGUMENTS_INVALID', detail: USAGE });
    return 64;
  }
  const file = path.resolve(deps.cwd, parsed.out);
  try {
    const chain = await writeDemoSeedChainFile(file, parsed.length, deps.nowMs);
    say({ event: 'seed_chain_written', file, length: chain.length, commitment: chain.commitment, use: `SEED_CHAIN_SOURCE=file SEED_CHAIN_FILE=${file}` });
    return 0;
  } catch (error) {
    if (!(error instanceof EngineStartupError)) {
      throw error;
    }
    say({ event: 'seed_chain_refused', code: error.code, file });
    return 64;
  }
}
