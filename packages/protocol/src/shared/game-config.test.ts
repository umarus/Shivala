import { describe, expect, it } from 'vitest';

import {
  GAME_CONFIG_KEYS,
  GAME_CONFIG_ORIGINS,
  GAME_CONFIG_VALUE_SCHEMAS,
  PRODUCT_PENDING_GAME_CONFIG_KEYS,
  PUBLIC_GAME_CONFIG_KEYS,
  TEST_GAME_CONFIG,
  gameConfigEntrySchema,
  gameConfigSchema,
  gameConfigSnapshotSchema,
  publicGameConfigSchema,
  roundDrawParametersSchema,
  toPublicGameConfig,
} from './game-config.js';
import { validate } from './validation.js';

describe('game_config keys (SPEC §7, GAME-RULES §5)', () => {
  it('accepts the complete test configuration', () => {
    expect(validate(gameConfigSchema, TEST_GAME_CONFIG)).toEqual({ ok: true, value: TEST_GAME_CONFIG });
  });

  it('carries the starting values of the specification', () => {
    expect(TEST_GAME_CONFIG.bettingDurationMs).toBe(6_000); // SPEC §3
    expect(TEST_GAME_CONFIG.crashedDurationMs).toBe(3_000); // SPEC §3
    expect(TEST_GAME_CONFIG.growthRatePerMs).toBe(0.00006); // SPEC §3
    expect(TEST_GAME_CONFIG.houseEdgeBps).toBe(300); // SPEC §4: 3 %, in basis points (D-040)
    expect(TEST_GAME_CONFIG.slotsPerPlayer).toBe(2); // SPEC §5
    expect(TEST_GAME_CONFIG.syncIntervalMs).toBe(1_000); // SPEC §5
    expect(TEST_GAME_CONFIG.currency).toBe('XOF'); // SPEC §1
  });

  it('refuses a configuration with a missing key, naming the key', () => {
    for (const key of GAME_CONFIG_KEYS) {
      const incomplete: Record<string, unknown> = { ...TEST_GAME_CONFIG };
      delete incomplete[key];
      const result = validate(gameConfigSchema, incomplete);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.map((issue) => issue.path)).toContain(key);
      }
    }
  });

  it('refuses an unknown key', () => {
    expect(validate(gameConfigSchema, { ...TEST_GAME_CONFIG, crashPoint: 250 }).ok).toBe(false);
  });

  it.each([
    ['a fractional amount', { minBet: 100.5 }],
    ['a zero maximum bet', { maxBet: 0 }],
    ['a house edge of 100 %', { houseEdgeBps: 10_000 }],
    ['a negative house edge', { houseEdgeBps: -1 }],
    ['a house edge that is not a whole number of basis points', { houseEdgeBps: 300.5 }],
    ['a house edge written as a fraction', { houseEdgeBps: 0.03 }],
    ['the former float key houseEdge', { houseEdge: 0.03 }],
    ['a flat curve', { growthRatePerMs: 0 }],
    ['a maximum multiplier of 1.00x', { maxMultiplierCents: 100 }],
    ['a fractional maximum multiplier', { maxMultiplierCents: 1000.5 }],
    ['three slots', { slotsPerPlayer: 3 }],
    ['another currency', { currency: 'EUR' }],
    ['a zero betting duration', { bettingDurationMs: 0 }],
    ['a minimum bet above the maximum bet', { minBet: 200_000 }],
    ['a maximum bet above the maximum payout', { maxBet: 6_000_000 }],
    ['an intake guard as long as the betting window', { betIntakeGuardMs: 6_000 }],
  ])('refuses %s', (_label, override) => {
    expect(validate(gameConfigSchema, { ...TEST_GAME_CONFIG, ...override }).ok).toBe(false);
  });

  it('has a schema, an origin and a test value for every key', () => {
    expect(Object.keys(GAME_CONFIG_ORIGINS).sort()).toEqual([...GAME_CONFIG_KEYS].sort());
    expect(Object.keys(TEST_GAME_CONFIG).sort()).toEqual([...GAME_CONFIG_KEYS].sort());
    expect(Object.keys(GAME_CONFIG_VALUE_SCHEMAS).sort()).toEqual([...GAME_CONFIG_KEYS].sort());
  });

  it('flags the parameters the product owner has not decided yet (GAME-RULES §5.2)', () => {
    expect([...PRODUCT_PENDING_GAME_CONFIG_KEYS].sort()).toEqual([
      'maxBet',
      'maxMultiplierCents',
      'maxPayoutPerBet',
      'maxRoundExposure',
      'minBet',
      'requestsPerSecondLimit',
    ]);
  });
});

describe('game_config rows', () => {
  it('accepts one valid (key, value) pair for every key', () => {
    for (const key of GAME_CONFIG_KEYS) {
      expect(validate(gameConfigEntrySchema, { key, value: TEST_GAME_CONFIG[key] }).ok).toBe(true);
    }
  });

  it('refuses an unknown key, a value of the wrong type and an extra column', () => {
    expect(validate(gameConfigEntrySchema, { key: 'crashPoint', value: 250 }).ok).toBe(false);
    expect(validate(gameConfigEntrySchema, { key: 'minBet', value: '100' }).ok).toBe(false);
    expect(validate(gameConfigEntrySchema, { key: 'houseEdgeBps', value: 0.03 }).ok).toBe(false);
    expect(validate(gameConfigEntrySchema, { key: 'houseEdge', value: 0.03 }).ok).toBe(false);
    expect(validate(gameConfigEntrySchema, { key: 'minBet', value: 100, note: 'x' }).ok).toBe(false);
  });
});

describe('game configuration snapshot handed to the engine (D-030)', () => {
  const snapshot = { configVersion: 7, config: TEST_GAME_CONFIG, chainWatermark: 41, publishedAtMs: 1_795_000_000_000 };

  it('accepts a snapshot, with or without a chain watermark', () => {
    expect(validate(gameConfigSnapshotSchema, snapshot).ok).toBe(true);
    expect(validate(gameConfigSnapshotSchema, { ...snapshot, chainWatermark: null }).ok).toBe(true);
  });

  it('refuses a version below 1, a missing watermark field and an incomplete configuration', () => {
    expect(validate(gameConfigSnapshotSchema, { ...snapshot, configVersion: 0 }).ok).toBe(false);
    const { chainWatermark: _omitted, ...withoutWatermark } = snapshot;
    expect(validate(gameConfigSnapshotSchema, withoutWatermark).ok).toBe(false);
    const { minBet: _minBet, ...incomplete } = TEST_GAME_CONFIG;
    expect(validate(gameConfigSnapshotSchema, { ...snapshot, config: incomplete }).ok).toBe(false);
  });
});

describe('draw parameters published with a round (D-039)', () => {
  it('are two keys of the game configuration, with the same schemas', () => {
    expect(Object.keys(roundDrawParametersSchema.entries).sort()).toEqual(['houseEdgeBps', 'maxMultiplierCents']);
    expect(roundDrawParametersSchema.entries.houseEdgeBps).toBe(GAME_CONFIG_VALUE_SCHEMAS.houseEdgeBps);
    expect(roundDrawParametersSchema.entries.maxMultiplierCents).toBe(GAME_CONFIG_VALUE_SCHEMAS.maxMultiplierCents);
  });

  it('accept the values of the test configuration and the bounds of the draw (D-041)', () => {
    const { houseEdgeBps, maxMultiplierCents } = TEST_GAME_CONFIG;
    expect(validate(roundDrawParametersSchema, { houseEdgeBps, maxMultiplierCents }).ok).toBe(true);
    expect(validate(roundDrawParametersSchema, { houseEdgeBps: 0, maxMultiplierCents: 101 }).ok).toBe(true);
    expect(
      validate(roundDrawParametersSchema, { houseEdgeBps: 9_999, maxMultiplierCents: Number.MAX_SAFE_INTEGER }).ok,
    ).toBe(true);
  });

  it('refuse a missing value, a float, an out-of-range value and any other field', () => {
    expect(validate(roundDrawParametersSchema, { houseEdgeBps: 300 }).ok).toBe(false);
    expect(validate(roundDrawParametersSchema, { maxMultiplierCents: 100_000 }).ok).toBe(false);
    expect(validate(roundDrawParametersSchema, { houseEdgeBps: 0.03, maxMultiplierCents: 100_000 }).ok).toBe(false);
    expect(validate(roundDrawParametersSchema, { houseEdgeBps: 10_000, maxMultiplierCents: 100_000 }).ok).toBe(false);
    expect(validate(roundDrawParametersSchema, { houseEdgeBps: 300, maxMultiplierCents: 100 }).ok).toBe(false);
    expect(validate(roundDrawParametersSchema, { houseEdgeBps: 300, maxMultiplierCents: 1000.5 }).ok).toBe(false);
    expect(
      validate(roundDrawParametersSchema, { houseEdgeBps: 300, maxMultiplierCents: 100_000, crashPointCents: 250 }).ok,
    ).toBe(false);
  });
});

describe('public part of the configuration of a round (D-046)', () => {
  it('is exactly the growth rate of the curve and the three stake and payout limits', () => {
    expect([...PUBLIC_GAME_CONFIG_KEYS].sort()).toEqual(['growthRatePerMs', 'maxBet', 'maxPayoutPerBet', 'minBet']);
    expect(Object.keys(publicGameConfigSchema.entries).sort()).toEqual([...PUBLIC_GAME_CONFIG_KEYS].sort());
    for (const key of PUBLIC_GAME_CONFIG_KEYS) {
      expect(publicGameConfigSchema.entries[key]).toBe(GAME_CONFIG_VALUE_SCHEMAS[key]);
    }
  });

  it('is extracted from a configuration without any other key', () => {
    const publicConfig = toPublicGameConfig(TEST_GAME_CONFIG);
    expect(publicConfig).toEqual({
      growthRatePerMs: TEST_GAME_CONFIG.growthRatePerMs,
      minBet: TEST_GAME_CONFIG.minBet,
      maxBet: TEST_GAME_CONFIG.maxBet,
      maxPayoutPerBet: TEST_GAME_CONFIG.maxPayoutPerBet,
    });
    expect(validate(publicGameConfigSchema, publicConfig)).toEqual({ ok: true, value: publicConfig });
  });

  it('refuses a missing key, an internal key, a fractional amount and a non-positive growth rate', () => {
    const publicConfig = toPublicGameConfig(TEST_GAME_CONFIG);
    for (const key of PUBLIC_GAME_CONFIG_KEYS) {
      const { [key]: _removed, ...incomplete } = publicConfig;
      expect(validate(publicGameConfigSchema, incomplete).ok, `missing "${key}"`).toBe(false);
    }
    // EC-48: the public extract keeps the coherence rules of the complete configuration.
    expect(validate(publicGameConfigSchema, { ...publicConfig, minBet: publicConfig.maxBet + 1 }).ok).toBe(false);
    expect(validate(publicGameConfigSchema, { ...publicConfig, maxBet: publicConfig.maxPayoutPerBet + 1 }).ok).toBe(false);
    expect(validate(publicGameConfigSchema, { ...publicConfig, minBet: publicConfig.maxBet }).ok).toBe(true);
    expect(validate(publicGameConfigSchema, { ...publicConfig, maxRoundExposure: 50_000_000 }).ok).toBe(false);
    expect(validate(publicGameConfigSchema, { ...publicConfig, houseEdgeBps: 300 }).ok).toBe(false);
    expect(validate(publicGameConfigSchema, { ...publicConfig, minBet: 100.5 }).ok).toBe(false);
    expect(validate(publicGameConfigSchema, { ...publicConfig, maxBet: 0 }).ok).toBe(false);
    expect(validate(publicGameConfigSchema, { ...publicConfig, growthRatePerMs: 0 }).ok).toBe(false);
    expect(validate(publicGameConfigSchema, { ...publicConfig, growthRatePerMs: Number.POSITIVE_INFINITY }).ok).toBe(false);
  });
});
