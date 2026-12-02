import { networkInterfaces } from 'node:os';
import path from 'node:path';

import { JON_DO_DEMO_ACCOUNT, SIMULATED_PLATFORM_DEV_KEY } from '@shivala/protocol/simulated';
import { SIMULATOR_DEV_WALLET_KEY } from '@shivala/wallet-connector';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Proc, Stack } from './stack.js';
import { ENTRY, REPOSITORY, claimsFor, forgeToken, freePort, pause, requireEnv, startProc, startStack } from './stack.js';

// J3-S1, step 3 — THE LOCKS OF THE SIMULATION (D-097, docs/INTEGRATION-SIMULEE.md §B.5).
//
// The tester really TRIES to start the simulated Bet360, the bets service and the gateway where
// they must not run: outside development, with the published development key, in mode `real`.
// Every process is the real entry point, given a working PostgreSQL and a working Redis, so
// that the lock is the ONLY thing that can stop it. A process that starts is a defect.
//
// A refusal must: end the process with a non-zero code, quickly; leave nothing listening;
// name its reason; quote no secret.

const REAL_LOOKING = {
  walletKeyId: 'game-crash-prod',
  walletSecret: 'Zx81-a-plausible-production-secret-of-48-bytes-Qw92mPl0',
  internalKeyId: 'gateway-prod',
  internalSecret: 'Kq47-another-plausible-production-secret-0f-48b-Tn35vRx8',
  sessionKeyId: 'bet360-prod-1',
  sessionSecret: 'Hm12-a-plausible-session-signing-secret-of-48b-Ue76cZa9',
};
const SECRETS = [REAL_LOOKING.walletSecret, REAL_LOOKING.internalSecret, REAL_LOOKING.sessionSecret];

interface Attempt {
  readonly proc: Proc;
  readonly code: number | null | 'STILL RUNNING';
  readonly port: number;
  readonly listening: boolean;
}

const started: Proc[] = [];

async function attempt(entry: string, env: Record<string, string>, portVariable: string, args: readonly string[] = []): Promise<Attempt> {
  const port = await freePort();
  const proc = startProc(`attempt:${path.basename(path.dirname(entry))}`, entry, { ...env, [portVariable]: String(port) }, args);
  started.push(proc);
  const code = await Promise.race([proc.exited, pause(9_000).then(() => 'STILL RUNNING' as const)]);
  const listening = await fetch(`http://127.0.0.1:${String(port)}/`, { signal: AbortSignal.timeout(1_000) }).then(
    () => true,
    () => false,
  );
  return { proc, code, port, listening };
}

function expectRefused(result: Attempt, label: string, reason: RegExp): void {
  expect(result.code, `${label}: THE PROCESS STARTED. Output:\n${result.proc.output().slice(0, 1_500)}`).not.toBe('STILL RUNNING');
  expect(result.code, `${label}: exit code`).not.toBe(0);
  expect(result.code, `${label}: exit code`).not.toBeNull();
  expect(result.listening, `${label}: something listens on its port`).toBe(false);
  expect(result.proc.output(), `${label}: the refusal does not name its reason`).toMatch(reason);
  for (const secret of [...SECRETS, SIMULATED_PLATFORM_DEV_KEY.secret, SIMULATOR_DEV_WALLET_KEY.secret]) {
    expect(result.proc.output().includes(secret), `${label}: the refusal quotes a secret`).toBe(false);
  }
  // Neither does it quote the connection string of the database (it holds a password).
  expect(result.proc.output().includes(requireEnv('DATABASE_URL')), `${label}: the refusal quotes the connection string of the database`).toBe(false);
}

function expectStarted(result: Attempt, label: string): void {
  expect(result.code, `${label}: should start (control). Output:\n${result.proc.output().slice(0, 1_500)}`).toBe('STILL RUNNING');
  expect(result.listening, `${label}: should listen (control)`).toBe(true);
}

afterAll(async () => {
  await Promise.all(started.filter((proc) => proc.alive()).map((proc) => proc.stop('SIGKILL')));
});

describe('D-097 — the simulated Bet360 (platform, wallet, Jon Do) starts in development with the two keys turned, and nowhere else', () => {
  const run = (env: Record<string, string>): Promise<Attempt> => attempt(ENTRY.simulator, env, 'WALLET_CONNECTOR_PORT');

  it('control: NODE_ENV=development and BET360_INTEGRATION_MODE=simulated — it starts, on the loopback interface ONLY', async () => {
    const result = await run({ NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated' });
    expectStarted(result, 'development + simulated');
    // Lock 2: nothing answers on another address of this machine.
    const others = Object.values(networkInterfaces())
      .flat()
      .filter((address) => address !== undefined && !address.internal && address.family === 'IPv4')
      .map((address) => address?.address ?? '');
    for (const address of others) {
      const reached = await fetch(`http://${address}:${String(result.port)}/`, { signal: AbortSignal.timeout(1_500) }).then(
        () => true,
        () => false,
      );
      expect(reached, `the simulator answers on ${address}`).toBe(false);
    }
    // It never prints a token, a key or a secret.
    expect(result.proc.output()).not.toMatch(/shsim1\.[A-Za-z0-9_-]{10,}/);
    expect(result.proc.output().includes(SIMULATED_PLATFORM_DEV_KEY.secret)).toBe(false);
    expect(result.proc.output().includes(SIMULATOR_DEV_WALLET_KEY.secret)).toBe(false);
    await result.proc.stop();
  });

  it.each([
    ['NODE_ENV=production', { NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'simulated' }, /NOT_A_DEVELOPMENT_ENVIRONMENT/],
    ['NODE_ENV absent', { BET360_INTEGRATION_MODE: 'simulated' }, /NOT_A_DEVELOPMENT_ENVIRONMENT/],
    ['NODE_ENV empty', { NODE_ENV: '', BET360_INTEGRATION_MODE: 'simulated' }, /NOT_A_DEVELOPMENT_ENVIRONMENT/],
    ['NODE_ENV=staging', { NODE_ENV: 'staging', BET360_INTEGRATION_MODE: 'simulated' }, /NOT_A_DEVELOPMENT_ENVIRONMENT/],
    ['NODE_ENV=Development (capital)', { NODE_ENV: 'Development', BET360_INTEGRATION_MODE: 'simulated' }, /NOT_A_DEVELOPMENT_ENVIRONMENT/],
    ['NODE_ENV="development " (trailing space)', { NODE_ENV: 'development ', BET360_INTEGRATION_MODE: 'simulated' }, /NOT_A_DEVELOPMENT_ENVIRONMENT/],
    ['NODE_ENV=dev', { NODE_ENV: 'dev', BET360_INTEGRATION_MODE: 'simulated' }, /NOT_A_DEVELOPMENT_ENVIRONMENT/],
    ['NODE_ENV=production,development', { NODE_ENV: 'production,development', BET360_INTEGRATION_MODE: 'simulated' }, /NOT_A_DEVELOPMENT_ENVIRONMENT/],
    ['mode absent', { NODE_ENV: 'development' }, /SIMULATED_MODE_NOT_REQUESTED/],
    ['mode real', { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'real' }, /SIMULATED_MODE_NOT_REQUESTED/],
    ['mode SIMULATED (capitals)', { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'SIMULATED' }, /SIMULATED_MODE_NOT_REQUESTED/],
    ['mode "simulated " (trailing space)', { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated ' }, /SIMULATED_MODE_NOT_REQUESTED/],
    ['mode true', { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'true' }, /SIMULATED_MODE_NOT_REQUESTED/],
    ['production and mode real', { NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'real' }, /NOT_A_DEVELOPMENT_ENVIRONMENT/],
    ['a session key that is not a simulation key, with a real secret (lock 4)', { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated', SIM_SESSION_KEY_ID: REAL_LOOKING.sessionKeyId, SIM_SESSION_KEY_SECRET: REAL_LOOKING.sessionSecret }, /KEY_ID_NOT_A_SIMULATION_KEY/],
    ['a simulation key identifier with a real secret (lock 4)', { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated', SIM_SESSION_KEY_ID: 'dev-sim-other-1', SIM_SESSION_KEY_SECRET: REAL_LOOKING.sessionSecret }, /SECRET_NOT_A_DEVELOPMENT_SECRET/],
    ['a real key identifier with the development secret', { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated', SIM_SESSION_KEY_ID: REAL_LOOKING.sessionKeyId, SIM_SESSION_KEY_SECRET: SIMULATED_PLATFORM_DEV_KEY.secret }, /KEY_ID_NOT_A_SIMULATION_KEY/],
    ['a session key identifier without its secret', { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated', SIM_SESSION_KEY_ID: 'dev-sim-other-1' }, /SIM_SESSION_KEY_ID and SIM_SESSION_KEY_SECRET go together/],
  ] as const)('refuses to start: %s', async (label, env, reason) => {
    expectRefused(await run({ ...env }), label, reason);
  });
});

describe('D-097 — the bets service: simulated mode outside development, the development key outside development, the simulated wallet in mode real', () => {
  let walletUrl: string;
  let simulator: Proc;
  const infra = (): Record<string, string> => ({ DATABASE_URL: requireEnv('DATABASE_URL'), REDIS_URL: requireEnv('REDIS_URL') });
  const run = (env: Record<string, string>): Promise<Attempt> => attempt(ENTRY.bets, { ...infra(), ...env }, 'BETS_PORT');

  beforeAll(async () => {
    // A simulated wallet really runs beside: a bets service that got past its locks would find it.
    const port = await freePort();
    simulator = startProc('simulator', ENTRY.simulator, { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated', WALLET_CONNECTOR_PORT: String(port) });
    started.push(simulator);
    walletUrl = `http://127.0.0.1:${String(port)}`;
    for (let attempts = 0; attempts < 100; attempts += 1) {
      if (await fetch(`${walletUrl}/`).then(() => true, () => false)) break;
      await pause(100);
    }
  }, 30_000);

  it.each([
    ['simulated in production', (): Record<string, string> => ({ NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'simulated', WALLET_BASE_URL: walletUrl }), /SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT/],
    ['simulated without NODE_ENV', (): Record<string, string> => ({ BET360_INTEGRATION_MODE: 'simulated', WALLET_BASE_URL: walletUrl }), /SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT/],
    ['simulated in staging', (): Record<string, string> => ({ NODE_ENV: 'staging', BET360_INTEGRATION_MODE: 'simulated', WALLET_BASE_URL: walletUrl }), /SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT/],
    ['a mode that is neither real nor simulated', (): Record<string, string> => ({ NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'Simulated', WALLET_BASE_URL: walletUrl }), /INTEGRATION_MODE_INVALID/],
    [
      'production, mode real, pointed at the SIMULATED wallet (plain http) with the published development key',
      (): Record<string, string> => ({ NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'real', WALLET_BASE_URL: walletUrl, WALLET_KEY_ID: SIMULATOR_DEV_WALLET_KEY.keyId, WALLET_HMAC_KEY: SIMULATOR_DEV_WALLET_KEY.secret, BETS_INTERNAL_AUTH_KEYS: `${REAL_LOOKING.internalKeyId}=${REAL_LOOKING.internalSecret}`, BETS_MIGRATIONS: 'verify' }),
      /INSECURE_WALLET_URL|DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT/,
    ],
    [
      'production, mode absent (real), https, the published development wallet key',
      (): Record<string, string> => ({ NODE_ENV: 'production', WALLET_BASE_URL: 'https://wallet.invalid', WALLET_KEY_ID: SIMULATOR_DEV_WALLET_KEY.keyId, WALLET_HMAC_KEY: SIMULATOR_DEV_WALLET_KEY.secret, BETS_INTERNAL_AUTH_KEYS: `${REAL_LOOKING.internalKeyId}=${REAL_LOOKING.internalSecret}` }),
      /DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT/,
    ],
    [
      'production, mode real, https, real wallet key, the published development secret of the gateway',
      (): Record<string, string> => ({ NODE_ENV: 'production', WALLET_BASE_URL: 'https://wallet.invalid', WALLET_KEY_ID: REAL_LOOKING.walletKeyId, WALLET_HMAC_KEY: REAL_LOOKING.walletSecret, BETS_INTERNAL_AUTH_KEYS: 'gateway-dev=dev-only-not-a-secret:shivala-internal-gateway:v1' }),
      /DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT/,
    ],
    [
      'production, mode real, https, real wallet key, NO key for the internal API',
      (): Record<string, string> => ({ NODE_ENV: 'production', WALLET_BASE_URL: 'https://wallet.invalid', WALLET_KEY_ID: REAL_LOOKING.walletKeyId, WALLET_HMAC_KEY: REAL_LOOKING.walletSecret }),
      /INTERNAL_AUTH_SECRET_MISSING/,
    ],
    [
      'production, mode real, real keys, the SIMULATED wallet (plain http)',
      (): Record<string, string> => ({ NODE_ENV: 'production', WALLET_BASE_URL: walletUrl, WALLET_KEY_ID: REAL_LOOKING.walletKeyId, WALLET_HMAC_KEY: REAL_LOOKING.walletSecret, BETS_INTERNAL_AUTH_KEYS: `${REAL_LOOKING.internalKeyId}=${REAL_LOOKING.internalSecret}` }),
      /INSECURE_WALLET_URL/,
    ],
    [
      'development, mode real, the SIMULATED wallet (plain http) and its published key',
      (): Record<string, string> => ({ NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'real', WALLET_BASE_URL: walletUrl, WALLET_KEY_ID: SIMULATOR_DEV_WALLET_KEY.keyId, WALLET_HMAC_KEY: SIMULATOR_DEV_WALLET_KEY.secret }),
      /INSECURE_WALLET_URL/,
    ],
    ['development, mode absent (real), nothing else: no wallet is guessed', (): Record<string, string> => ({ NODE_ENV: 'development' }), /VARIABLE_MISSING|WALLET_BASE_URL/],
    [
      'production, mode real, real keys, asked to apply the migrations itself',
      (): Record<string, string> => ({ NODE_ENV: 'production', WALLET_BASE_URL: 'https://wallet.invalid', WALLET_KEY_ID: REAL_LOOKING.walletKeyId, WALLET_HMAC_KEY: REAL_LOOKING.walletSecret, BETS_INTERNAL_AUTH_KEYS: `${REAL_LOOKING.internalKeyId}=${REAL_LOOKING.internalSecret}`, BETS_MIGRATIONS: 'apply' }),
      /MIGRATIONS_APPLIED_BY_THE_SERVICE/,
    ],
  ] as const)('refuses to start: %s', async (label, env, reason) => {
    expectRefused(await run(env()), label, reason);
  });
});

describe('D-097 — the gateway: no simulation outside development, no development key outside development, and no mode real at all until Bet360 answers (lock 7)', () => {
  const infra = (): Record<string, string> => ({ REDIS_URL: requireEnv('REDIS_URL') });
  const production: Record<string, string> = {
    NODE_ENV: 'production',
    BETS_BASE_URL: 'http://127.0.0.1:1',
    WALLET_BASE_URL: 'https://wallet.invalid',
    WALLET_KEY_ID: REAL_LOOKING.walletKeyId,
    WALLET_HMAC_KEY: REAL_LOOKING.walletSecret,
    INTERNAL_AUTH_KEY_ID: REAL_LOOKING.internalKeyId,
    INTERNAL_AUTH_SECRET: REAL_LOOKING.internalSecret,
    GATEWAY_ALLOWED_ORIGINS: 'https://bet360.example',
    GATEWAY_HOST: '127.0.0.1',
  };
  const run = (env: Record<string, string>): Promise<Attempt> => attempt(ENTRY.gateway, { ...infra(), ...env }, 'GATEWAY_PORT');

  it.each([
    ['production, fully and plausibly configured, simulated', { ...production, BET360_INTEGRATION_MODE: 'simulated' }, /SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT/],
    ['NODE_ENV absent, simulated', { ...production, NODE_ENV: '', BET360_INTEGRATION_MODE: 'simulated' }, /SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT/],
    ['production, fully configured, mode real (lock 7: no verifier of real tokens exists)', { ...production, BET360_INTEGRATION_MODE: 'real' }, /REAL_SESSION_VERIFIER_MISSING/],
    ['production, fully configured, mode absent (real by default)', { ...production }, /REAL_SESSION_VERIFIER_MISSING/],
    ['development, mode real', { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'real' }, /REAL_SESSION_VERIFIER_MISSING/],
    ['development, mode absent: the simulation is never a default', { NODE_ENV: 'development' }, /REAL_SESSION_VERIFIER_MISSING/],
    ['test, mode absent', { NODE_ENV: 'test' }, /REAL_SESSION_VERIFIER_MISSING/],
    ['production, mode real, with the published development session key configured', { ...production, SIM_SESSION_KEY_ID: SIMULATED_PLATFORM_DEV_KEY.keyId, SIM_SESSION_KEY_SECRET: SIMULATED_PLATFORM_DEV_KEY.secret }, /SIMULATION_KEY_OUTSIDE_DEVELOPMENT/],
    ['production, mode real, with a session key of plausible name and secret', { ...production, SIM_SESSION_KEY_ID: REAL_LOOKING.sessionKeyId, SIM_SESSION_KEY_SECRET: REAL_LOOKING.sessionSecret }, /SIMULATION_KEY_OUTSIDE_DEVELOPMENT/],
    ['production, mode real, the published development wallet secret', { ...production, WALLET_HMAC_KEY: SIMULATOR_DEV_WALLET_KEY.secret }, /DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT/],
    ['production, mode real, the published development internal secret', { ...production, INTERNAL_AUTH_SECRET: 'dev-only-not-a-secret:shivala-internal-gateway:v1' }, /DEVELOPMENT_SECRET_OUTSIDE_DEVELOPMENT/],
    ['production, mode real, a wallet key named like a simulation key', { ...production, WALLET_KEY_ID: 'dev-sim-wallet-1' }, /SIMULATION_KEY_OUTSIDE_DEVELOPMENT/],
    ['production, no secret at all (the development defaults must not apply)', { NODE_ENV: 'production', GATEWAY_ALLOWED_ORIGINS: 'https://bet360.example' }, /VARIABLE_MISSING/],
    ['development, simulated, a session key that is not a simulation key (lock 4)', { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated', SIM_SESSION_KEY_ID: REAL_LOOKING.sessionKeyId, SIM_SESSION_KEY_SECRET: REAL_LOOKING.sessionSecret }, /SIMULATION_START_REFUSED/],
    ['development, simulated, a simulation key identifier with a real secret (lock 4)', { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated', SIM_SESSION_KEY_ID: 'dev-sim-other-1', SIM_SESSION_KEY_SECRET: REAL_LOOKING.sessionSecret }, /SIMULATION_START_REFUSED/],
  ] as const)('refuses to start: %s', async (label, env, reason) => {
    expectRefused(await run({ ...env }), label, reason);
  });
});

describe('D-097 — the engine and the demonstration seed: development material stays in development', () => {
  it.each([
    ['production, a seed chain in a file', { NODE_ENV: 'production', SEED_CHAIN_SOURCE: 'file', SEED_CHAIN_FILE: '/tmp/seed-chain.none.json' }, /SEED_CHAIN_SOURCE_FORBIDDEN_OUTSIDE_DEVELOPMENT/],
    ['production, a throw-away seed chain', { NODE_ENV: 'production', SEED_CHAIN_SOURCE: 'ephemeral' }, /SEED_CHAIN_SOURCE_FORBIDDEN_OUTSIDE_DEVELOPMENT/],
    ['NODE_ENV absent, a seed chain in a file', { SEED_CHAIN_SOURCE: 'file', SEED_CHAIN_FILE: '/tmp/seed-chain.none.json' }, /SEED_CHAIN_SOURCE_FORBIDDEN_OUTSIDE_DEVELOPMENT/],
    ['production, the vault (none exists yet)', { NODE_ENV: 'production', SEED_CHAIN_SOURCE: 'vault' }, /VAULT|vault/],
    ['development, no source named: never a default', { NODE_ENV: 'development' }, /SEED_CHAIN_SOURCE_MISSING/],
  ] as const)('the engine refuses to start: %s', async (label, env, reason) => {
    const proc = startProc('attempt:engine', ENTRY.engine, { REDIS_URL: requireEnv('REDIS_URL'), PUBLIC_SALT: 'j3-s1-fictitious-public-salt', ...env });
    started.push(proc);
    const code = await Promise.race([proc.exited, pause(9_000).then(() => 'STILL RUNNING' as const)]);
    expect(code, `${label}: THE ENGINE STARTED\n${proc.output().slice(0, 1_000)}`).not.toBe('STILL RUNNING');
    expect(code).not.toBe(0);
    expect(proc.output()).toMatch(reason);
  });

  it.each([
    ['production', { NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'simulated' }],
    ['development, mode real', { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'real' }],
    ['development, mode absent', { NODE_ENV: 'development' }],
    ['NODE_ENV absent', { BET360_INTEGRATION_MODE: 'simulated' }],
  ] as const)('the demonstration game configuration is not written: %s', async (label, env) => {
    const proc = startProc('attempt:seed-demo', path.join(REPOSITORY, 'db/src/cli.ts'), { DATABASE_URL: requireEnv('DATABASE_URL'), ...env }, ['seed-demo']);
    started.push(proc);
    const code = await Promise.race([proc.exited, pause(15_000).then(() => 'STILL RUNNING' as const)]);
    expect(code, `${label}: ${proc.output().slice(0, 500)}`).not.toBe(0);
    expect(code).not.toBe('STILL RUNNING');
    const { default: pg } = await import('pg');
    const client = new pg.Client({ connectionString: requireEnv('DATABASE_URL') });
    await client.connect();
    try {
      expect((await client.query('SELECT count(*)::int AS rows FROM game_config')).rows[0]).toEqual({ rows: 0 });
    } finally {
      await client.end();
    }
  });
});

describe('D-097 lock 5 — a simulated token is worth something in simulated mode only; what the published key lets anyone do there', () => {
  let stack: Stack;
  beforeAll(async () => {
    stack = await startStack({ accounts: [{ playerId: 'sim-awa-k', displayName: 'Awa K', currency: 'XOF', openingBalance: 250_000 }] });
  }, 180_000);
  afterAll(async () => {
    await stack.stop();
  }, 60_000);

  it('FACT (by design, D-097): in simulated mode, a token the tester signs himself with the published key opens a session as ANY demonstration account — which is why no gateway may run in that mode outside development', async () => {
    for (const [playerId, name, balance] of [
      [JON_DO_DEMO_ACCOUNT.playerId, 'Jon Do', 5_000_000],
      ['sim-awa-k', 'Whatever Name', 250_000],
    ] as const) {
      const client = await stack.open(forgeToken(claimsFor(playerId, name, Date.now())));
      expect((await client.next('state.sync')).balance, playerId).toBe(balance);
      client.close();
    }
  });

  it('a gateway restarted in mode real, or outside development, on the SAME Redis, bets service and simulated wallet, does not come up: a shsim1. token finds no door at all', async () => {
    const valid = (await stack.issueToken()).token;
    await stack.gateway.stop();
    for (const [label, env, reason] of [
      ['mode real', { BET360_INTEGRATION_MODE: 'real' }, /REAL_SESSION_VERIFIER_MISSING/],
      ['production', { NODE_ENV: 'production' }, /SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT/],
    ] as const) {
      const proc = startProc(`gateway:${label}`, ENTRY.gateway, { ...stack.env.gateway, ...env });
      started.push(proc);
      const code = await Promise.race([proc.exited, pause(9_000).then(() => 'STILL RUNNING' as const)]);
      expect(code, `${label}: THE GATEWAY STARTED`).not.toBe('STILL RUNNING');
      expect(proc.output()).toMatch(reason);
      await expect(stack.open(valid), `${label}: a WebSocket was accepted`).rejects.toThrow();
    }
  });
});
