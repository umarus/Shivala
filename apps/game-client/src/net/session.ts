import { PROTOCOL_VERSION, validate } from '@shivala/protocol';
import { JON_DO_DEMO_ACCOUNT, simulatedSessionResponseSchema } from '@shivala/protocol/simulated';

/**
 * THE module that knows how the client gets a session token and opens its connection:
 * the URL of the (simulated) Bet360 platform, the URL of the gateway and the way the token is
 * handed to the gateway. Everything is a `VITE_…` setting, so that aligning the client on the
 * gateway (protocol version 7, written by Yao) is a change of settings or of this file only.
 *
 * docs/INTEGRATION-SIMULEE.md §B.2: a FRESH token is asked from `POST /sim/session` before
 * EVERY connection; the client never reads the token itself, only the fields beside it.
 * The token never travels in a URL by default (DECISIONS: "jamais dans l'URL").
 */

export type TokenTransport =
  /** The token is the first message sent once the socket is open (recommended, default). */
  | 'first-message'
  /** The token is a query parameter of the gateway URL. Development fallback only. */
  | 'query'
  /** Nothing is sent: for a server that asks for no token. */
  | 'none';

export interface SessionSettings {
  /** Where the browser posts to get a token. Relative by default: the development server forwards `/sim`. */
  readonly platformUrl: string;
  /** WebSocket URL of the gateway. By default the page's own origin, path `/ws`, forwarded by the development server. */
  readonly gatewayUrl: string;
  readonly playerId: string;
  readonly tokenTransport: TokenTransport;
  /** JSON text of the first message; `$TOKEN` and `$VERSION` are replaced. */
  readonly authMessageTemplate: string;
  /** Name of the query parameter when `tokenTransport` is `query`. */
  readonly tokenQueryParam: string;
}

export const DEFAULT_AUTH_MESSAGE_TEMPLATE = '{"type":"session.open","token":"$TOKEN","protocolVersion":$VERSION}';
/** Path of the page's own origin that the development server forwards to the gateway. */
export const DEFAULT_GATEWAY_PATH = '/ws';

type Env = Readonly<Record<string, string | boolean | undefined>>;

function text(env: Env, key: string): string | null {
  const value = env[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** Reads the `VITE_…` settings. `location` gives the origin the page was loaded from. */
export function readSessionSettings(env: Env, location: { readonly protocol: string; readonly host: string }): SessionSettings {
  const transport = text(env, 'VITE_TOKEN_TRANSPORT');
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  return {
    platformUrl: text(env, 'VITE_PLATFORM_URL') ?? '/sim/session',
    gatewayUrl: text(env, 'VITE_GATEWAY_URL') ?? `${scheme}://${location.host}${DEFAULT_GATEWAY_PATH}`,
    playerId: text(env, 'VITE_PLAYER_ID') ?? JON_DO_DEMO_ACCOUNT.playerId,
    tokenTransport: transport === 'query' || transport === 'none' ? transport : 'first-message',
    authMessageTemplate: text(env, 'VITE_AUTH_MESSAGE_TEMPLATE') ?? DEFAULT_AUTH_MESSAGE_TEMPLATE,
    tokenQueryParam: text(env, 'VITE_TOKEN_QUERY_PARAM') ?? 'token',
  };
}

/** What the client keeps of a token answer. The token itself is opaque. */
export interface SessionTicket {
  readonly token: string;
  readonly sessionId: string;
  readonly playerId: string;
  readonly displayName: string;
  readonly expiresAtMs: number;
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ readonly ok: boolean; readonly status: number; json(): Promise<unknown> }>;

export class SessionError extends Error {
  constructor(readonly reason: 'NETWORK' | 'REFUSED' | 'INVALID_ANSWER', detail: string) {
    super(`session token: ${reason} (${detail})`);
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
 * Asks the platform for a fresh token: of the same Bet360 session when one is known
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

/** URL to open: the gateway's, with the token only when the transport is `query`. */
export function gatewayUrlFor(settings: SessionSettings, ticket: SessionTicket): string {
  if (settings.tokenTransport !== 'query') return settings.gatewayUrl;
  const separator = settings.gatewayUrl.includes('?') ? '&' : '?';
  return `${settings.gatewayUrl}${separator}${encodeURIComponent(settings.tokenQueryParam)}=${encodeURIComponent(ticket.token)}`;
}

/** First frame to send once the socket is open, or `null` when the transport sends none. */
export function firstFrameFor(settings: SessionSettings, ticket: SessionTicket): string | null {
  if (settings.tokenTransport !== 'first-message') return null;
  return settings.authMessageTemplate.replaceAll('$TOKEN', ticket.token).replaceAll('$VERSION', String(PROTOCOL_VERSION));
}
