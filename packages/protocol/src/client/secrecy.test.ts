import { describe, expect, it } from 'vitest';

import { broadcastEnvelopeSchema } from '../internal/broadcast.js';
import { NOTICE_BOUND_GAME_CONFIG_KEYS } from '../shared/draw-parameter-notice.js';
import { validate } from '../shared/validation.js';
import { SERVER_MESSAGE_CATALOG } from './catalog.js';
import { CLIENT_MESSAGE_EXAMPLES, SERVER_MESSAGE_EXAMPLES, STATE_SYNC_EXAMPLES } from './examples.js';
import { parseServerMessage } from './parse.js';
import {
  historyRoundsMessageSchema,
  openRoundIdOf,
  serverMessageSchema,
  stateSyncFieldsSchema,
  stateSyncMessageSchema,
  syncRoundBettingSchema,
  syncRoundCrashedSchema,
  syncRoundRunningSchema,
  voidedRoundsMessageSchema,
} from './server-messages.js';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Collects every field name a valibot schema allows, at any depth. */
function collectFieldNames(
  schema: unknown,
  names: Set<string> = new Set(),
  seen: Set<unknown> = new Set(),
): Set<string> {
  if (typeof schema !== 'object' || schema === null || seen.has(schema)) return names;
  seen.add(schema);
  const { entries, options, wrapped, item, items, pipe, rest } = schema as Record<string, unknown>;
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
  'round.betting': [
    'closesAt',
    'growthRatePerMs',
    'houseEdgeBps',
    'maxBet',
    'maxMultiplierCents',
    'maxPayoutPerBet',
    'minBet',
    'openedAtMs',
    'publicConfig',
    'roundId',
    'seedHash',
    'type',
  ],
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
  // J2-Y1. `bet` is a bet of `state.sync`: a stake, a target, a status and, once cashed, its own
  // multiplier and payout. None of them is the crash point of the round.
  'balance.updated': [
    'amount',
    'autoCashout',
    'balance',
    'bet',
    'betId',
    'cause',
    'multiplier',
    'payout',
    'roundId',
    'slot',
    'status',
    'type',
  ],
  // J2-Y1. A change is a configuration key, its value and two instants of the database clock.
  'parameters.announced': ['announcedAtMs', 'change', 'effectiveAtMs', 'key', 'type', 'value'],
  // J2-Y1, J2-Y1b. `current` (the two draw parameters) and `currentLimits` (the three limits,
  // D-063) have together one field per key bound by the notice period: the list of
  // `src/shared/`. They are configuration values, the same for every round created at that
  // instant and announced 24 h ahead: caps, not what a round in progress received or will pay.
  'parameters.schedule': [
    'announcedAtMs',
    'applied',
    'asOfMs',
    'current',
    'currentLimits',
    'effectiveAtMs',
    'key',
    'noticeMs',
    'pending',
    'type',
    'value',
    ...NOTICE_BOUND_GAME_CONFIG_KEYS,
  ].sort(),
};

/** Reviewed fields of a round in progress, common to the `BETTING` and `RUNNING` forms of `state.sync`. */
const LIVE_ROUND_FIELDS: readonly string[] = [
  'growthRatePerMs',
  'houseEdgeBps',
  'maxBet',
  'maxMultiplierCents',
  'maxPayoutPerBet',
  'minBet',
  'openedAtMs',
  'publicConfig',
  'roundId',
  'seedHash',
];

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

  it('only round.crashed, round.voided, history.rounds, voided.rounds and state.sync may carry an outcome', () => {
    expect(after.map((descriptor) => descriptor.type).sort()).toEqual([
      'history.rounds',
      'round.crashed',
      'round.voided',
      'state.sync',
      'voided.rounds',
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
    ['BETTING', syncRoundBettingSchema, [...LIVE_ROUND_FIELDS, 'closesAt', 'state'].sort()],
    ['RUNNING', syncRoundRunningSchema, [...LIVE_ROUND_FIELDS, 'startedAt', 'state'].sort()],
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

  it('outside the round, state.sync has no field for the crash point or the seed (bets, previousRoundBets, balance)', () => {
    const names = collectFieldNames({ ...stateSyncFieldsSchema, entries: { ...stateSyncFieldsSchema.entries, round: undefined } });
    expect(names).toContain('previousRoundBets');
    expect([...names].filter(mayRevealOutcome)).toEqual([]);
  });

  it.each(['BETTING', 'RUNNING'] as const)('publicConfig of a %s round refuses a crash point, a seed or an internal key', (state) => {
    const example = STATE_SYNC_EXAMPLES[state];
    const planted = { ...FORBIDDEN_EXTRA_FIELDS, maxRoundExposure: 50_000_000 };
    for (const [field, value] of Object.entries(planted)) {
      const publicConfig = { ...example.round.publicConfig, [field]: value };
      expect(parseServerMessage({ ...example, round: { ...example.round, publicConfig } }).ok, field).toBe(false);
    }
  });

  it.each(['bets', 'previousRoundBets'] as const)('a bet of %s refuses a crash point or a seed', (list) => {
    const example = { ...STATE_SYNC_EXAMPLES.RUNNING, bets: [] };
    const first = STATE_SYNC_EXAMPLES.RUNNING.bets[0];
    const bet = list === 'bets' ? first : { ...first, roundId: 'r-000041' };
    expect(parseServerMessage({ ...example, [list]: [bet] }).ok).toBe(true);
    for (const [field, value] of Object.entries(FORBIDDEN_EXTRA_FIELDS)) {
      expect(parseServerMessage({ ...example, [list]: [{ ...bet, [field]: value }] }).ok, field).toBe(false);
    }
  });

  it('the CRASHED form requires both values: the secret is all or nothing', () => {
    const crashed = STATE_SYNC_EXAMPLES.CRASHED;
    expect(parseServerMessage(crashed).ok).toBe(true);
    expect(parseServerMessage({ ...crashed, round: { ...crashed.round, state: 'RUNNING' } }).ok).toBe(false);
  });
});

describe('state.sync cannot tell that a round has ended before it says so (EC-38)', () => {
  const lostOrRefunded = ['LOST', 'REFUNDED'] as const;

  it.each(['BETTING', 'RUNNING'] as const)('a %s round refuses a LOST or a REFUNDED bet of that round', (state) => {
    const example = STATE_SYNC_EXAMPLES[state];
    const bet = { ...STATE_SYNC_EXAMPLES.RUNNING.bets[0], roundId: example.round.roundId };
    expect(parseServerMessage({ ...example, bets: [bet] }).ok).toBe(true);
    for (const status of lostOrRefunded) {
      expect(parseServerMessage({ ...example, bets: [{ ...bet, status }] }).ok, status).toBe(false);
      expect(validate(stateSyncMessageSchema, { ...example, bets: [{ ...bet, status }] }).ok, status).toBe(false);
    }
  });

  it('a bet of another round cannot be written in bets, where no rule of the round would apply to it', () => {
    const example = STATE_SYNC_EXAMPLES.RUNNING;
    const foreign = { ...example.bets[0], roundId: 'r-000041', status: 'LOST' };
    expect(parseServerMessage({ ...example, bets: [foreign] }).ok).toBe(false);
    expect(parseServerMessage({ ...example, bets: [], previousRoundBets: [foreign] }).ok).toBe(true);
  });

  it('a bet of the round in progress cannot hide in previousRoundBets', () => {
    const example = STATE_SYNC_EXAMPLES.RUNNING;
    const lost = { ...example.bets[0], status: 'LOST' };
    expect(parseServerMessage({ ...example, bets: [], previousRoundBets: [lost] }).ok).toBe(false);
  });

  it('refuses the same states through the broadcast envelope', () => {
    const example = STATE_SYNC_EXAMPLES.RUNNING;
    const envelopeSchema = broadcastEnvelopeSchema(serverMessageSchema);
    const audience = { kind: 'PLAYER', playerId: 'player-1001' };
    expect(validate(envelopeSchema, { audience, message: example }).ok).toBe(true);
    const leaking = { ...example, bets: [{ ...example.bets[0], status: 'LOST' }] };
    expect(validate(envelopeSchema, { audience, message: leaking }).ok).toBe(false);
  });
});

describe('the messages of J2-Y1 sent during a round refuse an outcome at any depth', () => {
  it('balance.updated: neither the message nor its bet takes a crash point or a seed', () => {
    const example = SERVER_MESSAGE_EXAMPLES['balance.updated'];
    for (const [field, value] of Object.entries(FORBIDDEN_EXTRA_FIELDS)) {
      expect(parseServerMessage({ ...example, bet: { ...example.bet, [field]: value } }).ok, field).toBe(false);
    }
  });

  it('balance.updated never carries a LOST bet: only a credit or a rollback that succeeded', () => {
    const example = SERVER_MESSAGE_EXAMPLES['balance.updated'];
    const lost = { ...example.bet, status: 'LOST', multiplier: null, payout: null };
    expect(parseServerMessage({ ...example, bet: lost }).ok).toBe(false);
    expect(parseServerMessage({ ...example, cause: 'ROLLBACK', bet: lost }).ok).toBe(false);
  });

  it('parameters.announced and parameters.schedule: a change takes no crash point and no seed', () => {
    const announced = SERVER_MESSAGE_EXAMPLES['parameters.announced'];
    const schedule = SERVER_MESSAGE_EXAMPLES['parameters.schedule'];
    for (const [field, value] of Object.entries(FORBIDDEN_EXTRA_FIELDS)) {
      expect(parseServerMessage({ ...announced, change: { ...announced.change, [field]: value } }).ok, field).toBe(false);
      expect(parseServerMessage({ ...schedule, pending: [{ ...schedule.pending[0], [field]: value }] }).ok, field).toBe(false);
      expect(parseServerMessage({ ...schedule, applied: [{ ...schedule.applied[0], [field]: value }] }).ok, field).toBe(false);
      expect(parseServerMessage({ ...schedule, current: { ...schedule.current, [field]: value } }).ok, field).toBe(false);
      expect(parseServerMessage({ ...schedule, currentLimits: { ...schedule.currentLimits, [field]: value } }).ok, field).toBe(false);
      expect(parseServerMessage({ ...schedule, [field]: value }).ok, field).toBe(false);
    }
  });

  it('a change cannot name a key that is not a parameter, nor carry a seed as its value', () => {
    const announced = SERVER_MESSAGE_EXAMPLES['parameters.announced'];
    const seed = SERVER_MESSAGE_EXAMPLES['round.crashed'].seed;
    expect(parseServerMessage({ ...announced, change: { ...announced.change, key: 'seed', value: seed } }).ok).toBe(false);
    expect(parseServerMessage({ ...announced, change: { ...announced.change, key: 'crashPoint', value: 250 } }).ok).toBe(false);
    expect(parseServerMessage({ ...announced, change: { ...announced.change, value: seed } }).ok).toBe(false);
  });
});

describe('voided.rounds cannot list the round in progress (D-056, EC-25)', () => {
  const page = SERVER_MESSAGE_EXAMPLES['voided.rounds'];
  const entry = page.rounds[0];
  const accepts = (message: unknown): boolean =>
    validate(voidedRoundsMessageSchema, message).ok && validate(serverMessageSchema, message).ok && parseServerMessage(message).ok;

  it('the example names the round in progress and does not list it', () => {
    expect(page.openRoundId).toBe(STATE_SYNC_EXAMPLES.RUNNING.round.roundId);
    expect(page.rounds.map((round) => round.roundId)).not.toContain(page.openRoundId);
    expect(accepts(page)).toBe(true);
  });

  it('must say which round is in progress: openRoundId is required, null only when there is none', () => {
    expect(accepts({ ...page, openRoundId: undefined })).toBe(false);
    const { openRoundId: _removed, ...withoutGuard } = page;
    expect(accepts(withoutGuard)).toBe(false);
    expect(accepts({ ...page, openRoundId: null })).toBe(true);
  });

  it('refuses a page that contains the round in progress, wherever it is in the page', () => {
    const leaked = { ...entry, roundId: page.openRoundId, chainIndex: 42 };
    const totals = { roundsRecorded: 43, roundsVoided: 2 };
    expect(accepts({ ...page, totals, rounds: [leaked] })).toBe(false);
    expect(accepts({ ...page, totals, rounds: [leaked, entry] })).toBe(false);
    expect(accepts({ ...page, totals, rounds: [{ ...leaked, chainIndex: 39 }] })).toBe(false);
    expect(accepts({ ...page, totals, rounds: [entry, { ...leaked, chainIndex: 39 }] })).toBe(false);
    expect(accepts({ ...page, totals, rounds: [{ ...leaked, roundId: 'r-000039' }, entry] })).toBe(true);
    expect(parseServerMessage(JSON.stringify({ ...page, totals, rounds: [leaked] })).ok).toBe(false);
  });

  it('refuses the same page through the broadcast envelope', () => {
    const leaked = { ...entry, roundId: page.openRoundId };
    const envelopeSchema = broadcastEnvelopeSchema(serverMessageSchema);
    const audience = { kind: 'PLAYER', playerId: 'player-1001' };
    expect(validate(envelopeSchema, { audience, message: page }).ok).toBe(true);
    expect(validate(envelopeSchema, { audience, message: { ...page, rounds: [leaked] } }).ok).toBe(false);
  });

  it.each(['reason', 'voidedInState', 'voidedAtMs'] as const)(
    'an entry cannot exist without "%s": a round that is not voided yet has none to give',
    (field) => {
      const { [field]: _removed, ...incomplete } = entry;
      expect(accepts({ ...page, rounds: [incomplete] })).toBe(false);
      expect(accepts({ ...page, rounds: [{ ...entry, [field]: null }] })).toBe(false);
    },
  );

  it('an entry is voided in BETTING or RUNNING, never in a state the round has not left', () => {
    expect(accepts({ ...page, rounds: [{ ...entry, voidedInState: 'BETTING' }] })).toBe(true);
    for (const voidedInState of ['CRASHED', 'SETTLED', 'OPEN', null]) {
      expect(accepts({ ...page, rounds: [{ ...entry, voidedInState }] }), String(voidedInState)).toBe(false);
    }
  });

  it('an entry has no field for another round: nothing about the round to come', () => {
    for (const field of ['nextSeed', 'nextSeedHash', 'nextRoundId', 'nextCrashPoint', 'previousSeed']) {
      expect(accepts({ ...page, rounds: [{ ...entry, [field]: entry.seed }] }), field).toBe(false);
    }
  });
});

describe('history.rounds cannot list the round in progress (EC-25)', () => {
  const history = SERVER_MESSAGE_EXAMPLES['history.rounds'];
  const finished = history.rounds[0];
  const running = STATE_SYNC_EXAMPLES.RUNNING;
  const accepts = (message: unknown): boolean =>
    validate(historyRoundsMessageSchema, message).ok && validate(serverMessageSchema, message).ok && parseServerMessage(message).ok;

  it('the example names the round in progress and does not list it', () => {
    expect(history.openRoundId).toBe(running.round.roundId);
    expect(history.rounds.map((round) => round.roundId)).not.toContain(history.openRoundId);
    expect(accepts(history)).toBe(true);
  });

  it('must say which round is in progress: openRoundId is required, null only when there is none', () => {
    expect(accepts({ type: 'history.rounds', rounds: history.rounds })).toBe(false);
    expect(accepts({ ...history, openRoundId: undefined })).toBe(false);
    expect(accepts({ ...history, openRoundId: null })).toBe(true);
  });

  it('refuses a list that contains the round in progress, wherever it is in the list', () => {
    const leaked = { ...finished, roundId: history.openRoundId };
    expect(accepts({ ...history, rounds: [leaked] })).toBe(false);
    expect(accepts({ ...history, rounds: [finished, leaked] })).toBe(false);
    expect(accepts({ ...history, rounds: [leaked, finished] })).toBe(false);
    expect(parseServerMessage(JSON.stringify({ ...history, rounds: [leaked] })).ok).toBe(false);
  });

  it('refuses the same list through the broadcast envelope', () => {
    const leaked = { ...finished, roundId: history.openRoundId };
    const envelopeSchema = broadcastEnvelopeSchema(serverMessageSchema);
    const audience = { kind: 'PLAYER', playerId: 'player-1001' };
    expect(validate(envelopeSchema, { audience, message: history }).ok).toBe(true);
    expect(validate(envelopeSchema, { audience, message: { ...history, rounds: [leaked] } }).ok).toBe(false);
  });

  it('refuses a round listed twice', () => {
    expect(accepts({ ...history, rounds: [finished, finished] })).toBe(false);
    expect(accepts({ ...history, rounds: [finished, { ...finished, roundId: 'r-000040', chainIndex: finished.chainIndex - 1 }] })).toBe(true);
  });

  it.each([
    ['BETTING', STATE_SYNC_EXAMPLES.BETTING.round.roundId],
    ['RUNNING', STATE_SYNC_EXAMPLES.RUNNING.round.roundId],
    ['CRASHED', null],
    ['SETTLED', null],
    ['NO_ROUND', null],
  ] as const)('openRoundIdOf a %s state.sync is %j: only a round whose outcome is secret', (name, expected) => {
    expect(openRoundIdOf(STATE_SYNC_EXAMPLES[name])).toBe(expected);
  });

  it('the pair state.sync + history.rounds of the examples is consistent', () => {
    expect(history.openRoundId).toBe(openRoundIdOf(running));
  });
});

describe('client -> server messages carry no outcome either', () => {
  it('no client message has a field for the crash point or the seed', () => {
    expect(Object.keys(CLIENT_MESSAGE_EXAMPLES).length).toBeGreaterThan(0);
    for (const example of Object.values(CLIENT_MESSAGE_EXAMPLES)) {
      expect(Object.keys(example).filter(mayRevealOutcome), example.type).toEqual([]);
    }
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
