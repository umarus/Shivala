import { BETS_API_EXAMPLES } from '../internal/examples.js';
import { DRAW_PARAMETER_NOTICE_MS } from '../shared/draw-parameter-notice.js';
import { TEST_GAME_CONFIG, toPublicGameConfig } from '../shared/game-config.js';
import type { ClientMessage } from './client-messages.js';
import { PROTOCOL_VERSION } from './common.js';
import type { ServerMessage, StateSyncMessage } from './server-messages.js';

/**
 * One valid example per client <-> server message. Exported: they document the contract, feed
 * the tests and can seed a scripted server for the game client.
 *
 * Every value is fictitious. The "seeds" are filler strings, not seeds of any real chain.
 */

const ROUND_ID = 'r-000042';
const BET_ID = '3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11';
const SECOND_BET_ID = '9d1b6c0f-2a4e-4f7b-8c3d-5e6f7a8b9c0d';
const PLACE_REQUEST_ID = 'c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70';
const CASHOUT_REQUEST_ID = '5b1e7c42-0c6d-4b4e-8f0a-6a1d2c3b4e5f';
const NEXT_ROUND_ID = 'r-000043';
const FAKE_SEED_HASH = 'ab'.repeat(32);
const FAKE_SEED = 'cd'.repeat(32);
const T0 = 1_795_000_000_000;

const PUBLIC_ROUND = {
  roundId: ROUND_ID,
  seedHash: FAKE_SEED_HASH,
  houseEdgeBps: 300,
  maxMultiplierCents: 100_000,
} as const;

/**
 * A round announced or in progress: the public round, the public part of its configuration
 * (D-046) and the instant it was opened.
 */
const LIVE_ROUND = {
  ...PUBLIC_ROUND,
  publicConfig: toPublicGameConfig(TEST_GAME_CONFIG),
  openedAtMs: T0,
} as const;

const DAY_MS = DRAW_PARAMETER_NOTICE_MS;

type ExamplesOf<TMessage extends { type: string }> = {
  readonly [TType in TMessage['type']]: Extract<TMessage, { type: TType }>;
};

export const CLIENT_MESSAGE_EXAMPLES = {
  'bet.place': {
    type: 'bet.place',
    roundId: ROUND_ID,
    slot: 1,
    amount: 1_000,
    autoCashout: 250,
    requestId: PLACE_REQUEST_ID,
  },
  'bet.cancel': {
    type: 'bet.cancel',
    betId: BET_ID,
  },
  'bet.cashout': {
    type: 'bet.cashout',
    betId: BET_ID,
    requestId: CASHOUT_REQUEST_ID,
  },
  'state.request': {
    type: 'state.request',
  },
  'parameters.request': {
    type: 'parameters.request',
  },
  'voided.request': {
    type: 'voided.request',
    limit: 50,
    beforeChainIndex: null,
  },
  'session.open': {
    type: 'session.open',
    protocolVersion: PROTOCOL_VERSION,
    // Fictitious and opaque: the real token is the one Bet360 (or its simulator) issued.
    token: 'opaque-session-token-issued-by-bet360',
  },
} as const satisfies ExamplesOf<ClientMessage>;

export const SERVER_MESSAGE_EXAMPLES = {
  'round.betting': {
    type: 'round.betting',
    ...LIVE_ROUND,
    closesAt: T0 + 6_000,
  },
  'round.started': {
    type: 'round.started',
    roundId: ROUND_ID,
    startedAt: T0 + 6_000,
  },
  'round.crashed': {
    type: 'round.crashed',
    roundId: ROUND_ID,
    crashPoint: 250,
    seed: FAKE_SEED,
  },
  'round.voided': {
    type: 'round.voided',
    roundId: ROUND_ID,
    reason: 'ENGINE_FAILOVER',
    voidedInState: 'RUNNING',
    crashPoint: 250,
    seed: FAKE_SEED,
  },
  'feed.bet': {
    type: 'feed.bet',
    roundId: ROUND_ID,
    player: 'A***a',
    amount: 1_000,
  },
  'feed.cashout': {
    type: 'feed.cashout',
    roundId: ROUND_ID,
    player: 'A***a',
    amount: 1_000,
    multiplier: 137,
    payout: 1_370,
  },
  'bet.accepted': {
    type: 'bet.accepted',
    requestId: PLACE_REQUEST_ID,
    betId: BET_ID,
    roundId: ROUND_ID,
    slot: 1,
    amount: 1_000,
    autoCashout: 250,
    balance: 24_000,
  },
  'bet.rejected': {
    type: 'bet.rejected',
    requestId: PLACE_REQUEST_ID,
    roundId: ROUND_ID,
    slot: 1,
    code: 'INSUFFICIENT_FUNDS',
    betId: null,
    balance: 400,
  },
  'bet.cashed': {
    type: 'bet.cashed',
    betId: BET_ID,
    roundId: ROUND_ID,
    requestId: CASHOUT_REQUEST_ID,
    kind: 'MANUAL',
    multiplier: 137,
    payout: 1_370,
    balance: 24_000,
  },
  'bet.cancelled': {
    type: 'bet.cancelled',
    betId: BET_ID,
    roundId: ROUND_ID,
    balance: 25_000,
  },
  'bet.cancel_rejected': {
    type: 'bet.cancel_rejected',
    betId: BET_ID,
    code: 'BETTING_CLOSED',
  },
  'bet.cashout_rejected': {
    type: 'bet.cashout_rejected',
    betId: BET_ID,
    requestId: CASHOUT_REQUEST_ID,
    code: 'CASHOUT_TOO_LATE',
  },
  'state.sync': {
    type: 'state.sync',
    protocolVersion: PROTOCOL_VERSION,
    serverTime: T0 + 9_500,
    round: {
      state: 'RUNNING',
      ...LIVE_ROUND,
      startedAt: T0 + 6_000,
    },
    bets: [
      {
        betId: BET_ID,
        roundId: ROUND_ID,
        slot: 1,
        amount: 1_000,
        autoCashout: 250,
        status: 'ACTIVE',
        multiplier: null,
        payout: null,
      },
      {
        betId: SECOND_BET_ID,
        roundId: ROUND_ID,
        slot: 2,
        amount: 1_000,
        autoCashout: null,
        status: 'CASHED',
        multiplier: 137,
        payout: 1_370,
      },
    ],
    previousRoundBets: [],
    balance: 24_370,
  },
  'sync.heartbeat': {
    type: 'sync.heartbeat',
    serverTime: T0 + 7_000,
    roundId: ROUND_ID,
    state: 'RUNNING',
  },
  error: {
    type: 'error',
    code: 'RATE_LIMITED',
    requestId: PLACE_REQUEST_ID,
  },
  'session.replaced': {
    type: 'session.replaced',
    code: 'SESSION_REPLACED',
  },
  'history.rounds': {
    type: 'history.rounds',
    openRoundId: ROUND_ID,
    rounds: [
      // The round before the one in progress: its rank is one below, its revealed seed is the
      // `seedHash` of the round in progress, and it was opened before it.
      {
        roundId: 'r-000041',
        chainIndex: 41,
        seedHash: 'ef'.repeat(32),
        openedAtMs: T0 - 12_000,
        houseEdgeBps: 300,
        maxMultiplierCents: 100_000,
        seed: FAKE_SEED_HASH,
        voided: false,
        crashPoint: 100,
      },
    ],
  },
  // The payout of `bet.cashed` has been credited: the wallet returned 25 370.
  'balance.updated': {
    type: 'balance.updated',
    balance: 25_370,
    cause: 'CREDIT',
    bet: {
      betId: BET_ID,
      roundId: ROUND_ID,
      slot: 1,
      amount: 1_000,
      autoCashout: 250,
      status: 'CASHED',
      multiplier: 137,
      payout: 1_370,
    },
  },
  // Announced at T0, in force exactly 24 h later.
  'parameters.announced': {
    type: 'parameters.announced',
    change: { key: 'maxMultiplierCents', value: 50_000, announcedAtMs: T0, effectiveAtMs: T0 + DAY_MS },
  },
  // One hour after the announcement above: it is pending. The house edge and the maximum stake in
  // force are those of their latest applied change; the three other keys never changed.
  'parameters.schedule': {
    type: 'parameters.schedule',
    asOfMs: T0 + 3_600_000,
    noticeMs: DRAW_PARAMETER_NOTICE_MS,
    current: BETS_API_EXAMPLES.drawParameterScheduleResponse.current,
    currentLimits: BETS_API_EXAMPLES.drawParameterScheduleResponse.currentLimits,
    pending: [{ key: 'maxMultiplierCents', value: 50_000, announcedAtMs: T0, effectiveAtMs: T0 + DAY_MS }],
    applied: [
      {
        key: 'houseEdgeBps',
        value: BETS_API_EXAMPLES.drawParameterScheduleResponse.current.houseEdgeBps,
        announcedAtMs: T0 - 10 * DAY_MS,
        effectiveAtMs: T0 - 9 * DAY_MS,
      },
      {
        key: 'maxBet',
        value: BETS_API_EXAMPLES.drawParameterScheduleResponse.currentLimits.maxBet,
        announcedAtMs: T0 - 30 * DAY_MS,
        effectiveAtMs: T0 - 29 * DAY_MS,
      },
    ],
  },
  'voided.rounds': {
    type: 'voided.rounds',
    openRoundId: ROUND_ID,
    beforeChainIndex: null,
    rounds: [
      {
        roundId: 'r-000040',
        chainIndex: 40,
        seedHash: '34'.repeat(32),
        houseEdgeBps: 300,
        maxMultiplierCents: 100_000,
        reason: 'ENGINE_FAILOVER',
        voidedInState: 'RUNNING',
        voidedAtMs: T0 - 50_000,
        seed: 'ef'.repeat(32),
        crashPoint: 412,
      },
    ],
    totals: { roundsRecorded: 42, roundsVoided: 1 },
  },
} as const satisfies ExamplesOf<ServerMessage>;

const EMPTY_SYNC = {
  type: 'state.sync' as const,
  protocolVersion: PROTOCOL_VERSION,
  serverTime: T0,
  bets: [],
  previousRoundBets: [],
  balance: 25_000,
};

/**
 * `state.sync` for each state of the round in progress, and without any round.
 * `AFTER_CASHOUT`: the player reconnects once the next round has opened; the cashout confirmed
 * in the round that just ended is in `previousRoundBets` (EC-27).
 * `VOIDED`: the round was voided during the run; the cashout confirmed before stands, the bet
 * that was still active is `REFUNDED`.
 */
export const STATE_SYNC_EXAMPLES = {
  NO_ROUND: { ...EMPTY_SYNC, round: null },
  BETTING: { ...EMPTY_SYNC, round: { state: 'BETTING' as const, ...LIVE_ROUND, closesAt: T0 + 6_000 } },
  RUNNING: SERVER_MESSAGE_EXAMPLES['state.sync'],
  CRASHED: {
    ...EMPTY_SYNC,
    serverTime: T0 + 22_000,
    round: { state: 'CRASHED' as const, ...LIVE_ROUND, startedAt: T0 + 6_000, crashPoint: 250, seed: FAKE_SEED },
  },
  SETTLED: {
    ...EMPTY_SYNC,
    serverTime: T0 + 24_500,
    round: {
      state: 'SETTLED' as const,
      ...LIVE_ROUND,
      startedAt: T0 + 6_000,
      voided: false,
      crashPoint: 250,
      seed: FAKE_SEED,
    },
  },
  AFTER_CASHOUT: {
    ...EMPTY_SYNC,
    serverTime: T0 + 26_000,
    round: {
      state: 'BETTING' as const,
      ...LIVE_ROUND,
      roundId: NEXT_ROUND_ID,
      seedHash: '12'.repeat(32),
      openedAtMs: T0 + 25_000,
      closesAt: T0 + 31_000,
    },
    previousRoundBets: [
      {
        betId: SECOND_BET_ID,
        roundId: ROUND_ID,
        slot: 2 as const,
        amount: 1_000,
        autoCashout: null,
        status: 'CASHED' as const,
        multiplier: 137,
        payout: 1_370,
      },
    ],
    balance: 25_370,
  },
  VOIDED: {
    ...EMPTY_SYNC,
    serverTime: T0 + 20_000,
    round: {
      state: 'SETTLED' as const,
      ...LIVE_ROUND,
      startedAt: T0 + 6_000,
      voided: true,
      crashPoint: 250,
      seed: FAKE_SEED,
    },
    bets: [
      {
        betId: BET_ID,
        roundId: ROUND_ID,
        slot: 1 as const,
        amount: 1_000,
        autoCashout: 250,
        status: 'REFUNDED' as const,
        multiplier: null,
        payout: null,
      },
      {
        betId: SECOND_BET_ID,
        roundId: ROUND_ID,
        slot: 2 as const,
        amount: 1_000,
        autoCashout: null,
        status: 'CASHED' as const,
        multiplier: 137,
        payout: 1_370,
      },
    ],
    balance: 24_370,
  },
} satisfies Record<string, StateSyncMessage>;
