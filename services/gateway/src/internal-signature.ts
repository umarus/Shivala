import { createHash, createHmac, randomBytes } from 'node:crypto';

import {
  INTERNAL_AUTH_HEADERS,
  INTERNAL_AUTH_MIN_SECRET_BYTES,
  INTERNAL_AUTH_SIGNATURE_PREFIX,
  buildInternalSigningText,
} from '@shivala/protocol';

/**
 * Signature of the HTTP calls of the gateway to our own services (D-093), to the letter of the
 * contract `internal-auth.ts`: HMAC-SHA256, under the secret of the calling service, of the
 * seven lines of `buildInternalSigningText`, UTF-8; the header carries `v1=` and 64 lower-case
 * hexadecimal characters. The secret is used as BYTES: the configuration gives the UTF-8 bytes
 * of the configured text (`config.ts`), as the wallet connector does for its own key.
 *
 * Neither the secret nor a signature is ever logged.
 */

export interface InternalCallToSign {
  readonly keyId: string;
  readonly secret: Uint8Array;
  /** HTTP method, upper case. */
  readonly method: string;
  /** Path and query exactly as sent. */
  readonly target: string;
  /** Exact bytes of the body (empty when there is none). */
  readonly body: Uint8Array;
  readonly timestampMs: number;
  readonly nonce: string;
}

export type InternalAuthHeaders = Readonly<Record<(typeof INTERNAL_AUTH_HEADERS)[keyof typeof INTERNAL_AUTH_HEADERS], string>>;

export function sha256Hex(body: Uint8Array): string {
  return createHash('sha256').update(body).digest('hex');
}

/** A single-use value: 128 random bits, 22 characters of the base64url alphabet. */
export function generateInternalNonce(): string {
  return randomBytes(16).toString('base64url');
}

/** The HMAC-SHA256 of the signing text, lower-case hexadecimal. Exported for the verifying side of the tests. */
export function computeInternalSignatureHex(call: Omit<InternalCallToSign, 'secret'>, secret: Uint8Array): string {
  const text = buildInternalSigningText({
    keyId: call.keyId,
    timestampMs: call.timestampMs,
    nonce: call.nonce,
    method: call.method,
    target: call.target,
    bodySha256Hex: sha256Hex(call.body),
  });
  return createHmac('sha256', secret).update(text, 'utf8').digest('hex');
}

/**
 * The four headers of an authenticated internal call. Throws a `RangeError` on a secret
 * shorter than 256 bits or on a malformed part: configuration or programming defects. The
 * message never contains the secret.
 */
export function signInternalCall(call: InternalCallToSign): InternalAuthHeaders {
  if (call.secret.byteLength < INTERNAL_AUTH_MIN_SECRET_BYTES) {
    throw new RangeError(`internal call: the secret must be at least ${String(INTERNAL_AUTH_MIN_SECRET_BYTES)} bytes long`);
  }
  return {
    [INTERNAL_AUTH_HEADERS.keyId]: call.keyId,
    [INTERNAL_AUTH_HEADERS.timestamp]: String(call.timestampMs),
    [INTERNAL_AUTH_HEADERS.nonce]: call.nonce,
    [INTERNAL_AUTH_HEADERS.signature]: `${INTERNAL_AUTH_SIGNATURE_PREFIX}${computeInternalSignatureHex(call, call.secret)}`,
  };
}
