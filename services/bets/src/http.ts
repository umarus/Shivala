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
import type { FastifyInstance, FastifyReply } from 'fastify';
import { fastify } from 'fastify';
import * as v from 'valibot';

import type { BetsLogger } from './ports.js';
import { silentLogger } from './ports.js';
import type { BetsService } from './service.js';
import { OutcomeUnknownError } from './service.js';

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
 * - `503`: the outcome is not known yet. The caller replays the same request;
 * - `500`: unexpected failure. Same meaning for the caller: outcome unknown, replay.
 * No answer carries an internal message, a stack trace or a code of the wallet (D-050).
 *
 * Authentication between internal services is required before going live (D-060) and is not
 * part of this task (J3-M1): this server must only listen on the internal network.
 */

/** Bodies of the non-200 answers. The gateway reads the status, never this text. */
export const BETS_HTTP_ERRORS = {
  400: { error: 'INVALID_REQUEST' },
  500: { error: 'INTERNAL_ERROR' },
  503: { error: 'OUTCOME_UNKNOWN' },
} as const;

export interface BetsHttpServerOptions {
  readonly logger?: BetsLogger;
}

type AnySchema = v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>;

export function createBetsHttpServer(service: BetsService, options: BetsHttpServerOptions = {}): FastifyInstance {
  const logger = options.logger ?? silentLogger;
  const app = fastify({ logger: false, bodyLimit: 16 * 1024 });

  const route = <TRequest extends AnySchema, TResponse extends AnySchema>(
    path: string,
    requestSchema: TRequest,
    responseSchema: TResponse,
    handle: (request: v.InferOutput<TRequest>) => Promise<v.InferOutput<TResponse>>,
  ): void => {
    app.post(path, async (request, reply: FastifyReply) => {
      const parsed = v.safeParse(requestSchema, request.body);
      if (!parsed.success) return reply.code(400).send(BETS_HTTP_ERRORS[400]);
      try {
        // The answer is checked against the contract before it leaves: never a shape of our own.
        return await reply.code(200).send(v.parse(responseSchema, await handle(parsed.output)));
      } catch (error) {
        if (error instanceof OutcomeUnknownError) return reply.code(503).send(BETS_HTTP_ERRORS[503]);
        logger.error('http_request_failed', { path, error: error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error' });
        return reply.code(500).send(BETS_HTTP_ERRORS[500]);
      }
    });
  };

  route(BETS_INTERNAL_API.placeBet.path, placeBetRequestSchema, placeBetResponseSchema, (body) => service.placeBet(body));
  route(BETS_INTERNAL_API.cancelBet.path, cancelBetRequestSchema, cancelBetResponseSchema, (body) => service.cancelBet(body));
  route(BETS_INTERNAL_API.playerState.path, playerStateRequestSchema, playerStateResponseSchema, (body) => service.playerState(body));
  route(BETS_INTERNAL_API.recentRounds.path, recentRoundsRequestSchema, recentRoundsResponseSchema, (body) => service.recentRounds(body));
  route(BETS_INTERNAL_API.voidedRounds.path, voidedRoundsRequestSchema, voidedRoundsResponseSchema, (body) => service.voidedRounds(body));
  route(BETS_INTERNAL_API.drawParameterSchedule.path, drawParameterScheduleRequestSchema, drawParameterScheduleResponseSchema, () => service.drawParameterSchedule());

  // A body that is not JSON, or too large: the same 400 as a body of the wrong shape.
  app.setErrorHandler((error, _request, reply) => {
    const status = typeof (error as { statusCode?: unknown }).statusCode === 'number' ? (error as { statusCode: number }).statusCode : 500;
    if (status >= 400 && status < 500) return reply.code(400).send(BETS_HTTP_ERRORS[400]);
    logger.error('http_failure', { error: error instanceof Error ? error.name : 'unknown error' });
    return reply.code(500).send(BETS_HTTP_ERRORS[500]);
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'NOT_FOUND' }));

  return app;
}
