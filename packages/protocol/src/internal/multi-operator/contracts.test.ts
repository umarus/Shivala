import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { INTERNAL_AUTH_SCHEME, buildInternalSigningText } from '../internal-auth.js';
import { REDIS_KEYS, REDIS_PUBSUB_CHANNELS, REDIS_STREAMS } from '../channels.js';
import { SESSION_OWNER_KEY_PREFIX as SINGLE_SESSION_OWNER_KEY_PREFIX } from '../gateway-sessions.js';
import * as multiOperator from './index.js';
import {
  BETS_API_EXAMPLES,
  BETS_EVENT_EXAMPLES,
  BETS_INTERNAL_API,
  BETS_OPS_API,
  BROADCAST_AUDIENCE_EXAMPLES,
  ENGINE_COMMAND_EXAMPLES,
  ENGINE_EVENT_EXAMPLES,
  INTERNAL_MESSAGE_CATALOG,
  LAUNCH_EXAMPLES,
  LAUNCH_TICKET_TTL_MS,
  OPERATOR_AUTH_SCHEME,
  OPERATOR_PLAY_STATE_EXAMPLE,
  OPS_API_EXAMPLES,
  PLAYER_BLOCK_STATE_EXAMPLE,
  REFUSED_CREDIT_EXAMPLE,
  ROOM_PLAY_STATE_EXAMPLE,
  ROUND_SNAPSHOT_EXAMPLES,
  SESSION_HOLDER_EXAMPLE,
  VERIFIED_SESSION_EXAMPLE,
  applyConfigChangeRequestSchema,
  applyConfigChangeResponseSchema,
  betsEventSchema,
  broadcastAudienceSchema,
  buildOperatorSigningText,
  cancelBetRequestSchema,
  cancelBetResponseSchema,
  drawParameterScheduleRequestSchema,
  drawParameterScheduleResponseSchema,
  engineCommandSchema,
  engineEventSchema,
  gatewaySessionOpenedSchema,
  launchRequestSchema,
  launchResponseSchema,
  launchTicketSchema,
  operatorMeasuresResponseSchema,
  operatorPlayStateSchema,
  placeBetRequestSchema,
  placeBetResponseSchema,
  playerBlockStateSchema,
  playerStateRequestSchema,
  playerStateResponseSchema,
  publicRoundSnapshotSchema,
  recentRoundsRequestSchema,
  refusedCreditSchema,
  roomPlayStateSchema,
  roomPubSubChannels,
  roomRedisKeys,
  roomRedisStreams,
  sessionHolderSchema,
  sessionIsReplacedBy,
  sessionOwnerKey,
  verifiedSessionSchema,
  voidedRoundsRequestSchema,
} from './index.js';

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null;
const without = (value: object, key: string): Json => {
  const copy: Json = { ...value };
  delete copy[key];
  return copy;
};

/** Every object schema reachable from `schema`, at any depth (entries, options, wrapped, items, pipes). */
function objectSchemas(schema: unknown, found: Json[] = [], seen: Set<unknown> = new Set()): Json[] {
  if (!isRecord(schema) || seen.has(schema)) return found;
  seen.add(schema);
  const { entries, options, wrapped, item, items, pipe } = schema;
  if (isRecord(entries)) {
    found.push(entries);
    for (const child of Object.values(entries)) objectSchemas(child, found, seen);
  }
  for (const group of [options, items, pipe]) if (Array.isArray(group)) for (const child of group) objectSchemas(child, found, seen);
  for (const child of [wrapped, item]) objectSchemas(child, found, seen);
  return found;
}

const fieldNames = (schema: unknown): Set<string> => new Set(objectSchemas(schema).flatMap((entries) => Object.keys(entries)));

/** Every schema exported by the entry. */
const EXPORTED_SCHEMAS = Object.entries(multiOperator).filter(([, value]) => isRecord(value) && (value as { kind?: unknown }).kind === 'schema') as [string, v.GenericSchema][];

/** Every example of the entry, with the schema it must satisfy. */
const EXAMPLES: readonly (readonly [string, v.GenericSchema, unknown])[] = [
  ...Object.entries(ENGINE_EVENT_EXAMPLES).map(([name, example]) => [name, engineEventSchema, example] as const),
  ...Object.entries(BETS_EVENT_EXAMPLES).map(([name, example]) => [name, betsEventSchema, example] as const),
  ...Object.entries(ENGINE_COMMAND_EXAMPLES).map(([name, example]) => [name, engineCommandSchema, example] as const),
  ...Object.entries(ROUND_SNAPSHOT_EXAMPLES).map(([name, example]) => [`snapshot ${name}`, publicRoundSnapshotSchema, example] as const),
  ...Object.entries(BROADCAST_AUDIENCE_EXAMPLES).map(([name, example]) => [`audience ${name}`, broadcastAudienceSchema, example] as const),
  ['placeBet request', placeBetRequestSchema, BETS_API_EXAMPLES.placeBet.request],
  ['placeBet accepted', placeBetResponseSchema, BETS_API_EXAMPLES.placeBet.accepted],
  ['placeBet suspended', placeBetResponseSchema, BETS_API_EXAMPLES.placeBet.suspended],
  ['cancelBet request', cancelBetRequestSchema, BETS_API_EXAMPLES.cancelBet.request],
  ['cancelBet rejected', cancelBetResponseSchema, BETS_API_EXAMPLES.cancelBet.rejected],
  ['playerState request', playerStateRequestSchema, BETS_API_EXAMPLES.playerState.request],
  ['playerState response', playerStateResponseSchema, BETS_API_EXAMPLES.playerState.response],
  ['recentRounds request', recentRoundsRequestSchema, BETS_API_EXAMPLES.recentRounds.request],
  ['voidedRounds request', voidedRoundsRequestSchema, BETS_API_EXAMPLES.voidedRounds.request],
  ['schedule request', drawParameterScheduleRequestSchema, BETS_API_EXAMPLES.drawParameterSchedule.request],
  ['schedule response', drawParameterScheduleResponseSchema, BETS_API_EXAMPLES.drawParameterSchedule.response],
  ['verified session', verifiedSessionSchema, VERIFIED_SESSION_EXAMPLE],
  ['session holder', sessionHolderSchema, SESSION_HOLDER_EXAMPLE],
  ['session opened', gatewaySessionOpenedSchema, { type: 'gateway.session_opened', ...SESSION_HOLDER_EXAMPLE }],
  ['refused credit', refusedCreditSchema, REFUSED_CREDIT_EXAMPLE],
  ['operator play state', operatorPlayStateSchema, OPERATOR_PLAY_STATE_EXAMPLE],
  ['player block state', playerBlockStateSchema, PLAYER_BLOCK_STATE_EXAMPLE],
  ['room play state', roomPlayStateSchema, ROOM_PLAY_STATE_EXAMPLE],
  ['launch request', launchRequestSchema, LAUNCH_EXAMPLES.request],
  ['launch launched', launchResponseSchema, LAUNCH_EXAMPLES.launched],
  ['launch refused', launchResponseSchema, LAUNCH_EXAMPLES.refused],
  ['apply config request', applyConfigChangeRequestSchema, OPS_API_EXAMPLES.applyConfigChange.request],
  ['apply config applied', applyConfigChangeResponseSchema, OPS_API_EXAMPLES.applyConfigChange.applied],
  ['measures', operatorMeasuresResponseSchema, OPS_API_EXAMPLES.measures.response],
];

describe('J6-A1 — every multi-operator contract has a valid example', () => {
  it.each(EXAMPLES.map(([name, schema, example]) => ({ name, schema, example })))('$name', ({ schema, example }) => {
    const result = v.safeParse(schema, example);
    expect(result.issues?.map((issue) => `${v.getDotPath(issue) ?? ''}: ${issue.message}`) ?? []).toEqual([]);
  });

  it('the catalogue has one message per type, and an example for each', () => {
    const types = INTERNAL_MESSAGE_CATALOG.map((descriptor) => descriptor.type);
    expect(new Set(types).size).toBe(types.length);
    const examples: Json = { ...ENGINE_EVENT_EXAMPLES, ...BETS_EVENT_EXAMPLES, ...ENGINE_COMMAND_EXAMPLES };
    expect(Object.keys(examples).sort()).toEqual([...types].sort());
    for (const descriptor of INTERNAL_MESSAGE_CATALOG) expect(v.is(descriptor.schema, examples[descriptor.type]), descriptor.type).toBe(true);
  });
});

describe('D-101 — a player without operator is refused wherever an internal schema names a player', () => {
  it('structurally: in every object of every exported schema, a field `playerId` comes with a field `operatorId`', () => {
    const offenders: string[] = [];
    let objectsNamingAPlayer = 0;
    for (const [name, schema] of EXPORTED_SCHEMAS) {
      for (const entries of objectSchemas(schema)) {
        if ('playerId' in entries) {
          objectsNamingAPlayer += 1;
          if (!('operatorId' in entries)) offenders.push(name);
        }
      }
    }
    expect(offenders).toEqual([]);
    // The walk really sees the schemas that name a player (requests, answers, events, sessions, audiences, credits).
    expect(objectsNamingAPlayer).toBeGreaterThanOrEqual(15);
  });

  it('by example: removing the operator, or setting it to null, makes every example that names a player invalid', () => {
    let checked = 0;
    for (const [name, schema, example] of EXAMPLES) {
      if (!isRecord(example) || !('playerId' in example)) continue;
      checked += 1;
      expect(v.is(schema, without(example, 'operatorId')), `${name} without operatorId`).toBe(false);
      expect(v.is(schema, { ...example, operatorId: null }), `${name} with a null operatorId`).toBe(false);
      expect(v.is(schema, { ...example, operatorId: 'Not An Operator' }), `${name} with a malformed operatorId`).toBe(false);
    }
    expect(checked).toBeGreaterThanOrEqual(10);
  });
});

describe('D-114 — money in the internal contracts: minor units with their currency', () => {
  const request = BETS_API_EXAMPLES.placeBet.request;

  it('an EUR or USD stake in cents passes; a decimal or floating stake is refused', () => {
    expect(v.is(placeBetRequestSchema, { ...request, currency: 'EUR', amount: 1 })).toBe(true);
    expect(v.is(placeBetRequestSchema, { ...request, currency: 'USD', amount: 1_234 })).toBe(true);
    for (const amount of [12.34, 0.5, '1234', Number.NaN]) {
      expect(v.is(placeBetRequestSchema, { ...request, amount }), String(amount)).toBe(false);
    }
    expect(v.is(placeBetRequestSchema, without(request, 'currency'))).toBe(false);
    expect(v.is(placeBetRequestSchema, { ...request, currency: 'XAF' })).toBe(false);
  });

  it('every bet of a player is in its currency; a payout comes with its multiplier exactly when cashed', () => {
    const state = BETS_API_EXAMPLES.playerState.response;
    expect(v.is(playerStateResponseSchema, { ...state, currency: 'XOF' })).toBe(false);
    const [bet] = state.bets;
    if (bet === undefined) throw new Error('example without a bet');
    expect(v.is(playerStateResponseSchema, { ...state, bets: [{ ...bet, payout: 1_690.5 }] })).toBe(false);
    expect(v.is(playerStateResponseSchema, { ...state, bets: [{ ...bet, payout: null }] })).toBe(false);
  });

  it('the example payout is floor(stake x multiplier / 100) in cents: 12.34 EUR at 1.37x is 16.90 EUR', () => {
    const [bet] = BETS_API_EXAMPLES.playerState.response.bets;
    if (bet === undefined) throw new Error('example without a bet');
    expect(bet.payout).toBe(Math.floor((bet.amount * bet.cashoutMultiplierCents) / 100));
    const placed = BETS_EVENT_EXAMPLES['bets.bet_placed'];
    // The forced-cashout threshold of the example is the smallest multiplier at which the stake reaches maxPayoutPerBet.
    const payoutAt = (cents: number): number => Math.floor((placed.amount * cents) / 100);
    expect(payoutAt(placed.forcedCashoutCents)).toBeGreaterThanOrEqual(750_000);
    expect(payoutAt(placed.forcedCashoutCents - 1)).toBeLessThan(750_000);
  });
});

describe('D-102 — the room: in every event, in the Redis names, in the engine configuration', () => {
  it('every durable message of a room carries its room', () => {
    for (const descriptor of INTERNAL_MESSAGE_CATALOG) expect(fieldNames(descriptor.schema).has('roomId'), descriptor.type).toBe(true);
    const examples: Json = { ...ENGINE_EVENT_EXAMPLES, ...BETS_EVENT_EXAMPLES, ...ENGINE_COMMAND_EXAMPLES };
    for (const descriptor of INTERNAL_MESSAGE_CATALOG) {
      expect(v.is(descriptor.schema, without(examples[descriptor.type] as object, 'roomId')), descriptor.type).toBe(false);
    }
  });

  it('the engine receives the configuration of its room only: no limit of an operator reaches it', () => {
    const opened = fieldNames(INTERNAL_MESSAGE_CATALOG.find((descriptor) => descriptor.type === 'engine.round_opened')?.schema);
    const published = fieldNames(INTERNAL_MESSAGE_CATALOG.find((descriptor) => descriptor.type === 'bets.room_config_published')?.schema);
    for (const names of [opened, published]) {
      expect(names.has('houseEdgeBps')).toBe(true);
      for (const key of ['minBet', 'maxBet', 'maxPayoutPerBet', 'maxRoundExposure', 'currency']) expect(names.has(key), key).toBe(false);
    }
    expect(v.is(engineEventSchema, { ...ENGINE_EVENT_EXAMPLES['engine.round_opened'], config: { ...ENGINE_EVENT_EXAMPLES['engine.round_opened'].config, minBet: 100 } })).toBe(false);
  });

  it('a room configuration is published on the streams of its own room', () => {
    const event = BETS_EVENT_EXAMPLES['bets.room_config_published'];
    expect(v.is(betsEventSchema, { ...event, roomId: 'other' })).toBe(false);
  });

  it('the Redis names of a room are under its prefix, distinct between rooms, and replace the global names one for one', () => {
    const main = { ...roomRedisKeys('main'), ...roomRedisStreams('main'), ...roomPubSubChannels('main') };
    const other = { ...roomRedisKeys('other'), ...roomRedisStreams('other'), ...roomPubSubChannels('other') };
    const names = Object.values(main);
    expect(names.every((name) => name.startsWith('shivala:room:main:'))).toBe(true);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((name) => Object.values(other).includes(name))).toEqual([]);
    expect(names.filter((name) => /seed|secret|crash|hmac|salt|token/i.test(name))).toEqual([]);
    // Every per-room key of today has its room version; the platform-wide ones stay outside the rooms.
    for (const key of ['roundSnapshot', 'chainCursor', 'engineEpoch', 'engineEventCursor', 'engineActiveLock'] as const) expect(key in roomRedisKeys('main'), key).toBe(true);
    expect(Object.keys(roomRedisStreams('main')).sort()).toEqual(Object.keys(REDIS_STREAMS).sort());
    expect(Object.keys(roomPubSubChannels('main'))).toEqual(['broadcast']);
    expect(Object.keys(REDIS_PUBSUB_CHANNELS)).toContain('sessions');
    expect(names).not.toContain(REDIS_KEYS.sessionGeneration);
    expect(() => roomRedisKeys('Main:1')).toThrow(RangeError);
  });

  it('the session of a player is keyed by (operator, player): two players 12345 of two operators have two keys, never a key of the old family', () => {
    const a = sessionOwnerKey({ operatorId: 'demo-xof', playerId: '12345' });
    const b = sessionOwnerKey({ operatorId: 'demo-eur', playerId: '12345' });
    expect(a).not.toBe(b);
    expect(a.startsWith(SINGLE_SESSION_OWNER_KEY_PREFIX)).toBe(false);
    const holder = { operatorId: 'demo-xof', playerId: '12345', generation: 5 };
    expect(sessionIsReplacedBy(holder, { ...holder, generation: 6 })).toBe(true);
    expect(sessionIsReplacedBy(holder, { ...holder, operatorId: 'demo-eur', generation: 6 })).toBe(false);
  });
});

describe('SPEC §3 — no multi-operator message emitted before the crash can carry the crash point or the seed', () => {
  const mayReveal = (name: string): boolean => !['seedHash', 'crashedDurationMs'].includes(name) && /crash|Crash|seed|Seed/.test(name);

  it('messages that are not marked as revealing, and the BETTING and RUNNING snapshots, have no such field', () => {
    for (const descriptor of INTERNAL_MESSAGE_CATALOG.filter((entry) => !entry.revealsOutcome)) {
      expect([...fieldNames(descriptor.schema)].filter(mayReveal), descriptor.type).toEqual([]);
    }
    for (const state of ['BETTING', 'RUNNING'] as const) {
      expect([...fieldNames(multiOperator[`${state === 'BETTING' ? 'betting' : 'running'}RoundSnapshotSchema`])].filter(mayReveal), state).toEqual([]);
    }
    expect(INTERNAL_MESSAGE_CATALOG.filter((entry) => entry.revealsOutcome).map((entry) => entry.type).sort()).toEqual(['engine.round_crashed', 'engine.round_voided']);
  });

  it('the pause and resume commands are durable commands of the engine, with an author and a reason', () => {
    for (const type of ['ops.room_pause_requested', 'ops.room_resume_requested'] as const) {
      const example = ENGINE_COMMAND_EXAMPLES[type];
      expect(v.is(engineCommandSchema, example)).toBe(true);
      expect(v.is(engineCommandSchema, without(example, 'requestId')), type).toBe(false);
      expect(v.is(engineCommandSchema, { ...example, reason: '' }), type).toBe(false);
      expect(INTERNAL_MESSAGE_CATALOG.find((entry) => entry.type === type)?.stream).toBe('engineCommands');
    }
  });
});

describe('D-111 — the launch of the game by an operator', () => {
  it('a signature made for an operator call can never be presented as an internal call, and the reverse', () => {
    const parts = { keyId: 'demo-eur-test-1', timestampMs: 1_795_000_000_000, nonce: 'n'.repeat(16), method: 'POST', target: '/operator/v1/launch', bodySha256Hex: '0'.repeat(64) };
    const operatorText = buildOperatorSigningText(parts);
    const internalText = buildInternalSigningText(parts);
    expect(operatorText.split('\n')[0]).toBe(OPERATOR_AUTH_SCHEME);
    expect(internalText.split('\n')[0]).toBe(INTERNAL_AUTH_SCHEME);
    expect(operatorText).not.toBe(internalText);
    expect(operatorText.split('\n').slice(1)).toEqual(internalText.split('\n').slice(1));
    expect(() => buildOperatorSigningText({ ...parts, nonce: 'short' })).toThrow(RangeError);
  });

  it('a ticket is 256 random bits and lives 60 seconds; a launch names its operator; a refusal gives no detail', () => {
    expect(LAUNCH_TICKET_TTL_MS).toBe(60_000);
    expect(v.is(launchTicketSchema, 'A'.repeat(43))).toBe(true);
    expect(v.is(launchTicketSchema, 'A'.repeat(42))).toBe(false);
    expect(v.is(launchRequestSchema, without(LAUNCH_EXAMPLES.request, 'operatorId'))).toBe(false);
    expect(v.is(launchRequestSchema, { ...LAUNCH_EXAMPLES.request, returnUrl: 'http://operateur.example/lobby' })).toBe(false);
    expect(v.is(launchResponseSchema, { ...LAUNCH_EXAMPLES.refused, detail: 'signature' })).toBe(false);
  });
});

describe('D-106, D-108 — applying a validated change', () => {
  const request = OPS_API_EXAMPLES.applyConfigChange.request;

  it('two different people; the scope of each entry is the scope of the request; the currency never changes', () => {
    expect(v.is(applyConfigChangeRequestSchema, { ...request, approvedBy: request.proposedBy })).toBe(false);
    expect(v.is(applyConfigChangeRequestSchema, { ...request, entries: [{ key: 'maxBet', scope: { kind: 'OPERATOR', operatorId: 'demo-xof' }, value: 20_000 }] })).toBe(false);
    expect(v.is(applyConfigChangeRequestSchema, { ...request, entries: [{ key: 'currency', scope: request.scope, value: 'USD' }] })).toBe(false);
    expect(v.is(applyConfigChangeRequestSchema, { ...request, entries: [] })).toBe(false);
  });

  it('the internal routes are new paths, so the bets service can serve v1 and v2 side by side', () => {
    expect(Object.values(BETS_INTERNAL_API).every((route) => route.path.startsWith('/internal/v2/'))).toBe(true);
    expect(Object.values(BETS_OPS_API).every((route) => route.path.startsWith('/ops/v2/'))).toBe(true);
  });
});
