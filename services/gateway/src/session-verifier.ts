import { createHmac, timingSafeEqual } from 'node:crypto';

import { looksLikeSimulatedSessionToken, validate, verifiedSessionSchema } from '@shivala/protocol';
import type { ErrorCode, IntegrationMode, OperationalAlertCode, OperatorCurrency, SessionRefusalReason, VerifiedSession } from '@shivala/protocol';
import {
  SIMULATED_PLATFORM_DEV_KEY,
  judgeSimulatedSessionTokenTimes,
  listSimulationStartRefusals,
  parseUnverifiedSimulatedSessionToken,
  toVerifiedSession,
} from '@shivala/protocol/simulated';
import type { WalletClient } from '@shivala/wallet-connector';

/**
 * THE ONE MODULE OF THE GATEWAY THAT READS A SESSION TOKEN (D-096; PLAN J3-Y1, addition of
 * 2026-12-02, point 1). It turns a token into a `VerifiedSession` or a refusal. Everything else
 * in the gateway reads the `VerifiedSession`, never the token, and this is the ONLY file of
 * `services/gateway/` that imports `@shivala/protocol/simulated` (`imports.test.ts`). The day
 * Bet360 documents its real token, this file is replaced and nothing else changes.
 *
 * ORDER OF THE CHECKS (docs/INTEGRATION-SIMULEE.md §B.1.6):
 * 0. mode — outside simulated mode every `shsim1.` token is refused BEFORE any other check and
 *    the alert `SIMULATED_TOKEN_PRESENTED` is raised (once a minute per process, with the count);
 * 1. shape; 2. known key; 3. signature, compared in constant time; 4. instants;
 * 5. `POST /session/validate`: same player and same currency as the token (EC-50 d), and the
 *    refusals of the wallet translated (D-050).
 * Check 6 (the token is not older than the current session of the account, then "one account,
 * one session") needs Redis: it is the atomic step of `session-registry.ts`.
 *
 * SECRECY. The token is handed to the wallet client and to nothing else: it is in no log line,
 * no error message, no alert, no return value of this module.
 *
 * MULTI-OPERATOR (J6-Y1): the gateway builds ONE verifier PER OPERATOR, each with the wallet of
 * its operator (`main.ts`): check 5 asks the wallet of the operator the token was presented
 * for, never another's. The launcher (`launcher.ts`) uses the same verifier for the token an
 * operator's server sends, so both paths of D-111 check the same things.
 */

/** Why the wallet, and not the token itself, closed the door. For the log only. */
export const WALLET_SESSION_REFUSALS = ['WALLET_SESSION_INVALID', 'WALLET_SESSION_EXPIRED', 'WALLET_PLAYER_BLOCKED', 'WALLET_UNAVAILABLE'] as const;
export type WalletSessionRefusal = (typeof WALLET_SESSION_REFUSALS)[number];
export type AdmissionRefusalReason = SessionRefusalReason | WalletSessionRefusal;

/** What the player is told for a refused session: never which check failed (D-050, D-096). */
export type AdmissionClientCode = Extract<ErrorCode, 'UNAUTHENTICATED' | 'PLAYER_BLOCKED' | 'SERVICE_UNAVAILABLE'>;

/**
 * A session read from a token, before the gateway adds the operator it was presented for: the
 * fields of the single-operator `VerifiedSession`, with a currency of the contract (XOF, EUR,
 * USD, D-114). The simulated tokens are in XOF only until J6-M2; a verifier of real tokens may
 * answer any of the three, and the gateway refuses a currency that is not the operator's.
 */
export type TokenSession = Omit<VerifiedSession, 'currency'> & { readonly currency: OperatorCurrency };

export type SessionAdmission =
  | { readonly ok: true; readonly session: TokenSession }
  | {
      readonly ok: false;
      /** For the log and the measures. */
      readonly reason: AdmissionRefusalReason;
      /** For the player. */
      readonly code: AdmissionClientCode;
      /** Bet360 session the token CLAIMED, when its shape could be read; unverified, safe to log. */
      readonly sessionId: string | null;
    };

export interface SessionVerifier {
  /** `token` is whatever the client sent as its token; never throws. */
  verify(token: unknown): Promise<SessionAdmission>;
}

export interface GatewayAlert {
  readonly code: OperationalAlertCode;
  readonly context: Readonly<Record<string, string | number | null>>;
}
export interface GatewayAlertSink {
  raise(alert: GatewayAlert): void;
}

/** A signing key of session tokens the gateway holds. */
export interface SessionSigningKey {
  readonly keyId: string;
  readonly secret: string | Uint8Array;
}

/** The key of the simulated platform when none is configured: published, not a secret. */
export const DEFAULT_SIMULATED_SESSION_KEY: SessionSigningKey = SIMULATED_PLATFORM_DEV_KEY;

/**
 * What a verifier of REAL Bet360 tokens will be: it receives a token that is not a simulated
 * one. None exists yet (D-097 point 7): in mode `real` the process refuses to start, and only
 * a test builds a gateway with a dummy one.
 */
export type RealTokenVerifier = (token: string) => Promise<SessionAdmission>;

export interface SessionVerifierOptions {
  readonly mode: IntegrationMode;
  /** The part of the wallet client this module uses: `POST /session/validate`. */
  readonly wallet: Pick<WalletClient, 'validateSession'>;
  /** Keys of simulated tokens (mode `simulated`). Default: the published development key. */
  readonly simulatedKeys?: readonly SessionSigningKey[];
  /** Mode `real` only. */
  readonly realVerifier?: RealTokenVerifier;
  readonly alerts?: GatewayAlertSink;
  /** Wall clock of the gateway, Unix ms. */
  readonly nowMs?: () => number;
}

/** Why the process must not start with this verifier. Stable codes, for the log and the runbook. */
export const SESSION_VERIFIER_START_REFUSALS = ['REAL_SESSION_VERIFIER_MISSING', 'SIMULATION_START_REFUSED', 'SESSION_KEY_MISSING'] as const;
export type SessionVerifierStartRefusal = (typeof SESSION_VERIFIER_START_REFUSALS)[number];

/**
 * Start-up rule (point 2): in mode `simulated`, `listSimulationStartRefusals` must be empty for
 * every key; in mode `real` there is no real verifier yet and the gateway refuses to start.
 * Returns the refusals, with the detail codes of the contract; empty when the gateway may start.
 */
export function listSessionVerifierStartRefusals(input: {
  readonly mode: IntegrationMode;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly simulatedKeys?: readonly SessionSigningKey[];
  readonly hasRealVerifier?: boolean;
}): readonly { readonly code: SessionVerifierStartRefusal; readonly details: readonly string[] }[] {
  if (input.mode === 'real') {
    return input.hasRealVerifier === true ? [] : [{ code: 'REAL_SESSION_VERIFIER_MISSING', details: [] }];
  }
  const keys = input.simulatedKeys ?? [DEFAULT_SIMULATED_SESSION_KEY];
  if (keys.length === 0) return [{ code: 'SESSION_KEY_MISSING', details: [] }];
  const details = [...new Set(keys.flatMap((key) => listSimulationStartRefusals({ env: input.env, key, accounts: [] })))];
  return details.length === 0 ? [] : [{ code: 'SIMULATION_START_REFUSED', details }];
}

const SIMULATED_ALERT_INTERVAL_MS = 60_000;

const refusal = (reason: AdmissionRefusalReason, sessionId: string | null, code: AdmissionClientCode = 'UNAUTHENTICATED'): SessionAdmission => ({
  ok: false,
  reason,
  code,
  sessionId,
});

const toBytes = (secret: string | Uint8Array): Uint8Array => (typeof secret === 'string' ? Buffer.from(secret, 'utf8') : secret);

export function createSessionVerifier(options: SessionVerifierOptions): SessionVerifier {
  const nowMs = options.nowMs ?? ((): number => Date.now());
  const keys = new Map((options.simulatedKeys ?? [DEFAULT_SIMULATED_SESSION_KEY]).map((key) => [key.keyId, toBytes(key.secret)]));
  let lastAlertAtMs = Number.NEGATIVE_INFINITY;
  let presentedSinceLastAlert = 0;

  /** Check 0 outside simulated mode: at most one alert a minute, carrying how many were presented. */
  const reportSimulatedToken = (): void => {
    presentedSinceLastAlert += 1;
    const now = nowMs();
    if (now - lastAlertAtMs < SIMULATED_ALERT_INTERVAL_MS) return;
    lastAlertAtMs = now;
    options.alerts?.raise({ code: 'SIMULATED_TOKEN_PRESENTED', context: { count: presentedSinceLastAlert } });
    presentedSinceLastAlert = 0;
  };

  /** Check 5, shared by both modes: the wallet answers for the same player and the same currency. */
  const validateWithWallet = async (token: string, session: TokenSession): Promise<SessionAdmission> => {
    let answer: Awaited<ReturnType<WalletClient['validateSession']>>;
    try {
      answer = await options.wallet.validateSession({ token });
    } catch {
      // A request the contract refuses (never sent): the token is not one the wallet could know.
      return refusal('WALLET_SESSION_INVALID', session.sessionId);
    }
    switch (answer.outcome) {
      case 'OK':
        if (answer.playerId !== session.playerId || answer.currency !== session.currency) return refusal('SESSION_ANSWER_MISMATCH', session.sessionId);
        return { ok: true, session };
      case 'REFUSED':
        if (answer.code === 'PLAYER_BLOCKED') return refusal('WALLET_PLAYER_BLOCKED', session.sessionId, 'PLAYER_BLOCKED');
        return refusal(answer.code === 'SESSION_EXPIRED' ? 'WALLET_SESSION_EXPIRED' : 'WALLET_SESSION_INVALID', session.sessionId);
      default:
        // `ERROR` (the wallet refused our call) and `UNKNOWN` (no usable answer): not the player's fault.
        return refusal('WALLET_UNAVAILABLE', session.sessionId, 'SERVICE_UNAVAILABLE');
    }
  };

  const verifySimulated = async (token: unknown): Promise<SessionAdmission> => {
    // 1. shape. Nothing the parser returns is believed before check 3.
    const parsed = parseUnverifiedSimulatedSessionToken(token);
    if (!parsed.ok) return refusal(parsed.error, null);
    const { claims, signingText, signatureHex } = parsed.value;
    // 2. the key is one this gateway holds.
    const secret = keys.get(claims.keyId);
    if (secret === undefined) return refusal('TOKEN_KEY_UNKNOWN', claims.sessionId);
    // 3. signature, in constant time.
    const expected = createHmac('sha256', secret).update(signingText, 'ascii').digest();
    const presented = Buffer.from(signatureHex, 'hex');
    if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) return refusal('TOKEN_SIGNATURE_INVALID', claims.sessionId);
    // 4. instants, on the clock of the gateway.
    const times = judgeSimulatedSessionTokenTimes(claims, nowMs());
    if (times !== null) return refusal(times, claims.sessionId);
    const session = validate(verifiedSessionSchema, toVerifiedSession(claims));
    if (!session.ok) return refusal('TOKEN_MALFORMED', claims.sessionId);
    // 5. the wallet.
    return validateWithWallet(token as string, session.value);
  };

  return {
    async verify(token) {
      if (options.mode !== 'simulated') {
        // 0. a simulated token is worth nothing here, whatever else is true of it (D-097 point 5).
        if (typeof token === 'string' && looksLikeSimulatedSessionToken(token)) {
          reportSimulatedToken();
          return refusal('SIMULATED_TOKEN_FORBIDDEN', null);
        }
        if (typeof token !== 'string' || token.length === 0) return refusal('TOKEN_MISSING', null);
        if (options.realVerifier === undefined) return refusal('TOKEN_MALFORMED', null);
        const verified = await options.realVerifier(token);
        return verified.ok ? validateWithWallet(token, verified.session) : verified;
      }
      return verifySimulated(token);
    },
  };
}
