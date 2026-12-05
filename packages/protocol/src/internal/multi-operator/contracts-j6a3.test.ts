import { createHmac } from 'node:crypto';

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { GAME_STATE_EXAMPLES, SERVER_MESSAGE_EXAMPLES as V8 } from '../../client/v8/examples.js';
import { stateSyncMessageSchema } from '../../client/v8/messages.js';
import { INTERNAL_AUTH_SIGNATURE_PATTERN, INTERNAL_AUTH_SIGNATURE_PREFIX } from '../internal-auth.js';
import {
  BACKOFFICE_REDIS_PREFIX,
  BETS_API_ADDITION_EXAMPLES,
  BETS_API_EXAMPLES,
  BETS_INTERNAL_API,
  BETS_INTERNAL_API_ADDITIONS,
  BETS_OPS_API,
  BETS_OPS_API_ADDITIONS,
  DISPLAY_NAME_FALLBACK,
  GAME_STATE_BROADCAST_EXAMPLES,
  GAME_STATE_PUBLICATION,
  GATEWAY_PRESENCE_KEY_PREFIX,
  LAUNCH_EXAMPLES,
  LAUNCH_TICKET_KEY_PREFIX,
  LAUNCH_WITH_EMBED_ORIGIN_EXAMPLES,
  OPERATOR_AUTH_SIGNATURE_PATTERN,
  OPERATOR_AUTH_SIGNATURE_PREFIX,
  OPS_API_ADDITION_EXAMPLES,
  PLATFORM_REDIS_RIGHTS,
  ROOM_ENGINE_BROADCAST_EXAMPLES,
  ROOM_ENGINE_MESSAGE_TYPES,
  ROOM_REDIS_PREFIX,
  backofficeReplayKey,
  backofficeTotpUsedKey,
  buildOperatorSigningText,
  drawParameterScheduleResponseSchema,
  drawParameterScheduleResponseSchemaV2,
  gameStateBroadcastSchema,
  gatewayPresenceKey,
  initializeOperatorConfigRequestSchema,
  initializeOperatorConfigResponseSchema,
  launchRequestSchema,
  launchResponseSchema,
  launchTicketKey,
  launchUrlKeepsTicketInFragment,
  playerBalanceRequestSchema,
  playerBalanceResponseSchema,
  playerStateRequestSchemaV2,
  playerStateResponseSchema,
  playerStateResponseSchemaV2,
  roomEngineBroadcastSchema,
  roomEngineMessageSchema,
  testOperatorWalletRequestSchema,
  testOperatorWalletResponseSchema,
} from './index.js';

const issues = (schema: v.GenericSchema, value: unknown): string[] =>
  v.safeParse(schema, value).issues?.map((issue) => `${v.getDotPath(issue) ?? ''}: ${issue.message}`) ?? [];
const accepts = (schema: v.GenericSchema, value: unknown): boolean => v.safeParse(schema, value).success;

describe('J6-A3 — playerState v2 (request of Yao, J6-Y1 point 1; D-122)', () => {
  const example = BETS_API_ADDITION_EXAMPLES.playerStateV2;

  it('is served next to v1, which does not change, under a route of its own', () => {
    expect(BETS_INTERNAL_API_ADDITIONS.playerStateV2).toEqual({ method: 'POST', path: '/internal/v2/players/state-v2' });
    expect(Object.keys(BETS_INTERNAL_API)).toHaveLength(6);
    const paths = [...Object.values(BETS_INTERNAL_API), ...Object.values(BETS_INTERNAL_API_ADDITIONS)].map((route) => route.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(issues(playerStateRequestSchemaV2, example.request)).toEqual([]);
    // v1 is untouched: its example still passes, and v1 refuses the fields of v2 (strict).
    expect(issues(playerStateResponseSchema, BETS_API_EXAMPLES.playerState.response)).toEqual([]);
    expect(accepts(playerStateResponseSchema, example.response)).toBe(false);
  });

  it('carries the limits of the operator and the three levels of the state of the game, exactly as state.sync of version 8 wants them', () => {
    expect(issues(playerStateResponseSchemaV2, example.response)).toEqual([]);
    const stateSync = V8['state.sync'];
    // The gateway copies both objects into state.sync as they are.
    expect(issues(stateSyncMessageSchema, { ...stateSync, currency: 'EUR', currencyExponent: 2, operatorConfig: example.response.operatorConfig, gameState: example.response.gameState })).toEqual([]);
  });

  it('refuses limits in another currency, a reason or an author in the state, and keeps every rule of v1', () => {
    const { response } = example;
    expect(accepts(playerStateResponseSchemaV2, { ...response, operatorConfig: { ...response.operatorConfig, currency: 'XOF' } })).toBe(false);
    expect(accepts(playerStateResponseSchemaV2, { ...response, gameState: { ...response.gameState, reason: 'x' } })).toBe(false);
    expect(accepts(playerStateResponseSchemaV2, { ...response, gameState: { ...response.gameState, player: 'BLOCKED' } })).toBe(false);
    expect(accepts(playerStateResponseSchemaV2, { ...response, bets: [{ ...response.bets[0], currency: 'XOF' }] })).toBe(false);
    expect(accepts(playerStateResponseSchemaV2, { ...response, operatorConfig: { ...response.operatorConfig, minBet: response.operatorConfig.maxBet + 1 } })).toBe(false);
    const { roomId: _roomId, ...withoutRoom } = response;
    expect(accepts(playerStateResponseSchemaV2, withoutRoom)).toBe(false);
  });
});

describe('J6-A3 — drawParameterSchedule v2 (request of Mariam, J6-M3 point 3; D-122)', () => {
  const { request, response } = BETS_API_ADDITION_EXAMPLES.drawParameterScheduleV2;

  it('is served next to v1; each change names its scope, the limits are in minor units of the operator', () => {
    expect(BETS_INTERNAL_API_ADDITIONS.drawParameterScheduleV2.path).toBe('/internal/v2/config/draw-parameters-v2');
    expect(issues(drawParameterScheduleResponseSchemaV2, response)).toEqual([]);
    expect(request).toEqual({ operatorId: 'demo-eur' });
    expect(accepts(drawParameterScheduleResponseSchema, response)).toBe(false);
  });

  it('a draw parameter is the room\'s and a limit the operator\'s, never the other way round', () => {
    const [roomChange, operatorChange] = response.changes;
    expect(accepts(drawParameterScheduleResponseSchemaV2, { ...response, changes: [{ ...roomChange, scope: 'OPERATOR' }] })).toBe(false);
    expect(accepts(drawParameterScheduleResponseSchemaV2, { ...response, changes: [{ ...operatorChange, scope: 'ROOM' }] })).toBe(false);
    expect(accepts(drawParameterScheduleResponseSchemaV2, { ...response, changes: [{ ...operatorChange, value: 12.5 }] })).toBe(false);
  });

  it('keeps the notice and the content rules: 24 hours, one change per instant, value in force = latest change in force, at most four pending per key', () => {
    const base = response.changes[1];
    if (base === undefined) throw new Error('example: the change of maxBet');
    expect(accepts(drawParameterScheduleResponseSchemaV2, { ...response, changes: [{ ...base, effectiveAtMs: base.announcedAtMs + 86_399_999 }] })).toBe(false);
    expect(accepts(drawParameterScheduleResponseSchemaV2, { ...response, changes: [base, base] })).toBe(false);
    const inForce = { ...base, announcedAtMs: response.asOfMs - 200_000_000, effectiveAtMs: response.asOfMs - 100_000_000 };
    expect(accepts(drawParameterScheduleResponseSchemaV2, { ...response, changes: [inForce] })).toBe(false);
    expect(accepts(drawParameterScheduleResponseSchemaV2, { ...response, changes: [{ ...inForce, value: response.currentLimits.maxBet }] })).toBe(true);
    const pending = (n: number) => ({ ...base, effectiveAtMs: base.effectiveAtMs + n });
    expect(accepts(drawParameterScheduleResponseSchemaV2, { ...response, changes: [0, 1, 2, 3].map(pending) })).toBe(true);
    expect(accepts(drawParameterScheduleResponseSchemaV2, { ...response, changes: [0, 1, 2, 3, 4].map(pending) })).toBe(false);
    expect(accepts(drawParameterScheduleResponseSchemaV2, { ...response, currentLimits: { ...response.currentLimits, maxBet: response.currentLimits.maxPayoutPerBet + 1 } })).toBe(false);
  });
});

describe('J6-A3 — what the engine of a room publishes, and game.state (requests of Koffi, J6-K1 points 1 and 2, and of Yao, J6-Y1 point 4; D-121)', () => {
  it('round.betting of a room carries the room\'s public configuration only', () => {
    expect(issues(roomEngineBroadcastSchema, ROOM_ENGINE_BROADCAST_EXAMPLES.roundBetting)).toEqual([]);
    const betting = ROOM_ENGINE_BROADCAST_EXAMPLES.roundBetting.message;
    expect(Object.keys(betting.publicConfig)).toEqual(['growthRatePerMs']);
    expect(accepts(roomEngineMessageSchema, { ...betting, publicConfig: { ...betting.publicConfig, maxBet: 100 } })).toBe(false);
  });

  it('the change of state of the room is game.state of scope ROOM, to the whole room; the engine publishes no other scope', () => {
    for (const example of [ROOM_ENGINE_BROADCAST_EXAMPLES.roomPauseRequested, ROOM_ENGINE_BROADCAST_EXAMPLES.roomPaused]) expect(issues(roomEngineBroadcastSchema, example)).toEqual([]);
    expect(accepts(roomEngineMessageSchema, GAME_STATE_EXAMPLES.OPERATOR)).toBe(false);
    expect(accepts(roomEngineMessageSchema, GAME_STATE_EXAMPLES.PLAYER)).toBe(false);
    expect(accepts(roomEngineBroadcastSchema, { ...ROOM_ENGINE_BROADCAST_EXAMPLES.roomPaused, audience: { kind: 'OPERATOR', operatorId: 'demo-xof' } })).toBe(false);
    // Nothing of an operator nor of the staff in it.
    expect(accepts(roomEngineMessageSchema, { ...ROOM_ENGINE_BROADCAST_EXAMPLES.roomPaused.message, requestedBy: 'u-1' })).toBe(false);
  });

  it('the engine publishes the messages of the list, bet.cashout_rejected to one player only', () => {
    expect([...ROOM_ENGINE_MESSAGE_TYPES].sort()).toEqual(
      (roomEngineMessageSchema.options as readonly { entries: { type: { literal: string } } }[]).map((option) => option.entries.type.literal).sort(),
    );
    const rejected = V8['bet.cashout_rejected'];
    expect(accepts(roomEngineBroadcastSchema, { audience: { kind: 'PLAYER', operatorId: 'demo-eur', playerId: 'player-1001' }, message: rejected })).toBe(true);
    expect(accepts(roomEngineBroadcastSchema, { audience: { kind: 'ALL' }, message: rejected })).toBe(false);
    expect(accepts(roomEngineBroadcastSchema, { audience: { kind: 'ALL' }, message: V8['feed.bet'] })).toBe(false);
  });

  it('who publishes each scope, and to whom', () => {
    expect(GAME_STATE_PUBLICATION).toEqual({
      ROOM: { publisher: 'engine', audience: 'ALL' },
      OPERATOR: { publisher: 'backoffice', audience: 'OPERATOR' },
      PLAYER: { publisher: 'backoffice', audience: 'PLAYER' },
    });
    for (const example of Object.values(GAME_STATE_BROADCAST_EXAMPLES)) expect(issues(gameStateBroadcastSchema, example)).toEqual([]);
    expect(accepts(gameStateBroadcastSchema, { ...GAME_STATE_BROADCAST_EXAMPLES.operatorSuspended, audience: { kind: 'ALL' } })).toBe(false);
    expect(accepts(gameStateBroadcastSchema, { audience: { kind: 'OPERATOR', operatorId: 'demo-eur' }, message: GAME_STATE_EXAMPLES.PLAYER })).toBe(false);
  });
});

describe('J6-A3 — launch (requests of Yao, J6-Y1 point 3, and of Inès, J6-I7 point 2; D-123)', () => {
  it('the ticket is in the fragment of the launch URL, never in its query; the example of J6-A1 is corrected', () => {
    expect(issues(launchResponseSchema, LAUNCH_EXAMPLES.launched)).toEqual([]);
    expect(LAUNCH_EXAMPLES.launched.launchUrl).toContain('#ticket=');
    const ticket = 'Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0Z2FyYnk';
    expect(launchUrlKeepsTicketInFragment(`https://jeu.example/play?operator=demo-eur&ticket=${ticket}`)).toBe(false);
    expect(launchUrlKeepsTicketInFragment(`https://jeu.example/play?operator=demo-eur&ticket=${ticket}#ticket=${ticket}`)).toBe(false);
    expect(launchUrlKeepsTicketInFragment(`https://jeu.example/play?operator=demo-eur#other=1`)).toBe(false);
    expect(launchUrlKeepsTicketInFragment(LAUNCH_EXAMPLES.launched.launchUrl)).toBe(true);
    // The schema refuses a ticket in the query; a fragment without a real ticket stays possible (doubles of the launcher).
    expect(accepts(launchResponseSchema, { ...LAUNCH_EXAMPLES.launched, launchUrl: `https://jeu.example/play?operator=demo-eur&ticket=${ticket}` })).toBe(false);
    expect(accepts(launchResponseSchema, { ...LAUNCH_EXAMPLES.launched, launchUrl: `https://jeu.example/play?ticket=${ticket}#ticket=${ticket}` })).toBe(false);
    expect(accepts(launchResponseSchema, { ...LAUNCH_EXAMPLES.launched, launchUrl: 'https://game.example/play?operator=demo-eur#t' })).toBe(true);
  });

  it('http is admitted on the loopback only (development page of Vite)', () => {
    expect(issues(launchResponseSchema, LAUNCH_WITH_EMBED_ORIGIN_EXAMPLES.development)).toEqual([]);
    const url = (base: string) => ({ ...LAUNCH_EXAMPLES.launched, launchUrl: `${base}?operator=demo-xof#ticket=${'a'.repeat(43)}` });
    for (const base of ['http://localhost:5273/', 'http://[::1]:5273/', 'http://127.0.0.1/']) expect(accepts(launchResponseSchema, url(base)), base).toBe(true);
    for (const base of ['http://jeu.example/', 'http://127.0.0.2:5273/', 'http://localhost.evil.example/', 'ftp://127.0.0.1/']) expect(accepts(launchResponseSchema, url(base)), base).toBe(false);
    expect(accepts(launchRequestSchema, { ...LAUNCH_EXAMPLES.request, returnUrl: 'http://127.0.0.1:5273/lobby' })).toBe(true);
    expect(accepts(launchRequestSchema, { ...LAUNCH_EXAMPLES.request, returnUrl: 'http://operateur.example/lobby' })).toBe(false);
  });

  it('the origin of the operator\'s page is optional, an origin only, and travels in the query of the launch URL', () => {
    expect(issues(launchRequestSchema, LAUNCH_EXAMPLES.request)).toEqual([]);
    expect(issues(launchRequestSchema, LAUNCH_WITH_EMBED_ORIGIN_EXAMPLES.request)).toEqual([]);
    expect(issues(launchResponseSchema, LAUNCH_WITH_EMBED_ORIGIN_EXAMPLES.launched)).toEqual([]);
    for (const origin of ['https://operateur.example/', 'https://operateur.example/lobby', 'http://operateur.example', '*', 'null']) {
      expect(accepts(launchRequestSchema, { ...LAUNCH_EXAMPLES.request, embedOrigin: origin }), origin).toBe(false);
    }
    expect(new URL(LAUNCH_WITH_EMBED_ORIGIN_EXAMPLES.launched.launchUrl).searchParams.get('embedOrigin')).toBe('https://operateur.example');
  });

  it('the signature of an operator is v1= and 64 hex characters, like the internal calls (Mariam, J6-M1 point 3)', () => {
    expect(OPERATOR_AUTH_SIGNATURE_PREFIX).toBe(INTERNAL_AUTH_SIGNATURE_PREFIX);
    expect(OPERATOR_AUTH_SIGNATURE_PATTERN.source).toBe(INTERNAL_AUTH_SIGNATURE_PATTERN.source);
    const text = buildOperatorSigningText({ keyId: 'launch-eur', timestampMs: 1_795_000_000_000, nonce: 'n'.repeat(22), method: 'POST', target: '/operator/v1/launch', bodySha256Hex: '0'.repeat(64) });
    const signature = `${OPERATOR_AUTH_SIGNATURE_PREFIX}${createHmac('sha256', 'secret').update(text).digest('hex')}`;
    expect(OPERATOR_AUTH_SIGNATURE_PATTERN.test(signature)).toBe(true);
    expect(OPERATOR_AUTH_SIGNATURE_PATTERN.test(signature.slice(3))).toBe(false);
  });

  it('a player whose operator gives no pseudo is shown under a neutral name, never his identifier (D-124)', () => {
    expect(DISPLAY_NAME_FALLBACK).toBe('Joueur');
  });
});

describe('J6-A3 — Redis names of the platform (requests of Yao, J6-Y1 point 2 and J6-Y2 point 5; D-125)', () => {
  it('are the names the services already use, outside the rooms, one writer per family', () => {
    expect(LAUNCH_TICKET_KEY_PREFIX).toBe('shivala:launch-ticket:');
    expect(GATEWAY_PRESENCE_KEY_PREFIX).toBe('shivala:gateway:presence:');
    expect(BACKOFFICE_REDIS_PREFIX).toBe('shivala:backoffice:');
    expect(launchTicketKey('ab'.repeat(32))).toBe(`shivala:launch-ticket:${'ab'.repeat(32)}`);
    expect(gatewayPresenceKey('gateway-1')).toBe('shivala:gateway:presence:gateway-1');
    expect(backofficeReplayKey('u-admin-0001', 'c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70')).toBe('shivala:backoffice:request:u-admin-0001:c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70');
    expect(backofficeTotpUsedKey('u-admin-0001', 59_833_333)).toBe('shivala:backoffice:totp:u-admin-0001:59833333');
    for (const rights of Object.values(PLATFORM_REDIS_RIGHTS)) {
      expect(rights.writers).toHaveLength(1);
      expect(rights.pattern.startsWith(ROOM_REDIS_PREFIX)).toBe(false);
      expect(rights.ttlMs).toBeGreaterThan(0);
    }
  });

  it('a key never holds a ticket in clear, nor a name that says token, secret or seed; a malformed part throws', () => {
    expect(() => launchTicketKey('Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0Z2FyYnk')).toThrow(RangeError);
    expect(() => gatewayPresenceKey('a:b')).toThrow(RangeError);
    expect(() => backofficeReplayKey('u:1', 'c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70')).toThrow(RangeError);
    expect(() => backofficeTotpUsedKey('u-1', -1)).toThrow(RangeError);
    for (const rights of Object.values(PLATFORM_REDIS_RIGHTS)) expect(/seed|secret|crash|hmac|salt|token/i.test(rights.pattern)).toBe(false);
  });
});

describe('J6-A3 — operation routes of the bets service for the back-office (requests of Yao, J6-Y2 points 2 and 4; D-126)', () => {
  it('are apart from BETS_OPS_API, under /ops/v2, and their examples pass', () => {
    expect(Object.keys(BETS_OPS_API)).toHaveLength(4);
    const paths = [...Object.values(BETS_OPS_API), ...Object.values(BETS_OPS_API_ADDITIONS)].map((route) => route.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const route of Object.values(BETS_OPS_API_ADDITIONS)) expect(route.path.startsWith('/ops/v2/')).toBe(true);
    const { initializeOperatorConfig, playerBalance, testOperatorWallet } = OPS_API_ADDITION_EXAMPLES;
    expect(issues(initializeOperatorConfigRequestSchema, initializeOperatorConfig.request)).toEqual([]);
    for (const answer of [initializeOperatorConfig.applied, initializeOperatorConfig.refused]) expect(issues(initializeOperatorConfigResponseSchema, answer)).toEqual([]);
    expect(issues(playerBalanceRequestSchema, playerBalance.request)).toEqual([]);
    for (const answer of [playerBalance.ok, playerBalance.unavailable]) expect(issues(playerBalanceResponseSchema, answer)).toEqual([]);
    expect(issues(testOperatorWalletRequestSchema, testOperatorWallet.request)).toEqual([]);
    for (const answer of [testOperatorWallet.ok, testOperatorWallet.failed]) expect(issues(testOperatorWalletResponseSchema, answer)).toEqual([]);
  });

  it('the first configuration of an operator carries its currency, and is approved by a second person', () => {
    const { request } = OPS_API_ADDITION_EXAMPLES.initializeOperatorConfig;
    expect(request.config.currency).toBe('EUR');
    expect(accepts(initializeOperatorConfigRequestSchema, { ...request, approvedBy: request.proposedBy })).toBe(false);
    expect(accepts(initializeOperatorConfigRequestSchema, { ...request, config: { ...request.config, maxBet: request.config.maxPayoutPerBet + 1 } })).toBe(false);
    expect(accepts(initializeOperatorConfigRequestSchema, { ...request, config: { ...request.config, currency: 'XAF' } })).toBe(false);
  });

  it('a wallet test fails with a reason and succeeds without; a balance is in minor units, never a decimal', () => {
    const { ok } = OPS_API_ADDITION_EXAMPLES.testOperatorWallet;
    expect(accepts(testOperatorWalletResponseSchema, { ...ok, failure: 'UNREACHABLE' })).toBe(false);
    expect(accepts(testOperatorWalletResponseSchema, { ...ok, ok: false })).toBe(false);
    expect(accepts(playerBalanceResponseSchema, { ...OPS_API_ADDITION_EXAMPLES.playerBalance.ok, balance: 12.34 })).toBe(false);
  });
});
