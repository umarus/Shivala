import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  BETS_API_EXAMPLES,
  BETS_INTERNAL_API,
  INTERNAL_AUTH_HEADERS,
  INTERNAL_AUTH_KEY_ID_PATTERN,
  INTERNAL_AUTH_MAX_SKEW_MS,
  INTERNAL_AUTH_NONCE_PATTERN,
  INTERNAL_AUTH_SIGNATURE_PATTERN,
  buildInternalSigningText,
} from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { BETS_API_EXAMPLES as V2_EXAMPLES, BETS_INTERNAL_API as V2_ROUTES } from '@shivala/protocol/multi-operator';

import { HttpBetsClient, HttpLegacyBetsClient } from './bets-client.js';
import { generateInternalNonce, sha256Hex, signInternalCall } from './internal-signature.js';
import { CapturedLog } from './testing/doubles.js';

// D-093 — every call of the gateway to the internal API of the bets service is signed, to the
// letter of the contract `internal-auth.ts`. The verifying side here is written FROM THE
// CONTRACT ALONE (the seven lines, the four headers, the order of the checks), not from the
// signing code: it is what the bets service does (Mariam, J3-M1).

const KEY_ID = 'gateway-test';
const SECRET = new TextEncoder().encode('dev-only-not-a-secret:gateway-internal-test-key');

interface Received {
  readonly status: number;
  readonly cause: string | null;
  readonly target: string;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: string;
}

/** A bets service that only checks the signature (contract order), then answers what the test says. */
function startVerifyingServer(answer: { status: number; body: string }, nowMs: () => number = Date.now): Promise<{ server: Server; url: string; received: Received[] }> {
  const received: Received[] = [];
  const nonces = new Set<string>();
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const body = Buffer.concat(chunks);
      const header = (name: string): string | null => (typeof request.headers[name] === 'string' ? (request.headers[name] as string) : null);
      const keyId = header(INTERNAL_AUTH_HEADERS.keyId);
      const timestamp = header(INTERNAL_AUTH_HEADERS.timestamp);
      const nonce = header(INTERNAL_AUTH_HEADERS.nonce);
      const signature = header(INTERNAL_AUTH_HEADERS.signature);
      let cause: string | null = null;
      if (keyId === null || timestamp === null || nonce === null || signature === null || !INTERNAL_AUTH_KEY_ID_PATTERN.test(keyId) || !/^[0-9]{1,16}$/.test(timestamp) || !INTERNAL_AUTH_NONCE_PATTERN.test(nonce) || !INTERNAL_AUTH_SIGNATURE_PATTERN.test(signature) || keyId !== KEY_ID) {
        cause = 'HEADERS';
      } else {
        const text = buildInternalSigningText({ keyId, timestampMs: Number(timestamp), nonce, method: request.method ?? '', target: request.url ?? '', bodySha256Hex: sha256Hex(body) });
        const expected = createHmac('sha256', SECRET).update(text, 'utf8').digest();
        if (!timingSafeEqual(expected, Buffer.from(signature.slice(3), 'hex'))) cause = 'SIGNATURE';
        else if (Math.abs(nowMs() - Number(timestamp)) > INTERNAL_AUTH_MAX_SKEW_MS) cause = 'TIMESTAMP';
        else if (nonces.has(`${keyId}:${nonce}`)) cause = 'REPLAY';
        else nonces.add(`${keyId}:${nonce}`);
      }
      const status = cause === null ? answer.status : 401;
      received.push({ status, cause, target: request.url ?? '', headers: request.headers, body: body.toString('utf8') });
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(cause === null ? answer.body : '{"error":"UNAUTHORIZED"}');
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, received });
    });
  });
}

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.close();
    server.closeAllConnections();
  }
});

describe('signature of an internal call (D-093)', () => {
  it('the four headers of the contract, a signature that is v1= and the HMAC-SHA256 of the seven lines under the secret', () => {
    const call = { keyId: KEY_ID, secret: SECRET, method: 'POST', target: '/internal/v1/bets/place', body: new TextEncoder().encode('{"a":1}'), timestampMs: 1_796_200_000_000, nonce: 'nonce-0123456789abcdef' };
    const headers = signInternalCall(call);
    expect(Object.keys(headers).sort()).toEqual(['x-shivala-key-id', 'x-shivala-nonce', 'x-shivala-signature', 'x-shivala-timestamp']);
    const text = ['shivala-internal-v1', KEY_ID, '1796200000000', 'nonce-0123456789abcdef', 'POST', '/internal/v1/bets/place', sha256Hex(call.body)].join('\n');
    expect(headers['x-shivala-signature']).toBe(`v1=${createHmac('sha256', SECRET).update(text, 'utf8').digest('hex')}`);
    expect(headers['x-shivala-signature']).toMatch(INTERNAL_AUTH_SIGNATURE_PATTERN);
    expect(headers['x-shivala-timestamp']).toBe('1796200000000');
    // Deterministic, and bound to every part: one changed part, another signature.
    expect(signInternalCall(call)).toEqual(headers);
    for (const change of [{ method: 'PUT' }, { target: '/internal/v1/bets/cancel' }, { body: new TextEncoder().encode('{"a":2}') }, { timestampMs: 1_796_200_000_001 }, { nonce: 'nonce-0123456789abcdeg' }, { keyId: 'gateway-other' }, { secret: new TextEncoder().encode('dev-only-not-a-secret:another-internal-test-key') }]) {
      expect(signInternalCall({ ...call, ...change })['x-shivala-signature']).not.toBe(headers['x-shivala-signature']);
    }
  });

  it('refuses to sign with a secret shorter than 256 bits or a malformed part, without quoting the secret', () => {
    const call = { keyId: KEY_ID, secret: SECRET, method: 'POST', target: '/x', body: new Uint8Array(0), timestampMs: 1, nonce: generateInternalNonce() };
    expect(() => signInternalCall({ ...call, secret: new TextEncoder().encode('short-secret-value') })).toThrow(/at least 32 bytes/);
    expect(() => signInternalCall({ ...call, secret: new TextEncoder().encode('short-secret-value') })).not.toThrow(/short-secret-value/);
    expect(() => signInternalCall({ ...call, method: 'post' })).toThrow(RangeError);
    expect(() => signInternalCall({ ...call, target: 'no-slash' })).toThrow(RangeError);
    expect(() => new HttpLegacyBetsClient({ baseUrl: 'http://127.0.0.1:1', keyId: KEY_ID, secret: new Uint8Array(8), timeoutMs: 100 })).toThrow(RangeError);
    expect(generateInternalNonce()).toMatch(INTERNAL_AUTH_NONCE_PATTERN);
    expect(generateInternalNonce()).not.toBe(generateInternalNonce());
  });
});

describe('the client of the multi-operator internal API (/internal/v2/, J6-M3)', () => {
  it('every one of the six routes leaves SIGNED, to its v2 path, with the operator of the player in the body', async () => {
    const { server, url, received } = await startVerifyingServer({ status: 200, body: JSON.stringify(V2_EXAMPLES.placeBet.accepted) });
    servers.push(server);
    const client = new HttpBetsClient({ baseUrl: url, keyId: KEY_ID, secret: SECRET, timeoutMs: 2_000 });
    expect(await client.placeBet(V2_EXAMPLES.placeBet.request)).toEqual({ ok: true, value: V2_EXAMPLES.placeBet.accepted });
    await client.cancelBet(V2_EXAMPLES.cancelBet.request);
    await client.playerState(V2_EXAMPLES.playerState.request);
    await client.recentRounds(V2_EXAMPLES.recentRounds.request);
    await client.voidedRounds(V2_EXAMPLES.voidedRounds.request);
    await client.drawParameterSchedule(V2_EXAMPLES.drawParameterSchedule.request.operatorId);
    expect(received.map((call) => [call.target, call.status, call.cause])).toEqual(Object.values(V2_ROUTES).map((route) => [route.path, 200, null]));
    expect(received.map((call) => JSON.parse(call.body) as unknown)).toEqual([
      V2_EXAMPLES.placeBet.request,
      V2_EXAMPLES.cancelBet.request,
      V2_EXAMPLES.playerState.request,
      V2_EXAMPLES.recentRounds.request,
      V2_EXAMPLES.voidedRounds.request,
      V2_EXAMPLES.drawParameterSchedule.request,
    ]);
  });
});

describe('the client of the internal API of the bets service', () => {
  it('every one of the six routes leaves SIGNED and is accepted by a verifier written from the contract; an unsigned or tampered call is refused 401', async () => {
    const { server, url, received } = await startVerifyingServer({ status: 200, body: JSON.stringify(BETS_API_EXAMPLES.placeBetAccepted) });
    servers.push(server);
    const client = new HttpLegacyBetsClient({ baseUrl: url, keyId: KEY_ID, secret: SECRET, timeoutMs: 2_000 });
    expect(await client.placeBet(BETS_API_EXAMPLES.placeBetRequest)).toEqual({ ok: true, value: BETS_API_EXAMPLES.placeBetAccepted });
    // The five other routes: signed and accepted too (their answer here is not theirs: INVALID_RESPONSE, never a 401).
    await client.cancelBet(BETS_API_EXAMPLES.cancelBetRequest);
    await client.playerState('player-1001');
    await client.recentRounds(50);
    await client.voidedRounds({ limit: 50, beforeChainIndex: null });
    await client.drawParameterSchedule();
    expect(received.map((call) => [call.target, call.status, call.cause])).toEqual(Object.values(BETS_INTERNAL_API).map((route) => [route.path, 200, null]));
    expect(JSON.parse(received[0]?.body ?? '')).toEqual(BETS_API_EXAMPLES.placeBetRequest);
    expect(new Set(received.map((call) => call.headers[INTERNAL_AUTH_HEADERS.nonce])).size).toBe(6);

    // The same server refuses what is not signed, signed with another secret, or replayed.
    const unsigned = await fetch(`${url}${BETS_INTERNAL_API.placeBet.path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(BETS_API_EXAMPLES.placeBetRequest) });
    expect(unsigned.status).toBe(401);
    const stranger = new HttpLegacyBetsClient({ baseUrl: url, keyId: KEY_ID, secret: new TextEncoder().encode('dev-only-not-a-secret:not-the-secret-of-the-gateway'), timeoutMs: 2_000 });
    expect(await stranger.placeBet(BETS_API_EXAMPLES.placeBetRequest)).toEqual({ ok: false, reason: 'HTTP_ERROR' });
    const replaying = new HttpLegacyBetsClient({ baseUrl: url, keyId: KEY_ID, secret: SECRET, timeoutMs: 2_000, generateNonce: () => 'always-the-same-nonce-0' });
    expect((await replaying.placeBet(BETS_API_EXAMPLES.placeBetRequest)).ok).toBe(true);
    expect(await replaying.placeBet(BETS_API_EXAMPLES.placeBetRequest)).toEqual({ ok: false, reason: 'HTTP_ERROR' });
    const late = new HttpLegacyBetsClient({ baseUrl: url, keyId: KEY_ID, secret: SECRET, timeoutMs: 2_000, nowMs: () => Date.now() - INTERNAL_AUTH_MAX_SKEW_MS - 5_000 });
    expect(await late.placeBet(BETS_API_EXAMPLES.placeBetRequest)).toEqual({ ok: false, reason: 'HTTP_ERROR' });
    expect(received.slice(6).map((call) => call.cause)).toEqual(['HEADERS', 'SIGNATURE', null, 'REPLAY', 'TIMESTAMP']);
  });

  it('a path in the base URL prefixes the route and is part of what is signed', async () => {
    const { server, url, received } = await startVerifyingServer({ status: 200, body: JSON.stringify(BETS_API_EXAMPLES.placeBetAccepted) });
    servers.push(server);
    const client = new HttpLegacyBetsClient({ baseUrl: `${url}/bets/`, keyId: KEY_ID, secret: SECRET, timeoutMs: 2_000 });
    expect((await client.placeBet(BETS_API_EXAMPLES.placeBetRequest)).ok).toBe(true);
    expect(received.map((call) => [call.target, call.cause])).toEqual([['/bets/internal/v1/bets/place', null]]);
  });

  it('anything but a 200 valid against the contract is "outcome unknown": 503, 500, a body of another shape, no answer in time, nobody listening — and neither secret nor signature is logged', async () => {
    const log = new CapturedLog();
    const outcome = async (answer: { status: number; body: string }): Promise<unknown> => {
      const { server, url } = await startVerifyingServer(answer);
      servers.push(server);
      return new HttpLegacyBetsClient({ baseUrl: url, keyId: KEY_ID, secret: SECRET, timeoutMs: 2_000, logger: log }).placeBet(BETS_API_EXAMPLES.placeBetRequest);
    };
    expect(await outcome({ status: 503, body: '{"error":"OUTCOME_UNKNOWN"}' })).toEqual({ ok: false, reason: 'HTTP_ERROR' });
    expect(await outcome({ status: 500, body: '{"error":"INTERNAL_ERROR"}' })).toEqual({ ok: false, reason: 'HTTP_ERROR' });
    expect(await outcome({ status: 200, body: 'not json' })).toEqual({ ok: false, reason: 'INVALID_RESPONSE' });
    expect(await outcome({ status: 200, body: JSON.stringify({ ...BETS_API_EXAMPLES.placeBetAccepted, balance: -1 }) })).toEqual({ ok: false, reason: 'INVALID_RESPONSE' });
    const silent = createServer(() => undefined);
    servers.push(silent);
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const slow = new HttpLegacyBetsClient({ baseUrl: `http://127.0.0.1:${String((silent.address() as AddressInfo).port)}`, keyId: KEY_ID, secret: SECRET, timeoutMs: 80, logger: log });
    expect(await slow.placeBet(BETS_API_EXAMPLES.placeBetRequest)).toEqual({ ok: false, reason: 'TIMEOUT' });
    const nobody = new HttpLegacyBetsClient({ baseUrl: 'http://127.0.0.1:1', keyId: KEY_ID, secret: SECRET, timeoutMs: 500, logger: log });
    expect(await nobody.placeBet(BETS_API_EXAMPLES.placeBetRequest)).toEqual({ ok: false, reason: 'NETWORK_ERROR' });
    expect(log.lines.length).toBeGreaterThanOrEqual(6);
    expect(log.text()).not.toContain('v1=');
    expect(log.text()).not.toContain('dev-only-not-a-secret');
    expect(log.text()).not.toContain('"balance":-1');
  });
});
