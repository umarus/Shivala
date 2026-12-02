import * as v from 'valibot';

import { currencySchema } from '../../shared/enums.js';
import { balanceXofSchema, wallClockMsSchema } from '../../shared/primitives.js';
import {
  DEVELOPMENT_SECRET_MARKER,
  INTEGRATION_MODE_ENV,
  displayNameSchema,
  isDevelopmentEnvironment,
  isDevelopmentSecret,
  isSimulationKeyId,
  platformSessionIdSchema,
} from '../session-admission.js';
import { SIMULATED_SESSION_TOKEN_MAX_LENGTH, SIMULATED_SESSION_TOKEN_TIMES } from './session-token.js';

/**
 * THE SIMULATED BET360 PLATFORM (D-096, D-097, D-098): the stand-in for the Bet360 web site
 * until Bet360 answers on the integration. It does two things: it issues a session token to a
 * DEMONSTRATION player, and it holds that player's account in the simulated wallet. It lives
 * beside the simulated wallet (`services/wallet-connector/src/simulated/`, owner: Mariam), in
 * the same process, and like it exists FOR TESTS AND DEVELOPMENT ONLY.
 *
 * EVERYTHING HERE IS A SIMULATION HYPOTHESIS, to be confirmed or replaced by Bet360.
 */

// ---------------------------------------------------------------------------
// The demonstration account
// ---------------------------------------------------------------------------

/**
 * Identifier of a demonstration player: always `sim-…`, so that a demonstration account is
 * recognisable in a log, a table or a reconciliation, wherever it turns up.
 */
export const DEMO_PLAYER_ID_PATTERN = /^sim-[a-z0-9-]{1,60}$/;
export const demoPlayerIdSchema = v.pipe(v.string(), v.regex(DEMO_PLAYER_ID_PATTERN, 'playerId: a demonstration player (sim-…)'));

export const demoAccountSchema = v.strictObject({
  playerId: demoPlayerIdSchema,
  displayName: displayNameSchema,
  currency: currencySchema,
  /** Balance the account is created with, and returns to when it is reset: whole XOF. */
  openingBalance: balanceXofSchema,
});
export type DemoAccount = v.InferOutput<typeof demoAccountSchema>;

/**
 * The demonstration player decided by the product owner on 2026-12-02: "Jon Do", with
 * 5 000 000 F CFA on his account. Play money: it exists in the memory of the simulated wallet
 * and nowhere else.
 */
export const JON_DO_DEMO_ACCOUNT = {
  playerId: 'sim-jon-do',
  displayName: 'Jon Do',
  currency: 'XOF',
  openingBalance: 5_000_000,
} as const satisfies DemoAccount;

// ---------------------------------------------------------------------------
// The development signing key
// ---------------------------------------------------------------------------

/**
 * THE DEVELOPMENT KEY that signs simulated tokens when none is configured. IT IS NOT A SECRET:
 * it is published in this repository, anyone can sign a token with it, and that is why a
 * simulated token is worth nothing outside development (D-097). Its text is used as UTF-8 bytes.
 */
export const SIMULATED_PLATFORM_DEV_KEY = {
  keyId: 'dev-sim-bet360-1',
  secret: `${DEVELOPMENT_SECRET_MARKER}:shivala-simulated-bet360-platform:v1`,
} as const;

// ---------------------------------------------------------------------------
// Settings: the provisional answers the simulator gives to P-1, P-2 and P-3
// ---------------------------------------------------------------------------

/**
 * Settings of the simulated platform and wallet. Each of P-1 to P-3 (docs/WALLET-API.md §10)
 * has a provisional answer here, which is the DEFAULT, and can be set otherwise to rehearse
 * another answer of Bet360.
 */
export const simulatedIntegrationSettingsSchema = v.strictObject({
  /** Life of the tokens the platform issues. */
  tokenLifeMs: v.pipe(v.number(), v.safeInteger(), v.minValue(SIMULATED_SESSION_TOKEN_TIMES.minLifeMs), v.maxValue(SIMULATED_SESSION_TOKEN_TIMES.maxLifeMs)),
  /**
   * P-1 — content of `limits` in the answer of `POST /session/validate`. Provisional answer:
   * an EMPTY object; the limits of a player are applied by the wallet, which refuses the
   * debit; the game reads no field of it. Any JSON object may be set to check that the game
   * carries it without reading it.
   */
  sessionLimits: v.custom<Readonly<Record<string, unknown>>>(
    (limits) => typeof limits === 'object' && limits !== null && !Array.isArray(limits),
    'sessionLimits: a JSON object',
  ),
  /**
   * P-2 — bonus and freebets. Provisional answer: ONE balance of real money; no bonus, no
   * freebet; a stake is always debited from it and a gain credited to it in full. The only
   * value: any other answer needs new fields in the wallet contract, hence a new version of it.
   */
  stakeFunding: v.picklist(['SINGLE_REAL_BALANCE']),
  /**
   * P-3, first half — rollback of a debit the wallet never applied. Provisional answer (D-051):
   * `OK` without movement, REMEMBERED. `DEBIT_NOT_FOUND`: refused, nothing remembered.
   */
  unknownDebitRollback: v.picklist(['OK_WITHOUT_MOVEMENT', 'DEBIT_NOT_FOUND']),
  /**
   * P-3, second half — a debit that reaches the wallet after its remembered rollback.
   * Provisional answer (D-051): `REFUSED` (`DEBIT_ROLLED_BACK`), never applied. `APPLIED`
   * rehearses the wallet the game cannot be right against: the player loses a stake for a bet
   * that does not exist (EC-21), and only the daily reconciliation sees it.
   */
  lateDebit: v.picklist(['REFUSED', 'APPLIED']),
});
export type SimulatedIntegrationSettings = v.InferOutput<typeof simulatedIntegrationSettingsSchema>;

export const SIMULATED_INTEGRATION_DEFAULTS = {
  tokenLifeMs: SIMULATED_SESSION_TOKEN_TIMES.defaultLifeMs,
  sessionLimits: {},
  stakeFunding: 'SINGLE_REAL_BALANCE',
  unknownDebitRollback: 'OK_WITHOUT_MOVEMENT',
  lateDebit: 'REFUSED',
} as const satisfies SimulatedIntegrationSettings;

// ---------------------------------------------------------------------------
// The one route of the platform
// ---------------------------------------------------------------------------

/**
 * `POST /sim/session` — "the Bet360 page that hosts the game gives the game a session token".
 * `sessionId: null` is a new login (a new Bet360 session); a known `sessionId` asks for a
 * fresh token of that same session — what an honest client does before EVERY connection.
 * The route is not signed (it stands for a page a logged-in player loads) and it is served on
 * the loopback interface only.
 */
export const simulatedSessionRequestSchema = v.strictObject({
  playerId: demoPlayerIdSchema,
  sessionId: v.nullable(platformSessionIdSchema),
});
export type SimulatedSessionRequest = v.InferOutput<typeof simulatedSessionRequestSchema>;

export const simulatedSessionResponseSchema = v.pipe(
  v.strictObject({
    /** The token to present to the gateway. Opaque for the client: it reads the fields beside it. */
    token: v.pipe(v.string(), v.minLength(1), v.maxLength(SIMULATED_SESSION_TOKEN_MAX_LENGTH)),
    playerId: demoPlayerIdSchema,
    displayName: displayNameSchema,
    currency: currencySchema,
    sessionId: platformSessionIdSchema,
    issuedAtMs: wallClockMsSchema,
    expiresAtMs: wallClockMsSchema,
  }),
  v.check((response) => response.expiresAtMs > response.issuedAtMs, 'a session token expires after it is issued'),
);
export type SimulatedSessionResponse = v.InferOutput<typeof simulatedSessionResponseSchema>;

/** Refusals of the route, with their HTTP status. */
export const SIMULATED_PLATFORM_REFUSALS = {
  /** The body is not the expected object. */
  INVALID_REQUEST: 400,
  /** No demonstration account has this identifier. */
  UNKNOWN_DEMO_PLAYER: 404,
  /** `sessionId` is not a session this platform opened for this player. */
  UNKNOWN_SESSION: 404,
} as const;
export type SimulatedPlatformRefusalCode = keyof typeof SIMULATED_PLATFORM_REFUSALS;
export const simulatedPlatformRefusalSchema = v.strictObject({
  code: v.picklist(Object.keys(SIMULATED_PLATFORM_REFUSALS) as SimulatedPlatformRefusalCode[]),
});

export const SIMULATED_PLATFORM_API = {
  issueSession: {
    method: 'POST',
    path: '/sim/session',
    requestSchema: simulatedSessionRequestSchema,
    responseSchema: simulatedSessionResponseSchema,
    refusalSchema: simulatedPlatformRefusalSchema,
  },
} as const;

/** The only interface the simulated platform and wallet listen on, unless a test says otherwise. */
export const SIMULATED_PLATFORM_DEFAULT_HOST = '127.0.0.1';

// ---------------------------------------------------------------------------
// Guards: the simulation never runs, and is never accepted, outside development (D-097)
// ---------------------------------------------------------------------------

/** Why the simulated platform, or a service asked to trust it, refuses to start. */
export const SIMULATION_START_REFUSALS = [
  /** `NODE_ENV` is neither `development` nor `test`. */
  'NOT_A_DEVELOPMENT_ENVIRONMENT',
  /** `BET360_INTEGRATION_MODE` is not `simulated`: the simulation is never a default. */
  'SIMULATED_MODE_NOT_REQUESTED',
  /** The signing key is not named `dev-sim-…`. */
  'KEY_ID_NOT_A_SIMULATION_KEY',
  /** The signing secret does not start with the development marker. */
  'SECRET_NOT_A_DEVELOPMENT_SECRET',
  /** An account is not a demonstration account (`sim-…`). */
  'ACCOUNT_NOT_A_DEMO_ACCOUNT',
] as const;
export type SimulationStartRefusal = (typeof SIMULATION_START_REFUSALS)[number];

export interface SimulationStartRequest {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly key: { readonly keyId: string; readonly secret: string | Uint8Array };
  readonly accounts: readonly { readonly playerId: string }[];
}

/**
 * Every reason why the simulation must not start with this environment, this key and these
 * accounts; an empty list means it may. To be called by the simulated platform before it
 * listens, and by the gateway before it builds its simulated-token verifier. The simulation
 * can only ever sign with a key that is recognisable, and public, as a development key: a
 * real secret pasted here by mistake is refused.
 */
export function listSimulationStartRefusals(request: SimulationStartRequest): readonly SimulationStartRefusal[] {
  const refusals: SimulationStartRefusal[] = [];
  if (!isDevelopmentEnvironment(request.env)) refusals.push('NOT_A_DEVELOPMENT_ENVIRONMENT');
  if (request.env[INTEGRATION_MODE_ENV] !== 'simulated') refusals.push('SIMULATED_MODE_NOT_REQUESTED');
  if (!isSimulationKeyId(request.key.keyId)) refusals.push('KEY_ID_NOT_A_SIMULATION_KEY');
  if (!isDevelopmentSecret(request.key.secret)) refusals.push('SECRET_NOT_A_DEVELOPMENT_SECRET');
  if (request.accounts.some((account) => !DEMO_PLAYER_ID_PATTERN.test(account.playerId))) refusals.push('ACCOUNT_NOT_A_DEMO_ACCOUNT');
  return refusals;
}
