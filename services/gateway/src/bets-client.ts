import {
  BETS_INTERNAL_API as V1_ROUTES,
  cancelBetResponseSchema as v1CancelBetResponseSchema,
  drawParameterScheduleResponseSchema as v1DrawParameterScheduleResponseSchema,
  placeBetResponseSchema as v1PlaceBetResponseSchema,
  playerStateResponseSchema as v1PlayerStateResponseSchema,
  recentRoundsResponseSchema as v1RecentRoundsResponseSchema,
  validate,
  voidedRoundsResponseSchema as v1VoidedRoundsResponseSchema,
} from '@shivala/protocol';
import type {
  BetView as V1BetView,
  CancelBetRequest as V1CancelBetRequest,
  CancelBetResponse as V1CancelBetResponse,
  DrawParameterScheduleResponse as V1DrawParameterScheduleResponse,
  OperatorCurrency,
  PlaceBetRequest as V1PlaceBetRequest,
  PlaceBetResponse as V1PlaceBetResponse,
  PlayerRef,
  PlayerStateResponse as V1PlayerStateResponse,
  RecentRoundsResponse,
  VoidedRoundsRequest as V1VoidedRoundsRequest,
  VoidedRoundsResponse,
} from '@shivala/protocol';
import { DEFAULT_ROOM_ID } from '@shivala/protocol';
import {
  BETS_INTERNAL_API as V2_BASE_ROUTES,
  BETS_INTERNAL_API_ADDITIONS,
  drawParameterScheduleResponseSchemaV2,
  playerStateResponseSchemaV2,
  cancelBetResponseSchema,
  drawParameterScheduleResponseSchema,
  placeBetResponseSchema,
  playerStateResponseSchema,
  recentRoundsResponseSchema,
  voidedRoundsResponseSchema,
} from '@shivala/protocol/multi-operator';
import type {
  BetView,
  DrawParameterScheduleResponseV2,
  PlayerStateResponseV2,
  CancelBetRequest,
  CancelBetResponse,
  DrawParameterScheduleResponse,
  PlaceBetRequest,
  PlaceBetResponse,
  PlayerStateResponse,
  RecentRoundsRequest,
  VoidedRoundsRequest,
} from '@shivala/protocol/multi-operator';
import type * as v from 'valibot';

import { generateInternalNonce, signInternalCall } from './internal-signature.js';
import type { GatewayLogger } from './logger.js';
import { errorName, silentLogger } from './logger.js';

/**
 * Clients of the internal API of the bets service (ARCHITECTURE §8.7).
 *
 * - every call is signed (`internal-signature.ts`, D-093);
 * - an answer is the value of the route, checked against its schema, or a failure: any status
 *   other than 200, a timeout, a network failure or a body that does not match the contract all
 *   mean "outcome unknown" (the player is told `SERVICE_UNAVAILABLE` and replays);
 * - NOTHING IS RETRIED HERE (D-083): a refusal is an answer, and a failure goes to the player.
 *
 * MULTI-OPERATOR (J6-Y1). The gateway speaks the multi-operator API (`BetsApi`: a player is
 * (`operatorId`, `playerId`), money in minor units with its `currency`, routes `/internal/v2/`).
 * Two implementations:
 * - `HttpBetsClient`: the routes `/internal/v2/` of the bets service (J6-M3);
 * - `legacyBetsApi`: the routes `/internal/v1/` (`HttpLegacyBetsClient`) for the ONE operator
 *   the single-operator bets service knows, in XOF, while J6-M3 is not integrated. A request for
 *   another operator or another currency is never sent: `NOT_SERVED`.
 */
export type BetsCallResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: BetsCallFailure };
export type BetsCallFailure = 'TIMEOUT' | 'NETWORK_ERROR' | 'HTTP_ERROR' | 'INVALID_RESPONSE' | 'NOT_SERVED';

/** The internal API of the bets service as the gateway uses it (multi-operator, `/internal/v2/`). */
export interface BetsApi {
  placeBet(request: PlaceBetRequest): Promise<BetsCallResult<PlaceBetResponse>>;
  cancelBet(request: CancelBetRequest): Promise<BetsCallResult<CancelBetResponse>>;
  playerState(player: PlayerRef): Promise<BetsCallResult<PlayerStateResponse>>;
  recentRounds(request: RecentRoundsRequest): Promise<BetsCallResult<RecentRoundsResponse>>;
  voidedRounds(request: VoidedRoundsRequest): Promise<BetsCallResult<VoidedRoundsResponse>>;
  drawParameterSchedule(operatorId: string): Promise<BetsCallResult<DrawParameterScheduleResponse>>;
  /**
   * J6-A3 (D-122, `BETS_INTERNAL_API_ADDITIONS`): the state of a player WITH the limits of his
   * operator and the state of the game, durable in the bets service; and the schedule split by
   * scope with the limits in force. `NOT_SERVED` while the bets service does not serve them
   * (its `404`): the gateway then keeps the routes of J6-Y1. Optional for a double.
   */
  playerStateV2?(player: PlayerRef): Promise<BetsCallResult<PlayerStateResponseV2>>;
  drawParameterScheduleV2?(operatorId: string): Promise<BetsCallResult<DrawParameterScheduleResponseV2>>;
}

/** The single-operator API (`/internal/v1/`), as the bets service serves it until J6-M3. */
export interface LegacyBetsApi {
  placeBet(request: V1PlaceBetRequest): Promise<BetsCallResult<V1PlaceBetResponse>>;
  cancelBet(request: V1CancelBetRequest): Promise<BetsCallResult<V1CancelBetResponse>>;
  playerState(playerId: string): Promise<BetsCallResult<V1PlayerStateResponse>>;
  recentRounds(limit: number): Promise<BetsCallResult<RecentRoundsResponse>>;
  voidedRounds(request: V1VoidedRoundsRequest): Promise<BetsCallResult<VoidedRoundsResponse>>;
  drawParameterSchedule(): Promise<BetsCallResult<V1DrawParameterScheduleResponse>>;
}

export interface HttpBetsClientOptions {
  /** Base URL of the bets service (`http://127.0.0.1:8081`). Its path, if any, prefixes every route and is signed. */
  readonly baseUrl: string;
  readonly keyId: string;
  /** Secret of the gateway for its internal calls, at least 32 bytes. */
  readonly secret: Uint8Array;
  /** Longest wait for one answer, in milliseconds. */
  readonly timeoutMs: number;
  readonly logger?: GatewayLogger;
  readonly nowMs?: () => number;
  readonly generateNonce?: () => string;
  readonly fetch?: typeof fetch;
}

const RESPONSE_MAX_BYTES = 512 * 1024;

type RouteTable = Readonly<Record<string, { readonly method: string; readonly path: string }>>;

/** Signed JSON POST to one route of a table; the answer checked against its schema. */
class SignedPoster<TRoutes extends RouteTable> {
  readonly #routes: TRoutes;
  readonly #origin: string;
  readonly #basePath: string;
  readonly #keyId: string;
  readonly #secret: Uint8Array;
  readonly #timeoutMs: number;
  readonly #logger: GatewayLogger;
  readonly #nowMs: () => number;
  readonly #generateNonce: () => string;
  readonly #fetch: typeof fetch;

  constructor(routes: TRoutes, options: HttpBetsClientOptions) {
    const url = new URL(options.baseUrl);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.search !== '' || url.hash !== '' || url.username !== '' || url.password !== '') {
      throw new RangeError('bets client: baseUrl must be an http(s) URL without query, fragment nor credentials');
    }
    this.#routes = routes;
    this.#origin = url.origin;
    this.#basePath = url.pathname.replace(/\/+$/, '');
    this.#keyId = options.keyId;
    this.#secret = Uint8Array.from(options.secret);
    this.#timeoutMs = options.timeoutMs;
    this.#logger = options.logger ?? silentLogger;
    this.#nowMs = options.nowMs ?? ((): number => Date.now());
    this.#generateNonce = options.generateNonce ?? generateInternalNonce;
    this.#fetch = options.fetch ?? fetch;
    // Fails now, not at the first call, on a secret that cannot sign.
    signInternalCall({ keyId: this.#keyId, secret: this.#secret, method: 'POST', target: '/', body: new Uint8Array(0), timestampMs: 0, nonce: this.#generateNonce() });
  }

  async post<TSchema extends v.GenericSchema>(route: keyof TRoutes & string, body: unknown, schema: TSchema): Promise<BetsCallResult<v.InferOutput<TSchema>>> {
    const { method, path } = this.#routes[route] as { readonly method: string; readonly path: string };
    const target = `${this.#basePath}${path}`;
    const bytes = new TextEncoder().encode(JSON.stringify(body));
    const fail = (reason: BetsCallFailure, status: number | null): BetsCallResult<v.InferOutput<TSchema>> => {
      this.#logger.warn('bets_call_failed', { route, reason, status });
      return { ok: false, reason };
    };
    let response: Response;
    let text: string;
    try {
      response = await this.#fetch(`${this.#origin}${target}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...signInternalCall({ keyId: this.#keyId, secret: this.#secret, method, target, body: bytes, timestampMs: this.#nowMs(), nonce: this.#generateNonce() }),
        },
        body: bytes,
        signal: AbortSignal.timeout(this.#timeoutMs),
        redirect: 'error',
      });
      text = await response.text();
    } catch (error) {
      return fail(errorName(error) === 'TimeoutError' || errorName(error) === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR', null);
    }
    // A route the bets service does not serve (yet): said apart, the caller may fall back.
    if (response.status === 404) return fail('NOT_SERVED', 404);
    if (response.status !== 200) return fail('HTTP_ERROR', response.status);
    if (text.length > RESPONSE_MAX_BYTES) return fail('INVALID_RESPONSE', 200);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return fail('INVALID_RESPONSE', 200);
    }
    const parsed = validate(schema, json);
    if (!parsed.ok) {
      // Paths only: a value of an answer is never logged.
      this.#logger.error('bets_answer_invalid', { route, fields: parsed.error.map((issue) => issue.path).join(',') });
      return { ok: false, reason: 'INVALID_RESPONSE' };
    }
    return { ok: true, value: parsed.value };
  }
}

/** The multi-operator routes (`/internal/v2/`, J6-M3). */
const V2_ROUTES = { ...V2_BASE_ROUTES, ...BETS_INTERNAL_API_ADDITIONS } as const;

export class HttpBetsClient implements BetsApi {
  readonly #poster: SignedPoster<typeof V2_ROUTES>;

  constructor(options: HttpBetsClientOptions) {
    this.#poster = new SignedPoster(V2_ROUTES, options);
  }

  placeBet(request: PlaceBetRequest): Promise<BetsCallResult<PlaceBetResponse>> {
    return this.#poster.post('placeBet', request, placeBetResponseSchema);
  }

  cancelBet(request: CancelBetRequest): Promise<BetsCallResult<CancelBetResponse>> {
    return this.#poster.post('cancelBet', request, cancelBetResponseSchema);
  }

  playerState(player: PlayerRef): Promise<BetsCallResult<PlayerStateResponse>> {
    return this.#poster.post('playerState', { operatorId: player.operatorId, playerId: player.playerId }, playerStateResponseSchema);
  }

  recentRounds(request: RecentRoundsRequest): Promise<BetsCallResult<RecentRoundsResponse>> {
    return this.#poster.post('recentRounds', request, recentRoundsResponseSchema);
  }

  voidedRounds(request: VoidedRoundsRequest): Promise<BetsCallResult<VoidedRoundsResponse>> {
    return this.#poster.post('voidedRounds', request, voidedRoundsResponseSchema);
  }

  drawParameterSchedule(operatorId: string): Promise<BetsCallResult<DrawParameterScheduleResponse>> {
    return this.#poster.post('drawParameterSchedule', { operatorId }, drawParameterScheduleResponseSchema);
  }

  playerStateV2(player: PlayerRef): Promise<BetsCallResult<PlayerStateResponseV2>> {
    return this.#poster.post('playerStateV2', { operatorId: player.operatorId, playerId: player.playerId }, playerStateResponseSchemaV2);
  }

  drawParameterScheduleV2(operatorId: string): Promise<BetsCallResult<DrawParameterScheduleResponseV2>> {
    return this.#poster.post('drawParameterScheduleV2', { operatorId }, drawParameterScheduleResponseSchemaV2);
  }
}

/** The single-operator routes (`/internal/v1/`), served until J6-A2. */
export class HttpLegacyBetsClient implements LegacyBetsApi {
  readonly #poster: SignedPoster<typeof V1_ROUTES>;

  constructor(options: HttpBetsClientOptions) {
    this.#poster = new SignedPoster(V1_ROUTES, options);
  }

  placeBet(request: V1PlaceBetRequest): Promise<BetsCallResult<V1PlaceBetResponse>> {
    return this.#poster.post('placeBet', request, v1PlaceBetResponseSchema);
  }

  cancelBet(request: V1CancelBetRequest): Promise<BetsCallResult<V1CancelBetResponse>> {
    return this.#poster.post('cancelBet', request, v1CancelBetResponseSchema);
  }

  playerState(playerId: string): Promise<BetsCallResult<V1PlayerStateResponse>> {
    return this.#poster.post('playerState', { playerId }, v1PlayerStateResponseSchema);
  }

  recentRounds(limit: number): Promise<BetsCallResult<RecentRoundsResponse>> {
    return this.#poster.post('recentRounds', { limit }, v1RecentRoundsResponseSchema);
  }

  voidedRounds(request: V1VoidedRoundsRequest): Promise<BetsCallResult<VoidedRoundsResponse>> {
    return this.#poster.post('voidedRounds', request, v1VoidedRoundsResponseSchema);
  }

  drawParameterSchedule(): Promise<BetsCallResult<V1DrawParameterScheduleResponse>> {
    return this.#poster.post('drawParameterSchedule', {}, v1DrawParameterScheduleResponseSchema);
  }
}

/** The operator the single-operator bets service plays for: one operator, in francs. */
export interface LegacyOperator {
  readonly operatorId: string;
  readonly currency: Extract<OperatorCurrency, 'XOF'>;
}

const NOT_SERVED = { ok: false, reason: 'NOT_SERVED' } as const;

const withCurrency = (bet: V1BetView, currency: OperatorCurrency): BetView => ({ ...bet, currency });

function mapResult<TIn, TOut>(result: BetsCallResult<TIn>, map: (value: TIn) => TOut): BetsCallResult<TOut> {
  return result.ok ? { ok: true, value: map(result.value) } : result;
}

/**
 * The multi-operator API on top of the single-operator one, for ONE operator in XOF (J6-Y1,
 * transition until J6-M3). Nothing is computed: the operator and the currency are checked and
 * dropped on the way in, and written back on the way out. A request for another operator, another
 * currency or another room is answered `NOT_SERVED` without any call.
 */
export function legacyBetsApi(legacy: LegacyBetsApi, operator: LegacyOperator): BetsApi {
  const served = (operatorId: string): boolean => operatorId === operator.operatorId;
  return {
    async placeBet(request) {
      if (!served(request.operatorId) || request.currency !== operator.currency) return NOT_SERVED;
      const answer = await legacy.placeBet({
        requestId: request.requestId,
        playerId: request.playerId,
        roundId: request.roundId,
        slot: request.slot,
        amount: request.amount,
        autoCashoutCents: request.autoCashoutCents,
      });
      return mapResult(answer, (value): PlaceBetResponse => (value.outcome === 'ACCEPTED' ? { ...value, bet: withCurrency(value.bet, operator.currency) } : value));
    },
    async cancelBet(request) {
      if (!served(request.operatorId)) return NOT_SERVED;
      const answer = await legacy.cancelBet({ playerId: request.playerId, betId: request.betId });
      return mapResult(answer, (value): CancelBetResponse => (value.outcome === 'ACCEPTED' ? { ...value, bet: withCurrency(value.bet, operator.currency) } : value));
    },
    async playerState(player) {
      if (!served(player.operatorId)) return NOT_SERVED;
      const answer = await legacy.playerState(player.playerId);
      return mapResult(answer, (value): PlayerStateResponse => ({
        operatorId: operator.operatorId,
        playerId: value.playerId,
        currency: operator.currency,
        bets: value.bets.map((bet) => withCurrency(bet, operator.currency)),
        balance: value.balance,
      }));
    },
    recentRounds(request) {
      if (request.roomId !== DEFAULT_ROOM_ID) return Promise.resolve(NOT_SERVED);
      return legacy.recentRounds(request.limit);
    },
    voidedRounds(request) {
      if (request.roomId !== DEFAULT_ROOM_ID) return Promise.resolve(NOT_SERVED);
      return legacy.voidedRounds({ limit: request.limit, beforeChainIndex: request.beforeChainIndex });
    },
    async drawParameterSchedule(operatorId) {
      if (!served(operatorId)) return NOT_SERVED;
      const answer = await legacy.drawParameterSchedule();
      return mapResult(answer, (value): DrawParameterScheduleResponse => ({
        asOfMs: value.asOfMs,
        roomId: DEFAULT_ROOM_ID,
        operatorId: operator.operatorId,
        currency: operator.currency,
        current: value.current,
        currentLimits: value.currentLimits,
        changes: value.changes,
      }));
    },
  };
}
