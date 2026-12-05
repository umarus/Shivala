import { randomBytes } from 'node:crypto';

import { BACKUP_CODE_COUNT, ENROLLMENT_PENDING_TTL_MS, INVITATION_TTL_MS, TOTP_PARAMETERS, mayPerform } from '@shivala/protocol/backoffice';
import type { ConfirmEnrollmentResponse, IssueInvitationResponse, StartEnrollmentResponse } from '@shivala/protocol/backoffice';

import { auditActor, countFailure, readCredentialsById, scopeOf } from './auth.js';
import type { Deps } from './context.js';
import { backupCodeHash, base32Encode, decryptSecret, encryptSecret, generateBackupCode, hashPassword, matchTotp, randomToken, sha256Hex } from './crypto.js';
import { PLATFORM } from './database.js';
import type { Tx } from './database.js';
import { ApiError } from './errors.js';
import type { HandlerInput } from './server.js';
import { appendAudit, auditValue, loadUser } from './users.js';

/**
 * Enrolment of a user created by the API (D-120, BACKOFFICE.md §5.5 E3): invitation, start,
 * confirmation. What is kept, and where:
 *
 * - the invitation token: never; Redis keeps its SHA-256 and the user it is for, 24 hours
 *   (`shivala:backoffice:invitation:…`), and the user's current one, so that a new invitation
 *   replaces the previous one;
 * - the password chosen at the start: its scrypt hash, in the base (`backoffice_users`), at once:
 *   the account stays unusable, `login` refusing an account without its second factor;
 * - the pending TOTP secret: encrypted in the base (same column as an enrolled one, but
 *   `second_factor_enrolled_at` stays empty); Redis says for 15 minutes which invitation started it;
 * - the backup codes: their hashes, in the base, at the confirmation.
 *
 * The token, the password, the secret and the codes are never logged, audited or put in Redis;
 * the replay of an invitation by its `requestId` answers WITHOUT the token (server.ts).
 */

/** `POST /bo/v1/users/{userId}/invitation` (`MANAGE_USER` on the user's operator, reauthenticated by the server). */
export async function issueInvitation(input: HandlerInput): Promise<IssueInvitationResponse> {
  const { deps, actor, clientAddress } = input;
  const userId = input.params['userId'] ?? '';
  const requestId = String(input.body['requestId']);
  const token = randomToken();
  const tokenHash = sha256Hex(token);
  const expiresAtMs = deps.nowMs() + INVITATION_TTL_MS;
  await deps.db.inScope(actor.scope, async (tx) => {
    const target = await loadUser(tx, userId);
    if (target === null) throw new ApiError('NOT_FOUND');
    const where = target.belongsTo.kind === 'PLATFORM' ? ({ kind: 'PLATFORM' } as const) : ({ kind: 'OPERATOR', operatorId: target.belongsTo.operatorId } as const);
    if (!mayPerform(actor.assignments, 'MANAGE_USER', where)) throw new ApiError('FORBIDDEN');
    if (target.disabled || target.secondFactorEnrolled) throw new ApiError('STATE_CONFLICT');
    await appendAudit(tx, {
      event: 'MANAGE_USER',
      actor: { userId: actor.userId, scope: actor.scope },
      operatorId: target.belongsTo.kind === 'OPERATOR' ? target.belongsTo.operatorId : null,
      objectType: 'backoffice_user',
      objectId: userId,
      after: auditValue({ invitation: 'ISSUED', expiresAtMs }),
      requestId,
      clientAddress,
    });
    // Inside the transaction: if Redis fails, no audit line says an invitation exists.
    await deps.redis.saveInvitation(userId, tokenHash, expiresAtMs, INVITATION_TTL_MS);
  });
  return { userId, invitationToken: token, expiresAtMs };
}

/** Orders the enrolment steps of one user (a transaction lock: the role may not `SELECT … FOR UPDATE`). */
async function lockUser(tx: Tx, userId: string): Promise<void> {
  await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended('shivala.backoffice_enrollment:' || $1, 0))`, [userId]);
}

/** The invitation of a token, still valid, and its user's credentials; every refusal is `UNAUTHENTICATED`. */
async function openInvitation(deps: Deps, token: string) {
  const tokenHash = sha256Hex(token);
  const invitation = await deps.redis.readInvitation(tokenHash);
  if (invitation === null || invitation.expiresAtMs <= deps.nowMs()) throw new ApiError('UNAUTHENTICATED');
  const row = await deps.db.inScope(PLATFORM, (tx) => readCredentialsById(tx, invitation.userId));
  if (row === null || row.disabled || row.second_factor_enrolled) throw new ApiError('UNAUTHENTICATED');
  if (row.locked) throw new ApiError('ACCOUNT_LOCKED');
  return { tokenHash, invitation, row };
}

/** The `otpauth://` URI of an authenticator application (Key Uri Format), for the page's QR code. */
export function otpauthUri(email: string, secretBase32: string): string {
  const issuer = TOTP_PARAMETERS.issuer;
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(email)}`;
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=${TOTP_PARAMETERS.algorithm}&digits=${String(TOTP_PARAMETERS.digits)}&period=${String(TOTP_PARAMETERS.periodSeconds)}`;
}

/** `POST /bo/v1/auth/enrollment/start` (no session): sets the password, draws a pending secret, answers it once. */
export async function startEnrollment(deps: Deps, token: string, password: string): Promise<StartEnrollmentResponse> {
  const { tokenHash, invitation, row } = await openInvitation(deps, token);
  const passwordHash = await hashPassword(password);
  const secret = randomBytes(20);
  const totpSecret = base32Encode(secret);
  const sealed = encryptSecret(secret, deps.config.totpKey, row.user_id);
  secret.fill(0);
  const pendingExpiresAtMs = Math.min(deps.nowMs() + ENROLLMENT_PENDING_TTL_MS, invitation.expiresAtMs);
  const email = await deps.db.inScope(scopeOf(row.operator_id), async (tx) => {
    await lockUser(tx, row.user_id);
    const updated = await tx.query<{ email: string }>(
      `UPDATE backoffice_users SET password_hash = $2, totp_secret_ciphertext = $3, totp_secret_key_ref = $4
        WHERE id = $1 AND disabled_at IS NULL AND second_factor_enrolled_at IS NULL RETURNING email`,
      [row.user_id, passwordHash, sealed, deps.config.totpKeyRef],
    );
    const found = updated[0];
    if (found === undefined) throw new ApiError('UNAUTHENTICATED');
    await deps.redis.savePendingEnrollment(row.user_id, { tokenHash, pendingExpiresAtMs }, Math.max(1, pendingExpiresAtMs - deps.nowMs()));
    return found.email;
  });
  return {
    userId: row.user_id,
    email,
    totpSecret,
    otpauthUri: otpauthUri(email, totpSecret),
    algorithm: TOTP_PARAMETERS.algorithm,
    digits: TOTP_PARAMETERS.digits,
    periodSeconds: TOTP_PARAMETERS.periodSeconds,
    pendingExpiresAtMs,
  };
}

/** Ten different backup codes. */
export function drawBackupCodes(): string[] {
  const codes = new Set<string>();
  while (codes.size < BACKUP_CODE_COUNT) codes.add(generateBackupCode());
  return [...codes];
}

/**
 * `POST /bo/v1/auth/enrollment/confirm` (no session): a code of the pending secret enrols it,
 * consumes the invitation and answers the backup codes once. A wrong code is a failed login.
 */
export async function confirmEnrollment(deps: Deps, token: string, code: string, clientAddress: string | null): Promise<ConfirmEnrollmentResponse> {
  const { tokenHash, row } = await openInvitation(deps, token);
  const pending = await deps.redis.readPendingEnrollment(row.user_id);
  if (pending === null || pending.tokenHash !== tokenHash || pending.pendingExpiresAtMs <= deps.nowMs() || row.totp_secret_ciphertext === null) throw new ApiError('UNAUTHENTICATED');
  const secret = decryptSecret(row.totp_secret_ciphertext, deps.config.totpKey, row.user_id);
  if (secret === null) {
    deps.logger.error('second_factor_secret_unreadable', { userId: row.user_id });
    throw new ApiError('UNAUTHENTICATED');
  }
  const step = matchTotp(secret, code, deps.totpNowMs());
  secret.fill(0);
  const right = step !== null && (await deps.redis.claimTotpStep(row.user_id, step));
  const scope = scopeOf(row.operator_id);
  if (!right) {
    const locked = await deps.db.inScope(scope, async (tx) => {
      await appendAudit(tx, { event: 'LOGIN_FAILED', actor: auditActor(row), operatorId: row.operator_id, objectType: 'backoffice_user', objectId: row.user_id, clientAddress });
      return countFailure(tx, row, clientAddress);
    });
    throw new ApiError(locked ? 'ACCOUNT_LOCKED' : 'UNAUTHENTICATED');
  }
  const backupCodes = drawBackupCodes();
  await deps.db.inScope(scope, async (tx) => {
    // One enrolment step of a user at a time; then the secret the code was checked against must still be the pending one.
    await lockUser(tx, row.user_id);
    const now = await readCredentialsById(tx, row.user_id);
    const ciphertext = row.totp_secret_ciphertext;
    if (now === null || now.disabled || now.second_factor_enrolled || now.totp_secret_ciphertext === null || ciphertext === null || !now.totp_secret_ciphertext.equals(ciphertext)) {
      throw new ApiError('UNAUTHENTICATED');
    }
    await tx.query(`UPDATE backoffice_users SET second_factor_enrolled_at = clock_timestamp(), failed_login_count = 0, locked_until = NULL WHERE id = $1`, [row.user_id]);
    await tx.query(`UPDATE backoffice_backup_codes SET used_at = clock_timestamp() WHERE user_id = $1 AND used_at IS NULL`, [row.user_id]);
    for (const backupCode of backupCodes) {
      await tx.query(`INSERT INTO backoffice_backup_codes (user_id, code_hash) VALUES ($1, $2)`, [row.user_id, backupCodeHash(backupCode)]);
    }
    await appendAudit(tx, { event: 'SECOND_FACTOR_ENROLLED', actor: auditActor(row), operatorId: row.operator_id, objectType: 'backoffice_user', objectId: row.user_id, clientAddress });
  });
  await deps.redis.consumeInvitation(row.user_id, tokenHash);
  return { userId: row.user_id, backupCodes };
}
