import { bytesToHex, hmacSha256 } from '@shivala/fairness';
import { validate } from '@shivala/protocol';
import {
  assembleSimulatedSessionToken,
  buildSimulatedSessionTokenSigningText,
  JON_DO_DEMO_ACCOUNT,
  SIMULATED_PLATFORM_DEV_KEY,
  SIMULATED_SESSION_TOKEN_ISSUER,
  SIMULATED_SESSION_TOKEN_TIMES,
  simulatedSessionRequestSchema,
} from '@shivala/protocol/simulated';
import type { SimulatedPlatformRefusalCode, SimulatedSessionResponse } from '@shivala/protocol/simulated';

/**
 * Scripted stand-in for the simulated Bet360 platform (docs/INTEGRATION-SIMULEE.md §B.2), for
 * the standalone demonstration only: `POST /sim/session` answers a token of the documented
 * form, signed with the PUBLISHED development key (not a secret). The real simulated platform
 * is Mariam's (`services/wallet-connector`); this one lets the client run with nothing else.
 */

export type ScriptedSessionAnswer =
  | { readonly status: 200; readonly body: SimulatedSessionResponse }
  | { readonly status: 400 | 404; readonly body: { readonly code: SimulatedPlatformRefusalCode } };

export type TokenVerdict = 'OK' | 'UNKNOWN' | 'EXPIRED';

export class ScriptedPlatform {
  readonly #now: () => number;
  readonly #tokenLifeMs: number;
  readonly #sessions = new Set<string>();
  /** Expiry of every token issued, by token. */
  readonly #tokens = new Map<string, number>();
  #counter = 0;

  constructor(now: () => number, tokenLifeMs: number = SIMULATED_SESSION_TOKEN_TIMES.defaultLifeMs) {
    this.#now = now;
    this.#tokenLifeMs = tokenLifeMs;
  }

  /** Answers the body of a `POST /sim/session`. */
  issue(body: unknown): ScriptedSessionAnswer {
    const request = validate(simulatedSessionRequestSchema, body);
    if (!request.ok) return { status: 400, body: { code: 'INVALID_REQUEST' } };
    if (request.value.playerId !== JON_DO_DEMO_ACCOUNT.playerId) return { status: 404, body: { code: 'UNKNOWN_DEMO_PLAYER' } };
    let sessionId = request.value.sessionId;
    if (sessionId === null) {
      this.#counter += 1;
      sessionId = `scripted-session-${String(this.#counter).padStart(4, '0')}`;
      this.#sessions.add(sessionId);
    } else if (!this.#sessions.has(sessionId)) {
      return { status: 404, body: { code: 'UNKNOWN_SESSION' } };
    }
    const issuedAtMs = this.#now();
    const expiresAtMs = issuedAtMs + this.#tokenLifeMs;
    const signingText = buildSimulatedSessionTokenSigningText({
      issuer: SIMULATED_SESSION_TOKEN_ISSUER,
      keyId: SIMULATED_PLATFORM_DEV_KEY.keyId,
      sessionId,
      playerId: JON_DO_DEMO_ACCOUNT.playerId,
      displayName: JON_DO_DEMO_ACCOUNT.displayName,
      currency: JON_DO_DEMO_ACCOUNT.currency,
      issuedAtMs,
      expiresAtMs,
    });
    const encoder = new TextEncoder();
    const signature = bytesToHex(hmacSha256(encoder.encode(SIMULATED_PLATFORM_DEV_KEY.secret), encoder.encode(signingText)));
    const token = assembleSimulatedSessionToken(signingText, signature);
    this.#tokens.set(token, expiresAtMs);
    return {
      status: 200,
      body: {
        token,
        playerId: JON_DO_DEMO_ACCOUNT.playerId,
        displayName: JON_DO_DEMO_ACCOUNT.displayName,
        currency: JON_DO_DEMO_ACCOUNT.currency,
        sessionId,
        issuedAtMs,
        expiresAtMs,
      },
    };
  }

  /** A token opens a connection only if this platform issued it and it has not expired. */
  check(token: unknown): TokenVerdict {
    if (typeof token !== 'string') return 'UNKNOWN';
    const expiresAtMs = this.#tokens.get(token);
    if (expiresAtMs === undefined) return 'UNKNOWN';
    return this.#now() < expiresAtMs ? 'OK' : 'EXPIRED';
  }
}
