import { randomBytes } from 'node:crypto';

import { validate } from '@shivala/protocol';
import {
  SIMULATED_INTEGRATION_DEFAULTS,
  SIMULATED_PLATFORM_API,
  SIMULATED_PLATFORM_REFUSALS,
  SIMULATED_SESSION_TOKEN_ISSUER,
  SIMULATED_SESSION_TOKEN_TIMES,
} from '@shivala/protocol/simulated';
import type { DemoAccount, SimulatedPlatformRefusalCode, SimulatedSessionResponse } from '@shivala/protocol/simulated';

import { assertSimulationMayStart } from './guards.js';
import type { SimulationSigningKey, SimulationStartOptions } from './guards.js';
import { signSimulatedSessionToken } from './session-token.js';

/**
 * THE SIMULATED BET360 PLATFORM (D-098, docs/INTEGRATION-SIMULEE.md §B.2): what stands for
 * "the Bet360 page gives the game a session token" until Bet360 answers. It knows the
 * demonstration accounts and the Bet360 sessions it opened for them, and signs tokens with a
 * DEVELOPMENT key. No HTTP here: `issueSession` is the whole route `POST /sim/session`, and
 * `simulated-bet360.ts` serves it beside the simulated wallet.
 *
 * FOR TESTS AND DEVELOPMENT ONLY: it refuses to be created when a guard of D-097 says no.
 */

export interface SimulatedPlatformOptions extends SimulationStartOptions {
  /** Life of the tokens issued, 1 s to 1 h. Default: 5 minutes. */
  readonly tokenLifeMs?: number | undefined;
  /** Wall clock of the platform, Unix ms. Injected in tests. */
  readonly nowMs?: (() => number) | undefined;
  /** Identifier of a new Bet360 session. Injected in tests; random by default. */
  readonly newSessionId?: (() => string) | undefined;
}

/** What `POST /sim/session` answers: an HTTP status and the JSON object of the body. */
export type SimulatedPlatformAnswer =
  | { readonly status: 200; readonly body: SimulatedSessionResponse }
  | { readonly status: 400 | 404; readonly body: { readonly code: SimulatedPlatformRefusalCode } };

export interface SimulatedPlatform {
  /** The demonstration accounts this platform issues tokens for. */
  readonly accounts: readonly DemoAccount[];
  /** Identifier of the key that signs. The secret is not exposed. */
  readonly keyId: string;
  /** The key, for the simulated wallet of the same process, which checks the tokens. */
  readonly sessionKey: SimulationSigningKey;
  /** The route `POST /sim/session`, given the parsed JSON of the body (anything). Never throws on a bad body. */
  issueSession(body: unknown): SimulatedPlatformAnswer;
  /** Number of Bet360 sessions opened so far. */
  openedSessions(): number;
}

const refusal = (code: SimulatedPlatformRefusalCode): SimulatedPlatformAnswer => ({ status: SIMULATED_PLATFORM_REFUSALS[code], body: { code } });

const randomSessionId = (): string => `sim-session-${randomBytes(12).toString('hex')}`;

export function createSimulatedPlatform(options: SimulatedPlatformOptions = {}): SimulatedPlatform {
  const { sessionKey, accounts } = assertSimulationMayStart(options);
  const tokenLifeMs = options.tokenLifeMs ?? SIMULATED_INTEGRATION_DEFAULTS.tokenLifeMs;
  if (!Number.isSafeInteger(tokenLifeMs) || tokenLifeMs < SIMULATED_SESSION_TOKEN_TIMES.minLifeMs || tokenLifeMs > SIMULATED_SESSION_TOKEN_TIMES.maxLifeMs) {
    throw new RangeError('simulated platform: tokenLifeMs must be a whole number of milliseconds between 1 second and 1 hour');
  }
  const nowMs = options.nowMs ?? ((): number => Date.now());
  const newSessionId = options.newSessionId ?? randomSessionId;
  const accountsById = new Map(accounts.map((account) => [account.playerId, account]));
  /** Bet360 session -> the player it was opened for. */
  const sessions = new Map<string, string>();

  return {
    accounts,
    keyId: sessionKey.keyId,
    sessionKey,
    openedSessions: () => sessions.size,
    issueSession(body) {
      const request = validate(SIMULATED_PLATFORM_API.issueSession.requestSchema, body);
      if (!request.ok) {
        return refusal('INVALID_REQUEST');
      }
      const account = accountsById.get(request.value.playerId);
      if (account === undefined) {
        return refusal('UNKNOWN_DEMO_PLAYER');
      }
      let sessionId = request.value.sessionId;
      if (sessionId === null) {
        sessionId = newSessionId();
        if (sessions.has(sessionId)) {
          throw new Error('simulated platform: the session identifier generator gave an identifier already in use');
        }
        sessions.set(sessionId, account.playerId);
      } else if (sessions.get(sessionId) !== account.playerId) {
        return refusal('UNKNOWN_SESSION');
      }
      const issuedAtMs = nowMs();
      const expiresAtMs = issuedAtMs + tokenLifeMs;
      const token = signSimulatedSessionToken(
        {
          issuer: SIMULATED_SESSION_TOKEN_ISSUER,
          keyId: sessionKey.keyId,
          sessionId,
          playerId: account.playerId,
          displayName: account.displayName,
          currency: account.currency,
          issuedAtMs,
          expiresAtMs,
        },
        sessionKey,
      );
      return {
        status: 200,
        body: { token, playerId: account.playerId, displayName: account.displayName, currency: account.currency, sessionId, issuedAtMs, expiresAtMs },
      };
    },
  };
}
