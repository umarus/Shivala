import {
  BETS_INTERNAL_API,
  cancelBetRequestSchema,
  cancelBetResponseSchema,
  drawParameterScheduleRequestSchema,
  drawParameterScheduleResponseSchema,
  placeBetRequestSchema,
  placeBetResponseSchema,
  playerStateRequestSchema,
  playerStateResponseSchema,
  recentRoundsRequestSchema,
  recentRoundsResponseSchema,
  voidedRoundsRequestSchema,
  voidedRoundsResponseSchema,
} from '@shivala/protocol';
import { DEFAULT_ROOM_ID } from '@shivala/protocol';
import {
  BETS_INTERNAL_API as BETS_INTERNAL_API_V2,
  cancelBetRequestSchema as cancelBetRequestSchemaV2,
  cancelBetResponseSchema as cancelBetResponseSchemaV2,
  drawParameterScheduleRequestSchema as drawParameterScheduleRequestSchemaV2,
  drawParameterScheduleResponseSchema as drawParameterScheduleResponseSchemaV2,
  placeBetRequestSchema as placeBetRequestSchemaV2,
  placeBetResponseSchema as placeBetResponseSchemaV2,
  playerStateRequestSchema as playerStateRequestSchemaV2,
  playerStateResponseSchema as playerStateResponseSchemaV2,
  recentRoundsRequestSchema as recentRoundsRequestSchemaV2,
  voidedRoundsRequestSchema as voidedRoundsRequestSchemaV2,
  BETS_OPS_API as BETS_OPS_API_V2,
  applyConfigChangeRequestSchema,
  applyConfigChangeResponseSchema,
  operatorMeasuresRequestSchema,
  operatorMeasuresResponseSchema,
  recordRefusedCreditPayoutRequestSchema as recordRefusedCreditPayoutRequestSchemaV2,
  recordRefusedCreditPayoutResponseSchema as recordRefusedCreditPayoutResponseSchemaV2,
  refusedCreditsRequestSchema as refusedCreditsRequestSchemaV2,
  refusedCreditsResponseSchema as refusedCreditsResponseSchemaV2,
  BETS_INTERNAL_API_ADDITIONS,
  BETS_OPS_API_ADDITIONS,
  drawParameterScheduleRequestSchemaV2 as scheduleRequestSchemaV2,
  drawParameterScheduleResponseSchemaV2 as scheduleResponseSchemaV2,
  playerStateRequestSchemaV2 as playerStateWithGameRequestSchema,
  playerStateResponseSchemaV2 as playerStateWithGameResponseSchema,
  initializeOperatorConfigRequestSchema,
  initializeOperatorConfigResponseSchema,
  playerBalanceRequestSchema,
  playerBalanceResponseSchema,
  testOperatorWalletRequestSchema,
  testOperatorWalletResponseSchema,
} from '@shivala/protocol/multi-operator';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { fastify } from 'fastify';
import type pg from 'pg';
import * as v from 'valibot';

import type { InternalCallVerifier } from './internal-auth.js';
import type { WalletProbes } from './ops-v2.js';
import { UnknownOperatorError, applyConfigChange, initializeOperatorConfig, operatorMeasures, operatorRefusedCredits, readPlayerBalance, recordOperatorRefusedCreditPayout, testOperatorWallet } from './ops-v2.js';
import type { Queryable } from './store.js';
import type { BetsLogger } from './ports.js';
import { silentLogger } from './ports.js';
import type { BetsService } from './service.js';
import { BetRequestInvalidError, OperatorNotConfiguredError, OutcomeUnknownError, RefusedCreditPayoutError } from './service.js';

/**
 * Internal HTTP API gateway -> bets service (ARCHITECTURE §8.7): `placeBet`, `cancelBet`,
 * `playerState` (J2-M3), `recentRounds` and `voidedRounds` (J2-M4), `drawParameterSchedule`
 * (J2-M5: the values in force and the announced changes of the keys bound by the 24 h notice).
 *
 * `recentRounds` and `voidedRounds` are the only routes that carry a crash point and a seed:
 * they read rounds whose outcome is recorded, which the database keeps NULL before
 * `engine.round_crashed` or `engine.round_voided` is applied (SPEC §3).
 *
 * Statuses, as the contract reads them:
 * - `200`: the answer of the route, valid against its schema — an expected refusal included
 *   (`outcome: 'REJECTED'`);
 * - `400`: the body does not match the schema of the route. A defect of the caller;
 * - `401`: the call is not authenticated (D-093). No detail: the cause is in the log;
 * - `503`: the outcome is not known yet. The caller replays the same request;
 * - `500`: unexpected failure. Same meaning for the caller: outcome unknown, replay.
 * No answer carries an internal message, a stack trace or a code of the wallet (D-050).
 *
 * AUTHENTICATION (D-060, D-093; `internal-auth.ts`). With a verifier, every route but the
 * liveness probe checks the signature of the call on the RAW BYTES of the body, before the
 * body is read as JSON; a call that fails is answered 401 and nothing is applied. Without a
 * verifier — development only, the process refuses it elsewhere — the calls are not
 * authenticated and the server must only listen on the local machine.
 *
 * OPERATIONS (`BETS_OPS_API`), never routes of the gateway: the measures (SPEC §9), and the
 * access of customer service to the gains whose credit was refused (D-066). A key of the
 * gateway cannot call them; a key of operations cannot call the routes of the gateway.
 */

/** Bodies of the non-200 answers. The gateway reads the status, never this text. */
export const BETS_HTTP_ERRORS = {
  400: { error: 'INVALID_REQUEST' },
  401: { error: 'UNAUTHENTICATED' },
  409: { error: 'NOT_OWED' },
  500: { error: 'INTERNAL_ERROR' },
  503: { error: 'OUTCOME_UNKNOWN' },
} as const;

/** Liveness probe: says that the process serves, and nothing else. Never authenticated. */
export const BETS_HEALTH_PATH = '/healthz';

/** Operations routes (J3-M1): measures, and the state of the gains to pay by hand (D-066). */
export const BETS_OPS_API = {
  measures: { method: 'GET', path: '/ops/v1/measures' },
  refusedCredits: { method: 'GET', path: '/ops/v1/refused-credits' },
  recordRefusedCreditPayout: { method: 'POST', path: '/ops/v1/refused-credits/payouts' },
} as const;

const opsText = (max: number) => v.pipe(v.string(), v.minLength(1), v.maxLength(max));
/** Body of `recordRefusedCreditPayout`: the gain paid, who paid it, and the reference of the payment at Bet360. */
export const recordRefusedCreditPayoutRequestSchema = v.strictObject({ txId: opsText(128), paidBy: opsText(128), paymentReference: opsText(256) });

export interface BetsHttpServerOptions {
  readonly logger?: BetsLogger;
  /** Verifier of the signature of the incoming calls (D-093). Absent: NO authentication — development only. */
  readonly auth?: InternalCallVerifier;
  /** Source of `BETS_OPS_API.measures`. Absent: the route answers 404. */
  readonly measures?: () => Promise<unknown>;
  /**
   * J6-M3 — the operation routes of the back-office (`BETS_OPS_API` of the multi-operator
   * entry, `/ops/v2/*`). Absent: they answer 404. `configPool` (login member of
   * `shivala_config`, `BETS_CONFIG_DATABASE_URL`): absent, `config/apply` answers 503.
   */
  readonly opsV2?: {
    readonly pool: Queryable;
    readonly configPool?: pg.Pool;
    readonly latencyP95Ms?: (operatorId: string) => number | null;
    /** The wallets of this process, for the balance of a player and the test of a wallet (`BETS_OPS_API_ADDITIONS`). */
    readonly wallets?: WalletProbes;
  };
}

/** Every path a key of operations may call (D-093): the single-operator routes and the routes of the back-office. */
export const BETS_OPS_PATHS: readonly string[] = [...Object.values(BETS_OPS_API), ...Object.values(BETS_OPS_API_V2), ...Object.values(BETS_OPS_API_ADDITIONS)].map((route) => route.path);
/**
 * Every path a key of the gateway may call: `/internal/v1` and `/internal/v2` (D-118: both while
 * the gateway migrates), and every route of `BETS_INTERNAL_API_ADDITIONS` (D-119, D-122), all of
 * which this server serves.
 */
export const BETS_GATEWAY_PATHS: readonly string[] = [...Object.values(BETS_INTERNAL_API), ...Object.values(BETS_INTERNAL_API_V2), ...Object.values(BETS_INTERNAL_API_ADDITIONS)].map((route) => route.path);

/** The configuration connection is not given to this process: the change cannot be applied here (HTTP 503). */
export class ConfigApplicationUnavailableError extends Error {
  override readonly name = 'ConfigApplicationUnavailableError';
}

type AnySchema = v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>;

const EMPTY_BODY = new Uint8Array(0);

export function createBetsHttpServer(service: BetsService, options: BetsHttpServerOptions = {}): FastifyInstance {
  const logger = options.logger ?? silentLogger;
  const auth = options.auth;
  const app = fastify({ logger: false, bodyLimit: 16 * 1024 });

  // The body is kept as the bytes received: the signature is checked on them BEFORE anything
  // reads them as JSON (D-093), whatever content type the caller declared.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => {
    done(null, body);
  });
  const rawBody = (request: FastifyRequest): Uint8Array => (request.body instanceof Uint8Array ? request.body : EMPTY_BODY);

  if (auth !== undefined) {
    app.addHook('preHandler', async (request, reply) => {
      if (request.routeOptions.url === BETS_HEALTH_PATH) return;
      const verdict = auth.verify({ headers: request.headers, method: request.method, target: request.url, body: rawBody(request) });
      if (verdict.ok) return;
      // The path of a registered route only: nothing a stranger wrote reaches the log.
      logger.warn('internal_call_refused', { reason: verdict.reason, path: request.routeOptions.url ?? 'unknown' });
      await reply.code(401).send(BETS_HTTP_ERRORS[401]);
    });
  }

  const answer = async (reply: FastifyReply, path: string, respond: () => Promise<unknown>): Promise<unknown> => {
    try {
      return await reply.code(200).send(await respond());
    } catch (error) {
      if (error instanceof OutcomeUnknownError) return reply.code(503).send(BETS_HTTP_ERRORS[503]);
      // J6-M3: a request of /internal/v2 the gateway should never have sent (currency, operator): nothing recorded.
      if (error instanceof BetRequestInvalidError) return reply.code(400).send(BETS_HTTP_ERRORS[400]);
      if (error instanceof RefusedCreditPayoutError) return reply.code(409).send(BETS_HTTP_ERRORS[409]);
      if (error instanceof UnknownOperatorError) return reply.code(400).send(BETS_HTTP_ERRORS[400]);
      if (error instanceof ConfigApplicationUnavailableError) return reply.code(503).send(BETS_HTTP_ERRORS[503]);
      if (error instanceof OperatorNotConfiguredError) return reply.code(503).send(BETS_HTTP_ERRORS[503]);
      logger.error('http_request_failed', { path, error: error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error' });
      return reply.code(500).send(BETS_HTTP_ERRORS[500]);
    }
  };

  const route = <TRequest extends AnySchema, TResponse extends AnySchema>(
    path: string,
    requestSchema: TRequest,
    responseSchema: TResponse | null,
    handle: (request: v.InferOutput<TRequest>) => Promise<unknown>,
  ): void => {
    app.post(path, async (request, reply: FastifyReply) => {
      let body: unknown;
      try {
        body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(rawBody(request)));
      } catch {
        return reply.code(400).send(BETS_HTTP_ERRORS[400]);
      }
      const parsed = v.safeParse(requestSchema, body);
      if (!parsed.success) return reply.code(400).send(BETS_HTTP_ERRORS[400]);
      // The answer is checked against the contract before it leaves: never a shape of our own.
      return answer(reply, path, async () => (responseSchema === null ? handle(parsed.output) : v.parse(responseSchema, await handle(parsed.output))));
    });
  };

  route(BETS_INTERNAL_API.placeBet.path, placeBetRequestSchema, placeBetResponseSchema, (body) => service.placeBet(body));
  route(BETS_INTERNAL_API.cancelBet.path, cancelBetRequestSchema, cancelBetResponseSchema, (body) => service.cancelBet(body));
  route(BETS_INTERNAL_API.playerState.path, playerStateRequestSchema, playerStateResponseSchema, (body) => service.playerState(body));
  route(BETS_INTERNAL_API.recentRounds.path, recentRoundsRequestSchema, recentRoundsResponseSchema, (body) => service.recentRounds(body));
  route(BETS_INTERNAL_API.voidedRounds.path, voidedRoundsRequestSchema, voidedRoundsResponseSchema, (body) => service.voidedRounds(body));
  route(BETS_INTERNAL_API.drawParameterSchedule.path, drawParameterScheduleRequestSchema, drawParameterScheduleResponseSchema, () => service.drawParameterSchedule());

  // J6-M3: /internal/v2 (the player is (operator, player)), served beside v1 while the gateway migrates (D-118).
  // One room in this version: a round history asked for another room is a defect of the caller (400).
  const inMainRoom = (roomId: string): void => {
    if (roomId !== DEFAULT_ROOM_ID) throw new BetRequestInvalidError(`unknown room ${roomId}`);
  };
  route(BETS_INTERNAL_API_V2.placeBet.path, placeBetRequestSchemaV2, placeBetResponseSchemaV2, (body) => service.placeBetV2(body));
  route(BETS_INTERNAL_API_V2.cancelBet.path, cancelBetRequestSchemaV2, cancelBetResponseSchemaV2, (body) => service.cancelBetV2(body));
  route(BETS_INTERNAL_API_V2.playerState.path, playerStateRequestSchemaV2, playerStateResponseSchemaV2, (body) => service.playerStateV2(body));
  route(BETS_INTERNAL_API_V2.drawParameterSchedule.path, drawParameterScheduleRequestSchemaV2, drawParameterScheduleResponseSchemaV2, (body) => service.drawParameterScheduleV2(body));
  route(BETS_INTERNAL_API_ADDITIONS.drawParameterScheduleV2.path, scheduleRequestSchemaV2, scheduleResponseSchemaV2, (body) => service.drawParameterScheduleWithScopes(body));
  route(BETS_INTERNAL_API_ADDITIONS.playerStateV2.path, playerStateWithGameRequestSchema, playerStateWithGameResponseSchema, (body) => service.playerStateWithGame(body));
  route(BETS_INTERNAL_API_V2.recentRounds.path, recentRoundsRequestSchemaV2, recentRoundsResponseSchema, async ({ roomId, limit }) => {
    inMainRoom(roomId);
    return service.recentRounds({ limit });
  });
  route(BETS_INTERNAL_API_V2.voidedRounds.path, voidedRoundsRequestSchemaV2, voidedRoundsResponseSchema, async ({ roomId, ...page }) => {
    inMainRoom(roomId);
    return service.voidedRounds(page);
  });

  // Operations.
  app.get(BETS_HEALTH_PATH, (_request, reply) => reply.code(200).send({ status: 'ok' }));
  const measures = options.measures;
  if (measures !== undefined) app.get(BETS_OPS_API.measures.path, (_request, reply) => answer(reply, BETS_OPS_API.measures.path, measures));
  app.get(BETS_OPS_API.refusedCredits.path, (_request, reply) => answer(reply, BETS_OPS_API.refusedCredits.path, () => service.refusedCreditsReport()));
  route(BETS_OPS_API.recordRefusedCreditPayout.path, recordRefusedCreditPayoutRequestSchema, null, (body) => service.recordRefusedCreditPayout(body));

  // J6-M3: the operation routes of the back-office, per operator (`/ops/v2/*`).
  const ops = options.opsV2;
  if (ops !== undefined) {
    route(BETS_OPS_API_V2.applyConfigChange.path, applyConfigChangeRequestSchema, applyConfigChangeResponseSchema, (body) => {
      if (ops.configPool === undefined) throw new ConfigApplicationUnavailableError('BETS_CONFIG_DATABASE_URL is not set');
      return applyConfigChange(ops.configPool, body);
    });
    route(BETS_OPS_API_V2.measures.path, operatorMeasuresRequestSchema, operatorMeasuresResponseSchema, ({ operatorId }) => operatorMeasures(ops.pool, operatorId, ops.latencyP95Ms));
    route(BETS_OPS_API_V2.refusedCredits.path, refusedCreditsRequestSchemaV2, refusedCreditsResponseSchemaV2, ({ operatorId }) => operatorRefusedCredits(ops.pool, operatorId));
    route(BETS_OPS_API_V2.recordRefusedCreditPayout.path, recordRefusedCreditPayoutRequestSchemaV2, recordRefusedCreditPayoutResponseSchemaV2, (body) => recordOperatorRefusedCreditPayout(ops.pool, body));
    const wallets = ops.wallets ?? {};
    route(BETS_OPS_API_ADDITIONS.playerBalance.path, playerBalanceRequestSchema, playerBalanceResponseSchema, (body) => readPlayerBalance(ops.pool, wallets, body));
    route(BETS_OPS_API_ADDITIONS.testOperatorWallet.path, testOperatorWalletRequestSchema, testOperatorWalletResponseSchema, (body) => testOperatorWallet(ops.pool, wallets, body));
    route(BETS_OPS_API_ADDITIONS.initializeOperatorConfig.path, initializeOperatorConfigRequestSchema, initializeOperatorConfigResponseSchema, (body) => {
      if (ops.configPool === undefined) throw new ConfigApplicationUnavailableError('BETS_CONFIG_DATABASE_URL is not set');
      return initializeOperatorConfig(ops.configPool, body);
    });
  }

  // A body that is too large, or any other refusal of the HTTP layer: the same 400 as a body of the wrong shape.
  app.setErrorHandler((error, _request, reply) => {
    const status = typeof (error as { statusCode?: unknown }).statusCode === 'number' ? (error as { statusCode: number }).statusCode : 500;
    if (status >= 400 && status < 500) return reply.code(400).send(BETS_HTTP_ERRORS[400]);
    logger.error('http_failure', { error: error instanceof Error ? error.name : 'unknown error' });
    return reply.code(500).send(BETS_HTTP_ERRORS[500]);
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'NOT_FOUND' }));

  return app;
}
