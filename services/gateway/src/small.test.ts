import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createJsonLogger } from './logger.js';
import { isOriginAllowed, parseOriginRules } from './origin.js';
import { VERSION } from './index.js';

const SRC = import.meta.dirname;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const full = path.join(directory, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return full.endsWith('.ts') ? [full] : [];
  });
}
const ALL = sourceFiles(SRC);
/** What the process is made of: neither a test nor test support. */
const PRODUCTION = ALL.filter((file) => !file.endsWith('.test.ts') && !file.includes(`${path.sep}testing${path.sep}`));
const rel = (file: string): string => path.relative(SRC, file);

describe('imports (PLAN J3-Y1, addition of 2026-12-02, point 1)', () => {
  it('ONE file of the gateway imports the simulated contract: the module that reads a session token', () => {
    expect(PRODUCTION.length).toBeGreaterThan(8);
    const importing = PRODUCTION.filter((file) => /@shivala\/protocol\/simulated|@shivala\/wallet-connector\/simulated/.test(readFileSync(file, 'utf8')));
    expect(importing.map(rel)).toEqual(['session-verifier.ts']);
    // And no production file reaches it through the test support.
    expect(PRODUCTION.filter((file) => /from '\.\.?\/(testing\/|.*\.test\.js)/.test(readFileSync(file, 'utf8'))).map(rel)).toEqual([]);
  });

  it('only that module names a token: no other production file reads, parses or holds one', () => {
    const naming = PRODUCTION.filter((file) => /parseUnverifiedSimulatedSessionToken|looksLikeSimulatedSessionToken|shsim1/.test(readFileSync(file, 'utf8')));
    expect(naming.map(rel)).toEqual(['session-verifier.ts']);
    // The gateway hands the token of `session.open` to the verifier of the operator and keeps
    // nothing of it (J6-Y1: read from the frame of version 7 or 8, then handed over, once).
    const gateway = readFileSync(path.join(SRC, 'gateway.ts'), 'utf8');
    expect(gateway.match(/[\w.]+\.token\b/g)).toEqual(['parsed.value.token', 'presented.token', 'credential.token']);
    expect(gateway).toContain('await operator.verifier.verify(credential.token)');
    // The launch ticket: read from the frame, handed to the launcher, nothing else.
    expect(gateway.match(/[\w.]+\.ticket\b/g)).toEqual(['presented.ticket', 'credential.ticket']);
    expect(gateway).toContain('this.#launcher.redeem(credential.ticket, operatorId)');
    // The launcher hands the operator's token to the verifier of that operator only.
    const launcher = readFileSync(path.join(SRC, 'launcher.ts'), 'utf8');
    expect(launcher.match(/[\w.]+\.operatorPlayerToken\b/g)).toEqual(['launch.operatorPlayerToken']);
    expect(launcher).toContain('await operator.verifier.verify(launch.operatorPlayerToken)');
    // A ticket goes to the store as its SHA-256 only.
    expect(launcher.match(/tickets\.(put|take)\(\w+\(\w+\)/g)).toEqual(['tickets.put(sha256HexOf(ticket)', 'tickets.take(sha256HexOf(ticket)']);
  });

  it('NO RULE OF THE GAME in the gateway: no production file imports the fairness package, the database, nor computes on a multiplier or a payout', () => {
    for (const file of PRODUCTION) {
      const text = readFileSync(file, 'utf8');
      expect(text, rel(file)).not.toMatch(/@shivala\/(fairness|db|bets|engine)|from 'pg'/);
      expect(text, rel(file)).not.toMatch(/computeCrashPoint|cashoutPayout|growthRatePerMs|Math\.(floor|round|ceil|exp|pow)\(/);
    }
  });

  it('no production file writes to the console or reads the clock of the race', () => {
    for (const file of PRODUCTION) expect(readFileSync(file, 'utf8'), rel(file)).not.toMatch(/console\.|performance\.now/);
  });
});

describe('origin rules', () => {
  it('an entry is an exact origin or an origin with any port; nothing else is a pattern', () => {
    const rules = parseOriginRules(['http://localhost:*', 'https://jeu.example', 'http://[::1]:5173']);
    for (const origin of ['http://localhost:5173', 'http://localhost:80', 'http://localhost', 'http://LOCALHOST:5173', 'https://jeu.example', 'http://[::1]:5173']) expect(isOriginAllowed(origin, rules, false), origin).toBe(true);
    for (const origin of ['https://localhost:5173', 'https://jeu.example:443', 'https://jeu.example.evil.test', 'https://evil.test/https://jeu.example', 'null', '', 'http://localhost:*']) expect(isOriginAllowed(origin, rules, true), origin).toBe(false);
    expect(isOriginAllowed(undefined, rules, true)).toBe(true);
    expect(isOriginAllowed(undefined, rules, false)).toBe(false);
    for (const entry of ['*', 'https://*.example', 'jeu.example', 'https://jeu.example/', 'ws://jeu.example']) expect(() => parseOriginRules([entry]), entry).toThrow(RangeError);
  });
});

describe('journal', () => {
  it('one JSON object per line, with the instant, the level, the service and the event; lines below the level are not written', () => {
    const lines: string[] = [];
    const logger = createJsonLogger({ level: 'info', write: (line) => lines.push(line), nowMs: () => Date.UTC(2026, 11, 2, 10, 0, 0), base: { gatewayId: 'gw-1' } });
    logger.debug('not_written');
    logger.info('session_opened', { sessionId: 'sim-session-0001', generation: 3 });
    logger.error('alert', { code: 'SIMULATED_TOKEN_PRESENTED', count: 2 });
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
      { ts: '2026-12-02T10:00:00.000Z', level: 'info', service: 'gateway', event: 'session_opened', gatewayId: 'gw-1', sessionId: 'sim-session-0001', generation: 3 },
      { ts: '2026-12-02T10:00:00.000Z', level: 'error', service: 'gateway', event: 'alert', gatewayId: 'gw-1', code: 'SIMULATED_TOKEN_PRESENTED', count: 2 },
    ]);
    expect(lines.every((line) => !line.includes('\n'))).toBe(true);
  });
});

describe('@shivala/gateway', () => {
  it('exports its version marker', () => {
    expect(VERSION).toBe('0.0.0');
  });
});
