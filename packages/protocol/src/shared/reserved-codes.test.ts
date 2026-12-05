import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { errorCodeV8Schema, ERROR_CODES_V8 } from '../client/v8/messages.js';
import { OPERATIONAL_ALERTS, RESERVED_MULTI_OPERATOR_ALERTS } from './alerts.js';
import {
  BET_REJECTION_CODES,
  ERROR_CODES,
  MULTI_OPERATOR_ERROR_CODES,
  RESERVED_MULTI_OPERATOR_ERROR_CODES,
  errorCodeSchema,
  reservedMultiOperatorErrorCodeSchema,
} from './error-codes.js';

describe('D-118, D-119 — codes of the multi-operator platform', () => {
  it('J6-A3 — GAME_SUSPENDED and PLAYER_EXCLUDED are live: in ERROR_CODES, no longer reserved', () => {
    expect([...MULTI_OPERATOR_ERROR_CODES]).toEqual(['GAME_SUSPENDED', 'PLAYER_EXCLUDED']);
    for (const code of MULTI_OPERATOR_ERROR_CODES) {
      expect(ERROR_CODES).toContain(code);
      expect(v.is(errorCodeSchema, code)).toBe(true);
    }
    expect([...RESERVED_MULTI_OPERATOR_ERROR_CODES]).toEqual([]);
    // The name kept for version 8, the launcher and the bets API still accepts exactly the two.
    for (const code of MULTI_OPERATOR_ERROR_CODES) expect(v.is(reservedMultiOperatorErrorCodeSchema, code)).toBe(true);
    expect(v.is(reservedMultiOperatorErrorCodeSchema, 'PLAYER_BLOCKED')).toBe(false);
  });

  it('version 8 lists every code once (the game client keeps one label per code), and version 7 bet.rejected keeps its list', () => {
    expect(new Set(ERROR_CODES_V8).size).toBe(ERROR_CODES_V8.length);
    expect([...ERROR_CODES_V8].sort()).toEqual([...ERROR_CODES].sort());
    for (const code of MULTI_OPERATOR_ERROR_CODES) expect(v.is(errorCodeV8Schema, code)).toBe(true);
    // PROTOCOL.md §5.10 (version 7) is frozen by the tester: the two codes are not in it.
    for (const code of MULTI_OPERATOR_ERROR_CODES) expect(BET_REJECTION_CODES as readonly string[]).not.toContain(code);
  });

  it('the reserved alerts share no name with a live alert nor with an error code; the live catalogue keeps its twenty', () => {
    const reserved = Object.keys(RESERVED_MULTI_OPERATOR_ALERTS);
    expect(reserved.filter((code) => code in OPERATIONAL_ALERTS)).toEqual([]);
    expect(reserved.filter((code) => (ERROR_CODES as readonly string[]).includes(code))).toEqual([]);
    expect(Object.keys(OPERATIONAL_ALERTS)).toHaveLength(20);
  });

  it('J6-A3 — RECONCILIATION_DISCREPANCY is reserved, immediate (request of Mariam, J3-M2)', () => {
    expect(RESERVED_MULTI_OPERATOR_ALERTS.RECONCILIATION_DISCREPANCY).toBe('IMMEDIATE');
    expect('RECONCILIATION_DISCREPANCY' in OPERATIONAL_ALERTS).toBe(false);
    expect(Object.keys(RESERVED_MULTI_OPERATOR_ALERTS)).toHaveLength(8);
  });
});
