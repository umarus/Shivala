import { TEST_OPERATOR_GAME_CONFIGS, TEST_ROOM_GAME_CONFIG, toRoomPublicConfig } from '../../shared/config-scopes.js';
import type { RoomGameConfigSnapshot } from '../../shared/config-scopes.js';
import { SERVER_MESSAGE_EXAMPLES as V8_SERVER_EXAMPLES } from '../../client/v8/examples.js';
import { DEFAULT_ROOM_ID } from '../../shared/operators.js';
import {
  BETS_EVENT_EXAMPLES as SINGLE_BETS_EVENTS,
  ENGINE_COMMAND_EXAMPLES as SINGLE_COMMANDS,
  ENGINE_EVENT_EXAMPLES as SINGLE_ENGINE_EVENTS,
  ROUND_SNAPSHOT_EXAMPLES as SINGLE_SNAPSHOTS,
  SESSION_HOLDER_EXAMPLE as SINGLE_HOLDER,
} from '../examples.js';
import type {
  CancelBetRequest,
  CancelBetResponse,
  DrawParameterScheduleRequest,
  DrawParameterScheduleResponse,
  PlaceBetRequest,
  PlaceBetResponse,
  PlayerStateRequest,
  PlayerStateResponse,
  RecentRoundsRequest,
  VoidedRoundsRequest,
} from './bets-api.js';
import type { DrawParameterScheduleRequestV2, DrawParameterScheduleResponseV2, PlayerStateRequestV2, PlayerStateResponseV2 } from './bets-api-v2.js';
import type { BroadcastAudience } from './broadcast.js';
import type { GameStateBroadcast, RoomEngineBroadcast } from './engine-broadcast.js';
import type { BetsEvent, EngineCommand, EngineEvent } from './events.js';
import type { OperatorPlayState, PlayerBlockState } from './game-state.js';
import type { LaunchRequest, LaunchResponse } from './launcher.js';
import type {
  ApplyConfigChangeRequest,
  ApplyConfigChangeResponse,
  InitializeOperatorConfigRequest,
  InitializeOperatorConfigResponse,
  OperatorMeasuresResponse,
  PlayerBalanceRequest,
  PlayerBalanceResponse,
  TestOperatorWalletRequest,
  TestOperatorWalletResponse,
} from './ops-api.js';
import type { RefusedCredit } from './refused-credit.js';
import type { RoomPlayState } from './rooms.js';
import type { PublicRoundSnapshot } from './round-snapshot.js';
import type { SessionHolder, VerifiedSession } from './sessions.js';

/**
 * One valid example per multi-operator contract. Fictitious values. The two demonstration
 * operators are `demo-xof` (XOF, no decimals) and `demo-eur` (EUR, amounts in cents), and the two
 * players have THE SAME identifier at their two operators, on purpose.
 */

export const DEMO_OPERATOR_IDS = ['demo-xof', 'demo-eur'] as const;

const ROOM = DEFAULT_ROOM_ID;
const XOF = 'demo-xof';
const EUR = 'demo-eur';
const PLAYER_ID = 'player-1001';
const T0 = 1_795_000_000_000;
const BET_ID = '3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11';
const BET_ID_EUR = '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d';
const ROUND_ID = 'r-000042';
const REQUEST_ID = 'c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70';
const USER_ID = 'u-ops-0007';

export const ROOM_CONFIG_SNAPSHOT_EXAMPLE = {
  roomId: ROOM,
  configVersion: 7,
  config: TEST_ROOM_GAME_CONFIG,
  chainWatermark: 41,
  publishedAtMs: T0 - 60_000,
} as const satisfies RoomGameConfigSnapshot;

const withRoom = <T extends object>(value: T) => ({ ...value, roomId: ROOM }) as const;

export const ENGINE_EVENT_EXAMPLES = {
  'engine.round_opened': { ...withRoom(SINGLE_ENGINE_EVENTS['engine.round_opened']), config: TEST_ROOM_GAME_CONFIG },
  'engine.bet_registered': withRoom(SINGLE_ENGINE_EVENTS['engine.bet_registered']),
  'engine.bet_refused': withRoom(SINGLE_ENGINE_EVENTS['engine.bet_refused']),
  'engine.bet_unregistered': withRoom(SINGLE_ENGINE_EVENTS['engine.bet_unregistered']),
  'engine.cancel_refused': withRoom(SINGLE_ENGINE_EVENTS['engine.cancel_refused']),
  'engine.round_started': withRoom(SINGLE_ENGINE_EVENTS['engine.round_started']),
  'engine.cashout_decided': { ...withRoom(SINGLE_ENGINE_EVENTS['engine.cashout_decided']), operatorId: EUR },
  'engine.round_crashed': withRoom(SINGLE_ENGINE_EVENTS['engine.round_crashed']),
  'engine.round_voided': withRoom(SINGLE_ENGINE_EVENTS['engine.round_voided']),
  'engine.round_settled': withRoom(SINGLE_ENGINE_EVENTS['engine.round_settled']),
} as const satisfies { [TType in EngineEvent['type']]: Extract<EngineEvent, { type: TType }> };

export const BETS_EVENT_EXAMPLES = {
  /** 12.34 EUR, forced cashout at the multiplier where 12.34 EUR reaches 7 500.00 EUR. */
  'bets.bet_placed': {
    ...withRoom(SINGLE_BETS_EVENTS['bets.bet_placed']),
    operatorId: EUR,
    currency: 'EUR',
    amount: 1_234,
    forcedCashoutCents: 60_778,
  },
  'bets.cancel_requested': { ...withRoom(SINGLE_BETS_EVENTS['bets.cancel_requested']), operatorId: EUR },
  'bets.round_closed': withRoom(SINGLE_BETS_EVENTS['bets.round_closed']),
  'bets.room_config_published': {
    type: 'bets.room_config_published',
    emittedAtMs: T0 - 60_000,
    roomId: ROOM,
    snapshot: ROOM_CONFIG_SNAPSHOT_EXAMPLE,
  },
} as const satisfies { [TType in BetsEvent['type']]: Extract<BetsEvent, { type: TType }> };

export const ENGINE_COMMAND_EXAMPLES = {
  'gateway.cashout_requested': { ...withRoom(SINGLE_COMMANDS['gateway.cashout_requested']), operatorId: XOF },
  'ops.room_pause_requested': {
    type: 'ops.room_pause_requested',
    requestId: '5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9',
    roomId: ROOM,
    requestedBy: USER_ID,
    reason: 'Maintenance du serveur de base de données',
    requestedAtMs: T0 + 30_000,
  },
  'ops.room_resume_requested': {
    type: 'ops.room_resume_requested',
    requestId: '6f7a8b9c-0d1e-4f2a-b3c4-d5e6f7a8b9c0',
    roomId: ROOM,
    requestedBy: USER_ID,
    reason: 'Maintenance terminée',
    requestedAtMs: T0 + 900_000,
  },
} as const satisfies { [TType in EngineCommand['type']]: Extract<EngineCommand, { type: TType }> };

export const ROUND_SNAPSHOT_EXAMPLES = {
  BETTING: { ...SINGLE_SNAPSHOTS.BETTING, roomId: ROOM, publicConfig: toRoomPublicConfig(TEST_ROOM_GAME_CONFIG) },
  RUNNING: { ...SINGLE_SNAPSHOTS.RUNNING, roomId: ROOM, publicConfig: toRoomPublicConfig(TEST_ROOM_GAME_CONFIG) },
  CRASHED: { ...SINGLE_SNAPSHOTS.CRASHED, roomId: ROOM, publicConfig: toRoomPublicConfig(TEST_ROOM_GAME_CONFIG) },
  SETTLED: { ...SINGLE_SNAPSHOTS.SETTLED, roomId: ROOM, publicConfig: toRoomPublicConfig(TEST_ROOM_GAME_CONFIG) },
} as const satisfies { [TState in PublicRoundSnapshot['state']]: Extract<PublicRoundSnapshot, { state: TState }> };

export const ROOM_PLAY_STATE_EXAMPLE = {
  roomId: ROOM,
  state: 'PAUSE_REQUESTED',
  sinceMs: T0 + 30_010,
  requestId: '5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9',
  requestedBy: USER_ID,
} as const satisfies RoomPlayState;

export const VERIFIED_SESSION_EXAMPLE = {
  operatorId: EUR,
  playerId: PLAYER_ID,
  displayName: 'Awa K.',
  currency: 'EUR',
  sessionId: 'sess-eur-0001',
  issuedAtMs: T0,
  expiresAtMs: T0 + 300_000,
} as const satisfies VerifiedSession;

export const SESSION_HOLDER_EXAMPLE = { operatorId: XOF, ...SINGLE_HOLDER } as const satisfies SessionHolder;

export const BROADCAST_AUDIENCE_EXAMPLES = {
  ALL: { kind: 'ALL' },
  OPERATOR: { kind: 'OPERATOR', operatorId: XOF },
  PLAYER: { kind: 'PLAYER', operatorId: EUR, playerId: PLAYER_ID },
} as const satisfies { [TKind in BroadcastAudience['kind']]: Extract<BroadcastAudience, { kind: TKind }> };

const CASHED_EUR_BET = {
  betId: BET_ID_EUR,
  roundId: ROUND_ID,
  slot: 1,
  currency: 'EUR',
  amount: 1_234,
  autoCashoutCents: null,
  status: 'CASHED',
  cashoutMultiplierCents: 137,
  /** floor(1234 x 137 / 100) = floor(1690.58) = 1690: 16.90 EUR, rounded down to the cent (D-114). */
  payout: 1_690,
} as const;

export const BETS_API_EXAMPLES = {
  placeBet: {
    request: {
      requestId: REQUEST_ID,
      operatorId: EUR,
      playerId: PLAYER_ID,
      roundId: ROUND_ID,
      slot: 1,
      currency: 'EUR',
      amount: 1_234,
      autoCashoutCents: null,
    } satisfies PlaceBetRequest,
    accepted: {
      outcome: 'ACCEPTED',
      bet: { ...CASHED_EUR_BET, status: 'ACTIVE', cashoutMultiplierCents: null, payout: null },
      balance: 498_766,
    } satisfies PlaceBetResponse,
    suspended: { outcome: 'REJECTED', code: 'GAME_SUSPENDED', betId: null, balance: null } satisfies PlaceBetResponse,
  },
  cancelBet: {
    request: { operatorId: XOF, playerId: PLAYER_ID, betId: BET_ID } satisfies CancelBetRequest,
    rejected: { outcome: 'REJECTED', code: 'BETTING_CLOSED' } satisfies CancelBetResponse,
  },
  playerState: {
    request: { operatorId: EUR, playerId: PLAYER_ID } satisfies PlayerStateRequest,
    response: { operatorId: EUR, playerId: PLAYER_ID, currency: 'EUR', bets: [CASHED_EUR_BET], balance: 500_456 } satisfies PlayerStateResponse,
  },
  recentRounds: { request: { roomId: ROOM, limit: 20 } satisfies RecentRoundsRequest },
  voidedRounds: { request: { roomId: ROOM, limit: 20, beforeChainIndex: null } satisfies VoidedRoundsRequest },
  drawParameterSchedule: {
    request: { operatorId: EUR } satisfies DrawParameterScheduleRequest,
    response: {
      asOfMs: T0,
      roomId: ROOM,
      operatorId: EUR,
      currency: 'EUR',
      current: { houseEdgeBps: TEST_ROOM_GAME_CONFIG.houseEdgeBps, maxMultiplierCents: TEST_ROOM_GAME_CONFIG.maxMultiplierCents },
      currentLimits: {
        maxPayoutPerBet: TEST_OPERATOR_GAME_CONFIGS[EUR].maxPayoutPerBet,
        maxBet: TEST_OPERATOR_GAME_CONFIGS[EUR].maxBet,
        maxRoundExposure: TEST_OPERATOR_GAME_CONFIGS[EUR].maxRoundExposure,
      },
      changes: [{ key: 'maxBet', value: 20_000, announcedAtMs: T0 - 3_600_000, effectiveAtMs: T0 + 82_800_000 }],
    } satisfies DrawParameterScheduleResponse,
  },
} as const;

export const REFUSED_CREDIT_EXAMPLE = {
  betId: BET_ID_EUR,
  roundId: ROUND_ID,
  operatorId: EUR,
  playerId: PLAYER_ID,
  txId: `${BET_ID_EUR}:credit`,
  currency: 'EUR',
  amount: 1_690,
  walletRefusalCode: 'PLAYER_NOT_FOUND',
  refusedAtMs: T0,
  payoutDueAtMs: T0 + 86_400_000,
  status: 'DUE',
  paidAtMs: null,
  paymentReference: null,
} as const satisfies RefusedCredit;

export const OPERATOR_PLAY_STATE_EXAMPLE = {
  operatorId: XOF,
  state: 'SUSPENDED',
  sinceMs: T0,
  changedBy: USER_ID,
  reason: 'Incident du portefeuille de l’opérateur',
} as const satisfies OperatorPlayState;

export const PLAYER_BLOCK_STATE_EXAMPLE = {
  operatorId: EUR,
  playerId: PLAYER_ID,
  blocked: true,
  sinceMs: T0,
  changedBy: USER_ID,
  reason: 'Demande du service client',
} as const satisfies PlayerBlockState;

export const LAUNCH_EXAMPLES = {
  request: {
    requestId: REQUEST_ID,
    operatorId: EUR,
    operatorPlayerToken: 'op-token-2f9c7e1a4b8d6f3e',
    language: 'fr',
    returnUrl: 'https://operateur.example/lobby',
  } satisfies LaunchRequest,
  launched: {
    outcome: 'LAUNCHED',
    launchUrl: 'https://jeu.example/play?operator=demo-eur#ticket=Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0Z2FyYnk',
    currency: 'EUR',
    ticketExpiresAtMs: T0 + 60_000,
  } satisfies LaunchResponse,
  refused: { outcome: 'REFUSED', code: 'TOKEN_REFUSED' } satisfies LaunchResponse,
} as const;

export const OPS_API_EXAMPLES = {
  applyConfigChange: {
    request: {
      requestId: '7a8b9c0d-1e2f-4a3b-8c4d-e5f6a7b8c9d0',
      changeRequestId: 'cr-000017',
      scope: { kind: 'OPERATOR', operatorId: EUR },
      entries: [{ key: 'maxBet', scope: { kind: 'OPERATOR', operatorId: EUR }, value: 20_000 }],
      effectiveAtMs: T0 + 86_400_000,
      proposedBy: 'u-risk-0002',
      approvedBy: USER_ID,
    } satisfies ApplyConfigChangeRequest,
    applied: { outcome: 'APPLIED', announcedAtMs: T0, effectiveAtMs: T0 + 86_400_000 } satisfies ApplyConfigChangeResponse,
  },
  measures: {
    response: {
      asOfMs: T0,
      operatorId: EUR,
      currency: 'EUR',
      round: { roundId: ROUND_ID, betCount: 12, staked: 48_210, exposure: 2_103_450, exposureCap: 7_500_000 },
      creditsPending: 0,
      refusedCreditsDue: 1,
      refusedCreditsOverdue: 0,
      debitsUnresolved: 0,
      walletLatencyP95Ms: 84,
    } satisfies OperatorMeasuresResponse,
  },
} as const;

// ---------------------------------------------------------------------------
// J6-A3 (D-119 to D-126): examples of the contracts added in one batch
// ---------------------------------------------------------------------------

export const BETS_API_ADDITION_EXAMPLES = {
  playerStateV2: {
    request: { operatorId: EUR, playerId: PLAYER_ID } satisfies PlayerStateRequestV2,
    response: {
      ...BETS_API_EXAMPLES.playerState.response,
      roomId: ROOM,
      operatorConfig: {
        currency: 'EUR',
        minBet: TEST_OPERATOR_GAME_CONFIGS[EUR].minBet,
        maxBet: TEST_OPERATOR_GAME_CONFIGS[EUR].maxBet,
        maxPayoutPerBet: TEST_OPERATOR_GAME_CONFIGS[EUR].maxPayoutPerBet,
      },
      gameState: { room: 'OPEN', operator: 'ACTIVE', player: 'EXCLUDED' },
    } satisfies PlayerStateResponseV2,
  },
  drawParameterScheduleV2: {
    request: { operatorId: EUR } satisfies DrawParameterScheduleRequestV2,
    response: {
      asOfMs: T0,
      roomId: ROOM,
      operatorId: EUR,
      currency: 'EUR',
      current: { houseEdgeBps: TEST_ROOM_GAME_CONFIG.houseEdgeBps, maxMultiplierCents: TEST_ROOM_GAME_CONFIG.maxMultiplierCents },
      currentLimits: {
        maxPayoutPerBet: TEST_OPERATOR_GAME_CONFIGS[EUR].maxPayoutPerBet,
        maxBet: TEST_OPERATOR_GAME_CONFIGS[EUR].maxBet,
        maxRoundExposure: TEST_OPERATOR_GAME_CONFIGS[EUR].maxRoundExposure,
      },
      changes: [
        { key: 'maxMultiplierCents', scope: 'ROOM', value: 50_000, announcedAtMs: T0 - 3_600_000, effectiveAtMs: T0 + 30 * 86_400_000 },
        /** 200.00 EUR from tomorrow. */
        { key: 'maxBet', scope: 'OPERATOR', value: 20_000, announcedAtMs: T0 - 3_600_000, effectiveAtMs: T0 + 82_800_000 },
      ],
    } satisfies DrawParameterScheduleResponseV2,
  },
} as const;

export const OPS_API_ADDITION_EXAMPLES = {
  initializeOperatorConfig: {
    request: {
      requestId: 'b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e',
      changeRequestId: 'cr-000003',
      operatorId: EUR,
      config: TEST_OPERATOR_GAME_CONFIGS[EUR],
      proposedBy: 'u-super-0001',
      approvedBy: 'u-super-0002',
    } satisfies InitializeOperatorConfigRequest,
    applied: { outcome: 'APPLIED', appliedAtMs: T0 } satisfies InitializeOperatorConfigResponse,
    refused: { outcome: 'REJECTED', code: 'CURRENCY_MISMATCH' } satisfies InitializeOperatorConfigResponse,
  },
  playerBalance: {
    request: { operatorId: EUR, playerId: PLAYER_ID } satisfies PlayerBalanceRequest,
    ok: { outcome: 'OK', operatorId: EUR, playerId: PLAYER_ID, currency: 'EUR', balance: 500_456, readAtMs: T0 } satisfies PlayerBalanceResponse,
    unavailable: { outcome: 'WALLET_UNAVAILABLE' } satisfies PlayerBalanceResponse,
  },
  testOperatorWallet: {
    request: { requestId: 'c2d3e4f5-a6b7-4c8d-9e0f-1a2b3c4d5e6f', operatorId: EUR, environment: 'TEST', requestedBy: USER_ID } satisfies TestOperatorWalletRequest,
    ok: { operatorId: EUR, environment: 'TEST', atMs: T0, ok: true, failure: null, latencyMs: 112 } satisfies TestOperatorWalletResponse,
    failed: { operatorId: EUR, environment: 'TEST', atMs: T0, ok: false, failure: 'SIGNATURE_REFUSED', latencyMs: 95 } satisfies TestOperatorWalletResponse,
  },
} as const;

/** The engine of `main` publishes these (D-121). */
export const ROOM_ENGINE_BROADCAST_EXAMPLES = {
  roundBetting: { audience: { kind: 'ALL' }, message: V8_SERVER_EXAMPLES['round.betting'] } satisfies RoomEngineBroadcast,
  roomPauseRequested: { audience: { kind: 'ALL' }, message: { type: 'game.state', scope: 'ROOM', state: 'PAUSE_REQUESTED', sinceMs: T0 } } satisfies RoomEngineBroadcast,
  roomPaused: { audience: { kind: 'ALL' }, message: { type: 'game.state', scope: 'ROOM', state: 'PAUSED', sinceMs: T0 + 9_000 } } satisfies RoomEngineBroadcast,
} as const;

/** `game.state` of the back-office API (D-121). */
export const GAME_STATE_BROADCAST_EXAMPLES = {
  operatorSuspended: { audience: { kind: 'OPERATOR', operatorId: XOF }, message: { type: 'game.state', scope: 'OPERATOR', state: 'SUSPENDED', sinceMs: T0 } } satisfies GameStateBroadcast,
  playerExcluded: { audience: { kind: 'PLAYER', operatorId: EUR, playerId: PLAYER_ID }, message: { type: 'game.state', scope: 'PLAYER', state: 'EXCLUDED', sinceMs: T0 } } satisfies GameStateBroadcast,
} as const;

/** A launch whose operator's page can hand a new ticket (D-123). */
export const LAUNCH_WITH_EMBED_ORIGIN_EXAMPLES = {
  request: { ...LAUNCH_EXAMPLES.request, embedOrigin: 'https://operateur.example' } satisfies LaunchRequest,
  launched: {
    outcome: 'LAUNCHED',
    launchUrl: 'https://jeu.example/play?operator=demo-eur&embedOrigin=https%3A%2F%2Foperateur.example#ticket=Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0Z2FyYnk',
    currency: 'EUR',
    ticketExpiresAtMs: T0 + 60_000,
  } satisfies LaunchResponse,
  /** Development: the page of Vite on the loopback. */
  development: {
    outcome: 'LAUNCHED',
    launchUrl: 'http://127.0.0.1:5273/?operator=demo-xof#ticket=Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0Z2FyYnk',
    currency: 'XOF',
    ticketExpiresAtMs: T0 + 60_000,
  } satisfies LaunchResponse,
} as const;
