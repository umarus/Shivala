import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import type { Result } from '@shivala/protocol';

/**
 * HMAC signature of the calls to the wallet (SPEC §6, docs/WALLET-API.md §7).
 *
 * Every request carries four headers. The signature is an HMAC-SHA256, keyed with a secret
 * shared by the game and the wallet, of this text (seven lines joined by "\n", no final "\n"):
 *
 *     v1
 *     <key id>
 *     <timestamp, Unix milliseconds>
 *     <nonce>
 *     <HTTP method, upper case>
 *     <request target: path and query exactly as sent>
 *     <SHA-256 of the body bytes, lower-case hex; of the empty string when there is no body>
 *
 * Replay protection: the timestamp bounds the life of a captured request, the nonce makes
 * each request unique inside that window. Both are signed.
 *
 * The secret comes from the configuration of the service. It never appears in the repository,
 * in a log or in an error.
 */

export const WALLET_SIGNATURE_VERSION = 'v1';

/** Header names, lower case (HTTP header names are case-insensitive). */
export const WALLET_SIGNATURE_HEADERS = {
  keyId: 'x-game-key-id',
  timestamp: 'x-game-timestamp',
  nonce: 'x-game-nonce',
  signature: 'x-game-signature',
} as const;

/** Largest accepted gap between the signed timestamp and the verifier's clock. Configurable. */
export const WALLET_SIGNATURE_MAX_SKEW_MS = 30_000;

/**
 * How long the verifier remembers an accepted (key, nonce), counted from the acceptance.
 * A request stamped T is acceptable while the verifier's clock is in [T - skew ; T + skew]:
 * accepted at T - skew, it stays acceptable for 2 x skew. The memory must outlast that, with
 * a margin (gap EC-37): three times the window.
 */
export const WALLET_NONCE_RETENTION_MS = 3 * WALLET_SIGNATURE_MAX_SKEW_MS;

/** Smallest accepted secret: 256 bits. */
export const WALLET_SIGNATURE_MIN_SECRET_BYTES = 32;

export const WALLET_KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const WALLET_NONCE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const TIMESTAMP_PATTERN = /^[1-9][0-9]{0,15}$/;
const SIGNATURE_PATTERN = /^v1=([0-9a-f]{64})$/;
const METHOD_PATTERN = /^[A-Z]+$/;
/** Origin-form request target: starts with "/", printable ASCII, no space. */
const REQUEST_TARGET_PATTERN = /^\/[\x21-\x7E]*$/;

export interface WalletSignedParts {
  readonly keyId: string;
  /** Wall-clock time of the request, Unix milliseconds. Injected, never read here. */
  readonly timestampMs: number;
  readonly nonce: string;
  /** Upper case: `GET`, `POST`. */
  readonly method: string;
  /** Path and query exactly as sent on the wire, base path included (`/debit`, `/balance?playerId=…`). */
  readonly requestTarget: string;
  /** Exact bytes of the body; empty for a request without body. */
  readonly body: Uint8Array;
}

export interface SignWalletRequestInput extends WalletSignedParts {
  readonly secret: Uint8Array;
}

export type WalletSignatureHeaders = Readonly<
  Record<(typeof WALLET_SIGNATURE_HEADERS)[keyof typeof WALLET_SIGNATURE_HEADERS], string>
>;

/** SHA-256 of the body bytes, lower-case hexadecimal. */
export function hashWalletBody(body: Uint8Array): string {
  return createHash('sha256').update(body).digest('hex');
}

/** A fresh nonce: 128 random bits, base64url (22 characters). */
export function generateWalletNonce(): string {
  return randomBytes(16).toString('base64url');
}

const assertSignableParts = (parts: WalletSignedParts): void => {
  if (!WALLET_KEY_ID_PATTERN.test(parts.keyId)) {
    throw new RangeError('wallet signature: malformed key id');
  }
  if (!Number.isSafeInteger(parts.timestampMs) || !TIMESTAMP_PATTERN.test(String(parts.timestampMs))) {
    throw new RangeError('wallet signature: timestamp must be a positive integer of milliseconds');
  }
  if (!WALLET_NONCE_PATTERN.test(parts.nonce)) {
    throw new RangeError('wallet signature: malformed nonce');
  }
  if (!METHOD_PATTERN.test(parts.method)) {
    throw new RangeError('wallet signature: method must be upper case');
  }
  if (!REQUEST_TARGET_PATTERN.test(parts.requestTarget)) {
    throw new RangeError('wallet signature: malformed request target');
  }
};

/**
 * The exact text that is signed. No field can contain a line break (each one is checked), so
 * two different requests never produce the same text.
 */
export function buildWalletSigningString(parts: WalletSignedParts): string {
  assertSignableParts(parts);
  return [
    WALLET_SIGNATURE_VERSION,
    parts.keyId,
    String(parts.timestampMs),
    parts.nonce,
    parts.method,
    parts.requestTarget,
    hashWalletBody(parts.body),
  ].join('\n');
}

const computeSignature = (parts: WalletSignedParts, secret: Uint8Array): Buffer =>
  createHmac('sha256', secret).update(buildWalletSigningString(parts), 'utf8').digest();

/**
 * Signs a request. Deterministic: same parts and same secret give the same headers.
 * Throws a `RangeError` on a malformed part or a secret shorter than 256 bits: both are
 * configuration or programming defects, never a runtime situation. The message never
 * contains the secret.
 */
export function signWalletRequest(input: SignWalletRequestInput): WalletSignatureHeaders {
  if (input.secret.byteLength < WALLET_SIGNATURE_MIN_SECRET_BYTES) {
    throw new RangeError('wallet signature: the secret must be at least 32 bytes long');
  }
  return {
    [WALLET_SIGNATURE_HEADERS.keyId]: input.keyId,
    [WALLET_SIGNATURE_HEADERS.timestamp]: String(input.timestampMs),
    [WALLET_SIGNATURE_HEADERS.nonce]: input.nonce,
    [WALLET_SIGNATURE_HEADERS.signature]: `${WALLET_SIGNATURE_VERSION}=${computeSignature(input, input.secret).toString('hex')}`,
  };
}

export interface VerifyWalletSignatureInput {
  /** Received headers, names in lower case. A repeated header must be passed as `undefined`. */
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly method: string;
  readonly requestTarget: string;
  /** Exact bytes received, before any JSON parsing. */
  readonly body: Uint8Array;
  /** Returns the secret of a key id, or `null` when the key is unknown or revoked. */
  readonly resolveSecret: (keyId: string) => Uint8Array | null;
  /** Wall-clock time of the verifier, Unix milliseconds. Injected. */
  readonly nowMs: number;
  readonly maxSkewMs?: number;
}

export interface VerifiedWalletSignature {
  readonly keyId: string;
  readonly timestampMs: number;
  /**
   * The verifier must still refuse (`REPLAYED_REQUEST`) a nonce it has already accepted for
   * this key during the last `2 x maxSkewMs`: that memory belongs to the server.
   */
  readonly nonce: string;
}

export type WalletSignatureRejection = 'INVALID_SIGNATURE' | 'REQUEST_EXPIRED';

const invalid: Result<VerifiedWalletSignature, WalletSignatureRejection> = { ok: false, error: 'INVALID_SIGNATURE' };

/**
 * Verifies the signature of a received request (used by the simulated wallet, and given as
 * the reference behaviour to the Bet360 wallet team). Never throws; never says which part
 * was wrong. The signature is checked before the timestamp, in constant time.
 */
export function verifyWalletSignature(
  input: VerifyWalletSignatureInput,
): Result<VerifiedWalletSignature, WalletSignatureRejection> {
  const keyId = input.headers[WALLET_SIGNATURE_HEADERS.keyId];
  const timestamp = input.headers[WALLET_SIGNATURE_HEADERS.timestamp];
  const nonce = input.headers[WALLET_SIGNATURE_HEADERS.nonce];
  const signature = input.headers[WALLET_SIGNATURE_HEADERS.signature];
  if (keyId === undefined || timestamp === undefined || nonce === undefined || signature === undefined) {
    return invalid;
  }
  const signatureHex = SIGNATURE_PATTERN.exec(signature)?.[1];
  if (
    signatureHex === undefined ||
    !WALLET_KEY_ID_PATTERN.test(keyId) ||
    !TIMESTAMP_PATTERN.test(timestamp) ||
    !WALLET_NONCE_PATTERN.test(nonce) ||
    !METHOD_PATTERN.test(input.method) ||
    !REQUEST_TARGET_PATTERN.test(input.requestTarget)
  ) {
    return invalid;
  }
  const timestampMs = Number(timestamp);
  if (!Number.isSafeInteger(timestampMs)) {
    return invalid;
  }
  const secret = input.resolveSecret(keyId);
  if (secret === null || secret.byteLength < WALLET_SIGNATURE_MIN_SECRET_BYTES) {
    return invalid;
  }
  const expected = computeSignature(
    { keyId, timestampMs, nonce, method: input.method, requestTarget: input.requestTarget, body: input.body },
    secret,
  );
  const received = Buffer.from(signatureHex, 'hex');
  if (received.byteLength !== expected.byteLength || !timingSafeEqual(received, expected)) {
    return invalid;
  }
  const maxSkewMs = input.maxSkewMs ?? WALLET_SIGNATURE_MAX_SKEW_MS;
  if (Math.abs(input.nowMs - timestampMs) > maxSkewMs) {
    return { ok: false, error: 'REQUEST_EXPIRED' };
  }
  return { ok: true, value: { keyId, timestampMs, nonce } };
}
