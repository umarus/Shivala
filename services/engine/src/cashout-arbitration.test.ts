import { elapsedMsToReach, multiplierCentsAt } from '@shivala/fairness';
import { TEST_GAME_CONFIG } from '@shivala/protocol';
import type { EngineEvent, GameConfig, GatewayCashoutRequested, ServerMessage } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { buildCashoutSchedule, thresholdOf } from './cashout-schedule.js';
import type { EngineOutput } from './output.js';
import {
  betPlaced,
  cancelRequested,
  crashPointOf,
  createTestEngine,
  fictitiousSeed,
  findSeed,
  scriptedSeedSource,
} from './testing/fixtures.js';
import type { TestEngine } from './testing/fixtures.js';
import { ManualClock } from './testing/manual-clock.js';

/**
 * Cashout arbitration (PLAN J2-K2; SPEC §8; D-013, D-019, D-020, D-021, D-022, D-032, D-054,
 * D-064). Simulated clock, no real waiting. The engine moves no money: a decision is a
 * multiplier in an `engine.cashout_decided` event.
 */

const K = TEST_GAME_CONFIG.growthRatePerMs;
const BETTING_MS = TEST_GAME_CONFIG.bettingDurationMs;
const ROUND = 'r-000001';

type Decision = Extract<EngineEvent, { type: 'engine.cashout_decided' }>;
type Rejection = Extract<ServerMessage, { type: 'bet.cashout_rejected' }>;

function scripted(seeds: readonly string[], config: Partial<GameConfig> = {}): TestEngine {
  return createTestEngine({ seedSource: scriptedSeedSource([...seeds, fictitiousSeed('arbitration-next')]), config });
}

function cashout(betId: string, requestId = `req-${betId}`, playerId = 'player-1'): GatewayCashoutRequested {
  return { type: 'gateway.cashout_requested', requestId, playerId, betId, gatewayReceivedAtMs: 1_893_456_000_000 };
}

function decisions(engine: TestEngine): Decision[] {
  return engine.output.events.filter((event): event is Decision => event.type === 'engine.cashout_decided');
}

/** Refusals with their audience: `[playerId, betId, requestId, code]`. */
function rejections(engine: TestEngine): [string, string, string, string][] {
  return engine.output.outputs.flatMap((output): [string, string, string, string][] => {
    if (output.kind !== 'BROADCAST' || output.envelope.message.type !== 'bet.cashout_rejected') return [];
    const { audience } = output.envelope;
    const message: Rejection = output.envelope.message;
    return [[audience.kind === 'PLAYER' ? audience.playerId : 'ALL', message.betId, message.requestId, message.code]];
  });
}

function label(output: EngineOutput): string {
  switch (output.kind) {
    case 'CHAIN_CURSOR':
      return 'cursor';
    case 'EVENT':
      return output.event.type;
    case 'SNAPSHOT':
      return `snapshot:${output.snapshot.state}`;
    case 'BROADCAST':
      return output.envelope.message.type;
  }
}

/** Moves the clock to `elapsedMs` after the start of the run, without telling the machine. */
function clockAtRun(engine: TestEngine, elapsedMs: number): void {
  engine.clock.advanceTo(BETTING_MS + elapsedMs);
}

function tickAtRun(engine: TestEngine, elapsedMs: number): void {
  clockAtRun(engine, elapsedMs);
  engine.machine.tick();
}

/** A started engine with the given bets registered during BETTING. */
function running(seed: string, bets: readonly Parameters<typeof betPlaced>[], config: Partial<GameConfig> = {}): TestEngine {
  const engine = scripted([seed], config);
  engine.machine.start();
  for (const bet of bets) engine.machine.handle(betPlaced(...bet));
  return engine;
}

describe('cashout arbitration — manual cashout (SPEC §8, D-013)', () => {
  const seed = findSeed((cents) => cents >= 300 && cents <= 600);
  const crashPointCents = crashPointOf(seed);
  const crashMs = elapsedMsToReach(crashPointCents, K);

  it('a request received 1 ms before the crash instant is accepted, 1 ms after it is refused (SPEC §8)', () => {
    const before = running(seed, [[ROUND, 'b-1']]);
    clockAtRun(before, crashMs - 1);
    before.machine.handle(cashout('b-1'));
    expect(decisions(before)).toHaveLength(1);
    expect(decisions(before)[0]).toMatchObject({ betId: 'b-1', playerId: 'player-1', kind: 'MANUAL', requestId: 'req-b-1' });
    expect(rejections(before)).toEqual([]);

    const after = running(seed, [[ROUND, 'b-1']]);
    clockAtRun(after, crashMs + 1);
    after.machine.handle(cashout('b-1'));
    expect(decisions(after)).toEqual([]);
    expect(rejections(after)).toEqual([['player-1', 'b-1', 'req-b-1', 'CASHOUT_TOO_LATE']]);
  });

  it('the crash instant itself is too late; the last instant before it is not', () => {
    // The run starts at 0 on this clock, so that the elapsed time is exactly the instant asked.
    const at = createTestEngine({ seedSource: scriptedSeedSource([seed]), clock: new ManualClock({ startMs: -BETTING_MS }) });
    at.machine.start();
    at.machine.handle(betPlaced(ROUND, 'b-1'));
    at.clock.advanceTo(crashMs);
    at.machine.handle(cashout('b-1'));
    expect(decisions(at)).toEqual([]);
    expect(rejections(at).map((entry) => entry[3])).toEqual(['CASHOUT_TOO_LATE']);

    const justBefore = createTestEngine({ seedSource: scriptedSeedSource([seed]), clock: new ManualClock({ startMs: -BETTING_MS }) });
    justBefore.machine.start();
    justBefore.machine.handle(betPlaced(ROUND, 'b-1'));
    justBefore.clock.advanceTo(crashMs - crashMs * Number.EPSILON);
    justBefore.machine.handle(cashout('b-1'));
    expect(decisions(justBefore)).toHaveLength(1);
    expect(decisions(justBefore)[0]?.multiplierCents).toBeLessThanOrEqual(crashPointCents);
  });

  it('the multiplier is the curve at the reception time, rounded down to the hundredth (D-013, D-021)', () => {
    for (const elapsedMs of [0, 1, 5_000, 5_000.75, 9_999.999, crashMs / 2, crashMs - 0.25]) {
      const engine = running(seed, [[ROUND, 'b-1']]);
      // No tick between the start and the request: the reception time is the one of `handle`.
      clockAtRun(engine, elapsedMs);
      engine.machine.handle(cashout('b-1'));
      const [decision] = decisions(engine);
      expect(decision?.multiplierCents).toBe(multiplierCentsAt(elapsedMs, K));
      expect(decision?.multiplierCents).toBe(Math.floor(Math.exp(K * elapsedMs) * 100));
      expect(decision?.elapsedMs).toBe(elapsedMs);
    }
    // 5 000 ms: exp(0.3) = 1.3498...: 1.34x, never 1.35x.
    expect(multiplierCentsAt(5_000, K)).toBe(134);
  });

  it('the time that counts is the reception time, not the time of the last tick, and nothing in the command moves it', () => {
    const engine = running(seed, [[ROUND, 'b-1']]);
    tickAtRun(engine, 1_000);
    clockAtRun(engine, 4_321.5);
    engine.machine.handle({ ...cashout('b-1'), gatewayReceivedAtMs: 1 });
    expect(decisions(engine)[0]?.elapsedMs).toBe(4_321.5);
    expect(decisions(engine)[0]?.multiplierCents).toBe(multiplierCentsAt(4_321.5, K));
  });

  it('the same requestId twice gives one decision, and nothing more is sent (idempotence)', () => {
    const engine = running(seed, [[ROUND, 'b-1']]);
    clockAtRun(engine, 2_000);
    engine.machine.handle(cashout('b-1', 'req-A'));
    const outputs = engine.output.outputs.length;
    clockAtRun(engine, 3_000);
    engine.machine.handle(cashout('b-1', 'req-A'));
    engine.machine.handle(cashout('b-1', 'req-A'));
    expect(engine.output.outputs).toHaveLength(outputs);
    expect(decisions(engine)).toHaveLength(1);
    expect(decisions(engine)[0]).toMatchObject({ requestId: 'req-A', elapsedMs: 2_000, multiplierCents: multiplierCentsAt(2_000, K) });
    expect(rejections(engine)).toEqual([]);
  });

  it('a bet is cashed out once: another request on a cashed bet is refused BET_NOT_ACTIVE, and that refusal is repeated as is', () => {
    const engine = running(seed, [[ROUND, 'b-1']]);
    clockAtRun(engine, 2_000);
    engine.machine.handle(cashout('b-1', 'req-A'));
    engine.machine.handle(cashout('b-1', 'req-B'));
    engine.machine.handle(cashout('b-1', 'req-B'));
    expect(decisions(engine)).toHaveLength(1);
    expect(rejections(engine)).toEqual([
      ['player-1', 'b-1', 'req-B', 'BET_NOT_ACTIVE'],
      ['player-1', 'b-1', 'req-B', 'BET_NOT_ACTIVE'],
    ]);
  });

  it('a refused request replayed later gets the same refusal, never a decision taken at the time of the replay', () => {
    const engine = running(seed, [[ROUND, 'b-1']]);
    engine.clock.advanceTo(3_000);
    engine.machine.handle(cashout('b-1', 'req-early'));
    clockAtRun(engine, 2_000);
    engine.machine.handle(cashout('b-1', 'req-early'));
    expect(decisions(engine)).toEqual([]);
    expect(rejections(engine).map((entry) => entry[3])).toEqual(['ROUND_NOT_RUNNING', 'ROUND_NOT_RUNNING']);
    // A new request of the player is arbitrated normally.
    engine.machine.handle(cashout('b-1', 'req-now'));
    expect(decisions(engine)).toHaveLength(1);
  });

  it('typed refusals: unknown bet, bet of another player, withdrawn bet, round not RUNNING', () => {
    const engine = running(seed, [
      [ROUND, 'b-1'],
      [ROUND, 'b-2', { playerId: 'player-2' }],
      [ROUND, 'b-3'],
    ]);
    engine.machine.handle(cancelRequested(ROUND, 'b-3'));
    engine.machine.handle(cashout('b-1', 'req-betting'));
    clockAtRun(engine, 1_000);
    engine.machine.handle(cashout('b-unknown', 'req-unknown'));
    engine.machine.handle(cashout('b-2', 'req-foreign', 'player-1'));
    engine.machine.handle(cashout('b-3', 'req-withdrawn'));
    expect(rejections(engine)).toEqual([
      ['player-1', 'b-1', 'req-betting', 'ROUND_NOT_RUNNING'],
      ['player-1', 'b-unknown', 'req-unknown', 'BET_NOT_FOUND'],
      // Unknown and not-yours are the same answer, and it goes to the player who asked.
      ['player-1', 'b-2', 'req-foreign', 'BET_NOT_FOUND'],
      ['player-1', 'b-3', 'req-withdrawn', 'BET_NOT_ACTIVE'],
    ]);
    expect(decisions(engine)).toEqual([]);
    // The bet of player-2 is untouched: its owner can cash it out.
    engine.machine.handle(cashout('b-2', 'req-owner', 'player-2'));
    expect(decisions(engine).map((decision) => [decision.betId, decision.playerId])).toEqual([['b-2', 'player-2']]);
  });

  it('a voided round decides nothing more: ROUND_NOT_RUNNING; a decision taken before the void stands', () => {
    const engine = running(seed, [
      [ROUND, 'b-1'],
      [ROUND, 'b-2', { slot: 2 }],
    ]);
    clockAtRun(engine, 1_000);
    engine.machine.handle(cashout('b-1'));
    engine.machine.abortRound();
    engine.machine.handle(cashout('b-2'));
    expect(decisions(engine).map((decision) => decision.betId)).toEqual(['b-1']);
    expect(rejections(engine)).toEqual([['player-1', 'b-2', 'req-b-2', 'ROUND_NOT_RUNNING']]);
    const types = engine.output.events.map((event) => event.type);
    expect(types.indexOf('engine.cashout_decided')).toBeLessThan(types.indexOf('engine.round_voided'));
  });

  it('CASHOUT_TOO_LATE is only ever sent after the machine itself has emitted the crash (PROTOCOL §6.3)', () => {
    const engine = running(seed, [[ROUND, 'b-1']]);
    // No tick since the start: the request is the first thing that notices the crash.
    clockAtRun(engine, crashMs + 0.001);
    engine.machine.handle(cashout('b-1'));
    const labels = engine.output.outputs.map(label);
    expect(labels.slice(-4)).toEqual(['engine.round_crashed', 'snapshot:CRASHED', 'round.crashed', 'bet.cashout_rejected']);
    // After the round is settled its bets are gone: a late request finds nothing.
    engine.machine.handle({ type: 'bets.round_closed', eventId: `bets.round_closed:${ROUND}`, roundId: ROUND, emittedAtMs: 1, voided: false });
    clockAtRun(engine, crashMs + 10_000);
    engine.machine.handle(cashout('b-1', 'req-next-round'));
    expect(rejections(engine).at(-1)).toEqual(['player-1', 'b-1', 'req-next-round', 'BET_NOT_FOUND']);
  });

  it('a refusal reaches the player who asked and nobody else (D-053)', () => {
    const engine = running(seed, [[ROUND, 'b-1']]);
    engine.machine.handle(cashout('b-1', 'req-x', 'player-9'));
    const refusals = engine.output.outputs.filter((output) => output.kind === 'BROADCAST' && output.envelope.message.type === 'bet.cashout_rejected');
    expect(refusals).toEqual([
      {
        kind: 'BROADCAST',
        envelope: {
          audience: { kind: 'PLAYER', playerId: 'player-9' },
          message: { type: 'bet.cashout_rejected', betId: 'b-1', requestId: 'req-x', code: 'BET_NOT_FOUND' },
        },
      },
    ]);
  });
});

describe('cashout arbitration — automatic cashout (SPEC §8, D-020, D-022)', () => {
  it('an auto-cashout at 2.00x is decided at exactly 200 hundredths, with no request and nobody connected', () => {
    const seed = findSeed((cents) => cents > 450);
    const engine = running(seed, [[ROUND, 'b-1', { autoCashoutCents: 200 }]]);
    const reachMs = elapsedMsToReach(200, K);
    tickAtRun(engine, reachMs - 0.5);
    expect(decisions(engine)).toEqual([]);
    // The tick that notices it comes late: the decision is at the target all the same.
    tickAtRun(engine, reachMs + 37.25);
    expect(decisions(engine)).toHaveLength(1);
    expect(decisions(engine)[0]).toMatchObject({
      eventId: `engine.cashout_decided:${ROUND}:b-1`,
      betId: 'b-1',
      playerId: 'player-1',
      kind: 'AUTO',
      multiplierCents: 200,
      elapsedMs: reachMs,
      requestId: null,
    });
    // Once, however many ticks follow.
    tickAtRun(engine, reachMs + 500);
    tickAtRun(engine, reachMs + 1_000);
    expect(decisions(engine)).toHaveLength(1);
    expect(engine.machine.status.registeredBetCount).toBe(0);
  });

  it('a target equal to the crash point is won; one hundredth above it is lost (D-020)', () => {
    const seed = findSeed((cents) => cents >= 150 && cents <= 900);
    const crashPointCents = crashPointOf(seed);
    const engine = running(seed, [
      [ROUND, 'b-equal', { autoCashoutCents: crashPointCents }],
      [ROUND, 'b-above', { autoCashoutCents: crashPointCents + 1, slot: 2 }],
      [ROUND, 'b-below', { autoCashoutCents: crashPointCents - 1, playerId: 'player-2' }],
    ]);
    tickAtRun(engine, 10_000_000);
    expect(decisions(engine).map((decision) => [decision.betId, decision.kind, decision.multiplierCents])).toEqual([
      ['b-below', 'AUTO', crashPointCents - 1],
      ['b-equal', 'AUTO', crashPointCents],
    ]);
    // The decisions precede the crash of their round in the stream; the losing bet has no event.
    const types = engine.output.events.map((event) => event.type);
    expect(types.slice(types.indexOf('engine.round_started') + 1, types.indexOf('engine.round_crashed') + 1)).toEqual([
      'engine.cashout_decided',
      'engine.cashout_decided',
      'engine.round_crashed',
    ]);
    expect(decisions(engine).every((decision) => decision.elapsedMs <= elapsedMsToReach(crashPointCents, K))).toBe(true);
  });

  it('a target equal to the crash point is not announced before the crash instant: the decision comes with the crash', () => {
    const seed = findSeed((cents) => cents >= 150 && cents <= 900);
    const crashPointCents = crashPointOf(seed);
    const crashMs = elapsedMsToReach(crashPointCents, K);
    const engine = running(seed, [[ROUND, 'b-equal', { autoCashoutCents: crashPointCents }]]);
    tickAtRun(engine, crashMs - 1e-6);
    expect(decisions(engine)).toEqual([]);
    expect(engine.machine.status.phase).toBe('RUNNING');
    // (A margin of a millionth of a millisecond: the clock adds the betting window in floating point.)
    tickAtRun(engine, crashMs + 1e-6);
    expect(decisions(engine)).toHaveLength(1);
    expect(engine.machine.status.phase).toBe('CRASHED');
  });

  it('in a round at 1.00x every bet is lost: no decision of any kind (R-4, D-022)', () => {
    const seed = findSeed((cents) => cents === 100);
    const engine = running(seed, [
      [ROUND, 'b-1', { autoCashoutCents: 101 }],
      [ROUND, 'b-2', { slot: 2, forcedCashoutCents: 100 }],
      [ROUND, 'b-3', { playerId: 'player-2' }],
    ]);
    engine.clock.advanceTo(BETTING_MS);
    engine.machine.handle(cashout('b-3', 'req-3', 'player-2'));
    tickAtRun(engine, 1_000);
    expect(decisions(engine)).toEqual([]);
    expect(rejections(engine)).toEqual([['player-2', 'b-3', 'req-3', 'CASHOUT_TOO_LATE']]);
    const crashed = engine.output.events.find((event) => event.type === 'engine.round_crashed');
    expect(crashed).toMatchObject({ crashPointCents: 100, elapsedMs: 0 });
  });

  it('a manual request received after the target was reached finds the bet already cashed at its target', () => {
    const seed = findSeed((cents) => cents > 450);
    const engine = running(seed, [[ROUND, 'b-1', { autoCashoutCents: 200 }]]);
    // No tick since the start: the request itself brings the round up to the reception time.
    clockAtRun(engine, elapsedMsToReach(300, K));
    engine.machine.handle(cashout('b-1'));
    expect(decisions(engine).map((decision) => [decision.kind, decision.multiplierCents])).toEqual([['AUTO', 200]]);
    expect(rejections(engine).map((entry) => entry[3])).toEqual(['BET_NOT_ACTIVE']);
  });

  it('a manual cashout before the target wins at the curve, and the target is then never applied', () => {
    const seed = findSeed((cents) => cents > 450);
    const engine = running(seed, [[ROUND, 'b-1', { autoCashoutCents: 200 }]]);
    clockAtRun(engine, 3_000);
    engine.machine.handle(cashout('b-1'));
    tickAtRun(engine, 10_000_000);
    expect(decisions(engine).map((decision) => [decision.kind, decision.multiplierCents])).toEqual([['MANUAL', multiplierCentsAt(3_000, K)]]);
    expect(multiplierCentsAt(3_000, K)).toBeLessThan(200);
  });
});

describe('cashout arbitration — forced cashouts (D-019, D-032)', () => {
  it('the maximum payout is reached: one MAX_PAYOUT decision at the threshold given by the bets service, once (D-032)', () => {
    const seed = findSeed((cents) => cents > 700);
    const engine = running(seed, [[ROUND, 'b-1', { amount: 1_000_000, forcedCashoutCents: 500 }]]);
    const reachMs = elapsedMsToReach(500, K);
    tickAtRun(engine, reachMs - 1);
    expect(decisions(engine)).toEqual([]);
    tickAtRun(engine, reachMs);
    tickAtRun(engine, reachMs + 250);
    tickAtRun(engine, 10_000_000);
    expect(decisions(engine)).toHaveLength(1);
    expect(decisions(engine)[0]).toMatchObject({ betId: 'b-1', kind: 'MAX_PAYOUT', multiplierCents: 500, elapsedMs: reachMs, requestId: null });
  });

  it('the maximum payout reached before the target wins over it; at the same multiplier the target is applied (GAME-RULES §6)', () => {
    expect(thresholdOf({ betId: 'b', playerId: 'p', slot: 1, amount: 1, autoCashoutCents: 800, forcedCashoutCents: 500 })).toEqual({ kind: 'MAX_PAYOUT', multiplierCents: 500 });
    expect(thresholdOf({ betId: 'b', playerId: 'p', slot: 1, amount: 1, autoCashoutCents: 500, forcedCashoutCents: 500 })).toEqual({ kind: 'AUTO', multiplierCents: 500 });
    expect(thresholdOf({ betId: 'b', playerId: 'p', slot: 1, amount: 1, autoCashoutCents: 300, forcedCashoutCents: 500 })).toEqual({ kind: 'AUTO', multiplierCents: 300 });
    expect(thresholdOf({ betId: 'b', playerId: 'p', slot: 1, amount: 1, autoCashoutCents: null, forcedCashoutCents: 500 })).toEqual({ kind: 'MAX_PAYOUT', multiplierCents: 500 });

    const seed = findSeed((cents) => cents > 900);
    const engine = running(seed, [
      [ROUND, 'b-forced', { autoCashoutCents: 800, forcedCashoutCents: 500 }],
      [ROUND, 'b-tie', { autoCashoutCents: 500, forcedCashoutCents: 500, slot: 2 }],
      [ROUND, 'b-auto', { autoCashoutCents: 300, forcedCashoutCents: 500, playerId: 'player-2' }],
    ]);
    tickAtRun(engine, elapsedMsToReach(850, K));
    expect(decisions(engine).map((decision) => [decision.betId, decision.kind, decision.multiplierCents])).toEqual([
      ['b-auto', 'AUTO', 300],
      ['b-forced', 'MAX_PAYOUT', 500],
      ['b-tie', 'AUTO', 500],
    ]);
  });

  it('a round that reaches the maximum multiplier cashes out every bet still active at that multiplier (D-019)', () => {
    const config = { maxMultiplierCents: 300 };
    const seed = findSeed((cents) => cents === 300, { ...TEST_GAME_CONFIG, ...config });
    const engine = running(
      seed,
      [
        [ROUND, 'b-plain'],
        [ROUND, 'b-auto-at-max', { autoCashoutCents: 300, slot: 2 }],
        [ROUND, 'b-auto-below', { autoCashoutCents: 250, playerId: 'player-2' }],
        [ROUND, 'b-manual', { playerId: 'player-3' }],
        [ROUND, 'b-forced-at-max', { playerId: 'player-4', forcedCashoutCents: 300 }],
      ],
      config,
    );
    clockAtRun(engine, 2_000);
    engine.machine.handle(cashout('b-manual', 'req-m', 'player-3'));
    tickAtRun(engine, 10_000_000);
    expect(decisions(engine).map((decision) => [decision.betId, decision.kind, decision.multiplierCents])).toEqual([
      ['b-manual', 'MANUAL', multiplierCentsAt(2_000, K)],
      ['b-auto-below', 'AUTO', 250],
      ['b-auto-at-max', 'AUTO', 300],
      ['b-forced-at-max', 'MAX_PAYOUT', 300],
      ['b-plain', 'MAX_MULTIPLIER', 300],
    ]);
    // No bet is lost in a round that reaches its maximum, and every decision precedes the crash.
    expect(engine.machine.status.registeredBetCount).toBe(0);
    expect(engine.output.events.findLast((event) => event.type === 'engine.cashout_decided')?.seq).toBeLessThan(
      engine.output.events.find((event) => event.type === 'engine.round_crashed')?.seq ?? 0,
    );
  });

  it('below the maximum multiplier a bet without threshold reached is lost: no forced decision', () => {
    const seed = findSeed((cents) => cents >= 200 && cents < 400);
    const engine = running(seed, [[ROUND, 'b-1'], [ROUND, 'b-2', { autoCashoutCents: 1_000, slot: 2 }]]);
    tickAtRun(engine, 10_000_000);
    expect(decisions(engine)).toEqual([]);
    expect(engine.machine.status.registeredBetCount).toBe(2);
  });
});

describe('cashout arbitration — registry of the round (D-054, D-064)', () => {
  it('registered, withdrawn, registered again by the same player on the same slot: the second bet plays and is cashed out (D-054)', () => {
    const seed = findSeed((cents) => cents > 450);
    const engine = scripted([seed]);
    engine.machine.start();
    engine.machine.handle(betPlaced(ROUND, 'b-first', { slot: 1 }));
    engine.machine.handle(cancelRequested(ROUND, 'b-first'));
    engine.machine.handle(betPlaced(ROUND, 'b-second', { slot: 1, autoCashoutCents: 300 }));
    expect(engine.output.events.slice(-3).map((event) => event.type)).toEqual([
      'engine.bet_registered',
      'engine.bet_unregistered',
      'engine.bet_registered',
    ]);
    clockAtRun(engine, 1_500);
    engine.machine.handle(cashout('b-first', 'req-1'));
    engine.machine.handle(cashout('b-second', 'req-2'));
    expect(rejections(engine)).toEqual([['player-1', 'b-first', 'req-1', 'BET_NOT_ACTIVE']]);
    expect(decisions(engine).map((decision) => [decision.betId, decision.kind])).toEqual([['b-second', 'MANUAL']]);
    const started = engine.output.events.find((event) => event.type === 'engine.round_started');
    expect(started).toMatchObject({ registeredBetCount: 1 });
  });

  it('the same bets.bet_placed read three times gets one answer (D-064, S-5)', () => {
    const engine = scripted([findSeed((cents) => cents > 450)]);
    engine.machine.start();
    for (let i = 0; i < 3; i += 1) engine.machine.handle(betPlaced(ROUND, 'b-1'));
    const answers = engine.output.events.filter((event) => 'betId' in event && event.betId === 'b-1');
    expect(answers.map((event) => event.type)).toEqual(['engine.bet_registered']);
    // Read again after the start, and after its cashout: still nothing more.
    clockAtRun(engine, 1_000);
    engine.machine.handle(betPlaced(ROUND, 'b-1'));
    engine.machine.handle(cashout('b-1'));
    engine.machine.handle(betPlaced(ROUND, 'b-1'));
    expect(engine.output.events.filter((event) => 'betId' in event && event.betId === 'b-1').map((event) => event.type)).toEqual([
      'engine.bet_registered',
      'engine.cashout_decided',
    ]);
  });

  it('a bets.bet_placed read for the first time after the start is refused, once (D-064, S-5)', () => {
    const engine = scripted([findSeed((cents) => cents > 450)]);
    engine.machine.start();
    clockAtRun(engine, 500);
    for (let i = 0; i < 3; i += 1) engine.machine.handle(betPlaced(ROUND, 'b-late'));
    expect(engine.output.events.filter((event) => 'betId' in event).map((event) => [event.type, 'code' in event ? event.code : null])).toEqual([
      ['engine.bet_refused', 'BETTING_CLOSED'],
    ]);
    // It does not play: no threshold, no cashout.
    engine.machine.handle(cashout('b-late'));
    expect(rejections(engine).map((entry) => entry[3])).toEqual(['BET_NOT_FOUND']);
  });

  it('a bets.bet_placed for another round than the current one is refused, once (D-064, S-5)', () => {
    const engine = scripted([findSeed((cents) => cents > 450)]);
    engine.machine.start();
    for (let i = 0; i < 3; i += 1) engine.machine.handle(betPlaced('r-000777', 'b-old'));
    expect(engine.output.events.filter((event) => 'betId' in event).map((event) => [event.type, event.roundId, 'code' in event ? event.code : null])).toEqual([
      ['engine.bet_refused', 'r-000777', 'ROUND_NOT_FOUND'],
    ]);
  });
});

describe('cashout arbitration — schedule of the thresholds', () => {
  it('orders the thresholds by the instant the curve reaches them, registration order at the same instant', () => {
    const bet = (betId: string, autoCashoutCents: number | null, forcedCashoutCents = 500_000) =>
      ({ betId, playerId: 'p', slot: 1, amount: 1_000, autoCashoutCents, forcedCashoutCents }) as const;
    const schedule = buildCashoutSchedule([bet('a', 300), bet('b', null, 250), bet('c', 300), bet('d', 101), bet('e', null)], K);
    expect(schedule.map((entry) => [entry.bet.betId, entry.kind, entry.multiplierCents])).toEqual([
      ['d', 'AUTO', 101],
      ['b', 'MAX_PAYOUT', 250],
      ['a', 'AUTO', 300],
      ['c', 'AUTO', 300],
      ['e', 'MAX_PAYOUT', 500_000],
    ]);
    for (const entry of schedule) {
      expect(entry.reachElapsedMs).toBe(elapsedMsToReach(entry.multiplierCents, K));
      expect(multiplierCentsAt(entry.reachElapsedMs, K)).toBe(entry.multiplierCents);
    }
  });

  it('a late tick decides the thresholds in the order they were reached, each at its own multiplier and instant', () => {
    const seed = findSeed((cents) => cents > 900);
    const engine = running(seed, [
      [ROUND, 'b-400', { autoCashoutCents: 400 }],
      [ROUND, 'b-150', { autoCashoutCents: 150, slot: 2 }],
      [ROUND, 'b-250', { playerId: 'player-2', forcedCashoutCents: 250 }],
    ]);
    tickAtRun(engine, elapsedMsToReach(800, K));
    expect(decisions(engine).map((decision) => [decision.betId, decision.multiplierCents, decision.elapsedMs])).toEqual([
      ['b-150', 150, elapsedMsToReach(150, K)],
      ['b-250', 250, elapsedMsToReach(250, K)],
      ['b-400', 400, elapsedMsToReach(400, K)],
    ]);
    expect(decisions(engine).map((decision) => decision.seq)).toEqual([...decisions(engine).map((decision) => decision.seq)].sort((a, b) => a - b));
  });
});
