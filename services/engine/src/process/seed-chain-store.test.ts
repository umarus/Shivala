import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildSeedChain } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import { afterAll, describe, expect, it } from 'vitest';

import { EngineStartupError } from '../seed-source.js';
import { fictitiousSeed } from '../testing/fixtures.js';
import { MemoryLogger } from '../testing/memory.js';
import { runSeedChainCli } from './seed-chain-cli.js';
import { DEFAULT_DEMO_CHAIN_FILE, isIgnoredChainFileName, loadSeedChain, readSeedChainFile, writeDemoSeedChainFile } from './seed-chain-store.js';

/** PLAN J3-K2 — where the process gets its seed chain; the demonstration chain file and its command. */

const dir = mkdtempSync(path.join(tmpdir(), 'shivala-chain-store-'));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function codeOf(call: () => Promise<unknown>): Promise<string | null> {
  try {
    await call();
    return null;
  } catch (error) {
    if (error instanceof EngineStartupError) return error.code;
    throw error;
  }
}

describe('the demonstration chain file', () => {
  it('is written once, for its owner only, and read back as the same chain', async () => {
    const file = path.join(dir, 'seed-chain.roundtrip.json');
    const info = await writeDemoSeedChainFile(file, 300, 1_893_456_000_000);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const content = JSON.parse(readFileSync(file, 'utf8')) as { originSeed: string; commitment: string; length: number; createdAt: string };
    expect(content).toMatchObject({ format: 'shivala-demo-seed-chain', version: 1, length: 300, commitment: info.commitment, createdAt: '2030-01-01T00:00:00.000Z' });
    // What the writer returns is public: the origin seed is in the file and nowhere else.
    expect(JSON.stringify(info)).not.toContain(content.originSeed);

    const chain = await readSeedChainFile(file);
    const expected = buildSeedChain(content.originSeed, 300, { hash: nodeHashProvider });
    expect(chain.commitment).toBe(expected.commitment);
    expect(chain.seedAt(299)).toBe(content.originSeed);
    expect(chain.seedAt(17)).toBe(expected.seedAt(17));

    // Never replaced: the chain of a game in progress must not change under it.
    expect(await codeOf(() => writeDemoSeedChainFile(file, 300, 0))).toBe('SEED_CHAIN_FILE_EXISTS');
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(content);
  });

  it('two chains generated are different', async () => {
    const a = await writeDemoSeedChainFile(path.join(dir, 'seed-chain.a.json'), 10, 0);
    const b = await writeDemoSeedChainFile(path.join(dir, 'seed-chain.b.json'), 10, 0);
    expect(a.commitment).not.toBe(b.commitment);
  });

  it('only bears a name the repository ignores', async () => {
    expect([DEFAULT_DEMO_CHAIN_FILE, 'seed-chain.json', '/x/y/seed-chain-2.json', 'demo.seed'].map(isIgnoredChainFileName)).toEqual([true, true, true, true]);
    expect(['chain.json', 'seed-chain.ts', 'seed-chain.json.bak', 'seedchain.json'].map(isIgnoredChainFileName)).toEqual([false, false, false, false]);
    expect(await codeOf(() => writeDemoSeedChainFile(path.join(dir, 'chain.json'), 10, 0))).toBe('SEED_CHAIN_FILE_NAME_REFUSED');
    expect(await codeOf(() => writeDemoSeedChainFile(path.join(dir, 'seed-chain.zero.json'), 0, 0))).toBe('SEED_CHAIN_LENGTH_INVALID');
    expect(await codeOf(() => writeDemoSeedChainFile(path.join(dir, 'no-such-dir', 'seed-chain.json'), 10, 0))).toBe('SEED_CHAIN_FILE_NOT_WRITABLE');
  });

  it('is refused when it is absent, damaged or edited — and the error never quotes its content', async () => {
    expect(await codeOf(() => readSeedChainFile(path.join(dir, 'seed-chain.absent.json')))).toBe('SEED_CHAIN_FILE_UNREADABLE');
    const origin = fictitiousSeed('store-origin');
    const good = { format: 'shivala-demo-seed-chain', version: 1, length: 20, commitment: buildSeedChain(origin, 20, { hash: nodeHashProvider }).commitment, originSeed: origin };
    const cases: [string, unknown][] = [
      ['not json', 'this is not JSON'],
      ['not an object', '[1, 2]'],
      ['another format', { ...good, format: 'something-else' }],
      ['another version', { ...good, version: 2 }],
      ['no origin seed', { ...good, originSeed: undefined }],
      ['uppercase seed', { ...good, originSeed: origin.toUpperCase() }],
      ['length 0', { ...good, length: 0 }],
      ['another length than the commitment was made for', { ...good, length: 21 }],
      ['another origin seed than the commitment was made for', { ...good, originSeed: fictitiousSeed('store-other') }],
    ];
    for (const [name, content] of cases) {
      const file = path.join(dir, `seed-chain.bad-${String(cases.findIndex(([label]) => label === name))}.json`);
      writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
      let message = '';
      try {
        await readSeedChainFile(file);
      } catch (error) {
        expect(error).toBeInstanceOf(EngineStartupError);
        message = `${(error as EngineStartupError).code} ${(error as Error).message}`;
      }
      expect(message, name).toMatch(/^SEED_CHAIN_FILE_INVALID /);
      expect(message, name).not.toContain(origin);
    }
  });
});

describe('loadSeedChain — every access to the chain is logged, never a seed', () => {
  it('file: the chain of the file; ephemeral: a new chain each time; the log names source, length and commitment only', async () => {
    const file = path.join(dir, 'seed-chain.load.json');
    await writeDemoSeedChainFile(file, 50, 0);
    const origin = (JSON.parse(readFileSync(file, 'utf8')) as { originSeed: string }).originSeed;
    const logger = new MemoryLogger();
    const fromFile = await loadSeedChain({ source: 'file', file }, { logger });
    const first = await loadSeedChain({ source: 'ephemeral', length: 40 }, { logger });
    const second = await loadSeedChain({ source: 'ephemeral', length: 40 }, { logger });
    expect(first.commitment).not.toBe(second.commitment);
    expect(logger.lines).toEqual([
      { level: 'info', event: 'seed_chain_loaded', context: { source: 'file', length: 50, commitment: fromFile.commitment } },
      { level: 'info', event: 'seed_chain_loaded', context: { source: 'ephemeral', length: 40, commitment: first.commitment } },
      { level: 'info', event: 'seed_chain_loaded', context: { source: 'ephemeral', length: 40, commitment: second.commitment } },
    ]);
    const logged = JSON.stringify(logger.lines);
    for (const seed of [origin, fromFile.seedAt(0), first.seedAt(0), first.seedAt(39), second.seedAt(0)]) {
      expect(logged).not.toContain(seed);
    }
  });

  it('vault: refused without a vault; read through the interface when there is one; a vault that fails or lies is refused', async () => {
    const logger = new MemoryLogger();
    expect(await codeOf(() => loadSeedChain({ source: 'vault' }, { logger }))).toBe('SEED_VAULT_NOT_AVAILABLE');
    const origin = fictitiousSeed('vault-origin');
    const chain = await loadSeedChain({ source: 'vault' }, { logger, vault: { readSeedChain: () => Promise.resolve({ originSeed: origin, length: 30 }) } });
    expect(chain.seedAt(29)).toBe(origin);
    expect(logger.lines).toEqual([{ level: 'info', event: 'seed_chain_loaded', context: { source: 'vault', length: 30, commitment: chain.commitment } }]);
    expect(await codeOf(() => loadSeedChain({ source: 'vault' }, { logger, vault: { readSeedChain: () => Promise.reject(new Error(origin)) } }))).toBe('SEED_VAULT_READ_FAILED');
    expect(await codeOf(() => loadSeedChain({ source: 'vault' }, { logger, vault: { readSeedChain: () => Promise.resolve({ originSeed: 'short', length: 30 }) } }))).toBe('SEED_VAULT_CONTENT_INVALID');
    expect(JSON.stringify(logger.lines)).not.toContain(origin);
  });
});

describe('runSeedChainCli — npm run seed-chain:demo', () => {
  const cli = async (args: readonly string[], env: Record<string, string> = { NODE_ENV: 'development' }): Promise<{ code: number; lines: Record<string, unknown>[] }> => {
    const lines: Record<string, unknown>[] = [];
    const code = await runSeedChainCli({ args, env, cwd: dir, nowMs: 0, writeLine: (line) => lines.push(JSON.parse(line) as Record<string, unknown>) });
    return { code, lines };
  };

  it('writes the default file in the working directory and prints public information only', async () => {
    const { code, lines } = await cli(['--length', '25']);
    const file = path.join(dir, DEFAULT_DEMO_CHAIN_FILE);
    const content = JSON.parse(readFileSync(file, 'utf8')) as { originSeed: string; commitment: string };
    expect(code).toBe(0);
    expect(lines).toEqual([{ event: 'seed_chain_written', file, length: 25, commitment: content.commitment, use: `SEED_CHAIN_SOURCE=file SEED_CHAIN_FILE=${file}` }]);
    expect(JSON.stringify(lines)).not.toContain(content.originSeed);
    expect(await cli(['--length', '25'])).toMatchObject({ code: 64, lines: [{ event: 'seed_chain_refused', code: 'SEED_CHAIN_FILE_EXISTS' }] });
  });

  it('refuses arguments it does not know, and any environment that is not development', async () => {
    for (const args of [['--force'], ['--out'], ['--length', 'many'], ['--out', '--length'], ['extra']]) {
      expect(await cli(args), args.join(' ')).toMatchObject({ code: 64, lines: [{ code: 'ARGUMENTS_INVALID' }] });
    }
    for (const env of [{}, { NODE_ENV: 'production' }]) {
      expect(await cli(['--out', 'seed-chain.prod.json'], env)).toMatchObject({ code: 64, lines: [{ code: 'DEMO_CHAIN_FORBIDDEN_OUTSIDE_DEVELOPMENT' }] });
    }
  });
});
