import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Bench } from './bench.js';
import { pause } from './bench.js';

/**
 * J2-S1 (f) — real processes of the two services, for the tests that kill them. Each process
 * runs `service-process.ts` on the TypeScript sources (no build), like `npm run simulate` does.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(here, 'service-process.ts');
const LOADER = path.resolve(here, '../../../tools/simulation/ts-loader.mjs');

export interface ServiceProcess {
  readonly role: 'engine' | 'bets';
  readonly child: ChildProcess;
  /** Detail printed with `READY` (the URL of the HTTP API of a bets service). */
  readonly detail: string;
  /** Every line the process printed. */
  readonly lines: string[];
  readonly exited: Promise<number | null>;
  /** `SIGKILL`: the process gets no chance to finish anything. Resolves once it is gone. */
  kill(): Promise<void>;
  freeze(): void;
  thaw(): void;
}

function start(role: 'engine' | 'bets', env: Record<string, string>, awaitReady = true): Promise<ServiceProcess> {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--experimental-transform-types', '--conditions=@shivala/source', '--import', LOADER, SCRIPT], {
    env: { ...process.env, ...env, S1_ROLE: role, NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const lines: string[] = [];
  const exited = new Promise<number | null>((resolve) => {
    child.once('exit', (code) => {
      resolve(code);
    });
  });
  const handle = (detail: string): ServiceProcess => ({
    role,
    child,
    detail,
    lines,
    exited,
    kill: async () => {
      child.kill('SIGKILL');
      await exited;
    },
    freeze: () => {
      child.kill('SIGSTOP');
    },
    thaw: () => {
      child.kill('SIGCONT');
    },
  });
  return new Promise<ServiceProcess>((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`the ${role} process did not become ready: ${lines.join(' | ')}`));
      // J6 (EC-55): 60 s (was 20 s). At load 12, a process compiled at start by the loader said nothing in 20 s.
    }, 60_000);
    const onText = (chunk: Buffer): void => {
      buffer += chunk.toString('utf8');
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        lines.push(line);
        if (line.startsWith('READY')) {
          clearTimeout(timer);
          resolve(handle(line.slice('READY '.length)));
        } else if (line.startsWith('FAILED') && awaitReady) {
          clearTimeout(timer);
          reject(new Error(`the ${role} process failed to start: ${line}`));
        }
        newline = buffer.indexOf('\n');
      }
    };
    child.stdout?.on('data', onText);
    child.stderr?.on('data', onText);
    if (!awaitReady) {
      // J3-S0: a process meant to die, or to fail, before it is ready. The caller reads `lines` and `exited`.
      clearTimeout(timer);
      resolve(handle(''));
    }
  });
}

/**
 * J3-S0 — how an engine process of the bench takes the active role and, for the tests that
 * kill an engine DURING its takeover, where it kills itself (`SIGKILL`, sent by the process to
 * itself: nothing is flushed, nothing is finished).
 */
export interface EngineProcessOptions {
  /**
   * `before:N`: dies when it is about to send its N-th Redis script; `after:N`: dies the
   * instant the reply to its N-th script arrives. With a supplied epoch, script 1 takes the
   * epoch and script 2 is the first write of the engine (the takeover of the interrupted round).
   */
  readonly die?: `${'before' | 'after'}:${number}`;
  /** `false`: do not wait for `READY` (the process is expected to die or to refuse to start). */
  readonly awaitReady?: boolean;
  /** Life of the active lock of a candidate, in milliseconds (default of the engine: 3 000). */
  readonly lockLifeMs?: number;
}

/**
 * `engineEpoch` a number: the engine takes that epoch (the path of J2). `'LOCK'`: the process is
 * a CANDIDATE (`createEngineCandidate`, J3-K1): standby, then active when it gets the lock.
 */
export function startEngineProcess(bench: Bench, engineEpoch: number | 'LOCK', options: EngineProcessOptions = {}): Promise<ServiceProcess> {
  return start(
    'engine',
    {
      REDIS_URL: bench.redisUrl,
      S1_CHANNEL: bench.channel,
      S1_EPOCH: String(engineEpoch),
      S1_CHAIN_LABEL: bench.chainLabel,
      S1_CHAIN_LENGTH: String(bench.chainLength),
      S1_DIE: options.die ?? '',
      S1_LOCK_LIFE_MS: options.lockLifeMs === undefined ? '' : String(options.lockLifeMs),
    },
    options.awaitReady ?? true,
  );
}

export function startBetsProcess(bench: Bench, name: string): Promise<ServiceProcess> {
  return start('bets', {
    REDIS_URL: bench.redisUrl,
    DATABASE_URL: bench.betsDatabaseUrl,
    S1_CHANNEL: bench.channel,
    S1_NAME: name,
    S1_WALLET_URL: bench.walletAccess.baseUrl,
    S1_WALLET_KEY_ID: bench.walletAccess.keyId,
    S1_WALLET_SECRET: bench.walletAccess.secretHex,
  });
}

/**
 * Calls a route of the internal HTTP API of a bets process, as the gateway will. Returns
 * `null` when the outcome is unknown (connection lost, 500, 503): the caller replays.
 */
export async function callBets<T>(target: ServiceProcess, route: string, body: unknown): Promise<T | null> {
  try {
    const response = await fetch(`${target.detail}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5_000) });
    if (response.status !== 200) {
      return null;
    }
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** Replays a request on whichever bets process is alive until it gets a final answer. */
export async function callUntilAnswered<T>(current: () => ServiceProcess, route: string, body: unknown, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const answer = await callBets<T>(current(), route, body);
    if (answer !== null) {
      return answer;
    }
    if (Date.now() > deadline) {
      throw new Error(`no final answer for ${route} ${JSON.stringify(body)}`);
    }
    await pause(40);
  }
}
