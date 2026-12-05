import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { JON_DO_DEMO_ACCOUNT } from '@shivala/protocol/simulated';
import { SIMULATOR_DEV_WALLET_KEY } from '@shivala/wallet-connector';
import { createSimulatedBet360, readDemoBalance } from '@shivala/wallet-connector/simulated';
import { describe, expect, it } from 'vitest';

/**
 * J3-S1, step 4 — `npm run play` (scripts/play.sh), the command the product owner types.
 *
 * The launcher was RUN by the tester (docs/TEST-REPORT.md §14.4: started, played, stopped with
 * Ctrl+C, with SIGTERM, by closing the terminal, launched twice, stopped in mid-round and
 * launched again). These tests keep, on the text of the script, the facts that run established
 * and the defects it found. A defect stays an `it.fails` named by its number until it is fixed.
 */
const root = (file: string): string => readFileSync(fileURLToPath(new URL(`../../../${file}`, import.meta.url)), 'utf8');
const script = root('scripts/play.sh');
const walletPackage = JSON.parse(root('services/wallet-connector/package.json')) as { scripts: Record<string, string> };

/**
 * J6 (Seydou, wave 1 follow-up): the launcher RUN up to its first step, in a scratch copy of the
 * script (so its `.play/` lands in the scratch directory, never in the repository) and with a
 * PATH holding no `npm`: a launch that passes the guards stops at "1/7 Construction…" with
 * "la construction a échoué"; a refused one never prints "Construction". The ports are taken
 * high and unused, so the port guard (which comes after the address guard) stays silent.
 */
function runLauncherGuards(env: Readonly<Record<string, string>>): { status: number | null; stdout: string; stderr: string; passedTheGuards: boolean } {
  const scratch = mkdtempSync(path.join(tmpdir(), 'seydou-play-guards-'));
  try {
    mkdirSync(path.join(scratch, 'scripts'));
    mkdirSync(path.join(scratch, 'bin'));
    copyFileSync(fileURLToPath(new URL('../../../scripts/play.sh', import.meta.url)), path.join(scratch, 'scripts/play.sh'));
    for (const tool of ['dirname', 'mkdir']) {
      const found = spawnSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim();
      symlinkSync(found, path.join(scratch, 'bin', tool));
    }
    const ports = { WALLET_CONNECTOR_PORT: '1', BETS_PORT: '2', GATEWAY_PORT: '3', CLIENT_PORT: '4' };
    const result = spawnSync('/bin/bash', [path.join(scratch, 'scripts/play.sh')], { encoding: 'utf8', timeout: 20_000, env: { PATH: path.join(scratch, 'bin'), HOME: scratch, ...ports, ...env } });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr, passedTheGuards: result.stdout.includes('Construction') };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

describe('scripts/play.sh — what the run of the tester established', () => {
  it('turns the two keys of D-097 itself, whatever the shell says: it is a development tool and says so', () => {
    expect(script).toMatch(/^export NODE_ENV=development$/m);
    expect(script).toMatch(/^export BET360_INTEGRATION_MODE=simulated$/m);
    expect(script).toMatch(/DEVELOPMENT ONLY/);
    expect(script).toContain('argent fictif');
  });

  it('stops every service on Ctrl+C, on SIGTERM and when one of them dies', () => {
    expect(script).toMatch(/trap stop_all INT TERM EXIT/);
    expect(script).toMatch(/kill -TERM "\$pid"/);
    expect(script).toMatch(/if ! kill -0 "\$pid"/);
  });

  it('serves the game on the loopback interface, and its working files are not committed', () => {
    expect(script).toMatch(/CLIENT_HOST="\$\{CLIENT_HOST:-127\.0\.0\.1\}"/);
    expect(root('.gitignore')).toMatch(/^\.play\/$/m);
    expect(root('.gitignore')).toMatch(/^seed-chain\*\.json$/m);
  });

  it('FACT — under `npm run play` the internal API of the bets service takes UNSIGNED calls (no BETS_INTERNAL_AUTH_KEYS): anything on the machine can bet for Jon Do on port 8081 without the gateway', () => {
    // Development only, loopback only, play money only: said, not counted as a defect. The
    // signed path is the one the tester's stack runs (stack.ts sets the key on both sides).
    expect(script).not.toContain('BETS_INTERNAL_AUTH_KEYS');
    expect(script).not.toContain('INTERNAL_AUTH_SECRET');
  });
});

describe('scripts/play.sh — defects found by running it', () => {
  it('EC-59 — the command the launcher prints to read the balance should work as typed in a new terminal', () => {
    // Printed: "Solde :  npm run balance -w @shivala/wallet-connector". Typed as it is, it ends
    // with "SimulatorConfigError: this tool reads the SIMULATED wallet only: it needs
    // NODE_ENV=development or test AND BET360_INTEGRATION_MODE=simulated" (the launcher exports
    // the two variables for its own children only). It also rebuilds two packages while the
    // game runs. Minor. Owner: coordinator (scripts/play.sh) or Mariam (the npm script).
    const printed = /Solde :\s+(.*)"/.exec(script)?.[1] ?? '';
    const npmScript = walletPackage.scripts['balance'] ?? '';
    const carriesTheTwoKeys = (text: string): boolean => text.includes('NODE_ENV=') && text.includes('BET360_INTEGRATION_MODE=simulated');
    expect(printed).toContain('balance');
    expect(carriesTheTwoKeys(printed) || carriesTheTwoKeys(npmScript)).toBe(true);
  });

  it('EC-59 CONFIRMED (J6, Seydou) — the variables the printed command sets are enough for the balance tool: it reads Jon Do\'s balance at a simulated Bet360, from a shell that has nothing else', async () => {
    // The printed line, as the player copies it: its `NAME=value` words before `npm`.
    const printed = /Solde :\s+(.*)"/.exec(script)?.[1] ?? '';
    const assignments = Object.fromEntries([...(printed.split(' npm ')[0] ?? '').matchAll(/(\w+)=(\S+)/g)].map((match) => [match[1] ?? '', match[2] ?? '']));
    expect(Object.keys(assignments).sort()).toEqual(['BET360_INTEGRATION_MODE', 'NODE_ENV']);
    const simulator = createSimulatedBet360({ env: { NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' }, keys: { [SIMULATOR_DEV_WALLET_KEY.keyId]: new TextEncoder().encode(SIMULATOR_DEV_WALLET_KEY.secret) }, accounts: [JON_DO_DEMO_ACCOUNT] });
    const { walletBaseUrl } = await simulator.listen(0);
    try {
      // WALLET_BASE_URL only because this simulator is not on the default port 8082 of `npm run play`.
      const read = await readDemoBalance({ ...assignments, WALLET_BASE_URL: walletBaseUrl });
      expect(read).toEqual({ playerId: JON_DO_DEMO_ACCOUNT.playerId, balance: JON_DO_DEMO_ACCOUNT.openingBalance });
      // And without them (a new terminal, the command typed without its prefix): refused, as EC-59 saw it.
      await expect(readDemoBalance({ WALLET_BASE_URL: walletBaseUrl })).rejects.toThrow(/SIMULATED wallet only/);
    } finally {
      await simulator.close();
    }
  });

  it('EC-61 — a stop asked by the player should end with "Tout est arrêté." and say what is still running, not with "Un service s\'est arrêté. Regardez .play/logs/."', () => {
    // Observed three times (Ctrl+C, SIGTERM, terminal closed): after `stop_all` the script goes
    // back to its watch loop, finds its own services dead, prints the failure message and
    // exits with code 1. And nothing tells the player that PostgreSQL and Redis keep running
    // on ports 5432 and 6379 (it is written in the header of the script only). A second
    // `npm run play` beside a running one prints "Le jeu est prêt" (the first one answers),
    // then "Tout est arrêté." while the game still runs, and truncates the logs of the first.
    // Minor. Owner: coordinator.
    const stopAll = /stop_all\(\) \{([\s\S]*?)\n\}/.exec(script)?.[1] ?? '';
    expect(stopAll).toMatch(/\bexit\b/);
    expect(stopAll).toMatch(/dev:infra:local:down/);
  });

  it('EC-62 — the launcher should refuse a DATABASE_URL or a REDIS_URL that is not on this machine', () => {
    // It forces NODE_ENV=development and the simulated mode, then applies the migrations, writes
    // the demonstration configuration and starts services on WHATEVER DATABASE_URL and REDIS_URL
    // the shell holds. With the variables of a real environment in the shell, play money bets
    // and a demonstration configuration go to a real database, and the game configuration key
    // of a real Redis is rewritten. Not tried on a real environment; read in the script. The
    // locks of D-097 cannot help: the launcher turns both keys. Medium. Owner: coordinator.
    expect(script).toMatch(/(127\.0\.0\.1|localhost)[\s\S]{0,400}(refus|ERREUR|fail)/);
    expect(script).toMatch(/DATABASE_URL[\s\S]{0,200}(127\.0\.0\.1|localhost)[\s\S]{0,200}fail /);
  });

  it('EC-62 CONFIRMED (J6, Seydou) — run: a DATABASE_URL or a REDIS_URL of another machine is refused before anything is built, migrated or started; this machine\'s pass', () => {
    const local = { DATABASE_URL: 'postgres://shivala:x@127.0.0.1:5432/shivala_dev', REDIS_URL: 'redis://127.0.0.1:6379' };
    const remoteDatabase = runLauncherGuards({ ...local, DATABASE_URL: 'postgres://shivala:x@db.bet360.example:5432/shivala' });
    expect(remoteDatabase.status).toBe(1);
    expect(remoteDatabase.stderr).toContain('DATABASE_URL ne désigne pas cette machine');
    expect(remoteDatabase.passedTheGuards).toBe(false);
    const remoteRedis = runLauncherGuards({ ...local, REDIS_URL: 'redis://cache.bet360.example:6379' });
    expect(remoteRedis.status).toBe(1);
    expect(remoteRedis.stderr).toContain('REDIS_URL ne désigne pas cette machine');
    expect(remoteRedis.passedTheGuards).toBe(false);
    // The control: this machine's addresses go on to the build (which fails here, on purpose: no npm).
    for (const accepted of [local, { DATABASE_URL: 'postgres://shivala:x@localhost/shivala_dev', REDIS_URL: 'redis://localhost:6379' }]) {
      const run = runLauncherGuards(accepted);
      expect(run.passedTheGuards, run.stdout + run.stderr).toBe(true);
      expect(run.stderr).toContain('la construction a échoué');
      // EC-61 on the failure path: the stop message, the code of the failure.
      expect(run.stdout).toContain('Tout est arrêté.');
      expect(run.status).toBe(1);
    }
  });

  it('EC-69 CLOSED (coordinator) — the address guard of EC-62 should judge the HOST the drivers will connect to, not the text: three addresses of another machine pass it', () => {
    // Found by running the guard (J6, Seydou). The `case` patterns match on text: `redis://127.0.0.1*`
    // takes `redis://127.0.0.1.cache.example:6379` (host 127.0.0.1.cache.example for ioredis), and
    // `redis://127.0.0.1@cache.example:6379` (user "127.0.0.1", host cache.example);
    // `*@127.0.0.1:*` takes `postgres://u:p@127.0.0.1:5432/db?host=db.example` (node-postgres
    // connects to db.example: the `host` parameter wins). Minor: such an address is not what a real
    // environment's shell usually holds; but the guard is the only lock left once the launcher has
    // turned both keys of D-097. Fix: parse the URL (`new URL`), compare its hostname, refuse a
    // `host` parameter. Owner: coordinator (scripts/play.sh).
    const local = { DATABASE_URL: 'postgres://shivala:x@127.0.0.1:5432/shivala_dev', REDIS_URL: 'redis://127.0.0.1:6379' };
    const passing = [
      { ...local, REDIS_URL: 'redis://127.0.0.1.cache.example:6379' },
      { ...local, REDIS_URL: 'redis://127.0.0.1@cache.example:6379' },
      { ...local, DATABASE_URL: 'postgres://shivala:x@127.0.0.1:5432/shivala?host=db.example' },
    ].filter((env) => runLauncherGuards(env).passedTheGuards);
    expect(passing).toEqual([]);
  });
  it('EC-66 — the fairness page served by `npm run play` should propose the public salt the engine was given, or every round shows "✘ échec"', () => {
    // The engine gets PUBLIC_SALT (default `dev-public-salt-not-for-production`); the client's
    // fairness page proposes VITE_PUBLIC_SALT, which the launcher never sets, so the client's
    // default `shivala-test-public-salt-v1` is used: every round of the demonstration is listed
    // "✘ échec" and its detail says "Échec de la vérification" in red (seen in Chrome on the real
    // `npm run play`, TEST-REPORT §15). The money is not concerned. Medium (demonstration).
    // Owner: coordinator (launcher), Inès (client default).
    expect(script).toMatch(/VITE_PUBLIC_SALT="?\$\{?PUBLIC_SALT/);
  });

  it('EC-66 CONFIRMED (J6, Seydou) — the two ends of that line: the client reads VITE_PUBLIC_SALT, the engine reads PUBLIC_SALT, and the launcher exports the one it gives the client', () => {
    // The line above is only right if both programs read those names (seen in Chrome on
    // `npm run play` by the coordinator, 2026-12-04; held here on the text of the three files).
    expect(root('apps/game-client/src/main.ts')).toMatch(/import\.meta\.env\['VITE_PUBLIC_SALT'\]/);
    expect(root('services/engine/src/process/config.ts')).toMatch(/env\['PUBLIC_SALT'\]/);
    expect(script).toMatch(/^export PUBLIC_SALT=/m);
  });
});
