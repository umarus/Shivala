import {
  BETS_INTERNAL_API,
  cancelBetResponseSchema,
  drawParameterScheduleResponseSchema,
  placeBetResponseSchema,
  playerStateResponseSchema,
  recentRoundsResponseSchema,
  validate,
  voidedRoundsResponseSchema,
} from '@shivala/protocol';
import type {
  CancelBetRequest,
  CancelBetResponse,
  DrawParameterScheduleResponse,
  PlaceBetRequest,
  PlaceBetResponse,
  PlayerStateResponse,
  RecentRoundsResponse,
  VoidedRoundsRequest,
  VoidedRoundsResponse,
} from '@shivala/protocol';
import type * as v from 'valibot';

import { generateInternalNonce, signInternalCall } from './internal-signature.js';
import type { GatewayLogger } from './logger.js';
import { errorName, silentLogger } from './logger.js';

/**
 * Client of the internal API of the bets service (`BETS_INTERNAL_API`, ARCHITECTURE §8.7).
 *
 * - every call is signed (`internal-signature.ts`, D-093);
 * - an answer is the value of the route, checked against its schema, or `UNAVAILABLE`: any
 *   status other than 200, a timeout, a network failure or a body that does not match the
 *   contract all mean "outcome unknown" (the player is told `SERVICE_UNAVAILABLE` and replays);
 * - NOTHING IS RETRIED HERE (D-083): a refusal is an answer, and a failure goes to the player.
 */
export type BetsCallResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: BetsCallFailure };
export type BetsCallFailure = 'TIMEOUT' | 'NETWORK_ERROR' | 'HTTP_ERROR' | 'INVALID_RESPONSE';

export interface BetsApi {
  placeBet(request: PlaceBetRequest): Promise<BetsCallResult<PlaceBetResponse>>;
  cancelBet(request: CancelBetRequest): Promise<BetsCallResult<CancelBetResponse>>;
  playerState(playerId: string): Promise<BetsCallResult<PlayerStateResponse>>;
  recentRounds(limit: number): Promise<BetsCallResult<RecentRoundsResponse>>;
  voidedRounds(request: VoidedRoundsRequest): Promise<BetsCallResult<VoidedRoundsResponse>>;
  drawParameterSchedule(): Promise<BetsCallResult<DrawParameterScheduleResponse>>;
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

export class HttpBetsClient implements BetsApi {
  readonly #origin: string;
  readonly #basePath: string;
  readonly #keyId: string;
  readonly #secret: Uint8Array;
  readonly #timeoutMs: number;
  readonly #logger: GatewayLogger;
  readonly #nowMs: () => number;
  readonly #generateNonce: () => string;
  readonly #fetch: typeof fetch;

  constructor(options: HttpBetsClientOptions) {
    const url = new URL(options.baseUrl);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.search !== '' || url.hash !== '' || url.username !== '' || url.password !== '') {
      throw new RangeError('bets client: baseUrl must be an http(s) URL without query, fragment nor credentials');
    }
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

  placeBet(request: PlaceBetRequest): Promise<BetsCallResult<PlaceBetResponse>> {
    return this.#post('placeBet', request, placeBetResponseSchema);
  }

  cancelBet(request: CancelBetRequest): Promise<BetsCallResult<CancelBetResponse>> {
    return this.#post('cancelBet', request, cancelBetResponseSchema);
  }

  playerState(playerId: string): Promise<BetsCallResult<PlayerStateResponse>> {
    return this.#post('playerState', { playerId }, playerStateResponseSchema);
  }

  recentRounds(limit: number): Promise<BetsCallResult<RecentRoundsResponse>> {
    return this.#post('recentRounds', { limit }, recentRoundsResponseSchema);
  }

  voidedRounds(request: VoidedRoundsRequest): Promise<BetsCallResult<VoidedRoundsResponse>> {
    return this.#post('voidedRounds', request, voidedRoundsResponseSchema);
  }

  drawParameterSchedule(): Promise<BetsCallResult<DrawParameterScheduleResponse>> {
    return this.#post('drawParameterSchedule', {}, drawParameterScheduleResponseSchema);
  }

  async #post<TSchema extends v.GenericSchema>(route: keyof typeof BETS_INTERNAL_API, body: unknown, schema: TSchema): Promise<BetsCallResult<v.InferOutput<TSchema>>> {
    const { method, path } = BETS_INTERNAL_API[route];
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
