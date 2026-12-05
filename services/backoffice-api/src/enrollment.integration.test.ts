import { BACKOFFICE_API, BACKOFFICE_API_ADDITIONS, confirmEnrollmentResponseSchema, issueInvitationResponseSchema, startEnrollmentResponseSchema } from '@shivala/protocol/backoffice';
import { Redis } from 'ioredis';
import * as v from 'valibot';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { base32Decode } from './crypto.js';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from './demo.js';
import { pendingEnrollmentKey } from './redis-ports.js';
import { Client, TEST_PASSWORD, createTestUser, newRequestId, startHarness } from './testing/harness.js';
import type { Answer, Harness } from './testing/harness.js';

/**
 * D-120 — enrolment of a user created by the API, end to end by HTTP against PostgreSQL and
 * Redis: creation, invitation (once, replay without the token), start (password, secret once),
 * confirmation (backup codes once), then an ordinary login with the new secret.
 */

const SUPER_1 = DEMO_ACCOUNTS[0]?.email ?? '';
const XOF_ADMIN = DEMO_ACCOUNTS[2]?.email ?? '';
const NEW_PASSWORD = 'une phrase de passe assez longue';

const errorOf = (answer: Answer): unknown => (answer.body as { error?: unknown } | null)?.error;
const invitationPath = (userId: string): string => BACKOFFICE_API_ADDITIONS.issueInvitation.path.replace('{userId}', encodeURIComponent(userId));
const START = BACKOFFICE_API_ADDITIONS.startEnrollment.path;
const CONFIRM = BACKOFFICE_API_ADDITIONS.confirmEnrollment.path;

describe('D-120 — enrolment of the second factor of a created user', () => {
  let harness: Harness;
  let redis: Redis;
  const clients: Client[] = [];
  /** Every secret shown once in this file: none may be found in a log line, an audit line or Redis. */
  const secrets: string[] = [NEW_PASSWORD];

  const client = (): Client => {
    const created = new Client(harness);
    clients.push(created);
    return created;
  };
  const connect = async (email: string, password = DEMO_PASSWORD): Promise<Client> => {
    const created = client();
    expect((await created.login(email, password)).status, `login of ${email}`).toBe(200);
    return created;
  };
  /** Creates an account (MANAGE_USER: a fresh code first) of one role that needs one person. */
  const createUser = async (admin: Client, operatorId: string, label: string): Promise<string> => {
    expect((await admin.reauth()).status).toBe(200);
    const answer = await admin.post(BACKOFFICE_API.createUser.path, {
      requestId: newRequestId(),
      email: `${label}-${newRequestId().slice(0, 8)}@operateur.example`,
      displayName: label,
      belongsTo: { kind: 'OPERATOR', operatorId },
      roles: [{ role: 'CUSTOMER_SERVICE', scope: { kind: 'OPERATOR', operatorId }, exportsAllowed: false }],
    });
    expect(answer.status, answer.text).toBe(200);
    return (answer.body as { userId: string }).userId;
  };
  const invite = async (admin: Client, userId: string, requestId = newRequestId()): Promise<Answer> => admin.post(invitationPath(userId), { requestId });
  const tokenOf = (answer: Answer): string => {
    const token = (answer.body as { invitationToken: string }).invitationToken;
    secrets.push(token);
    return token;
  };

  beforeAll(async () => {
    harness = await startHarness();
    redis = new Redis(process.env['REDIS_URL'] ?? '', { lazyConnect: true });
    await redis.connect();
    await harness.pool.query(
      `INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id, status, demonstration)
       VALUES ('demo-eur', 'Démonstration EUR', 'TEST', 'FR', 'EUR', 'Europe/Paris', 'main', 'TEST', true) ON CONFLICT (id) DO NOTHING`,
    );
  });

  afterAll(async () => {
    // No log line, no audit line, no Redis value holds a token, the password, a secret or a backup code.
    const logs = harness.logLines.join('\n');
    const audit = (await harness.pool.query<{ line: string }>(`SELECT row_to_json(a)::text AS line FROM audit_log a`)).rows.map((row) => row.line).join('\n');
    const keys = await redis.keys('shivala:backoffice:*');
    const values: string[] = [];
    for (const key of keys) {
      const type = await redis.type(key);
      if (type === 'string') values.push(key, (await redis.get(key)) ?? '');
    }
    const stored = values.join('\n');
    for (const secret of secrets) {
      expect(logs).not.toContain(secret);
      expect(audit).not.toContain(secret);
      expect(stored).not.toContain(secret);
    }
    await redis.quit();
    await harness.close();
  });

  it('takes a new user from creation to an ordinary login, each secret shown once', async () => {
    const superAdmin = await connect(SUPER_1);
    const userId = await createUser(superAdmin, 'demo-xof', 'service-client');

    // A created account cannot log in before its enrolment.
    const early = client();
    const [row] = (await harness.pool.query<{ email: string }>(`SELECT email FROM backoffice_users WHERE id = $1`, [userId])).rows;
    const email = row?.email ?? '';
    expect(errorOf(await early.post('/bo/v1/auth/login', { email, password: NEW_PASSWORD }))).toBe('UNAUTHENTICATED');

    // The invitation asks for a fresh code (MANAGE_USER), then answers the token once.
    expect(errorOf(await invite(await connect(DEMO_ACCOUNTS[1]?.email ?? ''), userId))).toBe('REAUTHENTICATION_REQUIRED');
    expect((await superAdmin.reauth()).status).toBe(200);
    const requestId = newRequestId();
    const invited = await invite(superAdmin, userId, requestId);
    expect(invited.status, invited.text).toBe(200);
    expect(v.is(issueInvitationResponseSchema, invited.body)).toBe(true);
    const token = tokenOf(invited);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Its replay: same answer, without the token; no second audit line.
    const replay = await invite(superAdmin, userId, requestId);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual({ ...(invited.body as object), invitationToken: null });
    const invitationLines = await harness.pool.query(`SELECT 1 FROM audit_log WHERE action = 'MANAGE_USER' AND object_id = $1 AND request_id = $2`, [userId, requestId]);
    expect(invitationLines.rowCount).toBe(1);

    // Start: a wrong token, a short password, then the right ones.
    const person = client();
    expect(errorOf(await person.post(START, { invitationToken: 'A'.repeat(43), password: NEW_PASSWORD }))).toBe('UNAUTHENTICATED');
    expect(errorOf(await person.post(START, { invitationToken: token, password: 'court' }))).toBe('INVALID_REQUEST');
    const started = await person.post(START, { invitationToken: token, password: NEW_PASSWORD });
    expect(started.status, started.text).toBe(200);
    expect(v.is(startEnrollmentResponseSchema, started.body)).toBe(true);
    const start = started.body as { userId: string; email: string; totpSecret: string; otpauthUri: string };
    secrets.push(start.totpSecret);
    expect(start).toMatchObject({ userId, email });
    expect(start.otpauthUri).toContain(`otpauth://totp/Shivala:${encodeURIComponent(email)}?secret=${start.totpSecret}&issuer=Shivala`);
    const secret = base32Decode(start.totpSecret);
    if (secret === null) throw new Error('secret not base32');
    // The password works only once the second factor is enrolled.
    expect(errorOf(await early.post('/bo/v1/auth/login', { email, password: NEW_PASSWORD }))).toBe('UNAUTHENTICATED');

    // Confirm: a backup-shaped code is not a code of the application; a wrong code is a failure; the right one enrols.
    expect(errorOf(await person.post(CONFIRM, { invitationToken: token, code: 'ABCD-EFGH' }))).toBe('INVALID_REQUEST');
    expect(errorOf(await person.post(CONFIRM, { invitationToken: token, code: '000000' }))).toBe('UNAUTHENTICATED');
    const confirmed = await person.post(CONFIRM, { invitationToken: token, code: harness.codeOf(secret) });
    expect(confirmed.status, confirmed.text).toBe(200);
    expect(v.is(confirmEnrollmentResponseSchema, confirmed.body)).toBe(true);
    const backupCodes = (confirmed.body as { backupCodes: string[] }).backupCodes;
    secrets.push(...backupCodes);
    expect(Object.keys(confirmed.body as object).sort()).toEqual(['backupCodes', 'userId']);
    // No session was opened by the enrolment.
    expect(confirmed.setCookie).toBeNull();

    // The invitation is spent.
    expect(errorOf(await person.post(CONFIRM, { invitationToken: token, code: harness.codeOf(secret) }))).toBe('UNAUTHENTICATED');
    expect(errorOf(await person.post(START, { invitationToken: token, password: NEW_PASSWORD }))).toBe('UNAUTHENTICATED');

    // An ordinary login: password, then a code of the new secret.
    const user = client();
    expect((await user.post('/bo/v1/auth/login', { email, password: NEW_PASSWORD })).status).toBe(200);
    const opened = await user.post('/bo/v1/auth/second-factor', { code: harness.codeOf(secret) });
    expect(opened.status, opened.text).toBe(200);
    expect((opened.body as { user: { secondFactorEnrolled: boolean; userId: string } }).user).toMatchObject({ userId, secondFactorEnrolled: true });
    // And with a backup code, once.
    const other = client();
    expect((await other.post('/bo/v1/auth/login', { email, password: NEW_PASSWORD })).status).toBe(200);
    expect((await other.post('/bo/v1/auth/second-factor', { code: backupCodes[0] })).status).toBe(200);

    // Audit: the enrolment is written, by the user.
    const enrolled = await harness.pool.query(`SELECT user_id FROM audit_log WHERE action = 'SECOND_FACTOR_ENROLLED' AND object_id = $1`, [userId]);
    expect(enrolled.rows).toEqual([{ user_id: userId }]);
    // An enrolled user is not invited again (reset first, at two people).
    expect((await superAdmin.reauth()).status).toBe(200);
    expect(errorOf(await invite(superAdmin, userId))).toBe('STATE_CONFLICT');
  });

  it('keeps the invitation to the scope of the inviter, and a new invitation replaces the previous one', async () => {
    const xofAdmin = await connect(XOF_ADMIN);
    const eurAdminAccount = await createTestUser(harness, { operatorId: 'demo-eur', roles: ['OPERATOR_ADMIN'] });
    const eurAdmin = await connect(eurAdminAccount.email, TEST_PASSWORD);
    const userId = await createUser(xofAdmin, 'demo-xof', 'caisse');
    expect((await eurAdmin.reauth()).status).toBe(200);
    // Out of its scope, the user is not even found.
    expect(errorOf(await invite(eurAdmin, userId))).toBe('NOT_FOUND');

    expect((await xofAdmin.reauth()).status).toBe(200);
    const first = tokenOf(await invite(xofAdmin, userId));
    const second = tokenOf(await invite(xofAdmin, userId));
    expect(first).not.toBe(second);
    const person = client();
    expect(errorOf(await person.post(START, { invitationToken: first, password: NEW_PASSWORD }))).toBe('UNAUTHENTICATED');
    const started = await person.post(START, { invitationToken: second, password: NEW_PASSWORD });
    expect(started.status).toBe(200);
    secrets.push((started.body as { totpSecret: string }).totpSecret);

    // A pending secret that has expired cannot be confirmed (its 15 minutes are kept in Redis).
    const secret = base32Decode((started.body as { totpSecret: string }).totpSecret);
    if (secret === null) throw new Error('secret not base32');
    await redis.del(pendingEnrollmentKey(userId));
    expect(errorOf(await person.post(CONFIRM, { invitationToken: second, code: harness.codeOf(secret) }))).toBe('UNAUTHENTICATED');
  });

  it('locks the account after five wrong codes at the confirmation', async () => {
    const superAdmin = await connect(SUPER_1);
    const userId = await createUser(superAdmin, 'demo-eur', 'verrou');
    expect((await superAdmin.reauth()).status).toBe(200);
    const token = tokenOf(await invite(superAdmin, userId));
    const person = client();
    const started = await person.post(START, { invitationToken: token, password: NEW_PASSWORD });
    expect(started.status).toBe(200);
    secrets.push((started.body as { totpSecret: string }).totpSecret);
    const errors: unknown[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) errors.push(errorOf(await person.post(CONFIRM, { invitationToken: token, code: '000000' })));
    expect(errors).toEqual(['UNAUTHENTICATED', 'UNAUTHENTICATED', 'UNAUTHENTICATED', 'UNAUTHENTICATED', 'ACCOUNT_LOCKED']);
    const secret = base32Decode((started.body as { totpSecret: string }).totpSecret);
    if (secret === null) throw new Error('secret not base32');
    expect(errorOf(await person.post(CONFIRM, { invitationToken: token, code: harness.codeOf(secret) }))).toBe('ACCOUNT_LOCKED');
  });
});
