import { describe, expect, it } from 'vitest';

import { validate } from '../shared/validation.js';
import {
  cancelBetResponseSchema,
  placeBetResponseSchema,
  playerStateResponseSchema,
  drawParameterScheduleResponseSchema,
  recentRoundsRequestSchema,
  recentRoundsResponseSchema,
  voidedRoundsRequestSchema,
  voidedRoundsResponseSchema,
} from './bets-api.js';
import { INTERNAL_MESSAGE_CATALOG } from './catalog.js';
import { ARCHIVED_ROUND_EXAMPLE, BETS_API_EXAMPLES, BETS_EVENT_EXAMPLES, ENGINE_COMMAND_EXAMPLES, ENGINE_EVENT_EXAMPLES, ROUND_SNAPSHOT_EXAMPLES } from './examples.js';
import { bettingRoundSnapshotSchema, publicRoundSnapshotSchema, runningRoundSnapshotSchema } from './round-snapshot.js';

/**
 * SPEC §3: the crash point "is not transmitted to any other service before CRASHED".
 * These tests work on the schemas themselves: they walk every field a message is allowed to
 * carry, at any depth, and look for a field that could hold the crash point or the seed.
 */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Collects every field name a valibot schema allows, at any depth. */
function collectFieldNames(schema: unknown, names: Set<string> = new Set(), seen: Set<unknown> = new Set()): Set<string> {
  if (!isRecord(schema) || seen.has(schema)) return names;
  seen.add(schema);
  const { entries, options, wrapped, item, items, pipe, rest } = schema;
  if (isRecord(entries)) {
    for (const [name, child] of Object.entries(entries)) {
      names.add(name);
      collectFieldNames(child, names, seen);
    }
  }
  for (const group of [options, items, pipe]) {
    if (Array.isArray(group)) {
      for (const child of group) collectFieldNames(child, names, seen);
    }
  }
  for (const child of [wrapped, item, rest]) collectFieldNames(child, names, seen);
  return names;
}

/**
 * Any field whose name mentions the crash or the seed is suspicious (camelCase words, so that
 * `houseEdge` is not mistaken for a seed), except two public values:
 * `seedHash`, published when betting opens (SPEC §3), and the game parameter `crashedDurationMs`.
 */
const PUBLIC_FIELD_NAMES: readonly string[] = ['seedHash', 'crashedDurationMs'];
const mayRevealOutcome = (fieldName: string): boolean =>
  !PUBLIC_FIELD_NAMES.includes(fieldName) && /crash|Crash|seed|Seed/.test(fieldName);

const FORBIDDEN_EXTRA_FIELDS = {
  crashPoint: 2.5,
  crashPointCents: 250,
  crashAtMs: 15_271,
  seed: 'cd'.repeat(32),
};

const MESSAGE_EXAMPLES: Record<string, Record<string, unknown>> = {
  ...ENGINE_EVENT_EXAMPLES,
  ...BETS_EVENT_EXAMPLES,
  ...ENGINE_COMMAND_EXAMPLES,
};

describe('no message emitted before CRASHED can carry the crash point or the seed (SPEC §3)', () => {
  const before = INTERNAL_MESSAGE_CATALOG.filter((descriptor) => !descriptor.revealsOutcome);
  const revealing = INTERNAL_MESSAGE_CATALOG.filter((descriptor) => descriptor.revealsOutcome);

  it('the field collector really sees nested and nullable fields', () => {
    const opened = INTERNAL_MESSAGE_CATALOG.find((descriptor) => descriptor.type === 'engine.round_opened');
    const names = collectFieldNames(opened?.schema);
    expect(names).toContain('seedHash');
    expect(names).toContain('config');
    expect(names).toContain('maxMultiplierCents'); // nested in config
    const crashed = INTERNAL_MESSAGE_CATALOG.find((descriptor) => descriptor.type === 'engine.round_crashed');
    expect([...collectFieldNames(crashed?.schema)].filter(mayRevealOutcome).sort()).toEqual([
      'crashPointCents',
      'crashedAtMs',
      'seed',
    ]);
    expect([...collectFieldNames(publicRoundSnapshotSchema)].filter(mayRevealOutcome)).toContain('seed');
  });

  it('only engine.round_crashed and engine.round_voided reveal the outcome', () => {
    expect(revealing.map((descriptor) => descriptor.type).sort()).toEqual([
      'engine.round_crashed',
      'engine.round_voided',
    ]);
  });

  it.each(before.map((descriptor) => [descriptor.type, descriptor] as const))(
    '%s has no field that could hold the crash point or the seed',
    (_type, descriptor) => {
      const suspicious = [...collectFieldNames(descriptor.schema)].filter(mayRevealOutcome);
      expect(suspicious).toEqual([]);
    },
  );

  it.each(before.map((descriptor) => [descriptor.type, descriptor] as const))(
    '%s refuses an example to which a crash point or a seed was added',
    (type, descriptor) => {
      const example = MESSAGE_EXAMPLES[type];
      expect(example).toBeDefined();
      for (const [field, value] of Object.entries(FORBIDDEN_EXTRA_FIELDS)) {
        expect(validate(descriptor.schema, { ...example, [field]: value }).ok, field).toBe(false);
      }
    },
  );

  it('the examples of those messages contain neither value, at any depth', () => {
    for (const descriptor of before) {
      const serialized = JSON.stringify(MESSAGE_EXAMPLES[descriptor.type]);
      expect(serialized).not.toMatch(/"crash(?!edDurationMs")|"seed"/i);
    }
  });
});

describe('the public round snapshot keeps the secret during BETTING and RUNNING', () => {
  it.each([
    ['BETTING', bettingRoundSnapshotSchema],
    ['RUNNING', runningRoundSnapshotSchema],
  ] as const)('%s snapshot has no field that could hold the crash point or the seed', (state, schema) => {
    expect([...collectFieldNames(schema)].filter(mayRevealOutcome)).toEqual([]);
    for (const [field, value] of Object.entries(FORBIDDEN_EXTRA_FIELDS)) {
      const leaking = { ...ROUND_SNAPSHOT_EXAMPLES[state], [field]: value };
      expect(validate(publicRoundSnapshotSchema, leaking).ok, field).toBe(false);
    }
  });
});

describe('the bets API carries a crash point or a seed for finished rounds only', () => {
  it('voidedRounds reveals outcomes of voided rounds only; the draw-parameter schedule reveals none (D-055, D-056)', () => {
    expect([...collectFieldNames(voidedRoundsResponseSchema)].filter(mayRevealOutcome).sort()).toEqual([
      'crashPointCents',
      'seed',
    ]);
    expect([...collectFieldNames(voidedRoundsRequestSchema)].filter(mayRevealOutcome)).toEqual([]);
    expect([...collectFieldNames(drawParameterScheduleResponseSchema)].filter(mayRevealOutcome)).toEqual([]);
  });

  it('recentRounds reveals outcomes of finished rounds, and its request reveals nothing (D-047)', () => {
    expect([...collectFieldNames(recentRoundsResponseSchema)].filter(mayRevealOutcome).sort()).toEqual([
      'crashPointCents',
      'seed',
    ]);
    expect([...collectFieldNames(recentRoundsRequestSchema)].filter(mayRevealOutcome)).toEqual([]);
    // A round without its revealed seed and crash point cannot be listed: no "round in progress" form.
    const round = ARCHIVED_ROUND_EXAMPLE;
    const { seed: _seed, crashPointCents: _crashPoint, ...unfinished } = round;
    expect(validate(recentRoundsResponseSchema, { rounds: [unfinished] }).ok).toBe(false);
  });

  it.each([
    ['placeBetResponse', placeBetResponseSchema, BETS_API_EXAMPLES.placeBetAccepted],
    ['cancelBetResponse', cancelBetResponseSchema, BETS_API_EXAMPLES.cancelBetAccepted],
    ['playerStateResponse', playerStateResponseSchema, BETS_API_EXAMPLES.playerStateResponse],
  ] as const)('%s', (_name, schema, example) => {
    expect([...collectFieldNames(schema)].filter(mayRevealOutcome)).toEqual([]);
    expect(validate(schema, { ...example, crashPointCents: 250 }).ok).toBe(false);
  });
});
