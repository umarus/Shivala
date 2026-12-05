import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';

import { BACKOFFICE_ACTIONS, BACKOFFICE_API, ONE_TIME_SECRET_FIELDS, mayPerform } from '@shivala/protocol/backoffice';
import type { ActionTarget, BackofficeAction, BackofficeAnyRouteName, BackofficeErrorCode, BackofficeRoute } from '@shivala/protocol/backoffice';
import { BACKOFFICE_REPLAY_TTL_MS, backofficeReplayKey } from '@shivala/protocol/multi-operator';
import * as v from 'valibot';

import { AttemptLimiter, SESSION_COOKIE, SESSION_MAX_MS, giveSecondFactor, isReauthenticated, login, logout, meOf, reauthenticate, resolveSession } from './auth.js';
import type { ResolvedSession } from './auth.js';
import type { Deps } from './context.js';
import { csrfValueOf, sameText, sha256Hex } from './crypto.js';
import { confirmEnrollment, startEnrollment } from './enrollment.js';
import { ApiError } from './errors.js';
import { EXPORT_FILE_PATH, exportFile } from './handlers/reports.js';
import { CSRF_HEADER, decodeQuery, matchRoute } from './http-codec.js';
import { errorName } from './logger.js';
import { actorOf, appendAudit, loadUser, ownTarget } from './users.js';
import type { Actor } from './users.js';

/**
 * The HTTP server of the back-office API (`/bo/v1`, D-110): its own port and host name, never
 * the gateway's. For every request, in this order: the route of the contract; the strict
 * schemas of its parameters, query and body (`400 INVALID_REQUEST`); the session and its second
 * factor (`401`); the anti-forgery header on a route that writes (`403 CSRF_REJECTED`); the
 * right of the role ON THE TARGET of the request, `mayPerform` (`403 FORBIDDEN`, never saying
 * whether the object exists elsewhere); the re-authentication an action asks for (`401
 * REAUTHENTICATION_REQUIRED`); the replay of a `requestId` (same answer, no second effect); the
 * handler; the answer checked against the contract before it leaves.
 */
export interface HandlerInput {
  readonly deps: Deps;
  readonly routeName: BackofficeAnyRouteName;
  readonly actor: Actor;
  readonly session: ResolvedSession;
  readonly params: Record<string, string>;
  readonly query: Record<string, unknown>;
  readonly body: Record<string, unknown>;
  readonly clientAddress: string | null;
}

export type Handler = (input: HandlerInput) => Promise<unknown>;
/** Routes the server answers itself: the session, the live stream, the two steps of an enrolment (no session). */
export type ServerRouteName = 'login' | 'secondFactor' | 'reauthenticate' | 'logout' | 'me' | 'liveStream' | 'startEnrollment' | 'confirmEnrollment';
/** Every route of the contract (`BACKOFFICE_API_ALL`, additions included) but those of the server. */
export type HandlerTable = Readonly<Record<Exclude<BackofficeAnyRouteName, ServerRouteName>, Handler>>;

/**
 * What the replay store keeps of an answer: the answer, with every field that carries a secret
 * ONCE set to `null` (`ONE_TIME_SECRET_FIELDS`, D-120: the invitation token is never in Redis).
 */
export function replayableAnswer(name: BackofficeAnyRouteName, answer: unknown): unknown {
  const fields = (ONE_TIME_SECRET_FIELDS as Partial<Record<BackofficeAnyRouteName, readonly string[]>>)[name];
  if (fields === undefined || typeof answer !== 'object' || answer === null) return answer;
  return { ...answer, ...Object.fromEntries(fields.map((field) => [field, null])) };
}

export interface LiveStreamSource {
  /** One `liveDashboardSchema` value for the user, filtered by its scope. */
  dashboard(input: HandlerInput): Promise<unknown>;
}

const MAX_BODY_BYTES = 64 * 1024;
const IDEMPOTENCY_TTL_MS = BACKOFFICE_REPLAY_TTL_MS;
export const LIVE_STREAM_INTERVAL_MS = 1_000;

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
  'strict-transport-security': 'max-age=31536000',
};

function cookieValue(request: IncomingMessage): string | null {
  const header = request.headers.cookie;
  if (header === undefined) return null;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) return rest.join('=');
  }
  return null;
}

const sessionCookie = (value: string): string => `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${String(SESSION_MAX_MS / 1_000)}`;
const clearedCookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

function readBody(request: IncomingMessage): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) over = true;
      else chunks.push(chunk);
    });
    request.on('end', () => resolve(over ? null : Buffer.concat(chunks)));
    request.on('error', () => resolve(null));
  });
}

/** Where the right of a route is checked (`RouteTarget` of the contract). */
export function routeTargets(route: BackofficeRoute, actor: Actor, params: Record<string, string>, query: Record<string, unknown>, body: Record<string, unknown>): ActionTarget[] {
  const own = ownTarget(actor.scope);
  const operators = (ids: unknown): ActionTarget[] => (Array.isArray(ids) ? ids.map((operatorId) => ({ kind: 'OPERATOR' as const, operatorId: String(operatorId) })) : [own]);
  switch (route.target) {
    case 'PATH_OPERATOR':
      return [{ kind: 'OPERATOR', operatorId: params['operatorId'] ?? '' }];
    case 'PATH_ROOM':
      // A READING right of an operator on a room route (`roomSettings`: `VIEW_SETTINGS`, D-117):
      // a room is never an operator target, so `mayPerform` would refuse everyone. The right is
      // checked on what the user sees (its operator, or the platform); the handler then serves
      // only a room one of its operators plays in. Contract to align (journal, request to Awa).
      if (route.action !== null && BACKOFFICE_ACTIONS[route.action].target === 'OPERATOR') return [own];
      return [{ kind: 'ROOM', roomId: params['roomId'] ?? '' }];
    case 'PLATFORM':
      return [{ kind: 'PLATFORM' }];
    case 'QUERY_OPERATOR':
      if (typeof query['operatorId'] === 'string') return [{ kind: 'OPERATOR', operatorId: query['operatorId'] }];
      if ('operatorIds' in query) return operators(query['operatorIds']);
      return [own];
    case 'BODY': {
      if ('operatorIds' in body) return operators(body['operatorIds']);
      const belongsTo = body['belongsTo'] as { kind?: string; operatorId?: string } | undefined;
      if (belongsTo?.kind === 'OPERATOR') return [{ kind: 'OPERATOR', operatorId: String(belongsTo.operatorId) }];
      if (belongsTo?.kind === 'PLATFORM') return [{ kind: 'PLATFORM' }];
      return [own];
    }
    case 'SESSION':
      return [own];
  }
}

const SENSITIVE_OBJECT: Partial<Record<BackofficeAction, string>> = { VIEW_PLAYER: 'player', READ_PLAYER_BALANCE: 'player_balance', READ_AUDIT_LOG: 'audit_log' };

export interface BackofficeServer {
  readonly server: Server;
  /** Ends the live streams (the server is closed by its owner). */
  stopStreams(): void;
}

export function createBackofficeServer(deps: Deps, handlers: HandlerTable, live: LiveStreamSource): BackofficeServer {
  const limiter = new AttemptLimiter(deps.config.authAttemptsPerWindow);
  const streams = new Set<() => void>();

  function clientAddressOf(request: IncomingMessage): string | null {
    const forwarded = deps.config.trustProxy ? request.headers['x-forwarded-for'] : undefined;
    const raw = typeof forwarded === 'string' ? (forwarded.split(',')[0] ?? '').trim() : (request.socket.remoteAddress ?? null);
    return raw === null || raw === '' ? null : raw.slice(0, 45);
  }

  function send(response: ServerResponse, status: number, body: unknown, extraHeaders: Record<string, string> = {}): void {
    if (response.headersSent) return;
    const text = JSON.stringify(body);
    response.writeHead(status, { ...SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8', 'content-length': String(Buffer.byteLength(text)), ...extraHeaders });
    response.end(text);
  }

  function sendError(response: ServerResponse, code: BackofficeErrorCode, requestId: string | null, extraHeaders: Record<string, string> = {}): void {
    send(response, new ApiError(code).status, { error: code, requestId }, extraHeaders);
  }

  async function handle(request: IncomingMessage, response: ServerResponse, known: { requestId: string | null }): Promise<void> {
    const method = request.method ?? 'GET';
    let url: URL;
    try {
      url = new URL(request.url ?? '/', 'http://backoffice.invalid');
    } catch {
      sendError(response, 'NOT_FOUND', null);
      return;
    }
    const fileMatch = method === 'GET' ? EXPORT_FILE_PATH.exec(url.pathname) : null;
    if (fileMatch !== null) {
      await serveExportFile(request, response, fileMatch[1] ?? '');
      return;
    }
    const found = matchRoute(method, url.pathname);
    if (found.kind !== 'ROUTE') {
      sendError(response, 'NOT_FOUND', null);
      return;
    }
    const { name, route } = found.match;
    const params = found.match.params ?? {};
    const clientAddress = clientAddressOf(request);

    // --- Input, against the strict schemas of the route ---
    let body: Record<string, unknown> = {};
    if (method === 'POST') {
      const contentType = request.headers['content-type'] ?? '';
      const raw = await readBody(request);
      if (!/^application\/json(;|$)/i.test(contentType) || raw === null) {
        sendError(response, 'INVALID_REQUEST', null);
        return;
      }
      try {
        body = JSON.parse(raw.length === 0 ? '{}' : raw.toString('utf8')) as Record<string, unknown>;
      } catch {
        sendError(response, 'INVALID_REQUEST', null);
        return;
      }
      const origin = request.headers.origin;
      if (origin !== undefined && !deps.config.allowedOrigins.includes(origin)) {
        sendError(response, 'CSRF_REJECTED', null);
        return;
      }
    }
    const requestId = typeof body['requestId'] === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(body['requestId']) ? body['requestId'] : null;
    known.requestId = requestId;
    const query = decodeQuery(route.query, url.searchParams) as Record<string, unknown> | null;
    const checks: [v.GenericSchema | null, unknown][] = [
      [route.params, found.match.params],
      [route.query, query],
      [route.body, method === 'POST' ? body : null],
    ];
    for (const [schema, value] of checks) {
      if (schema === null ? value !== null && !(typeof value === 'object' && Object.keys(value).length === 0) : !v.safeParse(schema, value).success) {
        sendError(response, 'INVALID_REQUEST', requestId);
        return;
      }
    }

    // --- Session routes ---
    if (name === 'login' || name === 'secondFactor' || name === 'reauthenticate' || name === 'startEnrollment' || name === 'confirmEnrollment') {
      if (clientAddress !== null && !limiter.allow(clientAddress, deps.nowMs())) {
        sendError(response, 'RATE_LIMITED', null);
        return;
      }
    }
    // --- Enrolment (D-120): no session, the invitation token in the body ---
    if (name === 'startEnrollment' || name === 'confirmEnrollment') {
      const token = String(body['invitationToken']);
      const answer = name === 'startEnrollment' ? await startEnrollment(deps, token, String(body['password'])) : await confirmEnrollment(deps, token, String(body['code']), clientAddress);
      if (!v.safeParse(route.response, answer).success) {
        deps.logger.error('answer_outside_contract', { route: name, path: '' });
        throw new ApiError('INTERNAL_ERROR');
      }
      send(response, 200, answer);
      return;
    }
    if (name === 'login') {
      const value = await login(deps, String(body['email']), String(body['password']), clientAddress);
      send(response, 200, { outcome: 'SECOND_FACTOR_REQUIRED' }, { 'set-cookie': sessionCookie(value) });
      return;
    }
    const cookie = cookieValue(request);
    const session = cookie === null ? null : await resolveSession(deps, cookie);
    if (session === null) {
      sendError(response, 'UNAUTHENTICATED', requestId, cookie === null ? {} : { 'set-cookie': clearedCookie });
      return;
    }
    if (name === 'secondFactor') {
      const value = await giveSecondFactor(deps, session, String(body['code']), clientAddress);
      const opened = await resolveSession(deps, value);
      if (opened === null) throw new Error('the new session was not found');
      send(response, 200, await meOf(deps, opened), { 'set-cookie': sessionCookie(value) });
      return;
    }
    if (!session.verified) {
      sendError(response, 'SECOND_FACTOR_REQUIRED', requestId);
      return;
    }
    const user = await deps.db.inScope(session.scope, (tx) => loadUser(tx, session.userId));
    if (user === null || user.disabled) {
      sendError(response, 'UNAUTHENTICATED', requestId, { 'set-cookie': clearedCookie });
      return;
    }
    const actor = actorOf(user);
    if (name === 'me') {
      send(response, 200, await meOf(deps, session));
      return;
    }
    if (name === 'reauthenticate') {
      await reauthenticate(deps, session, String(body['code']), clientAddress);
      const renewed = await resolveSession(deps, session.sessionValue);
      if (renewed === null) throw new ApiError('UNAUTHENTICATED');
      send(response, 200, await meOf(deps, renewed));
      return;
    }
    if (name === 'logout') {
      await logout(deps, session, actor, clientAddress);
      send(response, 200, {}, { 'set-cookie': clearedCookie });
      return;
    }

    // --- Anti-forgery, rights, re-authentication ---
    if (route.writes) {
      const header = request.headers[CSRF_HEADER];
      if (typeof header !== 'string' || !sameText(header, csrfValueOf(session.sessionValue, deps.config.sessionKey))) {
        sendError(response, 'CSRF_REJECTED', requestId);
        return;
      }
    }
    const typedQuery = query ?? {};
    if (route.action !== null) {
      const action = route.action;
      if (!routeTargets(route, actor, params, typedQuery, body).every((target) => mayPerform(actor.assignments, action, target))) {
        sendError(response, 'FORBIDDEN', requestId);
        return;
      }
      const rule = BACKOFFICE_ACTIONS[action];
      if (rule.reauthentication && rule.approvals === 1 && !isReauthenticated(deps, session)) {
        sendError(response, 'REAUTHENTICATION_REQUIRED', requestId);
        return;
      }
    }
    const input: HandlerInput = { deps, routeName: name, actor, session, params, query: typedQuery, body, clientAddress };

    if (name === 'liveStream') {
      await openLiveStream(input, request, response);
      return;
    }

    // --- Replay of a write ---
    const replayKey = route.writes && requestId !== null ? backofficeReplayKey(actor.userId, requestId) : null;
    const bodyHash = sha256Hex(`${name}\n${JSON.stringify(body)}`);
    if (replayKey !== null) {
      const existing = await deps.redis.reserveRequest(replayKey, JSON.stringify({ bodyHash, state: 'PENDING' }), IDEMPOTENCY_TTL_MS);
      if (existing !== null) {
        const record = JSON.parse(existing) as { bodyHash?: string; state?: string; answer?: unknown };
        if (record.bodyHash !== bodyHash) sendError(response, 'REQUEST_ID_CONFLICT', requestId);
        else if (record.state !== 'DONE') sendError(response, 'STATE_CONFLICT', requestId);
        else send(response, 200, record.answer);
        return;
      }
    }

    let answer: unknown;
    try {
      answer = await handlers[name as keyof HandlerTable](input);
      const checked = v.safeParse(route.response, answer);
      if (!checked.success) {
        deps.logger.error('answer_outside_contract', { route: name, path: v.getDotPath(checked.issues[0]) ?? '' });
        throw new ApiError('INTERNAL_ERROR');
      }
      if (route.action !== null && BACKOFFICE_ACTIONS[route.action].audit === 'SENSITIVE_READ') {
        const operatorId = params['operatorId'] ?? (typeof typedQuery['operatorId'] === 'string' ? typedQuery['operatorId'] : actor.scope.kind === 'OPERATOR' ? actor.scope.operatorId : null);
        await deps.db.inScope(actor.scope, (tx) =>
          appendAudit(tx, {
            event: route.action as BackofficeAction,
            actor: { userId: actor.userId, scope: actor.scope },
            operatorId,
            objectType: SENSITIVE_OBJECT[route.action as BackofficeAction] ?? 'backoffice',
            objectId: params['playerId'] ?? (typeof typedQuery['playerId'] === 'string' ? typedQuery['playerId'] : null),
            clientAddress,
          }),
        );
      }
    } catch (error) {
      if (replayKey !== null) await deps.redis.releaseRequest(replayKey);
      throw error;
    }
    if (replayKey !== null) await deps.redis.completeRequest(replayKey, JSON.stringify({ bodyHash, state: 'DONE', answer: replayableAnswer(name, answer) }), IDEMPOTENCY_TTL_MS);
    send(response, 200, answer);
  }

  /**
   * `GET /bo/v1/exports/{exportId}/file` (the `downloadPath` of a ready export, C5): a verified
   * session, the right `EXPORT_REPORTS` on what the user sees, an export of its scope whose link
   * has not expired. The bytes of the CSV, their SHA-256 in `x-content-sha256`; audited.
   */
  async function serveExportFile(request: IncomingMessage, response: ServerResponse, exportId: string): Promise<void> {
    const cookie = cookieValue(request);
    const session = cookie === null ? null : await resolveSession(deps, cookie);
    if (session === null) {
      sendError(response, 'UNAUTHENTICATED', null);
      return;
    }
    if (!session.verified) {
      sendError(response, 'SECOND_FACTOR_REQUIRED', null);
      return;
    }
    const user = await deps.db.inScope(session.scope, (tx) => loadUser(tx, session.userId));
    if (user === null || user.disabled) {
      sendError(response, 'UNAUTHENTICATED', null);
      return;
    }
    const actor = actorOf(user);
    if (!mayPerform(actor.assignments, 'EXPORT_REPORTS', ownTarget(actor.scope))) {
      sendError(response, 'FORBIDDEN', null);
      return;
    }
    const file = await exportFile({ deps, actor, clientAddress: clientAddressOf(request) }, exportId);
    if (file === null) {
      sendError(response, 'NOT_FOUND', null);
      return;
    }
    response.writeHead(200, {
      ...SECURITY_HEADERS,
      'content-type': 'text/csv; charset=utf-8',
      'content-length': String(file.content.byteLength),
      'content-disposition': `attachment; filename="${exportId}.csv"`,
      'x-content-sha256': file.sha256,
    });
    response.end(file.content);
  }

  async function openLiveStream(input: HandlerInput, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const first = await live.dashboard(input);
    response.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'text/event-stream; charset=utf-8', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    let stopped = false;
    let timer: NodeJS.Timeout | null = null;
    const stop = (): void => {
      if (stopped) return;
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      streams.delete(stop);
      response.end();
    };
    streams.add(stop);
    request.on('close', stop);
    const write = (dashboard: unknown): void => {
      if (!stopped) response.write(`event: live\ndata: ${JSON.stringify(dashboard)}\n\n`);
    };
    write(first);
    const tick = async (): Promise<void> => {
      if (stopped) return;
      try {
        // The session is checked again at every tick: a logout, an expiry or a disabled account ends the stream.
        const session = await resolveSession(input.deps, input.session.sessionValue);
        if (session === null || !session.verified) {
          stop();
          return;
        }
        const dashboard = await live.dashboard(input);
        if (v.safeParse(BACKOFFICE_API.liveStream.response, dashboard).success) write(dashboard);
      } catch (error) {
        deps.logger.warn('live_stream_tick_failed', { error: errorName(error) });
      }
      if (!stopped) timer = setTimeout(() => void tick(), LIVE_STREAM_INTERVAL_MS);
    };
    timer = setTimeout(() => void tick(), LIVE_STREAM_INTERVAL_MS);
  }

  const server = createServer((request, response) => {
    const known: { requestId: string | null } = { requestId: null };
    handle(request, response, known).catch((error: unknown) => {
      if (error instanceof ApiError) {
        sendError(response, error.code, known.requestId);
        return;
      }
      deps.logger.error('request_failed', { error: errorName(error) });
      sendError(response, 'INTERNAL_ERROR', known.requestId);
    });
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  return {
    server,
    stopStreams: () => {
      for (const stop of [...streams]) stop();
    },
  };
}
