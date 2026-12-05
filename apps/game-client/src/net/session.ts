import { OPERATOR_ID_PATTERN, validate } from '@shivala/protocol';
import { launchTicketSchema } from '@shivala/protocol/multi-operator';
import { JON_DO_DEMO_ACCOUNT, simulatedSessionResponseSchema } from '@shivala/protocol/simulated';

import { PROTOCOL_VERSION } from './protocol.js';
import type { SessionCredential, SessionOpenMessage } from './protocol.js';

/**
 * THE module that knows how the client opens its session (protocol version 8, PROTOCOL §9.1,
 * §9.2, D-111). Two ways, one `session.open`:
 *
 * - LAUNCH BY TICKET (an operator's site): the page is loaded from the launch URL
 *   `https://<jeu>/?operator=<operatorId>#ticket=<ticket>`. The client reads both once, erases
 *   the fragment from the address bar (`main.ts`), and sends `credential: { kind: 'TICKET' }`.
 *   A ticket serves ONCE: to reconnect, a NEW launch is needed (the page message by which the
 *   operator's page would hand a new ticket is not in the contract yet: the screen asks the
 *   player to relaunch the game from the operator's site).
 * - TOKEN (development, `npm run play`): no ticket in the URL. A FRESH token is asked from the
 *   simulated platform (`POST /sim/session`, docs/INTEGRATION-SIMULEE.md §B.2) before EVERY
 *   connection and sent as `credential: { kind: 'TOKEN' }`. The client never reads the token.
 *
 * The operator is the one of the URL (`?operator=`), else `VITE_OPERATOR_ID`, else
 * `DEFAULT_OPERATOR_ID`: `demo-xof`, the operator of the demonstration player Jon Do and the
 * default operator of the development gateway (`GATEWAY_DEV_DEFAULTS.defaultOperatorId`).
 * Neither the ticket nor the token is ever written in a URL of a request, a storage or a log.
 */

/** The operator of Jon Do (XOF), default operator of the development gateway (J6-Y1). */
export const DEFAULT_OPERATOR_ID = 'demo-xof';

export interface SessionSettings {
  /** Where the browser posts to get a token. Relative by default: the development server forwards `/sim`. */
  readonly platformUrl: string;
  /** WebSocket URL of the gateway. By default the page's own origin, path `/ws`, forwarded by the development server. */
  readonly gatewayUrl: string;
  readonly playerId: string;
  /** Public identifier of the operator named in `session.open`. */
  readonly operatorId: string;
}

/** What the launch URL carries: the operator (query) and the single-use ticket (fragment). */
export interface LaunchParameters {
  readonly operatorId: string | null;
  readonly ticket: string | null;
}

/** Path of the page's own origin that the development server forwards to the gateway. */
export const DEFAULT_GATEWAY_PATH = '/ws';

type Env = Readonly<Record<string, string | boolean | undefined>>;

function text(env: Env, key: string): string | null {
  const value = env[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** Reads `?operator=` and `#ticket=` of the launch URL. A malformed value is ignored. */
export function readLaunch(location: { readonly search: string; readonly hash: string }): LaunchParameters {
  const operator = new URLSearchParams(location.search).get('operator');
  const ticket = new URLSearchParams(location.hash.replace(/^#/, '')).get('ticket');
  return {
    operatorId: operator !== null && OPERATOR_ID_PATTERN.test(operator) ? operator : null,
    ticket: ticket !== null && validate(launchTicketSchema, ticket).ok ? ticket : null,
  };
}

/** The URL of the page without its fragment: what the address bar keeps once the ticket is read. */
export function withoutFragment(href: string): string {
  const index = href.indexOf('#');
  return index < 0 ? href : href.slice(0, index);
}

/** Reads the `VITE_…` settings. `location` gives the origin the page was loaded from. */
export function readSessionSettings(env: Env, location: { readonly protocol: string; readonly host: string }, launch: LaunchParameters | null = null): SessionSettings {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const configured = text(env, 'VITE_OPERATOR_ID');
  return {
    platformUrl: text(env, 'VITE_PLATFORM_URL') ?? '/sim/session',
    gatewayUrl: text(env, 'VITE_GATEWAY_URL') ?? `${scheme}://${location.host}${DEFAULT_GATEWAY_PATH}`,
    playerId: text(env, 'VITE_PLAYER_ID') ?? JON_DO_DEMO_ACCOUNT.playerId,
    operatorId: launch?.operatorId ?? (configured !== null && OPERATOR_ID_PATTERN.test(configured) ? configured : DEFAULT_OPERATOR_ID),
  };
}

/** What the client keeps of a token answer of the simulated platform. The token itself is opaque. */
export interface SessionTicket {
  readonly token: string;
  readonly sessionId: string;
  readonly playerId: string;
  readonly displayName: string;
  readonly expiresAtMs: number;
}

/** The credential of ONE connection, with what the client may show of it. */
export interface SessionGrant {
  readonly credential: SessionCredential;
  /** The operator's session to renew at the next connection, when known (token path). */
  readonly sessionId: string | null;
  /** The pseudo of the player, when the credential came with it (token path); `null` with a ticket. */
  readonly displayName: string | null;
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ readonly ok: boolean; readonly status: number; json(): Promise<unknown> }>;

export class SessionError extends Error {
  constructor(
    /** `RELAUNCH`: the launch ticket was used; only a new launch from the operator's site opens a session. */
    readonly reason: 'NETWORK' | 'REFUSED' | 'INVALID_ANSWER' | 'RELAUNCH',
    detail: string,
  ) {
    super(`session credential: ${reason} (${detail})`);
    this.name = 'SessionError';
  }
}

async function postSession(settings: SessionSettings, fetchLike: FetchLike, sessionId: string | null): Promise<{ status: number; body: unknown }> {
  try {
    const response = await fetchLike(settings.platformUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ playerId: settings.playerId, sessionId }),
    });
    const body: unknown = await response.json().catch(() => null);
    return { status: response.status, body };
  } catch (error) {
    throw new SessionError('NETWORK', error instanceof Error ? error.name : 'unknown');
  }
}

/**
 * Asks the platform for a fresh token: of the same session when one is known
 * (`previousSessionId`), of a new one otherwise or when the platform no longer knows it.
 */
export async function requestSessionTicket(
  settings: SessionSettings,
  fetchLike: FetchLike,
  previousSessionId: string | null,
): Promise<SessionTicket> {
  let answer = await postSession(settings, fetchLike, previousSessionId);
  if (answer.status === 404 && previousSessionId !== null) answer = await postSession(settings, fetchLike, null);
  if (answer.status !== 200) throw new SessionError('REFUSED', `status ${answer.status}`);
  const parsed = validate(simulatedSessionResponseSchema, answer.body);
  if (!parsed.ok) throw new SessionError('INVALID_ANSWER', parsed.error.map((issue) => issue.path).join(','));
  const { token, sessionId, playerId, displayName, expiresAtMs } = parsed.value;
  return { token, sessionId, playerId, displayName, expiresAtMs };
}

/**
 * The credential of each connection: the launch ticket for the FIRST one when the page was
 * launched with one (never again: it is forgotten once handed out), a fresh token otherwise.
 */
export class CredentialSource {
  readonly #settings: SessionSettings;
  readonly #fetch: FetchLike;
  readonly #launchedByTicket: boolean;
  #ticket: string | null;

  constructor(settings: SessionSettings, fetchLike: FetchLike, ticket: string | null) {
    this.#settings = settings;
    this.#fetch = fetchLike;
    this.#ticket = ticket;
    this.#launchedByTicket = ticket !== null;
  }

  /** `true` when the page was opened from an operator's launch URL. */
  get launchedByTicket(): boolean {
    return this.#launchedByTicket;
  }

  async next(previousSessionId: string | null): Promise<SessionGrant> {
    const ticket = this.#ticket;
    if (ticket !== null) {
      this.#ticket = null;
      return { credential: { kind: 'TICKET', ticket }, sessionId: null, displayName: null };
    }
    if (this.#launchedByTicket) throw new SessionError('RELAUNCH', 'the launch ticket was used');
    const answer = await requestSessionTicket(this.#settings, this.#fetch, previousSessionId);
    return { credential: { kind: 'TOKEN', token: answer.token }, sessionId: answer.sessionId, displayName: answer.displayName };
  }
}

/** The first frame of every connection: `session.open` of protocol version 8. */
export function sessionOpenFrame(settings: SessionSettings, grant: SessionGrant): string {
  const message: SessionOpenMessage = { type: 'session.open', protocolVersion: PROTOCOL_VERSION, operatorId: settings.operatorId, credential: grant.credential };
  return JSON.stringify(message);
}
