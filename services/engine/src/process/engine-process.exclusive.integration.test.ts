import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildSeedChain } from '@shivala/fairness';
import type { SeedChain } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import { REDIS_KEYS, REDIS_STREAMS } from '@shivala/protocol';
import type { EngineEvent, GameConfig } from '@shivala/protocol';
import type { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { configSnapshot } from '../testing/fixtures.js';
import { BetsStandIn, connectTestRedis, publishGameConfig, readEngineEvents, testRedisUrl } from '../testing/redis-harness.js';
import { sequenceProblems } from '../testing/takeover.js';
import { ENGINE_ENV_VARIABLES } from './config.js';
import { EXIT_CODES } from './engine-process.js';

/**
 * PLAN J3-K2 — THE ENGINE PROCESS, STARTED THE WAY THE OPERATOR STARTS IT: the very command
 * lines of `package.json` (`start:dev`, `seed-chain:demo`), in the directory npm runs them in,
 * with nothing but environment variables, against a real Redis and in real time. Signals are
 * real (`SIGTERM`, `SIGKILL`). The test plays the bets service: it publishes the game
 * configuration and closes the rounds that ended.
 *
 * Second pass of `npm run test:integration` (D-088): these processes carry the connection name
 * of the real engine and publish on the real broadcast channel.
 */

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPTS = (JSON.parse(readFileSync(path.join(PACKAGE_DIR, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
const PUBLIC_SALT = 'fictitious-process-test-salt';
/** Short rounds: 400 ms of betting, a fast curve, 300 ms of display. */
const FAST: Partial<GameConfig> = { bettingDurationMs: 400, crashedDurationMs: 300, growthRatePerMs: 0.002 };
const CHAIN_LENGTH = 3_000;

type LogLine = Readonly<Record<string, unknown>> & { readonly event: string; readonly level: string };

interface Started {
  readonly child: ChildProcess;
  /** Every line of the standard output, as printed. */
  readonly stdout: string[];
  readonly stderr: string[];
  readonly exited: Promise<number | null>;
  logs(): LogLine[];
  log(event: string): LogLine | undefined;
}

/** Runs a script of `package.json` exactly as `npm run <script> -w @shivala/engine` does, minus npm itself. */
function run(script: string, env: Record<string, string>, extraArgs: readonly string[] = []): Started {
  const [program, ...args] = (SCRIPTS[script] ?? '').split(' ');
  if (program !== 'node') throw new Error(`the script ${script} is not a node command`);
  // Nothing of the environment of the test runner leaks into the process: what it reads is what is written here.
  const child = spawn(process.execPath, [...args, ...extraArgs], { cwd: PACKAGE_DIR, env: { PATH: process.env['PATH'] ?? '', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const stdout: string[] = [];
  const stderr: string[] = [];
  const collect = (into: string[]) => {
    let buffer = '';
    return (chunk: Buffer): void => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      into.push(...lines);
    };
  };
  child.stdout.on('data', collect(stdout));
  child.stderr.on('data', collect(stderr));
  const exited = new Promise<number | null>((resolve) => {
    child.once('exit', (code) => {
      resolve(code);
    });
  });
  running.push(child);
  const logs = (): LogLine[] => stdout.map((line) => JSON.parse(line) as LogLine);
  return { child, stdout, stderr, exited, logs, log: (event) => logs().find((line) => line.event === event) };
}

const running: ChildProcess[] = [];
const timers: ReturnType<typeof setInterval>[] = [];
const opened: Redis[] = [];
let admin: Redis;
let workDir: string;
let chainFile: string;
let chain: SeedChain;
let originSeed: string;

function engineEnv(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    NODE_ENV: 'development',
    REDIS_URL: testRedisUrl(),
    PUBLIC_SALT,
    SEED_CHAIN_SOURCE: 'file',
    SEED_CHAIN_FILE: chainFile,
    LOG_LEVEL: 'info',
    ENGINE_METRICS_INTERVAL_MS: '300',
    ...overrides,
  };
}

async function until(what: string, condition: () => boolean | Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!(await condition())) {
    if (performance.now() > deadline) throw new Error(`not in time: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** The bets service of the test: applies the engine events and closes the rounds that ended, as the real one does. */
function runBetsStandIn(): BetsStandIn {
  const redis = connectTestRedis();
  opened.push(redis);
  const bets = new BetsStandIn(redis, { resendClosureAfterMs: 500 });
  let busy = false;
  timers.push(
    setInterval(() => {
      if (busy) return;
      busy = true;
      void bets
        .pump()
        .catch(() => undefined)
        .finally(() => {
          busy = false;
        });
    }, 10),
  );
  return bets;
}

const count = (events: readonly EngineEvent[], type: EngineEvent['type'], engineEpoch?: number): number =>
  events.filter((event) => event.type === type && (engineEpoch === undefined || event.engineEpoch === engineEpoch)).length;

/** Everything the logical database holds, as text: every string key and every entry of every stream. */
async function dumpRedis(): Promise<string> {
  const parts: string[] = [];
  for (const key of await admin.keys('*')) {
    const type = await admin.type(key);
    if (type === 'string') parts.push(key, (await admin.get(key)) ?? '');
    else if (type === 'stream') parts.push(key, JSON.stringify(await admin.xrange(key, '-', '+')));
    else parts.push(key, type);
  }
  return parts.join('\n');
}

/** Seeds of the chain that must appear NOWHERE yet: those of the round in progress (if still sealed) and of the rounds to come. */
function sealedSeeds(events: readonly EngineEvent[]): string[] {
  const lastOpened = events.findLast((event) => event.type === 'engine.round_opened');
  const revealed = events.some((event) => (event.type === 'engine.round_crashed' || event.type === 'engine.round_voided') && event.roundId === lastOpened?.roundId);
  const first = lastOpened === undefined ? 0 : lastOpened.chainIndex + (revealed ? 1 : 0);
  return Array.from({ length: 5 }, (_, offset) => chain.seedAt(first + offset));
}

beforeAll(async () => {
  workDir = mkdtempSync(path.join(tmpdir(), 'shivala-engine-process-'));
  chainFile = path.join(workDir, 'seed-chain.demo.json');
  // The command the operator runs once, before the first start.
  const generated = run('seed-chain:demo', { NODE_ENV: 'development' }, ['--out', chainFile, '--length', String(CHAIN_LENGTH)]);
  expect(await generated.exited).toBe(0);
  const content = JSON.parse(readFileSync(chainFile, 'utf8')) as { originSeed: string; length: number; commitment: string };
  originSeed = content.originSeed;
  chain = buildSeedChain(originSeed, content.length, { hash: nodeHashProvider });
  expect(generated.logs()).toEqual([{ event: 'seed_chain_written', file: chainFile, length: CHAIN_LENGTH, commitment: chain.commitment, use: `SEED_CHAIN_SOURCE=file SEED_CHAIN_FILE=${chainFile}` }]);
  // What the command prints is public: the origin seed is in the file, readable by its owner only.
  expect(generated.stdout.join('\n') + generated.stderr.join('\n')).not.toContain(originSeed);
  expect(statSync(chainFile).mode & 0o777).toBe(0o600);
}, 60_000);

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

beforeEach(async () => {
  admin = connectTestRedis();
  opened.push(admin);
  await admin.flushdb();
  await publishGameConfig(admin, configSnapshot(FAST));
});

afterEach(async () => {
  for (const timer of timers.splice(0)) clearInterval(timer);
  // Only the processes this file started, by their handle.
  for (const child of running.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await new Promise((resolve) => child.once('exit', resolve));
    }
  }
  for (const redis of opened.splice(0)) redis.disconnect();
});

describe('the demonstration seed chain command (npm run seed-chain:demo)', () => {
  it('never replaces a chain file, refuses a name the repository would not ignore, and is refused outside development', async () => {
    const again = run('seed-chain:demo', { NODE_ENV: 'development' }, ['--out', chainFile]);
    expect(await again.exited).toBe(64);
    expect(again.log('seed_chain_refused')).toMatchObject({ code: 'SEED_CHAIN_FILE_EXISTS' });
    expect(JSON.parse(readFileSync(chainFile, 'utf8'))).toMatchObject({ originSeed });

    const named = run('seed-chain:demo', { NODE_ENV: 'development' }, ['--out', path.join(workDir, 'my-chain.json')]);
    expect(await named.exited).toBe(64);
    expect(named.log('seed_chain_refused')).toMatchObject({ code: 'SEED_CHAIN_FILE_NAME_REFUSED' });

    for (const env of [{}, { NODE_ENV: 'production' }, { NODE_ENV: 'staging' }]) {
      const refused = run('seed-chain:demo', env, ['--out', path.join(workDir, 'seed-chain.other.json')]);
      expect(await refused.exited).toBe(64);
      expect(refused.log('seed_chain_refused')).toMatchObject({ code: 'DEMO_CHAIN_FORBIDDEN_OUTSIDE_DEVELOPMENT' });
    }
  }, 60_000);
});

describe('the engine process started as the operator starts it (npm run start:dev)', () => {
  it('reads only the documented environment variables', () => {
    // Every variable given to the process in this file is one the documentation lists.
    expect(Object.keys(engineEnv({ ENGINE_STOP_MODE: 'immediate', ENGINE_STOP_TIMEOUT_MS: '1', ENGINE_LOCK_LIFE_MS: '1' })).filter((name) => !(ENGINE_ENV_VARIABLES as readonly string[]).includes(name))).toEqual([]);
  });

  it('plays at least three rounds in a row, logs in JSON, and stops cleanly on SIGTERM — with nothing of a sealed round in its logs or in Redis', async () => {
    const bets = runBetsStandIn();
    const engine = run('start:dev', engineEnv());
    await until('three rounds are settled', () => count(bets.applied, 'engine.round_settled') >= 3, 60_000);
    await until('the measures are reported', () => engine.logs().some((line) => line.event === 'engine_metrics' && line['role'] === 'ACTIVE'), 5_000);

    const stoppedAt = performance.now();
    engine.child.kill('SIGTERM');
    expect(await engine.exited).toBe(EXIT_CODES.STOPPED);
    expect(performance.now() - stoppedAt).toBeLessThan(5_000);

    // Every line of the standard output is one JSON object with the four head fields.
    const logs = engine.logs();
    for (const line of logs) {
      expect(line).toMatchObject({ ts: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/), level: expect.stringMatching(/^(info|warn|error)$/), service: 'engine', event: expect.any(String) });
    }
    const names = logs.map((line) => line.event);
    // Chain loaded, standby, dry run, lock, active, rounds, stop: the candidate path, and no other.
    for (const expected of ['seed_chain_loaded', 'engine_process_started', 'engine_standby', 'standby_startup_check_passed', 'engine_lock_taken', 'engine_started', 'engine_active', 'round_opened', 'round_started', 'round_crashed', 'round_settled', 'engine_metrics', 'engine_stop_requested', 'engine_stopped', 'engine_candidate_stopped', 'engine_process_exiting']) {
      expect(names).toContain(expected);
    }
    expect(names.indexOf('standby_startup_check_passed')).toBeLessThan(names.indexOf('engine_lock_taken'));
    expect(engine.log('seed_chain_loaded')).toMatchObject({ source: 'file', length: CHAIN_LENGTH, commitment: chain.commitment });
    expect(engine.log('engine_lock_taken')).toMatchObject({ engineEpoch: 1 });
    expect(engine.log('engine_stop_requested')).toMatchObject({ signal: 'SIGTERM', stopMode: 'immediate' });
    expect(logs.at(-1)).toMatchObject({ level: 'info', event: 'engine_process_exiting', exitCode: 0, stopRequested: true, reason: 'STOPPED' });
    expect(logs.filter((line) => line.level === 'error')).toEqual([]);
    const metrics = logs.findLast((line) => line.event === 'engine_metrics');
    expect(metrics).toMatchObject({ roomId: null, playState: 'OPEN', role: 'ACTIVE', holdsLock: true, engineEpoch: 1, rejectedBetsEntries: 0, rejectedCommandEntries: 0 });
    expect(Object.keys(metrics ?? {}).sort()).toEqual(
      ['cashoutDecisionCount', 'cashoutDecisionMaxMs', 'cashoutDecisionP99Ms', 'clockAheadOfRedisMs', 'engineEpoch', 'event', 'eventLoopDelayMaxMs', 'eventLoopDelayP50Ms', 'eventLoopDelayP99Ms', 'holdsLock', 'lastEventSeq', 'level', 'phase', 'playState', 'rejectedBetsEntries', 'rejectedCommandEntries', 'role', 'roomId', 'service', 'tickCount', 'tickMaxMs', 'tickP99Ms', 'ts'],
    );
    expect(Math.abs(Number(metrics?.['clockAheadOfRedisMs']))).toBeLessThan(1_000);

    // What it wrote: rounds one after the other, under ONE epoch taken with the lock; the lock is given back.
    const events = await readEngineEvents(admin);
    expect(sequenceProblems(events)).toEqual([]);
    expect(count(events, 'engine.round_settled')).toBeGreaterThanOrEqual(3);
    expect(events.every((event) => event.engineEpoch === 1)).toBe(true);
    expect(await admin.get(REDIS_KEYS.engineEpoch)).toBe('1');
    expect(await admin.exists(REDIS_KEYS.engineActiveLock)).toBe(0);

    // SECRECY. The logs hold no seed of the chain at all, revealed or not, and no outcome field.
    const output = engine.stdout.join('\n') + engine.stderr.join('\n');
    expect(output).not.toContain(originSeed);
    for (let index = 0; index < count(events, 'engine.round_opened') + 5; index += 1) {
      expect(output).not.toContain(chain.seedAt(index));
    }
    expect(output).not.toMatch(/crashPoint|"seed"|seedHash/);
    // And Redis holds nothing of the round left in progress, nor of the rounds to come.
    const dump = await dumpRedis();
    expect(dump).toContain(chain.seedAt(0));
    for (const seed of sealedSeeds(events)) {
      expect(dump).not.toContain(seed);
    }
  }, 120_000);

  it('started again on the same chain file, it takes over the round left by the stop; with ENGINE_STOP_MODE=after-round it finishes its round and leaves nothing to void (Q-27, a setting)', async () => {
    const bets = runBetsStandIn();
    const first = run('start:dev', engineEnv());
    await until('a round is settled and another is open', () => count(bets.applied, 'engine.round_settled') >= 1 && count(bets.applied, 'engine.round_opened') >= 2, 60_000);
    // Stopped during the betting window of a round: the rule in force leaves it to the successor.
    await until('a round is open to bets', async () => (await admin.get(REDIS_KEYS.roundSnapshot))?.includes('"state":"BETTING"') === true, 30_000);
    first.child.kill('SIGTERM');
    expect(await first.exited).toBe(EXIT_CODES.STOPPED);
    const left = await readEngineEvents(admin);
    const interrupted = left.findLast((event) => event.type === 'engine.round_opened');

    const second = run('start:dev', engineEnv({ ENGINE_STOP_MODE: 'after-round', ENGINE_STOP_TIMEOUT_MS: '60000' }));
    await until('the second engine has played a round of its own', () => count(bets.applied, 'engine.round_settled', 2) >= 2, 60_000);
    const afterTakeover = await readEngineEvents(admin);
    // Its FIRST event voids the round left (ENGINE_FAILOVER), whose seed is the one of the chain file.
    expect(afterTakeover.at(left.length)).toMatchObject({ type: 'engine.round_voided', engineEpoch: 2, roundId: interrupted?.roundId, reason: 'ENGINE_FAILOVER', seed: chain.seedAt(interrupted?.chainIndex ?? -1) });
    expect(second.log('round_taken_over')).toMatchObject({ roundId: interrupted?.roundId, chainIndex: interrupted?.chainIndex });

    second.child.kill('SIGTERM');
    expect(await second.exited).toBe(EXIT_CODES.STOPPED);
    expect(second.log('engine_stop_requested')).toMatchObject({ signal: 'SIGTERM', stopMode: 'after-round' });
    expect(second.log('engine_round_finished_before_stop')).toMatchObject({ finished: true });
    const finished = await readEngineEvents(admin);
    expect(finished.at(-1)).toMatchObject({ type: 'engine.round_settled', engineEpoch: 2 });

    // The third engine finds no round in progress: it opens one, and voids nothing.
    const third = run('start:dev', engineEnv());
    await until('the third engine opens a round', () => count(bets.applied, 'engine.round_opened', 3) >= 1, 30_000);
    third.child.kill('SIGTERM');
    expect(await third.exited).toBe(EXIT_CODES.STOPPED);
    const events = await readEngineEvents(admin);
    expect(events.at(finished.length)).toMatchObject({ type: 'engine.round_opened', engineEpoch: 3 });
    expect(count(events, 'engine.round_voided')).toBe(1);
    expect(sequenceProblems(events)).toEqual([]);
    for (const engine of [first, second, third]) {
      expect(engine.logs().filter((line) => line.level === 'error')).toEqual([]);
    }
  }, 180_000);

  it('two processes: one is active, the other stands by; the active one is killed (SIGKILL) and the standby opens a round in less than 10 s; a process with another chain exits in error without taking the lock', async () => {
    const bets = runBetsStandIn();
    const a = run('start:dev', engineEnv());
    await until('the first process is active', () => a.log('engine_active') !== undefined, 30_000);
    const b = run('start:dev', engineEnv());
    await until('the second process stands by, its dry run passed', () => b.log('standby_startup_check_passed') !== undefined, 30_000);
    await until('a round is settled', () => count(bets.applied, 'engine.round_settled') >= 1, 60_000);

    // A third process, misconfigured (another chain), next to a sound active engine (K-2).
    const otherFile = path.join(workDir, 'seed-chain.other.json');
    expect(await run('seed-chain:demo', { NODE_ENV: 'development' }, ['--out', otherFile, '--length', '100']).exited).toBe(0);
    const unsound = run('start:dev', engineEnv({ SEED_CHAIN_FILE: otherFile }));
    expect(await unsound.exited).toBe(EXIT_CODES.STARTUP_REFUSED);
    expect(unsound.log('engine_startup_refused')).toMatchObject({ level: 'error', lockTaken: false, engineEpoch: null });
    expect(['INTERRUPTED_ROUND_SEED_MISMATCH', 'SEED_CHAIN_MISMATCH']).toContain(unsound.log('engine_must_not_start')?.['code']);
    expect(unsound.logs().at(-1)).toMatchObject({ level: 'error', event: 'engine_process_exiting', exitCode: EXIT_CODES.STARTUP_REFUSED, reason: 'STARTUP_REFUSED' });
    expect(await admin.get(REDIS_KEYS.engineEpoch)).toBe('1');
    expect(b.log('engine_lock_taken')).toBeUndefined();

    const killedAt = performance.now();
    a.child.kill('SIGKILL');
    await until('the standby opens a round', () => count(bets.applied, 'engine.round_opened', 2) >= 1, 10_000);
    const takeoverMs = Math.round(performance.now() - killedAt);
    process.stdout.write(`[engine process] active process killed (SIGKILL): round opened by the standby process ${String(takeoverMs)} ms after the kill\n`);
    expect(takeoverMs).toBeLessThan(10_000);
    expect(b.log('engine_lock_taken')).toMatchObject({ engineEpoch: 2 });

    b.child.kill('SIGTERM');
    expect(await b.exited).toBe(EXIT_CODES.STOPPED);
    const events = await readEngineEvents(admin);
    expect(sequenceProblems(events)).toEqual([]);
    expect(count(events, 'engine.round_voided')).toBeLessThanOrEqual(1);
    expect(await admin.xlen(REDIS_STREAMS.engineEvents)).toBe(events.length);
  }, 180_000);

  it.each([
    ['a throw-away chain in production', { NODE_ENV: 'production', SEED_CHAIN_SOURCE: 'ephemeral' }, EXIT_CODES.CONFIG_REFUSED, 'engine_config_refused', 'SEED_CHAIN_SOURCE_FORBIDDEN_OUTSIDE_DEVELOPMENT'],
    ['a chain file in production', { NODE_ENV: 'production' }, EXIT_CODES.CONFIG_REFUSED, 'engine_config_refused', 'SEED_CHAIN_SOURCE_FORBIDDEN_OUTSIDE_DEVELOPMENT'],
    ['the vault, which nothing implements yet', { NODE_ENV: 'production', SEED_CHAIN_SOURCE: 'vault' }, EXIT_CODES.CONFIG_REFUSED, 'engine_seed_chain_refused', 'SEED_VAULT_NOT_AVAILABLE'],
    ['no seed chain source', { SEED_CHAIN_SOURCE: '' }, EXIT_CODES.CONFIG_REFUSED, 'engine_config_refused', 'SEED_CHAIN_SOURCE_MISSING'],
    ['no Redis URL', { REDIS_URL: '' }, EXIT_CODES.CONFIG_REFUSED, 'engine_config_refused', 'REDIS_URL_MISSING'],
    ['a chain file that does not exist', { SEED_CHAIN_FILE: '/nonexistent/seed-chain.none.json' }, EXIT_CODES.CONFIG_REFUSED, 'engine_seed_chain_refused', 'SEED_CHAIN_FILE_UNREADABLE'],
    ['an unknown stop mode', { ENGINE_STOP_MODE: 'whenever' }, EXIT_CODES.CONFIG_REFUSED, 'engine_config_refused', 'ENGINE_STOP_MODE_INVALID'],
  ] as const)('refuses to start with %s: exit code and code of the refusal in the log, nothing taken in Redis', async (_what, overrides, exitCode, event, code) => {
    const engine = run('start:dev', engineEnv(overrides));
    expect(await engine.exited).toBe(exitCode);
    expect(engine.log(event)).toMatchObject({ level: 'error', code });
    expect(engine.logs().at(-1)).toMatchObject({ level: 'error', event: 'engine_process_exiting', exitCode });
    expect(await admin.exists(REDIS_KEYS.engineActiveLock, REDIS_KEYS.engineEpoch, REDIS_STREAMS.engineEvents)).toBe(0);
    // The Redis URL may hold a password: it is never printed.
    expect(engine.stdout.join('\n')).not.toContain(testRedisUrl());
  }, 60_000);

  it('exits in error when Redis does not answer', async () => {
    const engine = run('start:dev', engineEnv({ REDIS_URL: 'redis://127.0.0.1:1' }));
    expect(await engine.exited).toBe(EXIT_CODES.REDIS_UNREACHABLE);
    expect(engine.log('engine_redis_unreachable')).toMatchObject({ level: 'error' });
  }, 60_000);
});
