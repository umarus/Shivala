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
  OPERATIONAL_ALERT_CODES,
  OPERATIONAL_ALERTS,
  REDIS_KEYS,
  REDIS_PUBSUB_CHANNELS,
  ROUND_STATES,
  SERVER_MESSAGE_CATALOG,
  SERVER_MESSAGE_EXAMPLES,
  SESSION_HOLDER_DEFAULTS,
  SESSION_HOLDER_EXAMPLE,
  SESSION_OWNER_KEY_PREFIX,
  TERMINAL_BET_STATUSES,
  WALLET_TX_TYPES,
  WS_CLOSE_CODES,
  betsEventSchema,
  cancelBetRequestSchema,
  clientMessageSchema,
  engineCommandSchema,
  engineEventSchema,
  gatewaySessionSignalSchema,
  parseClientMessage,
  parseServerMessage,
  placeBetRequestSchema,
  playerStateResponseSchema,
  serverMessageSchema,
  sessionHolderSchema,
  sessionIsReplacedBy,
  sessionOwnerKey,
  validate,
} from '@shivala/protocol';
import { WALLET_API_EXAMPLES, WALLET_CALLS } from '@shivala/wallet-connector';
import type { WalletClient } from '@shivala/wallet-connector';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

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
    // "txId du débit d'origine": the contract names it `originalTxId` and adds the rollback's own
    // `txId`. J1-CS1 — draft.2 adds `playerId` (D-048): the wallet may never have seen the debit
    // and still has to attach the cancellation to an account. It is an ADDITION to SPEC §6,
    // which names the debit's txId only; reviewed: the player is the owner of the bet the
    // rollback names, set by the bets service, never by a client (no client message has it).
    expect(fields('rollback', 'requestSchema')).toEqual(['originalTxId', 'playerId', 'txId']);
    const rollback = WALLET_API_EXAMPLES.rollback.request;
    const { playerId: _removed, ...withoutPlayer } = rollback;
    expect(v.safeParse(WALLET_CALLS.rollback.requestSchema, withoutPlayer).success).toBe(false);
    expect(v.safeParse(WALLET_CALLS.rollback.requestSchema, { ...rollback, playerId: '' }).success).toBe(false);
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

  it('EC-36, closed AT THE CONTRACT only (D-092) — A-1 across gateway instances: an internal contract carries "this player connected elsewhere"', () => {
    // J3-S0 (2026-12-02). Was the `it.fails` "no internal contract carries…": D-092 adds a
    // channel, a counter, a per-player holder and one rule. Examined below; NOTHING of it is
    // executed, no gateway exists: EC-36 stays OPEN AT RUN TIME (todo below, J3-Y1 / J3-S1).
    expect(Object.keys(REDIS_PUBSUB_CHANNELS)).toContain('sessions');
    const holder = SESSION_HOLDER_EXAMPLE;
    const accepted = (candidate: unknown): boolean => validate(sessionHolderSchema, candidate).ok;
    expect(accepted(holder)).toBe(true);
    // The signal carries the holder and nothing more; an unknown signal type is refused.
    expect(validate(gatewaySessionSignalSchema, { type: 'gateway.session_opened', ...holder }).ok).toBe(true);
    expect(validate(gatewaySessionSignalSchema, { type: 'gateway.session_closed', ...holder }).ok).toBe(false);
    expect(validate(gatewaySessionSignalSchema, { type: 'gateway.session_opened', ...holder, token: 'x' }).ok).toBe(false);
    // A generation is a positive integer: no tie can be forged with 0, a fraction or a string.
    for (const generation of [0, -1, 1.5, '7', null, Number.MAX_SAFE_INTEGER + 1]) {
      expect(accepted({ ...holder, generation }), String(generation)).toBe(false);
    }
    // The whole rule: same player AND strictly higher generation. Never across players, never on a tie.
    const mine = { playerId: holder.playerId, generation: 10 };
    expect(sessionIsReplacedBy(mine, { playerId: holder.playerId, generation: 11 })).toBe(true);
    expect(sessionIsReplacedBy(mine, { playerId: holder.playerId, generation: 10 })).toBe(false);
    expect(sessionIsReplacedBy(mine, { playerId: holder.playerId, generation: 9 })).toBe(false);
    expect(sessionIsReplacedBy(mine, { playerId: `${holder.playerId}x`, generation: 999 })).toBe(false);
    // A holder outlives three re-reads, so a live connection never loses its key between two renewals.
    expect(SESSION_HOLDER_DEFAULTS.lifeMs).toBeGreaterThanOrEqual(3 * SESSION_HOLDER_DEFAULTS.recheckMs);
    // The per-player key can never be one of the fixed keys, whatever the player identifier.
    for (const playerId of ['generation', ':generation', '*', 'a:b', '../x']) {
      expect(Object.values(REDIS_KEYS) as string[]).not.toContain(sessionOwnerKey(playerId));
      expect(sessionOwnerKey(playerId).startsWith(SESSION_OWNER_KEY_PREFIX)).toBe(true);
    }
  });

  it('EC-36 — FACTS: what the session contract (D-092) leaves open, on paper already', () => {
    // (a) THE COUNTER IS THE WHOLE ORDER. If `sessionGeneration` is lost (Redis restarted without
    // its data, key deleted), new connections take generations 1, 2, 3… while older connections
    // hold higher ones. Rule 3 names three cases for the holder a gateway reads again (higher:
    // evicted; its own: renewed; absent: written again). A holder of the same player with a
    // LOWER generation that is not the connection itself is none of them: by the rule, the OLD
    // connection is not replaced, and the new one is the holder — two sessions, with no end.
    const oldConnection = { playerId: 'p-1', generation: 5_000 };
    const holderAfterCounterLoss = { playerId: 'p-1', generation: 3 };
    expect(sessionIsReplacedBy(oldConnection, holderAfterCounterLoss)).toBe(false);
    expect(sessionIsReplacedBy(holderAfterCounterLoss, oldConnection)).toBe(true);
    // (b) Characters Redis patterns give a meaning to are valid in a player identifier: the
    // rights of D-091 must be written on the prefix, and nobody may build a pattern from an id.
    for (const playerId of ['*', 'a?b', '[ab]', 'p:1']) {
      expect(validate(sessionHolderSchema, { ...SESSION_HOLDER_EXAMPLE, playerId }).ok, playerId).toBe(true);
    }
    // (c) Second half of EC-36, unchanged (D-092 "not covered"): an evicted client that connects
    // again with the same token takes a HIGHER generation and evicts its replacement. Q-13.
  });

  it.todo('EC-36 OPEN AT RUN TIME — J3-Y1 / J3-S1: two real gateways, a second connection of an account evicts the first one on the other gateway; signal lost: within recheckMs; counter lost: see FACTS (a)');

  it('A-2: request rate limit', () => {
    expect(GAME_CONFIG_KEYS).toContain('requestsPerSecondLimit');
    expect(ERROR_CODES).toContain('RATE_LIMITED');
  });

  it('A-3: the data needed to detect cashouts just before the crash exists (decision and crash instants)', () => {
    expect(internal('engine.cashout_decided')).toEqual(expect.arrayContaining(['elapsedMs', 'kind', 'playerId']));
    expect(internal('engine.round_crashed')).toContain('elapsedMs');
  });

  it('the internal API has a route for each thing the gateway must ask: place, cancel, state of a player, history, voided rounds, announced changes', () => {
    // J1-CS1: three routes were added (D-047, D-056, D-055). What each answer may carry is
    // reviewed in secrecy.test.ts; here, only that each need has its route and nothing more.
    expect(Object.keys(BETS_INTERNAL_API).sort()).toEqual(
      ['cancelBet', 'drawParameterSchedule', 'placeBet', 'playerState', 'recentRounds', 'voidedRounds'].sort(),
    );
    // No route for a cashout (it goes to the engine, D-036), none that changes the configuration
    // or voids a round.
    expect(Object.keys(BETS_INTERNAL_API).filter((name) => /cashout|config(?!.*Schedule)|setConfig|void(?!edRounds)/i.test(name))).toEqual([]);
  });

  it('D-055, D-056, D-058 to D-060: the alerts these decisions require all have a stable code', () => {
    expect([...OPERATIONAL_ALERT_CODES].sort()).toEqual(
      [
        // J2-S1 — three codes added by D-064 and D-066 (a bet submitted and never answered; a
        // gain whose credit the wallet refused for good, and its 24-hour deadline).
        'BET_SUBMISSION_UNANSWERED',
        'CREDIT_PENDING_TOO_LONG',
        'CREDIT_REFUSED_PAYOUT_DUE',
        'DEBIT_CANCELLED_UNRESOLVED',
        'DRAW_PARAMETER_NOTICE_VIOLATED',
        'ENGINE_DECISION_REJECTED',
        'ENGINE_EVENT_ANOMALY',
        'ENGINE_EVENT_GAP',
        'ENGINE_SEQUENCE_CONFLICT',
        // J3-S0 — four codes reserved by D-080, in the contract since D-090. Examined: each has
        // one meaning and one raiser named by D-080; whether anybody RAISES it is the next test.
        'GAME_CONFIG_NOT_PUBLISHED',
        'LATE_DEBIT_REPORTED',
        'REFUSED_CREDIT_PAYOUT_OVERDUE',
        'REGISTERED_BET_COUNT_MISMATCH',
        'ROUND_LEFT_OPEN',
        'ROUND_VOIDED',
        // J3-S1 — twentieth code (D-097). Examined: IMMEDIATE, one meaning (a `shsim1.` token
        // shown to a service that is not in simulated mode), one raiser (the session verifier
        // of the gateway). Its context carries a count, never the token (next tests, and
        // tests/src/integration/gateway-locks.exclusive.integration.test.ts).
        'SIMULATED_TOKEN_PRESENTED',
        'STALE_ENGINE_EPOCH',
        'STREAM_ENTRY_REJECTED',
        'WALLET_DEBIT_ANOMALY',
        'WALLET_MOVEMENT_REFUSED',
      ].sort(),
    );
    expect(OPERATIONAL_ALERTS.SIMULATED_TOKEN_PRESENTED).toBe('IMMEDIATE');
    // An alert code is never shown to a player: none of them is an error code of the protocol.
    const shown: readonly string[] = ERROR_CODES;
    expect(OPERATIONAL_ALERT_CODES.filter((code) => shown.includes(code))).toEqual([]);
  });

  it('J3-S0, J3-S1 — a code in the contract is not an alert: every one of the twenty codes is now named by the production source of a service', () => {
    // Every code of the contract is looked for, quoted, in the production sources of the four
    // services (test files excluded). A code nobody mentions cannot be raised: the alert exists
    // on paper only. J3-S0 found two such codes (ROUND_LEFT_OPEN, STREAM_ENTRY_REJECTED); J3-M1
    // raises both, and the gateway raises the twentieth: the list is empty, and must stay so.
    const servicesDirectory = fileURLToPath(new URL('../../../services/', import.meta.url));
    const files = readdirSync(servicesDirectory, { recursive: true, encoding: 'utf8' }).filter(
      (file) => /[\\/]src[\\/]/.test(file) && file.endsWith('.ts') && !/\.test\.ts$|[\\/]testing[\\/]/.test(file),
    );
    const sources = files.map((file) => ({ file, text: readFileSync(join(servicesDirectory, file), 'utf8') }));
    expect(sources.length).toBeGreaterThan(40);
    const neverRaised = OPERATIONAL_ALERT_CODES.filter((code) => !sources.some((source) => source.text.includes(`'${code}'`)));
    expect([...neverRaised].sort()).toEqual([]);
    // Stronger than "mentioned" for the three codes that changed state: each is the `code` of
    // an alert RAISED (a call, not a comment or a type), and by the service that owns the fact.
    const raisers = (code: string): string[] =>
      sources.filter((source) => new RegExp(`code: '${code}'`).test(source.text)).map((source) => source.file.split(/[\\/]/)[0] ?? '');
    expect([...new Set(raisers('ROUND_LEFT_OPEN'))]).toEqual(['bets']);
    expect([...new Set(raisers('STREAM_ENTRY_REJECTED'))]).toContain('bets');
    expect([...new Set(raisers('SIMULATED_TOKEN_PRESENTED'))]).toEqual(['gateway']);
  });

  it('J3-S1 — FACT: the only raiser of SIMULATED_TOKEN_PRESENTED cannot run today (the gateway refuses to start in real mode, D-097 point 7); the bets service and the wallet never see a session token', () => {
    // Not a defect: it is the lock of point 7. But the alert is, today, raised by no RUNNING
    // process; it will be the day a real verifier exists. This test changes state that day.
    const gatewayMain = readFileSync(fileURLToPath(new URL('../../../services/gateway/src/session-verifier.ts', import.meta.url)), 'utf8');
    expect(gatewayMain).toMatch(/input\.mode === 'real'[\s\S]{0,120}REAL_SESSION_VERIFIER_MISSING/);
  });
});

/**
 * J1-CS1 — gaps of docs/TEST-REPORT.md that were answered by a decision in J1-A3 and that no
 * schema can prove. They stay listed here, by number, until a test of a running service
 * closes them.
 */
describe('gaps decided on paper, to be proven on running services', () => {
  it.todo('EC-12 — still open: no decision R-10 on the event that fixes the public salt, nor on the dated proof that the first fingerprint was published before it');
  // DONE by execution (J2-S1): tests/src/integration/event-order.integration.test.ts.
  // Was the todo: "EC-22 — J2-S1: the bets service of J2-M4 applies the engine events by `seq` (O-1 to O-9), replicas included; the model of event-order.test.ts is repla…"
  it.todo('EC-27 — J2-Y1 then J3-S1: a player who stayed connected and missed bet.cashed learns the result of its bet without reconnecting; after a reconnection, previousRoundBets is fed by playerState');
  it.todo('EC-30 — J2-S1: a cashout decision that fails one of the five cross-checks of D-060 moves no money and raises ENGINE_DECISION_REJECTED; J3-S2: a foreign write in a stream and an unauthenticated call to the internal API are refused');
  // DONE by execution (J2-S1): tests/src/integration/wallet-faults.integration.test.ts (credit refused for good); who pays is still Q-20/Q-23.
  // Was the todo: "EC-39 — J2-S1: a credit refused for good is not replayed, its wallet_tx row says so, WALLET_MOVEMENT_REFUSED is raised; who pays the player is questio…"
  // DONE by execution (J2-S1): tests/src/integration/idempotency.integration.test.ts (cap of a round under concurrency).
  // Was the todo: "EC-40 — J2-S1: N simultaneous bets at the edge of maxRoundExposure, on several replicas: the total never exceeds the cap (D-061)"
  it.todo('EC-41 (5) — SPEC §7 still describes a `rounds` table without the draw parameters, the voiding marker, the reason and the chain index (J2-M1 for the table; the reference in SPEC is question Q-18)');
});
