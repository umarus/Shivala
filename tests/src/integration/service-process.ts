import { BetsService, RedisBetsBroadcaster, RedisBetsEventSink, RedisEngineEventReader, createBetsHttpServer, silentLogger } from '@shivala/bets';
import { createEngineCandidate, createEngineRuntime } from '@shivala/engine';
import { HttpWalletClient, createWalletCallRecorder } from '@shivala/wallet-connector';
import { Redis } from 'ioredis';
import pg from 'pg';

import { FAST_BETS_SETTINGS, PUBLIC_SALT, connectBenchEngineRedis, fictitiousChain, requireEnv, withPrivateBroadcast } from './bench.js';

/**
 * J2-S1 (f) — ONE real service in a process of its own, so that a test can really kill it
 * (`SIGKILL`), freeze it (`SIGSTOP`) and start another one. Started by `processes.ts`:
 *
 *   S1_ROLE=engine  the real engine (`createEngineRuntime`) on the system clock; with
 *                   S1_EPOCH=LOCK, a candidate for the active role (`createEngineCandidate`);
 *   S1_ROLE=bets    the real bets service, its Redis reader and its internal HTTP API.
 *
 * Everything comes from the environment; the process prints `READY <detail>` once it works and
 * `STOPPED <reason>` if the engine stops by itself. Nothing here is a double.
 */

const say = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

/**
 * J3-S0 — an engine that dies at a chosen point of its own start: `S1_DIE=before:N` kills the
 * process (SIGKILL to itself) when it is about to send its N-th Redis script, `after:N` the
 * instant the reply to its N-th script has arrived. Scripts are counted when they SUCCEED
 * (`EVALSHA` answered `NOSCRIPT` and sent again as `EVAL` counts once). Nothing of the engine
 * is changed: only the connection it is given.
 */
function doomed(redis: Redis, plan: string): Redis {
  const match = /^(before|after):(\d+)$/.exec(plan);
  if (match === null) {
    return redis;
  }
  const mode = match[1];
  const rank = Number(match[2]);
  let done = 0;
  const die = (): void => {
    process.kill(process.pid, 'SIGKILL');
  };
  return new Proxy(redis, {
    get(target, property) {
      if (property === 'eval' || property === 'evalsha') {
        const call = (target[property] as (...args: unknown[]) => Promise<unknown>).bind(target);
        return async (...args: unknown[]): Promise<unknown> => {
          if (mode === 'before' && done === rank - 1) {
            die();
          }
          const reply = await call(...args);
          done += 1;
          if (mode === 'after' && done === rank) {
            die();
          }
          return reply;
        };
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

async function runEngine(): Promise<void> {
  const redis = withPrivateBroadcast(doomed(await connectBenchEngineRedis(requireEnv('REDIS_URL')), process.env['S1_DIE'] ?? ''), requireEnv('S1_CHANNEL'));
  const common = {
    redis,
    seedChain: fictitiousChain(requireEnv('S1_CHAIN_LABEL'), Number(requireEnv('S1_CHAIN_LENGTH'))),
    publicSalt: PUBLIC_SALT,
    tickIntervalMs: 2,
    readBlockMs: 50,
  };
  if (requireEnv('S1_EPOCH') === 'LOCK') {
    // J3-S0: a candidate (J3-K1) — standby, then active engine when it gets the lock.
    const lockLifeMs = process.env['S1_LOCK_LIFE_MS'] ?? '';
    const candidate = createEngineCandidate({ ...common, ...(lockLifeMs === '' ? {} : { lockLifeMs: Number(lockLifeMs) }) });
    candidate.start();
    say('READY candidate');
    void candidate.active.then((runtime) => {
      if (runtime !== null) {
        say(`ACTIVE epoch=${String(candidate.engineEpoch)}`);
      }
    });
    const reason = await candidate.stopped;
    say(`STOPPED ${reason}${candidate.startupErrorCode === null ? '' : ` ${candidate.startupErrorCode}`}`);
    process.exit(3);
  }
  const runtime = await createEngineRuntime({ ...common, engineEpoch: Number(requireEnv('S1_EPOCH')) });
  await runtime.start();
  say(`READY epoch=${requireEnv('S1_EPOCH')}`);
  const reason = await runtime.stopped;
  say(`STOPPED ${reason}`);
  process.exit(3);
}

async function runBets(): Promise<void> {
  const name = requireEnv('S1_NAME');
  const redis = new Redis(requireEnv('REDIS_URL'), { maxRetriesPerRequest: 2 });
  redis.on('error', () => undefined);
  const pool = new pg.Pool({ connectionString: requireEnv('DATABASE_URL'), max: 5 });
  pool.on('error', () => undefined);
  const wallet = new HttpWalletClient({
    baseUrl: requireEnv('S1_WALLET_URL'),
    keyId: requireEnv('S1_WALLET_KEY_ID'),
    secret: Buffer.from(requireEnv('S1_WALLET_SECRET'), 'hex'),
    observer: createWalletCallRecorder(),
    allowInsecureHttp: true,
    timeoutsMs: { sessionValidate: 2_000, balance: 2_000, debit: 400, rollback: 400, credit: 400 },
  });
  const settings = { ...FAST_BETS_SETTINGS, debitAttemptBoundMs: 550, answerTimeoutMs: 3_000 };
  const alerts = { raise: (alert: { readonly code: string }): void => say(`ALERT ${alert.code}`) };
  const holder: { reader: RedisEngineEventReader | null } = { reader: null };
  const service = new BetsService({
    pool,
    wallet,
    events: new RedisBetsEventSink(redis),
    alerts,
    broadcaster: new RedisBetsBroadcaster(redis, { channel: requireEnv('S1_CHANNEL') }),
    drainEngineEvents: async () => {
      await holder.reader?.drain();
    },
    settings,
  });
  const reader = new RedisEngineEventReader({ redis, consumer: name, apply: (event) => service.applyEngineEvent(event), settings, alerts, logger: silentLogger });
  holder.reader = reader;
  await reader.ensureGroup();
  await service.recover();
  service.start();
  await reader.start();
  const http = createBetsHttpServer(service);
  const url = await http.listen({ port: 0, host: '127.0.0.1' });
  say(`READY ${url}`);
}

const role = requireEnv('S1_ROLE');
(role === 'engine' ? runEngine() : runBets()).catch((error: unknown) => {
  say(`FAILED ${error instanceof Error ? `${error.name}: ${error.message}` : 'unknown'}`);
  process.exit(2);
});
