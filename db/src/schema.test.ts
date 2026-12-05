import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DEMO_GAME_CONFIG_SEED_FILE, DevSeedRefusedError, DEV_GAME_CONFIG_SEED_FILE, demoSeedRefusal, seedDemonstrationGameConfig, seedDevelopmentGameConfig } from './dev-seed.js';
import { MIGRATIONS_DIRECTORY, SCHEMA_OWNER_ROLE } from './migrator.js';
import {
  APPEND_ONLY_TABLES,
  DB_BET_STATUS_TRANSITIONS,
  DB_BET_STATUSES,
  DB_BET_TRANSITION_TRIGGERS,
  DB_CONSTRAINTS,
  DB_DRAW_PARAMETER_NOTICE_HOURS,
  DB_ENGINE_EVENT_ANOMALIES,
  DB_NOTICE_BOUND_CONFIG_KEYS,
  DB_NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY,
  DB_NOTICE_VERDICT_REASONS,
  DB_REFUSED_CREDIT_PAYOUT_DEADLINE_HOURS,
  DB_ROLES,
  DB_ROUND_STATES,
  DB_ROUND_VOID_REASONS,
  DB_TABLE_NAMES,
  DB_VOIDABLE_ROUND_STATES,
  DB_WALLET_TX_TYPES,
  WALLET_TX_STATUSES,
} from './schema.js';

// File-system only: no database. What PostgreSQL really enforces is in *.integration.test.ts.

const readMigrations = async (): Promise<string> => {
  const fileNames = (await readdir(MIGRATIONS_DIRECTORY)).sort();
  const texts = await Promise.all(fileNames.map((fileName) => readFile(join(MIGRATIONS_DIRECTORY, fileName), 'utf8')));
  // Comments out, whitespace folded: the tests read statements, not prose.
  return texts
    .join('\n')
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ');
};

const sqlList = (values: readonly string[]): string => `(${values.map((value) => `'${value}'`).join(', ')})`;

describe('schema constants mirror the SQL of the migrations (J2-M1)', () => {
  it('creates every table named in DB_TABLES, and no other', async () => {
    const sql = await readMigrations();
    const created = [...sql.matchAll(/CREATE TABLE ([a-z_]+) \(/g)].map((match) => match[1]);
    expect(created.sort()).toEqual([...DB_TABLE_NAMES].sort());
  });

  it.each([
    ['rounds.state', 'state IN', DB_ROUND_STATES],
    ['rounds.void_reason', 'void_reason IN', DB_ROUND_VOID_REASONS],
    ['rounds.voided_in_state', 'voided_in_state IN', DB_VOIDABLE_ROUND_STATES],
    ['bets.status', 'CHECK (status IN', DB_BET_STATUSES],
    ['bets.status_trigger', 'status_trigger IN', DB_BET_TRANSITION_TRIGGERS],
    ['wallet_tx.type', 'CHECK (type IN', DB_WALLET_TX_TYPES],
    ['wallet_tx.status', 'wallet_tx_status_valid CHECK (status IN', WALLET_TX_STATUSES],
    ['engine_events_applied.anomaly', 'anomaly IN', DB_ENGINE_EVENT_ANOMALIES],
    ['game_config notice keys', 'NEW.key IN', DB_NOTICE_BOUND_CONFIG_KEYS],
  ] as const)('constrains %s to the values of its enumeration', async (_column, prefix, values) => {
    const sql = (await readMigrations()).replace(/\( /g, '(').replace(/ \)/g, ')');
    expect(sql).toContain(`${prefix} ${sqlList(values)}`);
  });

  it('writes one branch per allowed bet transition in bets_guard_update', async () => {
    const sql = await readMigrations();
    const body = /CREATE FUNCTION bets_guard_update\(\).*?\$\$ (.*?) \$\$/.exec(sql)?.[1] ?? '';
    // 0007 adds a second guard next to this one; it never redefines the transitions.
    expect(sql).not.toContain('CREATE OR REPLACE FUNCTION bets_guard_update');
    const branches = [...body.matchAll(/OLD\.status = '([A-Z]+)' AND NEW\.status = '([A-Z]+)' AND NEW\.status_trigger (?:= '([A-Z_]+)'|IN \(([^)]*)\))/g)];
    const written = branches.flatMap(([, from, to, single, several]) =>
      (single ?? several ?? '')
        .split(',')
        .map((trigger) => trigger.trim().replace(/'/g, ''))
        .map((trigger) => `${String(from)}>${String(to)}:${trigger}`),
    );
    expect(written.sort()).toEqual(DB_BET_STATUS_TRANSITIONS.map((t) => `${t.from}>${t.to}:${t.trigger}`).sort());
  });

  it('names in the SQL every constraint the services map to a business answer', async () => {
    const sql = await readMigrations();
    for (const name of Object.values(DB_CONSTRAINTS)) {
      expect(sql, name).toContain(name);
    }
  });

  it('writes the notice period of D-055 as a constant of the schema', async () => {
    const sql = await readMigrations();
    expect(DB_DRAW_PARAMETER_NOTICE_HOURS).toBe(24);
    expect(sql).toContain(`effective_at >= announced_at + interval '${String(DB_DRAW_PARAMETER_NOTICE_HOURS)} hours'`);
  });

  it('binds the five keys of D-063 in the LAST definition of both notice functions (migration 0007)', async () => {
    const sql = (await readMigrations()).replace(/\( /g, '(').replace(/ \)/g, ')');
    for (const name of ['game_config_guard_insert', 'game_config_check_prompt_commit']) {
      const definitions = [...sql.matchAll(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION ${name}\\(\\).*?\\$\\$ (.*?) \\$\\$`, 'g'))];
      expect(definitions.at(-1)?.[1], name).toContain(`NEW.key IN ${sqlList(DB_NOTICE_BOUND_CONFIG_KEYS)}`);
    }
  });

  it('caps the pending changes of a bound key at four in the LAST definition of the guard (0010, D-071)', async () => {
    const sql = await readMigrations();
    const definitions = [...sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION game_config_guard_insert\(\).*?\$\$ (.*?) \$\$/g)];
    expect(DB_NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY).toBe(4);
    expect(definitions.at(-1)?.[1]).toContain(`valid_from > NEW.created_at) >= ${String(DB_NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY)} THEN`);
  });

  it('writes in the CHECK of the verdicts the reasons of each verdict, and no other (0010, D-072)', async () => {
    const sql = (await readMigrations()).replace(/\( /g, '(').replace(/ \)/g, ')');
    for (const [verdict, reasons] of Object.entries(DB_NOTICE_VERDICT_REASONS)) {
      expect(sql).toContain(`(verdict = '${verdict}' AND reason IN ${sqlList(reasons)})`);
    }
    expect(sql).toContain(`verdict IN ${sqlList(Object.keys(DB_NOTICE_VERDICT_REASONS))}`);
  });

  it('creates the four group roles of D-075 without login and without any password in the repository', async () => {
    const sql = await readMigrations();
    expect(sql).toContain(`ARRAY ARRAY[${Object.values(DB_ROLES).map((role) => `'${role}'`).join(', ')}]`);
    expect(sql).toContain('NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS');
    // `password_hash` (0013) is a column of the back-office users; a role password is the word alone.
    expect(sql).not.toMatch(/\bPASSWORD\b/i);
    expect(sql).not.toMatch(/CREATE ROLE [^%]/);
    expect(SCHEMA_OWNER_ROLE).toBe(DB_ROLES.owner);
    // No right that removes or rewrites a row is ever granted, to any role.
    const grants = [...sql.matchAll(/GRANT ([^;']*?) ON /g)].map((match) => match[1] ?? '');
    expect(grants.length).toBeGreaterThan(5);
    for (const rights of grants) expect(rights).not.toMatch(/DELETE|TRUNCATE|TRIGGER|REFERENCES|ALL/);
  });

  it('writes the 24 h deadline of a refused credit as a constant of the schema (D-066)', async () => {
    const sql = await readMigrations();
    expect(DB_REFUSED_CREDIT_PAYOUT_DEADLINE_HOURS).toBe(24);
    expect(sql).toContain(`refused_instant + interval '${String(DB_REFUSED_CREDIT_PAYOUT_DEADLINE_HOURS)} hours'`);
    expect(sql).toContain(`payout_due_at = refused_at + interval '${String(DB_REFUSED_CREDIT_PAYOUT_DEADLINE_HOURS)} hours'`);
  });

  it('refuses UPDATE, DELETE and TRUNCATE on every append-only table, and DELETE and TRUNCATE on every table', async () => {
    const sql = await readMigrations();
    for (const table of APPEND_ONLY_TABLES) {
      expect(sql, table).toContain(`BEFORE UPDATE OR DELETE ON ${table} FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change()`);
      expect(sql, table).toContain(`BEFORE TRUNCATE ON ${table} FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change()`);
    }
    for (const table of DB_TABLE_NAMES.filter((name) => !(APPEND_ONLY_TABLES as readonly string[]).includes(name))) {
      expect(sql, table).toContain(`BEFORE DELETE ON ${table} FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete()`);
      expect(sql, table).toContain(`BEFORE TRUNCATE ON ${table} FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete()`);
    }
  });

  it('stores every amount of money as BIGINT (CONVENTIONS §4)', async () => {
    const sql = await readMigrations();
    for (const column of ['amount', 'payout', 'exposure', 'max_exposure']) {
      const declarations = [...sql.matchAll(new RegExp(` ${column} ([a-z]+)(?: NOT NULL|,)`, 'g'))].map((match) => match[1]);
      expect(declarations.length, column).toBeGreaterThan(0);
      expect(new Set(declarations), column).toEqual(new Set(['bigint']));
    }
  });
});

describe('development data set of game_config (J2-M1)', () => {
  it('labels its values as fictitious test values and seeds the sixteen keys once each', async () => {
    const sql = await readFile(DEV_GAME_CONFIG_SEED_FILE, 'utf8');
    expect(sql).toContain("'dev-seed: TEST VALUES - FICTITIOUS (D-038)'");
    const keys = [...sql.matchAll(/^\s+\('([A-Za-z]+)',\s+'[^']+'\),?$/gm)].map((match) => match[1]);
    expect(keys).toHaveLength(16);
    expect(new Set(keys).size).toBe(16);
    for (const key of DB_NOTICE_BOUND_CONFIG_KEYS) {
      expect(keys).toContain(key);
    }
  });

  it('DEMONSTRATION configuration (J3-M1): sixteen keys, the very values of the development data set, labelled as demonstration values', async () => {
    const values = (sql: string) => Object.fromEntries([...sql.matchAll(/^\s+\('([A-Za-z]+)',\s+'([^']+)'\),?$/gm)].map((match) => [match[1], match[2]]));
    const demo = await readFile(DEMO_GAME_CONFIG_SEED_FILE, 'utf8');
    expect(demo).toContain("'demo-seed: DEMONSTRATION VALUES - NOT PRODUCT DECISIONS (D-038, D-098)'");
    expect(Object.keys(values(demo))).toHaveLength(16);
    expect(values(demo)).toEqual(values(await readFile(DEV_GAME_CONFIG_SEED_FILE, 'utf8')));
    // What the demonstration says it is: stake of 100 to 100 000 XOF, two slots.
    expect(values(demo)).toMatchObject({ minBet: '100', maxBet: '100000', slotsPerPlayer: '2', maxPayoutPerBet: '5000000', maxRoundExposure: '50000000', houseEdgeBps: '300' });
  });

  it('DEMONSTRATION configuration: refuses to run, before any connection, unless NODE_ENV is development or test AND the Bet360 integration is simulated', async () => {
    expect(demoSeedRefusal({ NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'simulated' })).toBeNull();
    expect(demoSeedRefusal({ NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' })).toBeNull();
    const refused: Record<string, string | undefined>[] = [
      { NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'simulated' },
      { NODE_ENV: 'staging', BET360_INTEGRATION_MODE: 'simulated' },
      { BET360_INTEGRATION_MODE: 'simulated' },
      { NODE_ENV: 'development' },
      { NODE_ENV: 'development', BET360_INTEGRATION_MODE: 'real' },
      {},
    ];
    for (const env of refused) {
      expect(demoSeedRefusal(env), JSON.stringify(env)).not.toBeNull();
      // The connection string points nowhere: reaching the network would fail differently.
      await expect(seedDemonstrationGameConfig({ connectionString: 'postgres://nobody@127.0.0.1:1/none', env }), JSON.stringify(env)).rejects.toBeInstanceOf(DevSeedRefusedError);
    }
  });

  it('refuses to run when NODE_ENV is production, before any connection', async () => {
    // The connection string points nowhere: reaching the network would fail differently.
    await expect(
      seedDevelopmentGameConfig({ connectionString: 'postgres://nobody@127.0.0.1:1/none', env: { NODE_ENV: 'production' } }),
    ).rejects.toBeInstanceOf(DevSeedRefusedError);
  });
});
