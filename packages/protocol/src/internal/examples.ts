import { TEST_GAME_CONFIG } from '../shared/game-config.js';
import type { GameConfigSnapshot } from '../shared/game-config.js';
import type {
  CancelBetRequest,
  CancelBetResponse,
  PlaceBetRequest,
  PlaceBetResponse,
  PlayerStateRequest,
  PlayerStateResponse,
  ArchivedRoundView,
  RecentRoundsRequest,
  RecentRoundsResponse,
  DrawParameterScheduleRequest,
  DrawParameterScheduleResponse,
  VoidedRoundView,
  VoidedRoundsRequest,
  VoidedRoundsResponse,
} from './bets-api.js';
import type { BetsEvent } from './bets-events.js';
import type { EngineCommand } from './engine-commands.js';
import type { EngineEvent } from './engine-events.js';
import type { EngineEventCursor } from './event-order.js';
import type { GatewaySessionSignal, SessionHolder } from './gateway-sessions.js';
import type { ChainCursor, PublicRoundSnapshot } from './round-snapshot.js';

/**
 * One valid example per internal message. Exported: they document the contract, feed the
 * tests of this package and can seed the in-memory doubles of the services.
 *
 * Every value is fictitious. The "seeds" are filler strings, not seeds of any real chain.
 */

const ROUND_ID = 'r-000042';
const BET_ID = '3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11';
const PLAYER_ID = 'player-1001';
const REQUEST_ID = 'c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70';
const FAKE_SEED_HASH = 'ab'.repeat(32);
const FAKE_SEED = 'cd'.repeat(32);
const T0 = 1_795_000_000_000;

export const GAME_CONFIG_SNAPSHOT_EXAMPLE = {
  configVersion: 7,
  config: TEST_GAME_CONFIG,
  chainWatermark: 41,
  publishedAtMs: T0 - 60_000,
} as const satisfies GameConfigSnapshot;

export const ENGINE_EVENT_EXAMPLES = {
  'engine.round_opened': {
    type: 'engine.round_opened',
    eventId: `engine.round_opened:${ROUND_ID}`,
    roundId: ROUND_ID,
    emittedAtMs: T0,
    engineEpoch: 3,
    seq: 1001,
    chainIndex: 42,
    seedHash: FAKE_SEED_HASH,
    openedAtMs: T0,
    closesAtMs: T0 + 6_000,
    configVersion: 7,
    config: TEST_GAME_CONFIG,
  },
  'engine.bet_registered': {
    type: 'engine.bet_registered',
    eventId: `engine.bet_registered:${ROUND_ID}:${BET_ID}`,
    roundId: ROUND_ID,
    emittedAtMs: T0 + 1_200,
    engineEpoch: 3,
    seq: 1002,
    betId: BET_ID,
  },
  'engine.bet_refused': {
    type: 'engine.bet_refused',
    eventId: `engine.bet_refused:${ROUND_ID}:${BET_ID}`,
    roundId: ROUND_ID,
    emittedAtMs: T0 + 6_003,
    engineEpoch: 3,
    seq: 1003,
    betId: BET_ID,
    code: 'BETTING_CLOSED',
  },
  'engine.bet_unregistered': {
    type: 'engine.bet_unregistered',
    eventId: `engine.bet_unregistered:${ROUND_ID}:${BET_ID}`,
    roundId: ROUND_ID,
    emittedAtMs: T0 + 3_000,
    engineEpoch: 3,
    seq: 1004,
    betId: BET_ID,
  },
  'engine.cancel_refused': {
    type: 'engine.cancel_refused',
    eventId: `engine.cancel_refused:${ROUND_ID}:${BET_ID}`,
    roundId: ROUND_ID,
    emittedAtMs: T0 + 6_010,
    engineEpoch: 3,
    seq: 1005,
    betId: BET_ID,
    code: 'BETTING_CLOSED',
  },
  'engine.round_started': {
    type: 'engine.round_started',
    eventId: `engine.round_started:${ROUND_ID}`,
    roundId: ROUND_ID,
    emittedAtMs: T0 + 6_000,
    engineEpoch: 3,
    seq: 1006,
    startedAtMs: T0 + 6_000,
    registeredBetCount: 128,
  },
  'engine.cashout_decided': {
    type: 'engine.cashout_decided',
    eventId: `engine.cashout_decided:${ROUND_ID}:${BET_ID}`,
    roundId: ROUND_ID,
    emittedAtMs: T0 + 17_553,
    engineEpoch: 3,
    seq: 1007,
    betId: BET_ID,
    playerId: PLAYER_ID,
    kind: 'MANUAL',
    multiplierCents: 200,
    elapsedMs: 11_553.4,
    requestId: REQUEST_ID,
  },
  'engine.round_crashed': {
    type: 'engine.round_crashed',
    eventId: `engine.round_crashed:${ROUND_ID}`,
    roundId: ROUND_ID,
    emittedAtMs: T0 + 21_270,
    engineEpoch: 3,
    seq: 1008,
    crashPointCents: 250,
    seed: FAKE_SEED,
    crashedAtMs: T0 + 21_270,
    elapsedMs: 15_271.5,
  },
  'engine.round_voided': {
    type: 'engine.round_voided',
    eventId: `engine.round_voided:${ROUND_ID}`,
    roundId: ROUND_ID,
    emittedAtMs: T0 + 19_000,
    engineEpoch: 3,
    seq: 1009,
    reason: 'ENGINE_FAILOVER',
    voidedInState: 'RUNNING',
    crashPointCents: 250,
    seed: FAKE_SEED,
    voidedAtMs: T0 + 19_000,
  },
  'engine.round_settled': {
    type: 'engine.round_settled',
    eventId: `engine.round_settled:${ROUND_ID}`,
    roundId: ROUND_ID,
    emittedAtMs: T0 + 24_270,
    engineEpoch: 3,
    seq: 1010,
    voided: false,
    settledAtMs: T0 + 24_270,
  },
} as const satisfies { [TType in EngineEvent['type']]: Extract<EngineEvent, { type: TType }> };

export const BETS_EVENT_EXAMPLES = {
  'bets.bet_placed': {
    type: 'bets.bet_placed',
    eventId: `bets.bet_placed:${ROUND_ID}:${BET_ID}`,
    roundId: ROUND_ID,
    emittedAtMs: T0 + 1_190,
    betId: BET_ID,
    playerId: PLAYER_ID,
    slot: 1,
    amount: 1_000,
    autoCashoutCents: 200,
    forcedCashoutCents: 500_000,
  },
  'bets.cancel_requested': {
    type: 'bets.cancel_requested',
    eventId: `bets.cancel_requested:${ROUND_ID}:${BET_ID}`,
    roundId: ROUND_ID,
    emittedAtMs: T0 + 2_990,
    betId: BET_ID,
    playerId: PLAYER_ID,
  },
  'bets.round_closed': {
    type: 'bets.round_closed',
    eventId: `bets.round_closed:${ROUND_ID}`,
    roundId: ROUND_ID,
    emittedAtMs: T0 + 21_400,
    voided: false,
  },
  'bets.config_published': {
    type: 'bets.config_published',
    emittedAtMs: T0 - 60_000,
    snapshot: GAME_CONFIG_SNAPSHOT_EXAMPLE,
  },
} as const satisfies { [TType in BetsEvent['type']]: Extract<BetsEvent, { type: TType }> };

export const ENGINE_COMMAND_EXAMPLES = {
  'gateway.cashout_requested': {
    type: 'gateway.cashout_requested',
    requestId: REQUEST_ID,
    playerId: PLAYER_ID,
    betId: BET_ID,
    gatewayReceivedAtMs: T0 + 17_552,
  },
} as const satisfies { [TType in EngineCommand['type']]: Extract<EngineCommand, { type: TType }> };

/** Session of a player across gateways (D-092): the holder, and the signal that announces it. */
export const SESSION_HOLDER_EXAMPLE = {
  playerId: PLAYER_ID,
  generation: 1_204,
  gatewayId: 'gw-7f3a9c1e',
  connectionId: 'c-000318',
  openedAtMs: T0 + 2_000,
} as const satisfies SessionHolder;

export const GATEWAY_SESSION_SIGNAL_EXAMPLES = {
  'gateway.session_opened': { type: 'gateway.session_opened', ...SESSION_HOLDER_EXAMPLE },
} as const satisfies { [TType in GatewaySessionSignal['type']]: Extract<GatewaySessionSignal, { type: TType }> };

const COMMON_SNAPSHOT = {
  roundId: ROUND_ID,
  seedHash: FAKE_SEED_HASH,
  openedAtMs: T0,
  closesAtMs: T0 + 6_000,
  configVersion: 7,
  houseEdgeBps: TEST_GAME_CONFIG.houseEdgeBps,
  maxMultiplierCents: TEST_GAME_CONFIG.maxMultiplierCents,
  publicConfig: {
    growthRatePerMs: TEST_GAME_CONFIG.growthRatePerMs,
    minBet: TEST_GAME_CONFIG.minBet,
    maxBet: TEST_GAME_CONFIG.maxBet,
    maxPayoutPerBet: TEST_GAME_CONFIG.maxPayoutPerBet,
  },
} as const;

export const ROUND_SNAPSHOT_EXAMPLES = {
  BETTING: { state: 'BETTING', ...COMMON_SNAPSHOT },
  RUNNING: { state: 'RUNNING', ...COMMON_SNAPSHOT, startedAtMs: T0 + 6_000 },
  CRASHED: {
    state: 'CRASHED',
    ...COMMON_SNAPSHOT,
    startedAtMs: T0 + 6_000,
    crashedAtMs: T0 + 21_270,
    crashPointCents: 250,
    seed: FAKE_SEED,
  },
  SETTLED: {
    state: 'SETTLED',
    ...COMMON_SNAPSHOT,
    startedAtMs: T0 + 6_000,
    voided: false,
    crashPointCents: 250,
    seed: FAKE_SEED,
    settledAtMs: T0 + 24_270,
  },
} as const satisfies { [TState in PublicRoundSnapshot['state']]: Extract<PublicRoundSnapshot, { state: TState }> };

export const CHAIN_CURSOR_EXAMPLE = {
  chainIndex: 42,
  roundId: ROUND_ID,
  updatedAtMs: T0,
} as const satisfies ChainCursor;

const ACTIVE_BET_VIEW = {
  betId: BET_ID,
  roundId: ROUND_ID,
  slot: 1,
  amount: 1_000,
  autoCashoutCents: 200,
  status: 'ACTIVE',
  cashoutMultiplierCents: null,
  payout: null,
} as const;

/** A finished round as returned by the `recentRounds` route. */
export const ARCHIVED_ROUND_EXAMPLE = {
  roundId: ROUND_ID,
  chainIndex: 42,
  seedHash: FAKE_SEED_HASH,
  openedAtMs: T0,
  houseEdgeBps: TEST_GAME_CONFIG.houseEdgeBps,
  maxMultiplierCents: TEST_GAME_CONFIG.maxMultiplierCents,
  crashPointCents: 250,
  seed: FAKE_SEED,
  voided: false,
} as const satisfies ArchivedRoundView;

/** One entry of the public log of voided rounds (D-056). */
export const VOIDED_ROUND_EXAMPLE = {
  roundId: ROUND_ID,
  chainIndex: 42,
  seedHash: FAKE_SEED_HASH,
  houseEdgeBps: TEST_GAME_CONFIG.houseEdgeBps,
  maxMultiplierCents: TEST_GAME_CONFIG.maxMultiplierCents,
  reason: 'ENGINE_FAILOVER',
  voidedInState: 'RUNNING',
  voidedAtMs: T0 + 19_000,
  crashPointCents: 250,
  seed: FAKE_SEED,
} as const satisfies VoidedRoundView;

/** Position of the engine in its own event stream (D-058). */
export const ENGINE_EVENT_CURSOR_EXAMPLE = {
  engineEpoch: 3,
  lastSeq: 1_010,
} as const satisfies EngineEventCursor;

export const BETS_API_EXAMPLES = {
  placeBetRequest: {
    requestId: REQUEST_ID,
    playerId: PLAYER_ID,
    roundId: ROUND_ID,
    slot: 1,
    amount: 1_000,
    autoCashoutCents: 200,
  } satisfies PlaceBetRequest,
  placeBetAccepted: {
    outcome: 'ACCEPTED',
    bet: ACTIVE_BET_VIEW,
    balance: 24_000,
  } satisfies PlaceBetResponse,
  placeBetRejected: {
    outcome: 'REJECTED',
    code: 'INSUFFICIENT_FUNDS',
    betId: BET_ID,
    balance: 400,
  } satisfies PlaceBetResponse,
  cancelBetRequest: {
    playerId: PLAYER_ID,
    betId: BET_ID,
  } satisfies CancelBetRequest,
  cancelBetAccepted: {
    outcome: 'ACCEPTED',
    bet: { ...ACTIVE_BET_VIEW, status: 'CANCELLED' },
    balance: 25_000,
  } satisfies CancelBetResponse,
  cancelBetRejected: {
    outcome: 'REJECTED',
    code: 'BETTING_CLOSED',
  } satisfies CancelBetResponse,
  playerStateRequest: {
    playerId: PLAYER_ID,
  } satisfies PlayerStateRequest,
  playerStateResponse: {
    playerId: PLAYER_ID,
    bets: [
      ACTIVE_BET_VIEW,
      {
        ...ACTIVE_BET_VIEW,
        betId: '9d1b6c0f-2a4e-4f7b-8c3d-5e6f7a8b9c0d',
        slot: 2,
        autoCashoutCents: null,
        status: 'CASHED',
        cashoutMultiplierCents: 137,
        payout: 1_370,
      },
    ],
    balance: 24_370,
  } satisfies PlayerStateResponse,
  recentRoundsRequest: {
    limit: 50,
  } satisfies RecentRoundsRequest,
  recentRoundsResponse: {
    rounds: [ARCHIVED_ROUND_EXAMPLE],
  } satisfies RecentRoundsResponse,
  voidedRoundsRequest: {
    limit: 50,
    beforeChainIndex: null,
  } satisfies VoidedRoundsRequest,
  voidedRoundsResponse: {
    rounds: [VOIDED_ROUND_EXAMPLE],
    totals: { roundsRecorded: 43, roundsVoided: 1 },
  } satisfies VoidedRoundsResponse,
  drawParameterScheduleRequest: {} satisfies DrawParameterScheduleRequest,
  drawParameterScheduleResponse: {
    asOfMs: T0,
    current: {
      houseEdgeBps: TEST_GAME_CONFIG.houseEdgeBps,
      maxMultiplierCents: TEST_GAME_CONFIG.maxMultiplierCents,
    },
    currentLimits: {
      maxPayoutPerBet: TEST_GAME_CONFIG.maxPayoutPerBet,
      maxBet: TEST_GAME_CONFIG.maxBet,
      maxRoundExposure: TEST_GAME_CONFIG.maxRoundExposure,
    },
    changes: [
      // Announced one hour ago, effective exactly 24 h after its announcement: still pending.
      { key: 'maxMultiplierCents', value: 50_000, announcedAtMs: T0 - 3_600_000, effectiveAtMs: T0 + 82_800_000 },
    ],
  } satisfies DrawParameterScheduleResponse,
} as const;
