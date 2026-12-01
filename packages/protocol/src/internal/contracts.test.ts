import type * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { TEST_GAME_CONFIG, toPublicGameConfig } from '../shared/game-config.js';
import { validate } from '../shared/validation.js';
import {
  BETS_INTERNAL_API,
  RECENT_ROUNDS_MAX,
  cancelBetRequestSchema,
  cancelBetResponseSchema,
  placeBetRequestSchema,
  placeBetResponseSchema,
  playerStateRequestSchema,
  playerStateResponseSchema,
  recentRoundsRequestSchema,
  recentRoundsResponseSchema,
} from './bets-api.js';
import { betsEventSchema } from './bets-events.js';
import { broadcastAudienceSchema, broadcastEnvelopeSchema } from './broadcast.js';
import { INTERNAL_MESSAGE_CATALOG } from './catalog.js';
import { BETS_CONSUMER_GROUP, REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS } from './channels.js';
import { engineCommandSchema } from './engine-commands.js';
import { engineEventSchema } from './engine-events.js';
import { deriveEventId, eventIdSchema } from './event-id.js';
import {
  ARCHIVED_ROUND_EXAMPLE,
  BETS_API_EXAMPLES,
  BETS_EVENT_EXAMPLES,
  CHAIN_CURSOR_EXAMPLE,
  ENGINE_COMMAND_EXAMPLES,
  ENGINE_EVENT_EXAMPLES,
  ROUND_SNAPSHOT_EXAMPLES,
} from './examples.js';
import { chainCursorSchema, publicRoundSnapshotSchema } from './round-snapshot.js';

type Json = Record<string, unknown>;

const MESSAGE_EXAMPLES: Record<string, Json> = {
  ...ENGINE_EVENT_EXAMPLES,
  ...BETS_EVENT_EXAMPLES,
  ...ENGINE_COMMAND_EXAMPLES,
};

const without = (value: Json, key: string): Json => {
  const copy = { ...value };
  delete copy[key];
  return copy;
};

/** Checks the rule of PLAN J1-A1: valid example accepted, invalid examples refused. */
const expectStrictContract = (schema: v.GenericSchema, example: Json): void => {
  expect(validate(schema, example)).toEqual({ ok: true, value: example });
  // An unknown field is refused.
  expect(validate(schema, { ...example, unexpected: true }).ok).toBe(false);
  // Every field is mandatory (absent data is null, never a missing key).
  for (const key of Object.keys(example)) {
    expect(validate(schema, without(example, key)).ok, `missing "${key}"`).toBe(false);
  }
  // Not an object at all.
  expect(validate(schema, JSON.stringify(example)).ok).toBe(false);
  expect(validate(schema, null).ok).toBe(false);
};

describe('internal message catalog', () => {
  it('lists each message type once, with an example', () => {
    const types = INTERNAL_MESSAGE_CATALOG.map((descriptor) => descriptor.type);
    expect(new Set(types).size).toBe(types.length);
    expect([...types].sort()).toEqual(Object.keys(MESSAGE_EXAMPLES).sort());
  });

  it.each(INTERNAL_MESSAGE_CATALOG.map((descriptor) => [descriptor.type, descriptor] as const))(
    '%s accepts its example and refuses invalid variants',
    (type, descriptor) => {
      const example = MESSAGE_EXAMPLES[type];
      expect(example).toBeDefined();
      if (example === undefined) return;
      expectStrictContract(descriptor.schema, example);
      expect(validate(descriptor.schema, { ...example, type: 'engine.unknown' }).ok).toBe(false);
    },
  );

  it('routes each message on the stream of its producer', () => {
    for (const descriptor of INTERNAL_MESSAGE_CATALOG) {
      expect(descriptor.type.startsWith(`${descriptor.from}.`)).toBe(true);
      const expectedStream = { engine: 'engineEvents', bets: 'betsEvents', gateway: 'engineCommands' }[descriptor.from];
      expect(descriptor.stream).toBe(expectedStream);
      expect(REDIS_STREAMS[descriptor.stream]).toMatch(/^shivala:stream:/);
    }
  });

  it('parses every example through the union of its stream', () => {
    for (const example of Object.values(ENGINE_EVENT_EXAMPLES)) {
      expect(validate(engineEventSchema, example).ok).toBe(true);
    }
    for (const example of Object.values(BETS_EVENT_EXAMPLES)) {
      expect(validate(betsEventSchema, example).ok).toBe(true);
    }
    for (const example of Object.values(ENGINE_COMMAND_EXAMPLES)) {
      expect(validate(engineCommandSchema, example).ok).toBe(true);
    }
    // A bets event is not an engine event, and the reverse.
    expect(validate(engineEventSchema, BETS_EVENT_EXAMPLES['bets.bet_placed']).ok).toBe(false);
    expect(validate(betsEventSchema, ENGINE_EVENT_EXAMPLES['engine.round_started']).ok).toBe(false);
  });
});

describe('money and decisions in internal events', () => {
  const placed = BETS_EVENT_EXAMPLES['bets.bet_placed'];
  const decided = ENGINE_EVENT_EXAMPLES['engine.cashout_decided'];

  it.each([
    ['a fractional amount', { amount: 1000.5 }],
    ['a zero amount', { amount: 0 }],
    ['a negative amount', { amount: -1000 }],
    ['an amount beyond the safe integers', { amount: Number.MAX_SAFE_INTEGER + 1 }],
    ['an amount as a string', { amount: '1000' }],
    ['slot 3', { slot: 3 }],
    ['an auto-cashout target of 1.00x (R-4)', { autoCashoutCents: 100 }],
    ['a fractional auto-cashout target', { autoCashoutCents: 150.5 }],
    ['a forced cashout below 1.00x', { forcedCashoutCents: 99 }],
  ])('bets.bet_placed refuses %s', (_label, override) => {
    expect(validate(betsEventSchema, { ...placed, ...override }).ok).toBe(false);
  });

  it('bets.bet_placed accepts a bet without auto-cashout', () => {
    expect(validate(betsEventSchema, { ...placed, autoCashoutCents: null }).ok).toBe(true);
  });

  it.each([
    ['a multiplier below 1.00x', { multiplierCents: 99 }],
    ['a multiplier that is not in integer hundredths', { multiplierCents: 2.37 }],
    ['an unknown kind', { kind: 'FORCED' }],
    ['a negative elapsed time', { elapsedMs: -1 }],
    ['a payout (computed by the bets service only)', { payout: 2000 }],
  ])('engine.cashout_decided refuses %s', (_label, override) => {
    expect(validate(engineEventSchema, { ...decided, ...override }).ok).toBe(false);
  });

  it('engine.cashout_decided accepts a forced cashout without requestId', () => {
    expect(validate(engineEventSchema, { ...decided, kind: 'MAX_MULTIPLIER', requestId: null }).ok).toBe(true);
  });

  it('engine.round_voided is only possible from BETTING or RUNNING (SPEC §8)', () => {
    const voided = ENGINE_EVENT_EXAMPLES['engine.round_voided'];
    expect(validate(engineEventSchema, { ...voided, voidedInState: 'BETTING' }).ok).toBe(true);
    expect(validate(engineEventSchema, { ...voided, voidedInState: 'CRASHED' }).ok).toBe(false);
  });

  it('engine.round_opened refuses an incomplete game configuration', () => {
    const opened = ENGINE_EVENT_EXAMPLES['engine.round_opened'];
    const { maxBet: _maxBet, ...incomplete } = opened.config;
    expect(validate(engineEventSchema, { ...opened, config: incomplete }).ok).toBe(false);
  });
});

describe('event identifiers', () => {
  it('are derived from the type, the round and the bet, never random', () => {
    expect(deriveEventId('engine.round_started', 'r-000042')).toBe('engine.round_started:r-000042');
    expect(deriveEventId('engine.cashout_decided', 'r-000042', 'b-7')).toBe('engine.cashout_decided:r-000042:b-7');
    expect(deriveEventId('bets.bet_placed', 'r-1', 'b-1')).toBe(deriveEventId('bets.bet_placed', 'r-1', 'b-1'));
  });

  it('match the eventId of every example that has one', () => {
    for (const example of Object.values(MESSAGE_EXAMPLES)) {
      if (typeof example['eventId'] !== 'string') continue;
      const betId = typeof example['betId'] === 'string' ? example['betId'] : undefined;
      expect(example['eventId']).toBe(deriveEventId(String(example['type']), String(example['roundId']), betId));
      expect(validate(eventIdSchema, example['eventId']).ok).toBe(true);
    }
  });

  it.each(['', 'engine.round_started', 'Engine.Started:r-1', 'engine.round_started:r 1', 'a:b:c:d'])(
    'refuse %j',
    (value) => {
      expect(validate(eventIdSchema, value).ok).toBe(false);
    },
  );
});

describe('gateway -> engine cashout command (D-036)', () => {
  const command = ENGINE_COMMAND_EXAMPLES['gateway.cashout_requested'];

  it('requires the idempotency key and the authenticated player', () => {
    expect(validate(engineCommandSchema, without(command, 'requestId')).ok).toBe(false);
    expect(validate(engineCommandSchema, without(command, 'playerId')).ok).toBe(false);
  });

  it('carries no multiplier and no decision time: the engine alone decides (D-013)', () => {
    expect(validate(engineCommandSchema, { ...command, multiplierCents: 200 }).ok).toBe(false);
    expect(validate(engineCommandSchema, { ...command, receivedAtMs: 1 }).ok).toBe(false);
  });
});

describe('gateway -> bets internal HTTP API', () => {
  it.each([
    ['placeBetRequest', placeBetRequestSchema, BETS_API_EXAMPLES.placeBetRequest],
    ['placeBetAccepted', placeBetResponseSchema, BETS_API_EXAMPLES.placeBetAccepted],
    ['placeBetRejected', placeBetResponseSchema, BETS_API_EXAMPLES.placeBetRejected],
    ['cancelBetRequest', cancelBetRequestSchema, BETS_API_EXAMPLES.cancelBetRequest],
    ['cancelBetAccepted', cancelBetResponseSchema, BETS_API_EXAMPLES.cancelBetAccepted],
    ['cancelBetRejected', cancelBetResponseSchema, BETS_API_EXAMPLES.cancelBetRejected],
    ['playerStateRequest', playerStateRequestSchema, BETS_API_EXAMPLES.playerStateRequest],
    ['playerStateResponse', playerStateResponseSchema, BETS_API_EXAMPLES.playerStateResponse],
    ['recentRoundsRequest', recentRoundsRequestSchema, BETS_API_EXAMPLES.recentRoundsRequest],
    ['recentRoundsResponse', recentRoundsResponseSchema, BETS_API_EXAMPLES.recentRoundsResponse],
  ] as const)('%s accepts its example and refuses invalid variants', (_name, schema, example) => {
    expectStrictContract(schema, example);
  });

  it('refuses a bet request without requestId: every money request is replayable (SPEC §1)', () => {
    expect(validate(placeBetRequestSchema, without(BETS_API_EXAMPLES.placeBetRequest, 'requestId')).ok).toBe(false);
  });

  it.each([
    ['a fractional amount', { amount: 10.5 }],
    ['a zero amount', { amount: 0 }],
    ['a negative amount', { amount: -5 }],
    ['an amount beyond the safe integers', { amount: 2 ** 53 }],
    ['slot 0', { slot: 0 }],
    ['slot 3', { slot: 3 }],
    ['an auto-cashout target of 1.00x', { autoCashoutCents: 100 }],
  ])('refuses a bet request with %s', (_label, override) => {
    expect(validate(placeBetRequestSchema, { ...BETS_API_EXAMPLES.placeBetRequest, ...override }).ok).toBe(false);
  });

  it('refuses a rejection code that does not belong to the operation', () => {
    expect(validate(placeBetResponseSchema, { ...BETS_API_EXAMPLES.placeBetRejected, code: 'CASHOUT_TOO_LATE' }).ok).toBe(false);
    expect(validate(cancelBetResponseSchema, { outcome: 'REJECTED', code: 'INSUFFICIENT_FUNDS' }).ok).toBe(false);
    expect(validate(placeBetResponseSchema, { ...BETS_API_EXAMPLES.placeBetRejected, code: 'Solde insuffisant' }).ok).toBe(false);
  });

  it('accepts an unknown balance (null) but never a negative one', () => {
    expect(validate(placeBetResponseSchema, { ...BETS_API_EXAMPLES.placeBetAccepted, balance: null }).ok).toBe(true);
    expect(validate(placeBetResponseSchema, { ...BETS_API_EXAMPLES.placeBetAccepted, balance: -1 }).ok).toBe(false);
  });
});

describe('latest finished rounds, source of history.rounds (D-047)', () => {
  const round = ARCHIVED_ROUND_EXAMPLE;

  it('has its own route, next to the three others', () => {
    expect(BETS_INTERNAL_API.recentRounds).toEqual({ method: 'POST', path: '/internal/v1/rounds/recent' });
    const paths = Object.values(BETS_INTERNAL_API).map((route) => route.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('bounds the number of rounds asked for and returned', () => {
    expect(validate(recentRoundsRequestSchema, { limit: 1 }).ok).toBe(true);
    expect(validate(recentRoundsRequestSchema, { limit: RECENT_ROUNDS_MAX }).ok).toBe(true);
    expect(validate(recentRoundsRequestSchema, { limit: 0 }).ok).toBe(false);
    expect(validate(recentRoundsRequestSchema, { limit: RECENT_ROUNDS_MAX + 1 }).ok).toBe(false);
    expect(validate(recentRoundsRequestSchema, { limit: 2.5 }).ok).toBe(false);
    expect(validate(recentRoundsResponseSchema, { rounds: [] }).ok).toBe(true);
    // Distinct rounds, most recent first (D-071): a page never lists a round twice.
    const page = (length: number) =>
      Array.from({ length }, (_, index) => ({ ...round, roundId: `r-${String(index)}`, chainIndex: 1_000 - index }));
    expect(validate(recentRoundsResponseSchema, { rounds: page(RECENT_ROUNDS_MAX) }).ok).toBe(true);
    expect(validate(recentRoundsResponseSchema, { rounds: page(RECENT_ROUNDS_MAX + 1) }).ok).toBe(false);
  });

  it('every round carries its own draw parameters, its seed and its crash point (D-039)', () => {
    for (const key of Object.keys(round)) {
      expect(validate(recentRoundsResponseSchema, { rounds: [without(round, key)] }).ok, `missing "${key}"`).toBe(false);
    }
    expect(validate(recentRoundsResponseSchema, { rounds: [{ ...round, unexpected: true }] }).ok).toBe(false);
    expect(validate(recentRoundsResponseSchema, { rounds: [{ ...round, houseEdgeBps: 0.03 }] }).ok).toBe(false);
    expect(validate(recentRoundsResponseSchema, { rounds: [{ ...round, crashPointCents: 2.5 }] }).ok).toBe(false);
    expect(validate(recentRoundsResponseSchema, { rounds: [{ ...round, crashPointCents: 99 }] }).ok).toBe(false);
    expect(validate(recentRoundsResponseSchema, { rounds: [{ ...round, seed: null }] }).ok).toBe(false);
    expect(validate(recentRoundsResponseSchema, { rounds: [{ ...round, voided: true }] }).ok).toBe(true);
  });
});

describe('public round snapshot and chain cursor', () => {
  it.each(Object.entries(ROUND_SNAPSHOT_EXAMPLES))('%s snapshot accepts its example and refuses invalid variants', (_state, example) => {
    expectStrictContract(publicRoundSnapshotSchema, example);
  });

  it.each(Object.entries(ROUND_SNAPSHOT_EXAMPLES))(
    '%s snapshot carries the published draw parameters of the round (D-039)',
    (_state, example) => {
      expect(example.houseEdgeBps).toBe(ENGINE_EVENT_EXAMPLES['engine.round_opened'].config.houseEdgeBps);
      expect(example.maxMultiplierCents).toBe(ENGINE_EVENT_EXAMPLES['engine.round_opened'].config.maxMultiplierCents);
      const { houseEdgeBps: _edge, ...withoutEdge } = example;
      const { maxMultiplierCents: _cap, ...withoutCap } = example;
      expect(validate(publicRoundSnapshotSchema, withoutEdge).ok).toBe(false);
      expect(validate(publicRoundSnapshotSchema, withoutCap).ok).toBe(false);
      expect(validate(publicRoundSnapshotSchema, { ...example, houseEdgeBps: 0.03 }).ok).toBe(false);
      expect(validate(publicRoundSnapshotSchema, { ...example, maxMultiplierCents: 100 }).ok).toBe(false);
    },
  );

  it.each(Object.entries(ROUND_SNAPSHOT_EXAMPLES))(
    '%s snapshot carries the public part of the configuration of the round (D-046)',
    (_state, example) => {
      const opened = ENGINE_EVENT_EXAMPLES['engine.round_opened'];
      expect(example.publicConfig).toEqual(toPublicGameConfig(opened.config));
      expect(validate(publicRoundSnapshotSchema, without(example, 'publicConfig')).ok).toBe(false);
      for (const key of Object.keys(example.publicConfig)) {
        const incomplete = { ...example, publicConfig: without(example.publicConfig, key) };
        expect(validate(publicRoundSnapshotSchema, incomplete).ok, `missing "${key}"`).toBe(false);
      }
      // Nothing but the public keys: the exposure cap of the round, for one, stays internal.
      const leaking = { ...example, publicConfig: { ...example.publicConfig, maxRoundExposure: TEST_GAME_CONFIG.maxRoundExposure } };
      expect(validate(publicRoundSnapshotSchema, leaking).ok).toBe(false);
      expect(validate(publicRoundSnapshotSchema, { ...example, publicConfig: { ...example.publicConfig, minBet: 0 } }).ok).toBe(false);
      expect(validate(publicRoundSnapshotSchema, { ...example, publicConfig: { ...example.publicConfig, growthRatePerMs: 0 } }).ok).toBe(false);
    },
  );

  it('engine.round_opened carries the draw parameters of the round in its configuration (D-039)', () => {
    const opened = ENGINE_EVENT_EXAMPLES['engine.round_opened'];
    const { houseEdgeBps: _edge, ...withoutEdge } = opened.config;
    const { maxMultiplierCents: _cap, ...withoutCap } = opened.config;
    expect(validate(engineEventSchema, { ...opened, config: withoutEdge }).ok).toBe(false);
    expect(validate(engineEventSchema, { ...opened, config: withoutCap }).ok).toBe(false);
    expect(validate(engineEventSchema, { ...opened, config: { ...opened.config, houseEdgeBps: 0.03 } }).ok).toBe(false);
  });

  it('accepts a round voided during BETTING (never started)', () => {
    const voided = { ...ROUND_SNAPSHOT_EXAMPLES.SETTLED, voided: true, startedAtMs: null };
    expect(validate(publicRoundSnapshotSchema, voided).ok).toBe(true);
  });

  it('refuses an unknown state', () => {
    expect(validate(publicRoundSnapshotSchema, { ...ROUND_SNAPSHOT_EXAMPLES.BETTING, state: 'PAUSED' }).ok).toBe(false);
  });

  it('chain cursor accepts its example and refuses invalid variants', () => {
    expectStrictContract(chainCursorSchema, CHAIN_CURSOR_EXAMPLE);
    expect(validate(chainCursorSchema, { ...CHAIN_CURSOR_EXAMPLE, chainIndex: -1 }).ok).toBe(false);
  });
});

describe('broadcast envelope', () => {
  it('accepts both audiences and refuses an unknown one', () => {
    expect(validate(broadcastAudienceSchema, { kind: 'ALL' }).ok).toBe(true);
    expect(validate(broadcastAudienceSchema, { kind: 'PLAYER', playerId: 'player-1001' }).ok).toBe(true);
    expect(validate(broadcastAudienceSchema, { kind: 'PLAYER' }).ok).toBe(false);
    expect(validate(broadcastAudienceSchema, { kind: 'ALL', playerId: 'player-1001' }).ok).toBe(false);
    expect(validate(broadcastAudienceSchema, { kind: 'ROOM' }).ok).toBe(false);
  });

  it('wraps the message schema it is given', () => {
    const schema = broadcastEnvelopeSchema(engineCommandSchema);
    const message = ENGINE_COMMAND_EXAMPLES['gateway.cashout_requested'];
    expect(validate(schema, { audience: { kind: 'ALL' }, message }).ok).toBe(true);
    expect(validate(schema, { audience: { kind: 'ALL' }, message: { type: 'nope' } }).ok).toBe(false);
    expect(validate(schema, { audience: { kind: 'ALL' } }).ok).toBe(false);
    expect(validate(schema, { audience: { kind: 'ALL' }, message, extra: 1 }).ok).toBe(false);
  });
});

describe('channel names', () => {
  it('are distinct and namespaced', () => {
    const names = [
      ...Object.values(REDIS_STREAMS),
      ...Object.values(REDIS_PUBSUB_CHANNELS),
      ...Object.values(REDIS_KEYS),
    ];
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(name.startsWith('shivala:')).toBe(true);
    }
    expect(BETS_CONSUMER_GROUP).toBe('bets');
  });
});
