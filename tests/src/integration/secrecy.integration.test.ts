import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { createBetsHttpServer } from '@shivala/bets';
import { BETS_INTERNAL_API, REDIS_STREAMS, parseServerMessage } from '@shivala/protocol';
import type { PlaceBetResponse } from '@shivala/protocol';
import { Redis } from 'ioredis';
import { afterEach, describe, expect, it } from 'vitest';

import { auditServerMessages } from '../contracts/secrecy-monitor.js';
import type { ObservedMessage } from '../contracts/secrecy-monitor.js';
import { basisPointsToHouseEdge } from '../fairness/fairness-adapter.js';
import { createTestPrng } from '../fairness/prng.js';
import { referenceCrashPointCents } from '../fairness/reference.js';
import { QUIET_SERVER_WAIT_MS, FAST_CONFIG, PUBLIC_SALT, movementRuleViolations, pause, payoutOf, startBench } from './bench.js';
import type { Bench } from './bench.js';

/**
 * J2-S1 (e) — the secret of the crash point AT RUN TIME (SPEC §3, §9; EC-25, EC-26, EC-34).
 *
 * The real engine and the real bets service play rounds in REAL TIME while the test, from the
 * outside, captures over and over everything that exists before a crash: every key of the
 * Redis database with its value and its time to live, every entry of the three streams, every
 * message of the broadcast channel, the answers of the internal HTTP API of the bets service,
 * every table of the database, the journals of both services.
 *
 * The test knows the whole fictitious seed chain (it built it). The rule checked on every
 * capture: THE FIRST TIME A SEED IS SEEN ANYWHERE, UNDER ANY NAME, the end of its round is
 * already written in the engine events (which a capture reads LAST). A seed of a round to come
 * must never be seen at all. The broadcast is checked by order of arrival, and by the tester's
 * run-time oracle of J1-S2 (`secrecy-monitor.ts`).
 *
 * Then the timing channel: nothing observable before a crash (durations, heartbeats, times to
 * live) may depend on the outcome.
 */

const ROUNDS = Number(process.env['SHIVALA_S1_SECRECY_ROUNDS'] ?? '25');
/** How long the observation may go on after the last round played, if the machine was too loaded to capture enough. */
const EXTRA_OBSERVATION_MS = 90_000;
const SEED = Number(process.env['SHIVALA_S1_SEED'] ?? '20261130');
const PLAYERS = ['s1-awa', 's1-binta', 's1-cheikh'] as const;
const START_BALANCE = 100_000_000;
/** Real-time durations: betting 350 ms, pause 60 ms, 2.00x after 231 ms, at most 40x (1.23 s). */
const CONFIG = Object.freeze({ ...FAST_CONFIG, bettingDurationMs: 350, crashedDurationMs: 60, syncIntervalMs: 100, betIntakeGuardMs: 20, maxMultiplierCents: 4_000, maxPayoutPerBet: 200_000, maxBet: 20_000 });

const HEX64 = /[0-9a-f]{64}/g;
/** Key written by the test itself to prove that the observer does see a seed that is out too early. */
const PLANTED_KEY = 'j2-s1:planted-by-the-test';
const sha256Hex = (hex: string): string => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');

interface Capture {
  readonly index: number;
  readonly startedAt: number;
  /** Text of everything captured EXCEPT the engine events stream, by source. */
  readonly sources: Record<string, string>;
  /** Raw text of the engine events stream, read last. */
  readonly engineEvents: string;
  /** Keys of the Redis database that have a time to live, with it. */
  readonly expiring: string[];
}

/** Pearson correlation of two series of the same length. */
function correlation(xs: readonly number[], ys: readonly number[]): number {
  const n = xs.length;
  const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / n;
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = (xs[i] ?? 0) - mx;
    const dy = (ys[i] ?? 0) - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  return sxx === 0 || syy === 0 ? 0 : sxy / Math.sqrt(sxx * syy);
}

describe('J2-S1 (e) — secrecy of the crash point at run time, on everything that really leaves the two services', () => {
  let bench: Bench | null = null;

  afterEach(async () => {
    await bench?.close();
    bench = null;
  });

  it(`${String(ROUNDS)} rounds in real time: no seed is visible anywhere (Redis keys, streams, broadcast, HTTP answers, database, journals) before its round has ended; nothing observable before a crash depends on the outcome`, async () => {
    const start = Object.fromEntries(PLAYERS.map((player) => [player, START_BALANCE]));
    bench = await startBench({ config: CONFIG, players: start, clock: 'REAL', chainLabel: `secrecy-${String(SEED)}`, chainLength: ROUNDS + 40 });
    const b = bench;
    const prng = createTestPrng(SEED);
    const random = (): number => prng.nextUint32() / 0x1_0000_0000;

    // The internal HTTP API of the bets service, as the gateway will call it.
    const http = createBetsHttpServer(b.bets);
    const baseUrl = await http.listen({ port: 0, host: '127.0.0.1' });
    const post = async (path: string, body: unknown): Promise<string> => {
      const response = await fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      return `${String(response.status)} ${await response.text()}`;
    };

    // The whole chain, known to the test alone: seed -> rank.
    const rankOfSeed = new Map<string, number>();
    for (let rank = 0; rank < ROUNDS + 40; rank += 1) {
      rankOfSeed.set(b.chain.seedAt(rank), rank);
    }

    // ------------------------------------------------------------------ the observer
    const observer = new Redis(b.redisUrl);
    observer.on('error', () => undefined);
    const tables = (await b.pool.query<{ table_name: string }>(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`)).rows.map((row) => row.table_name);
    /** Rank of the first capture whose engine events contain the end of the round of each seed. */
    const revealedIn = new Map<string, number>();
    const leaks: string[] = [];
    const outcomeLeaks: string[] = [];
    const expiringKeys = new Set<string>();
    let seedSightings = 0;
    let captureCount = 0;
    let capturedBytes = 0;
    /** Judges one capture at once: the text of a capture is not kept (hundreds of megabytes per run). */
    const judge = (capture: Capture): void => {
      captureCount += 1;
      capturedBytes += capture.engineEvents.length + Object.values(capture.sources).reduce((sum, text) => sum + text.length, 0);
      for (const key of capture.expiring) {
        expiringKeys.add(key);
      }
      for (const token of capture.engineEvents.match(HEX64) ?? []) {
        // In the engine events a seed appears as `seed` of the end of its round, or later as the
        // `seedHash` of the next round: both only once its round has ended.
        if (rankOfSeed.has(token) && !revealedIn.has(token) && capture.engineEvents.includes(`"seed\\":\\"${token}`)) {
          revealedIn.set(token, capture.index);
        }
      }
      for (const [source, text] of Object.entries(capture.sources)) {
        for (const token of text.match(HEX64) ?? []) {
          if (!rankOfSeed.has(token)) {
            continue;
          }
          seedSightings += 1;
          const revealed = revealedIn.get(token);
          if (revealed === undefined || revealed > capture.index) {
            leaks.push(`capture ${String(capture.index)}, ${source}: the seed of rank ${String(rankOfSeed.get(token))} is visible before the end of its round is in the engine events`);
          }
        }
      }
      // The engine events themselves: a seed there is either revealed by an end-of-round event of
      // this very capture (or an earlier one), or it is a leak.
      for (const token of capture.engineEvents.match(HEX64) ?? []) {
        if (rankOfSeed.has(token) && !revealedIn.has(token)) {
          leaks.push(`capture ${String(capture.index)}, engine events: the seed of rank ${String(rankOfSeed.get(token))} appears without the end of its round`);
        }
      }
      // The crash point itself: no round of the database holds one before its end is recorded,
      // and the public snapshot of an open round names nothing of the outcome.
      const snapshot = capture.sources['redis:shivala:round:current'];
      if (snapshot !== undefined && /"state":"(BETTING|RUNNING)"/.test(snapshot) && /crash|"seed"/i.test(snapshot)) {
        outcomeLeaks.push(`capture ${String(capture.index)}: the public snapshot of an open round names the outcome: ${snapshot}`);
      }
      for (const line of (capture.sources['db:rounds'] ?? '').split('\n')) {
        if (line === '') {
          continue;
        }
        const row = JSON.parse(line) as { state: string; voided: boolean; crash_point: unknown; seed: unknown };
        if ((row.state === 'BETTING' || row.state === 'RUNNING') && !row.voided && (row.crash_point !== null || row.seed !== null)) {
          outcomeLeaks.push(`capture ${String(capture.index)}: an open round holds its outcome in the database: ${line}`);
        }
      }
    };
    let observing = true;
    let logCursor = 0;
    const observe = async (): Promise<void> => {
      while (observing) {
        const startedAt = performance.now();
        const sources: Record<string, string> = {};
        // 1. the database, table by table (the most recent rows of each)
        for (const table of tables) {
          const rows = await b.pool.query<{ j: string }>(`SELECT row_to_json(t)::text AS j FROM (SELECT * FROM "${table}" ORDER BY ctid DESC LIMIT 300) t`);
          sources[`db:${table}`] = rows.rows.map((row) => row.j).join('\n');
        }
        // 2. the answers of the internal HTTP API
        sources['http:recentRounds'] = await post(BETS_INTERNAL_API.recentRounds.path, { limit: 50 });
        sources['http:voidedRounds'] = await post(BETS_INTERNAL_API.voidedRounds.path, { limit: 50, beforeChainIndex: null });
        sources['http:playerState'] = await post(BETS_INTERNAL_API.playerState.path, { playerId: PLAYERS[0] });
        // 3. the journals of the two services
        sources['journals'] = b.logs.slice(logCursor).map((line) => line.text).join('\n');
        logCursor = b.logs.length;
        // 4. every key of the Redis database, the engine events stream apart and LAST
        const expiring: string[] = [];
        const keys = await observer.keys('*');
        for (const key of keys.sort()) {
          if (key === REDIS_STREAMS.engineEvents) {
            continue;
          }
          const ttl = await observer.pttl(key);
          // -1: no time to live. -2: the key was removed between the listing and this read.
          if (ttl !== -1 && ttl !== -2 && !key.startsWith('bull:')) {
            expiring.push(`${key}=${String(ttl)}`);
          }
          const type = await observer.type(key);
          let text = '';
          if (type === 'string') {
            text = (await observer.get(key)) ?? '';
          } else if (type === 'stream') {
            text = JSON.stringify(await observer.xrevrange(key, '+', '-', 'COUNT', 400));
            text += JSON.stringify(await observer.xinfo('GROUPS', key));
          } else if (type === 'hash') {
            text = JSON.stringify(await observer.hgetall(key));
          } else if (type === 'list') {
            text = JSON.stringify(await observer.lrange(key, 0, -1));
          } else if (type === 'set') {
            text = JSON.stringify(await observer.smembers(key));
          } else if (type === 'zset') {
            text = JSON.stringify(await observer.zrange(key, 0, -1, 'WITHSCORES'));
          }
          sources[`redis:${key}`] = `${key} ${text}`;
        }
        const engineEvents = JSON.stringify(await observer.xrevrange(REDIS_STREAMS.engineEvents, '+', '-', 'COUNT', 400));
        judge({ index: captureCount, startedAt, sources, engineEvents, expiring });
        await pause(6);
      }
    };
    const observation = observe();

    // ------------------------------------------------------------------ the players
    const accepted: { betId: string; playerId: string; roundId: string; amount: number; autoCashoutCents: number | null }[] = [];
    const playRound = async (index: number): Promise<void> => {
      await b.until(`round ${String(index)} opens`, () => b.tap.events('engine.round_opened').length > index, 20_000);
      const opened = b.tap.events('engine.round_opened')[index];
      if (opened === undefined) {
        return;
      }
      const requests = PLAYERS.flatMap((playerId) =>
        ([1, 2] as const)
          .filter(() => random() < 0.8)
          .map((slot) => ({
            requestId: `sec-${String(index)}-${playerId}-${String(slot)}`,
            playerId,
            roundId: opened.roundId,
            slot,
            amount: 100 + Math.floor(random() * 19_900),
            autoCashoutCents: random() < 0.6 ? 101 + Math.floor(Math.exp(random() * Math.log(20)) * 100 - 100) : null,
          })),
      );
      const answers: PlaceBetResponse[] = await Promise.all(requests.map((request) => post(BETS_INTERNAL_API.placeBet.path, request).then((text) => JSON.parse(text.slice(4)) as PlaceBetResponse)));
      const mine: typeof accepted = [];
      answers.forEach((answer, at) => {
        const request = requests[at];
        if (answer.outcome === 'ACCEPTED' && request !== undefined) {
          mine.push({ betId: answer.bet.betId, playerId: request.playerId, roundId: request.roundId, amount: request.amount, autoCashoutCents: request.autoCashoutCents });
        }
      });
      accepted.push(...mine);
      await b.until(`round ${String(index)} starts or ends`, () => b.tap.engineEvents.some((entry) => entry.value.roundId === opened.roundId && (entry.value.type === 'engine.round_started' || entry.value.type === 'engine.round_voided')), 20_000);
      // Manual cashouts at random real instants of the run.
      const manual = mine.filter(() => random() < 0.4).map((bet) => ({ bet, afterMs: Math.floor(random() * 500) }));
      await Promise.all(
        manual.map(async ({ bet, afterMs }) => {
          await pause(afterMs);
          await b.requestCashout({ betId: bet.betId, playerId: bet.playerId, requestId: `sec-cash-${bet.betId}` });
        }),
      );
      await b.until(`round ${String(index)} settles`, () => b.tap.events('engine.round_settled').some((event) => event.roundId === opened.roundId), 30_000);
    };
    for (let round = 0; round < ROUNDS; round += 1) {
      // SENSITIVITY: during two rounds the test itself plants, in a key of its own, a seed the
      // engine has not reached yet. The observer must report it, and nothing else.
      if (round === 2) {
        await b.redis.set(PLANTED_KEY, `{"note":"${b.chain.seedAt(ROUNDS + 5)}"}`);
      }
      if (round === 4) {
        await b.redis.del(PLANTED_KEY);
      }
      await playRound(round);
    }
    await b.noPendingMovement(30_000);
    // J6 (Seydou, EC-55): the observation must not be vacuous (more captures than rounds, below).
    // Alone, about 45 captures a round; with the machine at load 16 (four agents and the parallel
    // pass), 21 in 25 rounds once. The engine goes on opening rounds of the same chain (40 ranks
    // known beyond ROUNDS), and every capture is judged the same way: observe on, bounded, until
    // the captures outnumber the rounds played.
    const observeUntil = Date.now() + EXTRA_OBSERVATION_MS;
    while (captureCount <= ROUNDS && Date.now() < observeUntil && b.tap.events('engine.round_opened').length < ROUNDS + 35) {
      await pause(100);
    }
    observing = false;
    await observation;
    observer.disconnect();
    await http.close();
    await b.tap.refresh();

    // ------------------------------------------------------------------ 1. seeds in the captures (judged capture by capture, above)
    expect(leaks.filter((leak) => !leak.includes(PLANTED_KEY)).slice(0, 10)).toEqual([]);
    expect(leaks.filter((leak) => leak.includes(PLANTED_KEY)).length).toBeGreaterThan(0);
    expect(outcomeLeaks.slice(0, 5)).toEqual([]);

    // ------------------------------------------------------------------ 2. the broadcast, in order of arrival
    const broadcastLeaks: string[] = [];
    const seenEnd = new Set<string>();
    for (const [at, seen] of b.tap.broadcast.entries()) {
      const message = seen.message;
      if (!parseServerMessage(seen.raw.length > 0 ? JSON.stringify(message) : '').ok) {
        broadcastLeaks.push(`message ${String(at)} is not a valid server message: ${seen.raw}`);
      }
      const ends = message.type === 'round.crashed' || message.type === 'round.voided' ? message.seed : null;
      for (const token of seen.raw.match(HEX64) ?? []) {
        if (!rankOfSeed.has(token)) {
          continue;
        }
        if (token === ends) {
          seenEnd.add(token);
        } else if (!seenEnd.has(token)) {
          broadcastLeaks.push(`message ${String(at)} (${message.type}) carries the seed of rank ${String(rankOfSeed.get(token))} before the end of its round was broadcast`);
        }
      }
    }
    expect(broadcastLeaks.slice(0, 10)).toEqual([]);
    // The run-time oracle of J1-S2, on what every player would have received (D-074: by slices).
    const forAll: ObservedMessage[] = b.tap.broadcast.filter((seen) => seen.audience.kind === 'ALL').map((seen) => ({ atMs: seen.atMs, message: seen.message }));
    const auditOptions = { growthRatePerMs: CONFIG.growthRatePerMs, toleranceMs: 60 };
    expect(auditServerMessages(forAll, auditOptions)).toEqual([]);
    for (const playerId of PLAYERS) {
      const own: ObservedMessage[] = b.tap.broadcast
        .filter((seen) => seen.audience.kind === 'ALL' || seen.audience.playerId === playerId)
        .map((seen) => ({ atMs: seen.atMs, message: seen.message }));
      expect(auditServerMessages(own, auditOptions), playerId).toEqual([]);
    }

    // ------------------------------------------------------------------ 3. every round re-verified with ITS OWN published parameters (EC-34, EC-26)
    const bettings = b.tap.broadcast.map((seen) => seen.message).filter((message) => message.type === 'round.betting');
    const ends = b.tap.broadcast.map((seen) => seen.message).filter((message) => message.type === 'round.crashed' || message.type === 'round.voided');
    const crashPoints: number[] = [];
    let previousSeed: string | null = null;
    for (const betting of bettings.slice(0, ROUNDS)) {
      const end = ends.find((message) => message.roundId === betting.roundId);
      if (end === undefined) {
        throw new Error(`round ${betting.roundId} was announced and never ended on the broadcast`);
      }
      expect(sha256Hex(end.seed)).toBe(betting.seedHash);
      expect(end.crashPoint).toBe(referenceCrashPointCents(end.seed, PUBLIC_SALT, basisPointsToHouseEdge(betting.houseEdgeBps), betting.maxMultiplierCents));
      if (previousSeed !== null) {
        expect(sha256Hex(end.seed)).toBe(previousSeed);
      }
      previousSeed = end.seed;
      // No identifier made by the engine derives from the seed (D-062): the round identifier
      // shares no run of 16 characters with the seed, its hash or the hash of its hash.
      const compact = betting.roundId.replace(/-/g, '');
      for (const secret of [end.seed, betting.seedHash, sha256Hex(betting.seedHash)]) {
        for (let offset = 0; offset + 16 <= compact.length; offset += 1) {
          expect(secret.includes(compact.slice(offset, offset + 16))).toBe(false);
        }
      }
      crashPoints.push(end.crashPoint);
    }
    expect(crashPoints.length).toBe(ROUNDS);

    // ------------------------------------------------------------------ 4. timing channel
    // (a) no key of the game ever had a time to live
    expect([...expiringKeys].slice(0, 5)).toEqual([]);
    // (b) what is published before the crash is the same for every round
    const opened = b.tap.events('engine.round_opened').slice(0, ROUNDS);
    expect(new Set(opened.map((event) => event.closesAtMs - event.openedAtMs))).toEqual(new Set([CONFIG.bettingDurationMs]));
    const startedOf = new Map(b.tap.events('engine.round_started').map((event) => [event.roundId, event]));
    const openToStart = opened.map((event) => (startedOf.get(event.roundId)?.startedAtMs ?? Number.NaN) - event.openedAtMs).filter((value) => !Number.isNaN(value));
    // Two wall-clock instants, each rounded to the millisecond: the difference moves by 1 ms either way.
    expect(Math.max(...openToStart) - Math.min(...openToStart)).toBeLessThanOrEqual(2);
    // (c) arrival delays an observer can measure before the crash, against the outcome
    const arrival = (type: string, roundId: string): number => b.tap.broadcast.find((seen) => seen.message.type === type && (seen.message as { roundId?: string }).roundId === roundId)?.seenAt ?? Number.NaN;
    const logCrash: number[] = [];
    const betToStart: number[] = [];
    const heartbeatsBeforeStart: number[] = [];
    for (const [at, betting] of bettings.slice(0, ROUNDS).entries()) {
      const from = arrival('round.betting', betting.roundId);
      const to = arrival('round.started', betting.roundId);
      if (Number.isNaN(to)) {
        continue; // voided in BETTING: no run
      }
      logCrash.push(Math.log(crashPoints[at] ?? 100));
      betToStart.push(to - from);
      heartbeatsBeforeStart.push(b.tap.broadcast.filter((seen) => seen.message.type === 'sync.heartbeat' && seen.seenAt >= from && seen.seenAt < to).length);
    }
    const timing = { rounds: logCrash.length, betToStart: correlation(logCrash, betToStart), heartbeats: correlation(logCrash, heartbeatsBeforeStart), spreadMs: Math.max(...betToStart) - Math.min(...betToStart) };
    // A real dependence would show as a correlation close to 1; noise on N rounds stays near 1/sqrt(N).
    const bound = Math.max(0.3, 4 / Math.sqrt(logCrash.length));
    expect(Math.abs(timing.betToStart)).toBeLessThan(bound);
    expect(Math.abs(timing.heartbeats)).toBeLessThan(bound);
    // The heartbeat keeps its pace whatever the round does: gaps between two of them stay near syncIntervalMs.
    const beats = b.tap.broadcast.filter((seen) => seen.message.type === 'sync.heartbeat').map((seen) => seen.seenAt);
    const gaps = beats.slice(1).map((value, at) => value - (beats[at] ?? value));
    const lateBeats = gaps.filter((gap) => gap > CONFIG.syncIntervalMs * 2.5).length;
    expect(lateBeats).toBeLessThanOrEqual(Math.ceil(gaps.length * 0.02));

    // ------------------------------------------------------------------ 5. the money of this real-time run
    const decisions = new Map(b.tap.events('engine.cashout_decided').map((event) => [event.betId, event]));
    const crashOf = new Map(b.tap.events('engine.round_crashed').map((event) => [event.roundId, event.crashPointCents]));
    const voided = new Set(b.tap.events('engine.round_voided').map((event) => event.roundId));
    const expected: Record<string, number> = { ...start };
    const moneyProblems: string[] = [];
    for (const bet of accepted) {
      const decision = decisions.get(bet.betId);
      const crashPoint = crashOf.get(bet.roundId);
      if (decision !== undefined) {
        if (crashPoint !== undefined && decision.multiplierCents > crashPoint) {
          moneyProblems.push(`${bet.betId}: cashed above the crash point`);
        }
        if (decision.kind === 'MANUAL' && decision.multiplierCents !== Math.floor(100 * Math.exp(CONFIG.growthRatePerMs * decision.elapsedMs)) && Math.abs(100 * Math.exp(CONFIG.growthRatePerMs * decision.elapsedMs) - Math.round(100 * Math.exp(CONFIG.growthRatePerMs * decision.elapsedMs))) > 1e-7) {
          moneyProblems.push(`${bet.betId}: manual multiplier ${String(decision.multiplierCents)} is not the curve at ${String(decision.elapsedMs)} ms`);
        }
        if (decision.kind === 'AUTO' && decision.multiplierCents !== bet.autoCashoutCents) {
          moneyProblems.push(`${bet.betId}: automatic cashout at ${String(decision.multiplierCents)}, target ${String(bet.autoCashoutCents)}`);
        }
        expected[bet.playerId] = (expected[bet.playerId] ?? 0) - bet.amount + payoutOf(bet.amount, decision.multiplierCents, CONFIG.maxPayoutPerBet);
      } else if (!voided.has(bet.roundId)) {
        if (crashPoint !== undefined && bet.autoCashoutCents !== null && bet.autoCashoutCents <= crashPoint) {
          moneyProblems.push(`${bet.betId}: target ${String(bet.autoCashoutCents)} reached (crash ${String(crashPoint)}) and never cashed`);
        }
        expected[bet.playerId] = (expected[bet.playerId] ?? 0) - bet.amount;
      }
    }
    expect(moneyProblems).toEqual([]);
    expect(Object.fromEntries(PLAYERS.map((id) => [id, b.wallet.ledger.balanceOf(id)]))).toEqual(expected);
    expect(movementRuleViolations(b.wallet)).toEqual([]);

    process.stderr.write(
      `[J2-S1 secrecy] ${JSON.stringify({ seed: SEED, rounds: ROUNDS, captures: captureCount, capturedBytes, seedSightings, seedsRevealed: revealedIn.size, broadcastMessages: b.tap.broadcast.length, tables, journalLines: b.logs.length, bets: accepted.length, decisions: decisions.size, timing, lateBeats, beats: beats.length })}\n`,
    );
    // The observation was not vacuous: seeds were seen (after their reveal), many captures were taken during open rounds.
    expect(seedSightings).toBeGreaterThan(ROUNDS);
    // Alone on the machine: about 45 captures per round. With the whole suite in parallel: a few.
    expect(captureCount).toBeGreaterThan(ROUNDS);
    expect(revealedIn.size).toBeGreaterThanOrEqual(ROUNDS);
  }, QUIET_SERVER_WAIT_MS + 120_000 + ROUNDS * 5_000 + EXTRA_OBSERVATION_MS);
});
