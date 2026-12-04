import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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
  it.fails('EC-66 — the fairness page served by `npm run play` should propose the public salt the engine was given, or every round shows "✘ échec"', () => {
    // The engine gets PUBLIC_SALT (default `dev-public-salt-not-for-production`); the client's
    // fairness page proposes VITE_PUBLIC_SALT, which the launcher never sets, so the client's
    // default `shivala-test-public-salt-v1` is used: every round of the demonstration is listed
    // "✘ échec" and its detail says "Échec de la vérification" in red (seen in Chrome on the real
    // `npm run play`, TEST-REPORT §15). The money is not concerned. Medium (demonstration).
    // Owner: coordinator (launcher), Inès (client default).
    expect(script).toMatch(/VITE_PUBLIC_SALT="?\$\{?PUBLIC_SALT/);
  });
});
