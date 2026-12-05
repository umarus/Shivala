import { randomUUID } from 'node:crypto';

import { multiplierCentsAt, verifyRound } from '@shivala/fairness';
import { gameStateBroadcastSchema, opsRoomPauseRequestedSchema, opsRoomResumeRequestedSchema, roomPlayStateSchema, sessionOwnerKey } from '@shivala/protocol/multi-operator';
import type { RoomPlayState } from '@shivala/protocol/multi-operator';
import * as v from 'valibot';

import type { Deps } from '../context.js';
import type { Tx } from '../database.js';
import { sqlState } from '../database.js';
import { ApiError } from '../errors.js';
import type { HandlerInput } from '../server.js';
import { appendAudit, toInt, toMs, toMsOrNull } from '../users.js';
import { EPOCH_MS, decodeCursor, limitOf, operatorsInScope, pageFrom, playStates, queryOperator, requireOperator } from './common.js';

/**
 * Module A (live, rounds, pause and suspension) and the verification of a round (D5).
 * Never a crash point or a seed of a round that is not over (SPEC §3): the live screen reads
 * the PUBLIC snapshot of the room; the history reads rounds whose end is written.
 */

/** Hash of the connection counts a gateway publishes (`services/gateway`, `GATEWAY_PRESENCE_KEY_PREFIX`). */
export const GATEWAY_PRESENCE_KEY_PREFIX = 'shivala:gateway:presence:';

interface PublicSnapshot {
  readonly roundId: string;
  readonly state: 'BETTING' | 'RUNNING' | 'CRASHED' | 'SETTLED';
  readonly openedAtMs: number;
  readonly closesAtMs: number;
  readonly startedAtMs: number | null;
  readonly crashPointCents: number | null;
  readonly growthRatePerMs: number | null;
  /** Maximal multiplier of the round (the crash point never exceeds it). */
  readonly maxMultiplierCents: number | null;
}

/** Reads the fields of a public snapshot the screen needs; anything unreadable is "no round". */
export function readSnapshot(json: string | null): PublicSnapshot | null {
  if (json === null) return null;
  try {
    const raw = JSON.parse(json) as Record<string, unknown>;
    const state = raw['state'];
    if (typeof raw['roundId'] !== 'string' || (state !== 'BETTING' && state !== 'RUNNING' && state !== 'CRASHED' && state !== 'SETTLED')) return null;
    if (typeof raw['openedAtMs'] !== 'number' || typeof raw['closesAtMs'] !== 'number') return null;
    const config = raw['publicConfig'] as Record<string, unknown> | undefined;
    return {
      roundId: raw['roundId'],
      state,
      openedAtMs: raw['openedAtMs'],
      closesAtMs: raw['closesAtMs'],
      startedAtMs: typeof raw['startedAtMs'] === 'number' ? raw['startedAtMs'] : null,
      crashPointCents: typeof raw['crashPointCents'] === 'number' ? raw['crashPointCents'] : null,
      growthRatePerMs: typeof config?.['growthRatePerMs'] === 'number' ? config['growthRatePerMs'] : null,
      maxMultiplierCents: typeof raw['maxMultiplierCents'] === 'number' && Number.isSafeInteger(raw['maxMultiplierCents']) && raw['maxMultiplierCents'] >= 100 ? raw['maxMultiplierCents'] : null,
    };
  } catch {
    return null;
  }
}

function roomPlayStateOf(json: string | null, roomId: string, fallbackSinceMs: number): RoomPlayState {
  if (json !== null) {
    try {
      const parsed = v.safeParse(roomPlayStateSchema, JSON.parse(json));
      if (parsed.success) return parsed.output;
    } catch {
      // falls through
    }
  }
  return { roomId, state: 'OPEN', sinceMs: fallbackSinceMs, requestId: null, requestedBy: null };
}

/**
 * Time the engine is given to write the end of a round that reached its maximal multiplier: past
 * it, a snapshot still `RUNNING` is the last word of an engine that stopped (defect 3 of Inès).
 */
export const STALE_ROUND_GRACE_MS = 3_000;

/**
 * Public multiplier of a running round as the player's screen shows it, extrapolated from the
 * snapshot, NEVER above the maximal multiplier of the round (the crash point never is).
 * `null` when the round is not running, or when the snapshot is stale: the round would have
 * reached its maximum more than `STALE_ROUND_GRACE_MS` ago, so its engine has stopped writing.
 * The contract has no field for "engine silent" yet (request to Awa): `RUNNING` with a `null`
 * multiplier is how the screen learns it, and the service logs `live_round_stale`.
 */
export function publicMultiplier(snapshot: PublicSnapshot, nowMs: number): { readonly multiplierCents: number | null; readonly stale: boolean } {
  // A snapshot of the contract always carries its maximum; without one, nothing can be bounded: no multiplier.
  if (snapshot.state !== 'RUNNING' || snapshot.startedAtMs === null || snapshot.growthRatePerMs === null || snapshot.maxMultiplierCents === null) return { multiplierCents: null, stale: false };
  const elapsedMs = Math.max(0, nowMs - snapshot.startedAtMs);
  const ceiling = snapshot.maxMultiplierCents;
  try {
    if (multiplierCentsAt(Math.max(0, elapsedMs - STALE_ROUND_GRACE_MS), snapshot.growthRatePerMs) > ceiling) return { multiplierCents: null, stale: true };
    return { multiplierCents: Math.min(ceiling, Math.max(100, multiplierCentsAt(elapsedMs, snapshot.growthRatePerMs))), stale: false };
  } catch {
    // Beyond the safe integers: far past any maximum.
    return { multiplierCents: null, stale: true };
  }
}

async function connectionCounts(deps: Deps): Promise<Map<string, number>> {
  try {
    return await deps.redis.readPresence(GATEWAY_PRESENCE_KEY_PREFIX);
  } catch {
    return new Map();
  }
}

interface LiveFigures extends Record<string, unknown> {
  operator_id: string;
  bet_count: string;
  staked: string;
  payouts: string;
  active_exposure: string;
  exposure: string | null;
  exposure_cap: string | null;
  day_ggr: string;
  credits_pending: string;
  refused_due: string;
  refused_overdue: string;
}

/** A1, per operator of the scope: the round in progress and the day, from the database of the bets. */
async function liveFigures(tx: Tx, operatorIds: readonly string[], roundId: string | null): Promise<Map<string, LiveFigures>> {
  const rows = await tx.query<LiveFigures>(
    `SELECT o.id AS operator_id,
            (SELECT count(*) FROM bets b WHERE b.round_id = $2 AND b.operator_id = o.id AND b.status IN ('ACTIVE', 'CASHED', 'LOST')) AS bet_count,
            (SELECT coalesce(sum(b.amount), 0) FROM bets b WHERE b.round_id = $2 AND b.operator_id = o.id AND b.status IN ('ACTIVE', 'CASHED', 'LOST')) AS staked,
            (SELECT coalesce(sum(b.payout), 0) FROM bets b WHERE b.round_id = $2 AND b.operator_id = o.id AND b.status = 'CASHED') AS payouts,
            (SELECT coalesce(sum(b.exposure), 0) FROM bets b WHERE b.round_id = $2 AND b.operator_id = o.id AND b.status = 'ACTIVE') AS active_exposure,
            (SELECT e.exposure FROM round_exposure e WHERE e.round_id = $2 AND e.operator_id = o.id) AS exposure,
            (SELECT e.max_exposure FROM round_exposure e WHERE e.round_id = $2 AND e.operator_id = o.id) AS exposure_cap,
            (SELECT coalesce(sum(b.amount) - sum(coalesce(b.payout, 0)), 0)
               FROM bets b JOIN rounds r ON r.id = b.round_id
              WHERE b.operator_id = o.id AND b.status IN ('CASHED', 'LOST')
                AND (coalesce(r.crashed_at, r.voided_at) AT TIME ZONE o.time_zone)::date = (clock_timestamp() AT TIME ZONE o.time_zone)::date) AS day_ggr,
            (SELECT count(*) FROM wallet_tx w WHERE w.operator_id = o.id AND w.type = 'CREDIT' AND w.status = 'PENDING') AS credits_pending,
            (SELECT count(*) FROM refused_credits c WHERE c.operator_id = o.id
                AND NOT EXISTS (SELECT 1 FROM refused_credit_payouts p WHERE p.tx_id = c.tx_id)) AS refused_due,
            (SELECT count(*) FROM refused_credits c WHERE c.operator_id = o.id AND c.payout_due_at < clock_timestamp()
                AND NOT EXISTS (SELECT 1 FROM refused_credit_payouts p WHERE p.tx_id = c.tx_id)) AS refused_overdue
       FROM operators o WHERE o.id = ANY($1::text[])`,
    [operatorIds, roundId],
  );
  return new Map(rows.map((row) => [row.operator_id, row]));
}

async function operatorCap(tx: Tx, operatorId: string): Promise<number> {
  const [row] = await tx.query<{ value: unknown }>(
    `SELECT g.value FROM game_config g WHERE g.operator_id = $1 AND g.key = 'maxRoundExposure' AND g.valid_from <= clock_timestamp()
      ORDER BY g.valid_from DESC, g.id DESC LIMIT 1`,
    [operatorId],
  );
  return typeof row?.value === 'number' ? row.value : 0;
}

/** `liveDashboardSchema` for the user: its operators only; the platform total for a user of the platform only. */
export async function liveDashboard(input: HandlerInput): Promise<unknown> {
  const { deps, actor } = input;
  const roomId = deps.config.roomId;
  const nowMs = deps.nowMs();
  const reading = await deps.redis.readRoom(roomId);
  const snapshot = readSnapshot(reading.snapshot);
  const playState = roomPlayStateOf(reading.playState, roomId, nowMs);
  const presence = await connectionCounts(deps);
  const roundOpen = snapshot !== null && (snapshot.state === 'BETTING' || snapshot.state === 'RUNNING');
  const operators = await deps.db.inScope(actor.scope, async (tx) => {
    const rows = await operatorsInScope(tx, queryOperator(input));
    const ids = rows.map((row) => row.id);
    const figures = await liveFigures(tx, ids, roundOpen ? snapshot.roundId : null);
    const states = await playStates(tx, ids);
    const result = [];
    for (const operator of rows) {
      const figure = figures.get(operator.id);
      const state = states.get(operator.id);
      if (figure === undefined || state === undefined) continue;
      const staked = toInt(figure.staked);
      const payouts = toInt(figure.payouts);
      const currentResult = staked - payouts;
      result.push({
        operatorId: operator.id,
        currency: operator.currency,
        playState: state,
        connectedPlayers: presence.get(operator.id) ?? 0,
        betCount: toInt(figure.bet_count),
        staked,
        exposure: figure.exposure === null ? 0 : toInt(figure.exposure),
        exposureCap: figure.exposure_cap === null ? await operatorCap(tx, operator.id) : toInt(figure.exposure_cap),
        currentResult,
        worstCaseResult: currentResult - toInt(figure.active_exposure),
        dayGgrProvisional: toInt(figure.day_ggr) + (roundOpen ? currentResult : 0),
        creditsPending: toInt(figure.credits_pending),
        refusedCreditsDue: toInt(figure.refused_due),
        refusedCreditsOverdue: toInt(figure.refused_overdue),
        walletLatencyP95Ms: null,
      });
    }
    return result;
  });
  const multiplier = snapshot === null ? null : publicMultiplier(snapshot, nowMs);
  if (snapshot !== null && multiplier?.stale === true) deps.logger.warn('live_round_stale', { roomId, roundId: snapshot.roundId });
  return {
    asOfMs: nowMs,
    roomId,
    roomPlayState: playState.state,
    round:
      snapshot === null
        ? null
        : { roundId: snapshot.roundId, state: snapshot.state, openedAtMs: snapshot.openedAtMs, multiplierCents: multiplier?.multiplierCents ?? null, closesAtMs: snapshot.closesAtMs },
    operators,
    connectedPlayersTotal: actor.scope.kind === 'PLATFORM' ? [...presence.values()].reduce((sum, count) => sum + count, 0) : null,
  };
}

// ---------------------------------------------------------------------------
// A2: bets of the round in progress
// ---------------------------------------------------------------------------

interface BetRow extends Record<string, unknown> {
  id: string;
  round_id: string;
  operator_id: string;
  player_id: string;
  last_nickname: string | null;
  slot: number;
  currency: string;
  amount: string;
  auto_cashout: string | null;
  status: string;
  cashout_multiplier: string | null;
  payout: string | null;
  exposure: string;
  created_ms: string;
}

export const BET_COLUMNS = `b.id, b.round_id, b.operator_id, b.player_id, p.last_nickname, b.slot, b.currency, b.amount, b.auto_cashout, b.status,
  b.cashout_multiplier, b.payout, b.exposure, ${EPOCH_MS('b.created_at')} AS created_ms`;

/** A pseudo shown in the back-office: the last one the operator gave, or the player's identifier. */
export const displayNameOf = (nickname: string | null, playerId: string): string => {
  const name = (nickname ?? '').trim();
  const printable = [...name].every((character) => (character.codePointAt(0) ?? 0) >= 0x20 && character !== '\x7F');
  return name.length > 0 && name.length <= 32 && printable ? name : playerId.slice(0, 32);
};

export function betRowOf(row: BetRow) {
  return {
    betId: row.id,
    operatorId: row.operator_id,
    playerId: row.player_id,
    displayName: displayNameOf(row.last_nickname, row.player_id),
    slot: row.slot,
    currency: row.currency,
    amount: toInt(row.amount),
    autoCashoutCents: row.auto_cashout === null ? null : toInt(row.auto_cashout),
    status: row.status,
    cashoutMultiplierCents: row.cashout_multiplier === null ? null : toInt(row.cashout_multiplier),
    payout: row.payout === null ? null : toInt(row.payout),
    exposure: toInt(row.exposure),
  };
}

export type { BetRow };

export async function currentRoundBets(input: HandlerInput) {
  const { deps, actor } = input;
  const snapshot = readSnapshot((await deps.redis.readRoom(deps.config.roomId)).snapshot);
  const limit = limitOf(input);
  if (snapshot === null || (snapshot.state !== 'BETTING' && snapshot.state !== 'RUNNING')) return { items: [], nextCursor: null };
  const after = decodeCursor(input.query['cursor'], 2);
  const rows = await deps.db.inScope(actor.scope, (tx) =>
    tx.query<BetRow>(
      `SELECT ${BET_COLUMNS} FROM bets b LEFT JOIN players p ON p.operator_id = b.operator_id AND p.player_id = b.player_id
        WHERE b.round_id = $1 AND ($2::text IS NULL OR b.operator_id = $2) AND b.status <> 'CANCELLED'
          AND ($3::bigint IS NULL OR b.amount < $3 OR (b.amount = $3 AND b.id > $4))
        ORDER BY b.amount DESC, b.id LIMIT $5`,
      [snapshot.roundId, queryOperator(input), after?.[0] ?? null, after?.[1] ?? null, limit + 1],
    ),
  );
  return pageFrom(rows, limit, betRowOf, (row) => [toInt(row.amount), row.id]);
}

// ---------------------------------------------------------------------------
// A3 and C3: finished rounds with their figures per operator
// ---------------------------------------------------------------------------

interface RoundRow extends Record<string, unknown> {
  id: string;
  room_id: string;
  chain_index: string;
  seed_hash: string;
  opened_ms: string;
  ended_ms: string;
  house_edge_bps: number;
  max_multiplier_cents: string;
  crash_point: string;
  seed: string;
  voided: boolean;
  void_reason: string | null;
}

/** Columns granted to the back-office one by one: never `rounds.config`, never `SELECT *` (J6-M1). */
const ROUND_COLUMNS = `r.id, r.room_id, r.chain_index, r.seed_hash, ${EPOCH_MS('r.opened_at')} AS opened_ms, ${EPOCH_MS('coalesce(r.crashed_at, r.voided_at)')} AS ended_ms,
  r.house_edge_bps, r.max_multiplier_cents, r.crash_point, r.seed, r.voided, r.void_reason`;
/** A round whose outcome is public: its end is written and its seed revealed. */
const FINISHED = `r.seed IS NOT NULL AND r.crash_point IS NOT NULL AND (r.crashed_at IS NOT NULL OR r.voided_at IS NOT NULL)`;

async function perOperator(tx: Tx, roundIds: readonly string[], operatorId: string | null) {
  const rows = await tx.query<{ round_id: string; operator_id: string; currency: string; bet_count: string; turnover: string; payouts: string }>(
    `SELECT b.round_id, b.operator_id, b.currency, count(*) AS bet_count, sum(b.amount) AS turnover, sum(coalesce(b.payout, 0)) AS payouts
       FROM bets b WHERE b.round_id = ANY($1::text[]) AND b.status IN ('CASHED', 'LOST') AND ($2::text IS NULL OR b.operator_id = $2)
      GROUP BY b.round_id, b.operator_id, b.currency ORDER BY b.operator_id`,
    [roundIds, operatorId],
  );
  return (roundId: string) =>
    rows
      .filter((row) => row.round_id === roundId)
      .map((row) => {
        const turnover = toInt(row.turnover);
        const payouts = toInt(row.payouts);
        return { operatorId: row.operator_id, currency: row.currency, betCount: toInt(row.bet_count), turnover, payouts, ggr: turnover - payouts };
      });
}

function finishedRound(row: RoundRow, figures: ReturnType<Awaited<ReturnType<typeof perOperator>>>) {
  return {
    roundId: row.id,
    roomId: row.room_id,
    chainIndex: toInt(row.chain_index),
    openedAtMs: toInt(row.opened_ms),
    endedAtMs: toInt(row.ended_ms),
    houseEdgeBps: row.house_edge_bps,
    maxMultiplierCents: toInt(row.max_multiplier_cents),
    crashPointCents: toInt(row.crash_point),
    seed: row.seed,
    voided: row.voided,
    voidReason: row.void_reason,
    perOperator: figures,
  };
}

export async function rounds(input: HandlerInput) {
  const { deps, actor } = input;
  const limit = limitOf(input);
  const after = decodeCursor(input.query['cursor'], 1);
  return deps.db.inScope(actor.scope, async (tx) => {
    const rows = await tx.query<RoundRow>(
      `SELECT ${ROUND_COLUMNS} FROM rounds r WHERE r.room_id = $1 AND ${FINISHED} AND (NOT $2::boolean OR r.voided)
          AND ($3::bigint IS NULL OR r.chain_index < $3) ORDER BY r.chain_index DESC LIMIT $4`,
      [deps.config.roomId, input.query['voidedOnly'] === true, after?.[0] ?? null, limit + 1],
    );
    const figures = await perOperator(tx, rows.map((row) => row.id), queryOperator(input));
    return pageFrom(rows, limit, (row) => finishedRound(row, figures(row.id)), (row) => [toInt(row.chain_index)]);
  });
}

async function finishedRoundRow(tx: Tx, roundId: string): Promise<RoundRow> {
  const [row] = await tx.query<RoundRow>(`SELECT ${ROUND_COLUMNS} FROM rounds r WHERE r.id = $1 AND ${FINISHED}`, [roundId]);
  if (row === undefined) throw new ApiError('NOT_FOUND');
  return row;
}

export async function reportRound(input: HandlerInput) {
  const { deps, actor } = input;
  return deps.db.inScope(actor.scope, async (tx) => {
    const row = await finishedRoundRow(tx, input.params['roundId'] ?? '');
    return finishedRound(row, (await perOperator(tx, [row.id], null))(row.id));
  });
}

/** D5: the verdict of `verifyRound` (D-052) on the archived outcome of a finished round. */
export async function verifyRoundHandler(input: HandlerInput) {
  const { deps, actor } = input;
  const row = await deps.db.inScope(actor.scope, (tx) => finishedRoundRow(tx, input.params['roundId'] ?? ''));
  const archived = toInt(row.crash_point);
  let verdict: 'VERIFIED' | 'CHAIN_ONLY' | 'FAILED';
  let recomputed: number | null = null;
  try {
    const result = verifyRound({
      seed: row.seed,
      previousSeed: row.seed_hash,
      publicSalt: deps.config.publicSalt,
      houseEdgeBps: row.house_edge_bps,
      maxMultiplierCents: toInt(row.max_multiplier_cents),
      claimedCrashPointCents: archived,
    });
    verdict = result.verdict;
    recomputed = result.crashPointCents;
  } catch {
    verdict = 'FAILED';
  }
  return {
    roundId: row.id,
    roomId: row.room_id,
    chainIndex: toInt(row.chain_index),
    seedHash: row.seed_hash,
    seed: row.seed,
    houseEdgeBps: row.house_edge_bps,
    maxMultiplierCents: toInt(row.max_multiplier_cents),
    archivedCrashPointCents: archived,
    recomputedCrashPointCents: recomputed,
    voided: row.voided,
    verdict,
    publicVerificationUrl: `${deps.config.verificationPageUrl}?roundId=${encodeURIComponent(row.id)}`,
  };
}

// ---------------------------------------------------------------------------
// A4: pause of the room, suspension of an operator (one person, a reason: D-107)
// ---------------------------------------------------------------------------

function stateConflict(error: unknown): never {
  const { code, constraint } = sqlState(error);
  if (code === '23505') throw new ApiError('REQUEST_ID_CONFLICT');
  if (code === '23514' && constraint !== null && /alternate$/.test(constraint)) throw new ApiError('STATE_CONFLICT');
  throw error;
}

/**
 * Pause or resume of the room: an event of the base, an audit line, then the durable command of
 * the engine (`ops.room_*`, J6-K1) with a NEW `requestId` of the service, never written twice
 * (a replay of the client's `requestId` is answered from the replay store and writes nothing).
 * The answer is the state the engine wrote in `playState` when it carries this command;
 * otherwise (engine slower than the answer) the state asked for, at the API's clock.
 */
async function roomCommand(input: HandlerInput, kind: 'PAUSE' | 'RESUME') {
  const { deps, actor, body, clientAddress } = input;
  const roomId = input.params['roomId'] ?? '';
  if (roomId !== deps.config.roomId) throw new ApiError('NOT_FOUND');
  const reason = String(body['reason']);
  const requestId = String(body['requestId']);
  const engineRequestId = randomUUID();
  const requestedAtMs = deps.nowMs();
  const command =
    kind === 'PAUSE'
      ? v.parse(opsRoomPauseRequestedSchema, { type: 'ops.room_pause_requested', requestId: engineRequestId, roomId, requestedBy: actor.userId, reason, requestedAtMs })
      : v.parse(opsRoomResumeRequestedSchema, { type: 'ops.room_resume_requested', requestId: engineRequestId, roomId, requestedBy: actor.userId, reason, requestedAtMs });
  await deps.db
    .inScope(actor.scope, async (tx) => {
      await tx.query(`INSERT INTO game_state_events (room_id, event, reason, user_id, request_id) VALUES ($1, $2, $3, $4, $5)`, [
        roomId,
        kind === 'PAUSE' ? 'ROOM_PAUSED' : 'ROOM_RESUMED',
        reason,
        actor.userId,
        requestId,
      ]);
      await appendAudit(tx, {
        event: kind === 'PAUSE' ? 'PAUSE_ROOM' : 'RESUME_ROOM',
        actor,
        operatorId: null,
        objectType: 'room',
        objectId: roomId,
        reason,
        requestId,
        clientAddress,
      });
      // Inside the transaction: a command that cannot be written leaves no event and no audit line.
      await deps.redis.appendEngineCommand(roomId, JSON.stringify(command));
    })
    .catch(stateConflict);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const state = roomPlayStateOf((await deps.redis.readRoom(roomId)).playState, roomId, requestedAtMs);
    if (state.requestId === engineRequestId) return state;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return { roomId, state: kind === 'PAUSE' ? 'PAUSE_REQUESTED' : 'OPEN', sinceMs: requestedAtMs, requestId: engineRequestId, requestedBy: actor.userId };
}

export const pauseRoom = (input: HandlerInput) => roomCommand(input, 'PAUSE');
export const resumeRoom = (input: HandlerInput) => roomCommand(input, 'RESUME');

/**
 * Publishes a `game.state` of scope `OPERATOR` or `PLAYER` to the players concerned, after the
 * state is written (D-121, `GAME_STATE_PUBLICATION`: the back-office publishes these two, the
 * engine `ROOM`), checked by `gameStateBroadcastSchema` (the audience of its scope; never the
 * reason). The gateway tells the sessions (J6-Y1). A failure is logged; the state stays written,
 * and a gateway reads it again at the next opening of a session.
 */
export async function publishGameState(deps: Deps, envelope: unknown): Promise<void> {
  try {
    const checked = v.parse(gameStateBroadcastSchema, envelope);
    if (checked.message.scope === 'ROOM') throw new RangeError('game.state ROOM is published by the engine');
    await deps.redis.publishBroadcast(deps.config.roomId, JSON.stringify(checked));
  } catch {
    deps.logger.warn('game_state_publish_failed', {});
  }
}

async function operatorCommand(input: HandlerInput, kind: 'SUSPEND' | 'RESUME') {
  const { deps, actor, body, clientAddress } = input;
  const operatorId = input.params['operatorId'] ?? '';
  const reason = String(body['reason']);
  const requestId = String(body['requestId']);
  const state = await deps.db
    .inScope(actor.scope, async (tx) => {
      await requireOperator(tx, operatorId);
      await tx.query(`INSERT INTO game_state_events (operator_id, event, reason, user_id, request_id) VALUES ($1, $2, $3, $4, $5)`, [
        operatorId,
        kind === 'SUSPEND' ? 'OPERATOR_SUSPENDED' : 'OPERATOR_RESUMED',
        reason,
        actor.userId,
        requestId,
      ]);
      await appendAudit(tx, { event: kind === 'SUSPEND' ? 'SUSPEND_OPERATOR' : 'RESUME_OPERATOR', actor, operatorId, objectType: 'operator', objectId: operatorId, reason, requestId, clientAddress });
      const found = (await playStates(tx, [operatorId])).get(operatorId);
      if (found === undefined) throw new ApiError('NOT_FOUND');
      return found;
    })
    .catch(stateConflict);
  await publishGameState(deps, { audience: { kind: 'OPERATOR', operatorId }, message: { type: 'game.state', scope: 'OPERATOR', state: state.state, sinceMs: state.sinceMs } });
  return state;
}

export const suspendOperator = (input: HandlerInput) => operatorCommand(input, 'SUSPEND');
export const resumeOperator = (input: HandlerInput) => operatorCommand(input, 'RESUME');

/** Whether a player has a session open on a gateway (the holder key of J6-Y1; no secret in it). */
export async function isConnected(deps: Deps, operatorId: string, playerId: string): Promise<boolean> {
  return deps.redis.exists(sessionOwnerKey({ operatorId, playerId }));
}

export { toMsOrNull, toMs };
