import { readFile } from 'node:fs/promises';

import {
  backofficeScopeSettingValue,
  DEMO_OPERATORS_SEED_FILE,
  DB_AUDIT_CHAIN_GENESIS,
  DB_BACKOFFICE_ROLES,
  DB_CHANGE_REQUEST_DECISIONS,
  DB_CHANGE_REQUEST_KINDS,
  DB_CURRENCIES,
  DB_DEFAULT_ROOM_ID,
  DB_EXPORT_KINDS,
  DB_EXPORT_STATES,
  DB_LEGACY_OPERATOR_ID,
  DB_OPERATOR_CONFIG_KEYS,
  DB_OPERATOR_STATUSES,
  DB_ROOM_CONFIG_KEYS,
} from '@shivala/db';
import {
  CURRENCIES,
  DEFAULT_ROOM_ID,
  OPERATOR_GAME_CONFIG_KEYS,
  OPERATOR_ID_PATTERN,
  ROOM_GAME_CONFIG_KEYS,
  TEST_OPERATOR_GAME_CONFIGS,
} from '@shivala/protocol';
import {
  AUDIT_CHAIN_GENESIS,
  BACKOFFICE_ROLES,
  CHANGE_REQUEST_ACTIONS,
  CHANGE_REQUEST_STATES,
  EXPORT_KINDS,
  EXPORT_STATES,
  OPERATOR_STATUSES,
} from '@shivala/protocol/backoffice';
import type { ChangeRequestPayload } from '@shivala/protocol/backoffice';
import { describe, expect, it } from 'vitest';

// Compile-time: every kind of the contract is a kind of the table, and the other way round.
type DbKind = (typeof DB_CHANGE_REQUEST_KINDS)[number];
const contractKindsAreInTheTable: readonly DbKind[] = [] as readonly ChangeRequestPayload['kind'][];
const tableKindsAreInTheContract: readonly ChangeRequestPayload['kind'][] = [] as readonly DbKind[];
void contractKindsAreInTheTable;
void tableKindsAreInTheContract;

// J6-M1: the multi-operator schema (migrations 0012, 0013) mirrors the contracts of J6-A1.
// `@shivala/db` checks its lists against the SQL; this file checks them against the contract.

const sorted = (values: readonly string[]): string[] => [...values].sort();

describe('the multi-operator schema mirrors the contracts of J6-A1', () => {
  it.each([
    ['currencies (D-114)', DB_CURRENCIES, CURRENCIES],
    ['room keys of the configuration (D-106)', DB_ROOM_CONFIG_KEYS, ROOM_GAME_CONFIG_KEYS],
    ['operator keys of the configuration (D-106)', DB_OPERATOR_CONFIG_KEYS, OPERATOR_GAME_CONFIG_KEYS],
    ['operator statuses', DB_OPERATOR_STATUSES, OPERATOR_STATUSES],
    ['back-office roles (D-108)', DB_BACKOFFICE_ROLES, BACKOFFICE_ROLES],
    ['decisions of a change request', DB_CHANGE_REQUEST_DECISIONS, CHANGE_REQUEST_STATES.filter((state) => state !== 'PROPOSED')],
    ['export kinds', DB_EXPORT_KINDS, EXPORT_KINDS],
    ['export states', DB_EXPORT_STATES, EXPORT_STATES],
    ['kinds of change requests', DB_CHANGE_REQUEST_KINDS, Object.keys(CHANGE_REQUEST_ACTIONS)],
  ] as const)('%s', (_name, database, contract) => {
    expect(sorted(database)).toEqual(sorted(contract));
  });

  it('the room of V1, the legacy operator, the genesis of the audit chain', () => {
    expect(DB_DEFAULT_ROOM_ID).toBe(DEFAULT_ROOM_ID);
    expect(DB_LEGACY_OPERATOR_ID).toMatch(OPERATOR_ID_PATTERN);
    expect(TEST_OPERATOR_GAME_CONFIGS).toHaveProperty(DB_LEGACY_OPERATOR_ID);
    expect(TEST_OPERATOR_GAME_CONFIGS[DB_LEGACY_OPERATOR_ID].currency).toBe('XOF');
    expect(DB_AUDIT_CHAIN_GENESIS).toBe(AUDIT_CHAIN_GENESIS);
  });

  it('the scope setting accepts the operator identifiers of the contract, and nothing else', () => {
    expect(backofficeScopeSettingValue({ kind: 'PLATFORM' })).toBe('*');
    expect(backofficeScopeSettingValue({ kind: 'OPERATORS', operatorIds: ['demo-xof', 'demo-eur'] })).toBe('demo-xof,demo-eur');
    for (const bad of ['', 'Demo', 'demo,eur', 'a b', '-a', '*']) {
      expect(OPERATOR_ID_PATTERN.test(bad), bad).toBe(false);
      expect(() => backofficeScopeSettingValue({ kind: 'OPERATORS', operatorIds: [bad] }), bad).toThrow(RangeError);
    }
    expect(() => backofficeScopeSettingValue({ kind: 'OPERATORS', operatorIds: [] })).toThrow(RangeError);
  });

  it('the demonstration operator demo-eur of seed:demo has the limits of TEST_OPERATOR_GAME_CONFIGS, in euro cents', async () => {
    const sql = await readFile(DEMO_OPERATORS_SEED_FILE, 'utf8');
    const values = Object.fromEntries([...sql.matchAll(/^\s+\('([A-Za-z]+)',\s+'([^']+)'\),?$/gm)].map((match) => [match[1], JSON.parse(match[2] ?? 'null') as unknown]));
    expect(values).toEqual(TEST_OPERATOR_GAME_CONFIGS['demo-eur']);
  });
});
