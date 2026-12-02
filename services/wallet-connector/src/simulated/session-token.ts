import { createHmac, timingSafeEqual } from 'node:crypto';

import {
  assembleSimulatedSessionToken,
  buildSimulatedSessionTokenSigningText,
  judgeSimulatedSessionTokenTimes,
  parseUnverifiedSimulatedSessionToken,
} from '@shivala/protocol/simulated';
import type { SimulatedSessionTokenClaims } from '@shivala/protocol/simulated';

import type { SimulationSigningKey } from './guards.js';

/**
 * The cryptography of the simulated session token (D-096): the contract fixes the text to
 * sign, this file signs and checks it with `node:crypto`. A token and a signature are never
 * logged, never put in an error message.
 */

const hmacSha256 = (secret: string | Uint8Array, text: string): Buffer =>
  createHmac('sha256', typeof secret === 'string' ? Buffer.from(secret, 'utf8') : secret)
    .update(text, 'ascii')
    .digest();

/** The token of these claims under this key. Throws a `RangeError` on claims the contract refuses. */
export function signSimulatedSessionToken(claims: SimulatedSessionTokenClaims, key: SimulationSigningKey): string {
  if (claims.keyId !== key.keyId) {
    throw new RangeError('simulated session token: the claims name another key than the one that signs');
  }
  const signingText = buildSimulatedSessionTokenSigningText(claims);
  return assembleSimulatedSessionToken(signingText, hmacSha256(key.secret, signingText).toString('hex'));
}

/** Why the wallet refuses a simulated token, in the words of `POST /session/validate` (SPEC §6). */
export type SimulatedSessionTokenRefusal = 'SESSION_INVALID' | 'SESSION_EXPIRED';

export type SimulatedSessionTokenVerdict =
  | { readonly ok: true; readonly claims: SimulatedSessionTokenClaims }
  | { readonly ok: false; readonly code: SimulatedSessionTokenRefusal };

/**
 * Shape, key, signature (constant-time comparison), then instants — the order of the contract.
 * Only an expired token is `SESSION_EXPIRED`; everything else is `SESSION_INVALID`, without
 * saying which check failed.
 */
export function verifySimulatedSessionToken(token: string, key: SimulationSigningKey, nowMs: number): SimulatedSessionTokenVerdict {
  const invalid = { ok: false, code: 'SESSION_INVALID' } as const;
  const parsed = parseUnverifiedSimulatedSessionToken(token);
  if (!parsed.ok || parsed.value.claims.keyId !== key.keyId) {
    return invalid;
  }
  const expected = hmacSha256(key.secret, parsed.value.signingText);
  const presented = Buffer.from(parsed.value.signatureHex, 'hex');
  if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) {
    return invalid;
  }
  const times = judgeSimulatedSessionTokenTimes(parsed.value.claims, nowMs);
  if (times === 'TOKEN_EXPIRED') {
    return { ok: false, code: 'SESSION_EXPIRED' };
  }
  return times === null ? { ok: true, claims: parsed.value.claims } : invalid;
}
