import { TEST_OPERATOR_GAME_CONFIGS, TEST_ROOM_GAME_CONFIG, toOperatorPublicConfig, toRoomPublicConfig } from '../../shared/config-scopes.js';
import { CLIENT_MESSAGE_EXAMPLES as V7_CLIENT, SERVER_MESSAGE_EXAMPLES as V7_SERVER } from '../examples.js';
import { PROTOCOL_VERSION } from './messages.js';
import type { ClientMessage, ServerMessage, StateSyncMessage } from './messages.js';

/**
 * One valid example per version 8 message. Fictitious values. The player is one of the
 * operator `demo-eur`: every amount is in euro CENTS (1 000 = 10,00 €), the limits are the test
 * values of `demo-eur` (`TEST_OPERATOR_GAME_CONFIGS`). The feed shows a bet of another operator
 * of the room, in francs: the feed is common (Q-36).
 */

const T0 = 1_795_000_000_000;
const ROUND_ID = 'r-000042';
const BET_ID = '3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11';
const PLACE_REQUEST_ID = 'c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70';
/** 43 base64url characters: the form of a launch ticket. Fictitious. */
const TICKET = 'Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0Z2FyYnk';

const LIVE_ROUND = {
  roundId: ROUND_ID,
  seedHash: 'ab'.repeat(32),
  houseEdgeBps: TEST_ROOM_GAME_CONFIG.houseEdgeBps,
  maxMultiplierCents: TEST_ROOM_GAME_CONFIG.maxMultiplierCents,
  publicConfig: toRoomPublicConfig(TEST_ROOM_GAME_CONFIG),
  openedAtMs: T0,
} as const;

type ExamplesOf<TMessage extends { type: string }> = {
  readonly [TType in TMessage['type']]: Extract<TMessage, { type: TType }>;
};

export const CLIENT_MESSAGE_EXAMPLES = {
  ...V7_CLIENT,
  'bet.place': { ...V7_CLIENT['bet.place'], amount: 1_234 },
  'session.open': {
    type: 'session.open',
    protocolVersion: PROTOCOL_VERSION,
    operatorId: 'demo-eur',
    credential: { kind: 'TICKET', ticket: TICKET },
  },
} as const satisfies ExamplesOf<ClientMessage>;

/** The other credential: the operator's token handed to the page (`postMessage`). */
export const SESSION_OPEN_WITH_TOKEN_EXAMPLE = {
  type: 'session.open',
  protocolVersion: PROTOCOL_VERSION,
  operatorId: 'demo-xof',
  credential: { kind: 'TOKEN', token: 'opaque-session-token-issued-by-the-operator' },
} as const satisfies ClientMessage;

export const SERVER_MESSAGE_EXAMPLES = {
  ...V7_SERVER,
  'round.betting': { type: 'round.betting', ...LIVE_ROUND, closesAt: T0 + 6_000 },
  // A bet of a player of ANOTHER operator of the room, in francs: no operator is named.
  'feed.bet': { type: 'feed.bet', roundId: ROUND_ID, player: 'K***i', currency: 'XOF', amount: 5_000 },
  // 12,34 € cashed at 1.37x: 16,90 € (rounded down to the cent, D-114).
  'feed.cashout': { type: 'feed.cashout', roundId: ROUND_ID, player: 'A***a', currency: 'EUR', amount: 1_234, multiplier: 137, payout: 1_690 },
  'bet.rejected': { ...V7_SERVER['bet.rejected'], code: 'GAME_SUSPENDED', balance: null },
  'state.sync': {
    type: 'state.sync',
    protocolVersion: PROTOCOL_VERSION,
    serverTime: T0 + 9_500,
    round: { state: 'RUNNING', ...LIVE_ROUND, startedAt: T0 + 6_000 },
    bets: [
      { betId: BET_ID, roundId: ROUND_ID, slot: 1, amount: 1_234, autoCashout: 250, status: 'ACTIVE', multiplier: null, payout: null },
    ],
    previousRoundBets: [],
    // 4 987,66 €
    balance: 498_766,
    currency: 'EUR',
    currencyExponent: 2,
    operatorConfig: toOperatorPublicConfig(TEST_OPERATOR_GAME_CONFIGS['demo-eur']),
    gameState: { room: 'OPEN', operator: 'ACTIVE', player: 'ACTIVE' },
    displayName: 'Jane D.',
  },
  error: { type: 'error', code: 'PLAYER_EXCLUDED', requestId: PLACE_REQUEST_ID },
  'game.state': { type: 'game.state', scope: 'OPERATOR', state: 'SUSPENDED', sinceMs: T0 + 12_000 },
} as const satisfies ExamplesOf<ServerMessage>;

/** The two other scopes of `game.state`. */
export const GAME_STATE_EXAMPLES = {
  ROOM: { type: 'game.state', scope: 'ROOM', state: 'PAUSE_REQUESTED', sinceMs: T0 + 3_000 },
  OPERATOR: SERVER_MESSAGE_EXAMPLES['game.state'],
  PLAYER: { type: 'game.state', scope: 'PLAYER', state: 'EXCLUDED', sinceMs: T0 + 4_000 },
} as const satisfies Record<string, ServerMessage>;

/** `state.sync` of a player of `demo-xof`, between two rounds, operator suspended. */
export const STATE_SYNC_XOF_SUSPENDED_EXAMPLE = {
  type: 'state.sync',
  protocolVersion: PROTOCOL_VERSION,
  serverTime: T0,
  round: null,
  bets: [],
  previousRoundBets: [],
  balance: 5_000_000,
  currency: 'XOF',
  currencyExponent: 0,
  operatorConfig: toOperatorPublicConfig(TEST_OPERATOR_GAME_CONFIGS['demo-xof']),
  gameState: { room: 'OPEN', operator: 'SUSPENDED', player: 'ACTIVE' },
} as const satisfies StateSyncMessage;
