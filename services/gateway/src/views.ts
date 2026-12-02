import { PROTOCOL_VERSION, openRoundIdOf, parseServerMessage, splitPlayerStateBets } from '@shivala/protocol';
import type {
  BetView,
  CancelBetResponse,
  DrawParameterScheduleResponse,
  PlaceBetResponse,
  PlayerStateResponse,
  PublicRoundSnapshot,
  RecentRoundsResponse,
  ServerMessage,
  VoidedRoundsResponse,
} from '@shivala/protocol';

/**
 * The messages the gateway BUILDS (D-053, PROTOCOL.md §7.1): each is a renaming of what a
 * service answered — never a computation, never a rule of the game — and each is validated
 * against its schema before it leaves (`checked`). A message the schema refuses is not sent.
 */

type MessageOf<TType extends ServerMessage['type']> = Extract<ServerMessage, { type: TType }>;
export type Built<TType extends ServerMessage['type']> = MessageOf<TType> | null;

function checked<TType extends ServerMessage['type']>(type: TType, candidate: unknown): Built<TType> {
  const parsed = parseServerMessage(candidate);
  return parsed.ok && parsed.value.type === type ? (parsed.value as MessageOf<TType>) : null;
}

/** `PublicRoundSnapshot` -> `round` of `state.sync`: fields renamed, `configVersion` and internal instants dropped. */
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
 * `state.sync` (PROTOCOL.md §5.12). `player` was read BEFORE `snapshot`, so that a status may
 * lag behind the round and never be ahead of it. `walletBalance` is the balance read at the
 * wallet for the FIRST `state.sync` of a connection (D-073), `undefined` otherwise: the balance
 * is then the last one the bets service knows.
 */
export function buildStateSync(input: {
  readonly player: PlayerStateResponse;
  readonly snapshot: PublicRoundSnapshot | null;
  readonly serverTime: number;
  readonly walletBalance?: number | undefined;
}): Built<'state.sync'> {
  const split = splitPlayerStateBets(input.player.bets, input.snapshot?.roundId ?? null);
  return checked('state.sync', {
    type: 'state.sync',
    protocolVersion: PROTOCOL_VERSION,
    serverTime: input.serverTime,
    round: input.snapshot === null ? null : toSyncRound(input.snapshot),
    bets: split.bets.map(toPlayerBet),
    previousRoundBets: split.previousRoundBets.map(toPlayerBet),
    balance: input.walletBalance ?? input.player.balance,
  });
}

/** `history.rounds` (§6.8): `crashPointCents` renamed, everything else copied, in the order of the answer. */
export function buildHistoryRounds(recent: RecentRoundsResponse, sync: MessageOf<'state.sync'>): Built<'history.rounds'> {
  const openRoundId = openRoundIdOf(sync);
  return checked('history.rounds', {
    type: 'history.rounds',
    openRoundId,
    rounds: recent.rounds.filter((round) => round.roundId !== openRoundId).map(({ crashPointCents, ...rest }) => ({ ...rest, crashPoint: crashPointCents })),
  });
}

/** Answer to `bet.place` (§5.9, §5.10): the HTTP answer of `placeBet` and the fields of the request. */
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
  return checked('bet.rejected', {
    type: 'bet.rejected',
    requestId: request.requestId,
    roundId: request.roundId,
    slot: request.slot,
    code: response.code,
    betId: response.betId,
    balance: response.balance,
  });
}

/** Answer to `bet.cancel` (§6.1, §6.2). */
export function buildCancelAnswer(betId: string, response: CancelBetResponse): Built<'bet.cancelled'> | Built<'bet.cancel_rejected'> {
  if (response.outcome === 'ACCEPTED') {
    return checked('bet.cancelled', { type: 'bet.cancelled', betId: response.bet.betId, roundId: response.bet.roundId, balance: response.balance });
  }
  return checked('bet.cancel_rejected', { type: 'bet.cancel_rejected', betId, code: response.code });
}

/** `parameters.schedule` (§6.13): `changes` split by `asOfMs` into what is to come and what is in force. */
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
