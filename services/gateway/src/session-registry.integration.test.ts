import { randomBytes } from 'node:crypto';

import { REDIS_KEYS, WS_CLOSE_CODES, judgeHolderReread, nextSessionGeneration, sessionMayReplaceHolder, validate } from '@shivala/protocol';
import { gatewaySessionSignalSchema, sessionHolderSchema, sessionOwnerKey as roomSessionOwnerKey } from '@shivala/protocol/multi-operator';
import type { SessionHolder } from '@shivala/protocol/multi-operator';
import { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Gateway } from './gateway.js';
import { legacyBetsApi } from './bets-client.js';
import { createOperatorRegistry } from './operators.js';
import { LAUNCH_TICKET_KEY_PREFIX, createRedisGatewayPorts, createRedisTicketStore } from './redis-adapters.js';
import { SessionRegistry } from './session-registry.js';
import { CapturedLog, FakeBets, FakeWallet, JON, TEST_SETTINGS, TestClient, XOF_OPERATOR, eventually, freshToken, pause, testOperators } from './testing/doubles.js';
import { dumpRedis, requireEnv } from './testing/stack.js';

// J6-Y1: an account is (operator, player); the holder is under `sessionOwnerKey` of the
// multi-operator entry and names its operator.
const OPERATOR = XOF_OPERATOR;
const sessionOwnerKey = (playerId: string, operatorId: string = OPERATOR): string => roomSessionOwnerKey({ operatorId, playerId });

// "One account, one session" ON A REAL REDIS (D-092, D-095, D-096): the atomic script that
// accepts a connection against the functions of the contract, then two real gateways on the
// same Redis. The wallet and the bets service are doubles here; everything real together is
// `gateway.integration.test.ts`.

let redis: Redis;
let extra: Redis[];
let suffix: string;
const connect = (): Redis => {
  const connection = new Redis(requireEnv('REDIS_URL'), { maxRetriesPerRequest: 2 });
  connection.on('error', () => undefined);
  extra.push(connection);
  return connection;
};

beforeEach(async () => {
  extra = [];
  redis = connect();
  await redis.flushdb();
  suffix = randomBytes(6).toString('hex');
});

afterEach(async () => {
  await redis.flushdb();
  for (const connection of extra) connection.disconnect();
});

describe('the atomic step that accepts a connection — the Redis script against the contract', () => {
  const PLAYER = 'sim-"quoted"\\player*?[x]';

  it('writes the counter, the holder (valid against the contract, with a life) and publishes the signal that carries it — in one step', async () => {
    const channel = `shivala-test:gateway-registry:${suffix}`;
    const subscriber = connect();
    const signals: string[] = [];
    subscriber.on('message', (_channel: string, raw: string) => signals.push(raw));
    await subscriber.subscribe(channel);
    const registry = new SessionRegistry({ redis, gatewayId: 'gw-a', channel, holderLifeMs: 60_000 });
    const outcome = await registry.accept({ operatorId: OPERATOR, playerId: PLAYER, connectionId: 'c1', issuedAtMs: 1_000, openedAtMs: 2_000 });
    const expected: SessionHolder = { operatorId: OPERATOR, playerId: PLAYER, generation: 1, gatewayId: 'gw-a', connectionId: 'c1', openedAtMs: 2_000 };
    expect(outcome).toEqual({ accepted: true, session: { holder: expected, holderJson: JSON.stringify(expected) } });
    // A player identifier may hold quotes, backslashes and glob characters (D-095 b): the key is exact, the JSON too.
    const raw = await redis.get(sessionOwnerKey(PLAYER));
    expect(validate(sessionHolderSchema, JSON.parse(raw ?? 'null'))).toEqual({ ok: true, value: expected });
    expect(await redis.get(REDIS_KEYS.sessionGeneration)).toBe('1');
    const life = await redis.pttl(sessionOwnerKey(PLAYER));
    expect(life).toBeGreaterThan(55_000);
    expect(life).toBeLessThanOrEqual(60_000);
    await eventually('the signal arrived', () => signals.length === 1);
    expect(validate(gatewaySessionSignalSchema, JSON.parse(signals[0] ?? 'null'))).toEqual({ ok: true, value: { type: 'gateway.session_opened', ...expected } });
    expect(await redis.keys('*')).toHaveLength(2);
  });

  it('J6-Y1 — two players with the same identifier at two operators have two holders and do not replace each other; the same player again does', async () => {
    const registry = new SessionRegistry({ redis, gatewayId: 'gw-a', channel: `shivala-test:gateway-registry:${suffix}` });
    const xof = await registry.accept({ operatorId: 'demo-xof', playerId: '12345', connectionId: 'c1', issuedAtMs: 1_000, openedAtMs: 2_000 });
    const eur = await registry.accept({ operatorId: 'demo-eur', playerId: '12345', connectionId: 'c2', issuedAtMs: 1_000, openedAtMs: 2_000 });
    if (!xof.accepted || !eur.accepted) throw new Error('accepted expected');
    expect((await redis.keys('shivala:session:player:*')).sort()).toEqual([sessionOwnerKey('12345', 'demo-eur'), sessionOwnerKey('12345', 'demo-xof')]);
    expect(await registry.reread(xof.session)).toBe('KEEP');
    expect(await registry.reread(eur.session)).toBe('KEEP');
    const xofAgain = await registry.accept({ operatorId: 'demo-xof', playerId: '12345', connectionId: 'c3', issuedAtMs: 3_000, openedAtMs: 4_000 });
    if (!xofAgain.accepted) throw new Error('accepted expected');
    expect(await registry.reread(xof.session)).toBe('EVICT');
    expect(await registry.reread(eur.session)).toBe('KEEP');
    expect(JSON.parse((await redis.get(sessionOwnerKey('12345', 'demo-xof'))) ?? 'null')).toMatchObject({ operatorId: 'demo-xof', playerId: '12345', connectionId: 'c3' });
  });

  it('J6-Y1 — the launch tickets: the digest as the key with a life of 60 s, GETDEL at the first use, nothing at the second', async () => {
    const store = createRedisTicketStore(redis);
    const digest = 'a'.repeat(64);
    await store.put(digest, '{"operatorId":"demo-xof"}', 60_000);
    expect(await redis.keys('*')).toEqual([`${LAUNCH_TICKET_KEY_PREFIX}${digest}`]);
    expect(await redis.pttl(`${LAUNCH_TICKET_KEY_PREFIX}${digest}`)).toBeGreaterThan(55_000);
    await expect(store.put(digest, '{}', 60_000)).rejects.toThrow();
    expect(await store.take(digest)).toBe('{"operatorId":"demo-xof"}');
    expect(await store.take(digest)).toBeNull();
    expect(await redis.keys('*')).toEqual([]);
    expect(() => store.take('not-a-digest')).toThrow(RangeError);
  });

  it('agrees with sessionMayReplaceHolder and nextSessionGeneration on every case: counter absent, behind, level with or ahead of the holder; token issued before, at, or after the session was opened', async () => {
    const registry = new SessionRegistry({ redis, gatewayId: 'gw-a', channel: `shivala-test:gateway-registry:${suffix}` });
    const key = sessionOwnerKey(JON);
    let cases = 0;
    for (const counter of [null, 1, 7, 4_999, 5_000, 5_001, 9_007_199_254_740_000]) {
      for (const holderGeneration of [null, 1, 5_000]) {
        for (const issuedDelta of [-1, 0, 1]) {
          await redis.flushdb();
          if (counter !== null) await redis.set(REDIS_KEYS.sessionGeneration, String(counter));
          const holder: SessionHolder | null = holderGeneration === null ? null : { operatorId: OPERATOR, playerId: JON, generation: holderGeneration, gatewayId: 'gw-old', connectionId: 'c-old', openedAtMs: 1_000_000 };
          if (holder !== null) await redis.set(key, JSON.stringify(holder));
          const issuedAtMs = 1_000_000 + issuedDelta;
          const outcome = await registry.accept({ operatorId: OPERATOR, playerId: JON, connectionId: 'c-new', issuedAtMs, openedAtMs: 1_000_500 });
          const label = `counter ${String(counter)}, holder ${String(holderGeneration)}, token issued ${String(issuedDelta)} ms from the opening`;
          cases += 1;
          if (!sessionMayReplaceHolder({ playerId: JON, issuedAtMs }, holder)) {
            // Refused: NOTHING is written — not the counter, not the holder.
            expect(outcome, label).toEqual({ accepted: false });
            expect(await redis.get(REDIS_KEYS.sessionGeneration), label).toBe(counter === null ? null : String(counter));
            expect(await redis.get(key), label).toBe(JSON.stringify(holder));
            continue;
          }
          const generation = nextSessionGeneration((counter ?? 0) + 1, holderGeneration);
          expect(outcome, label).toMatchObject({ accepted: true, session: { holder: { generation, connectionId: 'c-new' } } });
          expect(await redis.get(REDIS_KEYS.sessionGeneration), label).toBe(String(generation));
          if (holder !== null) expect(generation, label).toBeGreaterThan(holder.generation);
        }
      }
    }
    expect(cases).toBe(63);
  });

  it('re-read (rule 3, D-095) and release (rule 4) on the real keys: renew, rewrite only if absent, evict on any other holder, delete only its own', async () => {
    const options = { redis, channel: `shivala-test:gateway-registry:${suffix}`, holderLifeMs: 30_000 };
    const a = new SessionRegistry({ ...options, gatewayId: 'gw-a' });
    const b = new SessionRegistry({ ...options, gatewayId: 'gw-b' });
    const key = sessionOwnerKey(JON);
    const first = await a.accept({ operatorId: OPERATOR, playerId: JON, connectionId: 'c1', issuedAtMs: 10, openedAtMs: 20 });
    if (!first.accepted) throw new Error('accepted expected');
    // RENEW: the life is extended.
    await redis.pexpire(key, 1_000);
    expect(await a.reread(first.session)).toBe('KEEP');
    expect(await redis.pttl(key)).toBeGreaterThan(25_000);
    // REWRITE: the holder expired; it comes back with the SAME generation.
    await redis.del(key);
    expect(await a.reread(first.session)).toBe('KEEP');
    expect(await redis.get(key)).toBe(first.session.holderJson);
    // EVICT: another connection of the account, higher generation.
    const second = await b.accept({ operatorId: OPERATOR, playerId: JON, connectionId: 'c2', issuedAtMs: 30, openedAtMs: 40 });
    if (!second.accepted) throw new Error('accepted expected');
    expect(await a.reread(first.session)).toBe('EVICT');
    expect(await b.reread(second.session)).toBe('KEEP');
    // Rule 4: the evicted connection closes and does NOT delete the holder of its replacement.
    await a.release(first.session);
    expect(await redis.get(key)).toBe(second.session.holderJson);
    // EVICT_COUNTER_REGRESSED: Redis lost everything; a holder of a LOWER generation names another connection.
    await redis.flushdb();
    const third = await a.accept({ operatorId: OPERATOR, playerId: JON, connectionId: 'c3', issuedAtMs: 50, openedAtMs: 60 });
    if (!third.accepted) throw new Error('accepted expected');
    expect(third.session.holder.generation).toBe(1);
    expect(judgeHolderReread(second.session.holder, third.session.holder)).toBe('EVICT_COUNTER_REGRESSED');
    expect(await b.reread(second.session)).toBe('EVICT_COUNTER_REGRESSED');
    expect(await a.reread(third.session)).toBe('KEEP');
    await a.release(third.session);
    expect(await redis.exists(key)).toBe(0);
  });
});

describe('TWO REAL GATEWAYS on one Redis', () => {
  const gateways: Gateway[] = [];
  const clients: TestClient[] = [];

  afterEach(async () => {
    for (const client of clients.splice(0)) client.terminate();
    for (const gateway of gateways.splice(0)) await gateway.close();
  });

  async function startGateway(gatewayId: string, sessionsChannel: string, holderRecheckMs = TEST_SETTINGS.holderRecheckMs ?? 100) {
    const wallet = new FakeWallet();
    const log = new CapturedLog();
    const gateway = new Gateway({
      ...createRedisGatewayPorts({ redis: connect(), subscriber: connect(), gatewayId, channels: { broadcast: `shivala-test:gateway-sessions:broadcast:${suffix}`, roomBroadcast: `shivala-test:gateway-sessions:room:${suffix}`, sessions: sessionsChannel } }),
      bets: legacyBetsApi(new FakeBets(), { operatorId: OPERATOR, currency: 'XOF' }),
      operators: createOperatorRegistry(testOperators(wallet, []), OPERATOR),
      launcher: null,
      logger: log,
      settings: { ...TEST_SETTINGS, holderRecheckMs },
    });
    gateways.push(gateway);
    const port = await gateway.listen(0, '127.0.0.1');
    return { gateway, log, url: `ws://127.0.0.1:${String(port)}/ws` };
  }
  async function open(url: string, token: string): Promise<TestClient> {
    const client = new TestClient(url);
    clients.push(client);
    await client.opened();
    client.open(token);
    await client.next('state.sync');
    return client;
  }
  const channel = (name = 'sessions'): string => `shivala-test:gateway-sessions:${name}:${suffix}`;

  it('the second connection of an account, on the other gateway, evicts the first at once; the evicted client with its old token is refused and its replacement stays; the token is nowhere in Redis', async () => {
    const a = await startGateway('gw-a', channel());
    const b = await startGateway('gw-b', channel());
    const oldToken = freshToken({ sessionId: 'sim-session-phone' }, Date.now() - 3_000);
    const phone = await open(a.url, oldToken);
    const laptopToken = freshToken({ sessionId: 'sim-session-laptop' }, Date.now() + 2);
    const startedAt = Date.now();
    const laptop = await open(b.url, laptopToken);
    expect(await phone.closed()).toBe(WS_CLOSE_CODES.sessionReplaced);
    expect(Date.now() - startedAt).toBeLessThan(1_000);
    expect(phone.received.at(-1)).toEqual({ type: 'session.replaced', code: 'SESSION_REPLACED' });
    expect(a.log.of('session_evicted')).toEqual([expect.objectContaining({ cause: 'SIGNAL' })]);

    const phoneAgain = new TestClient(a.url);
    clients.push(phoneAgain);
    await phoneAgain.opened();
    phoneAgain.open(oldToken);
    expect(await phoneAgain.closed()).toBe(WS_CLOSE_CODES.unauthenticated);
    expect(a.log.of('session_refused')).toEqual([expect.objectContaining({ reason: 'TOKEN_OLDER_THAN_SESSION', sessionId: 'sim-session-phone' })]);
    await pause(300);
    expect(laptop.closeCode).toBeNull();
    const holder = JSON.parse((await redis.get(sessionOwnerKey(JON))) ?? 'null') as SessionHolder;
    expect(holder).toMatchObject({ playerId: JON, generation: 2, gatewayId: 'gw-b' });

    const everything = await dumpRedis(redis);
    expect(everything).toContain('gw-b');
    for (const token of [oldToken, laptopToken]) {
      const [, payload, signature] = token.split('.') as [string, string, string];
      for (const secret of [payload, signature, 'shsim1', 'sim-session-']) expect(everything.includes(secret)).toBe(false);
      expect(`${a.log.text()}\n${b.log.text()}`.includes(payload)).toBe(false);
    }
  });

  it('SIGNAL LOST — the two gateways do not hear each other (channel cut): the first connection is evicted by the re-read, in less than 6 s at the real pace of 5 s', async () => {
    const a = await startGateway('gw-a', channel('sessions-a'), 5_000);
    const b = await startGateway('gw-b', channel('sessions-b'), 5_000);
    const first = await open(a.url, freshToken({}, Date.now() - 3_000));
    const startedAt = Date.now();
    const second = await open(b.url, freshToken({}, Date.now() + 2));
    await pause(400);
    expect(first.closeCode).toBeNull();
    expect(await first.closed()).toBe(WS_CLOSE_CODES.sessionReplaced);
    expect(Date.now() - startedAt).toBeLessThan(6_000);
    expect(a.log.of('session_evicted')).toEqual([expect.objectContaining({ cause: 'EVICT' })]);
    expect(second.closeCode).toBeNull();
  }, 15_000);

  it('COUNTER LOST (D-095) — the generation key is deleted while a connection lives: a second connection of the account, then one session only, and the counter is back above the holder', async () => {
    const a = await startGateway('gw-a', channel());
    const b = await startGateway('gw-b', channel());
    await redis.set(REDIS_KEYS.sessionGeneration, '5000');
    const first = await open(a.url, freshToken({}, Date.now() - 3_000));
    expect(JSON.parse((await redis.get(sessionOwnerKey(JON))) ?? 'null')).toMatchObject({ generation: 5_001 });
    await redis.del(REDIS_KEYS.sessionGeneration);
    const startedAt = Date.now();
    const second = await open(b.url, freshToken({}, Date.now() + 2));
    expect(await first.closed()).toBe(WS_CLOSE_CODES.sessionReplaced);
    expect(Date.now() - startedAt).toBeLessThan(6_000);
    expect(JSON.parse((await redis.get(sessionOwnerKey(JON))) ?? 'null')).toMatchObject({ generation: 5_002, gatewayId: 'gw-b' });
    expect(await redis.get(REDIS_KEYS.sessionGeneration)).toBe('5002');
    await pause(300);
    expect(second.closeCode).toBeNull();
    expect(a.gateway.measures().connections + b.gateway.measures().connections).toBe(1);
  });

  it('COUNTER AND HOLDER LOST, SIGNAL LOST — Redis loses everything: whatever the two generations, exactly one of the two connections stays, and the regression is logged and counted', async () => {
    const a = await startGateway('gw-a', channel('sessions-a'));
    const b = await startGateway('gw-b', channel('sessions-b'));
    await redis.set(REDIS_KEYS.sessionGeneration, '5000');
    const first = await open(a.url, freshToken({}, Date.now() - 3_000));
    await redis.del(REDIS_KEYS.sessionGeneration, sessionOwnerKey(JON));
    const second = await open(b.url, freshToken({}, Date.now() + 2));
    await eventually('one connection only', () => a.gateway.measures().connections + b.gateway.measures().connections === 1, 6_000);
    await pause(400);
    expect([first.closeCode, second.closeCode].filter((code) => code === null)).toHaveLength(1);
    expect([first.closeCode, second.closeCode].filter((code) => code === WS_CLOSE_CODES.sessionReplaced)).toHaveLength(1);
    expect(a.gateway.measures().counterRegressions + b.gateway.measures().counterRegressions).toBe(1);
    expect([...a.log.of('session_counter_regressed'), ...b.log.of('session_counter_regressed')]).toHaveLength(1);
  }, 15_000);
});
