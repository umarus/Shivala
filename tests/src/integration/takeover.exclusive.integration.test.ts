import type { EngineEvent, GameConfig, PlaceBetRequest, PlaceBetResponse } from '@shivala/protocol';
import { recentRoundsResponseSchema, validate, voidedRoundsResponseSchema } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { basisPointsToHouseEdge } from '../fairness/fairness-adapter.js';
import { referenceCrashPointCents } from '../fairness/reference.js';
import { FAST_CONFIG, PUBLIC_SALT, QUIET_SERVER_WAIT_MS, movementRuleViolations, movementsByBet, pause, payoutOf, startBench } from './bench.js';
import type { Bench } from './bench.js';
import { startEngineProcess } from './processes.js';
import type { ServiceProcess } from './processes.js';

/**
 * J3-S0 (2026-12-02) — the tester's own attacks on the takeover of an interrupted round
 * (J3-K1, D-086 point 3, D-094). The engines are REAL PROCESSES, killed with SIGKILL or frozen
 * with SIGSTOP; the bets service is the real one, on PostgreSQL, with the simulated wallet.
 *
 * (a) an engine killed DURING its own takeover, at every step of it;
 * (b) two engines that take over at the same time (two supplied epochs; two candidates and the lock);
 * (c) D-094 point 2, stated by reading the code only: once the seed of an interrupted round is
 *     public, a bet or a cashout the bets service still accepts for a moment can never win;
 * (d) secrecy: the seed of a round that is NOT interrupted never comes out, and the seed of the
 *     interrupted one comes out with its invalidation, not before;
 * (e) the balances, to the franc, after each scenario.
 *
 * (d) and (e) are judged by `audit`, the same for every scenario, from the tester's own rules:
 * nothing here reads a verdict of the services.
 */

const PLAYERS = ['t-awa', 't-binta', 't-cheikh', 't-dior'] as const;
const START = 10_000_000;
const CONFIG = Object.freeze({ ...FAST_CONFIG, bettingDurationMs: 2_500, crashedDurationMs: 300, syncIntervalMs: 200, maxMultiplierCents: 1_000 });
const CHAIN_LENGTH = 96;

type Of<K extends EngineEvent['type']> = Extract<EngineEvent, { type: K }>;
type State = 'BETTING' | 'RUNNING' | 'CRASHED';

interface Placed {
  readonly request: PlaceBetRequest;
  readonly answer: Promise<PlaceBetResponse>;
}

interface Scenario {
  readonly b: Bench;
  readonly placed: Placed[];
  /** Seeds of the chain met in a Redis key before any event revealed them. */
  readonly keyLeaks: string[];
  keyScans: number;
  /** Seeds met in a key AFTER their reveal: shows the watcher does see seeds. */
  keySightings: number;
  stopWatching(): Promise<void>;
}

interface Audit {
  readonly problems: string[];
  readonly rounds: number;
  readonly voided: { roundId: string; inState: string; epoch: number; openedEpoch: number }[];
  readonly refunded: number;
  readonly paid: number;
  readonly lost: number;
  readonly balances: Record<string, number | null>;
  readonly expected: Record<string, number>;
  readonly alerts: Record<string, number>;
  readonly epochs: number[];
}

describe('J3-S0 — attacks on the takeover of an interrupted round (EC-52, EC-53, D-094)', () => {
  let bench: Bench | null = null;
  let scenario: Scenario | null = null;
  const processes: ServiceProcess[] = [];

  afterEach(async () => {
    await scenario?.stopWatching();
    scenario = null;
    for (const each of processes.splice(0)) {
      each.thaw();
      await each.kill().catch(() => undefined);
    }
    await bench?.close();
    bench = null;
  });

  const track = async (starting: Promise<ServiceProcess>): Promise<ServiceProcess> => {
    const started = await starting;
    processes.push(started);
    return started;
  };

  /** Waits on the real clock; only the taps are refreshed (the services run by themselves). */
  const waitFor = async (b: Bench, what: string, done: () => boolean | Promise<boolean>, timeoutMs = 20_000): Promise<void> => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      await b.tap.refresh();
      if (await done()) {
        return;
      }
      if (Date.now() > deadline) {
        throw new Error(`not reached after ${String(timeoutMs)} ms: ${what}`);
      }
      await pause(8);
    }
  };
  const has = (b: Bench, type: EngineEvent['type'], roundId: string): boolean => b.tap.engineEvents.some((entry) => entry.value.type === type && entry.value.roundId === roundId);
  const openedRounds = (b: Bench): Of<'engine.round_opened'>[] => b.tap.events('engine.round_opened');
  const lastOpened = (b: Bench): Of<'engine.round_opened'> => {
    const last = openedRounds(b).at(-1);
    if (last === undefined) {
      throw new Error('no round opened');
    }
    return last;
  };
  const seedsIn = (b: Bench, text: string): number[] => {
    const ranks: number[] = [];
    for (const [hex] of text.matchAll(/[0-9a-f]{64}/g)) {
      const rank = seedRanks.get(b)?.get(hex);
      if (rank !== undefined) {
        ranks.push(rank);
      }
    }
    return ranks;
  };
  const seedRanks = new WeakMap<Bench, Map<string, number>>();

  async function open(label: string, options: { readonly readers?: boolean; readonly config?: GameConfig } = {}): Promise<Scenario> {
    bench = await startBench({
      config: options.config ?? CONFIG,
      players: Object.fromEntries(PLAYERS.map((id) => [id, START])),
      clock: 'REAL',
      chainLabel: `takeover-${label}`,
      chainLength: CHAIN_LENGTH,
      withoutEngine: true,
      betsNodes: 1,
      // J2-M5 verified on the way: the bets service runs under a login that is only a member of
      // `shivala_bets` (D-085). Everything it does in these scenarios — refunds of a voided round,
      // credits, closures — it does with those rights and no more.
      betsUnderRestrictedRole: true,
      ...(options.readers === false ? { readers: false } : {}),
    });
    const b = bench;
    const ranks = new Map<string, number>();
    for (let rank = 0; rank < CHAIN_LENGTH; rank += 1) {
      ranks.set(b.chain.seedAt(rank), rank);
    }
    seedRanks.set(b, ranks);
    // (d) A watcher of every key of the Redis database, all along the scenario: a seed read in
    // a key must be revealed by an event already written (the two are one atomic batch).
    const watcher = b.redis.duplicate();
    watcher.on('error', () => undefined);
    let watching = true;
    const created: Scenario = {
      b,
      placed: [],
      keyLeaks: [],
      keyScans: 0,
      keySightings: 0,
      stopWatching: async () => {
        watching = false;
        await loop;
        watcher.disconnect();
      },
    };
    const loop = (async (): Promise<void> => {
      while (watching) {
        try {
          const keys = await watcher.keys('*');
          const found: { key: string; rank: number }[] = [];
          for (const key of keys) {
            if ((await watcher.type(key)) === 'string') {
              for (const rank of seedsIn(b, (await watcher.get(key)) ?? '')) {
                found.push({ key, rank });
              }
            }
          }
          created.keyScans += 1;
          if (found.length > 0) {
            // Read AFTER the keys: whatever a key showed must already be in the events.
            const events = (await watcher.xrange('shivala:stream:engine-events', '-', '+')).map(([, fields]) => fields[1] ?? '');
            const revealed = new Set(events.filter((raw) => /"type":"engine\.round_(crashed|voided)"/.test(raw)).flatMap((raw) => seedsIn(b, raw)));
            for (const { key, rank } of found) {
              // The fingerprint of round N+1 is the seed of round N: revealed ranks and below are public.
              if ([...revealed].some((public_) => public_ >= rank)) {
                created.keySightings += 1;
              } else {
                created.keyLeaks.push(`seed of rank ${String(rank)} in key ${key} before any event revealed it`);
              }
            }
          }
        } catch {
          // The watcher is closed with the bench.
        }
        await pause(12);
      }
    })();
    scenario = created;
    return created;
  }

  /** Places one bet per player on `roundId`; the answers are awaited by the caller or by the audit. */
  function place(s: Scenario, roundId: string, tag: string, players: readonly string[] = PLAYERS.slice(0, 3), autoCashoutCents: number | null = null): Placed[] {
    const mine = players.map((playerId, at) => {
      const request: PlaceBetRequest = { requestId: `${tag}-${playerId}`, playerId, roundId, slot: 1, amount: 5_000 * (at + 1) + 250, autoCashoutCents };
      return { request, answer: s.b.bets.placeBet(request) };
    });
    s.placed.push(...mine);
    return mine;
  }

  /** Engine 1 plays a warm-up round, then a round with three bets that is interrupted in `state`. Returns that round. */
  async function interrupt(s: Scenario, state: State, first: ServiceProcess): Promise<{ opened: Of<'engine.round_opened'>; bets: Placed[]; betIds: string[] }> {
    const { b } = s;
    await waitFor(b, 'the warm-up round opens', () => openedRounds(b).length > 0, 30_000);
    const warmUp = lastOpened(b);
    await waitFor(b, 'the warm-up round settles', () => has(b, 'engine.round_settled', warmUp.roundId), 40_000);
    await waitFor(b, 'the round to interrupt opens', () => openedRounds(b).length > 1, 30_000);
    const opened = lastOpened(b);
    const bets = place(s, opened.roundId, `int-${state}`);
    const answers = await Promise.all(bets.map((each) => each.answer));
    expect(answers.map((answer) => (answer.outcome === 'ACCEPTED' ? 'ACCEPTED' : answer.code))).toEqual(['ACCEPTED', 'ACCEPTED', 'ACCEPTED']);
    const betIds = answers.map((answer) => (answer.outcome === 'ACCEPTED' ? answer.bet.betId : ''));
    if (state !== 'BETTING') {
      await waitFor(b, 'the run starts', () => has(b, 'engine.round_started', opened.roundId), 30_000);
      // A cashout confirmed before the failure: it must stay acquired, and be paid once.
      await b.requestCashout({ betId: betIds[0] ?? '', playerId: PLAYERS[0], requestId: `int-cash-${state}` });
      await waitFor(b, 'the cashout is decided or the round is over', () => has(b, 'engine.cashout_decided', opened.roundId) || has(b, 'engine.round_crashed', opened.roundId), 10_000);
    }
    if (state === 'CRASHED') {
      await waitFor(b, 'the round crashes', () => has(b, 'engine.round_crashed', opened.roundId), 30_000);
    }
    await first.kill();
    await b.tap.refresh();
    return { opened, bets, betIds };
  }

  /**
   * The tester's books and rules, for any scenario. A round is VOIDED (active bets refunded at
   * par, cashouts decided BEFORE the invalidation paid once), CRASHED (cashed or lost), or still
   * open (the last one only: nothing of it is counted, its bets are refused or absent).
   */
  async function audit(s: Scenario, engines: readonly ServiceProcess[]): Promise<Audit> {
    const { b } = s;
    await b.tap.refresh();
    const problems: string[] = [];
    const events = b.tap.engineEvents.map((entry) => entry.value);
    // ---- structure of the events
    if (JSON.stringify(events.map((event) => event.seq)) !== JSON.stringify(events.map((_, at) => at + 1))) {
      problems.push('the events are not numbered 1, 2, 3… without gap nor duplicate');
    }
    const epochs = events.map((event) => event.engineEpoch);
    if (epochs.some((epoch, at) => at > 0 && epoch < (epochs[at - 1] ?? 0))) {
      problems.push('an event of a lower epoch follows an event of a higher one');
    }
    if (new Set(events.map((event) => event.eventId)).size !== events.length) {
      problems.push('two events share an eventId');
    }
    const opened = openedRounds(b);
    if (JSON.stringify(opened.map((event) => event.chainIndex)) !== JSON.stringify(opened.map((_, at) => at))) {
      problems.push(`chain indexes are not 0, 1, 2…: ${JSON.stringify(opened.map((event) => event.chainIndex))}`);
    }
    const count = (type: EngineEvent['type'], roundId: string): number => events.filter((event) => event.type === type && event.roundId === roundId).length;
    const voidedOf = new Map(b.tap.events('engine.round_voided').map((event) => [event.roundId, event]));
    const crashedOf = new Map(b.tap.events('engine.round_crashed').map((event) => [event.roundId, event]));
    const voidedFacts: Audit['voided'] = [];
    for (const [at, round] of opened.entries()) {
      const last = at === opened.length - 1;
      const voided = count('engine.round_voided', round.roundId);
      const crashed = count('engine.round_crashed', round.roundId);
      const settled = count('engine.round_settled', round.roundId);
      if (voided > 1 || crashed > 1 || settled > 1 || voided + crashed > 1) {
        problems.push(`round ${String(at)}: voided ${String(voided)}, crashed ${String(crashed)}, settled ${String(settled)}`);
      }
      if (!last && (settled !== 1 || voided + crashed !== 1)) {
        problems.push(`round ${String(at)} is followed by another round and is not closed: voided ${String(voided)}, crashed ${String(crashed)}, settled ${String(settled)}`);
      }
      const end = voidedOf.get(round.roundId) ?? crashedOf.get(round.roundId);
      if (end !== undefined) {
        // (d) The seed revealed is the seed of THAT round, and the crash point is the one of the draw.
        if (end.seed !== b.chain.seedAt(round.chainIndex)) {
          problems.push(`round ${String(at)}: the seed revealed is not the seed of its chain index`);
        }
        if (end.crashPointCents !== referenceCrashPointCents(end.seed, PUBLIC_SALT, basisPointsToHouseEdge(round.config.houseEdgeBps), round.config.maxMultiplierCents)) {
          problems.push(`round ${String(at)}: the crash point revealed is not the one of the seed`);
        }
      }
      const voidedEvent = voidedOf.get(round.roundId);
      if (voidedEvent !== undefined) {
        voidedFacts.push({ roundId: round.roundId, inState: voidedEvent.voidedInState, epoch: voidedEvent.engineEpoch, openedEpoch: round.engineEpoch });
        if (voidedEvent.reason !== 'ENGINE_FAILOVER' || voidedEvent.engineEpoch <= round.engineEpoch) {
          problems.push(`round ${String(at)}: voided for ${voidedEvent.reason} by epoch ${String(voidedEvent.engineEpoch)}, opened by epoch ${String(round.engineEpoch)}`);
        }
      }
    }

    // ---- (d) secrecy, in the ORDER of what left the engine
    const revealAt = (list: readonly string[], rank: number): number => {
      const round = opened[rank];
      return round === undefined ? -1 : list.findIndex((raw) => /"type":"(engine\.round_(crashed|voided)|round\.(crashed|voided))"/.test(raw) && raw.includes(round.roundId));
    };
    const judge = (where: string, list: readonly string[]): void => {
      list.forEach((raw, position) => {
        for (const rank of seedsIn(b, raw)) {
          // Public once round `rank` ended — or any LATER round ended (a seed gives the earlier ones).
          const firstReveal = Math.min(...opened.slice(rank).map((_, offset) => revealAt(list, rank + offset)).filter((found) => found >= 0), Number.POSITIVE_INFINITY);
          if (position < firstReveal) {
            problems.push(`${where}: the seed of rank ${String(rank)} appears at position ${String(position)}, before the end of its round`);
          }
        }
      });
    };
    judge('engine events', b.tap.engineEvents.map((entry) => entry.raw));
    judge('broadcast', b.tap.broadcast.map((seen) => seen.raw));
    for (const [where, list] of [['bets events', b.tap.betsEvents.map((entry) => entry.raw)], ['engine commands', b.tap.commands.map((entry) => entry.raw)], ['output of the engine processes', engines.flatMap((engine) => engine.lines)], ['journal of the bets service', b.logs.map((line) => line.text)]] as const) {
      const sightings = list.flatMap((raw) => seedsIn(b, raw));
      // The bets service may log or relay a seed only once it is public; the engine processes never print one.
      const hidden = sightings.filter((rank) => !opened.slice(rank).some((round) => voidedOf.has(round.roundId) || crashedOf.has(round.roundId)));
      if (hidden.length > 0 || (where === 'output of the engine processes' && sightings.length > 0)) {
        problems.push(`${where}: seeds of ranks ${JSON.stringify(sightings)}`);
      }
    }
    // The seed of the round in progress and of every round to come is nowhere, at the end either.
    const lastRound = opened.at(-1);
    const openRank = lastRound !== undefined && !voidedOf.has(lastRound.roundId) && !crashedOf.has(lastRound.roundId) ? lastRound.chainIndex : opened.length;
    const everything = [...b.tap.engineEvents.map((entry) => entry.raw), ...b.tap.broadcast.map((seen) => seen.raw)].join('\n');
    const ahead = seedsIn(b, everything).filter((rank) => rank >= openRank);
    if (ahead.length > 0) {
      problems.push(`seeds of rounds not over (ranks ${JSON.stringify(ahead)}) left the engine`);
    }
    problems.push(...s.keyLeaks);

    // ---- (e) money: the tester's own books
    const answers = await Promise.all(s.placed.map((each) => each.answer.catch(() => null)));
    const decisions = b.tap.events('engine.cashout_decided');
    const expected: Record<string, number> = Object.fromEntries(PLAYERS.map((id) => [id, START]));
    const movements = movementsByBet(b.wallet);
    let refunded = 0;
    let paid = 0;
    let lost = 0;
    for (const [at, answer] of answers.entries()) {
      const request = s.placed[at]?.request;
      if (request === undefined) {
        continue;
      }
      // What the bets service says of the request NOW, replayed with the same key: final answer.
      const final = answer ?? (await b.bets.placeBet(request).catch(() => null));
      if (final === null) {
        problems.push(`${request.requestId}: no final answer`);
        continue;
      }
      const betId = final.outcome === 'ACCEPTED' ? final.bet.betId : final.betId;
      const applied = betId === null ? { debit: [], credit: [], rollback: [] } : (movements.get(betId) ?? { debit: [], credit: [], rollback: [] });
      const mine = decisions.filter((event) => event.betId === betId);
      const voided = voidedOf.get(request.roundId);
      const crashed = crashedOf.get(request.roundId);
      if (mine.length > 1) {
        problems.push(`${request.requestId}: ${String(mine.length)} cashout decisions`);
      }
      const decision = mine[0];
      if (decision !== undefined) {
        const end = voided ?? crashed;
        // THE rule of D-094 point 2: nothing is decided once the outcome of the round is written.
        if (end !== undefined && decision.seq > end.seq) {
          problems.push(`${request.requestId}: cashout decided at seq ${String(decision.seq)}, AFTER the outcome of its round was public (seq ${String(end.seq)})`);
        }
        if (end !== undefined && decision.multiplierCents > end.crashPointCents) {
          problems.push(`${request.requestId}: cashed at ${String(decision.multiplierCents)} above the crash point ${String(end.crashPointCents)}`);
        }
      }
      if (final.outcome === 'ACCEPTED') {
        const payout = decision === undefined ? 0 : payoutOf(request.amount, decision.multiplierCents, CONFIG.maxPayoutPerBet);
        let wanted: { debit: number[]; credit: number[]; rollback: number[] };
        if (decision !== undefined) {
          wanted = { debit: [request.amount], credit: payout > 0 ? [payout] : [], rollback: [] };
          expected[request.playerId] = (expected[request.playerId] ?? 0) - request.amount + payout;
          paid += payout;
        } else if (voided !== undefined) {
          wanted = { debit: [request.amount], credit: [], rollback: [request.amount] };
          refunded += request.amount;
        } else if (crashed !== undefined) {
          wanted = { debit: [request.amount], credit: [], rollback: [] };
          expected[request.playerId] = (expected[request.playerId] ?? 0) - request.amount;
          lost += request.amount;
        } else {
          problems.push(`${request.requestId}: accepted on a round that neither crashed nor was voided`);
          continue;
        }
        if (JSON.stringify(applied) !== JSON.stringify(wanted)) {
          problems.push(`${request.requestId} (accepted): wallet ${JSON.stringify(applied)}, expected ${JSON.stringify(wanted)}`);
        }
      } else {
        // Refused: whatever was debited for it was given back, once, and nothing was ever paid.
        const net = applied.debit.reduce((sum, amount) => sum + amount, 0) - applied.rollback.reduce((sum, amount) => sum + amount, 0);
        if (net !== 0 || applied.credit.length > 0 || decision !== undefined) {
          problems.push(`${request.requestId} (refused ${final.code}): wallet ${JSON.stringify(applied)}, decisions ${String(mine.length)}`);
        }
      }
    }
    // No credit at all outside the decisions counted above.
    const credits = [...movements.values()].reduce((sum, entry) => sum + entry.credit.reduce((inner, amount) => inner + amount, 0), 0);
    if (credits !== paid) {
      problems.push(`the wallet credited ${String(credits)} F, the decisions give ${String(paid)} F`);
    }
    const balances = Object.fromEntries(PLAYERS.map((id) => [id, b.wallet.ledger.balanceOf(id)]));
    if (JSON.stringify(balances) !== JSON.stringify(expected)) {
      problems.push(`balances ${JSON.stringify(balances)}, expected ${JSON.stringify(expected)}`);
    }
    problems.push(...movementRuleViolations(b.wallet));
    // ---- the database agrees: closed rounds are SETTLED, no bet is left open in them
    const closed = opened.filter((round) => count('engine.round_settled', round.roundId) === 1).map((round) => round.roundId);
    const notSettled = await b.pool.query<{ id: string; state: string }>(`SELECT id, state FROM rounds WHERE id = ANY($1) AND state <> 'SETTLED'`, [closed]);
    if (notSettled.rows.length > 0) {
      problems.push(`rounds settled by the engine and not in the database: ${JSON.stringify(notSettled.rows)}`);
    }
    const openBets = await b.pool.query<{ status: string; n: number }>(`SELECT status, count(*)::int AS n FROM bets WHERE status IN ('PENDING', 'ACTIVE') AND round_id = ANY($1) GROUP BY status`, [closed]);
    if (openBets.rows.length > 0) {
      problems.push(`bets left open in closed rounds: ${JSON.stringify(openBets.rows)}`);
    }
    // ---- EC-34: what the database archived is what the engine announced, round by round
    const archived = await b.pool.query<{ id: string; chain_index: string; seed_hash: string; opened_ms: string }>(`SELECT id, chain_index, seed_hash, floor(extract(epoch FROM opened_at) * 1000)::bigint AS opened_ms FROM rounds`);
    const rowOf = new Map(archived.rows.map((row) => [row.id, row]));
    for (const round of opened.filter((each) => closed.includes(each.roundId))) {
      const row = rowOf.get(round.roundId);
      if (row === undefined || Number(row.chain_index) !== round.chainIndex || row.seed_hash !== round.seedHash || Number(row.opened_ms) !== round.openedAtMs) {
        problems.push(`round ${round.roundId}: the database row ${JSON.stringify(row ?? null)} is not the round the engine announced (chain index ${String(round.chainIndex)}, opened at ${String(round.openedAtMs)})`);
      }
    }
    const recent = await b.bets.recentRounds({ limit: 50 });
    if (!validate(recentRoundsResponseSchema, recent).ok) {
      problems.push('the page of recentRounds served by the bets service does not match its schema');
    }
    for (const view of recent.rounds) {
      const round = opened.find((each) => each.roundId === view.roundId);
      const end = voidedOf.get(view.roundId) ?? crashedOf.get(view.roundId);
      if (round === undefined || end === undefined || view.chainIndex !== round.chainIndex || view.openedAtMs !== round.openedAtMs || view.seedHash !== round.seedHash || view.seed !== end.seed || view.crashPointCents !== end.crashPointCents) {
        problems.push(`recentRounds: the archived round ${view.roundId} is not what the engine published`);
      }
    }
    const alerts: Record<string, number> = {};
    for (const alert of b.alerts) {
      alerts[alert.code] = (alerts[alert.code] ?? 0) + 1;
    }
    return { problems, rounds: opened.length, voided: voidedFacts, refunded, paid, lost, balances, expected, alerts, epochs: [...new Set(epochs)] };
  }

  const settle = async (s: Scenario, roundIds: readonly string[]): Promise<void> => {
    const { b } = s;
    await waitFor(b, 'the interrupted rounds are settled by the engine', () => roundIds.every((roundId) => has(b, 'engine.round_settled', roundId)), 40_000);
    await waitFor(b, 'the database has settled them', async () => (await b.pool.query(`SELECT 1 FROM rounds WHERE id = ANY($1) AND state = 'SETTLED'`, [roundIds])).rowCount === roundIds.length, 20_000);
    await waitFor(b, 'no wallet movement is pending', async () => (await b.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM wallet_tx WHERE status = 'PENDING'`)).rows[0]?.n === 0, 30_000);
  };
  const report = (name: string, facts: unknown): void => {
    process.stderr.write(`[J3-S0 ${name}] ${JSON.stringify(facts)}\n`);
  };

  // =========================================================================================
  // (a) An engine killed DURING its takeover
  // =========================================================================================

  for (const state of ['BETTING', 'RUNNING', 'CRASHED'] as const) {
    it(`(a) round interrupted in ${state}; then FIVE engines in a row are killed at successive steps of their own takeover (before the first write, right after the invalidation, and after each of the next writes); the sixth lives: one invalidation, one settlement per round, no seed out early, balances to the franc`, async () => {
      const s = await open(`a-${state}`);
      const { b } = s;
      const engines: ServiceProcess[] = [await track(startEngineProcess(b, 1))];
      const { opened } = await interrupt(s, state, engines[0] as ServiceProcess);
      const crashedBeforeKill = has(b, 'engine.round_crashed', opened.roundId);
      const eventsAtKill = b.tap.engineEvents.length;
      // With a supplied epoch: script 1 takes the epoch, script 2 is the takeover (the invalidation).
      const deaths = ['before:2', 'after:2', 'after:3', 'after:4', 'after:5'] as const;
      const written: Record<string, string[]> = {};
      let epoch = 1;
      for (const die of deaths) {
        epoch += 1;
        const before = b.tap.engineEvents.length;
        const doomed = await track(startEngineProcess(b, epoch, { die, awaitReady: false }));
        engines.push(doomed);
        const code = await Promise.race([doomed.exited, pause(20_000).then(() => 'ALIVE' as const)]);
        expect(code, `engine ${String(epoch)} (${die}) must have died by SIGKILL: ${doomed.lines.join(' | ')}`).toBe(null);
        await b.tap.refresh();
        written[`${String(epoch)} ${die}`] = b.tap.engineEvents.slice(before).map((entry) => entry.value.type.replace('engine.', ''));
        // A round opened by an engine about to die receives a bet when there is time for it.
        const current = lastOpened(b);
        if (current.roundId !== opened.roundId && !s.placed.some((each) => each.request.roundId === current.roundId)) {
          place(s, current.roundId, `doomed-${String(epoch)}`, [PLAYERS[3]]);
        }
      }
      epoch += 1;
      const survivor = await track(startEngineProcess(b, epoch));
      engines.push(survivor);
      await b.tap.refresh();
      const interrupted = [...new Set(s.placed.map((each) => each.request.roundId))];
      await settle(s, interrupted);
      await pause(300);
      const result = await audit(s, engines);
      report(`(a) killed during takeover, ${state}`, { crashedBeforeKill, eventsAtKill, written, ...result, keyScans: s.keyScans, keySightings: s.keySightings });
      expect(result.problems).toEqual([]);
      // The step "epoch taken, nothing written" was really hit, and so was "invalidation written, nothing after".
      expect(written['2 before:2']).toEqual([]);
      if (!crashedBeforeKill) {
        expect(written['3 after:2']).toEqual(['round_voided']);
        expect(result.voided.filter((each) => each.roundId === opened.roundId)).toHaveLength(1);
        expect(result.voided[0]).toMatchObject({ roundId: opened.roundId, inState: state, epoch: 3 });
      }
      if (state === 'CRASHED') {
        // Outcome written before the failure: never voided, only settled; the bets not cashed are lost.
        expect(crashedBeforeKill).toBe(true);
        expect(result.voided.some((each) => each.roundId === opened.roundId)).toBe(false);
        expect(written['3 after:2']?.[0]).toBe('round_settled');
        expect(written['3 after:2']).not.toContain('round_voided');
        expect(result.lost).toBeGreaterThan(0);
      }
      expect(survivor.lines.some((line) => line.startsWith('STOPPED'))).toBe(false);
      // EC-47 (b) at run time: the public log of voided rounds served by the REAL bets service
      // after these takeovers is a page the contract of D-090 accepts — each voided round once,
      // by decreasing chain index, with totals that cover it — and it lists exactly my rounds.
      const log = await b.bets.voidedRounds({ limit: 50, beforeChainIndex: null });
      expect(validate(voidedRoundsResponseSchema, log).ok).toBe(true);
      expect(log.rounds.map((round) => round.roundId)).toEqual([...result.voided].reverse().map((each) => each.roundId));
      expect(log.totals.roundsVoided).toBe(result.voided.length);
      expect(log.rounds.every((round) => round.reason === 'ENGINE_FAILOVER' && round.seed === b.chain.seedAt(round.chainIndex))).toBe(true);
      expect(s.keyScans).toBeGreaterThan(50);
      expect(s.keySightings).toBeGreaterThan(0);
      // No alert says the takeover left a round open (nobody raises ROUND_LEFT_OPEN yet: see spec-coverage).
      expect(Object.keys(result.alerts).filter((code) => code !== 'ROUND_VOIDED')).toEqual([]);
    }, QUIET_SERVER_WAIT_MS + 180_000);
  }

  // =========================================================================================
  // (b) Two engines take over at the same time
  // =========================================================================================

  it('(b1) round interrupted in RUNNING; TWO engines start at the same instant under the next two epochs: one invalidation, one of them plays on, the other writes nothing more; balances to the franc', async () => {
    const s = await open('b1');
    const { b } = s;
    const first = await track(startEngineProcess(b, 1));
    const { opened } = await interrupt(s, 'RUNNING', first);
    const crashedBeforeKill = has(b, 'engine.round_crashed', opened.roundId);
    const pair = await Promise.all([track(startEngineProcess(b, 2, { awaitReady: false })), track(startEngineProcess(b, 3, { awaitReady: false }))]);
    await settle(s, [opened.roundId]);
    // Long enough for the loser to stop and for the winner to play a round of its own.
    await waitFor(b, 'a round of epoch 3 opens', () => openedRounds(b).some((round) => round.engineEpoch === 3), 30_000);
    await pause(1_500);
    const result = await audit(s, [first, ...pair]);
    const outcome = pair.map((each) => each.lines.filter((line) => /^(READY|STOPPED|FAILED)/.test(line)).join(' / '));
    report('(b1) two engines at once, supplied epochs', { crashedBeforeKill, outcome, ...result });
    expect(result.problems).toEqual([]);
    if (!crashedBeforeKill) {
      expect(result.voided.filter((each) => each.roundId === opened.roundId)).toHaveLength(1);
    }
    // Epoch 3 is in charge; epoch 2 either never started (its epoch was not above) or stopped by itself.
    expect(pair[1]?.lines.some((line) => line.startsWith('READY'))).toBe(true);
    expect(pair[1]?.lines.some((line) => line.startsWith('STOPPED'))).toBe(false);
    expect(pair[0]?.lines.some((line) => /^(STOPPED|FAILED)/.test(line))).toBe(true);

    // SENSITIVITY of (d): the same audit and the same watcher do report a seed that comes out early.
    const future = b.chain.seedAt(CHAIN_LENGTH - 5);
    await b.redis.set('shivala:test:planted', JSON.stringify({ note: future }));
    await waitFor(b, 'the watcher reports the planted key', () => s.keyLeaks.length > 0, 5_000);
    await b.redis.del('shivala:test:planted');
    expect(s.keyLeaks[0]).toContain(`rank ${String(CHAIN_LENGTH - 5)}`);
    s.keyLeaks.length = 0;
    const current = lastOpened(b);
    const template = b.tap.broadcast.at(-1);
    if (template === undefined) {
      throw new Error('no broadcast message seen');
    }
    b.tap.broadcast.push({ ...template, raw: JSON.stringify({ leaked: b.chain.seedAt(current.chainIndex) }) });
    const tampered = await audit(s, [first, ...pair]);
    b.tap.broadcast.pop();
    // (unless that round ended meanwhile: then its seed is public and the audit is right to say nothing)
    if (!has(b, 'engine.round_crashed', current.roundId) && !has(b, 'engine.round_voided', current.roundId)) {
      expect(tampered.problems.some((problem) => problem.startsWith('broadcast: the seed of rank') || problem.startsWith('seeds of rounds not over'))).toBe(true);
    }
  }, QUIET_SERVER_WAIT_MS + 150_000);

  it('(b2) THREE CANDIDATES in three processes (the lock of J3-K1): the active one is KILLED in RUNNING, then its successor is FROZEN (SIGSTOP) past the life of the lock and released: each time exactly one standby takes over within 10 s, the frozen engine writes nothing and stops by itself; balances to the franc', async () => {
    const s = await open('b2');
    const { b } = s;
    const first = await track(startEngineProcess(b, 'LOCK'));
    await waitFor(b, 'the first candidate is active', () => first.lines.some((line) => line.startsWith('ACTIVE')), 15_000);
    // Two standbys, started together: they claim the lock at the same pace.
    const standbys = await Promise.all([track(startEngineProcess(b, 'LOCK')), track(startEngineProcess(b, 'LOCK'))]);
    const { opened } = await interrupt(s, 'RUNNING', first);
    const killedAt = Date.now();
    const crashedBeforeKill = has(b, 'engine.round_crashed', opened.roundId);
    const activeOnes = (): ServiceProcess[] => standbys.filter((each) => each.lines.some((line) => line.startsWith('ACTIVE')));
    await waitFor(b, 'a standby opens a round', () => openedRounds(b).some((round) => round.engineEpoch > opened.engineEpoch), 20_000);
    const takeoverMs = Date.now() - killedAt;
    expect(activeOnes()).toHaveLength(1);
    const second = activeOnes()[0] as ServiceProcess;
    const third = standbys.find((each) => each !== second) as ServiceProcess;
    await settle(s, [opened.roundId]);

    // The successor is frozen in the middle of a round that holds bets.
    await waitFor(b, 'a fresh round of the second engine opens', () => !s.placed.some((each) => each.request.roundId === lastOpened(b).roundId) && lastOpened(b).engineEpoch > opened.engineEpoch && Date.now() - lastOpened(b).openedAtMs < 500, 30_000);
    const frozenRound = lastOpened(b);
    const late = place(s, frozenRound.roundId, 'frozen');
    await Promise.all(late.map((each) => each.answer));
    second.freeze();
    const frozenAt = Date.now();
    const eventsAtFreeze = (await b.redis.xlen('shivala:stream:engine-events'));
    await waitFor(b, 'the third candidate opens a round', () => openedRounds(b).some((round) => round.engineEpoch > frozenRound.engineEpoch), 20_000);
    const secondTakeoverMs = Date.now() - frozenAt;
    second.thaw();
    const code = await Promise.race([second.exited, pause(15_000).then(() => -1)]);
    await settle(s, [frozenRound.roundId]);
    await pause(500);
    const result = await audit(s, [first, ...standbys]);
    const afterFreeze = b.tap.engineEvents.slice(eventsAtFreeze).map((entry) => entry.value.engineEpoch);
    report('(b2) three candidates, killed then frozen', { crashedBeforeKill, takeoverMs, secondTakeoverMs, frozenExit: code, second: second.lines, third: third.lines, ...result });
    expect(result.problems).toEqual([]);
    expect(takeoverMs).toBeLessThan(10_000);
    expect(secondTakeoverMs).toBeLessThan(10_000);
    // The frozen engine stopped by itself and none of its writes got through after the freeze.
    expect(code).toBe(3);
    expect(afterFreeze.every((epoch) => epoch > frozenRound.engineEpoch)).toBe(true);
    expect(third.lines.some((line) => line.startsWith('ACTIVE'))).toBe(true);
    expect(third.lines.some((line) => line.startsWith('STOPPED'))).toBe(false);
    // The round of the frozen engine was voided (unless it had time to end), its bets refunded.
    const frozenVoided = result.voided.find((each) => each.roundId === frozenRound.roundId);
    if (!has(b, 'engine.round_crashed', frozenRound.roundId)) {
      expect(frozenVoided).toBeDefined();
    }
  }, QUIET_SERVER_WAIT_MS + 200_000);

  // =========================================================================================
  // (c) D-094 point 2 — after the seed of an interrupted round is public
  // =========================================================================================

  for (const state of ['BETTING', 'RUNNING'] as const) {
    it(`(c) round interrupted in ${state}: the invalidation is WRITTEN (seed public) while the bets service has NOT applied it yet; in that window a player who knows the crash point bets and cashes out — nothing wins, every stake comes back exactly once`, async () => {
      // The bets service does not read the stream: the test carries the events, and holds them.
      // In BETTING the window must open while the bets service still takes bets: a long betting phase.
      const config = Object.freeze({ ...CONFIG, bettingDurationMs: state === 'BETTING' ? 9_000 : CONFIG.bettingDurationMs });
      const s = await open(`c-${state}`, { readers: false, config });
      const { b } = s;
      let gateOpen = true;
      let delivered = 0;
      let delivering: Promise<void> | null = null;
      const anomalies: string[] = [];
      const deliver = async (): Promise<void> => {
        await b.tap.refresh();
        while (gateOpen && delivered < b.tap.engineEvents.length) {
          const entry = b.tap.engineEvents[delivered];
          if (entry === undefined) {
            break;
          }
          const application = await b.bets.applyEngineEvent(entry.value);
          if (application.anomaly) {
            anomalies.push(`${entry.value.type} seq ${String(entry.value.seq)}`);
          }
          delivered += 1;
        }
      };
      b.courier = async () => {
        while (delivering !== null) {
          await delivering;
        }
        delivering = deliver().finally(() => {
          delivering = null;
        });
        await delivering;
      };
      let carrying = true;
      const carrier = (async (): Promise<void> => {
        while (carrying) {
          await b.courier?.().catch(() => undefined);
          await pause(5);
        }
      })();
      try {
        const first = await track(startEngineProcess(b, 1));
        // For RUNNING the long betting phase has to pass: the bets are placed, then the run awaited.
        const { opened, betIds } = await interrupt(s, state, first);
        const crashedBeforeKill = has(b, 'engine.round_crashed', opened.roundId);
        // --- the engine is dead. Requests sent DURING the outage wait in the streams.
        await b.requestCashout({ betId: betIds[1] ?? '', playerId: PLAYERS[1], requestId: `c-outage-cash-${state}` });
        const duringOutage = state === 'BETTING' ? place(s, opened.roundId, 'c-outage', [PLAYERS[3]]) : [];
        await pause(150);
        // --- the bets service stops applying; the new engine writes the invalidation.
        gateOpen = false;
        while (delivering !== null) {
          await delivering;
        }
        const appliedAtGate = delivered;
        const second = await track(startEngineProcess(b, 2));
        if (!crashedBeforeKill) {
          await waitFor(b, 'the invalidation is written', () => has(b, 'engine.round_voided', opened.roundId), 20_000);
        }
        const voided = b.tap.events('engine.round_voided').find((event) => event.roundId === opened.roundId);
        // THE WINDOW: the seed and the crash point are public (stream, public state, broadcast)…
        const publicState = JSON.parse((await b.redis.get('shivala:round:current')) ?? '{}') as { roundId?: string; seed?: string };
        // …and the bets service still holds the round as it was.
        const known = (await b.pool.query<{ state: string }>(`SELECT state FROM rounds WHERE id = $1`, [opened.roundId])).rows[0]?.state;
        // The player who read the crash point tries everything a client can send.
        // A plain bet by a player who has none yet, and a "sure" one: the largest stake, with a
        // target just under the crash point he now knows.
        const plain: PlaceBetRequest = { requestId: `c-window-plain-${state}`, playerId: PLAYERS[0], roundId: opened.roundId, slot: 2, amount: 7_000, autoCashoutCents: null };
        const inWindow = [{ request: plain, answer: b.bets.placeBet(plain) }];
        s.placed.push(...inWindow);
        const sure: PlaceBetRequest = { requestId: `c-window-sure-${state}`, playerId: PLAYERS[3], roundId: opened.roundId, slot: 2, amount: 20_000, autoCashoutCents: Math.max(101, (voided?.crashPointCents ?? 200) - 1) };
        const sureBet = { request: sure, answer: b.bets.placeBet(sure) };
        s.placed.push(sureBet);
        for (const [at, betId] of betIds.entries()) {
          await b.requestCashout({ betId, playerId: PLAYERS[at] ?? '', requestId: `c-window-cash-${state}-${String(at)}` });
          await b.requestCashout({ betId, playerId: PLAYERS[at] ?? '', requestId: `c-window-cash-again-${state}-${String(at)}` });
        }
        await pause(700);
        await b.tap.refresh();
        const debitedInWindow = movementsByBet(b.wallet);
        const windowFacts = {
          roundKnownToBetsAs: known,
          publicStateShowsSeed: publicState.roundId === opened.roundId && publicState.seed === voided?.seed,
          eventsNotApplied: b.tap.engineEvents.length - appliedAtGate,
          debitsOfWindowBets: [...debitedInWindow.entries()].filter(([, entry]) => entry.debit.length > 0).length,
        };
        // --- the bets service applies again, in order.
        gateOpen = true;
        const windowAnswers = await Promise.all([...duringOutage, ...inWindow, sureBet].map((each) => each.answer.then((answer) => (answer.outcome === 'ACCEPTED' ? 'ACCEPTED' : answer.code)).catch(() => 'THROWN')));
        await settle(s, [opened.roundId]);
        await pause(400);
        const result = await audit(s, [first, second]);
        const refusedBets = b.tap.events('engine.bet_refused').filter((event) => event.seq > (voided?.seq ?? Number.MAX_SAFE_INTEGER)).map((event) => event.code);
        // A refused cashout is not a durable event: it is told to the player on the broadcast channel.
        const refusedCashouts = b.tap.broadcast.map((seen) => seen.message as { type: string; code?: string }).filter((message) => /cashout.*reject|reject.*cashout/i.test(message.type)).map((message) => `${message.type}:${message.code ?? ''}`);
        const decidedAfter = b.tap.events('engine.cashout_decided').filter((event) => event.roundId === opened.roundId && event.seq > (voided?.seq ?? Number.MAX_SAFE_INTEGER));
        report(`(c) window after the reveal, ${state}`, { crashedBeforeKill, ...windowFacts, windowAnswers, refusedBetsAfterReveal: refusedBets, refusedCashouts, decidedAfterReveal: decidedAfter.length, anomalies, ...result });
        expect(result.problems).toEqual([]);
        expect(decidedAfter).toEqual([]);
        if (!crashedBeforeKill) {
          // The window was real: the seed was public and the bets service had not applied it.
          expect(windowFacts.publicStateShowsSeed).toBe(true);
          expect(windowFacts.roundKnownToBetsAs).toBe(state);
          expect(windowFacts.eventsNotApplied).toBeGreaterThan(0);
          // The player who bet knowing the crash point ends with exactly what he started with:
          // whatever the answers say, his stakes came back once and nothing was paid to him.
          expect(result.balances[PLAYERS[3]]).toBe(START);
        }
      } finally {
        carrying = false;
        gateOpen = true;
        await carrier;
      }
    }, QUIET_SERVER_WAIT_MS + 180_000);
  }
});
