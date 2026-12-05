import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import {
  GAME_CONFIG_KEY_SCOPES,
  OPERATOR_FIXED_GAME_CONFIG_KEYS,
  OPERATOR_GAME_CONFIG_KEYS,
  OPERATOR_GAME_CONFIG_VALUE_SCHEMAS,
  OPERATOR_MONEY_GAME_CONFIG_KEYS,
  OPERATOR_NOTICE_BOUND_GAME_CONFIG_KEYS,
  OPERATOR_RANGED_GAME_CONFIG_KEYS,
  ROOM_GAME_CONFIG_KEYS,
  ROOM_GAME_CONFIG_VALUE_SCHEMAS,
  ROOM_NOTICE_BOUND_GAME_CONFIG_KEYS,
  TEST_OPERATOR_GAME_CONFIGS,
  TEST_ROOM_GAME_CONFIG,
  gameConfigKeyScope,
  gameConfigScopeSchema,
  operatorAllowedRangesSchema,
  operatorConfigOutOfRange,
  operatorGameConfigSchema,
  operatorPublicConfigSchema,
  roomGameConfigSchema,
  roomGameConfigSnapshotSchema,
  scopedGameConfigEntrySchema,
  toOperatorPublicConfig,
  toRoomPublicConfig,
} from './config-scopes.js';
import { NOTICE_BOUND_GAME_CONFIG_KEYS } from './draw-parameter-notice.js';
import { GAME_CONFIG_KEYS, PUBLIC_GAME_CONFIG_KEYS, TEST_GAME_CONFIG } from './game-config.js';

describe('D-106, J6-A1 — every configuration key has exactly one scope', () => {
  it('the sixteen keys are split between the room and the operator, none in both, none in neither', () => {
    expect(GAME_CONFIG_KEYS).toHaveLength(16);
    const room = new Set<string>(ROOM_GAME_CONFIG_KEYS);
    const operator = new Set<string>(OPERATOR_GAME_CONFIG_KEYS);
    expect([...room].filter((key) => operator.has(key))).toEqual([]);
    expect([...room, ...operator].sort()).toEqual([...GAME_CONFIG_KEYS].sort());
    expect(Object.keys(GAME_CONFIG_KEY_SCOPES).sort()).toEqual([...GAME_CONFIG_KEYS].sort());
    for (const key of GAME_CONFIG_KEYS) {
      expect(room.has(key) ? 'ROOM' : 'OPERATOR', key).toBe(gameConfigKeyScope(key));
    }
    expect(Object.keys(ROOM_GAME_CONFIG_VALUE_SCHEMAS).sort()).toEqual([...ROOM_GAME_CONFIG_KEYS].sort());
    expect(Object.keys(OPERATOR_GAME_CONFIG_VALUE_SCHEMAS).sort()).toEqual([...OPERATOR_GAME_CONFIG_KEYS].sort());
  });

  it('what enters the draw or the clock of the engine is a room key; limits and currency are operator keys', () => {
    for (const key of ['houseEdgeBps', 'maxMultiplierCents', 'bettingDurationMs', 'growthRatePerMs', 'slotsPerPlayer'] as const) {
      expect(gameConfigKeyScope(key), key).toBe('ROOM');
    }
    for (const key of ['currency', 'minBet', 'maxBet', 'maxPayoutPerBet', 'maxRoundExposure'] as const) {
      expect(gameConfigKeyScope(key), key).toBe('OPERATOR');
    }
  });

  it('the five keys bound by the notice are split: two of the room, three of the operator', () => {
    expect([...ROOM_NOTICE_BOUND_GAME_CONFIG_KEYS, ...OPERATOR_NOTICE_BOUND_GAME_CONFIG_KEYS].sort()).toEqual([...NOTICE_BOUND_GAME_CONFIG_KEYS].sort());
    for (const key of ROOM_NOTICE_BOUND_GAME_CONFIG_KEYS) expect(gameConfigKeyScope(key)).toBe('ROOM');
    for (const key of OPERATOR_NOTICE_BOUND_GAME_CONFIG_KEYS) expect(gameConfigKeyScope(key)).toBe('OPERATOR');
  });

  it('an entry without a scope, with the scope of the other kind, or with an unknown key is refused', () => {
    const operatorScope = { kind: 'OPERATOR', operatorId: 'demo-eur' };
    const roomScope = { kind: 'ROOM', roomId: 'main' };
    expect(v.is(scopedGameConfigEntrySchema, { key: 'maxBet', scope: operatorScope, value: 15_000 })).toBe(true);
    expect(v.is(scopedGameConfigEntrySchema, { key: 'houseEdgeBps', scope: roomScope, value: 300 })).toBe(true);
    for (const key of GAME_CONFIG_KEYS) {
      expect(v.is(scopedGameConfigEntrySchema, { key, value: TEST_GAME_CONFIG[key] }), `${key} without scope`).toBe(false);
      expect(v.is(scopedGameConfigEntrySchema, { key, scope: null, value: TEST_GAME_CONFIG[key] }), `${key} null scope`).toBe(false);
      const wrong = gameConfigKeyScope(key) === 'ROOM' ? operatorScope : roomScope;
      expect(v.is(scopedGameConfigEntrySchema, { key, scope: wrong, value: TEST_GAME_CONFIG[key] }), `${key} in the wrong scope`).toBe(false);
    }
    expect(v.is(scopedGameConfigEntrySchema, { key: 'houseEdge', scope: roomScope, value: 0.03 })).toBe(false);
    expect(v.is(gameConfigScopeSchema, { kind: 'PLATFORM' })).toBe(false);
  });

  it('every key of the single-operator test configuration has a valid scoped entry', () => {
    for (const key of GAME_CONFIG_KEYS) {
      const scope = gameConfigKeyScope(key) === 'ROOM' ? { kind: 'ROOM', roomId: 'main' } : { kind: 'OPERATOR', operatorId: 'demo-xof' };
      expect(v.is(scopedGameConfigEntrySchema, { key, scope, value: TEST_GAME_CONFIG[key] }), key).toBe(true);
    }
  });
});

describe('D-114 — operator configuration in minor units of its currency', () => {
  it('the two test operators are valid; demo-xof is exactly the single-operator test values, split', () => {
    expect(v.is(roomGameConfigSchema, TEST_ROOM_GAME_CONFIG)).toBe(true);
    for (const config of Object.values(TEST_OPERATOR_GAME_CONFIGS)) expect(v.is(operatorGameConfigSchema, config)).toBe(true);
    expect({ ...TEST_ROOM_GAME_CONFIG, ...TEST_OPERATOR_GAME_CONFIGS['demo-xof'] }).toEqual({ ...TEST_GAME_CONFIG });
    expect(TEST_OPERATOR_GAME_CONFIGS['demo-eur'].currency).toBe('EUR');
  });

  it('an EUR limit in cents passes; a decimal limit is refused; limits stay coherent', () => {
    const eur = TEST_OPERATOR_GAME_CONFIGS['demo-eur'];
    expect(v.is(operatorGameConfigSchema, { ...eur, minBet: 1 })).toBe(true);
    expect(v.is(operatorGameConfigSchema, { ...eur, minBet: 0.1 })).toBe(false);
    expect(v.is(operatorGameConfigSchema, { ...eur, maxBet: 150.5 })).toBe(false);
    expect(v.is(operatorGameConfigSchema, { ...eur, minBet: eur.maxBet + 1 })).toBe(false);
    expect(v.is(operatorGameConfigSchema, { ...eur, maxBet: eur.maxPayoutPerBet + 1 })).toBe(false);
    expect(v.is(operatorGameConfigSchema, { ...eur, currency: 'XAF' })).toBe(false);
    expect(OPERATOR_MONEY_GAME_CONFIG_KEYS.every((key) => v.is(OPERATOR_GAME_CONFIG_VALUE_SCHEMAS[key], 1) && !v.is(OPERATOR_GAME_CONFIG_VALUE_SCHEMAS[key], 1.5))).toBe(true);
  });

  it('the currency of an operator is fixed; every other operator key has an allowed range', () => {
    expect([...OPERATOR_FIXED_GAME_CONFIG_KEYS]).toEqual(['currency']);
    expect([...OPERATOR_RANGED_GAME_CONFIG_KEYS, ...OPERATOR_FIXED_GAME_CONFIG_KEYS].sort()).toEqual([...OPERATOR_GAME_CONFIG_KEYS].sort());
    const ranges = Object.fromEntries(OPERATOR_RANGED_GAME_CONFIG_KEYS.map((key) => [key, { min: 1, max: TEST_OPERATOR_GAME_CONFIGS['demo-eur'][key] }]));
    expect(v.is(operatorAllowedRangesSchema, ranges)).toBe(true);
    expect(operatorConfigOutOfRange(TEST_OPERATOR_GAME_CONFIGS['demo-eur'], v.parse(operatorAllowedRangesSchema, ranges))).toEqual([]);
    const tight = v.parse(operatorAllowedRangesSchema, { ...ranges, maxBet: { min: 1, max: 10_000 } });
    expect(operatorConfigOutOfRange(TEST_OPERATOR_GAME_CONFIGS['demo-eur'], tight)).toEqual(['maxBet']);
    expect(v.is(operatorAllowedRangesSchema, { ...ranges, minBet: { min: 5, max: 4 } })).toBe(false);
  });

  it('the public parts: the room publishes the curve, each operator its currency and limits — nothing else leaks', () => {
    expect(toRoomPublicConfig(TEST_ROOM_GAME_CONFIG)).toEqual({ growthRatePerMs: TEST_ROOM_GAME_CONFIG.growthRatePerMs });
    const publicEur = toOperatorPublicConfig(TEST_OPERATOR_GAME_CONFIGS['demo-eur']);
    expect(Object.keys(publicEur).sort()).toEqual(['currency', 'maxBet', 'maxPayoutPerBet', 'minBet']);
    expect(v.is(operatorPublicConfigSchema, publicEur)).toBe(true);
    // The two public parts together are the single-operator public part, plus the currency.
    expect([...Object.keys(publicEur), 'growthRatePerMs'].filter((key) => key !== 'currency').sort()).toEqual([...PUBLIC_GAME_CONFIG_KEYS].sort());
  });

  it('a room snapshot names its room', () => {
    const snapshot = { roomId: 'main', configVersion: 1, config: TEST_ROOM_GAME_CONFIG, chainWatermark: null, publishedAtMs: 0 };
    expect(v.is(roomGameConfigSnapshotSchema, snapshot)).toBe(true);
    expect(v.is(roomGameConfigSnapshotSchema, { ...snapshot, roomId: undefined })).toBe(false);
    expect(v.is(roomGameConfigSnapshotSchema, { ...snapshot, config: { ...TEST_ROOM_GAME_CONFIG, minBet: 100 } })).toBe(false);
  });
});
