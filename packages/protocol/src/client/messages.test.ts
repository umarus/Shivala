import { describe, expect, it } from 'vitest';

import { BET_REJECTION_CODES, CANCEL_REJECTION_CODES, CASHOUT_REJECTION_CODES, ERROR_CODES } from '../shared/error-codes.js';
import { BET_STATUSES, CASHOUT_KINDS } from '../shared/enums.js';
import { validate } from '../shared/validation.js';
import { CLIENT_MESSAGE_CATALOG, CLIENT_MESSAGE_TYPES, SERVER_MESSAGE_CATALOG, SERVER_MESSAGE_TYPES } from './catalog.js';
import { clientMessageSchema } from './client-messages.js';
import { PROTOCOL_VERSION } from './common.js';
import { CLIENT_MESSAGE_EXAMPLES, SERVER_MESSAGE_EXAMPLES, STATE_SYNC_EXAMPLES } from './examples.js';
import { HISTORY_MAX_ROUNDS, serverMessageSchema, WS_CLOSE_CODES } from './server-messages.js';
import { omitKey } from './test-helpers.js';

const CLIENT_EXAMPLES: Record<string, Record<string, unknown>> = CLIENT_MESSAGE_EXAMPLES;
const SERVER_EXAMPLES: Record<string, Record<string, unknown>> = SERVER_MESSAGE_EXAMPLES;

const exampleOf = (examples: Record<string, Record<string, unknown>>, type: string): Record<string, unknown> => {
  const example = examples[type];
  if (example === undefined) throw new Error(`no example for ${type}`);
  return example;
};

const ALL_MESSAGES = [
  ...CLIENT_MESSAGE_CATALOG.map((descriptor) => ({
    direction: 'client -> server',
    type: descriptor.type,
    schema: descriptor.schema,
    union: clientMessageSchema,
    example: exampleOf(CLIENT_EXAMPLES, descriptor.type),
  })),
  ...SERVER_MESSAGE_CATALOG.map((descriptor) => ({
    direction: 'server -> client',
    type: descriptor.type,
    schema: descriptor.schema,
    union: serverMessageSchema,
    example: exampleOf(SERVER_EXAMPLES, descriptor.type),
  })),
];

describe('every message of the protocol has a schema, an example and strict fields (SPEC §5)', () => {
  it('defines every message of SPEC §5', () => {
    const inSpec = [...CLIENT_MESSAGE_CATALOG, ...SERVER_MESSAGE_CATALOG]
      .filter((descriptor) => descriptor.inSpec)
      .map((descriptor) => descriptor.type)
      .sort();
    expect(inSpec).toEqual([
      'bet.accepted',
      'bet.cancel',
      'bet.cashed',
      'bet.cashout',
      'bet.place',
      'bet.rejected',
      'feed.bet',
      'feed.cashout',
      'round.betting',
      'round.crashed',
      'round.started',
      'state.sync',
    ]);
  });

  it('proposes the additions listed by D-029, marked as outside SPEC §5', () => {
    const additions = SERVER_MESSAGE_CATALOG.filter((descriptor) => !descriptor.inSpec)
      .map((descriptor) => descriptor.type)
      .sort();
    expect(additions).toEqual([
      'bet.cancel_rejected',
      'bet.cancelled',
      'bet.cashout_rejected',
      'error',
      'history.rounds',
      'round.voided',
      'session.replaced',
      'sync.heartbeat',
    ]);
  });

  it('has no message type used in both directions, and one catalog entry per type', () => {
    const all = [...CLIENT_MESSAGE_TYPES, ...SERVER_MESSAGE_TYPES];
    expect(new Set(all).size).toBe(all.length);
    expect(Object.keys(CLIENT_MESSAGE_EXAMPLES).sort()).toEqual([...CLIENT_MESSAGE_TYPES].sort());
    expect(Object.keys(SERVER_MESSAGE_EXAMPLES).sort()).toEqual([...SERVER_MESSAGE_TYPES].sort());
  });

  describe.each(ALL_MESSAGES)('$type ($direction)', ({ type, schema, union, example }) => {
    it('accepts its valid example, alone and through the union of its direction', () => {
      expect(validate(schema, example)).toEqual({ ok: true, value: example });
      expect(validate(union, example)).toEqual({ ok: true, value: example });
      expect(example['type']).toBe(type);
    });

    it.each(Object.keys(example))('refuses the example without its field "%s"', (field) => {
      expect(validate(schema, omitKey(example, field)).ok).toBe(false);
      expect(validate(union, omitKey(example, field)).ok).toBe(false);
    });

    it('refuses an unknown field (strict objects)', () => {
      expect(validate(schema, { ...example, extra: 1 }).ok).toBe(false);
      expect(validate(union, { ...example, extra: 1 }).ok).toBe(false);
      expect(validate(union, { ...example, playerId: 'player-1001' }).ok).toBe(false);
    });

    it('refuses the example under another type', () => {
      expect(validate(schema, { ...example, type: 'nope.nope' }).ok).toBe(false);
    });
  });
});

describe('bet.place', () => {
  const place = CLIENT_MESSAGE_EXAMPLES['bet.place'];
  const accepts = (override: Record<string, unknown>): boolean =>
    validate(clientMessageSchema, { ...place, ...override }).ok;

  it.each([
    ['a non-integer', 1000.5],
    ['zero', 0],
    ['a negative amount', -100],
    ['a value above Number.MAX_SAFE_INTEGER', Number.MAX_SAFE_INTEGER + 1],
    ['2^53 written as a float', 9007199254740992],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['NaN', Number.NaN],
    ['a numeric string', '1000'],
    ['null', null],
  ])('refuses %s as amount (SPEC §1)', (_label, amount) => {
    expect(accepts({ amount })).toBe(false);
  });

  it('accepts integer amounts from 1 to Number.MAX_SAFE_INTEGER', () => {
    expect(accepts({ amount: 1 })).toBe(true);
    expect(accepts({ amount: Number.MAX_SAFE_INTEGER })).toBe(true);
  });

  it.each([0, 3, -1, 1.5, '1', null, true])('refuses %j as slot: only 1 or 2 (SPEC §5)', (slot) => {
    expect(accepts({ slot })).toBe(false);
  });

  it('accepts slots 1 and 2', () => {
    expect(accepts({ slot: 1 })).toBe(true);
    expect(accepts({ slot: 2 })).toBe(true);
  });

  it('takes autoCashout in integer hundredths, at least 1.01x, or null (R-4, D-022)', () => {
    expect(accepts({ autoCashout: null })).toBe(true);
    expect(accepts({ autoCashout: 101 })).toBe(true);
    expect(accepts({ autoCashout: 100 })).toBe(false);
    expect(accepts({ autoCashout: 2.5 })).toBe(false);
    expect(accepts({ autoCashout: '250' })).toBe(false);
  });

  it('requires a well-formed requestId: the request must be replayable (SPEC §5)', () => {
    expect(accepts({ requestId: '' })).toBe(false);
    expect(accepts({ requestId: 'a:b' })).toBe(false);
    expect(accepts({ requestId: 'x'.repeat(65) })).toBe(false);
    expect(accepts({ requestId: null })).toBe(false);
  });
});

describe('money requests carry their idempotency key (SPEC §1, §5)', () => {
  it.each(CLIENT_MESSAGE_CATALOG.filter((descriptor) => descriptor.movesMoney))(
    '$type is refused without requestId or, for bet.cancel, without betId',
    ({ type, schema }) => {
      const example = exampleOf(CLIENT_EXAMPLES, type);
      const key = type === 'bet.cancel' ? 'betId' : 'requestId';
      expect(example[key]).toBeDefined();
      expect(validate(schema, omitKey(example, key)).ok).toBe(false);
      expect(validate(schema, { ...example, [key]: null }).ok).toBe(false);
    },
  );
});

describe('round.betting publishes the draw parameters before betting opens (D-039)', () => {
  const betting = SERVER_MESSAGE_EXAMPLES['round.betting'];
  const accepts = (override: Record<string, unknown>): boolean =>
    validate(serverMessageSchema, { ...betting, ...override }).ok;

  it('carries houseEdgeBps and maxMultiplierCents in the units of @shivala/fairness', () => {
    expect(betting.houseEdgeBps).toBe(300);
    expect(betting.maxMultiplierCents).toBe(100_000);
    expect(accepts({ houseEdgeBps: 0 })).toBe(true);
    expect(accepts({ houseEdgeBps: 9_999 })).toBe(true);
  });

  it.each([0.03, 3.5, -1, 10_000, '300', null])('refuses %j as houseEdgeBps', (houseEdgeBps) => {
    expect(accepts({ houseEdgeBps })).toBe(false);
  });

  it.each([100, 1000.5, 0, '100000', null])('refuses %j as maxMultiplierCents', (maxMultiplierCents) => {
    expect(accepts({ maxMultiplierCents })).toBe(false);
  });
});

describe('multipliers are integer hundredths in client messages (PROTOCOL.md §2.2)', () => {
  it.each([
    ['round.crashed', 'crashPoint'],
    ['round.voided', 'crashPoint'],
    ['bet.cashed', 'multiplier'],
    ['feed.cashout', 'multiplier'],
  ] as const)('%s.%s refuses a float and a value below 1.00x', (type, field) => {
    const example = SERVER_MESSAGE_EXAMPLES[type];
    expect(validate(serverMessageSchema, { ...example, [field]: 2.5 }).ok).toBe(false);
    expect(validate(serverMessageSchema, { ...example, [field]: 99 }).ok).toBe(false);
    expect(validate(serverMessageSchema, { ...example, [field]: 100 }).ok).toBe(true);
  });
});

describe('answers reuse the shared codes and enumerations', () => {
  const accepts = (message: Record<string, unknown>): boolean => validate(serverMessageSchema, message).ok;

  it('bet.rejected accepts every BetRejectionCode and no other code', () => {
    for (const code of BET_REJECTION_CODES) expect(accepts({ ...SERVER_MESSAGE_EXAMPLES['bet.rejected'], code })).toBe(true);
    expect(accepts({ ...SERVER_MESSAGE_EXAMPLES['bet.rejected'], code: 'CASHOUT_TOO_LATE' })).toBe(false);
  });

  it('bet.cancel_rejected accepts every CancelRejectionCode and no other code', () => {
    for (const code of CANCEL_REJECTION_CODES) expect(accepts({ ...SERVER_MESSAGE_EXAMPLES['bet.cancel_rejected'], code })).toBe(true);
    expect(accepts({ ...SERVER_MESSAGE_EXAMPLES['bet.cancel_rejected'], code: 'INSUFFICIENT_FUNDS' })).toBe(false);
  });

  it('bet.cashout_rejected accepts every CashoutRejectionCode and no other code', () => {
    for (const code of CASHOUT_REJECTION_CODES) expect(accepts({ ...SERVER_MESSAGE_EXAMPLES['bet.cashout_rejected'], code })).toBe(true);
    expect(accepts({ ...SERVER_MESSAGE_EXAMPLES['bet.cashout_rejected'], code: 'BETTING_CLOSED' })).toBe(false);
  });

  it('error accepts every ErrorCode, a null requestId, and no free text', () => {
    for (const code of ERROR_CODES) expect(accepts({ type: 'error', code, requestId: null })).toBe(true);
    expect(accepts({ type: 'error', code: 'SOMETHING_ELSE', requestId: null })).toBe(false);
    expect(accepts({ type: 'error', code: 'INTERNAL_ERROR', requestId: null, message: 'stack trace' })).toBe(false);
  });

  it('bet.cashed accepts every CashoutKind; requestId is null for a cashout nobody asked for', () => {
    for (const kind of CASHOUT_KINDS) expect(accepts({ ...SERVER_MESSAGE_EXAMPLES['bet.cashed'], kind, requestId: null })).toBe(true);
    expect(accepts({ ...SERVER_MESSAGE_EXAMPLES['bet.cashed'], kind: 'OTHER' })).toBe(false);
  });

  it('balance may be null (wallet unreadable) or zero, never negative nor fractional', () => {
    const accepted = SERVER_MESSAGE_EXAMPLES['bet.accepted'];
    expect(accepts({ ...accepted, balance: null })).toBe(true);
    expect(accepts({ ...accepted, balance: 0 })).toBe(true);
    expect(accepts({ ...accepted, balance: -1 })).toBe(false);
    expect(accepts({ ...accepted, balance: 10.5 })).toBe(false);
  });
});

describe('session eviction (R-6, D-024)', () => {
  it('session.replaced carries the stable code SESSION_REPLACED and nothing else', () => {
    expect(SERVER_MESSAGE_EXAMPLES['session.replaced']).toEqual({ type: 'session.replaced', code: 'SESSION_REPLACED' });
    expect(validate(serverMessageSchema, { type: 'session.replaced', code: 'RATE_LIMITED' }).ok).toBe(false);
    expect(ERROR_CODES).toContain('SESSION_REPLACED');
  });

  it('closes the evicted connection with an application close code', () => {
    expect(WS_CLOSE_CODES.sessionReplaced).toBeGreaterThanOrEqual(4000);
    expect(WS_CLOSE_CODES.sessionReplaced).toBeLessThanOrEqual(4999);
  });
});

describe('state.sync restores the complete state (SPEC §5, §9)', () => {
  const accepts = (message: unknown): boolean => validate(serverMessageSchema, message).ok;
  const running = SERVER_MESSAGE_EXAMPLES['state.sync'];

  it.each(Object.entries(STATE_SYNC_EXAMPLES))('accepts the %s example', (_name, example) => {
    expect(validate(serverMessageSchema, example)).toEqual({ ok: true, value: example });
  });

  it('announces the protocol version', () => {
    expect(running.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(accepts({ ...running, protocolVersion: 0 })).toBe(false);
    expect(accepts({ ...running, protocolVersion: '1' })).toBe(false);
  });

  it.each(Object.keys(running.round))('refuses a round without its field "%s"', (field) => {
    expect(accepts({ ...running, round: omitKey(running.round, field) })).toBe(false);
  });

  it('refuses a round with an unknown field or an unknown state', () => {
    expect(accepts({ ...running, round: { ...running.round, extra: 1 } })).toBe(false);
    expect(accepts({ ...running, round: { ...running.round, state: 'PAUSED' } })).toBe(false);
  });

  it('carries the draw parameters of the round in every state (D-039)', () => {
    for (const name of ['BETTING', 'RUNNING', 'CRASHED', 'SETTLED'] as const) {
      const example = STATE_SYNC_EXAMPLES[name];
      expect(accepts({ ...example, round: omitKey(example.round, 'houseEdgeBps') }), name).toBe(false);
      expect(accepts({ ...example, round: omitKey(example.round, 'maxMultiplierCents') }), name).toBe(false);
    }
  });

  it.each(Object.keys(running.bets[0]))('refuses a bet without its field "%s"', (field) => {
    expect(accepts({ ...running, bets: [omitKey(running.bets[0], field)] })).toBe(false);
  });

  it('refuses a bet with an unknown field; accepts every bet status', () => {
    expect(accepts({ ...running, bets: [{ ...running.bets[0], playerId: 'player-1001' }] })).toBe(false);
    for (const status of BET_STATUSES) expect(accepts({ ...running, bets: [{ ...running.bets[0], status }] })).toBe(true);
    expect(accepts({ ...running, bets: [{ ...running.bets[0], status: 'WON' }] })).toBe(false);
  });

  it('a settled round voided during BETTING has no start time', () => {
    const settled = STATE_SYNC_EXAMPLES.SETTLED;
    expect(accepts({ ...settled, round: { ...settled.round, voided: true, startedAt: null } })).toBe(true);
  });
});

describe('history.rounds', () => {
  const history = SERVER_MESSAGE_EXAMPLES['history.rounds'];
  const round = history.rounds[0];
  const accepts = (rounds: unknown): boolean => validate(serverMessageSchema, { type: 'history.rounds', rounds }).ok;

  it('accepts an empty list and at most HISTORY_MAX_ROUNDS rounds', () => {
    expect(accepts([])).toBe(true);
    expect(accepts(Array.from({ length: HISTORY_MAX_ROUNDS }, () => round))).toBe(true);
    expect(accepts(Array.from({ length: HISTORY_MAX_ROUNDS + 1 }, () => round))).toBe(false);
  });

  it.each(Object.keys(round))('refuses a round without its field "%s"', (field) => {
    expect(accepts([omitKey(round, field)])).toBe(false);
  });

  it('refuses a round with an unknown field', () => {
    expect(accepts([{ ...round, extra: 1 }])).toBe(false);
  });
});
