import { CURRENCY_EXPONENTS, PROTOCOL_VERSION as PROTOCOL_VERSION_V7, protocolV8, splitPlayerStateBets } from '@shivala/protocol';
import type { OperatorPublicConfig, RecentRoundsResponse, VoidedRoundsResponse } from '@shivala/protocol';
import type {
  BetView,
  CancelBetResponse,
  DrawParameterScheduleResponse,
  PlaceBetResponse,
  PlayerStateResponse,
  PublicRoundSnapshot,
} from '@shivala/protocol/multi-operator';

import type { ServerMessageV8 } from './versions.js';

/**
 * The messages the gateway BUILDS (D-053, PROTOCOL.md §7.1), in protocol version 8 (§9): each
 * is a renaming of what a service answered — never a computation, never a rule of the game — and
 * each is validated against its schema before it leaves (`checked`). A message the schema
 * refuses is not sent. A client of version 7 receives the same message through `toVersion7`.
 */

type MessageOf<TType extends ServerMessageV8['type']> = Extract<ServerMessageV8, { type: TType }>;
export type Built<TType extends ServerMessageV8['type']> = MessageOf<TType> | null;

function checked<TType extends ServerMessageV8['type']>(type: TType, candidate: unknown): Built<TType> {
  const parsed = protocolV8.parseServerMessage(candidate);
  return parsed.ok && parsed.value.type === type ? (parsed.value as MessageOf<TType>) : null;
}

/** `PublicRoundSnapshot` (of a room) -> `round` of `state.sync`: fields renamed, `configVersion`, `roomId` and internal instants dropped. */
export function toSyncRound(snapshot: PublicRoundSnapshot): unknown {
  const live = {
    roundId: snapshot.roundId,
    seedHash: snapshot.seedHash,
    houseEdgeBps: snapshot.houseEdgeBps,
    maxMultiplierCents: snapshot.maxMultiplierCents,
    publicConfig: snapshot.publicConfig,
    openedAtMs: snapshot.openedAtMs,
  };
  switch (snapshot.state) {
    case 'BETTING':
      return { state: 'BETTING', ...live, closesAt: snapshot.closesAtMs };
    case 'RUNNING':
      return { state: 'RUNNING', ...live, startedAt: snapshot.startedAtMs };
    case 'CRASHED':
      return { state: 'CRASHED', ...live, startedAt: snapshot.startedAtMs, crashPoint: snapshot.crashPointCents, seed: snapshot.seed };
    case 'SETTLED':
      return { state: 'SETTLED', ...live, startedAt: snapshot.startedAtMs, voided: snapshot.voided, crashPoint: snapshot.crashPointCents, seed: snapshot.seed };
  }
}

const toPlayerBet = (bet: BetView): unknown => ({
  betId: bet.betId,
  roundId: bet.roundId,
  slot: bet.slot,
  amount: bet.amount,
  autoCashout: bet.autoCashoutCents,
  status: bet.status,
  multiplier: bet.cashoutMultiplierCents,
  payout: bet.payout,
});

/**
 * `state.sync` (PROTOCOL.md §5.12, §9.3). `player` was read BEFORE `snapshot`, so that a status
 * may lag behind the round and never be ahead of it. `walletBalance` is the balance read at the
 * wallet of the player's operator for the FIRST `state.sync` of a connection (D-073), `undefined`
 * otherwise. `operatorConfig` is the public configuration of the player's operator: a
 * configuration of another currency than the player's makes the message unbuildable.
 * `displayName` is the pseudo of the session (D-124).
 */
export function buildStateSync(input: {
  readonly player: PlayerStateResponse;
  readonly snapshot: PublicRoundSnapshot | null;
  readonly serverTime: number;
  readonly walletBalance?: number | undefined;
  readonly operatorConfig: OperatorPublicConfig;
  readonly gameState: protocolV8.GameState;
  /** The player's own pseudo, as his session holds it (the operator's, or `DISPLAY_NAME_FALLBACK`, D-124). */
  readonly displayName: string;
}): Built<'state.sync'> {
  const split = splitPlayerStateBets(input.player.bets, input.snapshot?.roundId ?? null);
  return checked('state.sync', {
    type: 'state.sync',
    protocolVersion: protocolV8.PROTOCOL_VERSION,
    serverTime: input.serverTime,
    round: input.snapshot === null ? null : toSyncRound(input.snapshot),
    bets: split.bets.map(toPlayerBet),
    previousRoundBets: split.previousRoundBets.map(toPlayerBet),
    balance: input.walletBalance ?? input.player.balance,
    currency: input.player.currency,
    currencyExponent: CURRENCY_EXPONENTS[input.player.currency],
    operatorConfig: input.operatorConfig,
    gameState: input.gameState,
    displayName: input.displayName,
  });
}

/** `history.rounds` (§6.8): `crashPointCents` renamed, everything else copied, in the order of the answer. Same form in both versions. */
export function buildHistoryRounds(recent: RecentRoundsResponse, openRoundId: string | null): Built<'history.rounds'> {
  return checked('history.rounds', {
    type: 'history.rounds',
    openRoundId,
    rounds: recent.rounds.filter((round) => round.roundId !== openRoundId).map(({ crashPointCents, ...rest }) => ({ ...rest, crashPoint: crashPointCents })),
  });
}

/** Answer to `bet.place` (§5.9, §5.10, §9.5): the HTTP answer of `placeBet` and the fields of the request. */
export function buildPlaceAnswer(request: { readonly requestId: string; readonly roundId: string; readonly slot: number }, response: PlaceBetResponse): Built<'bet.accepted'> | Built<'bet.rejected'> {
  if (response.outcome === 'ACCEPTED') {
    return checked('bet.accepted', {
      type: 'bet.accepted',
      requestId: request.requestId,
      betId: response.bet.betId,
      roundId: response.bet.roundId,
      slot: response.bet.slot,
      amount: response.bet.amount,
      autoCashout: response.bet.autoCashoutCents,
      balance: response.balance,
    });
  }
  return buildPlaceRefusal(request, response.code, response.betId, response.balance);
}

/** `bet.rejected` decided before any call (round never announced, game suspended...) or answered by the bets service. */
export function buildPlaceRefusal(
  request: { readonly requestId: string; readonly roundId: string; readonly slot: number },
  code: string,
  betId: string | null = null,
  balance: number | null = null,
): Built<'bet.rejected'> {
  return checked('bet.rejected', { type: 'bet.rejected', requestId: request.requestId, roundId: request.roundId, slot: request.slot, code, betId, balance });
}

/** Answer to `bet.cancel` (§6.1, §6.2). */
export function buildCancelAnswer(betId: string, response: CancelBetResponse): Built<'bet.cancelled'> | Built<'bet.cancel_rejected'> {
  if (response.outcome === 'ACCEPTED') {
    return checked('bet.cancelled', { type: 'bet.cancelled', betId: response.bet.betId, roundId: response.bet.roundId, balance: response.balance });
  }
  return checked('bet.cancel_rejected', { type: 'bet.cancel_rejected', betId, code: response.code });
}

/** `parameters.schedule` (§6.13): `changes` split by `asOfMs` into what is to come and what is in force. The limits are those of the player's operator. */
export function buildParametersSchedule(schedule: DrawParameterScheduleResponse, noticeMs: number): Built<'parameters.schedule'> {
  return checked('parameters.schedule', {
    type: 'parameters.schedule',
    asOfMs: schedule.asOfMs,
    noticeMs,
    current: schedule.current,
    currentLimits: schedule.currentLimits,
    pending: schedule.changes.filter((change) => change.effectiveAtMs > schedule.asOfMs),
    applied: schedule.changes.filter((change) => change.effectiveAtMs <= schedule.asOfMs),
  });
}

/** `voided.rounds` (§6.15): one page of the public log, the round in progress named and left out. */
export function buildVoidedRounds(page: VoidedRoundsResponse, beforeChainIndex: number | null, openRoundId: string | null): Built<'voided.rounds'> {
  return checked('voided.rounds', {
    type: 'voided.rounds',
    openRoundId,
    beforeChainIndex,
    rounds: page.rounds.filter((round) => round.roundId !== openRoundId).map(({ crashPointCents, ...rest }) => ({ ...rest, crashPoint: crashPointCents })),
    totals: page.totals,
  });
}

/** The version a frame of `session.open` announces: the two this gateway speaks. */
export const SPOKEN_PROTOCOL_VERSIONS = [PROTOCOL_VERSION_V7, protocolV8.PROTOCOL_VERSION] as const;
