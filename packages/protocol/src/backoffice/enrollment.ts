import * as v from 'valibot';

import { requestIdSchema, wallClockMsSchema } from '../shared/primitives.js';
import { userIdSchema } from '../internal/multi-operator/identifiers.js';

/**
 * Enrolment of a user created by the API (J6-A3, D-120; request of Yao, J6-Y2 point 1, the most
 * urgent): BACKOFFICE.md §5 E3 and §9 ask for an invitation by a single-use link, valid 24
 * hours, and the enrolment of the one-time code BEFORE any access. Until now no route did it: a
 * user created by `createUser` could never log in.
 *
 * 1. INVITATION — `POST /bo/v1/users/{userId}/invitation` (`MANAGE_USER`, reauthentication,
 *    audited): the API draws an invitation token (256 bits), keeps its SHA-256 only, and answers
 *    the token ONCE. The administrator hands the link `<back-office>/enrolement#invitation=<token>`
 *    to the person by a channel of his own (no e-mail is sent by the platform in V1). A new
 *    invitation replaces the previous one. Refused (`STATE_CONFLICT`) for a disabled user and for
 *    a user whose second factor is enrolled (reset it first: `SECOND_FACTOR_RESET`, two people).
 *    The replay of the same `requestId` answers the same, WITHOUT the token (`invitationToken:
 *    null`): the replay store never holds it.
 * 2. START — `POST /bo/v1/auth/enrollment/start` (no session): the token and the password chosen
 *    by the person (12 characters at least, D-110). The API checks the token (unknown, used,
 *    expired, user disabled: `UNAUTHENTICATED`, no detail), stores the scrypt hash of the
 *    password, draws a NEW TOTP secret (160 bits) kept encrypted and pending, and answers it ONCE
 *    with its `otpauth://` URI, for the authenticator application. Starting again before step 3
 *    replaces the pending secret and the password. The pending secret lives
 *    `ENROLLMENT_PENDING_TTL_MS`.
 * 3. CONFIRM — `POST /bo/v1/auth/enrollment/confirm` (no session): the token and a six-digit code
 *    of the pending secret. A right code makes the secret the user's, CONSUMES the invitation,
 *    sets `secondFactorEnrolled`, writes `SECOND_FACTOR_ENROLLED` to the audit log, and answers
 *    the TEN backup codes ONCE (only their hashes are kept). A wrong code counts as a failed
 *    login of the user (five: locked, D-110). No session is opened: the person then logs in
 *    normally (`login`, then `secondFactor`).
 * Never in a log, the audit log, Redis or a URL sent to a server: the token, the password, the
 * secret, a code. The token travels in the FRAGMENT of the link and in request bodies only.
 * Errors: the codes of `BACKOFFICE_ERROR_HTTP_STATUS` (no new code): `INVALID_REQUEST`,
 * `UNAUTHENTICATED`, `ACCOUNT_LOCKED`, `RATE_LIMITED` (per address, like `login`), and
 * `STATE_CONFLICT` for the invitation.
 */
export const INVITATION_TTL_MS = 24 * 60 * 60 * 1_000;
export const ENROLLMENT_PENDING_TTL_MS = 15 * 60 * 1_000;
export const BACKUP_CODE_COUNT = 10;

/** TOTP of RFC 6238 as the authenticator applications read it (D-110). */
export const TOTP_PARAMETERS = Object.freeze({ algorithm: 'SHA1', digits: 6, periodSeconds: 30, issuer: 'Shivala' } as const);

/** An invitation token: 256 random bits, base64url without padding. */
export const invitationTokenSchema = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/, 'invitation token: 43 base64url chars'));
/** A TOTP secret in base32 (RFC 4648, no padding): 160 bits are 32 characters. */
export const totpSecretSchema = v.pipe(v.string(), v.regex(/^[A-Z2-7]{32}$/, 'TOTP secret: 32 base32 chars'));
/** A backup code, as typed at the second factor (`secondFactorCodeSchema` accepts it). */
export const backupCodeSchema = v.pipe(v.string(), v.regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/, 'backup code: XXXX-XXXX'));
/** Six digits of the authenticator application: a backup code cannot confirm an enrolment. */
export const totpCodeSchema = v.pipe(v.string(), v.regex(/^\d{6}$/, 'a 6-digit code'));
/** Same rule as `loginBodySchema.password`. */
export const newPasswordSchema = v.pipe(v.string(), v.minLength(12), v.maxLength(256));

export const issueInvitationBodySchema = v.strictObject({ requestId: requestIdSchema });
export type IssueInvitationBody = v.InferOutput<typeof issueInvitationBodySchema>;

export const issueInvitationResponseSchema = v.strictObject({
  userId: userIdSchema,
  /** The token, ONCE; `null` when the answer is a replay of the same `requestId`. */
  invitationToken: v.nullable(invitationTokenSchema),
  expiresAtMs: wallClockMsSchema,
});
export type IssueInvitationResponse = v.InferOutput<typeof issueInvitationResponseSchema>;

export const startEnrollmentBodySchema = v.strictObject({ invitationToken: invitationTokenSchema, password: newPasswordSchema });
export type StartEnrollmentBody = v.InferOutput<typeof startEnrollmentBodySchema>;

export const startEnrollmentResponseSchema = v.pipe(
  v.strictObject({
    userId: userIdSchema,
    email: v.pipe(v.string(), v.maxLength(254), v.email()),
    /** Shown ONCE, to be typed or scanned into the authenticator application. */
    totpSecret: totpSecretSchema,
    /** `otpauth://totp/<issuer>:<email>?secret=<secret>&issuer=<issuer>&algorithm=SHA1&digits=6&period=30`, for a QR code drawn by the page. */
    otpauthUri: v.pipe(v.string(), v.maxLength(1_024), v.startsWith('otpauth://totp/')),
    algorithm: v.literal(TOTP_PARAMETERS.algorithm),
    digits: v.literal(TOTP_PARAMETERS.digits),
    periodSeconds: v.literal(TOTP_PARAMETERS.periodSeconds),
    pendingExpiresAtMs: wallClockMsSchema,
  }),
  v.check(({ otpauthUri, totpSecret }) => otpauthUri.includes(`secret=${totpSecret}`), 'the URI carries the secret of the answer'),
);
export type StartEnrollmentResponse = v.InferOutput<typeof startEnrollmentResponseSchema>;

export const confirmEnrollmentBodySchema = v.strictObject({ invitationToken: invitationTokenSchema, code: totpCodeSchema });
export type ConfirmEnrollmentBody = v.InferOutput<typeof confirmEnrollmentBodySchema>;

export const confirmEnrollmentResponseSchema = v.strictObject({
  userId: userIdSchema,
  /** The ten backup codes, ONCE: only their hashes are kept. */
  backupCodes: v.pipe(
    v.array(backupCodeSchema),
    v.length(BACKUP_CODE_COUNT),
    v.check((codes) => new Set(codes).size === codes.length, 'ten different codes'),
  ),
});
export type ConfirmEnrollmentResponse = v.InferOutput<typeof confirmEnrollmentResponseSchema>;

/** The answers that carry a secret ONCE, and the fields that do: no other answer of `/bo/v1` may. */
export const ONE_TIME_SECRET_FIELDS = {
  issueInvitation: ['invitationToken'],
  startEnrollment: ['totpSecret', 'otpauthUri'],
  confirmEnrollment: ['backupCodes'],
} as const;
