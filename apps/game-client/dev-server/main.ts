import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import process from 'node:process';

import { WS_CLOSE_CODES } from '@shivala/protocol';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';

import { parseClientMessage, parseServerMessage } from '../src/net/protocol.js';
import type { ServerMessage, SessionCredential } from '../src/net/protocol.js';
import { SCRIPTED_OPERATOR_IDS, ScriptedGame } from '../src/scripted/game.js';
import type { PlayChange, ScriptedOperatorId, ScriptedSession } from '../src/scripted/game.js';
import { ScriptedPlatform } from '../src/scripted/platform.js';

/**
 * Scripted development server (J4-I1): one process that stands for the simulated Bet360
 * platform (`POST /sim/session`) AND for the gateway (WebSocket, client protocol). It lets the
 * client be built and shown with nothing else running. Development only; loopback by default.
 *
 * Protocol version 8 (J6-I7): `session.open` names the operator and carries a credential.
 * The server plays for ONE simulated operator, SCRIPTED_OPERATOR (`demo-xof`, XOF, by default;
 * `demo-eur` for euros and cents). Credentials: a token of `POST /sim/session` (Jon Do), or a
 * single-use launch ticket of `POST /sim/launch` (60 s), which answers the launch URL path
 * `/?operator=<id>#ticket=<ticket>` as the real launcher does (D-111). `POST /sim/game-state`
 * `{ scope, state }` plays the back-office: pause, suspension, exclusion (D-107).
 *
 * Settings (environment): SCRIPTED_PORT (5274), SCRIPTED_HOST (127.0.0.1), SCRIPTED_OPERATOR,
 * SCRIPTED_TOKEN_LIFE_MS (300000), SCRIPTED_VOID_EVERY (0: never), SCRIPTED_BOTS (1),
 * SCRIPTED_PAST_ROUNDS (14), SCRIPTED_FORCED_CRASH_POINTS (e.g. "100,250": test scenarios,
 * those rounds do not verify), SCRIPTED_AUTH_TIMEOUT_MS (5000).
 */

const env = process.env;
const numberOf = (name: string, fallback: number): number => {
  const value = Number(env[name]);
  return env[name] !== undefined && Number.isFinite(value) ? value : fallback;
};
const port = numberOf('SCRIPTED_PORT', 5274);
const host = env['SCRIPTED_HOST'] ?? '127.0.0.1';
const authTimeoutMs = numberOf('SCRIPTED_AUTH_TIMEOUT_MS', 5_000);
const forced = (env['SCRIPTED_FORCED_CRASH_POINTS'] ?? '')
  .split(',')
  .map((text) => Number(text.trim()))
  .filter((value) => Number.isSafeInteger(value) && value >= 100);

const log = (line: string): void => {
  process.stdout.write(`[scripted] ${line}\n`);
};

const operatorText = env['SCRIPTED_OPERATOR'] ?? 'demo-xof';
if (!(SCRIPTED_OPERATOR_IDS as readonly string[]).includes(operatorText)) {
  process.stderr.write(`SCRIPTED_OPERATOR must be one of ${SCRIPTED_OPERATOR_IDS.join(', ')}\n`);
  process.exit(1);
}
const operatorId = operatorText as ScriptedOperatorId;
/** Launch tickets issued and not used yet, with their expiry (single use, 60 s, D-111). */
const tickets = new Map<string, number>();
const TICKET_LIFE_MS = 60_000;

const platform = new ScriptedPlatform(() => Date.now(), numberOf('SCRIPTED_TOKEN_LIFE_MS', 300_000));
const game = new ScriptedGame(
  { now: () => Date.now(), setTimeout: (callback, ms) => setTimeout(callback, ms), clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout) },
  {
    operatorId,
    pastRounds: numberOf('SCRIPTED_PAST_ROUNDS', 14),
    voidEvery: numberOf('SCRIPTED_VOID_EVERY', 0),
    bots: env['SCRIPTED_BOTS'] !== '0',
    forcedCrashPoints: forced,
  },
);

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => {
      body += chunk;
      if (body.length > 4_096) reject(new Error('body too large'));
    });
    request.on('end', () => resolve(body));
    request.on('error', reject);
  });
}

function answer(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    // Development convenience: lets a page served from another local port call this route.
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'POST, OPTIONS',
  });
  response.end(JSON.stringify(body));
}

const http = createServer((request, response) => {
  const path = (request.url ?? '/').split('?')[0];
  if (request.method === 'OPTIONS') return answer(response, 204, null);
  if (request.method === 'POST' && path === '/sim/session') {
    readBody(request).then(
      (text) => {
        let body: unknown;
        try {
          body = JSON.parse(text);
        } catch {
          body = null;
        }
        const result = platform.issue(body);
        answer(response, result.status, result.body);
      },
      () => answer(response, 400, { code: 'INVALID_REQUEST' }),
    );
    return;
  }
  if (request.method === 'POST' && path === '/sim/launch') {
    const ticket = randomBytes(32).toString('base64url');
    tickets.set(ticket, Date.now() + TICKET_LIFE_MS);
    return answer(response, 200, { operatorId, launchPath: `/?operator=${operatorId}#ticket=${ticket}` });
  }
  if (request.method === 'POST' && path === '/sim/game-state') {
    readBody(request).then(
      (text) => {
        let change: unknown;
        try {
          change = JSON.parse(text);
        } catch {
          change = null;
        }
        const checked = parseServerMessage({ type: 'game.state', sinceMs: Date.now(), ...(typeof change === 'object' ? change : {}) });
        if (!checked.ok || checked.value.type !== 'game.state') return answer(response, 400, { code: 'INVALID_REQUEST' });
        const { scope, state } = checked.value;
        game.setPlayState({ scope, state } as PlayChange);
        log(`game state: ${scope} ${state}`);
        answer(response, 200, game.play);
      },
      () => answer(response, 400, { code: 'INVALID_REQUEST' }),
    );
    return;
  }
  if (request.method === 'GET' && path === '/health') return answer(response, 200, { ok: true, round: game.currentRound?.roundId ?? null });
  answer(response, 404, { code: 'NOT_FOUND' });
});

const sockets = new WebSocketServer({ server: http });

function sendTo(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function refuse(socket: WebSocket): void {
  const checked = parseServerMessage({ type: 'error', code: 'UNAUTHENTICATED', requestId: null });
  if (checked.ok) sendTo(socket, checked.value);
  socket.close(WS_CLOSE_CODES.unauthenticated);
}

/** The operator and credential of a first frame (`session.open`, version 8), or `null`. */
function openingOf(text: string): { readonly operatorId: string; readonly credential: SessionCredential } | null {
  let frame: unknown;
  try {
    frame = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = parseClientMessage(frame);
  return parsed.ok && parsed.value.type === 'session.open' ? parsed.value : null;
}

/** A ticket opens one connection, once, before its expiry. */
function redeem(ticket: string): boolean {
  const expiresAtMs = tickets.get(ticket);
  tickets.delete(ticket);
  return expiresAtMs !== undefined && Date.now() < expiresAtMs;
}

sockets.on('connection', (socket) => {
  let session: ScriptedSession | null = null;
  const admit = (text: string): void => {
    const opening = openingOf(text);
    const verdict =
      opening === null || opening.operatorId !== operatorId
        ? 'UNKNOWN'
        : opening.credential.kind === 'TICKET'
          ? redeem(opening.credential.ticket)
            ? 'OK'
            : 'UNKNOWN'
          : platform.check(opening.credential.token);
    if (verdict !== 'OK') {
      log(`connection refused: credential ${verdict.toLowerCase()}`);
      refuse(socket);
      return;
    }
    session = game.connect({ send: (message) => sendTo(socket, message), close: (code) => socket.close(code) });
    log(`player of ${operatorId} connected (${opening?.credential.kind ?? '?'})`);
  };

  const authTimer = setTimeout(() => {
    if (session === null) refuse(socket);
  }, authTimeoutMs);

  socket.on('message', (data, isBinary) => {
    if (isBinary) return;
    const text = data.toString('utf8');
    if (session === null) {
      admit(text);
      return;
    }
    try {
      session.receive(text);
    } catch (error) {
      log(`defect: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
  socket.on('close', () => {
    clearTimeout(authTimer);
    session?.disconnect();
  });
  socket.on('error', () => socket.terminate());
});

http.listen(port, host, () => {
  game.start();
  log(`listening on http://${host}:${port} (POST /sim/session, /sim/launch, /sim/game-state, WebSocket /) — ${operatorId}: ${game.balance} minor units of play money`);
  log(`public salt of the test chain: ${game.publicSalt}`);
});

const shutdown = (): void => {
  game.stop();
  for (const client of sockets.clients) client.terminate();
  sockets.close();
  http.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
