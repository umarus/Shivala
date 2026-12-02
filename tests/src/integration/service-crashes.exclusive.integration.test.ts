import { createHash } from 'node:crypto';

import { BETS_INTERNAL_API } from '@shivala/protocol';
import type { EngineEvent, PlaceBetRequest, PlaceBetResponse } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { basisPointsToHouseEdge } from '../fairness/fairness-adapter.js';
import { referenceCrashPointCents } from '../fairness/reference.js';
import { QUIET_SERVER_WAIT_MS, FAST_CONFIG, PUBLIC_SALT, movementRuleViolations, movementsByBet, pause, payoutOf, startBench } from './bench.js';
import type { Bench } from './bench.js';
import { callBets, callUntilAnswered, startBetsProcess, startEngineProcess } from './processes.js';
import type { ServiceProcess } from './processes.js';

/**
 * J2-S1 (f) — failures of the services themselves (SPEC §8 "Pannes", SPEC §9 "coupure du moteur
 * à chaque état"). The two services run as REAL PROCESSES (`service-process.ts`) that the test
 * kills with SIGKILL — no clean stop, no simulated exception — or freezes with SIGSTOP, then
 * starts again. Real time, Redis, PostgreSQL, simulated wallet.
 */

const PLAYERS = ['s1-awa', 's1-binta', 's1-cheikh'] as const;
const START = 10_000_000;
/** Betting long enough for a killed process to come back before it closes (a Node process takes about a second to start). */
const CONFIG = Object.freeze({ ...FAST_CONFIG, bettingDurationMs: 2_500, crashedDurationMs: 300, syncIntervalMs: 200, maxMultiplierCents: 1_000 });
const sha256Hex = (hex: string): string => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');

type Of<K extends EngineEvent['type']> = Extract<EngineEvent, { type: K }>;

describe('J2-S1 (f) — the services are really killed and restarted', () => {
  let bench: Bench | null = null;
  const processes: ServiceProcess[] = [];

  afterEach(async () => {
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
  const roundOpened = async (b: Bench, index: number): Promise<Of<'engine.round_opened'>> => {
    await b.until(`round ${String(index)} opens`, () => b.tap.events('engine.round_opened').length > index, 30_000);
    const opened = b.tap.events('engine.round_opened')[index];
    if (opened === undefined) {
      throw new Error('no opening event');
    }
    return opened;
  };
  const has = (b: Bench, type: EngineEvent['type'], roundId: string): boolean => b.tap.engineEvents.some((entry) => entry.value.type === type && entry.value.roundId === roundId);

  it('the BETS SERVICE is killed (SIGKILL) at each state of the round — BETTING with placements in flight, RUNNING with cashouts in flight, CRASHED before the closure — and restarted: every round closes, nothing is applied twice, the books match to the franc', async () => {
    bench = await startBench({ config: CONFIG, players: Object.fromEntries(PLAYERS.map((id) => [id, START])), clock: 'REAL', chainLabel: 'bets-killed', chainLength: 64, withoutEngine: true, betsNodes: 0 });
    const b = bench;
    let bets = await track(startBetsProcess(b, 'bets-p0'));
    await track(startEngineProcess(b, 1));
    const requests: PlaceBetRequest[] = [];
    const kills: string[] = [];
    const ROUNDS = 7;
    const killAndRestart = async (state: string, index: number): Promise<void> => {
      await bets.kill();
      kills.push(state);
      bets = await track(startBetsProcess(b, `bets-p${String(index + 1)}`));
    };

    for (let index = 0; index < ROUNDS; index += 1) {
      const opened = await roundOpened(b, index);
      const state = (['BETTING', 'RUNNING', 'CRASHED', 'BETTING-LATE', 'RUNNING', 'NONE', 'CRASHED'] as const)[index] ?? 'NONE';
      const mine: PlaceBetRequest[] = PLAYERS.flatMap((playerId, at) =>
        ([1, 2] as const).map((slot) => ({
          requestId: `kill-${String(index)}-${playerId}-${String(slot)}`,
          playerId,
          roundId: opened.roundId,
          slot,
          amount: 1_000 * (at + 1) + 137 * slot,
          autoCashoutCents: slot === 1 ? 120 + 15 * at : null,
        })),
      );
      requests.push(...mine);
      if (state === 'BETTING-LATE') {
        // Killed with little betting time left: the process comes back after the close.
        await pause(CONFIG.bettingDurationMs - 600);
      }
      const inFlight = mine.map((request) => callBets<PlaceBetResponse>(bets, BETS_INTERNAL_API.placeBet.path, request));
      if (state === 'BETTING' || state === 'BETTING-LATE') {
        await pause(25);
        await killAndRestart(state, index);
      }
      await Promise.all(inFlight);
      // The gateway replays what got no final answer (same requestId).
      const answers = await Promise.all(mine.map((request) => callUntilAnswered<PlaceBetResponse>(() => bets, BETS_INTERNAL_API.placeBet.path, request)));
      await b.until(`round ${String(index)} starts`, () => has(b, 'engine.round_started', opened.roundId), 30_000);
      // Manual cashouts for the bets without a target, right at the start of the run.
      for (const [at, answer] of answers.entries()) {
        const request = mine[at];
        if (answer.outcome === 'ACCEPTED' && request !== undefined && request.autoCashoutCents === null) {
          await b.requestCashout({ betId: answer.bet.betId, playerId: request.playerId, requestId: `kill-cash-${answer.bet.betId}` });
        }
      }
      if (state === 'RUNNING') {
        await pause(15);
        await killAndRestart(state, index);
      }
      if (state === 'CRASHED') {
        await b.until(`round ${String(index)} crashes`, () => has(b, 'engine.round_crashed', opened.roundId), 30_000);
        await killAndRestart(state, index);
      }
      await b.until(`round ${String(index)} settles`, () => has(b, 'engine.round_settled', opened.roundId), 40_000);
    }
    await b.noPendingMovement(40_000);
    await pause(300);
    await b.tap.refresh();

    // ------------------------------------------------------------------ the tester's books
    const finals = await Promise.all(requests.map((request) => callUntilAnswered<PlaceBetResponse>(() => bets, BETS_INTERNAL_API.placeBet.path, request)));
    const registered = new Set(b.tap.events('engine.bet_registered').map((event) => event.betId));
    const decisions = new Map(b.tap.events('engine.cashout_decided').map((event) => [event.betId, event]));
    const crashOf = new Map(b.tap.events('engine.round_crashed').map((event) => [event.roundId, event]));
    const expected: Record<string, number> = Object.fromEntries(PLAYERS.map((id) => [id, START]));
    const problems: string[] = [];
    const movements = movementsByBet(b.wallet);
    let acceptedCount = 0;
    for (const [at, answer] of finals.entries()) {
      const request = requests[at];
      if (request === undefined) {
        continue;
      }
      const betId = answer.outcome === 'ACCEPTED' ? answer.bet.betId : answer.betId;
      const applied = betId === null ? { debit: [], credit: [], rollback: [] } : (movements.get(betId) ?? { debit: [], credit: [], rollback: [] });
      const played = betId !== null && registered.has(betId);
      if (answer.outcome === 'ACCEPTED') {
        acceptedCount += 1;
        if (!played) {
          problems.push(`${request.requestId}: accepted by the bets service, never registered by the engine`);
        }
        const decision = decisions.get(answer.bet.betId);
        const crash = crashOf.get(request.roundId);
        const payout = decision === undefined ? 0 : payoutOf(request.amount, decision.multiplierCents, CONFIG.maxPayoutPerBet);
        if (decision === undefined && crash !== undefined && request.autoCashoutCents !== null && request.autoCashoutCents <= crash.crashPointCents) {
          problems.push(`${request.requestId}: target ${String(request.autoCashoutCents)} reached (crash ${String(crash.crashPointCents)}) and never cashed`);
        }
        expected[request.playerId] = (expected[request.playerId] ?? 0) - request.amount + payout;
        const wanted = { debit: [request.amount], credit: payout > 0 ? [payout] : [], rollback: [] };
        if (JSON.stringify(applied) !== JSON.stringify(wanted)) {
          problems.push(`${request.requestId} (accepted): wallet ${JSON.stringify(applied)}, expected ${JSON.stringify(wanted)}`);
        }
      } else {
        if (played) {
          problems.push(`${request.requestId}: refused (${answer.code}) by the bets service although the engine played the bet`);
        }
        const net = applied.debit.reduce((sum, amount) => sum + amount, 0) - applied.rollback.reduce((sum, amount) => sum + amount, 0);
        if (net !== 0 || applied.credit.length > 0) {
          problems.push(`${request.requestId} (refused ${answer.code}): wallet ${JSON.stringify(applied)}`);
        }
      }
    }
    process.stderr.write(`[J2-S1 bets killed] ${JSON.stringify({ kills, rounds: ROUNDS, requests: requests.length, accepted: acceptedCount, refused: finals.filter((answer) => answer.outcome === 'REJECTED').map((answer) => (answer.outcome === 'REJECTED' ? answer.code : '')), decisions: decisions.size, balances: Object.fromEntries(PLAYERS.map((id) => [id, b.wallet.ledger.balanceOf(id)])) })}\n`);
    expect(problems).toEqual([]);
    expect(Object.fromEntries(PLAYERS.map((id) => [id, b.wallet.ledger.balanceOf(id)]))).toEqual(expected);
    expect(movementRuleViolations(b.wallet)).toEqual([]);
    const open = await b.pool.query<{ status: string; n: number }>(`SELECT status, count(*)::int AS n FROM bets WHERE status IN ('PENDING', 'ACTIVE') GROUP BY status`);
    expect(open.rows).toEqual([]);
    const states = await b.pool.query<{ state: string; n: number }>(`SELECT state, count(*)::int AS n FROM rounds GROUP BY state ORDER BY state`);
    expect(states.rows.find((row) => row.state === 'SETTLED')?.n).toBeGreaterThanOrEqual(ROUNDS);
    expect(kills.length).toBe(6);
    // On a loaded machine a restarted process comes back after the close more often: fewer bets are played.
    expect(acceptedCount).toBeGreaterThan(ROUNDS);
  }, QUIET_SERVER_WAIT_MS + 240_000);

  // -------------------------------------------------------------------------------------------

  interface EngineKillFacts {
    readonly state: 'BETTING' | 'RUNNING' | 'CRASHED';
    readonly interruptedRoundId: string;
    readonly voided: Of<'engine.round_voided'> | undefined;
    readonly settledInDatabase: boolean;
    readonly betStatuses: Record<string, number>;
    readonly balances: Record<string, number | null>;
    readonly expectedBalances: Record<string, number>;
    readonly stuckStake: number;
    readonly newRoundOpened: boolean;
    readonly seqs: number[];
    readonly epochs: number[];
    readonly chainIndexes: number[];
    readonly movementViolations: string[];
    readonly confirmedCashoutPaid: boolean | null;
  }

  /** One round interrupted by a real kill of the engine in `state`, then a new engine (epoch 2). */
  async function engineKilledIn(state: EngineKillFacts['state']): Promise<EngineKillFacts> {
    bench = await startBench({ config: CONFIG, players: Object.fromEntries(PLAYERS.map((id) => [id, START])), clock: 'REAL', chainLabel: `engine-killed-${state}`, chainLength: 64, withoutEngine: true, betsNodes: 0 });
    const b = bench;
    const bets = await track(startBetsProcess(b, 'bets-p0'));
    const engine = await track(startEngineProcess(b, 1));
    // A first complete round, so that the kill does not hit a brand-new stream.
    const warmUp = await roundOpened(b, 0);
    await b.until('the warm-up round settles', () => has(b, 'engine.round_settled', warmUp.roundId), 40_000);
    const opened = await roundOpened(b, 1);
    const requests: PlaceBetRequest[] = PLAYERS.map((playerId, at) => ({ requestId: `ek-${state}-${playerId}`, playerId, roundId: opened.roundId, slot: 1, amount: 5_000 * (at + 1), autoCashoutCents: null }));
    // The round is announced by the engine before the bets service has applied its opening: a
    // bet sent in that instant is answered ROUND_NOT_FOUND (EC-54) and is replayed, as a client would.
    await b.until('the bets service knows the round', async () => (await b.pool.query(`SELECT 1 FROM rounds WHERE id = $1`, [opened.roundId])).rowCount === 1, 10_000);
    const answers = await Promise.all(requests.map((request) => callUntilAnswered<PlaceBetResponse>(() => bets, BETS_INTERNAL_API.placeBet.path, request)));
    const betIds = answers.map((answer) => (answer.outcome === 'ACCEPTED' ? answer.bet.betId : ''));
    expect(answers.map((answer) => (answer.outcome === 'ACCEPTED' ? 'ACCEPTED' : answer.code))).toEqual(['ACCEPTED', 'ACCEPTED', 'ACCEPTED']);
    let confirmed: Of<'engine.cashout_decided'> | undefined;
    if (state !== 'BETTING') {
      await b.until('the run starts', () => has(b, 'engine.round_started', opened.roundId), 30_000);
      // The first player cashes out at once: a confirmed cashout, which must stay acquired.
      await b.requestCashout({ betId: betIds[0] ?? '', playerId: PLAYERS[0], requestId: `ek-cash-${state}` });
      await b.until('the cashout is decided or the round is over', () => has(b, 'engine.cashout_decided', opened.roundId) || has(b, 'engine.round_crashed', opened.roundId), 10_000);
      confirmed = b.tap.events('engine.cashout_decided').find((event) => event.roundId === opened.roundId);
    }
    if (state === 'CRASHED') {
      await b.until('the round crashes', () => has(b, 'engine.round_crashed', opened.roundId), 30_000);
    }
    const crashedBeforeKill = has(b, 'engine.round_crashed', opened.roundId);
    await engine.kill();
    await pause(200);
    await track(startEngineProcess(b, 2));
    // Give the new engine and the bets service time to deal with the interrupted round.
    await pause(CONFIG.bettingDurationMs + 2_500);
    await b.tap.refresh();
    await b.noPendingMovement(20_000).catch(() => undefined);

    const voided = b.tap.events('engine.round_voided').find((event) => event.roundId === opened.roundId);
    const row = (await b.pool.query<{ state: string }>(`SELECT state FROM rounds WHERE id = $1`, [opened.roundId])).rows[0];
    const statuses = await b.pool.query<{ status: string; n: number }>(`SELECT status, count(*)::int AS n FROM bets WHERE round_id = $1 GROUP BY status`, [opened.roundId]);
    const expectedBalances: Record<string, number> = Object.fromEntries(PLAYERS.map((id) => [id, START]));
    const confirmedPayout = confirmed === undefined ? 0 : payoutOf(requests[0]?.amount ?? 0, confirmed.multiplierCents, CONFIG.maxPayoutPerBet);
    // SPEC §8: confirmed cashouts are acquired; active bets are refunded; unless the round had
    // already crashed, in which case the bets not cashed are simply lost.
    requests.forEach((request, at) => {
      const cashed = at === 0 && confirmed !== undefined;
      if (cashed) {
        expectedBalances[request.playerId] = START - request.amount + confirmedPayout;
      } else if (crashedBeforeKill) {
        expectedBalances[request.playerId] = START - request.amount;
      }
    });
    const balances = Object.fromEntries(PLAYERS.map((id) => [id, b.wallet.ledger.balanceOf(id)]));
    const all = b.tap.engineEvents.map((entry) => entry.value);
    const facts: EngineKillFacts = {
      state,
      interruptedRoundId: opened.roundId,
      voided,
      settledInDatabase: row?.state === 'SETTLED',
      betStatuses: Object.fromEntries(statuses.rows.map((each) => [each.status, each.n])),
      balances,
      expectedBalances,
      stuckStake: PLAYERS.reduce((sum, id) => sum + ((expectedBalances[id] ?? 0) - (balances[id] ?? 0)), 0),
      newRoundOpened: b.tap.events('engine.round_opened').some((event) => event.engineEpoch === 2),
      seqs: all.map((event) => event.seq),
      epochs: all.map((event) => event.engineEpoch),
      chainIndexes: b.tap.events('engine.round_opened').map((event) => event.chainIndex),
      movementViolations: movementRuleViolations(b.wallet),
      confirmedCashoutPaid: confirmed === undefined ? null : JSON.stringify(movementsByBet(b.wallet).get(betIds[0] ?? '')?.credit) === JSON.stringify(confirmedPayout > 0 ? [confirmedPayout] : []),
    };
    process.stderr.write(`[J2-S1 engine killed in ${state}] ${JSON.stringify({ ...facts, seqs: facts.seqs.length, voided: facts.voided === undefined ? null : { reason: facts.voided.reason, voidedInState: facts.voided.voidedInState } })}\n`);
    return facts;
  }

  for (const state of ['BETTING', 'RUNNING', 'CRASHED'] as const) {
    it(`the ENGINE is killed (SIGKILL) in ${state} and a new engine starts under the next epoch: what held before the takeover existed and still holds — numbering without gap nor duplicate, a seed never reused, a new round opened, a confirmed cashout paid once, nothing paid twice`, async () => {
      const facts = await engineKilledIn(state);
      expect(facts.newRoundOpened).toBe(true);
      expect(facts.seqs).toEqual(facts.seqs.map((_, at) => at + 1));
      expect([...facts.epochs].sort((a, b) => a - b)).toEqual(facts.epochs);
      expect(facts.chainIndexes).toEqual(facts.chainIndexes.map((_, at) => at));
      expect(facts.movementViolations).toEqual([]);
      if (facts.confirmedCashoutPaid !== null) {
        expect(facts.confirmedCashoutPaid).toBe(true);
      }
      // No player ever holds MORE than the rules give.
      for (const [playerId, balance] of Object.entries(facts.balances)) {
        expect(balance ?? 0, playerId).toBeLessThanOrEqual(facts.expectedBalances[playerId] ?? 0);
      }
      if (facts.voided !== undefined) {
        // The seed of a voided round is revealed all the same, and it is the right one.
        expect(facts.voided.crashPointCents).toBe(referenceCrashPointCents(facts.voided.seed, PUBLIC_SALT, basisPointsToHouseEdge(CONFIG.houseEdgeBps), CONFIG.maxMultiplierCents));
        expect(sha256Hex(facts.voided.seed)).toHaveLength(64);
      }
    }, QUIET_SERVER_WAIT_MS + 120_000);
  }

  for (const state of ['BETTING', 'RUNNING'] as const) {
    // J3-S0: `it.fails` until J3-K1; flipped by the coordinator, body unchanged; read again with
    // the fix (`redis/recovery.ts`, the takeover of `round-machine.ts`) and CONFIRMED CLOSED. The
    // attacks on the takeover itself are in takeover.exclusive.integration.test.ts.
    it(`EC-52 CLOSED (J3-K1, confirmed J3-S0) — SPEC §8: engine killed in ${state}, then restarted: the interrupted round is voided, its seed revealed, its active bets refunded, and no round is left blocked`, async () => {
      const facts = await engineKilledIn(state);
      expect(facts.voided, 'the interrupted round is voided by a durable event').toBeDefined();
      expect(facts.betStatuses['ACTIVE'] ?? 0, 'no bet is left ACTIVE in a round nobody plays').toBe(0);
      expect(facts.balances, 'active bets are refunded, confirmed cashouts are acquired').toEqual(facts.expectedBalances);
      expect(facts.settledInDatabase, 'the interrupted round is settled').toBe(true);
    }, QUIET_SERVER_WAIT_MS + 120_000);
  }

  it('EC-53 CLOSED (J3-K1, confirmed J3-S0) — engine killed in CRASHED (after the crash, before the settlement), then restarted: the round ends SETTLED, without being voided, and its money is right', async () => {
    const facts = await engineKilledIn('CRASHED');
    // The money of that round is right (checked by the test above); its state is not closed.
    expect(facts.balances).toEqual(facts.expectedBalances);
    expect(facts.settledInDatabase).toBe(true);
    // J3-S0: an outcome already written is never replaced by an invalidation, and the losers stay lost.
    expect(facts.voided).toBeUndefined();
    expect(facts.betStatuses['REFUNDED'] ?? 0).toBe(0);
    expect(facts.betStatuses['ACTIVE'] ?? 0).toBe(0);
  }, QUIET_SERVER_WAIT_MS + 120_000);

  it('EC-32 — two engines at once: the first is FROZEN (SIGSTOP), a second takes the next epoch, the first is released (SIGCONT): none of its writes gets through, it stops by itself, and the events stay one sequence', async () => {
    bench = await startBench({ config: { ...CONFIG, bettingDurationMs: 600 }, players: Object.fromEntries(PLAYERS.map((id) => [id, START])), clock: 'REAL', chainLabel: 'two-engines', chainLength: 64, withoutEngine: true, betsNodes: 0 });
    const b = bench;
    await track(startBetsProcess(b, 'bets-p0'));
    const first = await track(startEngineProcess(b, 1));
    await roundOpened(b, 0);
    await b.until('the first round settles', () => b.tap.events('engine.round_settled').length > 0, 40_000);
    await roundOpened(b, 1);
    first.freeze();
    await pause(100);
    const second = await track(startEngineProcess(b, 2));
    await b.until('the second engine opens a round', () => b.tap.events('engine.round_opened').some((event) => event.engineEpoch === 2), 20_000);
    const lengthAtRelease = b.tap.engineEvents.length;
    first.thaw();
    const code = await Promise.race([first.exited, pause(10_000).then(() => -1)]);
    await pause(1_500);
    await b.tap.refresh();
    const all = b.tap.engineEvents.map((entry) => entry.value);
    process.stderr.write(`[J2-S1 two engines] ${JSON.stringify({ firstEngine: first.lines, exitCode: code, eventsAtRelease: lengthAtRelease, events: all.length, epochs: [...new Set(all.map((event) => event.engineEpoch))], secondEngine: second.lines })}\n`);
    // The deposed engine stopped by itself, saying why.
    expect(code).toBe(3);
    expect(first.lines.some((line) => line.startsWith('STOPPED'))).toBe(true);
    // Nothing it wrote after the takeover is in the stream: epochs never go back, seq has no gap nor duplicate.
    expect(all.map((event) => event.seq)).toEqual(all.map((_, at) => at + 1));
    const epochs = all.map((event) => event.engineEpoch);
    expect([...epochs].sort((a, b) => a - b)).toEqual(epochs);
    expect(all.slice(lengthAtRelease).every((event) => event.engineEpoch === 2)).toBe(true);
    // A seed is used once: chain indexes strictly increase across the takeover.
    const indexes = b.tap.events('engine.round_opened').map((event) => event.chainIndex);
    expect(indexes).toEqual(indexes.map((_, at) => at));
    // The public state belongs to the engine in charge.
    const snapshot = JSON.parse((await b.redis.get('shivala:round:current')) ?? '{}') as { roundId?: string };
    expect(b.tap.events('engine.round_opened').filter((event) => event.engineEpoch === 2).map((event) => event.roundId)).toContain(snapshot.roundId);
    // The second engine keeps playing.
    expect(second.lines.some((line) => line.startsWith('STOPPED'))).toBe(false);
  }, QUIET_SERVER_WAIT_MS + 120_000);
});
