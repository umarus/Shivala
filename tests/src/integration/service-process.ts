import { BetsService, RedisBetsBroadcaster, RedisBetsEventSink, RedisEngineEventReader, createBetsHttpServer, silentLogger } from '@shivala/bets';
import { createEngineRuntime } from '@shivala/engine';
import { HttpWalletClient, createWalletCallRecorder } from '@shivala/wallet-connector';
import { Redis } from 'ioredis';
import pg from 'pg';

import { FAST_BETS_SETTINGS, PUBLIC_SALT, connectBenchEngineRedis, fictitiousChain, requireEnv, withPrivateBroadcast } from './bench.js';

/**
 * J2-S1 (f) — ONE real service in a process of its own, so that a test can really kill it
 * (`SIGKILL`), freeze it (`SIGSTOP`) and start another one. Started by `processes.ts`:
 *
 *   S1_ROLE=engine  the real engine (`createEngineRuntime`) on the system clock;
 *   S1_ROLE=bets    the real bets service, its Redis reader and its internal HTTP API.
 *
 * Everything comes from the environment; the process prints `READY <detail>` once it works and
 * `STOPPED <reason>` if the engine stops by itself. Nothing here is a double.
 */

const say = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

async function runEngine(): Promise<void> {
  const redis = await connectBenchEngineRedis(requireEnv('REDIS_URL'));
  const runtime = await createEngineRuntime({
    redis: withPrivateBroadcast(redis, requireEnv('S1_CHANNEL')),
    engineEpoch: Number(requireEnv('S1_EPOCH')),
    seedChain: fictitiousChain(requireEnv('S1_CHAIN_LABEL'), Number(requireEnv('S1_CHAIN_LENGTH'))),
    publicSalt: PUBLIC_SALT,
    tickIntervalMs: 2,
    readBlockMs: 50,
  });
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
  const pool = new pg.Pool({ connectionString: requireEnv('DATABASE_URL'), max: 12 });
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
