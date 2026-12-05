import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  INTERNAL_AUTH_KEY_ID_PATTERN,
  INTERNAL_AUTH_MAX_SKEW_MS,
  INTERNAL_AUTH_MIN_SECRET_BYTES,
  INTERNAL_AUTH_NONCE_PATTERN,
  INTERNAL_AUTH_NONCE_RETENTION_MS,
  INTERNAL_AUTH_SIGNATURE_PATTERN,
  INTERNAL_AUTH_SIGNATURE_PREFIX,
  operatorIdSchema,
  validate,
} from '@shivala/protocol';
import {
  LAUNCH_LOOPBACK_URL_PATTERN,
  LAUNCH_TICKET_PATTERN,
  LAUNCH_TICKET_TTL_MS,
  LAUNCH_URL_EMBED_ORIGIN_PARAM,
  OPERATOR_AUTH_HEADERS,
  OPERATOR_LAUNCH_API,
  buildOperatorSigningText,
  launchRequestSchema,
  launchResponseSchema,
  verifiedSessionSchema,
} from '@shivala/protocol/multi-operator';
import type { LaunchResponse, VerifiedSession } from '@shivala/protocol/multi-operator';
import * as v from 'valibot';

import type { GameStateBook } from './game-state.js';
import type { GatewayLogger } from './logger.js';
import { errorName } from './logger.js';
import type { OperatorRegistry } from './operators.js';

/**
 * THE LAUNCHER OF THE OPERATORS (D-111; J6-Y1): `POST /operator/v1/launch`, the one route of the
 * platform an operator's SERVER calls, and the single-use TICKET it hands out.
 *
 * 1. The call is signed by the operator (HMAC-SHA256 of `buildOperatorSigningText`, headers
 *    `x-operator-*`, `v1=` and 64 hexadecimal characters), checked in the order of D-093: four
 *    headers well formed and a known key; signature, in constant time; timestamp within
 *    `INTERNAL_AUTH_MAX_SKEW_MS`; nonce never seen in `INTERNAL_AUTH_NONCE_RETENTION_MS`. Any
 *    failure: 401 with no detail; the cause goes to the journal. The body is read as JSON only
 *    after. The `operatorId` of the body must be the operator of the key (401 otherwise).
 * 2. The operator is in service (`OPERATOR_NOT_LIVE` otherwise) and not suspended
 *    (`GAME_SUSPENDED`); the token is verified by THAT operator's verifier, which asks THAT
 *    operator's wallet (`session/validate`): refused -> `TOKEN_REFUSED`, blocked by the wallet ->
 *    `PLAYER_BLOCKED`, another currency than the operator's -> `CURRENCY_MISMATCH`; the player
 *    is not excluded (`PLAYER_EXCLUDED`). Wallet unreachable: 503, the operator calls again.
 * 3. A ticket: 256 random bits, base64url (43 characters), valid `LAUNCH_TICKET_TTL_MS`, USED
 *    ONCE. Only its SHA-256 is kept (`TicketStore`), with the verified session: the ticket, like
 *    the operator's token, is in no store, no log line, no URL but the launch URL, where it is
 *    put in the FRAGMENT (`#ticket=`), which a browser sends to no server.
 * 4. `redeem` (at `session.open`): the record is TAKEN (read and deleted in one step): a second
 *    presentation finds nothing. A ticket presented for another operator is refused (and spent).
 */

/** A key an operator signs its launch calls with. Never logged. */
export interface LaunchKey {
  readonly keyId: string;
  readonly operatorId: string;
  readonly secret: Uint8Array;
}

/** Where the SHA-256 of a ticket and its session wait for `session.open`. Redis in production (`redis-adapters.ts`). */
export interface TicketStore {
  /** Stores `recordJson` under the digest of a ticket, for `ttlMs`. */
  put(ticketSha256Hex: string, recordJson: string, ttlMs: number): Promise<void>;
  /** Reads and deletes in one step; `null` when absent (never issued, used, or expired). */
  take(ticketSha256Hex: string): Promise<string | null>;
}

export interface LauncherSettings {
  readonly keys: readonly LaunchKey[];
  /**
   * URL of the game page; the launch URL is this plus `?operator=<id>[&embedOrigin=<origin>]#ticket=<ticket>`.
   * `https`, or `http` on the loopback in development only (D-123; the configuration decides).
   */
  readonly gameUrl: string;
}

export const LAUNCH_BODY_MAX_BYTES = 16 * 1024;

/** Why a launch call or a ticket is refused. For the journal and the measures only. */
export type LaunchRefusalReason =
  | 'METHOD'
  | 'HEADERS'
  | 'KEY_UNKNOWN'
  | 'SIGNATURE_INVALID'
  | 'TIMESTAMP_SKEW'
  | 'NONCE_REPLAYED'
  | 'BODY_TOO_LARGE'
  | 'BODY_INVALID'
  | 'OPERATOR_OF_ANOTHER_KEY';

export type TicketRefusalReason = 'TICKET_UNKNOWN' | 'TICKET_EXPIRED' | 'TICKET_OTHER_OPERATOR';

export type TicketRedemption =
  | { readonly ok: true; readonly session: VerifiedSession; readonly issuedAtMs: number }
  | { readonly ok: false; readonly reason: TicketRefusalReason };

/** What is stored under the digest of a ticket: the verified session, never the ticket nor the operator's token. */
const ticketRecordSchema = v.strictObject({
  operatorId: operatorIdSchema,
  issuedAtMs: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
  expiresAtMs: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
  session: verifiedSessionSchema,
});

export const sha256HexOf = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** 256 random bits, base64url without padding: 43 characters (`LAUNCH_TICKET_PATTERN`). */
export function generateLaunchTicket(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * The launch URL: the game page, the operator in the query, and the origin of the operator's
 * page that frames the game when the launch request named it (`embedOrigin`, D-123: the game
 * may then ask that page for a new ticket); the ticket in the FRAGMENT, which a browser sends to
 * no server (`launchUrlKeepsTicketInFragment`).
 */
export function buildLaunchUrl(gameUrl: string, operatorId: string, ticket: string, embedOrigin?: string): string {
  const url = new URL(gameUrl);
  url.searchParams.set('operator', operatorId);
  if (embedOrigin !== undefined) url.searchParams.set(LAUNCH_URL_EMBED_ORIGIN_PARAM, embedOrigin);
  url.hash = `ticket=${ticket}`;
  return url.toString();
}

/**
 * `null` when `gameUrl` may serve as the base of launch URLs: `https`, or `http` on the loopback
 * when `allowLoopbackHttp` (development, D-123: the Vite page of the game); no query, no
 * fragment, no credentials.
 */
export function gameUrlDefect(gameUrl: string, allowLoopbackHttp = false): string | null {
  if (!URL.canParse(gameUrl)) return 'not a URL';
  const url = new URL(gameUrl);
  const loopback = url.protocol === 'http:' && LAUNCH_LOOPBACK_URL_PATTERN.test(`${url.protocol}//${url.host}`);
  if (url.protocol !== 'https:' && !(allowLoopbackHttp && loopback)) return allowLoopbackHttp ? 'not https, nor http on the loopback' : 'not https (http is admitted on the loopback in development only)';
  if (url.search !== '' || url.hash !== '' || url.username !== '' || url.password !== '') return 'has a query, a fragment or credentials';
  return null;
}

export interface LauncherDependencies {
  readonly operators: OperatorRegistry;
  readonly tickets: TicketStore;
  readonly gameState: GameStateBook;
  readonly settings: LauncherSettings;
  readonly logger: GatewayLogger;
  readonly nowMs: () => number;
  readonly generateTicket?: () => string;
}

export interface LauncherMeasures {
  readonly launched: Readonly<Record<string, number>>;
  readonly refused: Readonly<Record<string, number>>;
}

export class Launcher {
  readonly #deps: LauncherDependencies;
  readonly #keys: Map<string, LaunchKey>;
  readonly #nonces = new Map<string, number>();
  readonly #generateTicket: () => string;
  readonly #launched = new Map<string, number>();
  readonly #refused = new Map<string, number>();

  constructor(deps: LauncherDependencies) {
    // What the contract admits; refusing loopback http outside development is the configuration's (config.ts).
    const defect = gameUrlDefect(deps.settings.gameUrl, true);
    if (defect !== null) throw new RangeError(`launcher: the game URL ${defect}`);
    this.#keys = new Map();
    for (const key of deps.settings.keys) {
      if (!INTERNAL_AUTH_KEY_ID_PATTERN.test(key.keyId)) throw new RangeError('launcher: malformed key identifier');
      if (key.secret.byteLength < INTERNAL_AUTH_MIN_SECRET_BYTES) throw new RangeError(`launcher: the secret of ${key.keyId} is shorter than ${String(INTERNAL_AUTH_MIN_SECRET_BYTES)} bytes`);
      if (deps.operators.get(key.operatorId) === null) throw new RangeError(`launcher: the key ${key.keyId} names an operator this gateway does not serve`);
      if (this.#keys.has(key.keyId)) throw new RangeError(`launcher: the key ${key.keyId} is listed twice`);
      this.#keys.set(key.keyId, { ...key, secret: Uint8Array.from(key.secret) });
    }
    const secrets = [...this.#keys.values()].map((key) => Buffer.from(key.secret).toString('hex'));
    if (new Set(secrets).size !== secrets.length) throw new RangeError('launcher: two keys share a secret');
    this.#deps = deps;
    this.#generateTicket = deps.generateTicket ?? generateLaunchTicket;
  }

  measures(): LauncherMeasures {
    return { launched: Object.fromEntries(this.#launched), refused: Object.fromEntries(this.#refused) };
  }

  /** `true` when the request is for this route (whatever its method); the gateway then hands it over. */
  static handles(request: IncomingMessage): boolean {
    return request.url === OPERATOR_LAUNCH_API.launch.path;
  }

  #count(map: Map<string, number>, key: string): void {
    map.set(key, (map.get(key) ?? 0) + 1);
  }

  #deny(response: ServerResponse, status: number, reason: LaunchRefusalReason | 'SERVICE_UNAVAILABLE', operatorId: string | null): void {
    this.#count(this.#refused, reason);
    this.#deps.logger.warn('launch_denied', { reason, status, operatorId });
    const body = status === 401 ? '{}' : JSON.stringify({ error: status === 503 ? 'SERVICE_UNAVAILABLE' : status === 400 ? 'INVALID_REQUEST' : 'REFUSED' });
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(body);
  }

  #answer(response: ServerResponse, answer: LaunchResponse, operatorId: string, requestId: string, sessionId: string | null): void {
    const checked = validate(launchResponseSchema, answer);
    if (!checked.ok) {
      this.#deps.logger.error('launch_answer_invalid', { operatorId, requestId, fields: checked.error.map((issue) => issue.path).join(',') });
      response.writeHead(500, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end('{"error":"INTERNAL_ERROR"}');
      return;
    }
    if (answer.outcome === 'LAUNCHED') {
      this.#count(this.#launched, operatorId);
      this.#deps.logger.info('launch_issued', { operatorId, requestId, sessionId, ticketExpiresAtMs: answer.ticketExpiresAtMs });
    } else {
      this.#count(this.#refused, answer.code);
      this.#deps.logger.info('launch_refused', { operatorId, requestId, sessionId, code: answer.code });
    }
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(JSON.stringify(answer));
  }

  /** Answers one HTTP request of the route. Never throws. */
  async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      await this.#handle(request, response);
    } catch (error) {
      this.#deps.logger.error('launch_failed', { error: errorName(error) });
      if (!response.headersSent) this.#deny(response, 503, 'SERVICE_UNAVAILABLE', null);
    }
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method !== OPERATOR_LAUNCH_API.launch.method) {
      this.#count(this.#refused, 'METHOD');
      response.writeHead(405, { allow: OPERATOR_LAUNCH_API.launch.method, 'content-type': 'application/json' });
      response.end('{"error":"METHOD_NOT_ALLOWED"}');
      request.resume();
      return;
    }
    const header = (name: string): string | null => {
      const value = request.headers[name];
      return typeof value === 'string' ? value : null;
    };
    const keyId = header(OPERATOR_AUTH_HEADERS.keyId);
    const timestamp = header(OPERATOR_AUTH_HEADERS.timestamp);
    const nonce = header(OPERATOR_AUTH_HEADERS.nonce);
    const signature = header(OPERATOR_AUTH_HEADERS.signature);
    const body = await readBody(request, LAUNCH_BODY_MAX_BYTES);
    if (body === null) return this.#deny(response, 413, 'BODY_TOO_LARGE', null);
    if (keyId === null || timestamp === null || nonce === null || signature === null || !INTERNAL_AUTH_KEY_ID_PATTERN.test(keyId) || !/^[0-9]{1,16}$/.test(timestamp) || !INTERNAL_AUTH_NONCE_PATTERN.test(nonce) || !INTERNAL_AUTH_SIGNATURE_PATTERN.test(signature)) {
      return this.#deny(response, 401, 'HEADERS', null);
    }
    const key = this.#keys.get(keyId);
    if (key === undefined) return this.#deny(response, 401, 'KEY_UNKNOWN', null);
    const timestampMs = Number(timestamp);
    const text = buildOperatorSigningText({
      keyId,
      timestampMs,
      nonce,
      method: OPERATOR_LAUNCH_API.launch.method,
      target: OPERATOR_LAUNCH_API.launch.path,
      bodySha256Hex: createHash('sha256').update(body).digest('hex'),
    });
    const expected = createHmac('sha256', key.secret).update(text, 'utf8').digest();
    const presented = Buffer.from(signature.slice(INTERNAL_AUTH_SIGNATURE_PREFIX.length), 'hex');
    if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) return this.#deny(response, 401, 'SIGNATURE_INVALID', key.operatorId);
    const now = this.#deps.nowMs();
    if (Math.abs(now - timestampMs) > INTERNAL_AUTH_MAX_SKEW_MS) return this.#deny(response, 401, 'TIMESTAMP_SKEW', key.operatorId);
    this.#forgetNonces(now);
    const nonceKey = `${keyId}:${nonce}`;
    if (this.#nonces.has(nonceKey)) return this.#deny(response, 401, 'NONCE_REPLAYED', key.operatorId);
    this.#nonces.set(nonceKey, now + INTERNAL_AUTH_NONCE_RETENTION_MS);

    let decoded: unknown;
    try {
      decoded = JSON.parse(body.toString('utf8'));
    } catch {
      return this.#deny(response, 400, 'BODY_INVALID', key.operatorId);
    }
    const parsed = validate(launchRequestSchema, decoded);
    if (!parsed.ok) return this.#deny(response, 400, 'BODY_INVALID', key.operatorId);
    const launch = parsed.value;
    if (launch.operatorId !== key.operatorId) return this.#deny(response, 401, 'OPERATOR_OF_ANOTHER_KEY', key.operatorId);

    const refuse = (code: Extract<LaunchResponse, { outcome: 'REFUSED' }>['code'], sessionId: string | null = null): void => {
      this.#answer(response, { outcome: 'REFUSED', code }, launch.operatorId, launch.requestId, sessionId);
    };
    const operator = this.#deps.operators.get(launch.operatorId);
    if (operator === null || !operator.live) return refuse('OPERATOR_NOT_LIVE');
    if (this.#deps.gameState.operatorState(operator.operatorId) === 'SUSPENDED') return refuse('GAME_SUSPENDED');

    // The token goes to the verifier of THIS operator, which asks THIS operator's wallet.
    const admission = await operator.verifier.verify(launch.operatorPlayerToken);
    if (!admission.ok) {
      if (admission.code === 'SERVICE_UNAVAILABLE') return this.#deny(response, 503, 'SERVICE_UNAVAILABLE', operator.operatorId);
      return refuse(admission.code === 'PLAYER_BLOCKED' ? 'PLAYER_BLOCKED' : 'TOKEN_REFUSED', admission.sessionId);
    }
    const single = admission.session;
    if (single.currency !== operator.currency) return refuse('CURRENCY_MISMATCH', single.sessionId);
    if (this.#deps.gameState.isExcluded({ operatorId: operator.operatorId, playerId: single.playerId })) return refuse('PLAYER_EXCLUDED', single.sessionId);
    const session = validate(verifiedSessionSchema, { operatorId: operator.operatorId, ...single });
    if (!session.ok) return refuse('TOKEN_REFUSED', single.sessionId);

    const ticket = this.#generateTicket();
    if (!LAUNCH_TICKET_PATTERN.test(ticket)) throw new Error('launcher: a generated ticket is not of the contract form');
    const issuedAtMs = this.#deps.nowMs();
    const expiresAtMs = issuedAtMs + LAUNCH_TICKET_TTL_MS;
    const record = JSON.stringify({ operatorId: operator.operatorId, issuedAtMs, expiresAtMs, session: session.value });
    try {
      await this.#deps.tickets.put(sha256HexOf(ticket), record, LAUNCH_TICKET_TTL_MS);
    } catch (error) {
      this.#deps.logger.error('launch_ticket_store_failed', { error: errorName(error), operatorId: operator.operatorId });
      return this.#deny(response, 503, 'SERVICE_UNAVAILABLE', operator.operatorId);
    }
    this.#answer(
      response,
      { outcome: 'LAUNCHED', launchUrl: buildLaunchUrl(this.#deps.settings.gameUrl, operator.operatorId, ticket, launch.embedOrigin), currency: operator.currency, ticketExpiresAtMs: expiresAtMs },
      operator.operatorId,
      launch.requestId,
      single.sessionId,
    );
  }

  /**
   * Exchanges a ticket for its verified session, ONCE. `operatorId` is the operator the client
   * named in `session.open`. Rejects (throws) only when the store does not answer.
   */
  async redeem(ticket: string, operatorId: string): Promise<TicketRedemption> {
    const raw = await this.#deps.tickets.take(sha256HexOf(ticket));
    if (raw === null) return { ok: false, reason: 'TICKET_UNKNOWN' };
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw);
    } catch {
      return { ok: false, reason: 'TICKET_UNKNOWN' };
    }
    const record = validate(ticketRecordSchema, decoded);
    if (!record.ok || record.value.session.operatorId !== record.value.operatorId) return { ok: false, reason: 'TICKET_UNKNOWN' };
    if (this.#deps.nowMs() >= record.value.expiresAtMs) return { ok: false, reason: 'TICKET_EXPIRED' };
    if (record.value.operatorId !== operatorId) return { ok: false, reason: 'TICKET_OTHER_OPERATOR' };
    return { ok: true, session: record.value.session, issuedAtMs: record.value.issuedAtMs };
  }

  /** Nonces are kept `INTERNAL_AUTH_NONCE_RETENTION_MS`, longer than a call stays acceptable. Per process, as for the internal calls. */
  #forgetNonces(now: number): void {
    for (const [nonce, until] of this.#nonces) if (until <= now) this.#nonces.delete(nonce);
  }
}

/** The body, or `null` when it is longer than `maxBytes` (reading stops there). */
function readBody(request: IncomingMessage, maxBytes: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    request.on('data', (chunk: Buffer) => {
      if (done) return;
      size += chunk.length;
      if (size > maxBytes) {
        done = true;
        resolve(null);
        request.resume();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (!done) resolve(Buffer.concat(chunks));
    });
    request.on('error', reject);
  });
}
