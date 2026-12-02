import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import path from 'node:path';

import { buildSeedChain, generateOriginSeed, SEED_HEX_LENGTH } from '@shivala/fairness';
import type { SeedChain } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';

import { isoTimestamp } from '../clock.js';
import type { EngineLogger } from '../logger.js';
import { EngineStartupError } from '../seed-source.js';
import { MAX_DEVELOPMENT_CHAIN_LENGTH } from './config.js';
import type { SeedChainSetting } from './config.js';

/**
 * Where the engine process gets its seed chain (PLAN J3-K2; SPEC §4). THE CHAIN IS THE SECRET
 * OF THE GAME: who holds its origin seed knows every crash point to come.
 *
 * - `vault`: the secret vault, through `SeedVault`. The only source outside development. No
 *   real vault is implemented in this repository: without one, the engine refuses to start.
 * - `file` (development): a chain file written by `writeDemoSeedChainFile` (`npm run
 *   seed-chain:demo`). Fictitious stakes only. It survives a restart of the engine, which is
 *   what a takeover needs (the engine that starts must hold the chain of the round left).
 * - `ephemeral` (development): a chain made up at start-up and lost with the process.
 *
 * EVERY ACCESS IS LOGGED (`seed_chain_loaded`): source, length and public commitment — never
 * the origin seed, never a seed. From then on the chain lives in the memory of the engine
 * only; each seed taken out of it is logged by the machine with its index (`round_opened`,
 * `round_taken_over`), never its value.
 */

/** Reading interface of the secret vault. To be implemented with the real vault (J5). */
export interface SeedVault {
  /** The origin seed (64 hexadecimal characters) and the length of the chain in use. SECRET. */
  readSeedChain(): Promise<{ readonly originSeed: string; readonly length: number }>;
}

export const DEMO_CHAIN_FORMAT = 'shivala-demo-seed-chain';
export const DEMO_CHAIN_VERSION = 1;
export const DEFAULT_DEMO_CHAIN_LENGTH = 100_000;
export const DEFAULT_DEMO_CHAIN_FILE = 'seed-chain.demo.json';

/**
 * A chain file may only bear a name the repository ignores (`.gitignore`: `seed-chain*.json`,
 * `*.seed`): it can then not be committed by mistake.
 */
export function isIgnoredChainFileName(file: string): boolean {
  const name = path.basename(file);
  return /^seed-chain.*\.json$/.test(name) || /\.seed$/.test(name);
}

/** What is safe to print about a chain. */
export interface ChainPublicInfo {
  readonly length: number;
  readonly commitment: string;
}

function fingerprintOf(seedHex: string): string {
  return createHash('sha256').update(Buffer.from(seedHex, 'hex')).digest('hex');
}

function isSeedHex(value: unknown): value is string {
  return typeof value === 'string' && value.length === SEED_HEX_LENGTH && /^[0-9a-f]+$/.test(value);
}

function isChainLength(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= MAX_DEVELOPMENT_CHAIN_LENGTH;
}

/**
 * Generates a DEMONSTRATION chain and writes it to `file`. Refuses to replace an existing file:
 * replacing the chain of a game in progress breaks it. The file is readable by its owner only.
 * Returns public information; the origin seed is in the file and nowhere else.
 */
export async function writeDemoSeedChainFile(file: string, length: number, nowMs: number): Promise<ChainPublicInfo> {
  if (!isIgnoredChainFileName(file)) {
    throw new EngineStartupError('SEED_CHAIN_FILE_NAME_REFUSED', 'the file must be named seed-chain*.json or *.seed, which the repository ignores');
  }
  if (!isChainLength(length)) {
    throw new EngineStartupError('SEED_CHAIN_LENGTH_INVALID', `the length must be an integer in [1, ${String(MAX_DEVELOPMENT_CHAIN_LENGTH)}]`);
  }
  const originSeed = generateOriginSeed();
  const chain = buildSeedChain(originSeed, length, { hash: nodeHashProvider });
  const content = {
    format: DEMO_CHAIN_FORMAT,
    version: DEMO_CHAIN_VERSION,
    warning: 'DEMONSTRATION ONLY. Whoever reads this file knows every crash point of the chain. Never commit it, never use it with real money.',
    createdAt: isoTimestamp(nowMs),
    length,
    commitment: chain.commitment,
    originSeed,
  };
  let handle;
  try {
    // Created, never replaced; owner read/write only.
    handle = await open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new EngineStartupError(code === 'EEXIST' ? 'SEED_CHAIN_FILE_EXISTS' : 'SEED_CHAIN_FILE_NOT_WRITABLE', 'the chain file was not written');
  }
  try {
    await handle.writeFile(`${JSON.stringify(content, null, 2)}\n`, 'utf8');
  } finally {
    await handle.close();
  }
  return { length, commitment: chain.commitment };
}

/** Reads a chain file. Throws `EngineStartupError`; no message quotes the content of the file. */
export async function readSeedChainFile(file: string): Promise<SeedChain> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    throw new EngineStartupError('SEED_CHAIN_FILE_UNREADABLE', 'the chain file cannot be read');
  }
  let content: unknown;
  try {
    content = JSON.parse(text);
  } catch {
    content = undefined;
  }
  if (typeof content !== 'object' || content === null) {
    throw new EngineStartupError('SEED_CHAIN_FILE_INVALID', 'the chain file is not a JSON object');
  }
  const { format, version, originSeed, length, commitment } = content as Record<string, unknown>;
  if (format !== DEMO_CHAIN_FORMAT || version !== DEMO_CHAIN_VERSION || !isSeedHex(originSeed) || !isChainLength(length) || !isSeedHex(commitment)) {
    throw new EngineStartupError('SEED_CHAIN_FILE_INVALID', 'the chain file does not have the expected fields');
  }
  const chain = buildSeedChain(originSeed, length, { hash: nodeHashProvider });
  // The commitment written with the chain: a file damaged or edited by hand is refused.
  if (chain.commitment !== commitment || fingerprintOf(chain.seedAt(0)) !== commitment) {
    throw new EngineStartupError('SEED_CHAIN_FILE_INVALID', 'the commitment of the chain file is not the one of its origin seed');
  }
  return chain;
}

export interface LoadSeedChainDeps {
  readonly logger: EngineLogger;
  /** The secret vault, when the process has one. */
  readonly vault?: SeedVault;
}

/** Loads the chain the configuration names, and logs the access. Throws `EngineStartupError`. */
export async function loadSeedChain(setting: SeedChainSetting, deps: LoadSeedChainDeps): Promise<SeedChain> {
  let chain: SeedChain;
  switch (setting.source) {
    case 'file':
      chain = await readSeedChainFile(setting.file);
      break;
    case 'ephemeral':
      chain = buildSeedChain(generateOriginSeed(), setting.length, { hash: nodeHashProvider });
      break;
    case 'vault': {
      if (deps.vault === undefined) {
        throw new EngineStartupError('SEED_VAULT_NOT_AVAILABLE', 'no secret vault is wired to this process: the seed chain cannot be read');
      }
      let secret: { readonly originSeed: string; readonly length: number };
      try {
        secret = await deps.vault.readSeedChain();
      } catch {
        throw new EngineStartupError('SEED_VAULT_READ_FAILED', 'the secret vault did not hand out the seed chain');
      }
      if (!isSeedHex(secret.originSeed) || !Number.isSafeInteger(secret.length) || secret.length < 1) {
        throw new EngineStartupError('SEED_VAULT_CONTENT_INVALID', 'what the secret vault handed out is not a seed chain');
      }
      chain = buildSeedChain(secret.originSeed, secret.length, { hash: nodeHashProvider });
      break;
    }
    default: {
      const unreachable: never = setting;
      throw new Error(`unknown seed chain source: ${String(unreachable)}`);
    }
  }
  deps.logger.info('seed_chain_loaded', { source: setting.source, length: chain.length, commitment: chain.commitment });
  return chain;
}
