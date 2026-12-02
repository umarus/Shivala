/**
 * Authentication of the HTTP calls between our own services (D-060 point 2, D-093): today the
 * gateway calling the internal API of the bets service (`BETS_INTERNAL_API`), tomorrow the
 * customer-service access of D-066. NOT the calls to the wallet, which have their own contract
 * (`docs/WALLET-API.md` §7) and their own secret.
 *
 * MECHANISM: a secret shared by the two services, HMAC-SHA256 over a text that binds the call —
 * the same construction as the wallet signature, with other header names and a first line of
 * its own, so that a signature made for one can never be presented to the other.
 *
 * - ONE SECRET PER CALLING SERVICE, at least `INTERNAL_AUTH_MIN_SECRET_BYTES` long, named by a
 *   key identifier. The called service knows, for each key identifier, the caller it stands
 *   for and the routes that caller may use. Two keys may be valid at once: a secret is changed
 *   without a stop. A secret is never logged, nor is a signature.
 * - THE CALLED SERVICE CHECKS, in this order, BEFORE reading the body as JSON: the four headers
 *   are present once and well formed and the key is known; the signature is the expected one
 *   (constant-time comparison); the timestamp is within `INTERNAL_AUTH_MAX_SKEW_MS` of its own
 *   clock; the pair (key, nonce) was not accepted in the last
 *   `INTERNAL_AUTH_NONCE_RETENTION_MS`. Any failure: HTTP 401, no detail in the answer, the
 *   cause in the log; nothing is applied.
 * - WHAT IT DOES NOT COVER. The answer is not signed and nothing is encrypted: on a network
 *   that is not ours alone, TLS is required as well (deployment, J5). The memory of nonces is
 *   per replica: a call replayed to ANOTHER replica within the window is accepted — and
 *   changes nothing, every route that moves money being idempotent by `requestId`.
 *
 * This file holds no cryptography (the package also serves the browser client): it fixes the
 * names and the text to sign, so that the caller and the called cannot disagree on them.
 */

/** First line of the text to sign: the format and its version. */
export const INTERNAL_AUTH_SCHEME = 'shivala-internal-v1';

/** The four headers of an authenticated internal call, in lower case as Node.js reads them. */
export const INTERNAL_AUTH_HEADERS = {
  /** Identifier of the key, hence of the calling service. `INTERNAL_AUTH_KEY_ID_PATTERN`. */
  keyId: 'x-shivala-key-id',
  /** Instant of emission, wall-clock milliseconds, decimal digits. */
  timestamp: 'x-shivala-timestamp',
  /** Single-use random value. `INTERNAL_AUTH_NONCE_PATTERN`. */
  nonce: 'x-shivala-nonce',
  /** `INTERNAL_AUTH_SIGNATURE_PREFIX` followed by the HMAC-SHA256, 64 lower-case hexadecimal characters. */
  signature: 'x-shivala-signature',
} as const;

export const INTERNAL_AUTH_SIGNATURE_PREFIX = 'v1=';
export const INTERNAL_AUTH_SIGNATURE_PATTERN = /^v1=[0-9a-f]{64}$/;
export const INTERNAL_AUTH_KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const INTERNAL_AUTH_NONCE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
/** Largest accepted gap between the timestamp of a call and the clock of the called service. */
export const INTERNAL_AUTH_MAX_SKEW_MS = 30_000;
/** How long an accepted (key, nonce) pair is remembered: longer than a call stays acceptable. */
export const INTERNAL_AUTH_NONCE_RETENTION_MS = 3 * INTERNAL_AUTH_MAX_SKEW_MS;
/** Shortest secret accepted: 256 bits. */
export const INTERNAL_AUTH_MIN_SECRET_BYTES = 32;

const METHOD_PATTERN = /^[A-Z]{3,7}$/;
/** Path and query exactly as sent: starts with `/`, printable ASCII, no space. */
const TARGET_PATTERN = /^\/[\x21-\x7E]*$/;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

/** What a signature binds: who calls, when, once, which route, and which exact body. */
export interface InternalCallSignedParts {
  readonly keyId: string;
  readonly timestampMs: number;
  readonly nonce: string;
  /** HTTP method, upper case. */
  readonly method: string;
  /** Path and query exactly as sent, without scheme nor host. */
  readonly target: string;
  /** SHA-256 of the exact bytes of the body, lower-case hexadecimal (of the empty string when there is no body). */
  readonly bodySha256Hex: string;
}

/**
 * The exact text to sign: seven lines joined by `\n`, no final line break, UTF-8. No part can
 * hold a line break (each is checked), so two different calls never give the same text.
 * Throws a `RangeError` on a malformed part: a programming or configuration defect. The
 * message never quotes a value.
 */
export function buildInternalSigningText(parts: InternalCallSignedParts): string {
  if (!INTERNAL_AUTH_KEY_ID_PATTERN.test(parts.keyId)) throw new RangeError('internal call: malformed key identifier');
  if (!Number.isSafeInteger(parts.timestampMs) || parts.timestampMs < 0) throw new RangeError('internal call: malformed timestamp');
  if (!INTERNAL_AUTH_NONCE_PATTERN.test(parts.nonce)) throw new RangeError('internal call: malformed nonce');
  if (!METHOD_PATTERN.test(parts.method)) throw new RangeError('internal call: the method must be upper case');
  if (!TARGET_PATTERN.test(parts.target)) throw new RangeError('internal call: malformed request target');
  if (!SHA256_HEX_PATTERN.test(parts.bodySha256Hex)) throw new RangeError('internal call: malformed body digest');
  return [INTERNAL_AUTH_SCHEME, parts.keyId, String(parts.timestampMs), parts.nonce, parts.method, parts.target, parts.bodySha256Hex].join('\n');
}
