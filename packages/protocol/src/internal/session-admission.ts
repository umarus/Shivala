import * as v from 'valibot';

import { currencySchema } from '../shared/enums.js';
import { OPAQUE_ID_PATTERN, playerIdSchema, wallClockMsSchema } from '../shared/primitives.js';

/**
 * Admission of a player by the gateway: what the gateway knows of a session once its token is
 * verified, whoever issued the token and however it was verified (D-096, D-097; Q-13).
 *
 * THE SEAM. The gateway has ONE module that turns a session token into a `VerifiedSession` or
 * a refusal (`SessionVerification`). Everything else in the gateway reads a `VerifiedSession`
 * and never the token. Today that module verifies the SIMULATED token of the simulated Bet360
 * platform (`@shivala/protocol/simulated`, development only); the day Bet360 documents its
 * real token, that module is replaced and nothing else changes.
 *
 * This file is part of the PRODUCTION contract. It also holds what a production service needs
 * in order to RECOGNISE the simulation and refuse it: the prefix of a simulated token, the
 * shape of a simulation key identifier, the marker of a development secret, and the rule
 * "simulation only in development". A production service never imports
 * `@shivala/protocol/simulated`.
 *
 * No cryptography here (the package also serves the browser client).
 */

// ---------------------------------------------------------------------------
// The verified session
// ---------------------------------------------------------------------------

/**
 * Name of the player as Bet360 shows it: 1 to 32 characters, no control character, no space at
 * either end. It is NOT the masked name of the public feed (R-8, still open): masking is a
 * rule of the game, applied by whoever builds `feed.bet`.
 */
export const DISPLAY_NAME_MAX_LENGTH = 32;
/** C0 and C1 control characters, and the two Unicode line separators. */
function hasControlCharacter(text: string): boolean {
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) return true;
  }
  return false;
}
export const displayNameSchema = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(DISPLAY_NAME_MAX_LENGTH),
  v.check((name) => !hasControlCharacter(name), 'displayName: no control character'),
  v.check((name) => name === name.trim(), 'displayName: no space at either end'),
);
export type DisplayName = v.InferOutput<typeof displayNameSchema>;

/** Identifier of the session of the player AT BET360 (one login): opaque, safe to log, never a credential. */
export const platformSessionIdSchema = v.pipe(v.string(), v.regex(OPAQUE_ID_PATTERN, 'sessionId: 1-64 chars of [A-Za-z0-9_-]'));

/**
 * What the gateway holds for a connection once the token is verified. Six facts, and the list
 * of what the real Bet360 mechanism must provide in one way or another:
 * who (`playerId`), under which name (`displayName`), in which currency, in which Bet360
 * session (`sessionId`), since when the token exists (`issuedAtMs`) and until when it opens
 * connections (`expiresAtMs`).
 */
export const verifiedSessionSchema = v.pipe(
  v.strictObject({
    playerId: playerIdSchema,
    displayName: displayNameSchema,
    currency: currencySchema,
    sessionId: platformSessionIdSchema,
    /** Wall-clock instant the token was issued, on the clock of its issuer. */
    issuedAtMs: wallClockMsSchema,
    /** Wall-clock instant from which the token opens no connection any more. */
    expiresAtMs: wallClockMsSchema,
  }),
  v.check((session) => session.expiresAtMs > session.issuedAtMs, 'a session token expires after it is issued'),
);
export type VerifiedSession = v.InferOutput<typeof verifiedSessionSchema>;

/**
 * Why a token opens no connection. FOR THE LOG AND THE MEASURES ONLY: the player is told
 * `UNAUTHENTICATED` and the connection is closed with 4002 whatever the reason (never which
 * check failed). The refusals of `POST /session/validate` keep their own translation (D-050).
 */
export const SESSION_REFUSAL_REASONS = [
  /** No token was presented within the time the gateway allows. */
  'TOKEN_MISSING',
  /** Not the expected shape: parts, alphabet, length, payload that is not the expected object. */
  'TOKEN_MALFORMED',
  /** The token names a signing key the gateway does not hold. */
  'TOKEN_KEY_UNKNOWN',
  'TOKEN_SIGNATURE_INVALID',
  /** Issued in the future, beyond the tolerated gap between two clocks. */
  'TOKEN_NOT_YET_VALID',
  'TOKEN_EXPIRED',
  /** The token claims a life longer than the contract allows. */
  'TOKEN_LIFE_TOO_LONG',
  /** A simulated token, or a simulation key, presented to a service that is not in development (D-097). */
  'SIMULATED_TOKEN_FORBIDDEN',
  /** `POST /session/validate` answered for another player or another currency than the token (EC-50 d). */
  'SESSION_ANSWER_MISMATCH',
  /** The token was issued before the current session of the account was opened (`sessionMayReplaceHolder`). */
  'TOKEN_OLDER_THAN_SESSION',
] as const;
export const sessionRefusalReasonSchema = v.picklist(SESSION_REFUSAL_REASONS);
export type SessionRefusalReason = v.InferOutput<typeof sessionRefusalReasonSchema>;

/** Answer of the one module of the gateway that reads a session token. */
export type SessionVerification =
  | { readonly ok: true; readonly session: VerifiedSession }
  | { readonly ok: false; readonly reason: SessionRefusalReason };

/**
 * EC-36, second half — a token opens a connection that REPLACES the current session of the
 * account only if it was issued AFTER that session was opened. An evicted client that connects
 * again with the token it already used is therefore refused (`TOKEN_OLDER_THAN_SESSION`,
 * 4002): to come back it must obtain a fresh token from Bet360, which is an act of the player
 * on the page that hosts the game, not a loop of two clients evicting each other.
 *
 * `holder` is the current holder of the player READ IN REDIS by the script that accepts the
 * connection (`gateway-sessions.ts`, rule 1), `null` when there is none. Consequence for an
 * honest client: it asks for a fresh token before EVERY connection, the first one included.
 *
 * LIMITS, to be said. The two instants come from two clocks (the issuer, the gateway): with a
 * gap of d between them, a fresh token may be refused for d after a session was opened; the
 * client asks for another and tries again. And a client that asks for a fresh token in a loop
 * can still evict its replacement each time: only the platform, which knows the logins of an
 * account, can end that. Throws a `RangeError` when the holder is the one of another player.
 */
export function sessionMayReplaceHolder(
  session: { readonly playerId: string; readonly issuedAtMs: number },
  holder: { readonly playerId: string; readonly openedAtMs: number } | null,
): boolean {
  if (holder === null) return true;
  if (holder.playerId !== session.playerId) throw new RangeError('session admission: holder of another player');
  return session.issuedAtMs > holder.openedAtMs;
}

// ---------------------------------------------------------------------------
// Simulation only in development (D-097)
// ---------------------------------------------------------------------------

/** The two values of `NODE_ENV` that mean "development" (D-085 point 5). Anything else, absent included, is strict. */
export const DEVELOPMENT_NODE_ENVS = ['development', 'test'] as const;

type Environment = Readonly<Record<string, string | undefined>>;

export function isDevelopmentEnvironment(env: Environment): boolean {
  const nodeEnv = env['NODE_ENV'];
  return nodeEnv !== undefined && (DEVELOPMENT_NODE_ENVS as readonly string[]).includes(nodeEnv);
}

/** Environment variable that says which Bet360 a service talks to. */
export const INTEGRATION_MODE_ENV = 'BET360_INTEGRATION_MODE';
/** `real`: the Bet360 platform and wallet. `simulated`: the simulated platform and wallet, development only. */
export const INTEGRATION_MODES = ['real', 'simulated'] as const;
export type IntegrationMode = (typeof INTEGRATION_MODES)[number];

/** Why a service refuses to start on its integration mode. Stable codes, for the log and `RUNBOOK.md`. */
export const INTEGRATION_MODE_REFUSALS = ['INTEGRATION_MODE_INVALID', 'SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT'] as const;
export type IntegrationModeRefusal = (typeof INTEGRATION_MODE_REFUSALS)[number];

/**
 * The integration mode of a service, read from its environment. TWO KEYS are needed to turn
 * the simulation on: `BET360_INTEGRATION_MODE=simulated` AND a development `NODE_ENV`.
 * - variable absent: `real` — the simulation is never a default;
 * - `simulated` outside development: refusal, the service does not start;
 * - any other value: refusal (a typing mistake must not silently mean `real` nor `simulated`).
 */
export function resolveIntegrationMode(
  env: Environment,
): { readonly ok: true; readonly mode: IntegrationMode } | { readonly ok: false; readonly code: IntegrationModeRefusal } {
  const raw = env[INTEGRATION_MODE_ENV];
  if (raw === undefined || raw === 'real') return { ok: true, mode: 'real' };
  if (raw !== 'simulated') return { ok: false, code: 'INTEGRATION_MODE_INVALID' };
  if (!isDevelopmentEnvironment(env)) return { ok: false, code: 'SIMULATION_FORBIDDEN_OUTSIDE_DEVELOPMENT' };
  return { ok: true, mode: 'simulated' };
}

/**
 * First part of every token of the simulated platform ("shivala simulation, format 1"). A real
 * Bet360 token never starts with it. A service that is not in simulated mode refuses such a
 * token BEFORE any other check, and raises the alert `SIMULATED_TOKEN_PRESENTED`.
 */
export const SIMULATED_SESSION_TOKEN_PREFIX = 'shsim1';

export function looksLikeSimulatedSessionToken(token: string): boolean {
  return token.startsWith(`${SIMULATED_SESSION_TOKEN_PREFIX}.`);
}

/**
 * Shape of the identifier of a key that signs simulated tokens. A real key never has such an
 * identifier; a service that is not in simulated mode refuses to start when one is configured.
 */
export const SIMULATION_KEY_ID_PATTERN = /^dev-sim-[a-z0-9-]{1,48}$/;

export function isSimulationKeyId(keyId: string): boolean {
  return SIMULATION_KEY_ID_PATTERN.test(keyId);
}

/**
 * How every development secret of this repository starts (`.env.example`). Such a value is
 * public: outside development, a service refuses to start when one of its secrets starts with
 * it — the signing key of the wallet, an internal secret (D-093) or a session key alike.
 */
export const DEVELOPMENT_SECRET_MARKER = 'dev-only-not-a-secret';

/** `true` when the secret, as text or as bytes, starts with `DEVELOPMENT_SECRET_MARKER`. */
export function isDevelopmentSecret(secret: string | Uint8Array): boolean {
  if (typeof secret === 'string') return secret.startsWith(DEVELOPMENT_SECRET_MARKER);
  if (secret.length < DEVELOPMENT_SECRET_MARKER.length) return false;
  for (let index = 0; index < DEVELOPMENT_SECRET_MARKER.length; index += 1) {
    if (secret[index] !== DEVELOPMENT_SECRET_MARKER.charCodeAt(index)) return false;
  }
  return true;
}
