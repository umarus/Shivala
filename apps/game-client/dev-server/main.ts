import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import process from 'node:process';

import { parseServerMessage, WS_CLOSE_CODES } from '@shivala/protocol';
import type { ServerMessage } from '@shivala/protocol';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';

import { ScriptedGame } from '../src/scripted/game.js';
import type { ScriptedSession } from '../src/scripted/game.js';
import { ScriptedPlatform } from '../src/scripted/platform.js';

/**
 * Scripted development server (J4-I1): one process that stands for the simulated Bet360
 * platform (`POST /sim/session`) AND for the gateway (WebSocket, client protocol). It lets the
 * client be built and shown with nothing else running. Development only; loopback by default.
 *
 * Settings (environment): SCRIPTED_PORT (5274), SCRIPTED_HOST (127.0.0.1),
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

const platform = new ScriptedPlatform(() => Date.now(), numberOf('SCRIPTED_TOKEN_LIFE_MS', 300_000));
const game = new ScriptedGame(
  { now: () => Date.now(), setTimeout: (callback, ms) => setTimeout(callback, ms), clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout) },
  {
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

/** The token of a first frame, whatever the name of the message that carries it. */
function tokenOfFirstFrame(text: string): unknown {
  try {
    const frame: unknown = JSON.parse(text);
    if (typeof frame === 'object' && frame !== null && 'token' in frame) return frame.token;
  } catch {
    // Not JSON: no token.
  }
  return null;
}

sockets.on('connection', (socket, request) => {
  let session: ScriptedSession | null = null;
  const admit = (token: unknown): void => {
    const verdict = platform.check(token);
    if (verdict !== 'OK') {
      log(`connection refused: token ${verdict.toLowerCase()}`);
      refuse(socket);
      return;
    }
    session = game.connect({ send: (message) => sendTo(socket, message), close: (code) => socket.close(code) });
    log('Jon Do connected');
  };

  // The token arrives either in the URL (`?token=`, development fallback) or as the first frame.
  const queryToken = new URL(request.url ?? '/', 'http://localhost').searchParams.get('token');
  const authTimer = setTimeout(() => {
    if (session === null) refuse(socket);
  }, authTimeoutMs);
  if (queryToken !== null) admit(queryToken);

  socket.on('message', (data, isBinary) => {
    if (isBinary) return;
    const text = data.toString('utf8');
    if (session === null) {
      admit(tokenOfFirstFrame(text));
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
  log(`listening on http://${host}:${port} (POST /sim/session, WebSocket /) — Jon Do: ${game.balance} F CFA of play money`);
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
