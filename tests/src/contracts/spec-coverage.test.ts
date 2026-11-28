import {
  BET_STATUSES,
  BET_STATUS_TRANSITIONS,
  BETS_INTERNAL_API,
  CASHOUT_KINDS,
  CLIENT_MESSAGE_CATALOG,
  CLIENT_MESSAGE_EXAMPLES,
  ERROR_CODES,
  GAME_CONFIG_KEYS,
  INTERNAL_MESSAGE_CATALOG,
  REDIS_PUBSUB_CHANNELS,
  ROUND_STATES,
  SERVER_MESSAGE_CATALOG,
  SERVER_MESSAGE_EXAMPLES,
  TERMINAL_BET_STATUSES,
  WALLET_TX_TYPES,
  WS_CLOSE_CODES,
  betsEventSchema,
  cancelBetRequestSchema,
  clientMessageSchema,
  engineCommandSchema,
  engineEventSchema,
  parseClientMessage,
  parseServerMessage,
  placeBetRequestSchema,
  playerStateResponseSchema,
  serverMessageSchema,
} from '@shivala/protocol';
import { WALLET_API_EXAMPLES, WALLET_CALLS } from '@shivala/wallet-connector';
import type { WalletClient } from '@shivala/wallet-connector';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { walkSchema } from './schema-walk.js';
import { specMessages, specWalletCalls } from './spec.js';

/**
 * J1-S2, first point: every message of SPEC §5 and every call of SPEC §6 has an exported
 * schema. The lists come from docs/SPEC.md itself (see `spec.ts`); the packages are imported by
 * their public name, as any other workspace would.
 */

const fieldNamesOf = (schema: unknown, label: string): readonly string[] => walkSchema(schema, label).fieldNames;

const variantTypes = (schema: unknown): readonly string[] =>
  walkSchema(schema, 'root')
    .leaves.filter((leaf) => leaf.name === 'type' && leaf.type === 'literal' && leaf.path.split('/').length === 2)
    .map((leaf) => /<([^>]+)>/.exec(leaf.path)?.[1] ?? '')
    .sort();

/**
 * SPEC §5 describes the content of some messages in prose ("Pseudo masqué, montant,
 * multiplicateur"). This table is my reading of that prose, field by field.
 */
const PROSE_FIELDS: Readonly<Record<string, readonly string[]>> = {
  'feed.bet': ['player', 'amount'],
  'feed.cashout': ['player', 'amount', 'multiplier'],
  'bet.accepted': ['betId', 'balance'],
  'bet.rejected': ['betId', 'balance', 'code'],
  'bet.cashed': ['betId', 'multiplier', 'payout', 'balance'],
  'state.sync': ['round', 'bets', 'balance'],
};

describe('SPEC §5: every message has an exported schema', () => {
  const messages = specMessages();

  it('reads the twelve messages of the SPEC §5 table', () => {
    expect(messages.map((message) => message.type).sort()).toEqual(
      [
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
      ].sort(),
    );
  });

  it.each(messages)('$type ($direction) is in the catalogue of its direction, marked inSpec', (message) => {
    const catalog: readonly { type: string; inSpec: boolean; schema: unknown }[] =
      message.direction === 'CLIENT_TO_SERVER' ? CLIENT_MESSAGE_CATALOG : SERVER_MESSAGE_CATALOG;
    const other: readonly { type: string }[] =
      message.direction === 'CLIENT_TO_SERVER' ? SERVER_MESSAGE_CATALOG : CLIENT_MESSAGE_CATALOG;
    const entry = catalog.find((descriptor) => descriptor.type === message.type);
    expect(entry, `${message.type} missing from its catalogue`).toBeDefined();
    expect(entry?.inSpec).toBe(true);
    expect(other.some((descriptor) => descriptor.type === message.type)).toBe(false);
  });

  it.each(messages)('$type carries every field SPEC §5 names', (message) => {
    const catalog: readonly { type: string; schema: unknown }[] = [...CLIENT_MESSAGE_CATALOG, ...SERVER_MESSAGE_CATALOG];
    const entry = catalog.find((descriptor) => descriptor.type === message.type);
    const names = fieldNamesOf(entry?.schema, message.type);
    // `slot (1 ou 2)` is written as `slot` in back-quotes; prose rows use my reading above.
    const expected = PROSE_FIELDS[message.type] ?? message.fields;
    expect(expected.length).toBeGreaterThan(0);
    for (const field of expected) {
      expect(names, `${message.type} lacks "${field}"`).toContain(field);
    }
  });

  it('no catalogue entry claims to be in SPEC §5 without being in its table', () => {
    const inSpec = [...CLIENT_MESSAGE_CATALOG, ...SERVER_MESSAGE_CATALOG]
      .filter((descriptor) => descriptor.inSpec)
      .map((descriptor) => descriptor.type)
      .sort();
    expect(inSpec).toEqual(messages.map((message) => message.type).sort());
  });

  it('the catalogues list exactly the messages the two unions accept (no message outside them)', () => {
    expect(variantTypes(clientMessageSchema)).toEqual(CLIENT_MESSAGE_CATALOG.map((d) => d.type).sort());
    expect(variantTypes(serverMessageSchema)).toEqual(SERVER_MESSAGE_CATALOG.map((d) => d.type).sort());
  });

  it('every message has an exported example that its parser accepts, and the other parser refuses', () => {
    for (const descriptor of CLIENT_MESSAGE_CATALOG) {
      const example = CLIENT_MESSAGE_EXAMPLES[descriptor.type];
      expect(parseClientMessage(JSON.stringify(example)).ok, descriptor.type).toBe(true);
      expect(parseServerMessage(example).ok, `${descriptor.type} accepted as a server message`).toBe(false);
    }
    for (const descriptor of SERVER_MESSAGE_CATALOG) {
      const example = SERVER_MESSAGE_EXAMPLES[descriptor.type];
      expect(parseServerMessage(JSON.stringify(example)).ok, descriptor.type).toBe(true);
      expect(parseClientMessage(example).ok, `${descriptor.type} accepted as a client message`).toBe(false);
    }
  });

  it('SPEC §5 heartbeat ("heure serveur", every second) has a message carrying the server time', () => {
    const heartbeat = SERVER_MESSAGE_CATALOG.find((descriptor) => descriptor.type === 'sync.heartbeat');
    expect(fieldNamesOf(heartbeat?.schema, 'sync.heartbeat')).toContain('serverTime');
    expect(GAME_CONFIG_KEYS).toContain('syncIntervalMs');
  });

  it('the internal catalogue lists exactly the durable messages the three unions accept', () => {
    const fromUnions = [
      ...variantTypes(engineEventSchema),
      ...variantTypes(betsEventSchema),
      ...variantTypes(engineCommandSchema),
    ].sort();
    expect(fromUnions).toEqual(INTERNAL_MESSAGE_CATALOG.map((descriptor) => descriptor.type).sort());
  });
});

describe('SPEC §6: every wallet call has an exported schema', () => {
  const calls = specWalletCalls();
  const contractCalls = Object.values(WALLET_CALLS);

  it('reads the five calls of the SPEC §6 table', () => {
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'POST /session/validate',
      'GET /balance',
      'POST /debit',
      'POST /credit',
      'POST /rollback',
    ]);
  });

  it.each(calls)('$method $path has a request schema, a response schema and a timeout', (call) => {
    const entry = contractCalls.find((candidate) => candidate.method === call.method && candidate.path === call.path);
    expect(entry, `${call.method} ${call.path} missing from WALLET_CALLS`).toBeDefined();
    expect(v.isOfKind('schema', entry?.requestSchema as v.GenericSchema)).toBe(true);
    expect(v.isOfKind('schema', entry?.responseSchema as v.GenericSchema)).toBe(true);
    expect(Number.isSafeInteger(entry?.timeoutMs) && (entry?.timeoutMs ?? 0) > 0).toBe(true);
  });

  it('the contract defines no call that SPEC §6 does not list', () => {
    expect(contractCalls.map((entry) => `${entry.method} ${entry.path}`).sort()).toEqual(
      calls.map((call) => `${call.method} ${call.path}`).sort(),
    );
  });

  it('each call carries the fields SPEC §6 names', () => {
    const fields = (name: keyof typeof WALLET_CALLS, side: 'requestSchema' | 'responseSchema') =>
      fieldNamesOf(WALLET_CALLS[name][side], name);
    expect(fields('sessionValidate', 'requestSchema')).toEqual(['token']);
    // "token -> playerId, devise, limites"
    expect(fields('sessionValidate', 'responseSchema')).toEqual(
      expect.arrayContaining(['playerId', 'currency', 'limits']),
    );
    expect(fields('balance', 'requestSchema')).toEqual(['playerId']);
    expect(fields('balance', 'responseSchema')).toContain('balance');
    const movement = ['amount', 'betId', 'playerId', 'roundId', 'txId'];
    expect(fields('debit', 'requestSchema')).toEqual(movement);
    expect(fields('credit', 'requestSchema')).toEqual(movement);
    // "txId du débit d'origine": the contract names it `originalTxId` and adds the rollback's own `txId`.
    expect(fields('rollback', 'requestSchema')).toEqual(['originalTxId', 'txId']);
  });

  it('each call has an accepted request example and accepted answers', () => {
    for (const name of Object.keys(WALLET_CALLS) as (keyof typeof WALLET_CALLS)[]) {
      const call = WALLET_CALLS[name];
      const examples = WALLET_API_EXAMPLES[name];
      expect(v.safeParse(call.requestSchema, examples.request).success, `${name} request`).toBe(true);
      expect(v.safeParse(call.responseSchema, examples.ok).success, `${name} ok`).toBe(true);
      expect(v.safeParse(call.responseSchema, examples.refused).success, `${name} refused`).toBe(true);
    }
  });

  it('WalletClient exposes one method per call, and nothing else', () => {
    // Compile-time check: adding or removing a method of `WalletClient` breaks `npm run typecheck`.
    const methods: Record<keyof WalletClient, keyof typeof WALLET_CALLS> = {
      validateSession: 'sessionValidate',
      getBalance: 'balance',
      debit: 'debit',
      credit: 'credit',
      rollback: 'rollback',
    };
    expect(Object.values(methods).sort()).toEqual(Object.keys(WALLET_CALLS).sort());
  });
});

describe('SPEC §3, §6, §7: enumerations', () => {
  it('round states, bet statuses and wallet movement types are the ones of the specification', () => {
    expect(ROUND_STATES).toEqual(['BETTING', 'RUNNING', 'CRASHED', 'SETTLED']);
    expect(BET_STATUSES).toEqual(['PENDING', 'ACTIVE', 'CASHED', 'LOST', 'CANCELLED', 'REFUNDED']);
    expect(WALLET_TX_TYPES).toEqual(['DEBIT', 'CREDIT', 'ROLLBACK']);
  });
});

/**
 * SPEC §8: for each critical rule, the contract elements without which the rule could not be
 * applied at all. This proves that the rule is EXPRESSIBLE, not that it is applied: the proof
 * of application belongs to J2-S1, J3-S1 and J5 (docs/TEST-REPORT.md §1).
 */
describe('SPEC §8: every critical rule has the contract elements it needs', () => {
  const internal = (type: string): readonly string[] =>
    fieldNamesOf(INTERNAL_MESSAGE_CATALOG.find((descriptor) => descriptor.type === type)?.schema, type);
  const client = (type: string): readonly string[] =>
    fieldNamesOf(CLIENT_MESSAGE_CATALOG.find((descriptor) => descriptor.type === type)?.schema, type);
  const server = (type: string): readonly string[] =>
    fieldNamesOf(SERVER_MESSAGE_CATALOG.find((descriptor) => descriptor.type === type)?.schema, type);
  const transition = (from: string, to: string) =>
    BET_STATUS_TRANSITIONS.filter((candidate) => candidate.from === from && candidate.to === to);

  it('E-1: a cashout request carries no multiplier and no time the player controls', () => {
    expect(client('bet.cashout')).toEqual(['betId', 'requestId', 'type']);
    // The only time in the command is the gateway's own reception time, documented as a metric.
    expect(internal('gateway.cashout_requested')).toEqual([
      'betId',
      'gatewayReceivedAtMs',
      'playerId',
      'requestId',
      'type',
    ]);
    expect(internal('engine.cashout_decided')).toEqual(expect.arrayContaining(['multiplierCents', 'kind']));
  });

  it('E-2: a late cashout has a refusal message and a code', () => {
    expect(ERROR_CODES).toContain('CASHOUT_TOO_LATE');
    expect(server('bet.cashout_rejected')).toEqual(expect.arrayContaining(['betId', 'requestId', 'code']));
  });

  it('E-3: the auto-cashout target reaches the engine, which decides', () => {
    expect(client('bet.place')).toContain('autoCashout');
    expect(fieldNamesOf(placeBetRequestSchema, 'place')).toContain('autoCashoutCents');
    expect(internal('bets.bet_placed')).toContain('autoCashoutCents');
    expect(CASHOUT_KINDS).toContain('AUTO');
  });

  it('E-4: nothing ties a bet to a connection (no session or connection field in any bet contract)', () => {
    const names = [
      ...fieldNamesOf(placeBetRequestSchema, 'place'),
      ...fieldNamesOf(cancelBetRequestSchema, 'cancel'),
      ...internal('bets.bet_placed'),
      ...internal('gateway.cashout_requested'),
    ];
    expect(names.filter((name) => /session|connection|socket/i.test(name))).toEqual([]);
    expect(fieldNamesOf(playerStateResponseSchema, 'state')).toContain('bets');
  });

  it('P-1, P-2: a round can be voided from BETTING or RUNNING; pending and active bets are refunded by a rollback', () => {
    expect(internal('engine.round_voided')).toContain('voidedInState');
    expect(server('round.voided')).toContain('voidedInState');
    for (const from of ['PENDING', 'ACTIVE']) {
      const refund = transition(from, 'REFUNDED');
      expect(refund.map((candidate) => candidate.trigger)).toEqual(['ROUND_VOIDED']);
      expect(refund.map((candidate) => candidate.walletMovement)).toEqual(['ROLLBACK']);
    }
    // A confirmed cashout stands: `CASHED` is terminal.
    expect(TERMINAL_BET_STATUSES).toContain('CASHED');
    const origins: readonly string[] = BET_STATUS_TRANSITIONS.map((candidate) => candidate.from);
    expect(origins).not.toContain('CASHED');
  });

  it('P-3: the seed of a voided round is revealed, to the bets service and to the players', () => {
    expect(internal('engine.round_voided')).toEqual(expect.arrayContaining(['seed', 'crashPointCents']));
    expect(server('round.voided')).toEqual(expect.arrayContaining(['seed', 'crashPoint']));
  });

  it('L-1: minimum and maximum stake', () => {
    expect(GAME_CONFIG_KEYS).toEqual(expect.arrayContaining(['minBet', 'maxBet']));
    expect(ERROR_CODES).toEqual(expect.arrayContaining(['AMOUNT_BELOW_MIN', 'AMOUNT_ABOVE_MAX']));
  });

  it('L-2: maximum payout per bet, forced cashout', () => {
    expect(GAME_CONFIG_KEYS).toContain('maxPayoutPerBet');
    expect(internal('bets.bet_placed')).toContain('forcedCashoutCents');
    expect(CASHOUT_KINDS).toContain('MAX_PAYOUT');
  });

  it('L-3: maximum multiplier, the round stops', () => {
    expect(GAME_CONFIG_KEYS).toContain('maxMultiplierCents');
    expect(CASHOUT_KINDS).toContain('MAX_MULTIPLIER');
  });

  it('L-4: exposure cap of a round', () => {
    expect(GAME_CONFIG_KEYS).toContain('maxRoundExposure');
    expect(ERROR_CODES).toContain('ROUND_EXPOSURE_EXCEEDED');
  });

  it('A-1: one account, one session — eviction message, code and close code', () => {
    expect(ERROR_CODES).toContain('SESSION_REPLACED');
    expect(server('session.replaced')).toEqual(['code', 'type']);
    expect(WS_CLOSE_CODES.sessionReplaced).toBe(4001);
  });

  it.fails('EC-36 — A-1 across gateway instances: no internal contract carries "this player connected elsewhere"', () => {
    // SPEC §2 does not say the gateway is a single process; D-024 leaves the mechanism to J3-Y1.
    // Today the only shared channel is the broadcast one, whose payload is a player message.
    expect(Object.keys(REDIS_PUBSUB_CHANNELS)).toContain('sessions');
  });

  it('A-2: request rate limit', () => {
    expect(GAME_CONFIG_KEYS).toContain('requestsPerSecondLimit');
    expect(ERROR_CODES).toContain('RATE_LIMITED');
  });

  it('A-3: the data needed to detect cashouts just before the crash exists (decision and crash instants)', () => {
    expect(internal('engine.cashout_decided')).toEqual(expect.arrayContaining(['elapsedMs', 'kind', 'playerId']));
    expect(internal('engine.round_crashed')).toContain('elapsedMs');
  });

  it('the internal API has the three routes the gateway needs (place, cancel, state)', () => {
    expect(Object.keys(BETS_INTERNAL_API).sort()).toEqual(['cancelBet', 'placeBet', 'playerState']);
  });
});
