import { describe, expect, it } from 'vitest';

import { OPERATIONAL_ALERTS, RESERVED_MULTI_OPERATOR_ALERTS } from './alerts.js';
import { ERROR_CODES, RESERVED_MULTI_OPERATOR_ERROR_CODES } from './error-codes.js';

describe('D-118 — codes reserved for the multi-operator platform', () => {
  it('the two codes for players are reserved, not yet live (they need protocol version 8 and a label in the client)', () => {
    expect([...RESERVED_MULTI_OPERATOR_ERROR_CODES]).toEqual(['GAME_SUSPENDED', 'PLAYER_EXCLUDED']);
    expect(RESERVED_MULTI_OPERATOR_ERROR_CODES.filter((code) => (ERROR_CODES as readonly string[]).includes(code))).toEqual([]);
  });

  it('the reserved alerts share no name with a live alert nor with an error code', () => {
    const reserved = Object.keys(RESERVED_MULTI_OPERATOR_ALERTS);
    expect(reserved.filter((code) => code in OPERATIONAL_ALERTS)).toEqual([]);
    expect(reserved.filter((code) => (ERROR_CODES as readonly string[]).includes(code) || (RESERVED_MULTI_OPERATOR_ERROR_CODES as readonly string[]).includes(code))).toEqual([]);
    expect(Object.keys(OPERATIONAL_ALERTS)).toHaveLength(20);
  });
});
