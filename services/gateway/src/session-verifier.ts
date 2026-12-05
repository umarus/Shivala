import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { displayNameSchema, looksLikeSimulatedSessionToken, validate, verifiedSessionSchema } from '@shivala/protocol';
import type { ErrorCode, IntegrationMode, OperationalAlertCode, OperatorCurrency, SessionRefusalReason, VerifiedSession } from '@shivala/protocol';
import { DISPLAY_NAME_FALLBACK, operatorPlayerTokenSchema } from '@shivala/protocol/multi-operator';
import {
  SIMULATED_PLATFORM_DEV_KEY,
  judgeSimulatedSessionTokenTimes,
  listSimulationStartRefusals,
  parseUnverifiedSimulatedSessionToken,
  toVerifiedSession,
} from '@shivala/protocol/simulated';
import type { SessionValidateRequestV11, SessionValidateResponseV11, WalletCallResult, WalletSessionCurrencyMismatch } from '@shivala/wallet-connector';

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
 * OPAQUE TOKENS OF AN OPERATOR (D-111, D-129, contract 1.1; J6-Y fix of `play:full`). In
 * simulated mode, a token that does not begin with `shsim1.` is not ours to read: it is the
 * session token an operator issued to its player (`shop1.…` for the simulated operators), and
 * only THAT operator's wallet can say whom it names. It must have the form of the contract
 * (`operatorPlayerTokenSchema`, otherwise `TOKEN_MALFORMED`, the wallet not asked); then check 5
 * alone decides: `POST /session/validate` of this verifier's wallet, whose `OK` gives the player
 * and the currency. The other facts of the session are the gateway's: pseudo given by the wallet
 * or `DISPLAY_NAME_FALLBACK` (D-124); `sessionId` an HMAC of the token under a key drawn at start
 * (stable in this process, safe to log, says nothing of the token); issued now, valid
 * `OPAQUE_TOKEN_SESSION_LIFE_MS` (the wallet is asked again at each presentation). A token that
 * begins with `shsim1.` never takes this path: it is read and signed-checked as before, and its
 * refusals are unchanged. Limit, as D-096 (b): the same opaque token presented again after an
 * eviction is a NEW verification, issued now, and replaces the session; only a launch ticket
 * (single use) or the operator's own session rules end such a loop.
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

/**
 * The part of a wallet client this module uses: `POST /session/validate`, contract 1.0 (the
 * default operator, XOF) or 1.1 (any operator, which may answer `CURRENCY_MISMATCH` itself).
 */
export interface SessionWallet {
  validateSession(request: SessionValidateRequestV11): Promise<WalletCallResult<SessionValidateResponseV11> | WalletSessionCurrencyMismatch>;
}

/** How long a session read from an opaque token opens connections: the wallet answered for now, not for later. */
export const OPAQUE_TOKEN_SESSION_LIFE_MS = 60_000;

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
  /** The wallet of the operator this verifier reads tokens for: `POST /session/validate`. */
  readonly wallet: SessionWallet;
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
  /** Key of the `sessionId` of opaque tokens: drawn here, never written anywhere. */
  const opaqueSessionKey = randomBytes(32);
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
  const askWallet = async (token: string): Promise<Awaited<ReturnType<SessionWallet['validateSession']>> | null> => {
    try {
      return await options.wallet.validateSession({ token });
    } catch {
      // A request the contract refuses (never sent): the token is not one the wallet could know.
      return null;
    }
  };

  /** The refusals of check 5, common to both kinds of token (D-050). */
  const walletRefusal = (answer: Exclude<Awaited<ReturnType<SessionWallet['validateSession']>>, { outcome: 'OK' }> | null, sessionId: string | null): SessionAdmission => {
    if (answer === null) return refusal('WALLET_SESSION_INVALID', sessionId);
    switch (answer.outcome) {
      // The wallet named another currency than its operator's (contract 1.1 client): not this operator's player.
      case 'CURRENCY_MISMATCH':
        return refusal('SESSION_ANSWER_MISMATCH', sessionId);
      case 'REFUSED':
        if (answer.code === 'PLAYER_BLOCKED') return refusal('WALLET_PLAYER_BLOCKED', sessionId, 'PLAYER_BLOCKED');
        return refusal(answer.code === 'SESSION_EXPIRED' ? 'WALLET_SESSION_EXPIRED' : 'WALLET_SESSION_INVALID', sessionId);
      default:
        // `ERROR` (the wallet refused our call) and `UNKNOWN` (no usable answer): not the player's fault.
        return refusal('WALLET_UNAVAILABLE', sessionId, 'SERVICE_UNAVAILABLE');
    }
  };

  const validateWithWallet = async (token: string, session: TokenSession): Promise<SessionAdmission> => {
    const answer = await askWallet(token);
    if (answer === null || answer.outcome !== 'OK') return walletRefusal(answer, session.sessionId);
    if (answer.playerId !== session.playerId || answer.currency !== session.currency) return refusal('SESSION_ANSWER_MISMATCH', session.sessionId);
    return { ok: true, session };
  };

  /** An operator's opaque token (D-111): its shape, then its wallet, which alone says whom it names. */
  const verifyOpaque = async (token: string): Promise<SessionAdmission> => {
    if (!validate(operatorPlayerTokenSchema, token).ok) return refusal('TOKEN_MALFORMED', null);
    const sessionId = `op-${createHmac('sha256', opaqueSessionKey).update(token, 'utf8').digest('base64url').slice(0, 40)}`;
    const answer = await askWallet(token);
    if (answer === null || answer.outcome !== 'OK') return walletRefusal(answer, sessionId);
    // D-124: the pseudo the operator gives, when its wallet gives one that is one; never the identifier.
    const offered: unknown = (answer as { readonly displayName?: unknown }).displayName;
    const displayName = validate(displayNameSchema, offered);
    const issuedAtMs = nowMs();
    const session = validate(verifiedSessionSchema, {
      playerId: answer.playerId,
      displayName: displayName.ok ? displayName.value : DISPLAY_NAME_FALLBACK,
      currency: 'XOF',
      sessionId,
      issuedAtMs,
      expiresAtMs: issuedAtMs + OPAQUE_TOKEN_SESSION_LIFE_MS,
    });
    // `verifiedSessionSchema` is the single-operator one (XOF); the currency is the wallet's.
    if (!session.ok) return refusal('TOKEN_MALFORMED', sessionId);
    return { ok: true, session: { ...session.value, currency: answer.currency } };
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
      // A token of the simulated platform is read as one, strictly; any other is an operator's (D-129).
      if (typeof token === 'string' && token.length > 0 && !looksLikeSimulatedSessionToken(token)) return verifyOpaque(token);
      return verifySimulated(token);
    },
  };
}
