import { describe, expect, it } from 'vitest';

import { broadcastEnvelopeSchema } from '../internal/broadcast.js';
import { validate } from '../shared/validation.js';
import { SERVER_MESSAGE_CATALOG } from './catalog.js';
import { SERVER_MESSAGE_EXAMPLES, STATE_SYNC_EXAMPLES } from './examples.js';
import { parseServerMessage } from './parse.js';
import {
  serverMessageSchema,
  stateSyncMessageSchema,
  syncRoundBettingSchema,
  syncRoundCrashedSchema,
  syncRoundRunningSchema,
} from './server-messages.js';
import { collectFieldNames } from './test-helpers.js';

/**
 * SPEC §9: "the client never receives the crash point before the stop". SPEC §5: `round.crashed`
 * is the message that carries `crashPoint` and `seed`.
 *
 * These tests work on the schemas themselves. For every server -> client message that can be
 * sent before `round.crashed`, they (1) walk every field the schema allows, at any depth, and
 * compare the list with a reviewed one, (2) check that no field name could designate the crash
 * point or the seed, (3) check that the schema refuses such a field when it is added.
 */

/**
 * Any field whose name mentions the crash or the seed is suspicious (camelCase words, so that
 * `houseEdgeBps` is not mistaken for a seed). One public value is allowed: `seedHash`,
 * published when betting opens (SPEC §3).
 */
const PUBLIC_FIELD_NAMES: readonly string[] = ['seedHash'];
const mayRevealOutcome = (fieldName: string): boolean =>
  !PUBLIC_FIELD_NAMES.includes(fieldName) && /crash|Crash|seed|Seed/.test(fieldName);

const FORBIDDEN_EXTRA_FIELDS = {
  crashPoint: 250,
  crashPointCents: 250,
  crashAt: 1_795_000_021_271,
  crashAtMs: 15_271,
  seed: 'cd'.repeat(32),
};

/**
 * Reviewed list of every field (any depth) of each message that can be sent before
 * `round.crashed`. Adding a field to one of these messages fails this test until the field is
 * reviewed and listed here.
 */
const REVIEWED_FIELDS: Record<string, readonly string[]> = {
  'round.betting': ['closesAt', 'houseEdgeBps', 'maxMultiplierCents', 'roundId', 'seedHash', 'type'],
  'round.started': ['roundId', 'startedAt', 'type'],
  'feed.bet': ['amount', 'player', 'roundId', 'type'],
  'feed.cashout': ['amount', 'multiplier', 'payout', 'player', 'roundId', 'type'],
  'bet.accepted': ['amount', 'autoCashout', 'balance', 'betId', 'requestId', 'roundId', 'slot', 'type'],
  'bet.rejected': ['balance', 'betId', 'code', 'requestId', 'roundId', 'slot', 'type'],
  'bet.cashed': ['balance', 'betId', 'kind', 'multiplier', 'payout', 'requestId', 'roundId', 'type'],
  'bet.cancelled': ['balance', 'betId', 'roundId', 'type'],
  'bet.cancel_rejected': ['betId', 'code', 'type'],
  'bet.cashout_rejected': ['betId', 'code', 'requestId', 'type'],
  'sync.heartbeat': ['roundId', 'serverTime', 'state', 'type'],
  error: ['code', 'requestId', 'type'],
  'session.replaced': ['code', 'type'],
};

const SERVER_EXAMPLES: Record<string, Record<string, unknown>> = SERVER_MESSAGE_EXAMPLES;
const before = SERVER_MESSAGE_CATALOG.filter((descriptor) => !descriptor.mayCarryOutcome);
const after = SERVER_MESSAGE_CATALOG.filter((descriptor) => descriptor.mayCarryOutcome);

describe('no server -> client message sent before round.crashed can carry the crash point or the seed (SPEC §5, §9)', () => {
  it('the field collector really sees nested, nullable and variant fields', () => {
    expect([...collectFieldNames(serverMessageSchema)].filter(mayRevealOutcome).sort()).toEqual(['crashPoint', 'seed']);
    const sync = collectFieldNames(stateSyncMessageSchema);
    expect(sync).toContain('autoCashout'); // field of an item of the `bets` array
    expect(sync).toContain('closesAt'); // field of one variant of the nullable `round`
    expect(sync).toContain('seed'); // field of the CRASHED variant
    expect([...collectFieldNames(syncRoundCrashedSchema)].filter(mayRevealOutcome).sort()).toEqual(['crashPoint', 'seed']);
  });

  it('only round.crashed, round.voided, history.rounds and state.sync may carry an outcome', () => {
    expect(after.map((descriptor) => descriptor.type).sort()).toEqual([
      'history.rounds',
      'round.crashed',
      'round.voided',
      'state.sync',
    ]);
    // The flag is not trusted: every message that has such a field must be in the list above.
    const carriers = SERVER_MESSAGE_CATALOG.filter((descriptor) =>
      [...collectFieldNames(descriptor.schema)].some(mayRevealOutcome),
    );
    expect(carriers.map((descriptor) => descriptor.type).sort()).toEqual(after.map((descriptor) => descriptor.type).sort());
  });

  it('every message that cannot carry an outcome has a reviewed list of fields', () => {
    expect(Object.keys(REVIEWED_FIELDS).sort()).toEqual(before.map((descriptor) => descriptor.type).sort());
  });

  describe.each(before)('$type', ({ type, schema }) => {
    it('allows exactly its reviewed fields, at any depth', () => {
      expect([...collectFieldNames(schema)].sort()).toEqual(REVIEWED_FIELDS[type]);
    });

    it('has no field that could hold the crash point or the seed', () => {
      expect([...collectFieldNames(schema)].filter(mayRevealOutcome)).toEqual([]);
    });

    it.each(Object.entries(FORBIDDEN_EXTRA_FIELDS))('refuses its example with an added "%s"', (field, value) => {
      const leaking = { ...SERVER_EXAMPLES[type], [field]: value };
      expect(validate(schema, leaking).ok).toBe(false);
      expect(parseServerMessage(leaking).ok).toBe(false);
      expect(parseServerMessage(JSON.stringify(leaking)).ok).toBe(false);
    });

    it('its example contains neither value', () => {
      expect(JSON.stringify(SERVER_EXAMPLES[type])).not.toMatch(/"crash|"seed"/i);
    });
  });

  it('round.betting publishes seedHash, never the seed', () => {
    const betting = SERVER_MESSAGE_EXAMPLES['round.betting'];
    expect(betting.seedHash).not.toBe(SERVER_MESSAGE_EXAMPLES['round.crashed'].seed);
    expect(parseServerMessage({ ...betting, seedHash: undefined, seed: betting.seedHash }).ok).toBe(false);
  });

  it('an outcome cannot travel under an innocent name: no free-form field before round.crashed', () => {
    // Fields able to hold a 64-hex seed are identifiers and the masked name: bounded, but worth
    // knowing. The masked name is capped at 32 characters: a seed (64) does not fit.
    const seed = SERVER_MESSAGE_EXAMPLES['round.crashed'].seed;
    expect(parseServerMessage({ ...SERVER_MESSAGE_EXAMPLES['feed.bet'], player: seed }).ok).toBe(false);
    expect(parseServerMessage({ ...SERVER_MESSAGE_EXAMPLES['feed.cashout'], player: seed }).ok).toBe(false);
  });
});

describe('state.sync keeps the secret while the round is in BETTING or RUNNING (SPEC §9)', () => {
  it.each([
    ['BETTING', syncRoundBettingSchema, ['closesAt', 'houseEdgeBps', 'maxMultiplierCents', 'roundId', 'seedHash', 'state']],
    ['RUNNING', syncRoundRunningSchema, ['houseEdgeBps', 'maxMultiplierCents', 'roundId', 'seedHash', 'startedAt', 'state']],
  ] as const)('the %s round has exactly its reviewed fields, none for the crash point or the seed', (_state, schema, fields) => {
    expect([...collectFieldNames(schema)].sort()).toEqual(fields);
    expect([...collectFieldNames(schema)].filter(mayRevealOutcome)).toEqual([]);
  });

  it.each(['BETTING', 'RUNNING'] as const)('a %s state.sync with an added crash point or seed is refused', (state) => {
    const example = STATE_SYNC_EXAMPLES[state];
    for (const [field, value] of Object.entries(FORBIDDEN_EXTRA_FIELDS)) {
      expect(parseServerMessage({ ...example, round: { ...example.round, [field]: value } }).ok, field).toBe(false);
      expect(parseServerMessage({ ...example, [field]: value }).ok, field).toBe(false);
    }
  });

  it('outside the round, state.sync has no field for the crash point or the seed (bets, balance)', () => {
    const names = collectFieldNames({ ...stateSyncMessageSchema, entries: { ...stateSyncMessageSchema.entries, round: undefined } });
    expect([...names].filter(mayRevealOutcome)).toEqual([]);
  });

  it('the CRASHED form requires both values: the secret is all or nothing', () => {
    const crashed = STATE_SYNC_EXAMPLES.CRASHED;
    expect(parseServerMessage(crashed).ok).toBe(true);
    expect(parseServerMessage({ ...crashed, round: { ...crashed.round, state: 'RUNNING' } }).ok).toBe(false);
  });
});

describe('the broadcast envelope closed over the server messages keeps the same guarantee', () => {
  const envelopeSchema = broadcastEnvelopeSchema(serverMessageSchema);

  it('accepts a formed server message for everyone or for one player', () => {
    expect(validate(envelopeSchema, { audience: { kind: 'ALL' }, message: SERVER_MESSAGE_EXAMPLES['round.started'] }).ok).toBe(true);
    expect(
      validate(envelopeSchema, {
        audience: { kind: 'PLAYER', playerId: 'player-1001' },
        message: SERVER_MESSAGE_EXAMPLES['bet.cashed'],
      }).ok,
    ).toBe(true);
  });

  it('refuses round.started with a crash point, and a client message', () => {
    const leaking = { ...SERVER_MESSAGE_EXAMPLES['round.started'], crashPoint: 250 };
    expect(validate(envelopeSchema, { audience: { kind: 'ALL' }, message: leaking }).ok).toBe(false);
    expect(validate(envelopeSchema, { audience: { kind: 'ALL' }, message: { type: 'bet.cancel', betId: 'b-1' } }).ok).toBe(false);
  });
});
