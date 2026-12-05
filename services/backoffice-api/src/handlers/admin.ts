import { randomUUID } from 'node:crypto';

import { AUDIT_EVENTS, INVITATION_TTL_MS, mayPerform } from '@shivala/protocol/backoffice';
import type { RoleAssignment, UserScope } from '@shivala/protocol/backoffice';

import { hashPassword, randomToken } from '../crypto.js';
import { sqlState } from '../database.js';
import type { Tx } from '../database.js';
import { ApiError, unavailable } from '../errors.js';
import type { HandlerInput } from '../server.js';
import { USER_COLUMNS, appendAudit, auditValue, loadUser, loadUsers, toInt, toMs } from '../users.js';
import { activeSuperAdmins } from './change-requests.js';
import { EPOCH_MS, allowedRanges, decodeCursor, limitOf, operatorsInScope, pageFrom, playStates, queryOperator, requireOperator } from './common.js';
import type { OperatorRow } from './common.js';

/** Administration (E1 to E4) and the rates of consolidation (C6, reading). */

async function feeRates(tx: Tx, operatorIds: readonly string[]): Promise<Map<string, number>> {
  const rows = await tx.query<{ operator_id: string; fee_rate_bps: number }>(
    `SELECT DISTINCT ON (operator_id) operator_id, fee_rate_bps FROM operator_fee_rates
      WHERE operator_id = ANY($1::text[]) AND from_month <= to_char(clock_timestamp(), 'YYYY-MM')
      ORDER BY operator_id, from_month DESC, id DESC`,
    [operatorIds],
  );
  return new Map(rows.map((row) => [row.operator_id, row.fee_rate_bps]));
}

async function sheets(tx: Tx, rows: readonly OperatorRow[]) {
  const ids = rows.map((row) => row.id);
  const states = await playStates(tx, ids);
  const fees = await feeRates(tx, ids);
  const result = [];
  for (const row of rows) {
    const playState = states.get(row.id);
    if (playState === undefined) continue;
    result.push({
      operatorId: row.id,
      name: row.name,
      legalEntity: row.legal_entity,
      country: row.country,
      currency: row.currency,
      timeZone: row.time_zone,
      roomId: row.room_id,
      status: row.status,
      playState,
      feeRateBps: fees.get(row.id) ?? null,
      allowedRanges: await allowedRanges(tx, row.id),
      createdAtMs: toMs(row.created_at),
    });
  }
  return result;
}

export async function operators(input: HandlerInput) {
  const { deps, actor } = input;
  const limit = limitOf(input);
  const after = decodeCursor(input.query['cursor'], 1);
  return deps.db.inScope(actor.scope, async (tx) => {
    const rows = (await operatorsInScope(tx)).filter((row) => after === null || row.id > String(after[0])).slice(0, limit + 1);
    const items = await sheets(tx, rows.slice(0, limit));
    const last = rows[limit - 1];
    return { items, nextCursor: rows.length > limit && last !== undefined ? Buffer.from(JSON.stringify([last.id])).toString('base64url') : null };
  });
}

export async function operator(input: HandlerInput) {
  const { deps, actor } = input;
  return deps.db.inScope(actor.scope, async (tx) => {
    const [sheet] = await sheets(tx, [await requireOperator(tx, input.params['operatorId'] ?? '')]);
    if (sheet === undefined) throw new ApiError('NOT_FOUND');
    return sheet;
  });
}

/** E2: the wallet of an operator: URLs, key identifiers and short fingerprints; never a secret. */
export async function operatorWallet(input: HandlerInput) {
  const { deps, actor } = input;
  const operatorId = input.params['operatorId'] ?? '';
  return deps.db.inScope(actor.scope, async (tx) => {
    await requireOperator(tx, operatorId);
    const wallets = await tx.query<{ environment: 'TEST' | 'PRODUCTION'; base_url: string; last_test_at: Date | null; last_test_ok: boolean | null }>(
      `SELECT environment, base_url, last_test_at, last_test_ok FROM operator_wallets WHERE operator_id = $1 ORDER BY environment DESC`,
      [operatorId],
    );
    const keys = await tx.query<{ key_id: string; environment: string; fingerprint: string; created_at: Date }>(
      `SELECT key_id, environment, fingerprint, created_at FROM operator_keys WHERE operator_id = $1 AND purpose = 'WALLET' AND revoked_at IS NULL ORDER BY created_at`,
      [operatorId],
    );
    return {
      environments: wallets.map((wallet) => ({
        operatorId,
        environment: wallet.environment,
        baseUrl: wallet.base_url,
        keys: keys.filter((key) => key.environment === wallet.environment).map((key) => ({ keyId: key.key_id, createdAtMs: toMs(key.created_at), fingerprint: key.fingerprint })),
        lastConnectionTest: wallet.last_test_at === null || wallet.last_test_ok === null ? null : { atMs: toMs(wallet.last_test_at), ok: wallet.last_test_ok },
      })),
    };
  });
}

/**
 * E2: test of the wallet of an operator for one environment. The call is signed by the bets
 * service, which holds the wallet key (`testOperatorWallet` of `BETS_OPS_API_ADDITIONS`,
 * D-126); the API records the outcome on the wallet (`last_test_at`, `last_test_ok`), audits it
 * and answers the sheet of the environment tested. `503` while the bets service does not serve the route.
 */
export async function testOperatorWallet(input: HandlerInput) {
  const { deps, actor, body, clientAddress } = input;
  const operatorId = input.params['operatorId'] ?? '';
  const environment = body['environment'] as 'TEST' | 'PRODUCTION';
  const requestId = String(body['requestId']);
  await deps.db.inScope(actor.scope, async (tx) => {
    await requireOperator(tx, operatorId);
    const wallet = await tx.query(`SELECT 1 FROM operator_wallets WHERE operator_id = $1 AND environment = $2`, [operatorId, environment]);
    if (wallet.length === 0) throw new ApiError('NOT_FOUND');
  });
  const outcome = await deps.ops.testOperatorWallet({ requestId, operatorId, environment, requestedBy: actor.userId });
  if (outcome === null || outcome.operatorId !== operatorId || outcome.environment !== environment) return unavailable();
  await deps.db.inScope(actor.scope, async (tx) => {
    await tx.query(`UPDATE operator_wallets SET last_test_at = to_timestamp($3::double precision / 1000), last_test_ok = $4 WHERE operator_id = $1 AND environment = $2`, [
      operatorId,
      environment,
      outcome.atMs,
      outcome.ok,
    ]);
    await appendAudit(tx, {
      event: 'CONFIGURE_OPERATOR_WALLET',
      actor: { userId: actor.userId, scope: actor.scope },
      operatorId,
      objectType: 'operator_wallet',
      objectId: `${operatorId}:${environment}`,
      after: auditValue({ test: outcome.ok ? 'OK' : outcome.failure, latencyMs: outcome.latencyMs }),
      requestId,
      clientAddress,
    });
  });
  const sheet = (await operatorWallet(input)).environments.find((entry) => entry.environment === environment);
  if (sheet === undefined) throw new ApiError('NOT_FOUND');
  return sheet;
}

// ---------------------------------------------------------------------------
// E3: users
// ---------------------------------------------------------------------------

export async function users(input: HandlerInput) {
  const { deps, actor } = input;
  const limit = limitOf(input);
  const after = decodeCursor(input.query['cursor'], 1);
  return deps.db.inScope(actor.scope, async (tx) => {
    const rows = await tx.query<{ id: string }>(
      `SELECT u.id FROM backoffice_users u WHERE ($1::text IS NULL OR u.operator_id = $1) AND ($2::text IS NULL OR u.id > $2) ORDER BY u.id LIMIT $3`,
      [queryOperator(input), after?.[0] ?? null, limit + 1],
    );
    const loaded = await loadUsers(tx, rows.slice(0, limit).map((row) => row.id));
    return pageFrom(
      rows.filter((row) => loaded.has(row.id)),
      limit,
      (row) => loaded.get(row.id),
      (row) => [row.id],
    );
  });
}


/**
 * E3: creates an account with the roles that need one person only (customer service, read
 * only); the others are requests at two people. The account has no usable password and no
 * second factor until its enrolment (D-120): an invitation (`issueInvitation`), then the two
 * steps the person takes (`enrollment.ts`). The password hash is that of a random value nobody knows.
 */
export async function createUser(input: HandlerInput) {
  const { deps, actor, body, clientAddress } = input;
  const belongsTo = body['belongsTo'] as UserScope;
  const roles = body['roles'] as RoleAssignment[];
  if (!roles.every((role) => JSON.stringify(role.scope) === JSON.stringify(belongsTo))) throw new ApiError('INVALID_REQUEST');
  const requestId = String(body['requestId']);
  const userId = `u-${randomUUID()}`;
  const passwordHash = await hashPassword(randomToken());
  return deps.db
    .inScope(actor.scope, async (tx) => {
      if (belongsTo.kind === 'OPERATOR') await requireOperator(tx, belongsTo.operatorId);
      const [created] = await tx.query<{ expires_ms: string }>(
        `INSERT INTO backoffice_users (id, email, display_name, operator_id, password_hash, created_by) VALUES ($1, lower($2), $3, $4, $5, $6)
         RETURNING ${EPOCH_MS(`created_at + interval '${String(INVITATION_TTL_MS)} milliseconds'`)} AS expires_ms`,
        [userId, String(body['email']), String(body['displayName']), belongsTo.kind === 'OPERATOR' ? belongsTo.operatorId : null, passwordHash, actor.userId],
      );
      for (const role of roles) {
        await tx.query(`INSERT INTO backoffice_role_assignments (user_id, role, operator_id, exports_allowed, granted_by) VALUES ($1, $2, $3, $4, $5)`, [
          userId,
          role.role,
          role.scope.kind === 'OPERATOR' ? role.scope.operatorId : null,
          role.exportsAllowed,
          actor.userId,
        ]);
      }
      await appendAudit(tx, {
        event: 'MANAGE_USER',
        actor,
        operatorId: belongsTo.kind === 'OPERATOR' ? belongsTo.operatorId : null,
        objectType: 'backoffice_user',
        objectId: userId,
        after: auditValue({ belongsTo, roles: roles.map((role) => role.role) }),
        requestId,
        clientAddress,
      });
      return { userId, invitationExpiresAtMs: toInt(created?.expires_ms ?? 0) };
    })
    .catch((error: unknown) => {
      if (sqlState(error).code === '23505') throw new ApiError('STATE_CONFLICT');
      throw error;
    });
}

/** E3: disables an account at once (its sessions end); never below two active super-administrators (D-117). */
export async function disableUser(input: HandlerInput) {
  const { deps, actor, body, clientAddress } = input;
  const userId = input.params['userId'] ?? '';
  const reason = String(body['reason']);
  const requestId = String(body['requestId']);
  return deps.db
    .inScope(actor.scope, async (tx) => {
      const target = await loadUser(tx, userId);
      if (target === null) throw new ApiError('NOT_FOUND');
      const where = target.belongsTo.kind === 'PLATFORM' ? ({ kind: 'PLATFORM' } as const) : ({ kind: 'OPERATOR', operatorId: target.belongsTo.operatorId } as const);
      if (!mayPerform(actor.assignments, 'MANAGE_USER', where)) throw new ApiError('FORBIDDEN');
      if (target.disabled) throw new ApiError('STATE_CONFLICT');
      if (target.roles.some((role) => role.role === 'PLATFORM_SUPER_ADMIN') && (await activeSuperAdmins(tx)) <= 2) throw new ApiError('LAST_SUPER_ADMINS');
      await tx.query(`UPDATE backoffice_users SET disabled_at = clock_timestamp() WHERE id = $1`, [userId]);
      await tx.query(`UPDATE backoffice_sessions SET ended_at = clock_timestamp() WHERE user_id = $1 AND ended_at IS NULL`, [userId]);
      await tx.query(`SET CONSTRAINTS ALL IMMEDIATE`);
      await appendAudit(tx, {
        event: 'MANAGE_USER',
        actor,
        operatorId: target.belongsTo.kind === 'OPERATOR' ? target.belongsTo.operatorId : null,
        objectType: 'backoffice_user',
        objectId: userId,
        before: auditValue({ disabled: false }),
        after: auditValue({ disabled: true }),
        reason,
        requestId,
        clientAddress,
      });
      const updated = await loadUser(tx, userId);
      if (updated === null) throw new ApiError('NOT_FOUND');
      return updated;
    })
    .catch((error: unknown) => {
      if (sqlState(error).constraint === 'backoffice_platform_super_admins_minimum') throw new ApiError('LAST_SUPER_ADMINS');
      throw error;
    });
}

// ---------------------------------------------------------------------------
// E4: audit log
// ---------------------------------------------------------------------------

interface AuditRow extends Record<string, unknown> {
  sequence: string;
  at_ms: string;
  user_id: string | null;
  user_scope: 'PLATFORM' | 'OPERATOR' | null;
  user_scope_operator_id: string | null;
  operator_id: string | null;
  action: string;
  actor: string;
  payload: Record<string, unknown> | null;
  object_type: string | null;
  object_id: string | null;
  before_value: string | null;
  after_value: string | null;
  reason: string | null;
  request_id: string | null;
  client_address: string | null;
  previous_hash: string;
  hash: string;
}

/**
 * Lines written by the DATABASE for a service (triggers of `db/`), shown under the event of the
 * contract they stand for, as lines of the system (`userId: null`): the change of a setting
 * (`game_config.inserted`, the first value of a key included, and the verdict of the bets
 * service on its notice), the record of a payout of a refused credit. What the service wrote is
 * in `after` (bounded JSON), never a secret: those payloads hold identifiers, keys and values.
 */
export const SERVICE_AUDIT_ACTIONS = ['game_config.inserted', 'game_config.notice_verdict', 'refused_credit.payout_recorded'] as const;

const text = (value: unknown): string | null => (typeof value === 'string' || typeof value === 'number' ? String(value).slice(0, 160) : null);

/** What a line of a service shows: its event of the contract, object and values; `null` for a line the contract cannot name. */
export function serviceAuditLine(row: Pick<AuditRow, 'action' | 'actor' | 'payload' | 'operator_id'>): { event: string; objectType: string; objectId: string | null; after: string } | null {
  const payload = row.payload ?? {};
  const settingEvent = row.operator_id === null ? 'CHANGE_ROOM_SETTING' : 'CHANGE_OPERATOR_SETTING';
  switch (row.action) {
    case 'game_config.inserted':
      return {
        event: settingEvent,
        objectType: 'game_config',
        objectId: text(payload['configId']),
        after: auditValue({ by: row.actor, key: payload['key'], value: payload['value'], announcedAtMs: payload['announcedAtMs'], effectiveAtMs: payload['effectiveAtMs'], firstOfKey: payload['firstOfKey'] }),
      };
    case 'game_config.notice_verdict':
      return {
        event: settingEvent,
        objectType: 'game_config_notice_verdict',
        objectId: text(payload['configId']),
        after: auditValue({ by: row.actor, verdict: payload['verdict'], reason: payload['reason'], committedAtMs: payload['committedAtMs'] }),
      };
    case 'refused_credit.payout_recorded':
      return { event: 'RECORD_REFUSED_CREDIT_PAYOUT', objectType: 'refused_credit', objectId: text(payload['txId']), after: auditValue({ by: row.actor, txId: payload['txId'], paymentReference: payload['paymentReference'] }) };
    default:
      return null;
  }
}

/**
 * E4: the lines of the scope, newest first: those the back-office wrote (an event of
 * `AUDIT_EVENTS` with its object) and those the database wrote for a service
 * (`SERVICE_AUDIT_ACTIONS`). Still left out, the contract having no event for them: the lines
 * the bets service writes itself (`bets-service`, reconciliation); the chain check counts them.
 */
export async function auditLog(input: HandlerInput) {
  const { deps, actor, query } = input;
  const limit = limitOf(input);
  const after = decodeCursor(query['cursor'], 1);
  const rows = await deps.db.inScope(actor.scope, (tx) =>
    tx.query<AuditRow>(
      `SELECT sequence, ${EPOCH_MS('created_at')} AS at_ms, user_id, user_scope, user_scope_operator_id, operator_id, action, actor, payload, object_type, object_id,
              before_value, after_value, reason, request_id, client_address, previous_hash, hash
         FROM audit_log
        WHERE ((action = ANY($1::text[]) AND object_type IS NOT NULL) OR action = ANY($8::text[]))
          AND created_at >= to_timestamp($2::double precision / 1000) AND created_at <= to_timestamp($3::double precision / 1000)
          AND ($4::text IS NULL OR operator_id = $4) AND ($5::text IS NULL OR user_id = $5)
          AND ($6::bigint IS NULL OR sequence < $6)
        ORDER BY sequence DESC LIMIT $7`,
      [AUDIT_EVENTS as readonly string[], query['fromMs'], query['toMs'], queryOperator(input), query['userId'] ?? null, after?.[0] ?? null, limit + 1, SERVICE_AUDIT_ACTIONS],
    ),
  );
  return pageFrom(
    rows,
    limit,
    (row) => {
      const service = (AUDIT_EVENTS as readonly string[]).includes(row.action) && row.object_type !== null ? null : serviceAuditLine(row);
      return {
        sequence: toInt(row.sequence),
        atMs: toInt(row.at_ms),
        userId: service === null ? row.user_id : null,
        userScope: service !== null || row.user_scope === null ? null : row.user_scope === 'PLATFORM' ? { kind: 'PLATFORM' } : { kind: 'OPERATOR', operatorId: row.user_scope_operator_id },
        operatorId: row.operator_id,
        event: service?.event ?? row.action,
        objectType: service?.objectType ?? row.object_type,
        objectId: service === null ? row.object_id : service.objectId,
        before: service === null ? row.before_value : null,
        after: service?.after ?? row.after_value,
        reason: service === null ? row.reason : null,
        requestId: service === null ? row.request_id : null,
        clientAddress: service === null ? row.client_address : null,
        previousHash: row.previous_hash,
        hash: row.hash,
      };
    },
    (row) => [toInt(row.sequence)],
  );
}

/** E4: the chain of hashes recomputed by the database over the lines written in the period (platform only). */
export async function auditChainCheck(input: HandlerInput) {
  const { deps, actor, query } = input;
  return deps.db.inScope(actor.scope, async (tx) => {
    const [range] = await tx.query<{ first: string | null; last: string | null }>(
      `SELECT min(sequence) AS first, max(sequence) AS last FROM audit_log WHERE created_at >= to_timestamp($1::double precision / 1000) AND created_at <= to_timestamp($2::double precision / 1000)`,
      [query['fromMs'], query['toMs']],
    );
    if (range?.first === null || range?.first === undefined || range.last === null) return { fromSequence: 0, toSequence: 0, intact: true, firstBrokenSequence: null };
    const [check] = await tx.query<{ from_sequence: string; to_sequence: string; intact: boolean; first_broken_sequence: string | null }>(
      `SELECT from_sequence, to_sequence, intact, first_broken_sequence FROM audit_log_verify_chain($1::bigint, $2::bigint)`,
      [range.first, range.last],
    );
    if (check === undefined) throw new ApiError('INTERNAL_ERROR');
    return {
      fromSequence: toInt(check.from_sequence),
      toSequence: toInt(check.to_sequence),
      intact: check.intact,
      firstBrokenSequence: check.first_broken_sequence === null ? null : toInt(check.first_broken_sequence),
    };
  });
}

// ---------------------------------------------------------------------------
// C6: rates of consolidation (reading; entering one is a request at two people)
// ---------------------------------------------------------------------------

export async function fxRates(input: HandlerInput) {
  const { deps, actor } = input;
  const limit = limitOf(input);
  const after = decodeCursor(input.query['cursor'], 1);
  const rows = await deps.db.inScope(actor.scope, (tx) =>
    tx.query<{ id: string; from_currency: string; to_currency: string; rate: string; effective_date: string; recorded_by: string; decided_by: string; at_ms: string }>(
      `SELECT f.id::text AS id, f.from_currency, f.to_currency, f.rate, to_char(f.effective_date, 'YYYY-MM-DD') AS effective_date, f.recorded_by, d.decided_by,
              ${EPOCH_MS('f.recorded_at')} AS at_ms
         FROM fx_rates f JOIN change_request_decisions d ON d.change_request_id = f.change_request_id AND d.decision = 'APPROVED'
        WHERE d.decided_by <> f.recorded_by AND ($1::bigint IS NULL OR f.id < $1)
        ORDER BY f.id DESC LIMIT $2`,
      [after?.[0] ?? null, limit + 1],
    ),
  );
  return pageFrom(
    rows,
    limit,
    (row) => ({ from: row.from_currency, to: row.to_currency, rate: row.rate, effectiveDate: row.effective_date, enteredBy: row.recorded_by, approvedBy: row.decided_by, enteredAtMs: toInt(row.at_ms) }),
    (row) => [toInt(row.id)],
  );
}

export { USER_COLUMNS };
