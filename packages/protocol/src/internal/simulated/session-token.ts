import * as v from 'valibot';

import { currencySchema } from '../../shared/enums.js';
import { playerIdSchema, wallClockMsSchema } from '../../shared/primitives.js';
import { validate } from '../../shared/validation.js';
import type { Result } from '../../shared/validation.js';
import {
  SIMULATED_SESSION_TOKEN_PREFIX,
  SIMULATION_KEY_ID_PATTERN,
  displayNameSchema,
  platformSessionIdSchema,
} from '../session-admission.js';
import type { SessionRefusalReason, VerifiedSession } from '../session-admission.js';

/**
 * SESSION TOKEN OF THE SIMULATED BET360 PLATFORM (D-096). A SIMULATION HYPOTHESIS: Bet360 has
 * not said what its real token is (Q-13, question P-4 of docs/WALLET-API.md). Nothing here is
 * a commitment of Bet360, and nothing here may be accepted outside development (D-097).
 *
 * FORM — three parts joined by a dot, 2 048 characters at most, alphabet `A-Z a-z 0-9 _ - .`:
 *
 *     shsim1 . <payload> . <signature>
 *
 * - `shsim1`: the fixed prefix that makes the token recognisable as simulated;
 * - payload: base64url without padding of the UTF-8 JSON of the claims, keys in the order of
 *   `SIMULATED_SESSION_TOKEN_CLAIM_ORDER`, no white space;
 * - signature: HMAC-SHA256 of the ASCII text `shsim1.<payload>` under the key named by the
 *   claim `keyId`, 64 lower-case hexadecimal characters.
 *
 * It is deliberately NOT a JWT: no header, no choice of algorithm, nothing a library would
 * interpret. The gateway checks it with no network call; the signature is computed by the
 * simulated platform and checked by the gateway with `node:crypto` — this package holds no
 * cryptography (it also serves the browser), it fixes the text to sign.
 *
 * ORDER OF THE CHECKS, for the one module of the gateway that reads a token:
 * 0. the service is in simulated mode (`resolveIntegrationMode`), otherwise the token is
 *    refused on its prefix alone (`SIMULATED_TOKEN_FORBIDDEN`) and an alert is raised;
 * 1. `parseUnverifiedSimulatedSessionToken` — shape; nothing it returns is trusted yet;
 * 2. the key named by `keyId` is held by the gateway (`TOKEN_KEY_UNKNOWN` otherwise);
 * 3. the signature of `signingText` is the expected one, compared in constant time;
 * 4. `judgeSimulatedSessionTokenTimes` against the clock of the gateway;
 * 5. `POST /session/validate` (SPEC §6, unchanged): the wallet answers for the SAME player and
 *    the SAME currency as the token (`SESSION_ANSWER_MISMATCH` otherwise), and gives `limits`;
 * 6. `sessionMayReplaceHolder` against the current holder of the account, then the session
 *    contract (`gateway-sessions.ts`).
 * The token is never logged, never written to Redis, never sent to another service than the
 * wallet connector; `sessionId` is what the logs name.
 */

/** Issuer written in every simulated token. */
export const SIMULATED_SESSION_TOKEN_ISSUER = 'bet360-simulator';

export const SIMULATED_SESSION_TOKEN_MAX_LENGTH = 2_048;

/** Starting values of the simulation, in milliseconds. The life of a token is a setting of the platform. */
export const SIMULATED_SESSION_TOKEN_TIMES = {
  /** Life of a token issued by the simulated platform, by default: 5 minutes. */
  defaultLifeMs: 300_000,
  /** Shortest and longest life the platform may be configured with. */
  minLifeMs: 1_000,
  maxLifeMs: 3_600_000,
  /** A token issued "in the future" by less than this is accepted: gap between two clocks. */
  clockToleranceMs: 5_000,
} as const;

/** The claims of a simulated token. Strict: an unknown claim is refused. */
export const simulatedSessionTokenClaimsSchema = v.pipe(
  v.strictObject({
    issuer: v.literal(SIMULATED_SESSION_TOKEN_ISSUER),
    /** Key that signed the token. Always a simulation key (`SIMULATION_KEY_ID_PATTERN`). */
    keyId: v.pipe(v.string(), v.regex(SIMULATION_KEY_ID_PATTERN, 'keyId: a simulation key identifier (dev-sim-…)')),
    sessionId: platformSessionIdSchema,
    playerId: playerIdSchema,
    displayName: displayNameSchema,
    currency: currencySchema,
    issuedAtMs: wallClockMsSchema,
    expiresAtMs: wallClockMsSchema,
  }),
  v.check((claims) => claims.expiresAtMs > claims.issuedAtMs, 'a session token expires after it is issued'),
);
export type SimulatedSessionTokenClaims = v.InferOutput<typeof simulatedSessionTokenClaimsSchema>;

/** Order of the keys in the JSON of the payload. One content, one text. */
export const SIMULATED_SESSION_TOKEN_CLAIM_ORDER = [
  'issuer',
  'keyId',
  'sessionId',
  'playerId',
  'displayName',
  'currency',
  'issuedAtMs',
  'expiresAtMs',
] as const satisfies readonly (keyof SimulatedSessionTokenClaims)[];

export const SIMULATED_SESSION_TOKEN_SIGNATURE_PATTERN = /^[0-9a-f]{64}$/;
const PAYLOAD_PATTERN = /^[A-Za-z0-9_-]+$/;

function toBase64Url(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function fromBase64Url(payload: string): string | null {
  try {
    const padded = payload.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (payload.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * The exact ASCII text the simulated platform signs: `shsim1.<payload>`. Throws a `RangeError`
 * on claims that do not match the schema — a defect of the platform; the message quotes no value.
 */
export function buildSimulatedSessionTokenSigningText(claims: SimulatedSessionTokenClaims): string {
  const checked = validate(simulatedSessionTokenClaimsSchema, claims);
  if (!checked.ok) throw new RangeError(`simulated session token: invalid claims (${checked.error.map((issue) => issue.path).join(', ')})`);
  const ordered = Object.fromEntries(SIMULATED_SESSION_TOKEN_CLAIM_ORDER.map((key) => [key, checked.value[key]]));
  return `${SIMULATED_SESSION_TOKEN_PREFIX}.${toBase64Url(JSON.stringify(ordered))}`;
}

/** The token: the signed text, a dot, the signature in lower-case hexadecimal. */
export function assembleSimulatedSessionToken(signingText: string, signatureHex: string): string {
  if (!SIMULATED_SESSION_TOKEN_SIGNATURE_PATTERN.test(signatureHex)) throw new RangeError('simulated session token: malformed signature');
  const token = `${signingText}.${signatureHex}`;
  if (token.length > SIMULATED_SESSION_TOKEN_MAX_LENGTH) throw new RangeError('simulated session token: too long');
  return token;
}

/** A token whose SHAPE is right. Its signature is NOT checked: nothing in it is true yet. */
export interface UnverifiedSimulatedSessionToken {
  readonly claims: SimulatedSessionTokenClaims;
  /** What the signature must be the HMAC-SHA256 of, under the key `claims.keyId`. */
  readonly signingText: string;
  readonly signatureHex: string;
}

/**
 * Step 1 of the checks: shape only. Never throws. The caller MUST then check the signature
 * (steps 2 and 3) before believing any claim; the name of the function says so on purpose.
 * A token whose payload is not the canonical text of its claims is refused: one content, one token.
 */
export function parseUnverifiedSimulatedSessionToken(token: unknown): Result<UnverifiedSimulatedSessionToken, SessionRefusalReason> {
  const malformed = { ok: false, error: 'TOKEN_MALFORMED' } as const;
  if (typeof token !== 'string' || token.length === 0) return { ok: false, error: 'TOKEN_MISSING' };
  if (token.length > SIMULATED_SESSION_TOKEN_MAX_LENGTH) return malformed;
  const parts = token.split('.');
  const [prefix, payload, signatureHex] = parts;
  if (parts.length !== 3 || prefix !== SIMULATED_SESSION_TOKEN_PREFIX || payload === undefined || signatureHex === undefined) return malformed;
  if (!PAYLOAD_PATTERN.test(payload) || !SIMULATED_SESSION_TOKEN_SIGNATURE_PATTERN.test(signatureHex)) return malformed;
  const json = fromBase64Url(payload);
  if (json === null) return malformed;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return malformed;
  }
  const claims = validate(simulatedSessionTokenClaimsSchema, raw);
  if (!claims.ok) return malformed;
  const signingText = `${prefix}.${payload}`;
  if (buildSimulatedSessionTokenSigningText(claims.value) !== signingText) return malformed;
  return { ok: true, value: { claims: claims.value, signingText, signatureHex } };
}

/**
 * Step 4 of the checks: the instants of a token whose signature is good, against the clock of
 * the gateway. `null` when the token opens a connection at `nowMs`.
 */
export function judgeSimulatedSessionTokenTimes(
  claims: Pick<SimulatedSessionTokenClaims, 'issuedAtMs' | 'expiresAtMs'>,
  nowMs: number,
): Extract<SessionRefusalReason, 'TOKEN_LIFE_TOO_LONG' | 'TOKEN_NOT_YET_VALID' | 'TOKEN_EXPIRED'> | null {
  if (claims.expiresAtMs - claims.issuedAtMs > SIMULATED_SESSION_TOKEN_TIMES.maxLifeMs) return 'TOKEN_LIFE_TOO_LONG';
  if (claims.issuedAtMs > nowMs + SIMULATED_SESSION_TOKEN_TIMES.clockToleranceMs) return 'TOKEN_NOT_YET_VALID';
  if (nowMs >= claims.expiresAtMs) return 'TOKEN_EXPIRED';
  return null;
}

/** What the rest of the gateway keeps of a token once every check has passed: no key, no issuer, no token. */
export function toVerifiedSession(claims: SimulatedSessionTokenClaims): VerifiedSession {
  return {
    playerId: claims.playerId,
    displayName: claims.displayName,
    currency: claims.currency,
    sessionId: claims.sessionId,
    issuedAtMs: claims.issuedAtMs,
    expiresAtMs: claims.expiresAtMs,
  };
}
