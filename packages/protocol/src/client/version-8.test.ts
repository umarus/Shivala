import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { TEST_OPERATOR_GAME_CONFIGS, toOperatorPublicConfig } from '../shared/config-scopes.js';
import { RESERVED_MULTI_OPERATOR_ERROR_CODES } from '../shared/error-codes.js';
import { DISPLAY_NAME_FALLBACK } from '../internal/multi-operator/sessions.js';
import { CLIENT_MESSAGE_TYPES as V7_CLIENT_TYPES, SERVER_MESSAGE_TYPES as V7_SERVER_TYPES } from './catalog.js';
import { PROTOCOL_VERSION as V7 } from './common.js';
import { protocolV8 } from './index.js';
import { parseClientMessage as parseClientV7, parseServerMessage as parseServerV7 } from './parse.js';

/**
 * Version 8 of the protocol (J6-Y1, D-111, D-114): the multi-operator platform. Version 7 stays
 * the root of the package until the game client moves (J6-I7); version 8 is `protocolV8`.
 */

const {
  CLIENT_MESSAGE_CATALOG,
  CLIENT_MESSAGE_EXAMPLES,
  GAME_STATE_EXAMPLES,
  PROTOCOL_VERSION,
  SERVER_MESSAGE_CATALOG,
  SERVER_MESSAGE_EXAMPLES,
  SESSION_OPEN_WITH_TOKEN_EXAMPLE,
  STATE_SYNC_XOF_SUSPENDED_EXAMPLE,
  gameStateAllowsBets,
  parseClientMessage,
  parseServerMessage,
  sessionOpenMessageSchema,
  stateSyncMessageSchema,
} = protocolV8;

const serverOk = (message: unknown): boolean => parseServerMessage(message).ok;
const clientOk = (message: unknown): boolean => parseClientMessage(message).ok;
const sync = SERVER_MESSAGE_EXAMPLES['state.sync'];
const open = CLIENT_MESSAGE_EXAMPLES['session.open'];

describe('protocol version 8: numbers and coexistence', () => {
  it('is version 8; the root of the package is still version 7 (the game client speaks it until J6-I7)', () => {
    expect(PROTOCOL_VERSION).toBe(8);
    expect(V7).toBe(7);
    expect(sync.protocolVersion).toBe(8);
    expect(open.protocolVersion).toBe(8);
  });

  it('has the messages of version 7 plus game.state, and says which ones changed', () => {
    expect(CLIENT_MESSAGE_CATALOG.map((descriptor) => descriptor.type)).toEqual(V7_CLIENT_TYPES);
    expect(SERVER_MESSAGE_CATALOG.map((descriptor) => descriptor.type)).toEqual([...V7_SERVER_TYPES, 'game.state']);
    expect(CLIENT_MESSAGE_CATALOG.filter((descriptor) => descriptor.changedIn8).map((descriptor) => descriptor.type)).toEqual(['bet.place', 'session.open']);
    expect(SERVER_MESSAGE_CATALOG.filter((descriptor) => descriptor.changedIn8).map((descriptor) => descriptor.type).sort()).toEqual(
      ['bet.rejected', 'error', 'feed.bet', 'feed.cashout', 'game.state', 'round.betting', 'state.sync'].sort(),
    );
  });

  it('every example is a valid version 8 message, as a value and as a frame', () => {
    const server = [...Object.values(SERVER_MESSAGE_EXAMPLES), ...Object.values(GAME_STATE_EXAMPLES), STATE_SYNC_XOF_SUSPENDED_EXAMPLE];
    for (const example of server) {
      expect(parseServerMessage(example), example.type).toEqual({ ok: true, value: example });
      expect(parseServerMessage(JSON.stringify(example)), example.type).toEqual({ ok: true, value: example });
    }
    for (const example of [...Object.values(CLIENT_MESSAGE_EXAMPLES), SESSION_OPEN_WITH_TOKEN_EXAMPLE]) {
      expect(parseClientMessage(example), example.type).toEqual({ ok: true, value: example });
    }
  });

  it('a changed message of version 8 is not a valid version 7 message, and the other way round', () => {
    for (const type of ['round.betting', 'feed.bet', 'feed.cashout', 'state.sync'] as const) {
      expect(parseServerV7(SERVER_MESSAGE_EXAMPLES[type]).ok, type).toBe(false);
    }
    expect(parseClientV7(open).ok).toBe(false);
    expect(clientOk({ type: 'session.open', protocolVersion: 7, token: 'opaque-session-token-issued-by-bet360' })).toBe(false);
  });
});

describe('session.open (version 8): the operator and one credential', () => {
  it('is exactly { type, protocolVersion, operatorId, credential }; no player, no request identifier', () => {
    expect(Object.keys(sessionOpenMessageSchema.entries).sort()).toEqual(['credential', 'operatorId', 'protocolVersion', 'type']);
    for (const key of ['operatorId', 'credential', 'protocolVersion'] as const) {
      const { [key]: _removed, ...rest } = open;
      expect(clientOk(rest), key).toBe(false);
    }
    for (const extra of ['playerId', 'requestId', 'token', 'ticket', 'currency']) expect(clientOk({ ...open, [extra]: 'x' }), extra).toBe(false);
  });

  it('a TICKET credential is 43 base64url characters, a TOKEN credential an opaque text; nothing else', () => {
    expect(clientOk(SESSION_OPEN_WITH_TOKEN_EXAMPLE)).toBe(true);
    for (const ticket of ['', 'short', `${'a'.repeat(42)}=`, 'a'.repeat(44), `${'a'.repeat(42)}/`]) {
      expect(clientOk({ ...open, credential: { kind: 'TICKET', ticket } }), ticket).toBe(false);
    }
    expect(clientOk({ ...open, credential: { kind: 'TOKEN', token: '' } })).toBe(false);
    expect(clientOk({ ...open, credential: { kind: 'TICKET', token: 'x'.repeat(20) } })).toBe(false);
    expect(clientOk({ ...open, credential: { kind: 'TICKET', ticket: open.credential.ticket, token: 'x' } })).toBe(false);
    expect(clientOk({ ...open, credential: { kind: 'PASSWORD', password: 'x' } })).toBe(false);
  });

  it('the operator is an operator identifier: lower case, no separator that could prefix another name', () => {
    for (const operatorId of ['Demo-EUR', 'demo:eur', 'demo/eur', '-demo', '']) expect(clientOk({ ...open, operatorId }), operatorId).toBe(false);
  });
});

describe('money in version 8: integers of minor units, the currency where amounts of several operators meet', () => {
  it('bet.place takes 1234 (12,34 €) and refuses a decimal, a zero, a text', () => {
    const place = CLIENT_MESSAGE_EXAMPLES['bet.place'];
    expect(place.amount).toBe(1_234);
    for (const amount of [12.34, 0, -1, '1234', Number.MAX_SAFE_INTEGER + 1]) expect(clientOk({ ...place, amount }), String(amount)).toBe(false);
  });

  it('feed.bet and feed.cashout carry the currency of their amounts and no operator', () => {
    for (const type of ['feed.bet', 'feed.cashout'] as const) {
      const example = SERVER_MESSAGE_EXAMPLES[type];
      const { currency: _currency, ...withoutCurrency } = example;
      expect(serverOk(withoutCurrency), type).toBe(false);
      expect(serverOk({ ...example, currency: 'XAF' }), type).toBe(false);
      expect(serverOk({ ...example, operatorId: 'demo-eur' }), type).toBe(false);
      expect(serverOk({ ...example, amount: 12.5 }), type).toBe(false);
    }
  });

  it('state.sync carries the currency of the session, its exponent and the limits of the OPERATOR in that currency', () => {
    expect(sync.currency).toBe('EUR');
    expect(sync.currencyExponent).toBe(2);
    expect(sync.operatorConfig).toEqual(toOperatorPublicConfig(TEST_OPERATOR_GAME_CONFIGS['demo-eur']));
    expect(serverOk({ ...sync, currencyExponent: 0 })).toBe(false);
    expect(serverOk({ ...sync, operatorConfig: toOperatorPublicConfig(TEST_OPERATOR_GAME_CONFIGS['demo-xof']) })).toBe(false);
    expect(serverOk({ ...sync, operatorConfig: { ...sync.operatorConfig, maxRoundExposure: 1 } })).toBe(false);
    for (const key of ['currency', 'currencyExponent', 'operatorConfig', 'gameState'] as const) {
      const { [key]: _removed, ...rest } = sync;
      expect(serverOk(rest), key).toBe(false);
    }
    expect(STATE_SYNC_XOF_SUSPENDED_EXAMPLE.currencyExponent).toBe(0);
  });

  it('state.sync tells the player his own pseudo (D-124): optional until J6-A2, never empty, never padded, no control character', () => {
    expect(sync.displayName).toBe('Jane D.');
    expect(serverOk({ ...sync, displayName: DISPLAY_NAME_FALLBACK })).toBe(true);
    const { displayName: _removed, ...without } = sync;
    expect(serverOk(without)).toBe(true);
    for (const name of ['', ' Jane', 'Jane\u0007', 'x'.repeat(1_000)]) expect(serverOk({ ...sync, displayName: name }), JSON.stringify(name)).toBe(false);
  });

  it('the publicConfig of a round is the ROOM one: a limit in it is refused', () => {
    const betting = SERVER_MESSAGE_EXAMPLES['round.betting'];
    expect(Object.keys(betting.publicConfig)).toEqual(['growthRatePerMs']);
    expect(serverOk({ ...betting, publicConfig: { ...betting.publicConfig, maxBet: 15_000 } })).toBe(false);
    expect(serverOk({ ...sync, round: { ...sync.round, publicConfig: { ...sync.round.publicConfig, minBet: 10 } } })).toBe(false);
  });

  it('keeps every rule of version 7 on the bets of state.sync (EC-38, D-054)', () => {
    const [bet] = sync.bets;
    expect(serverOk({ ...sync, bets: [{ ...bet, status: 'LOST' }] })).toBe(false);
    expect(serverOk({ ...sync, bets: [bet, bet] })).toBe(false);
    expect(serverOk({ ...sync, round: null })).toBe(false);
    expect(v.safeParse(stateSyncMessageSchema, { ...sync, previousRoundBets: [bet] }).success).toBe(false);
  });
});

describe('the state of the game (D-107) and the codes of the platform', () => {
  it('game.state has three scopes, each with its own states, and never the reason typed by the staff', () => {
    expect(GAME_STATE_EXAMPLES.ROOM.scope).toBe('ROOM');
    expect(serverOk({ ...GAME_STATE_EXAMPLES.OPERATOR, state: 'PAUSED' })).toBe(false);
    expect(serverOk({ ...GAME_STATE_EXAMPLES.ROOM, state: 'SUSPENDED' })).toBe(false);
    expect(serverOk({ ...GAME_STATE_EXAMPLES.PLAYER, state: 'SUSPENDED' })).toBe(false);
    for (const extra of ['reason', 'changedBy', 'operatorId', 'playerId']) expect(serverOk({ ...GAME_STATE_EXAMPLES.OPERATOR, [extra]: 'x' }), extra).toBe(false);
  });

  it('GAME_SUSPENDED and PLAYER_EXCLUDED are codes of version 8 only (they join ERROR_CODES with J6-I7)', () => {
    for (const code of RESERVED_MULTI_OPERATOR_ERROR_CODES) {
      expect(serverOk({ type: 'error', code, requestId: null }), code).toBe(true);
      expect(serverOk({ ...SERVER_MESSAGE_EXAMPLES['bet.rejected'], code }), code).toBe(true);
      expect(parseServerV7({ type: 'error', code, requestId: null }).ok, code).toBe(false);
    }
    expect(serverOk({ type: 'error', code: 'SOMETHING_ELSE', requestId: null })).toBe(false);
  });

  it('a bet may be accepted only when the room is not paused, the operator active and the player active', () => {
    expect(gameStateAllowsBets({ room: 'OPEN', operator: 'ACTIVE', player: 'ACTIVE' })).toBe(true);
    expect(gameStateAllowsBets({ room: 'PAUSE_REQUESTED', operator: 'ACTIVE', player: 'ACTIVE' })).toBe(true);
    expect(gameStateAllowsBets({ room: 'PAUSED', operator: 'ACTIVE', player: 'ACTIVE' })).toBe(false);
    expect(gameStateAllowsBets({ room: 'OPEN', operator: 'SUSPENDED', player: 'ACTIVE' })).toBe(false);
    expect(gameStateAllowsBets({ room: 'OPEN', operator: 'ACTIVE', player: 'EXCLUDED' })).toBe(false);
  });
});

describe('secrecy in version 8 (SPEC §3)', () => {
  const keysOf = (schema: v.GenericSchema): string[] => {
    const record = schema as unknown as { entries?: Record<string, unknown>; options?: v.GenericSchema[]; pipe?: v.GenericSchema[] };
    if (record.options !== undefined) return record.options.flatMap(keysOf);
    if (record.entries !== undefined) return Object.keys(record.entries);
    return record.pipe?.[0] === undefined ? [] : keysOf(record.pipe[0]);
  };

  it('no message that can be sent before the crash has a field for the crash point or the seed', () => {
    for (const descriptor of SERVER_MESSAGE_CATALOG.filter((candidate) => !candidate.mayCarryOutcome)) {
      expect(keysOf(descriptor.schema).filter((key) => /crash|seed$/i.test(key)), descriptor.type).toEqual([]);
    }
    for (const state of ['BETTING', 'RUNNING'] as const) {
      const schema = protocolV8.syncRoundSchema.options.find((option) => option.entries.state.literal === state);
      expect(Object.keys(schema?.entries ?? {}).filter((key) => /crash|^seed$/i.test(key)), state).toEqual([]);
    }
  });
});
