import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';

import { validate } from '@shivala/protocol';
import fastify from 'fastify';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { WALLET_CALLS, WALLET_CONTENT_TYPE } from '../contract/api.js';
import type { WalletCallName } from '../contract/api.js';
import { WALLET_PROTOCOL_ERROR_HTTP_STATUS } from '../contract/codes.js';
import type { WalletProtocolErrorCode } from '../contract/codes.js';
import {
  WALLET_NONCE_RETENTION_MS,
  WALLET_SIGNATURE_MAX_SKEW_MS,
  verifyWalletSignature,
} from '../contract/signature.js';
import { DEFAULT_SIMULATED_WALLET_SETTINGS, SimulatedWalletLedger } from './ledger.js';
import type { LedgerAnswer, SimulatedWalletSettings } from './ledger.js';

/**
 * Simulated Bet360 wallet (D-011): a Fastify server that implements the contract
 * `1.0.0-draft.2` of docs/WALLET-API.md — signature check, nonce memory, strict requests,
 * idempotence by `txId`, the behaviour of D-051 with its two settings — and that tests can
 * drive into every failure the game must survive (latency, lost answer, error, held debit
 * delivered after its rollback, duplicated request, crossed answers, malformed answer).
 *
 * FOR TESTS AND DEVELOPMENT ONLY: it refuses to be created when `NODE_ENV` is `production`.
 * It holds play money in memory, and its control methods are plain function calls, never
 * HTTP routes: nothing a network peer sends can inject a fault or change a balance.
 */

/** The simulated wallet was asked to start in production. */
export class SimulatedWalletForbiddenError extends Error {
  override readonly name = 'SimulatedWalletForbiddenError';
}

/** What the wallet answers on the wire: an HTTP status and the text of the body. */
export interface SimulatedAnswer {
  readonly status: number;
  readonly body: string;
}

/**
 * A failure the tests inject.
 *
 * - `DELAY`: the request waits `delayMs` before it is processed (latency).
 * - `NO_RESPONSE`: no answer ever comes back. `effect: 'APPLIED'` processes the request first
 *   ("answer lost after the effect"); `'NOT_APPLIED'` drops it. `connection: 'CUT'` closes the
 *   socket at once, `'KEPT_OPEN'` lets the caller run into its timeout.
 * - `HTTP_ERROR`: answers `status` (5xx, 429, or a forged 4xx) with `body`, after processing
 *   the request (`'APPLIED'`) or instead of it (`'NOT_APPLIED'`).
 * - `HOLD`: the request is retained BEFORE the wallet looks at it, as if still on the network.
 *   Nothing happens until `releaseHeld`, which processes it then — after a rollback, for
 *   instance (D-057, gap EC-21).
 * - `DUPLICATE_DELIVERY`: the wallet receives the request twice (a network layer re-sent it).
 *   The first copy is processed and its answer lost; the caller gets the answer to the second
 *   copy, normally `401 REPLAYED_REQUEST` (gap EC-50).
 * - `CROSS_RESPONSES`: two requests are processed normally and each one receives the answer
 *   of the other. Arm it with `times: 2`; the first request waits for the second.
 * - `EXTRA_FIELDS`, `MISSING_FIELD`, `WRONG_TX_ID`, `RAW_BODY`: the request is processed
 *   normally and its answer is altered on the way back (D-049).
 */
export type SimulatedFault =
  | { readonly kind: 'DELAY'; readonly delayMs: number }
  | { readonly kind: 'NO_RESPONSE'; readonly effect: 'APPLIED' | 'NOT_APPLIED'; readonly connection: 'KEPT_OPEN' | 'CUT' }
  | { readonly kind: 'HTTP_ERROR'; readonly status: number; readonly effect: 'APPLIED' | 'NOT_APPLIED'; readonly body?: string }
  | { readonly kind: 'HOLD' }
  | { readonly kind: 'DUPLICATE_DELIVERY' }
  | { readonly kind: 'CROSS_RESPONSES' }
  | { readonly kind: 'EXTRA_FIELDS'; readonly fields: Readonly<Record<string, unknown>> }
  | { readonly kind: 'MISSING_FIELD'; readonly field: string }
  | { readonly kind: 'WRONG_TX_ID'; readonly txId: string }
  | { readonly kind: 'RAW_BODY'; readonly body: string };

export interface SimulatedFaultRule {
  /** Call the fault applies to; every call when omitted. */
  readonly call?: WalletCallName;
  /** Only requests whose body carries this `txId`; any request when omitted. */
  readonly txId?: string;
  /** Number of requests the rule serves before it disappears. Default 1. */
  readonly times?: number;
  readonly fault: SimulatedFault;
}

/** A request as it reached the simulated wallet, before any check. */
export interface ReceivedWalletRequest {
  /** Rank of the request since the wallet was created, from 0. */
  readonly index: number;
  readonly call: WalletCallName;
  readonly method: string;
  /** Path and query exactly as received. */
  readonly target: string;
  /** `txId` read from the body when there is one; `null` otherwise. Not validated. */
  readonly txId: string | null;
  /** Header values, lower-case names; a header received more than once is `undefined`. */
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly body: Uint8Array;
}

export interface SimulatedWalletOptions {
  /** Signing keys the wallet knows: key id -> secret. Generated by the tests, never stored. */
  readonly keys: Readonly<Record<string, Uint8Array>>;
  /** Wall clock of the wallet, Unix ms. Injected in tests. */
  readonly nowMs?: () => number;
  /** Environment checked for `NODE_ENV`; defaults to the environment of the process. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** D-051 settings; defaults: `DEFAULT_SIMULATED_WALLET_SETTINGS`. They can be changed later on `ledger.settings`. */
  readonly settings?: Readonly<Partial<SimulatedWalletSettings>>;
  /** Path prefix of the five routes (`/wallet/v1`). Default: none. */
  readonly basePath?: string;
}

export interface SimulatedWallet {
  /** Balances, sessions, D-051 settings and the list of applied movements. */
  readonly ledger: SimulatedWalletLedger;
  /** Starts listening on `127.0.0.1` (ephemeral port by default). Returns the base URL. */
  listen(port?: number): Promise<string>;
  /** Stops listening and closes every connection, held requests included. */
  close(): Promise<void>;
  injectFault(rule: SimulatedFaultRule): void;
  clearFaults(): void;
  /** Total unavailability: every connection is cut as soon as a request arrives. */
  setUnavailable(unavailable: boolean): void;
  /** Every request received so far, oldest first. */
  receivedRequests(): readonly ReceivedWalletRequest[];
  /** Requests retained by a `HOLD` fault and not released yet. */
  heldRequests(): readonly ReceivedWalletRequest[];
  /**
   * Delivers a held request now: the wallet checks and processes it as if it had just arrived.
   * Returns its answer, which is also sent to the caller if it is still connected.
   */
  releaseHeld(index: number): SimulatedAnswer;
  /**
   * Delivers again, byte for byte, a request already received (same signature, same nonce):
   * what a network layer that re-sends a request does. Returns the answer of the wallet.
   */
  replayReceived(index: number): SimulatedAnswer;
  /** Number of (key, nonce) pairs currently remembered. */
  rememberedNonces(): number;
  /** Number of TCP connections currently open on the server. */
  openConnections(): number;
}

const systemNowMs = (): number => Date.now();

const protocolError = (code: WalletProtocolErrorCode): SimulatedAnswer => ({
  status: WALLET_PROTOCOL_ERROR_HTTP_STATUS[code],
  body: JSON.stringify({ outcome: 'ERROR', code }),
});

const ok = (response: unknown): SimulatedAnswer => ({ status: 200, body: JSON.stringify(response) });

const fromLedger = (answer: LedgerAnswer<unknown>): SimulatedAnswer =>
  answer.kind === 'ANSWER' ? ok(answer.response) : protocolError('TX_ID_CONFLICT');

const parseJson = (text: string): { readonly ok: true; readonly value: unknown } | { readonly ok: false } => {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** `txId` of a body, for fault matching and for the request log only. Never trusted. */
const peekTxId = (body: Uint8Array): string | null => {
  const json = parseJson(Buffer.from(body).toString('utf8'));
  return json.ok && isRecord(json.value) && typeof json.value['txId'] === 'string' ? json.value['txId'] : null;
};

/** Rewrites the JSON object of an answer; an answer that is not a JSON object is left as is. */
const alter = (answer: SimulatedAnswer, change: (body: Record<string, unknown>) => void): SimulatedAnswer => {
  const json = parseJson(answer.body);
  if (!json.ok || !isRecord(json.value)) {
    return answer;
  }
  change(json.value);
  return { status: answer.status, body: JSON.stringify(json.value) };
};

const sleep = (delayMs: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });

export function createSimulatedWallet(options: SimulatedWalletOptions): SimulatedWallet {
  if ((options.env ?? process.env)['NODE_ENV'] === 'production') {
    throw new SimulatedWalletForbiddenError('The simulated wallet holds play money and fault injection: it never starts when NODE_ENV=production.');
  }

  const nowMs = options.nowMs ?? systemNowMs;
  const ledger = new SimulatedWalletLedger({ ...DEFAULT_SIMULATED_WALLET_SETTINGS, ...options.settings });
  const keys = new Map(Object.entries(options.keys).map(([keyId, secret]) => [keyId, Uint8Array.from(secret)]));

  /** (key id, nonce) -> instant of the first reception. Kept `WALLET_NONCE_RETENTION_MS` (gap EC-37). */
  const nonces = new Map<string, number>();
  const received: ReceivedWalletRequest[] = [];
  const held = new Map<number, { readonly request: ReceivedWalletRequest; readonly raw: FastifyReply['raw'] }>();
  const sockets = new Set<Socket>();
  let faults: { rule: SimulatedFaultRule; remaining: number }[] = [];
  let unavailable = false;
  let crossParked: { readonly answer: SimulatedAnswer; readonly resolve: (other: SimulatedAnswer) => void } | null = null;

  // --- The wallet itself: checks of WALLET-API §7.3, then the books -----------------------

  const processRequest = (request: ReceivedWalletRequest): SimulatedAnswer => {
    if (request.method === 'GET') {
      const url = new URL(request.target, 'http://simulated.invalid');
      const names = [...url.searchParams.keys()];
      const parsed = validate(WALLET_CALLS.balance.requestSchema, { playerId: url.searchParams.get('playerId') });
      if (names.length !== 1 || names[0] !== 'playerId' || !parsed.ok) {
        return protocolError('INVALID_REQUEST');
      }
      return ok(ledger.balance(parsed.value));
    }

    const contentType = request.headers['content-type'];
    const json = parseJson(Buffer.from(request.body).toString('utf8'));
    if (contentType === undefined || !contentType.toLowerCase().startsWith('application/json') || !json.ok) {
      return protocolError('INVALID_REQUEST');
    }
    switch (request.call) {
      case 'sessionValidate': {
        const parsed = validate(WALLET_CALLS.sessionValidate.requestSchema, json.value);
        return parsed.ok ? ok(ledger.validateSession(parsed.value, nowMs())) : protocolError('INVALID_REQUEST');
      }
      case 'debit': {
        const parsed = validate(WALLET_CALLS.debit.requestSchema, json.value);
        return parsed.ok ? fromLedger(ledger.debit(parsed.value)) : protocolError('INVALID_REQUEST');
      }
      case 'credit': {
        const parsed = validate(WALLET_CALLS.credit.requestSchema, json.value);
        return parsed.ok ? fromLedger(ledger.credit(parsed.value)) : protocolError('INVALID_REQUEST');
      }
      case 'rollback': {
        const parsed = validate(WALLET_CALLS.rollback.requestSchema, json.value);
        return parsed.ok ? fromLedger(ledger.rollback(parsed.value)) : protocolError('INVALID_REQUEST');
      }
      case 'balance':
        // `balance` is a GET: a POST on its path never reaches this function.
        return protocolError('INVALID_REQUEST');
      default: {
        const unreachable: never = request.call;
        throw new Error(`simulated wallet: unknown call ${String(unreachable)}`);
      }
    }
  };

  /** A request reaches the wallet: signature, timestamp, nonce, then body (WALLET-API §7.3). */
  const deliver = (request: ReceivedWalletRequest): SimulatedAnswer => {
    const now = nowMs();
    const verified = verifyWalletSignature({
      headers: request.headers,
      method: request.method,
      requestTarget: request.target,
      body: request.body,
      resolveSecret: (keyId) => keys.get(keyId) ?? null,
      nowMs: now,
      maxSkewMs: WALLET_SIGNATURE_MAX_SKEW_MS,
    });
    if (!verified.ok) {
      return protocolError(verified.error);
    }
    for (const [key, firstSeenMs] of nonces) {
      if (now - firstSeenMs >= WALLET_NONCE_RETENTION_MS) {
        nonces.delete(key);
      }
    }
    // The key id cannot contain ":" (WALLET_KEY_ID_PATTERN): the pair is unambiguous.
    const nonceKey = `${verified.value.keyId}:${verified.value.nonce}`;
    if (nonces.has(nonceKey)) {
      return protocolError('REPLAYED_REQUEST');
    }
    nonces.set(nonceKey, now);
    return processRequest(request);
  };

  // --- Fault injection ----------------------------------------------------------------------

  const takeFault = (request: ReceivedWalletRequest): SimulatedFault | null => {
    const entry = faults.find(
      ({ rule }) => (rule.call === undefined || rule.call === request.call) && (rule.txId === undefined || rule.txId === request.txId),
    );
    if (entry === undefined) {
      return null;
    }
    entry.remaining -= 1;
    faults = faults.filter((candidate) => candidate.remaining > 0);
    return entry.rule.fault;
  };

  const writeRaw = (raw: FastifyReply['raw'], answer: SimulatedAnswer): void => {
    if (raw.destroyed || raw.writableEnded || raw.socket === null || raw.socket.destroyed) {
      return;
    }
    raw.writeHead(answer.status, { 'content-type': WALLET_CONTENT_TYPE, 'content-length': Buffer.byteLength(answer.body) });
    raw.end(answer.body);
  };

  const send = (reply: FastifyReply, answer: SimulatedAnswer): FastifyReply =>
    reply.code(answer.status).header('content-type', WALLET_CONTENT_TYPE).send(answer.body);

  const capture = (call: WalletCallName, raw: IncomingMessage, body: unknown): ReceivedWalletRequest => {
    const headers: Record<string, string | undefined> = {};
    for (const [name, values] of Object.entries(raw.headersDistinct)) {
      headers[name] = values?.length === 1 ? values[0] : undefined;
    }
    const bytes = Buffer.isBuffer(body) ? Uint8Array.from(body) : new Uint8Array(0);
    const request: ReceivedWalletRequest = {
      index: received.length,
      call,
      method: raw.method ?? '',
      target: raw.url ?? '',
      txId: peekTxId(bytes),
      headers,
      body: bytes,
    };
    received.push(request);
    return request;
  };

  const handle = async (call: WalletCallName, httpRequest: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> => {
    const request = capture(call, httpRequest.raw, httpRequest.body);
    if (unavailable) {
      reply.hijack();
      httpRequest.raw.socket.destroy();
      return undefined;
    }
    const fault = takeFault(request);
    if (fault === null) {
      return send(reply, deliver(request));
    }
    switch (fault.kind) {
      case 'DELAY':
        await sleep(fault.delayMs);
        return send(reply, deliver(request));
      case 'NO_RESPONSE':
        if (fault.effect === 'APPLIED') {
          deliver(request);
        }
        reply.hijack();
        if (fault.connection === 'CUT') {
          httpRequest.raw.socket.destroy();
        }
        return undefined;
      case 'HTTP_ERROR':
        if (fault.effect === 'APPLIED') {
          deliver(request);
        }
        return send(reply, { status: fault.status, body: fault.body ?? JSON.stringify({ message: 'simulated failure' }) });
      case 'HOLD':
        reply.hijack();
        held.set(request.index, { request, raw: reply.raw });
        return undefined;
      case 'DUPLICATE_DELIVERY':
        deliver(request);
        return send(reply, deliver(request));
      case 'CROSS_RESPONSES': {
        const mine = deliver(request);
        if (crossParked === null) {
          const other = await new Promise<SimulatedAnswer>((resolve) => {
            crossParked = { answer: mine, resolve };
          });
          return send(reply, other);
        }
        const parked = crossParked;
        crossParked = null;
        parked.resolve(mine);
        return send(reply, parked.answer);
      }
      case 'EXTRA_FIELDS':
        return send(
          reply,
          alter(deliver(request), (body) => {
            Object.assign(body, fault.fields);
          }),
        );
      case 'MISSING_FIELD':
        return send(
          reply,
          alter(deliver(request), (body) => {
            delete body[fault.field];
          }),
        );
      case 'WRONG_TX_ID':
        return send(
          reply,
          alter(deliver(request), (body) => {
            body['txId'] = fault.txId;
          }),
        );
      case 'RAW_BODY':
        return send(reply, { status: deliver(request).status, body: fault.body });
      default: {
        const unreachable: never = fault;
        throw new Error(`simulated wallet: unknown fault ${JSON.stringify(unreachable)}`);
      }
    }
  };

  // --- HTTP server ---------------------------------------------------------------------------

  const app: FastifyInstance = fastify({ logger: false, forceCloseConnections: true });
  // The signature covers the exact bytes received: no parser may touch the body before it.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => {
    done(null, body);
  });
  app.server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  const prefix = (options.basePath ?? '').replace(/\/+$/, '');
  for (const [name, call] of Object.entries(WALLET_CALLS) as [WalletCallName, (typeof WALLET_CALLS)[WalletCallName]][]) {
    app.route({
      method: call.method,
      url: `${prefix}${call.path}`,
      handler: (httpRequest, reply) => handle(name, httpRequest, reply),
    });
  }

  const requestAt = (index: number): ReceivedWalletRequest => {
    const request = received[index];
    if (request === undefined) {
      throw new RangeError(`simulated wallet: no request of rank ${String(index)} was received`);
    }
    return request;
  };

  return {
    ledger,
    async listen(port = 0) {
      const address = await app.listen({ host: '127.0.0.1', port });
      return `${address}${prefix}`;
    },
    async close() {
      held.clear();
      await app.close();
    },
    injectFault(rule) {
      const times = rule.times ?? 1;
      if (!Number.isSafeInteger(times) || times < 1) {
        throw new RangeError('simulated wallet: a fault rule serves at least one request');
      }
      faults.push({ rule, remaining: times });
    },
    clearFaults() {
      faults = [];
    },
    setUnavailable(value) {
      unavailable = value;
    },
    receivedRequests: () => [...received],
    heldRequests: () => [...held.values()].map(({ request }) => request),
    releaseHeld(index) {
      const entry = held.get(index);
      if (entry === undefined) {
        throw new RangeError(`simulated wallet: request ${String(index)} is not held`);
      }
      held.delete(index);
      const answer = deliver(entry.request);
      writeRaw(entry.raw, answer);
      return answer;
    },
    replayReceived: (index) => deliver(requestAt(index)),
    rememberedNonces: () => nonces.size,
    openConnections: () => sockets.size,
  };
}
