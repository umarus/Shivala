import { Agent as HttpAgent, request as httpRequest } from 'node:http';
import { Agent as HttpsAgent, request as httpsRequest } from 'node:https';
import { performance } from 'node:perf_hooks';

import { validate } from '@shivala/protocol';
import type { ValidationIssue } from '@shivala/protocol';
import type * as v from 'valibot';

import { WALLET_CALLS, WALLET_CONTENT_TYPE, buildBalancePath } from '../contract/api.js';
import type { WalletCallName } from '../contract/api.js';
import type { WalletCallResult, WalletClient, WalletUnknownReason } from '../contract/client.js';
import { readWalletResponse } from '../contract/response.js';
import type { WalletRequestOf, WalletResponseOf, WalletResponseReading } from '../contract/response.js';
import type {
  BalanceRequest,
  BalanceResponse,
  CreditRequest,
  CreditResponse,
  DebitRequest,
  DebitResponse,
  RollbackRequest,
  RollbackResponse,
  SessionValidateRequest,
  SessionValidateResponse,
} from '../contract/schemas.js';
import { WALLET_KEY_ID_PATTERN, WALLET_SIGNATURE_MIN_SECRET_BYTES, generateWalletNonce, signWalletRequest } from '../contract/signature.js';
import type { WalletClientObserver } from './observer.js';

/**
 * Signed HTTP client of the wallet API (SPEC §6, docs/WALLET-API.md, contract 1.0.0-draft.2).
 *
 * What it guarantees to its caller:
 * - every request is validated against the contract before anything is sent, then signed
 *   (HMAC-SHA256, fresh timestamp and nonce for each attempt, WALLET-API §7);
 * - every call has a timeout that covers the whole exchange, up to the last byte of the body;
 * - every answer is read by `readWalletResponse`, and by nothing else: unknown fields ignored
 *   and named, `txId` echo checked, unreadable answer never taken for a success (D-049, EC-31);
 * - a timeout, a network failure, a 5xx or an unreadable answer is `UNKNOWN`: NEVER a success,
 *   NEVER a failure. The client does not retry: the replay policy belongs to the caller;
 * - when it returns, the attempt is over on our side: the request is closed and, after a
 *   timeout or a failure, its connection is destroyed (D-057, W-2). This does not recall a
 *   request that already left: the wallet may still receive and apply it.
 */

/**
 * A request does not match the contract: programming defect, nothing was sent. The five calls
 * reject with it; they never return it as an outcome, because it is not an answer of the wallet.
 */
export class WalletRequestError extends Error {
  override readonly name = 'WalletRequestError';
  readonly call: WalletCallName;
  readonly issues: readonly ValidationIssue[];

  constructor(call: WalletCallName, issues: readonly ValidationIssue[]) {
    // Paths and messages only: a rejected value (a token, for instance) is never echoed.
    super(`wallet ${call}: request does not match the contract (${issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')})`);
    this.call = call;
    this.issues = issues;
  }
}

/** The client cannot be built with this configuration. The message never contains the secret. */
export class WalletClientConfigError extends Error {
  override readonly name = 'WalletClientConfigError';
}

export interface HttpWalletClientOptions {
  /**
   * Base URL of the wallet (`https://wallet.internal`, `https://host/wallet/v1`). Its path, if
   * any, prefixes every call and is part of the signed request target.
   */
  readonly baseUrl: string;
  /** Identifier of the signing key (`X-Game-Key-Id`). */
  readonly keyId: string;
  /** Shared secret, at least 32 bytes. Comes from the configuration, never from the repository. */
  readonly secret: Uint8Array;
  /** Journal, measures and alerts of the caller. */
  readonly observer: WalletClientObserver;
  /** Per-call timeouts in ms; defaults: `WALLET_CALL_TIMEOUTS_MS`. */
  readonly timeoutsMs?: Readonly<Partial<Record<WalletCallName, number>>>;
  /** Wall clock for the signed timestamp, Unix ms. Injected in tests. */
  readonly nowMs?: () => number;
  /** Nonce generator. Injected in tests. */
  readonly generateNonce?: () => string;
  /**
   * Plain `http://` is refused unless this is `true`: the wallet is reached over TLS
   * (SPEC §9). Meant for the simulated wallet on the local machine.
   */
  readonly allowInsecureHttp?: boolean;
  /** Sockets kept per host. */
  readonly maxSockets?: number;
}

/** Largest response body read. Beyond, the answer is cut and therefore unreadable. */
export const WALLET_RESPONSE_MAX_BYTES = 64 * 1024;

const DEFAULT_MAX_SOCKETS = 64;
const EMPTY_BODY = new Uint8Array(0);

type Exchange =
  | { readonly kind: 'RESPONSE'; readonly status: number; readonly bodyText: string }
  | { readonly kind: 'FAILED'; readonly reason: Extract<WalletUnknownReason, 'TIMEOUT' | 'NETWORK_ERROR'> };

// Wall clock of this module: only for the signed timestamp, never for a duration (CONVENTIONS §5).
const systemNowMs = (): number => Date.now();

/**
 * The signed HTTP exchange shared by the clients of every version of the contract: checks of
 * the configuration, signature of each attempt, timeout covering the whole exchange, report to
 * the observer. The caller gives the request already validated and the reader of the answer.
 */
export class WalletHttpTransport {
  readonly #origin: URL;
  readonly #basePath: string;
  readonly #keyId: string;
  readonly #secret: Uint8Array;
  readonly #observer: WalletClientObserver;
  readonly #timeoutsMs: Readonly<Record<WalletCallName, number>>;
  readonly #nowMs: () => number;
  readonly #generateNonce: () => string;
  readonly #agent: HttpAgent | HttpsAgent;
  readonly #request: typeof httpRequest;

  constructor(options: HttpWalletClientOptions) {
    if (!URL.canParse(options.baseUrl)) {
      throw new WalletClientConfigError('wallet client: baseUrl is not a URL');
    }
    const url = new URL(options.baseUrl);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && options.allowInsecureHttp === true)) {
      throw new WalletClientConfigError('wallet client: baseUrl must be https:// (http:// only with allowInsecureHttp, for the simulated wallet)');
    }
    if (url.search !== '' || url.hash !== '' || url.username !== '' || url.password !== '') {
      throw new WalletClientConfigError('wallet client: baseUrl must carry neither query, fragment nor credentials');
    }
    if (!WALLET_KEY_ID_PATTERN.test(options.keyId)) {
      throw new WalletClientConfigError('wallet client: malformed key id');
    }
    if (options.secret.byteLength < WALLET_SIGNATURE_MIN_SECRET_BYTES) {
      throw new WalletClientConfigError('wallet client: the secret must be at least 32 bytes long');
    }
    const timeoutsMs = {
      sessionValidate: options.timeoutsMs?.sessionValidate ?? WALLET_CALLS.sessionValidate.timeoutMs,
      balance: options.timeoutsMs?.balance ?? WALLET_CALLS.balance.timeoutMs,
      debit: options.timeoutsMs?.debit ?? WALLET_CALLS.debit.timeoutMs,
      credit: options.timeoutsMs?.credit ?? WALLET_CALLS.credit.timeoutMs,
      rollback: options.timeoutsMs?.rollback ?? WALLET_CALLS.rollback.timeoutMs,
    };
    for (const [name, timeoutMs] of Object.entries(timeoutsMs)) {
      if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
        throw new WalletClientConfigError(`wallet client: timeout of ${name} must be a positive integer of milliseconds`);
      }
    }

    this.#origin = url;
    this.#basePath = url.pathname.replace(/\/+$/, '');
    this.#keyId = options.keyId;
    // A private copy: the caller may wipe or reuse its buffer.
    this.#secret = Uint8Array.from(options.secret);
    this.#observer = options.observer;
    this.#timeoutsMs = timeoutsMs;
    this.#nowMs = options.nowMs ?? systemNowMs;
    this.#generateNonce = options.generateNonce ?? generateWalletNonce;
    const agentOptions = { keepAlive: true, maxSockets: options.maxSockets ?? DEFAULT_MAX_SOCKETS };
    this.#agent = url.protocol === 'https:' ? new HttpsAgent(agentOptions) : new HttpAgent(agentOptions);
    this.#request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  }

  /** Closes the idle connections. Calls in flight end normally. */
  close(): void {
    this.#agent.destroy();
  }

  /**
   * One call: `request` is already valid for its contract (the caller checked it), `path` is
   * relative to the base URL, `txId` names a money call in the report, `readResponse` turns the
   * status and the body into the outcome (`readWalletResponse` of the contract version).
   */
  async call<TResponse extends { readonly outcome: 'OK' | 'REFUSED' }>(
    name: WalletCallName,
    request: Readonly<Record<string, unknown>>,
    path: string,
    txId: string | null,
    readResponse: (httpStatus: number, bodyText: string) => WalletResponseReading<TResponse>,
  ): Promise<WalletCallResult<TResponse>> {
    return this.#call(name, request, path, txId, readResponse);
  }

  async #call<TResponse extends { readonly outcome: 'OK' | 'REFUSED' }>(
    name: WalletCallName,
    request: Readonly<Record<string, unknown>>,
    path: string,
    txId: string | null,
    readResponse: (httpStatus: number, bodyText: string) => WalletResponseReading<TResponse>,
  ): Promise<WalletCallResult<TResponse>> {
    const method = WALLET_CALLS[name].method;
    const requestTarget = `${this.#basePath}${path}`;
    const body = method === 'POST' ? new TextEncoder().encode(JSON.stringify(request)) : EMPTY_BODY;
    const signature = signWalletRequest({
      keyId: this.#keyId,
      secret: this.#secret,
      timestampMs: this.#nowMs(),
      nonce: this.#generateNonce(),
      method,
      requestTarget,
      body,
    });
    const headers: Record<string, string> = { ...signature, accept: 'application/json' };
    if (method === 'POST') {
      headers['content-type'] = WALLET_CONTENT_TYPE;
      headers['content-length'] = String(body.byteLength);
    }

    const startedAt = performance.now();
    const exchange = await this.#exchange(method, requestTarget, headers, body, this.#timeoutsMs[name]);
    const durationMs = performance.now() - startedAt;

    const reading: WalletResponseReading<TResponse> =
      exchange.kind === 'RESPONSE'
        ? readResponse(exchange.status, exchange.bodyText)
        : { result: { outcome: 'UNKNOWN', reason: exchange.reason }, invalidResponseCause: null, ignoredFields: [], immediateAlert: false };

    // Every version of the contract answers OK, REFUSED, ERROR or UNKNOWN: the shape the report reads.
    const result = reading.result as WalletCallResult<{ readonly outcome: 'OK' | 'REFUSED' }>;
    const reason = result.outcome === 'UNKNOWN' ? result.reason : null;
    this.#report({
      call: name,
      txId,
      outcome: result.outcome,
      code: 'code' in result && typeof result.code === 'string' ? result.code : null,
      unknownReason: reason,
      invalidResponseCause: reading.invalidResponseCause,
      httpStatus: exchange.kind === 'RESPONSE' ? exchange.status : null,
      durationMs,
      ignoredFields: reading.ignoredFields,
      immediateAlert: reading.immediateAlert,
    });
    return reading.result;
  }

  #report(report: Parameters<WalletClientObserver['onCall']>[0]): void {
    try {
      this.#observer.onCall(report);
    } catch {
      // The outcome of a money call must reach the caller whatever the journal does: an
      // observer that throws is the observer's defect and cannot be reported through itself.
    }
  }

  /**
   * One HTTP exchange. Resolves only when the request is closed on our side: after the last
   * byte of a complete response, or after the connection was destroyed (timeout, failure).
   * Never rejects.
   */
  #exchange(method: string, requestTarget: string, headers: Readonly<Record<string, string>>, body: Uint8Array, timeoutMs: number): Promise<Exchange> {
    return new Promise((resolve) => {
      let outcome: Exchange | undefined;
      const settle = (candidate: Exchange): void => {
        // The first verdict stands: a late error after a timeout does not rewrite it.
        outcome ??= candidate;
      };

      const request = this.#request(
        {
          protocol: this.#origin.protocol,
          hostname: this.#origin.hostname,
          port: this.#origin.port === '' ? undefined : Number(this.#origin.port),
          method,
          path: requestTarget,
          headers,
          agent: this.#agent,
        },
        (response) => {
          const chunks: Buffer[] = [];
          let size = 0;
          response.on('data', (chunk: Buffer) => {
            size += chunk.byteLength;
            if (size > WALLET_RESPONSE_MAX_BYTES) {
              // Cut on purpose: a truncated body is not JSON, hence unreadable, never a success.
              settle({ kind: 'RESPONSE', status: response.statusCode ?? 0, bodyText: Buffer.concat(chunks).toString('utf8') });
              request.destroy();
              return;
            }
            chunks.push(chunk);
          });
          response.on('end', () => {
            if (response.complete) {
              settle({ kind: 'RESPONSE', status: response.statusCode ?? 0, bodyText: Buffer.concat(chunks).toString('utf8') });
            }
          });
          response.on('error', () => {
            settle({ kind: 'FAILED', reason: 'NETWORK_ERROR' });
          });
        },
      );

      const timer = setTimeout(() => {
        settle({ kind: 'FAILED', reason: 'TIMEOUT' });
        request.destroy();
      }, timeoutMs);

      request.on('error', () => {
        settle({ kind: 'FAILED', reason: 'NETWORK_ERROR' });
      });
      request.on('close', () => {
        clearTimeout(timer);
        // Closed without a verdict: the response was cut before its end.
        resolve(outcome ?? { kind: 'FAILED', reason: 'NETWORK_ERROR' });
      });
      request.end(body);
    });
  }
}

/** Signed HTTP client of contract 1.0 (one operator: the code written before J6). */
export class HttpWalletClient implements WalletClient {
  readonly #transport: WalletHttpTransport;

  constructor(options: HttpWalletClientOptions) {
    this.#transport = new WalletHttpTransport(options);
  }

  async validateSession(request: SessionValidateRequest): Promise<WalletCallResult<SessionValidateResponse>> {
    const valid = checkedWalletRequest('sessionValidate', WALLET_CALLS.sessionValidate.requestSchema, request);
    return this.#send('sessionValidate', valid, WALLET_CALLS.sessionValidate.path, null);
  }

  async getBalance(request: BalanceRequest): Promise<WalletCallResult<BalanceResponse>> {
    const valid = checkedWalletRequest('balance', WALLET_CALLS.balance.requestSchema, request);
    return this.#send('balance', valid, buildBalancePath(valid.playerId), null);
  }

  async debit(request: DebitRequest): Promise<WalletCallResult<DebitResponse>> {
    const valid = checkedWalletRequest('debit', WALLET_CALLS.debit.requestSchema, request);
    return this.#send('debit', valid, WALLET_CALLS.debit.path, valid.txId);
  }

  async credit(request: CreditRequest): Promise<WalletCallResult<CreditResponse>> {
    const valid = checkedWalletRequest('credit', WALLET_CALLS.credit.requestSchema, request);
    return this.#send('credit', valid, WALLET_CALLS.credit.path, valid.txId);
  }

  async rollback(request: RollbackRequest): Promise<WalletCallResult<RollbackResponse>> {
    const valid = checkedWalletRequest('rollback', WALLET_CALLS.rollback.requestSchema, request);
    return this.#send('rollback', valid, WALLET_CALLS.rollback.path, valid.txId);
  }

  /** Closes the idle connections. Calls in flight end normally. */
  close(): void {
    this.#transport.close();
  }

  #send<TName extends WalletCallName>(name: TName, request: WalletRequestOf<TName>, path: string, txId: string | null): Promise<WalletCallResult<WalletResponseOf<TName>>> {
    return this.#transport.call(name, request, path, txId, (status, body) => readWalletResponse(name, request, status, body));
  }
}

/** Validates a request against its contract; throws `WalletRequestError` (nothing is sent) when it does not match. */
export function checkedWalletRequest<const TSchema extends v.GenericSchema>(call: WalletCallName, schema: TSchema, request: unknown): v.InferOutput<TSchema> {
  const result = validate(schema, request);
  if (!result.ok) {
    throw new WalletRequestError(call, result.error);
  }
  return result.value;
}
