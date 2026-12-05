import type { UserScope } from '@shivala/protocol/backoffice';

import type { Deps } from './context.js';
import { backupCodeHash, csrfValueOf, decoyPasswordHash, decryptSecret, matchTotp, randomToken, sha256Hex, verifyPassword } from './crypto.js';
import { PLATFORM } from './database.js';
import type { Tx } from './database.js';
import { ApiError } from './errors.js';
import { appendAudit, loadUser, toMs, toMsOrNull } from './users.js';
import type { Actor } from './users.js';

/**
 * Accounts, sessions, second factor, re-authentication and locking (D-110, BACKOFFICE.md §7.2).
 *
 * - Login: address and password (scrypt), then a one-time code (TOTP, RFC 6238) or a backup
 *   code. The session cookie of the password step is good for the code only, for 5 minutes;
 *   the code REPLACES it by a new session (a session value known before the second factor is
 *   never the one of a connected user: no fixation).
 * - Session: a 256-bit value in a `__Host-` cookie (`HttpOnly`, `Secure`, `SameSite=Strict`);
 *   the base keeps its SHA-256. 30 minutes without a request or 10 hours at most.
 * - Anti-forgery: `X-CSRF-Token`, the HMAC of the session value under the key of the service
 *   (`csrfValueOf`), on every route that writes.
 * - Re-authentication: a new code, valid 5 minutes for the actions that ask for it.
 * - Locking: 5 failures (password or code) lock the account 15 minutes and end its sessions.
 */
export const SESSION_COOKIE = '__Host-shivala-bo';
export const SESSION_IDLE_MS = 30 * 60_000;
export const SESSION_MAX_MS = 10 * 60 * 60_000;
export const SECOND_FACTOR_DELAY_MS = 5 * 60_000;
export const REAUTHENTICATION_VALIDITY_MS = 5 * 60_000;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_DURATION_MS = 15 * 60_000;

export interface CredentialRow extends Record<string, unknown> {
  user_id: string;
  operator_id: string | null;
  password_hash: string;
  totp_secret_ciphertext: Buffer | null;
  second_factor_enrolled: boolean;
  disabled: boolean;
  failed_login_count: number;
  /** Computed by the database against its own clock. */
  locked: boolean;
}

const CREDENTIAL_COLUMNS = 'user_id, operator_id, password_hash, totp_secret_ciphertext, second_factor_enrolled, disabled, failed_login_count, coalesce(locked_until > clock_timestamp(), false) AS locked';

export const scopeOf = (operatorId: string | null): UserScope => (operatorId === null ? PLATFORM : { kind: 'OPERATOR', operatorId });
export const auditActor = (row: Pick<CredentialRow, 'user_id' | 'operator_id'>) => ({ userId: row.user_id, scope: scopeOf(row.operator_id) });

/** A session as found from its cookie. */
export interface ResolvedSession {
  readonly sessionValue: string;
  readonly sessionHash: string;
  readonly userId: string;
  readonly scope: UserScope;
  /** The second factor was given (otherwise only `/auth/second-factor` is open). */
  readonly verified: boolean;
  /** End of the window of the last re-authentication, when it is still open (database clock). */
  readonly reauthenticatedUntilMs: number | null;
  /** The earlier of the absolute end and the end by inactivity, as of this request. */
  readonly expiresAtMs: number;
}

/** Failures of the address before its password is even checked: a window of attempts per client address. */
export class AttemptLimiter {
  readonly #attempts = new Map<string, number[]>();

  constructor(
    readonly limit = 30,
    readonly windowMs = 5 * 60_000,
  ) {}

  /** `false` when the address has used its attempts in the window. Counts this one. */
  allow(address: string, nowMs: number): boolean {
    const recent = (this.#attempts.get(address) ?? []).filter((at) => at > nowMs - this.windowMs);
    if (recent.length >= this.limit) {
      this.#attempts.set(address, recent);
      return false;
    }
    recent.push(nowMs);
    this.#attempts.set(address, recent);
    if (this.#attempts.size > 10_000) {
      for (const [key, times] of this.#attempts) if (times.every((at) => at <= nowMs - this.windowMs)) this.#attempts.delete(key);
    }
    return true;
  }
}

async function readCredentials(tx: Tx, email: string): Promise<CredentialRow | null> {
  const rows = await tx.query<CredentialRow>(`SELECT ${CREDENTIAL_COLUMNS} FROM backoffice_user_credentials($1)`, [email.toLowerCase()]);
  return rows[0] ?? null;
}

export async function readCredentialsById(tx: Tx, userId: string): Promise<CredentialRow | null> {
  const rows = await tx.query<CredentialRow>(`SELECT ${CREDENTIAL_COLUMNS} FROM backoffice_user_credentials_by_id($1)`, [userId]);
  return rows[0] ?? null;
}

/**
 * Counts a failure (password or code) under the user's scope; at the fifth, locks the account
 * for 15 minutes, ends its sessions and writes `ACCOUNT_LOCKED`. Returns `true` when it locked.
 */
export async function countFailure(tx: Tx, row: CredentialRow, clientAddress: string | null): Promise<boolean> {
  const updated = await tx.query<{ failed_login_count: number }>(
    `UPDATE backoffice_users SET failed_login_count = failed_login_count + 1 WHERE id = $1 RETURNING failed_login_count`,
    [row.user_id],
  );
  if ((updated[0]?.failed_login_count ?? 0) < MAX_FAILED_ATTEMPTS) return false;
  await tx.query(`UPDATE backoffice_users SET failed_login_count = 0, locked_until = clock_timestamp() + $2::interval WHERE id = $1`, [row.user_id, `${String(LOCK_DURATION_MS)} milliseconds`]);
  await tx.query(`UPDATE backoffice_sessions SET ended_at = clock_timestamp() WHERE user_id = $1 AND ended_at IS NULL`, [row.user_id]);
  await appendAudit(tx, { event: 'ACCOUNT_LOCKED', actor: auditActor(row), operatorId: row.operator_id, objectType: 'backoffice_user', objectId: row.user_id, clientAddress });
  return true;
}


/** Inserts a session; returns its value (the cookie). `verified`: the second factor was given. */
async function openSession(deps: Deps, tx: Tx, userId: string, clientAddress: string | null, verified: boolean): Promise<string> {
  const value = randomToken();
  await tx.query(
    `INSERT INTO backoffice_sessions (session_hash, user_id, csrf_hash, client_address, expires_at, second_factor_at)
     VALUES ($1, $2, $3, $4, clock_timestamp() + $5::interval, CASE WHEN $6::boolean THEN clock_timestamp() END)`,
    [sha256Hex(value), userId, sha256Hex(csrfValueOf(value, deps.config.sessionKey)), clientAddress, `${String(verified ? SESSION_MAX_MS : SECOND_FACTOR_DELAY_MS)} milliseconds`, verified],
  );
  return value;
}

/**
 * `POST /bo/v1/auth/login`. Every refusal looks the same (`UNAUTHENTICATED`) whether the address
 * exists or not, and costs the same scrypt; a locked account answers `ACCOUNT_LOCKED`.
 * Returns the value of the session cookie that only the second factor may use.
 */
export async function login(deps: Deps, email: string, password: string, clientAddress: string | null): Promise<string> {
  const row = await deps.db.inScope(PLATFORM, (tx) => readCredentials(tx, email));
  if (row === null) {
    await verifyPassword(password, await decoyPasswordHash());
    await deps.db.inScope(PLATFORM, (tx) => appendAudit(tx, { event: 'LOGIN_FAILED', actor: null, operatorId: null, objectType: 'backoffice_user', objectId: null, clientAddress }));
    throw new ApiError('UNAUTHENTICATED');
  }
  const passwordOk = await verifyPassword(password, row.password_hash);
  const scope = scopeOf(row.operator_id);
  if (row.locked) throw new ApiError('ACCOUNT_LOCKED');
  const outcome = await deps.db.inScope(scope, async (tx) => {
    if (!passwordOk || row.disabled || !row.second_factor_enrolled || row.totp_secret_ciphertext === null) {
      await appendAudit(tx, { event: 'LOGIN_FAILED', actor: auditActor(row), operatorId: row.operator_id, objectType: 'backoffice_user', objectId: row.user_id, clientAddress });
      const locked = !row.disabled && (await countFailure(tx, row, clientAddress));
      return { ok: false as const, locked };
    }
    return { ok: true as const, session: await openSession(deps, tx, row.user_id, clientAddress, false) };
  });
  if (!outcome.ok) throw new ApiError(outcome.locked ? 'ACCOUNT_LOCKED' : 'UNAUTHENTICATED');
  return outcome.session;
}

/** Checks a one-time code or a backup code of the user, in `tx` (a backup code is spent there). */
async function checkCode(deps: Deps, tx: Tx, row: CredentialRow, code: string): Promise<boolean> {
  if (/^\d{6}$/.test(code)) {
    if (row.totp_secret_ciphertext === null) return false;
    const secret = decryptSecret(row.totp_secret_ciphertext, deps.config.totpKey, row.user_id);
    if (secret === null) {
      deps.logger.error('second_factor_secret_unreadable', { userId: row.user_id });
      return false;
    }
    const step = matchTotp(secret, code, deps.totpNowMs());
    secret.fill(0);
    return step !== null && (await deps.redis.claimTotpStep(row.user_id, step));
  }
  const spent = await tx.query(`UPDATE backoffice_backup_codes SET used_at = clock_timestamp() WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL RETURNING code_hash`, [
    row.user_id,
    backupCodeHash(code),
  ]);
  return spent.length === 1;
}

/** Finds the session of a cookie (under the platform scope: no user is known yet). `null`: none, ended, expired or idle. */
export async function resolveSession(deps: Deps, sessionValue: string): Promise<ResolvedSession | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(sessionValue)) return null;
  const sessionHash = sha256Hex(sessionValue);
  const rows = await deps.db.inScope(PLATFORM, async (tx) => {
    const found = await tx.query<{ user_id: string; operator_id: string | null; verified: boolean; reauthenticated_until: Date | null; expires_at: Date; last_seen_at: Date }>(
      `UPDATE backoffice_sessions s SET last_seen_at = clock_timestamp()
         FROM backoffice_users u
        WHERE s.session_hash = $1 AND u.id = s.user_id AND s.ended_at IS NULL AND u.disabled_at IS NULL
          AND s.expires_at > clock_timestamp() AND s.last_seen_at > clock_timestamp() - $2::interval
       RETURNING s.user_id, u.operator_id, s.second_factor_at IS NOT NULL AS verified,
                 CASE WHEN s.reauthenticated_at + $3::interval > clock_timestamp() THEN s.reauthenticated_at + $3::interval END AS reauthenticated_until,
                 s.expires_at, s.last_seen_at`,
      [sessionHash, `${String(SESSION_IDLE_MS)} milliseconds`, `${String(REAUTHENTICATION_VALIDITY_MS)} milliseconds`],
    );
    return found;
  });
  const row = rows[0];
  if (row === undefined) return null;
  return {
    sessionValue,
    sessionHash,
    userId: row.user_id,
    scope: scopeOf(row.operator_id),
    verified: row.verified,
    reauthenticatedUntilMs: toMsOrNull(row.reauthenticated_until),
    expiresAtMs: Math.min(toMs(row.expires_at), toMs(row.last_seen_at) + SESSION_IDLE_MS),
  };
}

/**
 * `POST /bo/v1/auth/second-factor`: the code of the session opened by the password. Success:
 * the old session ends, a new one is opened (new cookie), `LOGIN_SUCCEEDED`. Failure: counted.
 */
export async function giveSecondFactor(deps: Deps, session: ResolvedSession, code: string, clientAddress: string | null): Promise<string> {
  const row = await deps.db.inScope(session.scope, (tx) => readCredentialsById(tx, session.userId));
  if (row === null) throw new ApiError('UNAUTHENTICATED');
  if (row.locked) throw new ApiError('ACCOUNT_LOCKED');
  const outcome = await deps.db.inScope(session.scope, async (tx) => {
    if (!(await checkCode(deps, tx, row, code))) {
      await appendAudit(tx, { event: 'LOGIN_FAILED', actor: auditActor(row), operatorId: row.operator_id, objectType: 'backoffice_user', objectId: row.user_id, clientAddress });
      return { ok: false as const, locked: await countFailure(tx, row, clientAddress) };
    }
    await tx.query(`UPDATE backoffice_sessions SET ended_at = clock_timestamp() WHERE session_hash = $1`, [session.sessionHash]);
    await tx.query(`UPDATE backoffice_users SET failed_login_count = 0, locked_until = NULL, last_login_at = clock_timestamp() WHERE id = $1`, [row.user_id]);
    await appendAudit(tx, { event: 'LOGIN_SUCCEEDED', actor: auditActor(row), operatorId: row.operator_id, objectType: 'backoffice_user', objectId: row.user_id, clientAddress });
    return { ok: true as const, session: await openSession(deps, tx, row.user_id, clientAddress, true) };
  });
  if (!outcome.ok) throw new ApiError(outcome.locked ? 'ACCOUNT_LOCKED' : 'UNAUTHENTICATED');
  return outcome.session;
}

/** `POST /bo/v1/auth/reauth`: a fresh code opens 5 minutes for the actions that ask for it. */
export async function reauthenticate(deps: Deps, session: ResolvedSession, code: string, clientAddress: string | null): Promise<void> {
  const row = await deps.db.inScope(session.scope, (tx) => readCredentialsById(tx, session.userId));
  if (row === null) throw new ApiError('UNAUTHENTICATED');
  if (row.locked) throw new ApiError('ACCOUNT_LOCKED');
  const outcome = await deps.db.inScope(session.scope, async (tx) => {
    if (!(await checkCode(deps, tx, row, code))) {
      await appendAudit(tx, { event: 'LOGIN_FAILED', actor: auditActor(row), operatorId: row.operator_id, objectType: 'backoffice_user', objectId: row.user_id, clientAddress });
      return { ok: false as const, locked: await countFailure(tx, row, clientAddress) };
    }
    await tx.query(`UPDATE backoffice_sessions SET reauthenticated_at = clock_timestamp() WHERE session_hash = $1`, [session.sessionHash]);
    await tx.query(`UPDATE backoffice_users SET failed_login_count = 0 WHERE id = $1`, [row.user_id]);
    await appendAudit(tx, { event: 'REAUTHENTICATED', actor: auditActor(row), operatorId: row.operator_id, objectType: 'backoffice_user', objectId: row.user_id, clientAddress });
    return { ok: true as const };
  });
  if (!outcome.ok) throw new ApiError(outcome.locked ? 'ACCOUNT_LOCKED' : 'REAUTHENTICATION_REQUIRED');
}

export async function logout(deps: Deps, session: ResolvedSession, actor: Actor, clientAddress: string | null): Promise<void> {
  await deps.db.inScope(session.scope, async (tx) => {
    await tx.query(`UPDATE backoffice_sessions SET ended_at = clock_timestamp() WHERE session_hash = $1 AND ended_at IS NULL`, [session.sessionHash]);
    await appendAudit(tx, {
      event: 'LOGOUT',
      actor: { userId: actor.userId, scope: actor.scope },
      operatorId: actor.scope.kind === 'OPERATOR' ? actor.scope.operatorId : null,
      objectType: 'backoffice_user',
      objectId: actor.userId,
      clientAddress,
    });
  });
}

/** The `me` answer of a session (`meSchema`): never a password, a code or a secret. */
export async function meOf(deps: Deps, session: ResolvedSession) {
  const user = await deps.db.inScope(session.scope, (tx) => loadUser(tx, session.userId));
  if (user === null || user.disabled) throw new ApiError('UNAUTHENTICATED');
  return {
    user,
    csrf: csrfValueOf(session.sessionValue, deps.config.sessionKey),
    sessionExpiresAtMs: session.expiresAtMs,
    reauthenticatedUntilMs: session.reauthenticatedUntilMs,
  };
}

/** `true` while the last re-authentication of the session is less than 5 minutes old (as of the request). */
export function isReauthenticated(_deps: Deps, session: ResolvedSession): boolean {
  return session.reauthenticatedUntilMs !== null;
}
