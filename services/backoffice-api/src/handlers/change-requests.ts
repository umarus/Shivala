import { DRAW_PARAMETER_NOTICE_MS, OPERATOR_RANGED_GAME_CONFIG_KEYS, ROOM_NOTICE_BOUND_GAME_CONFIG_KEYS, isNoticeBoundGameConfigKey } from '@shivala/protocol';
import type { GameConfigKey, OperatorAllowedRanges } from '@shivala/protocol';
import {
  BACKOFFICE_ACTIONS,
  ROOM_DRAW_PARAMETER_OPERATOR_NOTICE_MS,
  changeRequestAction,
  earliestSettingEffectiveAtMs,
  mayApprove,
  mayPerform,
} from '@shivala/protocol/backoffice';
import type { ActionTarget, BackofficeAction, ChangeRequest, ChangeRequestPayload } from '@shivala/protocol/backoffice';

import type { Deps } from '../context.js';
import type { Tx } from '../database.js';
import { PLATFORM, sqlState } from '../database.js';
import { ApiError } from '../errors.js';
import { isReauthenticated } from '../auth.js';
import type { HandlerInput } from '../server.js';
import type { Actor } from '../users.js';
import { appendAudit, auditValue, loadUser, toInt, toMsOrNull } from '../users.js';
import { EPOCH_MS, allowedRanges, configValues, configInForce, decodeCursor, limitOf, pageFrom, queryOperator, requireOperator } from './common.js';
import { publishGameState } from './live.js';

/**
 * Requests at two people (D-108, BACKOFFICE.md §4.3): proposed by one, approved by ANOTHER who
 * holds the right at the instant of approval and has just given a code again; refused with a
 * reason; withdrawn by its author; expired after 72 hours (`sweepExpiredRequests`). The
 * database refuses that an author decides their own request; the API says it first
 * (`OWN_REQUEST`).
 *
 * What an approval does, per kind of request (the effect and the decision in ONE transaction):
 * - SETTING: the 30 days owed to the operators for a draw parameter of the room
 *   (`OPERATOR_NOTICE_TOO_SHORT`, D-117) and the allowed ranges are checked here; the change is
 *   applied by the bets service (`applyConfigChange`, J6-M3), which the database holds to the 24
 *   hours of the players. Until J6-M3 serves that route: `503`, nothing approved.
 * - ALLOWED_RANGES, PLATFORM_FEE, FX_RATE, OPERATOR_STATUS, OPERATOR_WALLET, PLAYER_UNBLOCK,
 *   ROLE_ASSIGNMENT, ROLE_REMOVAL, SECOND_FACTOR_RESET: written by the API in its tables.
 * - KEY_ROTATION: the approval AUTHORISES the rotation and writes it to the audit log; it calls
 *   nothing (D-127: no wallet or launcher secret goes through the back-office; the key is
 *   installed by the operation procedure).
 * - OPERATOR_CREATION: the operator written by the API, then its first configuration by the
 *   bets service (`initializeOperatorConfig`, D-126), then the decision (`approveOperatorCreation`).
 */

interface RequestRow extends Record<string, unknown> {
  id: string;
  operator_id: string | null;
  kind: string;
  payload: ChangeRequestPayload;
  reason: string;
  proposed_by: string;
  proposed_ms: string;
  expires_ms: string;
  expired: boolean;
  decision: 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'EXPIRED' | null;
  decided_by: string | null;
  decided_ms: string | null;
  refusal_reason: string | null;
  announced_ms: string | null;
  effective_ms: string | null;
}

const REQUEST_SELECT = `
  SELECT r.id, r.operator_id, r.kind, r.payload, r.reason, r.proposed_by, ${EPOCH_MS('r.proposed_at')} AS proposed_ms, ${EPOCH_MS('r.expires_at')} AS expires_ms,
         r.expires_at <= clock_timestamp() AS expired, d.decision, d.decided_by, ${EPOCH_MS('d.decided_at')} AS decided_ms, d.refusal_reason,
         ${EPOCH_MS('d.announced_at')} AS announced_ms, ${EPOCH_MS('d.effective_at')} AS effective_ms
    FROM change_requests r LEFT JOIN change_request_decisions d ON d.change_request_id = r.id`;

const ms = (value: string | null): number | null => (value === null ? null : toInt(value));

export function requestOf(row: RequestRow): ChangeRequest {
  const state = row.decision ?? (row.expired ? 'EXPIRED' : 'PROPOSED');
  const decided = state === 'APPROVED' || state === 'REJECTED';
  return {
    changeRequestId: row.id,
    payload: row.payload,
    state,
    reason: row.reason,
    proposedBy: row.proposed_by,
    proposedAtMs: toInt(row.proposed_ms),
    expiresAtMs: toInt(row.expires_ms),
    decidedBy: decided ? row.decided_by : null,
    decidedAtMs: ms(row.decided_ms),
    refusalReason: state === 'REJECTED' ? row.refusal_reason : null,
    announcedAtMs: ms(row.announced_ms),
    effectiveAtMs: ms(row.effective_ms),
  };
}

async function loadRequest(tx: Tx, id: string, lock = false): Promise<RequestRow> {
  // Two decisions of one request wait for each other (the role may not `SELECT ... FOR UPDATE`
  // a table it cannot update): a lock of the transaction on the identifier.
  if (lock) await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended('shivala.change_request:' || $1, 0))`, [id]);
  const [row] = await tx.query<RequestRow>(`${REQUEST_SELECT} WHERE r.id = $1`, [id]);
  // Out of the scope and absent look the same: the row-level security hides the first.
  if (row === undefined) throw new ApiError('NOT_FOUND');
  return row;
}

// ---------------------------------------------------------------------------
// Who may, on what
// ---------------------------------------------------------------------------

interface Resolved {
  readonly action: BackofficeAction;
  readonly target: ActionTarget;
  /** `change_requests.operator_id`: the operator concerned, `null` for the platform. */
  readonly operatorId: string | null;
}

/** The right a payload needs and where it applies (user payloads: the scope of the user they name). */
async function resolvePayload(tx: Tx, payload: ChangeRequestPayload): Promise<Resolved> {
  const action = changeRequestAction(payload);
  const ruleTarget = BACKOFFICE_ACTIONS[action].target;
  const operatorTarget = (operatorId: string | null): Resolved => ({
    action,
    target: ruleTarget === 'PLATFORM' ? PLATFORM_TARGET : operatorId === null ? PLATFORM_TARGET : { kind: 'OPERATOR', operatorId },
    operatorId,
  });
  switch (payload.kind) {
    case 'SETTING':
      return payload.scope.kind === 'ROOM' ? { action, target: { kind: 'ROOM', roomId: payload.scope.roomId }, operatorId: null } : operatorTarget(payload.scope.operatorId);
    case 'ALLOWED_RANGES':
    case 'PLATFORM_FEE':
    case 'OPERATOR_STATUS':
    case 'OPERATOR_WALLET':
    case 'KEY_ROTATION':
      return operatorTarget(payload.operatorId);
    case 'PLAYER_UNBLOCK':
      return operatorTarget(payload.player.operatorId);
    case 'FX_RATE':
    case 'OPERATOR_CREATION':
      return { action, target: PLATFORM_TARGET, operatorId: null };
    case 'ROLE_ASSIGNMENT':
    case 'ROLE_REMOVAL':
    case 'SECOND_FACTOR_RESET': {
      const user = await loadUser(tx, payload.userId);
      if (user === null) throw new ApiError('NOT_FOUND');
      return operatorTarget(user.belongsTo.kind === 'OPERATOR' ? user.belongsTo.operatorId : null);
    }
  }
}

const PLATFORM_TARGET: ActionTarget = { kind: 'PLATFORM' };

function checkRanges(values: Readonly<Record<string, unknown>>, ranges: OperatorAllowedRanges): void {
  for (const key of OPERATOR_RANGED_GAME_CONFIG_KEYS) {
    const value = values[key];
    if (typeof value === 'number' && (value < ranges[key].min || value > ranges[key].max)) throw new ApiError('OUT_OF_ALLOWED_RANGE');
  }
}

/** The checks of the content of a request, at its proposal and again at its approval. */
async function checkPayload(deps: Deps, tx: Tx, payload: ChangeRequestPayload, nowMs: number): Promise<void> {
  switch (payload.kind) {
    case 'SETTING': {
      if (payload.scope.kind === 'ROOM') {
        if (payload.scope.roomId !== deps.config.roomId) throw new ApiError('NOT_FOUND');
      } else {
        await requireOperator(tx, payload.scope.operatorId);
        const values = { ...configValues(await configInForce(tx, payload.scope)), ...Object.fromEntries(payload.entries.map((entry) => [entry.key, entry.value])) };
        checkRanges(Object.fromEntries(payload.entries.map((entry) => [entry.key, entry.value])), await allowedRanges(tx, payload.scope.operatorId));
        if (typeof values['minBet'] === 'number' && typeof values['maxBet'] === 'number' && typeof values['maxPayoutPerBet'] === 'number') {
          if (!(values['minBet'] <= values['maxBet'] && values['maxBet'] <= values['maxPayoutPerBet'])) throw new ApiError('INCOHERENT_LIMITS');
        }
      }
      if (payload.requestedEffectiveAtMs !== null) checkNotice(payload.scope, payload.entries.map((entry) => entry.key), payload.requestedEffectiveAtMs, nowMs);
      return;
    }
    case 'ALLOWED_RANGES':
      await requireOperator(tx, payload.operatorId);
      checkRanges(configValues(await configInForce(tx, { kind: 'OPERATOR', operatorId: payload.operatorId })), payload.ranges);
      return;
    case 'PLAYER_UNBLOCK': {
      const [state] = await tx.query<{ blocked: boolean }>(`SELECT blocked FROM player_block_states WHERE operator_id = $1 AND player_id = $2`, [payload.player.operatorId, payload.player.playerId]);
      if (state?.blocked !== true) throw new ApiError('STATE_CONFLICT');
      return;
    }
    case 'PLATFORM_FEE':
    case 'OPERATOR_STATUS':
    case 'OPERATOR_WALLET':
    case 'KEY_ROTATION':
      await requireOperator(tx, payload.operatorId);
      return;
    case 'OPERATOR_CREATION': {
      if (payload.roomId !== deps.config.roomId) throw new ApiError('NOT_FOUND');
      try {
        new Intl.DateTimeFormat('en', { timeZone: payload.timeZone });
      } catch {
        throw new ApiError('INVALID_REQUEST');
      }
      const exists = await tx.query(`SELECT 1 FROM operators WHERE id = $1`, [payload.operatorId]);
      if (exists.length > 0) throw new ApiError('STATE_CONFLICT');
      checkRanges(payload.initialConfig, payload.ranges);
      return;
    }
    case 'FX_RATE':
      return;
    case 'ROLE_ASSIGNMENT': {
      const user = await loadUser(tx, payload.userId);
      if (user === null) throw new ApiError('NOT_FOUND');
      if (JSON.stringify(user.belongsTo) !== JSON.stringify(payload.assignment.scope)) throw new ApiError('INVALID_REQUEST');
      if (user.disabled || user.roles.some((role) => role.role === payload.assignment.role)) throw new ApiError('STATE_CONFLICT');
      return;
    }
    case 'ROLE_REMOVAL': {
      const user = await loadUser(tx, payload.userId);
      if (user === null) throw new ApiError('NOT_FOUND');
      if (!user.roles.some((role) => role.role === payload.role)) throw new ApiError('STATE_CONFLICT');
      if (payload.role === 'PLATFORM_SUPER_ADMIN' && (await activeSuperAdmins(tx)) <= 2) throw new ApiError('LAST_SUPER_ADMINS');
      return;
    }
    case 'SECOND_FACTOR_RESET': {
      const user = await loadUser(tx, payload.userId);
      if (user === null) throw new ApiError('NOT_FOUND');
      return;
    }
  }
}

/** Active super-administrators, seen from the platform scope (an operator does not see them: it cannot remove them either). */
export async function activeSuperAdmins(tx: Tx): Promise<number> {
  const [row] = await tx.query<{ count: string }>(
    `SELECT count(*) AS count FROM backoffice_role_assignments a JOIN backoffice_users u ON u.id = a.user_id
      WHERE a.role = 'PLATFORM_SUPER_ADMIN' AND a.revoked_at IS NULL AND u.disabled_at IS NULL`,
  );
  return toInt(row?.count ?? 0);
}

/** 30 days for a draw parameter of the room (D-117), 24 hours for another bound key (D-055, D-063). */
function checkNotice(scope: { kind: string }, keys: readonly string[], effectiveAtMs: number, approvedAtMs: number): void {
  const roomDraw = scope.kind === 'ROOM' && keys.some((key) => (ROOM_NOTICE_BOUND_GAME_CONFIG_KEYS as readonly string[]).includes(key));
  if (roomDraw && effectiveAtMs < approvedAtMs + ROOM_DRAW_PARAMETER_OPERATOR_NOTICE_MS) throw new ApiError('OPERATOR_NOTICE_TOO_SHORT');
  if (keys.some((key) => isNoticeBoundGameConfigKey(key as GameConfigKey)) && effectiveAtMs < approvedAtMs + DRAW_PARAMETER_NOTICE_MS) throw new ApiError('NOTICE_TOO_SHORT');
}

function translate(error: unknown): never {
  if (error instanceof ApiError) throw error;
  const { code, constraint } = sqlState(error);
  if (code === '23505') throw new ApiError('REQUEST_ID_CONFLICT');
  if (constraint === 'backoffice_platform_super_admins_minimum') throw new ApiError('LAST_SUPER_ADMINS');
  if (constraint === 'change_request_decisions_four_eyes') throw new ApiError('OWN_REQUEST');
  if (constraint === 'change_request_decisions_within_ttl') throw new ApiError('STATE_CONFLICT');
  if (code === '23514' && constraint !== null && /alternate$/.test(constraint)) throw new ApiError('STATE_CONFLICT');
  throw error;
}

const auditActorOf = (actor: Actor) => ({ userId: actor.userId, scope: actor.scope });

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export async function listChangeRequests(input: HandlerInput) {
  const { deps, actor } = input;
  const limit = limitOf(input);
  const after = decodeCursor(input.query['cursor'], 2);
  const rows = await deps.db.inScope(actor.scope, (tx) =>
    tx.query<RequestRow>(
      `${REQUEST_SELECT}
        WHERE ($1::text IS NULL OR r.operator_id = $1)
          AND (NOT $2::boolean OR (d.decision IS NULL AND r.expires_at > clock_timestamp()))
          AND ($3::bigint IS NULL OR ${EPOCH_MS('r.proposed_at')} < $3 OR (${EPOCH_MS('r.proposed_at')} = $3 AND r.id > $4))
        ORDER BY r.proposed_at DESC, r.id LIMIT $5`,
      [queryOperator(input), input.query['pendingOnly'] === true, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
    ),
  );
  return pageFrom(rows, limit, requestOf, (row) => [toInt(row.proposed_ms), row.id]);
}

export async function proposeChangeRequest(input: HandlerInput) {
  const { deps, actor, body, clientAddress } = input;
  const payload = body['payload'] as ChangeRequestPayload;
  const requestId = String(body['requestId']);
  const reason = String(body['reason']);
  return deps.db
    .inScope(actor.scope, async (tx) => {
      const resolved = await resolvePayload(tx, payload);
      if (!mayPerform(actor.assignments, resolved.action, resolved.target)) throw new ApiError('FORBIDDEN');
      await checkPayload(deps, tx, payload, deps.nowMs());
      await tx.query(`INSERT INTO change_requests (id, operator_id, kind, payload, reason, proposed_by) VALUES ($1, $2, $3, $4, $5, $6)`, [
        requestId,
        resolved.operatorId,
        payload.kind,
        JSON.stringify(payload),
        reason,
        actor.userId,
      ]);
      await appendAudit(tx, {
        event: 'CHANGE_REQUEST_PROPOSED',
        actor: auditActorOf(actor),
        operatorId: resolved.operatorId,
        objectType: 'change_request',
        objectId: requestId,
        after: auditValue(payload),
        reason,
        requestId,
        clientAddress,
      });
      return requestOf(await loadRequest(tx, requestId));
    })
    .catch(translate);
}

type Decision = 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

/** The checks every decision shares; returns the request and what it needs. */
async function decide(input: HandlerInput, tx: Tx, decision: Decision): Promise<{ row: RequestRow; resolved: Resolved }> {
  const { actor } = input;
  const row = await loadRequest(tx, input.params['changeRequestId'] ?? '', true);
  if (row.decision !== null || row.expired) throw new ApiError('STATE_CONFLICT');
  const resolved = await resolvePayload(tx, row.payload);
  if (decision === 'WITHDRAWN') {
    if (row.proposed_by !== actor.userId) throw new ApiError('FORBIDDEN');
    return { row, resolved };
  }
  if (row.proposed_by === actor.userId) throw new ApiError('OWN_REQUEST');
  if (!mayApprove({ userId: actor.userId, assignments: actor.assignments }, row.proposed_by, resolved.action, resolved.target)) throw new ApiError('FORBIDDEN');
  return { row, resolved };
}

async function insertDecision(tx: Tx, row: RequestRow, decision: Decision | 'EXPIRED', userId: string | null, requestId: string | null, extra: { refusalReason?: string; announcedAtMs?: number; effectiveAtMs?: number } = {}) {
  await tx.query(
    `INSERT INTO change_request_decisions (change_request_id, decision, decided_by, refusal_reason, request_id, announced_at, effective_at)
     VALUES ($1, $2, $3, $4, $5, to_timestamp($6::double precision / 1000), to_timestamp($7::double precision / 1000))`,
    [row.id, decision, userId, extra.refusalReason ?? null, requestId, extra.announcedAtMs ?? null, extra.effectiveAtMs ?? null],
  );
}

type OperatorCreation = Extract<ChangeRequestPayload, { kind: 'OPERATOR_CREATION' }>;

/**
 * Approval of an operator creation (D-126), in THREE steps, the order agreed with Mariam (journal):
 * 1. one transaction of the API: the checks of an approval, then the operator (`DRAFT`), its
 *    allowed ranges and its platform fee, marked with the change request (`change_request_id`).
 *    Committed: the bets service must see the operator before its first configuration.
 * 2. `initializeOperatorConfig` of the bets service, idempotent by `changeRequestId`.
 * 3. one transaction: the decision and its audit line.
 * If step 2 fails (`503`, or a refusal), the request stays PROPOSED and the operator stays a
 * `DRAFT` without configuration, invisible to the players; a new approval (same or another
 * person) resumes at step 2: step 1 recognises the operator it created by its change request.
 */
async function approveOperatorCreation(input: HandlerInput, changeRequestId: string) {
  const { deps, actor, body, clientAddress, session } = input;
  const requestId = String(body['requestId']);
  const prepared = await deps.db
    .inScope(actor.scope, async (tx) => {
      const { row } = await decide(input, tx, 'APPROVED');
      if (!isReauthenticated(deps, session)) throw new ApiError('REAUTHENTICATION_REQUIRED');
      const payload = row.payload as OperatorCreation;
      const created = await tx.query(`SELECT 1 FROM operator_allowed_ranges WHERE operator_id = $1 AND change_request_id = $2`, [payload.operatorId, row.id]);
      if (created.length === 0) {
        await checkPayload(deps, tx, payload, deps.nowMs());
        await tx.query(`INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
          payload.operatorId,
          payload.name,
          payload.legalEntity,
          payload.country,
          payload.currency,
          payload.timeZone,
          payload.roomId,
        ]);
        await tx.query(`INSERT INTO operator_allowed_ranges (operator_id, ranges, change_request_id, recorded_by) VALUES ($1, $2, $3, $4)`, [payload.operatorId, JSON.stringify(payload.ranges), row.id, row.proposed_by]);
        await tx.query(
          `INSERT INTO operator_fee_rates (operator_id, from_month, fee_rate_bps, change_request_id, recorded_by)
           VALUES ($1, to_char(clock_timestamp() AT TIME ZONE $2, 'YYYY-MM'), $3, $4, $5)`,
          [payload.operatorId, payload.timeZone, payload.feeRateBps, row.id, row.proposed_by],
        );
      }
      return { proposedBy: row.proposed_by, payload };
    })
    .catch(translate);
  const applied = await deps.ops.initializeOperatorConfig({
    requestId,
    changeRequestId,
    operatorId: prepared.payload.operatorId,
    config: prepared.payload.initialConfig,
    proposedBy: prepared.proposedBy,
    approvedBy: actor.userId,
  });
  if (applied === null) throw new ApiError('SERVICE_UNAVAILABLE');
  if (applied.outcome === 'REJECTED') throw new ApiError(applied.code === 'SCOPE_UNKNOWN' ? 'NOT_FOUND' : 'STATE_CONFLICT');
  return deps.db
    .inScope(actor.scope, async (tx) => {
      const { row, resolved } = await decide(input, tx, 'APPROVED');
      await insertDecision(tx, row, 'APPROVED', actor.userId, requestId);
      await appendAudit(tx, {
        event: 'CHANGE_REQUEST_APPROVED',
        actor: auditActorOf(actor),
        operatorId: resolved.operatorId,
        objectType: 'change_request',
        objectId: row.id,
        after: auditValue({ ...row.payload, configAppliedAtMs: applied.appliedAtMs }),
        reason: row.reason,
        requestId,
        clientAddress,
      });
      return requestOf(await loadRequest(tx, row.id));
    })
    .catch(translate);
}

export async function approveChangeRequest(input: HandlerInput) {
  const { deps, actor, body, clientAddress, session } = input;
  const requestId = String(body['requestId']);
  const kind = await deps.db.inScope(actor.scope, async (tx) => (await loadRequest(tx, input.params['changeRequestId'] ?? '')).payload.kind);
  if (kind === 'OPERATOR_CREATION') return approveOperatorCreation(input, input.params['changeRequestId'] ?? '');
  const after: (() => Promise<void>)[] = [];
  const result = await deps.db
    .inScope(actor.scope, async (tx) => {
      const { row, resolved } = await decide(input, tx, 'APPROVED');
      if (!isReauthenticated(deps, session)) throw new ApiError('REAUTHENTICATION_REQUIRED');
      const nowMs = deps.nowMs();
      await checkPayload(deps, tx, row.payload, nowMs);
      const payload = row.payload;
      if (payload.kind === 'SETTING') {
        const keys = payload.entries.map((entry) => entry.key);
        const effectiveAtMs = payload.requestedEffectiveAtMs ?? earliestSettingEffectiveAtMs(payload.scope, keys, nowMs);
        checkNotice(payload.scope, keys, effectiveAtMs, nowMs);
        const applied = await deps.ops.applyConfigChange({
          requestId,
          changeRequestId: row.id,
          scope: payload.scope,
          entries: payload.entries,
          effectiveAtMs,
          proposedBy: row.proposed_by,
          approvedBy: actor.userId,
        });
        if (applied === null) throw new ApiError('SERVICE_UNAVAILABLE');
        if (applied.outcome === 'REJECTED') throw new ApiError(applied.code === 'SCOPE_UNKNOWN' ? 'NOT_FOUND' : applied.code);
        await insertDecision(tx, row, 'APPROVED', actor.userId, requestId, { announcedAtMs: applied.announcedAtMs, effectiveAtMs: applied.effectiveAtMs });
      } else {
        await insertDecision(tx, row, 'APPROVED', actor.userId, requestId);
        await applyEffect(tx, row, payload, actor, requestId, after, deps);
      }
      await appendAudit(tx, {
        event: 'CHANGE_REQUEST_APPROVED',
        actor: auditActorOf(actor),
        operatorId: resolved.operatorId,
        objectType: 'change_request',
        objectId: row.id,
        after: auditValue(payload),
        reason: row.reason,
        requestId,
        clientAddress,
      });
      return requestOf(await loadRequest(tx, row.id));
    })
    .catch(translate);
  for (const task of after) await task();
  return result;
}

/** What an approved request changes in the tables of the back-office (one transaction with its decision). */
async function applyEffect(tx: Tx, row: RequestRow, payload: ChangeRequestPayload, actor: Actor, requestId: string, after: (() => Promise<void>)[], deps: Deps): Promise<void> {
  switch (payload.kind) {
    case 'ALLOWED_RANGES':
      await tx.query(`INSERT INTO operator_allowed_ranges (operator_id, ranges, change_request_id, recorded_by) VALUES ($1, $2, $3, $4)`, [
        payload.operatorId,
        JSON.stringify(payload.ranges),
        row.id,
        row.proposed_by,
      ]);
      return;
    case 'PLATFORM_FEE':
      await tx.query(`INSERT INTO operator_fee_rates (operator_id, from_month, fee_rate_bps, change_request_id, recorded_by) VALUES ($1, $2, $3, $4, $5)`, [
        payload.operatorId,
        payload.fromMonth,
        payload.feeRateBps,
        row.id,
        row.proposed_by,
      ]);
      return;
    case 'FX_RATE':
      await tx.query(`INSERT INTO fx_rates (from_currency, to_currency, rate, effective_date, change_request_id, recorded_by) VALUES ($1, $2, $3, $4, $5, $6)`, [
        payload.from,
        payload.to,
        payload.rate,
        payload.effectiveDate,
        row.id,
        row.proposed_by,
      ]);
      return;
    case 'OPERATOR_STATUS': {
      const [current] = await tx.query<{ status: string }>(`SELECT status FROM operators WHERE id = $1 FOR UPDATE`, [payload.operatorId]);
      const allowed: Record<string, readonly string[]> = { DRAFT: ['TEST', 'CLOSED'], TEST: ['LIVE', 'CLOSED'], LIVE: ['CLOSED'], CLOSED: [] };
      if (current === undefined || !(allowed[current.status] ?? []).includes(payload.status)) throw new ApiError('STATE_CONFLICT');
      if (payload.status === 'LIVE') {
        // BACKOFFICE.md §8.2: at least two users of the operator with their second factor.
        const [users] = await tx.query<{ count: string }>(
          `SELECT count(*) AS count FROM backoffice_users WHERE operator_id = $1 AND disabled_at IS NULL AND second_factor_enrolled_at IS NOT NULL`,
          [payload.operatorId],
        );
        if (toInt(users?.count ?? 0) < 2) throw new ApiError('STATE_CONFLICT');
      }
      await tx.query(`UPDATE operators SET status = $2 WHERE id = $1`, [payload.operatorId, payload.status]);
      return;
    }
    case 'OPERATOR_WALLET':
      await tx.query(
        `INSERT INTO operator_wallets (operator_id, environment, base_url) VALUES ($1, $2, $3)
         ON CONFLICT (operator_id, environment) DO UPDATE SET base_url = EXCLUDED.base_url, updated_at = clock_timestamp(), last_test_at = NULL, last_test_ok = NULL`,
        [payload.operatorId, payload.environment, payload.baseUrl],
      );
      return;
    case 'PLAYER_UNBLOCK': {
      await tx.query(
        `INSERT INTO player_blocks (operator_id, player_id, blocked, reason, user_id, change_request_id, request_id) VALUES ($1, $2, false, $3, $4, $5, $6)`,
        [payload.player.operatorId, payload.player.playerId, row.reason, actor.userId, row.id, requestId],
      );
      const [state] = await tx.query<{ since: Date }>(`SELECT since FROM player_block_states WHERE operator_id = $1 AND player_id = $2`, [payload.player.operatorId, payload.player.playerId]);
      const sinceMs = toMsOrNull(state?.since) ?? deps.nowMs();
      after.push(() =>
        publishGameState(deps, {
          audience: { kind: 'PLAYER', operatorId: payload.player.operatorId, playerId: payload.player.playerId },
          message: { type: 'game.state', scope: 'PLAYER', state: 'ACTIVE', sinceMs },
        }),
      );
      return;
    }
    case 'ROLE_ASSIGNMENT':
      await tx.query(
        `INSERT INTO backoffice_role_assignments (user_id, role, operator_id, exports_allowed, granted_by, change_request_id) VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          payload.userId,
          payload.assignment.role,
          payload.assignment.scope.kind === 'OPERATOR' ? payload.assignment.scope.operatorId : null,
          payload.assignment.exportsAllowed,
          actor.userId,
          row.id,
        ],
      );
      return;
    case 'ROLE_REMOVAL':
      await tx.query(`UPDATE backoffice_role_assignments SET revoked_at = clock_timestamp(), revoked_by = $3 WHERE user_id = $1 AND role = $2 AND revoked_at IS NULL`, [
        payload.userId,
        payload.role,
        actor.userId,
      ]);
      // The minimum of two super-administrators is checked by the database at commit (D-117).
      await tx.query(`SET CONSTRAINTS ALL IMMEDIATE`);
      return;
    case 'SECOND_FACTOR_RESET':
      await tx.query(`UPDATE backoffice_users SET totp_secret_ciphertext = NULL, totp_secret_key_ref = NULL, second_factor_enrolled_at = NULL WHERE id = $1`, [payload.userId]);
      await tx.query(`UPDATE backoffice_backup_codes SET used_at = clock_timestamp() WHERE user_id = $1 AND used_at IS NULL`, [payload.userId]);
      await tx.query(`UPDATE backoffice_sessions SET ended_at = clock_timestamp() WHERE user_id = $1 AND ended_at IS NULL`, [payload.userId]);
      return;
    case 'KEY_ROTATION':
      // Authorised and audited (CHANGE_REQUEST_APPROVED, with the payload): nothing else (D-127).
      return;
    case 'SETTING':
    case 'OPERATOR_CREATION':
      throw new ApiError('SERVICE_UNAVAILABLE');
  }
}

export async function rejectChangeRequest(input: HandlerInput) {
  const { deps, actor, body, clientAddress } = input;
  const requestId = String(body['requestId']);
  const refusalReason = String(body['reason']);
  return deps.db
    .inScope(actor.scope, async (tx) => {
      const { row, resolved } = await decide(input, tx, 'REJECTED');
      await insertDecision(tx, row, 'REJECTED', actor.userId, requestId, { refusalReason });
      await appendAudit(tx, { event: 'CHANGE_REQUEST_REJECTED', actor: auditActorOf(actor), operatorId: resolved.operatorId, objectType: 'change_request', objectId: row.id, reason: refusalReason, requestId, clientAddress });
      return requestOf(await loadRequest(tx, row.id));
    })
    .catch(translate);
}

export async function withdrawChangeRequest(input: HandlerInput) {
  const { deps, actor, body, clientAddress } = input;
  const requestId = String(body['requestId']);
  return deps.db
    .inScope(actor.scope, async (tx) => {
      const { row, resolved } = await decide(input, tx, 'WITHDRAWN');
      await insertDecision(tx, row, 'WITHDRAWN', actor.userId, requestId);
      await appendAudit(tx, { event: 'CHANGE_REQUEST_WITHDRAWN', actor: auditActorOf(actor), operatorId: resolved.operatorId, objectType: 'change_request', objectId: row.id, requestId, clientAddress });
      return requestOf(await loadRequest(tx, row.id));
    })
    .catch(translate);
}

/**
 * Writes the expiry of the requests left undecided 72 hours after their proposal (a decision
 * of nobody, and an audit line of the system). Run by the service every minute.
 */
export async function sweepExpiredRequests(deps: Deps): Promise<number> {
  return deps.db.inScope(PLATFORM, async (tx) => {
    const rows = await tx.query<RequestRow>(`${REQUEST_SELECT} WHERE d.decision IS NULL AND r.expires_at <= clock_timestamp() ORDER BY r.expires_at LIMIT 100`);
    for (const row of rows) {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended('shivala.change_request:' || $1, 0))`, [row.id]);
      const decided = await tx.query(`SELECT 1 FROM change_request_decisions WHERE change_request_id = $1`, [row.id]);
      if (decided.length > 0) continue;
      await insertDecision(tx, row, 'EXPIRED', null, null);
      await appendAudit(tx, { event: 'CHANGE_REQUEST_EXPIRED', actor: null, operatorId: row.operator_id, objectType: 'change_request', objectId: row.id, clientAddress: null });
    }
    return rows.length;
  });
}

