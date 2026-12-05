import { BACKOFFICE_ADDITION_EXAMPLES, BACKOFFICE_API_ALL, BACKOFFICE_ERROR_HTTP_STATUS, BACKOFFICE_EXAMPLES, ENROLLMENT_PENDING_TTL_MS, INVITATION_TTL_MS, changeRequestAction, mayPerform } from '@shivala/protocol/backoffice';
import type { ActionTarget, BackofficeAction, BackofficeErrorCode, BackofficeUser, UserScope } from '@shivala/protocol/backoffice';
import { TEST_OPERATOR_GAME_CONFIGS } from '@shivala/protocol';

import type { Transport, TransportRequest, TransportResponse } from './client.js';
import { DOUBLE_CODES, DOUBLE_PASSWORD, DOUBLE_PERSONAS } from './personas.js';

/**
 * DOUBLE of the back-office API (J6-I1), in the page, built from the contract: every answer is an
 * example of `BACKOFFICE_EXAMPLES` (or a copy of one for the second demonstration operator), and
 * every right is checked like the server will check it (`mayPerform` on the route's action and
 * target, a `403` outside the scope). No network call. Three scenarios, to see every state of a
 * screen: `NORMAL` (the examples), `EMPTY` (nothing happens: no round, no bet, empty lists) and
 * `FAILURE` (every route but the session answers `503`).
 *
 * It is NOT the API: no persistence, no idempotence, no audit. Since J6-Y2 it is an EXPLICIT
 * development mode (`?doublure`, `VITE_BO_API=double`, or no API answering): `src/api/mode.ts`.
 */
export const DOUBLE_SCENARIOS = ['NORMAL', 'EMPTY', 'FAILURE'] as const;
export type DoubleScenario = (typeof DOUBLE_SCENARIOS)[number];

export interface DoubleOptions {
  readonly scenario?: DoubleScenario;
  /** Delay of every answer, to see the loading states (0 in tests). */
  readonly latencyMs?: number;
}

/** One event a second, like the API (README of `services/backoffice-api`). */
export const DOUBLE_STREAM_INTERVAL_MS = 1_000;

/** Failures before the account is locked (BACKOFFICE.md §7.2). */
export const DOUBLE_LOCK_AFTER_FAILURES = 5;

const ENROLMENT = BACKOFFICE_ADDITION_EXAMPLES;
/** The one invitation the double knows (the example of the contract), and the code it accepts. */
export const DOUBLE_INVITATION_TOKEN: string = ENROLMENT.startEnrollment.body.invitationToken;
export const DOUBLE_ENROLMENT_CODE: string = ENROLMENT.confirmEnrollment.body.code;

type Json = Record<string, unknown>;
type Session = { readonly phase: 'OUT' } | { readonly phase: 'PASSWORD_OK'; readonly user: BackofficeUser } | { readonly phase: 'IN'; readonly user: BackofficeUser };

const EXAMPLE_LIVE = BACKOFFICE_EXAMPLES.live.response;
const EUR_LIVE = EXAMPLE_LIVE.operators[0] as Json & { operatorId: string };
const EUR_ID = EUR_LIVE.operatorId;
const XOF_ID = 'demo-xof';
const EUR_SHEET = BACKOFFICE_EXAMPLES.operator.response as Json & { playState: Json };

/** The second demonstration operator, `demo-xof`: the EUR example with the XOF configuration of the contract. */
const XOF_LIVE: Json = {
  ...EUR_LIVE,
  operatorId: XOF_ID,
  currency: TEST_OPERATOR_GAME_CONFIGS[XOF_ID].currency,
  playState: { ...(EUR_LIVE['playState'] as Json), operatorId: XOF_ID },
  connectedPlayers: 128,
  betCount: 37,
  staked: 412_500,
  exposure: 18_250_000,
  exposureCap: TEST_OPERATOR_GAME_CONFIGS[XOF_ID].maxRoundExposure,
  currentResult: 96_000,
  worstCaseResult: -17_741_500,
  dayGgrProvisional: 1_215_300,
  refusedCreditsDue: 0,
  walletLatencyP95Ms: 112,
};
const XOF_SHEET: Json = {
  ...EUR_SHEET,
  operatorId: XOF_ID,
  name: 'Démo XOF',
  country: 'CI',
  currency: TEST_OPERATOR_GAME_CONFIGS[XOF_ID].currency,
  timeZone: 'Africa/Abidjan',
  status: 'LIVE',
  playState: { ...EUR_SHEET.playState, operatorId: XOF_ID },
};

function idle(entry: Json): Json {
  return { ...entry, connectedPlayers: 0, betCount: 0, staked: 0, exposure: 0, currentResult: 0, worstCaseResult: 0, dayGgrProvisional: 0, creditsPending: 0, refusedCreditsDue: 0, refusedCreditsOverdue: 0, walletLatencyP95Ms: null };
}

function inScope(scope: UserScope, operatorId: string): boolean {
  return scope.kind === 'PLATFORM' || scope.operatorId === operatorId;
}

function asRecord(value: unknown): Json {
  return typeof value === 'object' && value !== null ? (value as Json) : {};
}

/** Where the right of a route is checked, as the server will (`RouteTarget` of the contract). */
function targetsOf(request: TransportRequest, user: BackofficeUser): ActionTarget[] {
  const route = BACKOFFICE_API_ALL[request.name];
  const own: ActionTarget = user.belongsTo.kind === 'PLATFORM' ? { kind: 'PLATFORM' } : { kind: 'OPERATOR', operatorId: user.belongsTo.operatorId };
  const params = asRecord(request.params);
  const query = asRecord(request.query);
  const body = asRecord(request.body);
  const operators = (ids: unknown): ActionTarget[] => (Array.isArray(ids) ? ids.map((operatorId) => ({ kind: 'OPERATOR', operatorId: String(operatorId) }) as const) : [own]);
  switch (route.target) {
    case 'PATH_OPERATOR':
      return [{ kind: 'OPERATOR', operatorId: String(params['operatorId']) }];
    case 'PATH_ROOM':
      return [{ kind: 'ROOM', roomId: String(params['roomId']) }];
    case 'PLATFORM':
      return [{ kind: 'PLATFORM' }];
    case 'QUERY_OPERATOR':
      if (typeof query['operatorId'] === 'string') return [{ kind: 'OPERATOR', operatorId: query['operatorId'] }];
      if ('operatorIds' in query) return operators(query['operatorIds']);
      return [own];
    case 'BODY': {
      if ('operatorIds' in body) return operators(body['operatorIds']);
      const scope = asRecord(body['belongsTo'] ?? asRecord(body['payload'])['scope']);
      if (scope['kind'] === 'OPERATOR') return [{ kind: 'OPERATOR', operatorId: String(scope['operatorId']) }];
      if (scope['kind'] === 'ROOM') return [{ kind: 'ROOM', roomId: String(scope['roomId']) }];
      return [own];
    }
    case 'SESSION':
      return [own];
  }
}

function actionOf(request: TransportRequest): BackofficeAction | null {
  const action = BACKOFFICE_API_ALL[request.name].action;
  if (action !== null) return action;
  const payload = asRecord(asRecord(request.body)['payload']);
  if (request.name === 'proposeChangeRequest' && typeof payload['kind'] === 'string') return changeRequestAction(payload as Parameters<typeof changeRequestAction>[0]);
  return null;
}

export interface DoubleTransport extends Transport {
  readonly scenario: DoubleScenario;
}

export function createDoubleTransport(options: DoubleOptions = {}): DoubleTransport {
  const scenario = options.scenario ?? 'NORMAL';
  const latencyMs = options.latencyMs ?? 0;
  let session: Session = { phase: 'OUT' };
  const failures = new Map<string, number>();
  const csrf = BACKOFFICE_EXAMPLES.me.response.csrf;

  const fail = (code: BackofficeErrorCode, body: unknown = null): TransportResponse => {
    const requestId = asRecord(body)['requestId'];
    return { status: BACKOFFICE_ERROR_HTTP_STATUS[code], body: { error: code, requestId: typeof requestId === 'string' ? requestId : null } };
  };
  const ok = (body: unknown): TransportResponse => ({ status: 200, body: structuredClone(body) });
  const me = (user: BackofficeUser): Json => ({ ...BACKOFFICE_EXAMPLES.me.response, user });
  const enrolment = { started: false, consumed: false, failures: 0, locked: false };
  /** `requestId`s of invitations already answered: a replay answers without the token (D-120). */
  const invitations = new Set<string>();

  function sessionRoute(request: TransportRequest): TransportResponse {
    const body = asRecord(request.body);
    switch (request.name) {
      case 'login': {
        const email = String(body['email']);
        if ((failures.get(email) ?? 0) >= DOUBLE_LOCK_AFTER_FAILURES) return fail('ACCOUNT_LOCKED');
        const user = DOUBLE_PERSONAS.find((persona) => persona.email === email);
        // A created account that never enrolled has no password of its own yet (D-120).
        if (user === undefined || !user.secondFactorEnrolled || body['password'] !== DOUBLE_PASSWORD) {
          failures.set(email, (failures.get(email) ?? 0) + 1);
          session = { phase: 'OUT' };
          return fail('UNAUTHENTICATED');
        }
        failures.delete(email);
        session = { phase: 'PASSWORD_OK', user };
        return ok(BACKOFFICE_EXAMPLES.login.response);
      }
      case 'secondFactor':
        if (session.phase !== 'PASSWORD_OK') return fail('UNAUTHENTICATED');
        if (!DOUBLE_CODES.includes(String(body['code']))) return fail('UNAUTHENTICATED');
        session = { phase: 'IN', user: session.user };
        return ok(me(session.user));
      case 'reauthenticate':
        if (session.phase !== 'IN') return fail('UNAUTHENTICATED');
        if (!DOUBLE_CODES.includes(String(body['code']))) return fail('UNAUTHENTICATED');
        return ok({ ...me(session.user), reauthenticatedUntilMs: BACKOFFICE_EXAMPLES.reauthenticate.response.reauthenticatedUntilMs });
      case 'logout':
        session = { phase: 'OUT' };
        return ok({});
      // Enrolment (D-120): no session; one invitation (the example token), five wrong codes lock it.
      case 'startEnrollment': {
        if (enrolment.locked) return fail('ACCOUNT_LOCKED');
        if (body['invitationToken'] !== DOUBLE_INVITATION_TOKEN || enrolment.consumed) return fail('UNAUTHENTICATED');
        enrolment.started = true;
        return ok({ ...ENROLMENT.startEnrollment.response, pendingExpiresAtMs: Date.now() + ENROLLMENT_PENDING_TTL_MS });
      }
      case 'confirmEnrollment': {
        if (enrolment.locked) return fail('ACCOUNT_LOCKED');
        if (body['invitationToken'] !== DOUBLE_INVITATION_TOKEN || enrolment.consumed || !enrolment.started) return fail('UNAUTHENTICATED');
        if (body['code'] !== DOUBLE_ENROLMENT_CODE) {
          enrolment.failures += 1;
          if (enrolment.failures >= DOUBLE_LOCK_AFTER_FAILURES) enrolment.locked = true;
          return fail(enrolment.locked ? 'ACCOUNT_LOCKED' : 'UNAUTHENTICATED');
        }
        enrolment.consumed = true;
        return ok(ENROLMENT.confirmEnrollment.response);
      }
      default:
        if (session.phase !== 'IN') return fail(session.phase === 'PASSWORD_OK' ? 'SECOND_FACTOR_REQUIRED' : 'UNAUTHENTICATED');
        return ok(me(session.user));
    }
  }

  function answer(request: TransportRequest, user: BackofficeUser): TransportResponse {
    const scope = user.belongsTo;
    const example = ({ ...BACKOFFICE_EXAMPLES, ...BACKOFFICE_ADDITION_EXAMPLES } as Record<string, { readonly response: unknown }>)[request.name] ?? { response: null };
    const empty = scenario === 'EMPTY';
    switch (request.name) {
      case 'live':
      case 'liveStream': {
        const wanted = asRecord(request.query)['operatorId'];
        const entries = [XOF_LIVE, EUR_LIVE]
          .filter((entry) => inScope(scope, String(entry['operatorId'])))
          .filter((entry) => typeof wanted !== 'string' || entry['operatorId'] === wanted)
          .map((entry) => (empty ? idle(entry) : entry));
        const platformTotal = scope.kind === 'PLATFORM' ? entries.reduce((sum, entry) => sum + Number(entry['connectedPlayers']), 0) : null;
        const base = empty ? BACKOFFICE_EXAMPLES.liveStream.response : EXAMPLE_LIVE;
        return ok({ ...base, operators: entries, connectedPlayersTotal: platformTotal });
      }
      case 'operators':
        return ok({ items: [XOF_SHEET, EUR_SHEET].filter((sheet) => inScope(scope, String(sheet['operatorId']))), nextCursor: null });
      case 'operator': {
        const wanted = String(asRecord(request.params)['operatorId']);
        const sheet = [XOF_SHEET, EUR_SHEET].find((candidate) => candidate['operatorId'] === wanted);
        return sheet === undefined ? fail('NOT_FOUND') : ok(sheet);
      }
      case 'issueInvitation': {
        const userId = String(asRecord(request.params)['userId']);
        const target = DOUBLE_PERSONAS.find((persona) => persona.userId === userId);
        if (target === undefined) return fail('NOT_FOUND', request.body);
        if (target.disabled || target.secondFactorEnrolled) return fail('STATE_CONFLICT', request.body);
        const requestId = String(asRecord(request.body)['requestId']);
        const replay = invitations.has(requestId);
        invitations.add(requestId);
        return ok({ userId, invitationToken: replay ? null : DOUBLE_INVITATION_TOKEN, expiresAtMs: Date.now() + INVITATION_TTL_MS });
      }
      case 'users':
        return ok({ items: DOUBLE_PERSONAS.filter((persona) => scope.kind === 'PLATFORM' || (persona.belongsTo.kind === 'OPERATOR' && persona.belongsTo.operatorId === scope.operatorId)), nextCursor: null });
      default: {
        const response = asRecord(example.response);
        if (empty && Array.isArray(response['items'])) return ok({ items: [], nextCursor: null });
        return ok(example.response);
      }
    }
  }

  async function respond(request: TransportRequest): Promise<TransportResponse> {
    const route = BACKOFFICE_API_ALL[request.name];
    if (route.target === 'SESSION' && route.action === null) return sessionRoute(request);
    if (session.phase !== 'IN') return fail(session.phase === 'PASSWORD_OK' ? 'SECOND_FACTOR_REQUIRED' : 'UNAUTHENTICATED', request.body);
    if (route.writes && request.csrf !== csrf) return fail('CSRF_REJECTED', request.body);
    const action = actionOf(request);
    if (action !== null && !targetsOf(request, session.user).every((target) => mayPerform(session.phase === 'IN' ? session.user.roles : [], action, target))) {
      return fail('FORBIDDEN', request.body);
    }
    if (scenario === 'FAILURE') return fail('SERVICE_UNAVAILABLE', request.body);
    return answer(request, session.user);
  }

  return {
    scenario,
    async send(request: TransportRequest): Promise<TransportResponse> {
      if (latencyMs > 0) await new Promise((resolve) => setTimeout(resolve, latencyMs));
      return respond(request);
    },
    /** The live stream of the double: the answer of the route every second, until an error. */
    stream(request: TransportRequest, onData: (body: unknown) => void, onError: () => void): () => void {
      let stopped = false;
      const tick = async (): Promise<void> => {
        const response = await respond(request);
        if (stopped) return;
        if (response.status !== 200) {
          stopped = true;
          clearInterval(timer);
          onError();
          return;
        }
        onData(response.body);
      };
      const timer = setInterval(() => void tick(), DOUBLE_STREAM_INTERVAL_MS);
      void tick();
      return () => {
        stopped = true;
        clearInterval(timer);
      };
    },
  };
}

/** The scenario named in the address of the page (`?doublure=vide`), for trying the screens. */
export function scenarioFromSearch(search: string): DoubleScenario {
  const value = new URLSearchParams(search).get('doublure');
  if (value === 'vide') return 'EMPTY';
  if (value === 'panne') return 'FAILURE';
  return 'NORMAL';
}

export const EUR_DEMO_OPERATOR = EUR_ID;
export const XOF_DEMO_OPERATOR = XOF_ID;
