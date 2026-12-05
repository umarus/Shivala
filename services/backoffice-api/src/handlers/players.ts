import { refusedCreditPayoutDueAtMs } from '@shivala/protocol';
import { deriveTxId } from '@shivala/protocol';
import type { RefusedCredit } from '@shivala/protocol/multi-operator';

import { sqlState } from '../database.js';
import type { Tx } from '../database.js';
import { ApiError, unavailable } from '../errors.js';
import type { HandlerInput } from '../server.js';
import { appendAudit, toInt, toMs } from '../users.js';
import { EPOCH_MS, decodeCursor, limitOf, pageFrom, queryOperator, requireOperator } from './common.js';
import { BET_COLUMNS, betRowOf, displayNameOf, isConnected, publishGameState } from './live.js';
import type { BetRow } from './live.js';

/**
 * Module D: players and customer service. The game holds no identity and no balance (SPEC §6):
 * an opaque identifier and the last pseudo the operator gave. Every read of a player is written
 * in the audit log by the server (`SENSITIVE_READ`).
 */

interface PlayerRow extends Record<string, unknown> {
  operator_id: string;
  player_id: string;
  last_nickname: string | null;
  first_ms: string;
  last_ms: string;
  blocked: boolean | null;
}

const PLAYER_SELECT = `
  SELECT p.operator_id, p.player_id, p.last_nickname, ${EPOCH_MS('p.first_seen_at')} AS first_ms, ${EPOCH_MS('p.last_seen_at')} AS last_ms, s.blocked
    FROM players p LEFT JOIN player_block_states s ON s.operator_id = p.operator_id AND s.player_id = p.player_id`;

/** D1: by identifier (exact), bet, round, or the beginning of the pseudo; limited to the scope. */
export async function searchPlayers(input: HandlerInput) {
  const { deps, actor, query } = input;
  const limit = limitOf(input);
  const after = decodeCursor(query['cursor'], 2);
  const prefix = typeof query['displayNamePrefix'] === 'string' ? `${query['displayNamePrefix'].replace(/[\\%_]/g, (character) => `\\${character}`)}%` : null;
  const rows = await deps.db.inScope(actor.scope, (tx) =>
    tx.query<PlayerRow>(
      `${PLAYER_SELECT}
        WHERE ($1::text IS NULL OR p.operator_id = $1)
          AND ($2::text IS NULL OR p.player_id = $2)
          AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM bets b WHERE b.id = $3 AND b.operator_id = p.operator_id AND b.player_id = p.player_id))
          AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM bets b WHERE b.round_id = $4 AND b.operator_id = p.operator_id AND b.player_id = p.player_id))
          AND ($5::text IS NULL OR p.last_nickname ILIKE $5)
          AND ($6::text IS NULL OR (p.operator_id, p.player_id) > ($6, $7))
        ORDER BY p.operator_id, p.player_id LIMIT $8`,
      [queryOperator(input), query['playerId'] ?? null, query['betId'] ?? null, query['roundId'] ?? null, prefix, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
    ),
  );
  return pageFrom(
    rows,
    limit,
    (row) => ({ operatorId: row.operator_id, playerId: row.player_id, displayName: displayNameOf(row.last_nickname, row.player_id), lastSeenAtMs: toInt(row.last_ms), blocked: row.blocked === true }),
    (row) => [row.operator_id, row.player_id],
  );
}

async function requirePlayer(tx: Tx, operatorId: string, playerId: string): Promise<PlayerRow> {
  const [row] = await tx.query<PlayerRow>(`${PLAYER_SELECT} WHERE p.operator_id = $1 AND p.player_id = $2`, [operatorId, playerId]);
  if (row === undefined) throw new ApiError('NOT_FOUND');
  return row;
}

async function blockState(tx: Tx, operatorId: string, playerId: string, firstSeenMs: number) {
  const [row] = await tx.query<{ blocked: boolean; since: Date; changed_by: string; reason: string }>(
    `SELECT blocked, since, changed_by, reason FROM player_block_states WHERE operator_id = $1 AND player_id = $2`,
    [operatorId, playerId],
  );
  if (row === undefined) return { operatorId, playerId, blocked: false, sinceMs: firstSeenMs, changedBy: null, reason: null };
  return { operatorId, playerId, blocked: row.blocked, sinceMs: toMs(row.since), changedBy: row.changed_by, reason: row.reason };
}

/** D2: the sheet. Totals over every counted bet of the player (BACKOFFICE.md §6.1), from its first day to today, in its operator's time zone. */
export async function playerSheet(input: HandlerInput) {
  const { deps, actor } = input;
  const operatorId = input.params['operatorId'] ?? '';
  const playerId = input.params['playerId'] ?? '';
  const sheet = await deps.db.inScope(actor.scope, async (tx) => {
    const operator = await requireOperator(tx, operatorId);
    const player = await requirePlayer(tx, operatorId, playerId);
    const [totals] = await tx.query<{ turnover: string; payouts: string; bet_count: string; first_day: string; today: string; notes: string }>(
      `SELECT coalesce(sum(b.amount), 0) AS turnover, coalesce(sum(b.payout), 0) AS payouts, count(b.id) AS bet_count,
              to_char(p.first_seen_at AT TIME ZONE $3, 'YYYY-MM-DD') AS first_day, to_char(clock_timestamp() AT TIME ZONE $3, 'YYYY-MM-DD') AS today,
              (SELECT count(*) FROM player_notes n WHERE n.operator_id = p.operator_id AND n.player_id = p.player_id) AS notes
         FROM players p LEFT JOIN bets b ON b.operator_id = p.operator_id AND b.player_id = p.player_id AND b.status IN ('CASHED', 'LOST')
        WHERE p.operator_id = $1 AND p.player_id = $2 GROUP BY p.operator_id, p.player_id, p.first_seen_at`,
      [operatorId, playerId, operator.time_zone],
    );
    const turnover = toInt(totals?.turnover ?? 0);
    const payouts = toInt(totals?.payouts ?? 0);
    const today = totals?.today ?? '1970-01-01';
    return {
      operatorId,
      playerId,
      displayName: displayNameOf(player.last_nickname, playerId),
      currency: operator.currency,
      firstSeenAtMs: toInt(player.first_ms),
      lastSeenAtMs: toInt(player.last_ms),
      connected: false,
      totals: { from: (totals?.first_day ?? today) <= today ? (totals?.first_day ?? today) : today, to: today, turnover, payouts, ggr: turnover - payouts, betCount: toInt(totals?.bet_count ?? 0) },
      block: await blockState(tx, operatorId, playerId, toInt(player.first_ms)),
      // Reports of suspicious cashouts (D-028): J3-M3 not delivered; none exists.
      suspicionReports: 0,
      noteCount: toInt(totals?.notes ?? 0),
    };
  });
  return { ...sheet, connected: await isConnected(deps, operatorId, playerId).catch(() => false) };
}

interface MovementRow extends Record<string, unknown> {
  bet_id: string;
  type: string;
  status: string;
  attempts: number;
  wallet_code: string | null;
}

export async function playerBets(input: HandlerInput) {
  const { deps, actor } = input;
  const operatorId = input.params['operatorId'] ?? '';
  const playerId = input.params['playerId'] ?? '';
  const limit = limitOf(input);
  const after = decodeCursor(input.query['cursor'], 2);
  return deps.db.inScope(actor.scope, async (tx) => {
    await requirePlayer(tx, operatorId, playerId);
    const rows = await tx.query<BetRow>(
      `SELECT ${BET_COLUMNS} FROM bets b LEFT JOIN players p ON p.operator_id = b.operator_id AND p.player_id = b.player_id
        WHERE b.operator_id = $1 AND b.player_id = $2
          AND ($3::bigint IS NULL OR ${EPOCH_MS('b.created_at')} < $3 OR (${EPOCH_MS('b.created_at')} = $3 AND b.id > $4))
        ORDER BY b.created_at DESC, b.id LIMIT $5`,
      [operatorId, playerId, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
    );
    const movements = await tx.query<MovementRow>(
      `SELECT w.bet_id, w.type, w.status, w.attempts, w.wallet_code FROM wallet_tx w WHERE w.bet_id = ANY($1::text[]) ORDER BY w.created_at, w.tx_id`,
      [rows.slice(0, limit).map((row) => row.id)],
    );
    return pageFrom(
      rows,
      limit,
      (row) => ({
        ...betRowOf(row),
        roundId: row.round_id,
        placedAtMs: toInt(row.created_ms),
        movements: movements
          .filter((movement) => movement.bet_id === row.id)
          .map((movement) => ({
            type: movement.type,
            status: movement.status,
            attempts: movement.attempts,
            walletCode: movement.wallet_code !== null && /^[A-Z][A-Z0-9_]{0,63}$/.test(movement.wallet_code) ? movement.wallet_code : null,
          })),
      }),
      (row) => [toInt(row.created_ms), row.id],
    );
  });
}

/**
 * D2: the balance lives at the operator's wallet; the bets service reads it with the wallet key
 * of the operator, which the back-office API never holds (`playerBalance` of
 * `BETS_OPS_API_ADDITIONS`, D-126). `503` while the bets service does not serve the route or the
 * wallet does not answer; `404` when the wallet does not know the player. The reading is audited
 * by the server (`READ_PLAYER_BALANCE`, sensitive).
 */
export async function playerBalance(input: HandlerInput) {
  const { deps, actor } = input;
  const operatorId = input.params['operatorId'] ?? '';
  const playerId = input.params['playerId'] ?? '';
  const operator = await deps.db.inScope(actor.scope, (tx) => requireOperator(tx, operatorId));
  const answer = await deps.ops.playerBalance({ operatorId, playerId });
  if (answer === null || answer.outcome === 'WALLET_UNAVAILABLE') return unavailable();
  if (answer.outcome === 'PLAYER_NOT_FOUND') throw new ApiError('NOT_FOUND');
  // An answer for another player or in another currency is a defect of the bets service: never shown.
  if (answer.operatorId !== operatorId || answer.playerId !== playerId || answer.currency !== operator.currency) {
    deps.logger.error('player_balance_mismatch', { operatorId });
    return unavailable();
  }
  return { operatorId, playerId, currency: answer.currency, balance: answer.balance, readAtMs: answer.readAtMs };
}

/** D3: block a player in this game (one person, a reason, D-107). The gateway tells the player's session. */
export async function blockPlayer(input: HandlerInput) {
  const { deps, actor, body, clientAddress } = input;
  const operatorId = input.params['operatorId'] ?? '';
  const playerId = input.params['playerId'] ?? '';
  const reason = String(body['reason']);
  const requestId = String(body['requestId']);
  const state = await deps.db
    .inScope(actor.scope, async (tx) => {
      const player = await requirePlayer(tx, operatorId, playerId);
      await tx.query(`INSERT INTO player_blocks (operator_id, player_id, blocked, reason, user_id, request_id) VALUES ($1, $2, true, $3, $4, $5)`, [
        operatorId,
        playerId,
        reason,
        actor.userId,
        requestId,
      ]);
      await appendAudit(tx, { event: 'BLOCK_PLAYER', actor, operatorId, objectType: 'player', objectId: playerId, reason, requestId, clientAddress });
      return blockState(tx, operatorId, playerId, toInt(player.first_ms));
    })
    .catch((error: unknown) => {
      const { code, constraint } = sqlState(error);
      if (code === '23505') throw new ApiError('REQUEST_ID_CONFLICT');
      if (constraint === 'player_blocks_alternate') throw new ApiError('STATE_CONFLICT');
      throw error;
    });
  await publishGameState(deps, { audience: { kind: 'PLAYER', operatorId, playerId }, message: { type: 'game.state', scope: 'PLAYER', state: 'EXCLUDED', sinceMs: state.sinceMs } });
  return state;
}

export async function playerNotes(input: HandlerInput) {
  const { deps, actor } = input;
  const operatorId = input.params['operatorId'] ?? '';
  const playerId = input.params['playerId'] ?? '';
  const limit = limitOf(input);
  const after = decodeCursor(input.query['cursor'], 1);
  return deps.db.inScope(actor.scope, async (tx) => {
    await requirePlayer(tx, operatorId, playerId);
    const rows = await tx.query<{ id: string; request_id: string; user_id: string; at_ms: string; text: string }>(
      `SELECT id::text AS id, request_id, user_id, ${EPOCH_MS('created_at')} AS at_ms, text FROM player_notes
        WHERE operator_id = $1 AND player_id = $2 AND ($3::bigint IS NULL OR id < $3) ORDER BY id DESC LIMIT $4`,
      [operatorId, playerId, after?.[0] ?? null, limit + 1],
    );
    return pageFrom(rows, limit, (row) => ({ noteId: row.request_id, authorId: row.user_id, atMs: toInt(row.at_ms), text: row.text }), (row) => [toInt(row.id)]);
  });
}

export async function addPlayerNote(input: HandlerInput) {
  const { deps, actor, body, clientAddress } = input;
  const operatorId = input.params['operatorId'] ?? '';
  const playerId = input.params['playerId'] ?? '';
  const requestId = String(body['requestId']);
  return deps.db
    .inScope(actor.scope, async (tx) => {
      await requirePlayer(tx, operatorId, playerId);
      const [row] = await tx.query<{ at_ms: string }>(
        `INSERT INTO player_notes (operator_id, player_id, text, user_id, request_id) VALUES ($1, $2, $3, $4, $5) RETURNING ${EPOCH_MS('created_at')} AS at_ms`,
        [operatorId, playerId, String(body['text']), actor.userId, requestId],
      );
      // The text of a note is not copied into the audit line: its place is the file, bounded, with its warning.
      await appendAudit(tx, { event: 'ADD_PLAYER_NOTE', actor, operatorId, objectType: 'player_note', objectId: requestId, requestId, clientAddress });
      return { noteId: requestId, authorId: actor.userId, atMs: toInt(row?.at_ms ?? 0), text: String(body['text']) };
    })
    .catch((error: unknown) => {
      if (sqlState(error).code === '23505') throw new ApiError('REQUEST_ID_CONFLICT');
      throw error;
    });
}

interface RefusedRow extends Record<string, unknown> {
  tx_id: string;
  bet_id: string;
  round_id: string;
  operator_id: string;
  player_id: string;
  currency: 'XOF' | 'EUR' | 'USD';
  amount: string;
  wallet_refusal_code: string;
  refused_ms: string;
  paid_ms: string | null;
  payment_reference: string | null;
}

export function refusedCreditOf(row: RefusedRow): RefusedCredit {
  const refusedAtMs = toInt(row.refused_ms);
  const paid = row.paid_ms !== null;
  return {
    betId: row.bet_id,
    roundId: row.round_id,
    operatorId: row.operator_id,
    playerId: row.player_id,
    txId: deriveTxId(row.bet_id, 'CREDIT'),
    currency: row.currency,
    amount: toInt(row.amount),
    walletRefusalCode: row.wallet_refusal_code,
    refusedAtMs,
    payoutDueAtMs: refusedCreditPayoutDueAtMs(refusedAtMs),
    status: paid ? 'PAID' : 'DUE',
    paidAtMs: paid ? toInt(row.paid_ms ?? '0') : null,
    paymentReference: paid ? row.payment_reference : null,
  };
}

/** D4: the gains to pay of D-066 (due first, then paid), in the scope. */
export async function refusedCredits(input: HandlerInput) {
  const { deps, actor } = input;
  const limit = limitOf(input);
  const after = decodeCursor(input.query['cursor'], 3);
  const rows = await deps.db.inScope(actor.scope, (tx) =>
    tx.query<RefusedRow & { paid_rank: number }>(
      `SELECT c.tx_id, c.bet_id, c.round_id, c.operator_id, c.player_id, c.currency, c.amount, c.wallet_refusal_code,
              ${EPOCH_MS('c.refused_at')} AS refused_ms, ${EPOCH_MS('p.paid_at')} AS paid_ms, p.payment_reference,
              CASE WHEN p.tx_id IS NULL THEN 0 ELSE 1 END AS paid_rank
         FROM refused_credits c LEFT JOIN refused_credit_payouts p ON p.tx_id = c.tx_id
        WHERE ($1::text IS NULL OR c.operator_id = $1)
          AND ($2::int IS NULL OR (CASE WHEN p.tx_id IS NULL THEN 0 ELSE 1 END, ${EPOCH_MS('c.refused_at')}, c.tx_id) > ($2, $3::bigint, $4))
        ORDER BY paid_rank, c.refused_at, c.tx_id LIMIT $5`,
      [queryOperator(input), after?.[0] ?? null, after?.[1] ?? null, after?.[2] ?? null, limit + 1],
    ),
  );
  return pageFrom(rows, limit, refusedCreditOf, (row) => [row.paid_rank, toInt(row.refused_ms), row.tx_id]);
}

/**
 * Records the payment of a refused gain (D-066). The rule of money stays in the bets service
 * (`recordRefusedCreditPayout` of `BETS_OPS_API`, J6-M3); until it serves it: `503`.
 */
export async function recordRefusedCreditPayout(input: HandlerInput) {
  const { deps, actor, body, clientAddress } = input;
  const operatorId = input.params['operatorId'] ?? '';
  const betId = input.params['betId'] ?? '';
  const requestId = String(body['requestId']);
  await deps.db.inScope(actor.scope, async (tx) => {
    const found = await tx.query(`SELECT 1 FROM refused_credits WHERE operator_id = $1 AND bet_id = $2`, [operatorId, betId]);
    if (found.length === 0) throw new ApiError('NOT_FOUND');
  });
  const outcome = await deps.ops.recordRefusedCreditPayout({ requestId, operatorId, betId, paymentReference: String(body['paymentReference']), recordedBy: actor.userId });
  if (outcome === null) return unavailable();
  if (outcome.outcome === 'REJECTED') throw new ApiError(outcome.code === 'NOT_FOUND' ? 'NOT_FOUND' : 'STATE_CONFLICT');
  await deps.db.inScope(actor.scope, (tx) =>
    appendAudit(tx, { event: 'RECORD_REFUSED_CREDIT_PAYOUT', actor, operatorId, objectType: 'refused_credit', objectId: betId, requestId, clientAddress }),
  );
  return outcome.refusedCredit;
}
