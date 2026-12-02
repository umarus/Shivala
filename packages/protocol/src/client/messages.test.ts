import { describe, expect, it } from 'vitest';

import { BET_REJECTION_CODES, CANCEL_REJECTION_CODES, CASHOUT_REJECTION_CODES, ERROR_CODES } from '../shared/error-codes.js';
import { BET_STATUSES, CASHOUT_KINDS } from '../shared/enums.js';
import { PUBLIC_GAME_CONFIG_KEYS, TEST_GAME_CONFIG, toPublicGameConfig } from '../shared/game-config.js';
import { playerStateResponseSchema, RECENT_ROUNDS_MAX } from '../internal/bets-api.js';
import { holdsSlot, SLOT_HOLDING_BET_STATUSES } from '../shared/transitions.js';
import { validate } from '../shared/validation.js';
import { CLIENT_MESSAGE_CATALOG, CLIENT_MESSAGE_TYPES, SERVER_MESSAGE_CATALOG, SERVER_MESSAGE_TYPES } from './catalog.js';
import { clientMessageSchema } from './client-messages.js';
import { PROTOCOL_VERSION } from './common.js';
import { CLIENT_MESSAGE_EXAMPLES, SERVER_MESSAGE_EXAMPLES, STATE_SYNC_EXAMPLES } from './examples.js';
import { parseClientMessage } from './parse.js';
import { HISTORY_MAX_ROUNDS, serverMessageSchema, WS_CLOSE_CODES } from './server-messages.js';

/** Returns a copy of `value` without the key `key`. */
function omitKey(value: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
}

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

  it('lists the additions outside SPEC §5: the eight of D-044 and those of J2-Y1 (D-071)', () => {
    const additions = SERVER_MESSAGE_CATALOG.filter((descriptor) => !descriptor.inSpec)
      .map((descriptor) => descriptor.type)
      .sort();
    expect(additions).toEqual([
      'balance.updated',
      'bet.cancel_rejected',
      'bet.cancelled',
      'bet.cashout_rejected',
      'error',
      'history.rounds',
      'parameters.announced',
      'parameters.schedule',
      'round.voided',
      'session.replaced',
      'sync.heartbeat',
      'voided.rounds',
    ]);
    expect(CLIENT_MESSAGE_CATALOG.filter((descriptor) => !descriptor.inSpec).map((descriptor) => descriptor.type)).toEqual([
      'state.request',
      'parameters.request',
      'voided.request',
      'session.open',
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
  it('the three bet.* requests move money; the *.request messages only read, session.open opens the session (version 7), and none of them carries a requestId', () => {
    for (const descriptor of CLIENT_MESSAGE_CATALOG.filter((candidate) => !candidate.movesMoney)) {
      expect(descriptor.type.endsWith('.request') || descriptor.type === 'session.open', descriptor.type).toBe(true);
      expect(Object.keys(exampleOf(CLIENT_EXAMPLES, descriptor.type)), descriptor.type).not.toContain('requestId');
    }
    expect(CLIENT_MESSAGE_CATALOG.filter((descriptor) => descriptor.movesMoney).map((descriptor) => descriptor.type)).toEqual([
      'bet.place',
      'bet.cancel',
      'bet.cashout',
    ]);
  });

  it.each(CLIENT_MESSAGE_CATALOG.filter((descriptor) => descriptor.movesMoney && descriptor.type !== 'bet.cancel'))(
    '$type is refused without a well-formed requestId',
    ({ type, schema }) => {
      const example = exampleOf(CLIENT_EXAMPLES, type);
      expect(example['requestId']).toBeDefined();
      expect(validate(schema, omitKey(example, 'requestId')).ok).toBe(false);
      for (const requestId of [null, '', 'a:b', 'x'.repeat(65), 42]) {
        expect(validate(schema, { ...example, requestId }).ok, String(requestId)).toBe(false);
      }
    },
  );

  it('bet.cancel is exactly { type, betId }: the bet is the idempotency key, there is no requestId (D-062, EC-28)', () => {
    const cancel = CLIENT_MESSAGE_EXAMPLES['bet.cancel'];
    expect(Object.keys(cancel).sort()).toEqual(['betId', 'type']);
    expect(validate(clientMessageSchema, cancel).ok).toBe(true);
    expect(validate(clientMessageSchema, omitKey(cancel, 'betId')).ok).toBe(false);
    expect(validate(clientMessageSchema, { ...cancel, betId: null }).ok).toBe(false);
    expect(validate(clientMessageSchema, { ...cancel, requestId: CLIENT_MESSAGE_EXAMPLES['bet.place'].requestId }).ok).toBe(false);
    expect(validate(clientMessageSchema, { ...cancel, requestId: null }).ok).toBe(false);
  });

  it('an invalid bet.cancel is reported without a requestId: an `error` cannot name that request', () => {
    const parsed = parseClientMessage({ type: 'bet.cancel' });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toMatchObject({ reason: 'INVALID_FIELDS', type: 'bet.cancel', requestId: null });
  });

  it.each([
    ['bet.cancelled', ['balance', 'betId', 'roundId', 'type']],
    ['bet.cancel_rejected', ['betId', 'code', 'type']],
  ] as const)('%s names the bet of the bet.cancel it answers and carries no requestId (D-062)', (type, keys) => {
    const answer = SERVER_MESSAGE_EXAMPLES[type];
    expect(Object.keys(answer).sort()).toEqual(keys);
    expect(answer.betId).toBe(CLIENT_MESSAGE_EXAMPLES['bet.cancel'].betId);
    expect(validate(serverMessageSchema, answer).ok).toBe(true);
    expect(validate(serverMessageSchema, omitKey(answer, 'betId')).ok).toBe(false);
    expect(validate(serverMessageSchema, { ...answer, requestId: CLIENT_MESSAGE_EXAMPLES['bet.place'].requestId }).ok).toBe(false);
    expect(validate(serverMessageSchema, { ...answer, requestId: null }).ok).toBe(false);
  });

  it('the two requests that carry a requestId use two different ones in the examples', () => {
    const ids = [CLIENT_MESSAGE_EXAMPLES['bet.place'].requestId, CLIENT_MESSAGE_EXAMPLES['bet.cashout'].requestId];
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('publicConfig travels with the round (D-046, protocol version 2)', () => {
  const betting = SERVER_MESSAGE_EXAMPLES['round.betting'];
  const accepts = (message: unknown): boolean => validate(serverMessageSchema, message).ok;
  const LIVE_STATES = ['BETTING', 'RUNNING', 'CRASHED', 'SETTLED'] as const;

  it('the protocol is at version 6', () => {
    expect(PROTOCOL_VERSION).toBe(7);
  });

  it('round.betting carries exactly the public keys of the configuration, built by toPublicGameConfig', () => {
    expect(betting.publicConfig).toEqual(toPublicGameConfig(TEST_GAME_CONFIG));
    expect(Object.keys(betting.publicConfig).sort()).toEqual([...PUBLIC_GAME_CONFIG_KEYS].sort());
  });

  it('round.betting without publicConfig is refused', () => {
    expect(accepts(betting)).toBe(true);
    expect(accepts(omitKey(betting, 'publicConfig'))).toBe(false);
    expect(accepts({ ...betting, publicConfig: null })).toBe(false);
  });

  it.each(['maxRoundExposure', 'requestsPerSecondLimit', 'betIntakeGuardMs', 'slotsPerPlayer'] as const)(
    'round.betting with the internal key %s in publicConfig is refused',
    (key) => {
      expect(accepts({ ...betting, publicConfig: { ...betting.publicConfig, [key]: TEST_GAME_CONFIG[key] } })).toBe(false);
    },
  );

  it('the whole configuration of a round is not a publicConfig', () => {
    expect(accepts({ ...betting, publicConfig: TEST_GAME_CONFIG })).toBe(false);
  });

  it.each(PUBLIC_GAME_CONFIG_KEYS)('round.betting is refused when publicConfig lacks %s', (key) => {
    expect(accepts({ ...betting, publicConfig: omitKey(betting.publicConfig, key) })).toBe(false);
  });

  it.each([
    ['minBet', 0],
    ['minBet', 100.5],
    ['maxBet', '100000'],
    ['maxPayoutPerBet', -1],
    ['growthRatePerMs', 0],
    ['growthRatePerMs', '0.00006'],
  ] as const)('round.betting refuses publicConfig.%s = %j', (key, value) => {
    expect(accepts({ ...betting, publicConfig: { ...betting.publicConfig, [key]: value } })).toBe(false);
  });

  it.each(LIVE_STATES)('the %s round of state.sync carries publicConfig, strict', (state) => {
    const example = STATE_SYNC_EXAMPLES[state];
    expect(example.round.publicConfig).toEqual(betting.publicConfig);
    expect(accepts(example)).toBe(true);
    expect(accepts({ ...example, round: omitKey(example.round, 'publicConfig') })).toBe(false);
    const withInternalKey = { ...example.round.publicConfig, maxRoundExposure: TEST_GAME_CONFIG.maxRoundExposure };
    expect(accepts({ ...example, round: { ...example.round, publicConfig: withInternalKey } })).toBe(false);
  });

  it('history.rounds carries the draw parameters of each round, not its publicConfig', () => {
    const history = SERVER_MESSAGE_EXAMPLES['history.rounds'];
    const withConfig = { ...history.rounds[0], publicConfig: betting.publicConfig };
    expect(accepts({ ...history, rounds: [withConfig] })).toBe(false);
  });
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

  it('closes the evicted connection with the application close code 4001', () => {
    expect(WS_CLOSE_CODES.sessionReplaced).toBe(4001);
  });
});

describe('state.sync restores the complete state (SPEC §5, §9)', () => {
  const PREVIOUS_ROUND_ID = 'r-000041';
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

  it('refuses a bet with an unknown field; a list of another round accepts every bet status that holds a slot', () => {
    expect(accepts({ ...running, bets: [{ ...running.bets[0], playerId: 'player-1001' }] })).toBe(false);
    for (const status of BET_STATUSES) {
      const outcome = status === 'CASHED' ? { multiplier: 137, payout: 1_370 } : {};
      const previous = [{ ...running.bets[0], betId: 'b-previous', roundId: PREVIOUS_ROUND_ID, status, ...outcome }];
      expect(accepts({ ...running, previousRoundBets: previous }), status).toBe(holdsSlot(status));
    }
    expect(accepts({ ...running, bets: [{ ...running.bets[0], status: 'WON' }] })).toBe(false);
  });

  it('a CASHED bet always carries its multiplier and its payout; no other status does (EC-27, EC-38)', () => {
    const [active, cashed] = running.bets;
    const withBet = (bet: Record<string, unknown>): Record<string, unknown> => ({
      ...running,
      bets: [],
      previousRoundBets: [{ ...bet, roundId: PREVIOUS_ROUND_ID }],
    });
    expect(accepts(withBet(cashed))).toBe(true);
    expect(accepts(withBet({ ...cashed, payout: null }))).toBe(false);
    expect(accepts(withBet({ ...cashed, multiplier: null }))).toBe(false);
    expect(accepts(withBet({ ...cashed, multiplier: null, payout: null }))).toBe(false);
    for (const status of BET_STATUSES.filter((candidate) => candidate !== 'CASHED')) {
      expect(accepts(withBet({ ...active, status })), status).toBe(holdsSlot(status));
      expect(accepts(withBet({ ...active, status, multiplier: 137, payout: 1_370 })), status).toBe(false);
      expect(accepts(withBet({ ...active, status, payout: 1_370 })), status).toBe(false);
    }
  });

  it('previousRoundBets is required, may be empty, and holds bets of the same strict form (EC-27)', () => {
    expect(accepts(omitKey(running, 'previousRoundBets'))).toBe(false);
    expect(accepts({ ...running, previousRoundBets: null })).toBe(false);
    expect(accepts({ ...running, previousRoundBets: [] })).toBe(true);
    const cashed = { ...running.bets[1], betId: 'b-previous', roundId: PREVIOUS_ROUND_ID };
    expect(accepts({ ...running, previousRoundBets: [cashed] })).toBe(true);
    expect(accepts({ ...running, previousRoundBets: [{ ...cashed, payout: null }] })).toBe(false);
    expect(accepts({ ...running, previousRoundBets: [{ ...cashed, playerId: 'player-1001' }] })).toBe(false);
    expect(accepts({ ...running, previousRoundBets: [omitKey(cashed, 'status')] })).toBe(false);
  });

  it('a player who reconnects after the end of a round finds the confirmed cashout in previousRoundBets (EC-27)', () => {
    const after = STATE_SYNC_EXAMPLES.AFTER_CASHOUT;
    expect(accepts(after)).toBe(true);
    expect(after.bets).toEqual([]);
    expect(after.previousRoundBets).toHaveLength(1);
    const bet = after.previousRoundBets[0];
    expect(bet).toMatchObject({ status: 'CASHED', multiplier: 137, payout: 1_370 });
    expect(bet?.roundId).not.toBe(after.round.roundId);
  });

  it('previousRoundBets lists only bets that hold a slot: a CANCELLED bet is refused, like in playerState (D-054, D-062)', () => {
    const active = { ...running.bets[0], betId: 'b-previous', roundId: PREVIOUS_ROUND_ID };
    for (const status of SLOT_HOLDING_BET_STATUSES.filter((candidate) => candidate !== 'CASHED')) {
      expect(accepts({ ...running, previousRoundBets: [{ ...active, status }] }), status).toBe(true);
    }
    expect(accepts({ ...running, previousRoundBets: [{ ...active, status: 'CANCELLED' }] })).toBe(false);
    expect(accepts({ ...running, previousRoundBets: [{ ...active, betId: 'b-cancelled', status: 'CANCELLED' }, active] })).toBe(false);
  });

  it('bets lists only bets that hold a slot: a CANCELLED bet is refused (D-054, D-062)', () => {
    const [active, cashed] = running.bets;
    expect(accepts({ ...running, bets: [{ ...active, status: 'PENDING' }, cashed] })).toBe(true);
    expect(accepts({ ...running, bets: [{ ...active, status: 'CANCELLED' }, cashed] })).toBe(false);
    expect(accepts({ ...running, bets: [{ ...active, betId: 'b-cancelled', status: 'CANCELLED' }, active] })).toBe(false);
  });

  it('bets holds at most one bet per slot, all of the round (D-054, EC-38)', () => {
    const [active] = running.bets;
    const sameSlot = { ...active, betId: 'b-second' };
    expect(accepts({ ...running, bets: [active, sameSlot] })).toBe(false);
    expect(accepts({ ...running, bets: [active, { ...sameSlot, slot: 2 }] })).toBe(true);
    expect(accepts({ ...running, bets: [active, { ...sameSlot, slot: 2, roundId: 'r-other' }] })).toBe(false);
  });

  it('previousRoundBets holds at most one bet per slot, all of one other round (D-054, EC-38)', () => {
    const active = { ...running.bets[0], roundId: PREVIOUS_ROUND_ID };
    const sameSlot = { ...active, betId: 'b-second' };
    expect(accepts({ ...running, bets: [], previousRoundBets: [active, sameSlot] })).toBe(false);
    expect(accepts({ ...running, bets: [], previousRoundBets: [active, { ...sameSlot, slot: 2 }] })).toBe(true);
    expect(accepts({ ...running, bets: [], previousRoundBets: [active, { ...sameSlot, slot: 2, roundId: 'r-other' }] })).toBe(false);
  });

  it('accepts every bet list that playerStateResponseSchema accepts, renamed field by field (source of the lists)', () => {
    const internalBets = [
      { betId: 'b-1', roundId: 'r-000042', slot: 1, amount: 1_000, autoCashoutCents: 250, status: 'ACTIVE', cashoutMultiplierCents: null, payout: null },
      { betId: 'b-2', roundId: 'r-000041', slot: 1, amount: 500, autoCashoutCents: null, status: 'CASHED', cashoutMultiplierCents: 137, payout: 685 },
      { betId: 'b-3', roundId: 'r-000041', slot: 2, amount: 500, autoCashoutCents: null, status: 'LOST', cashoutMultiplierCents: null, payout: null },
    ] as const;
    expect(validate(playerStateResponseSchema, { playerId: 'player-1001', bets: internalBets, balance: 24_000 }).ok).toBe(true);
    const toClient = (bet: (typeof internalBets)[number]) => ({
      betId: bet.betId,
      roundId: bet.roundId,
      slot: bet.slot,
      amount: bet.amount,
      autoCashout: bet.autoCashoutCents,
      status: bet.status,
      multiplier: bet.cashoutMultiplierCents,
      payout: bet.payout,
    });
    const current = internalBets.filter((bet) => bet.roundId === running.round.roundId).map(toClient);
    const previous = internalBets.filter((bet) => bet.roundId !== running.round.roundId).map(toClient);
    expect(current).toHaveLength(1);
    expect(accepts({ ...running, bets: current, previousRoundBets: previous })).toBe(true);
    // A CANCELLED bet is refused by the source as by the client message.
    const cancelled = { ...internalBets[0], status: 'CANCELLED' };
    expect(validate(playerStateResponseSchema, { playerId: 'player-1001', bets: [cancelled], balance: null }).ok).toBe(false);
    expect(accepts({ ...running, bets: [{ ...toClient(internalBets[0]), status: 'CANCELLED' }] })).toBe(false);
  });

  it('a settled round voided during BETTING has no start time', () => {
    const settled = STATE_SYNC_EXAMPLES.SETTLED;
    expect(accepts({ ...settled, round: { ...settled.round, voided: true, startedAt: null } })).toBe(true);
  });
});

describe('history.rounds', () => {
  const history = SERVER_MESSAGE_EXAMPLES['history.rounds'];
  const round = history.rounds[0];
  const accepts = (rounds: unknown): boolean =>
    validate(serverMessageSchema, { type: 'history.rounds', openRoundId: null, rounds }).ok;

  const distinctRounds = (count: number): unknown[] =>
    Array.from({ length: count }, (_unused, index) => ({ ...round, roundId: `r-${String(index)}`, chainIndex: count - index }));

  it('accepts an empty list and at most HISTORY_MAX_ROUNDS rounds, the size of a recentRounds answer (D-047)', () => {
    expect(HISTORY_MAX_ROUNDS).toBe(RECENT_ROUNDS_MAX);
    expect(accepts([])).toBe(true);
    expect(accepts(distinctRounds(HISTORY_MAX_ROUNDS))).toBe(true);
    expect(accepts(distinctRounds(HISTORY_MAX_ROUNDS + 1))).toBe(false);
  });

  it.each(Object.keys(round))('refuses a round without its field "%s"', (field) => {
    expect(accepts([omitKey(round, field)])).toBe(false);
  });

  it('refuses a round with an unknown field', () => {
    expect(accepts([{ ...round, extra: 1 }])).toBe(false);
  });
});
