import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import {
  INTERNAL_AUTH_HEADERS,
  INTERNAL_AUTH_KEY_ID_PATTERN,
  INTERNAL_AUTH_MAX_SKEW_MS,
  INTERNAL_AUTH_MIN_SECRET_BYTES,
  INTERNAL_AUTH_NONCE_PATTERN,
  INTERNAL_AUTH_NONCE_RETENTION_MS,
  INTERNAL_AUTH_SIGNATURE_PATTERN,
  INTERNAL_AUTH_SIGNATURE_PREFIX,
  buildInternalSigningText,
} from '@shivala/protocol';

/**
 * Authentication of the calls RECEIVED by the bets service (D-060 point 2, D-093): the
 * cryptography of the contract `@shivala/protocol` `internal-auth.ts`, which fixes the four
 * headers and the seven lines of the text to sign and computes nothing itself.
 *
 * The checks, IN THIS ORDER, on the raw bytes of the body and before it is read as JSON:
 *  1. the four headers are present once and well formed, and the key is known;
 *  2. the signature is the expected one (constant-time comparison);
 *  3. the timestamp is within `INTERNAL_AUTH_MAX_SKEW_MS` of this clock;
 *  4. the pair (key, nonce) was not accepted in the last `INTERNAL_AUTH_NONCE_RETENTION_MS`;
 *  5. the key may call this route.
 * Any failure is the same answer for the caller (HTTP 401, no detail); the reason goes to the
 * log. Neither a secret nor a signature is ever logged or put in a message.
 */

/** One key of one calling service: who it stands for, and the routes it may call. */
export interface InternalAuthKey {
  readonly keyId: string;
  /** Shared secret, at least `INTERNAL_AUTH_MIN_SECRET_BYTES` bytes. */
  readonly secret: Uint8Array;
  /** Name of the calling service, for the log. */
  readonly caller: string;
  /** Paths (without query) this key may call. */
  readonly routes: readonly string[];
}

/** Why a call was refused. For the log only: the caller never learns which. */
export const INTERNAL_AUTH_FAILURES = ['HEADER_MISSING_OR_MALFORMED', 'KEY_UNKNOWN', 'SIGNATURE_INVALID', 'TIMESTAMP_OUT_OF_WINDOW', 'NONCE_REPLAYED', 'NONCE_MEMORY_FULL', 'ROUTE_NOT_ALLOWED'] as const;
export type InternalAuthFailure = (typeof INTERNAL_AUTH_FAILURES)[number];

export type InternalCallVerdict = { readonly ok: true; readonly keyId: string; readonly caller: string } | { readonly ok: false; readonly reason: InternalAuthFailure };

export interface InternalCallToVerify {
  /** Headers as Node.js gives them: lower-case names; a header received twice is not a single string. */
  readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  /** HTTP method as received. */
  readonly method: string;
  /** Path and query exactly as received. */
  readonly target: string;
  /** The exact bytes of the body (empty when there is none). */
  readonly body: Uint8Array;
}

const TIMESTAMP_PATTERN = /^[0-9]{1,16}$/;
/** Upper bound of the nonces remembered: beyond, calls are refused rather than accepted unchecked. */
const NONCE_MEMORY_LIMIT = 1_000_000;

const sha256Hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

function hmacHex(secret: Uint8Array, text: string): string {
  return createHmac('sha256', secret).update(text, 'utf8').digest('hex');
}

export interface InternalCallVerifierOptions {
  readonly keys: readonly InternalAuthKey[];
  /** Wall clock, Unix ms. Injected in tests. */
  readonly nowMs?: () => number;
}

export class InternalCallVerifier {
  readonly #keys = new Map<string, InternalAuthKey>();
  readonly #nowMs: () => number;
  /** Accepted (key, nonce) pairs and the instant each may be forgotten, in insertion order. */
  readonly #nonces = new Map<string, number>();

  constructor(options: InternalCallVerifierOptions) {
    for (const key of options.keys) {
      if (!INTERNAL_AUTH_KEY_ID_PATTERN.test(key.keyId)) throw new RangeError('internal auth: malformed key identifier');
      if (key.secret.byteLength < INTERNAL_AUTH_MIN_SECRET_BYTES) throw new RangeError(`internal auth: the secret of a key is shorter than ${String(INTERNAL_AUTH_MIN_SECRET_BYTES)} bytes`);
      if (this.#keys.has(key.keyId)) throw new RangeError('internal auth: the same key identifier is configured twice');
      this.#keys.set(key.keyId, key);
    }
    if (this.#keys.size === 0) throw new RangeError('internal auth: no key is configured');
    this.#nowMs = options.nowMs ?? Date.now;
  }

  verify(call: InternalCallToVerify): InternalCallVerdict {
    const header = (name: string): string | null => {
      const value = call.headers[name];
      return typeof value === 'string' ? value : null;
    };
    // 1. Headers and key.
    const keyId = header(INTERNAL_AUTH_HEADERS.keyId);
    const timestamp = header(INTERNAL_AUTH_HEADERS.timestamp);
    const nonce = header(INTERNAL_AUTH_HEADERS.nonce);
    const signature = header(INTERNAL_AUTH_HEADERS.signature);
    if (keyId === null || timestamp === null || nonce === null || signature === null) return { ok: false, reason: 'HEADER_MISSING_OR_MALFORMED' };
    if (!INTERNAL_AUTH_KEY_ID_PATTERN.test(keyId) || !TIMESTAMP_PATTERN.test(timestamp) || !INTERNAL_AUTH_NONCE_PATTERN.test(nonce) || !INTERNAL_AUTH_SIGNATURE_PATTERN.test(signature)) {
      return { ok: false, reason: 'HEADER_MISSING_OR_MALFORMED' };
    }
    const timestampMs = Number(timestamp);
    const key = this.#keys.get(keyId);
    if (key === undefined) return { ok: false, reason: 'KEY_UNKNOWN' };

    // 2. Signature, over the bytes received.
    let text: string;
    try {
      text = buildInternalSigningText({ keyId, timestampMs, nonce, method: call.method, target: call.target, bodySha256Hex: sha256Hex(call.body) });
    } catch {
      // A method or a target the contract cannot sign: nobody can have signed this call.
      return { ok: false, reason: 'SIGNATURE_INVALID' };
    }
    const expected = Buffer.from(hmacHex(key.secret, text), 'hex');
    const received = Buffer.from(signature.slice(INTERNAL_AUTH_SIGNATURE_PREFIX.length), 'hex');
    if (received.byteLength !== expected.byteLength || !timingSafeEqual(received, expected)) return { ok: false, reason: 'SIGNATURE_INVALID' };

    // 3. Timestamp.
    const nowMs = this.#nowMs();
    if (Math.abs(nowMs - timestampMs) > INTERNAL_AUTH_MAX_SKEW_MS) return { ok: false, reason: 'TIMESTAMP_OUT_OF_WINDOW' };

    // 4. Single use.
    this.#forget(nowMs);
    const pair = `${keyId}\n${nonce}`;
    if (this.#nonces.has(pair)) return { ok: false, reason: 'NONCE_REPLAYED' };
    if (this.#nonces.size >= NONCE_MEMORY_LIMIT) return { ok: false, reason: 'NONCE_MEMORY_FULL' };
    this.#nonces.set(pair, nowMs + INTERNAL_AUTH_NONCE_RETENTION_MS);

    // 5. What this caller may call.
    const path = call.target.split('?', 1)[0] ?? '';
    if (!key.routes.includes(path)) return { ok: false, reason: 'ROUTE_NOT_ALLOWED' };
    return { ok: true, keyId, caller: key.caller };
  }

  /** Number of (key, nonce) pairs remembered now. For the tests and the measures. */
  get rememberedNonces(): number {
    return this.#nonces.size;
  }

  #forget(nowMs: number): void {
    // Insertion order is expiry order: the retention is the same for every pair.
    for (const [pair, forgetAtMs] of this.#nonces) {
      if (forgetAtMs > nowMs) break;
      this.#nonces.delete(pair);
    }
  }
}

export interface InternalCallToSign {
  readonly keyId: string;
  readonly secret: Uint8Array;
  /** HTTP method, upper case. */
  readonly method: string;
  /** Path and query exactly as sent. */
  readonly target: string;
  /** The exact bytes sent as the body (empty when there is none). */
  readonly body: Uint8Array;
  readonly timestampMs?: number;
  readonly nonce?: string;
}

/**
 * The four headers of a signed internal call (the CALLING side of the contract). The gateway
 * has its own implementation (J3-Y1); this one serves the tests, the example of the README and
 * the operator tools of this package.
 */
export function signInternalCall(call: InternalCallToSign): Record<string, string> {
  if (call.secret.byteLength < INTERNAL_AUTH_MIN_SECRET_BYTES) throw new RangeError(`internal auth: the secret is shorter than ${String(INTERNAL_AUTH_MIN_SECRET_BYTES)} bytes`);
  const timestampMs = call.timestampMs ?? Date.now();
  const nonce = call.nonce ?? randomBytes(18).toString('base64url');
  const text = buildInternalSigningText({ keyId: call.keyId, timestampMs, nonce, method: call.method, target: call.target, bodySha256Hex: sha256Hex(call.body) });
  return {
    [INTERNAL_AUTH_HEADERS.keyId]: call.keyId,
    [INTERNAL_AUTH_HEADERS.timestamp]: String(timestampMs),
    [INTERNAL_AUTH_HEADERS.nonce]: nonce,
    [INTERNAL_AUTH_HEADERS.signature]: `${INTERNAL_AUTH_SIGNATURE_PREFIX}${hmacHex(call.secret, text)}`,
  };
}
