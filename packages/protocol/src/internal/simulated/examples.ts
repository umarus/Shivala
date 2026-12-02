import { JON_DO_DEMO_ACCOUNT, SIMULATED_PLATFORM_DEV_KEY } from './platform.js';
import type { SimulatedSessionRequest, SimulatedSessionResponse } from './platform.js';
import { SIMULATED_SESSION_TOKEN_ISSUER, SIMULATED_SESSION_TOKEN_TIMES } from './session-token.js';
import type { SimulatedSessionTokenClaims } from './session-token.js';

/** Fictitious instant of the examples (wall-clock milliseconds). */
const ISSUED_AT_MS = 1_796_200_000_000;

/** Claims of the reference token: Jon Do, the development key, the default life. */
export const SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE = {
  issuer: SIMULATED_SESSION_TOKEN_ISSUER,
  keyId: SIMULATED_PLATFORM_DEV_KEY.keyId,
  sessionId: 'sim-session-0001',
  playerId: JON_DO_DEMO_ACCOUNT.playerId,
  displayName: JON_DO_DEMO_ACCOUNT.displayName,
  currency: JON_DO_DEMO_ACCOUNT.currency,
  issuedAtMs: ISSUED_AT_MS,
  expiresAtMs: ISSUED_AT_MS + SIMULATED_SESSION_TOKEN_TIMES.defaultLifeMs,
} as const satisfies SimulatedSessionTokenClaims;

/**
 * THE REFERENCE TOKEN: the claims above, signed with `SIMULATED_PLATFORM_DEV_KEY`. A platform
 * that signs these claims must produce exactly this text, and a gateway must accept it at any
 * instant of its life: it is the test vector both sides run (`session-token.test.ts` computes
 * it again with `node:crypto`). It expired long ago on any real clock.
 */
export const SIMULATED_SESSION_TOKEN_EXAMPLE =
  'shsim1.eyJpc3N1ZXIiOiJiZXQzNjAtc2ltdWxhdG9yIiwia2V5SWQiOiJkZXYtc2ltLWJldDM2MC0xIiwic2Vzc2lvbklkIjoic2ltLXNlc3Npb24tMDAwMSIsInBsYXllcklkIjoic2ltLWpvbi1kbyIsImRpc3BsYXlOYW1lIjoiSm9uIERvIiwiY3VycmVuY3kiOiJYT0YiLCJpc3N1ZWRBdE1zIjoxNzk2MjAwMDAwMDAwLCJleHBpcmVzQXRNcyI6MTc5NjIwMDMwMDAwMH0.33ea9ae304b6b32b4944e13b8715db9593e70e78a292646c991123673681b873';

export const SIMULATED_PLATFORM_EXAMPLES = {
  /** A new login of Jon Do. */
  request: { playerId: JON_DO_DEMO_ACCOUNT.playerId, sessionId: null },
  /** A fresh token of the same Bet360 session, before a reconnection. */
  renewalRequest: { playerId: JON_DO_DEMO_ACCOUNT.playerId, sessionId: SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE.sessionId },
  response: {
    token: SIMULATED_SESSION_TOKEN_EXAMPLE,
    playerId: SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE.playerId,
    displayName: SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE.displayName,
    currency: SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE.currency,
    sessionId: SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE.sessionId,
    issuedAtMs: SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE.issuedAtMs,
    expiresAtMs: SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE.expiresAtMs,
  },
} as const satisfies {
  request: SimulatedSessionRequest;
  renewalRequest: SimulatedSessionRequest;
  response: SimulatedSessionResponse;
};
