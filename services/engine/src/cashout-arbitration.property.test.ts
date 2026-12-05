import { elapsedMsToReach, multiplierCentsAt } from '@shivala/fairness';
import { TEST_GAME_CONFIG } from '@shivala/protocol';
import type { CashoutKind, EngineEvent, GameConfig } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import type { EngineOutput } from './output.js';
import { RoundMachine } from './round-machine.js';
import { createSequentialRoundIdSource } from './round-ids.js';
import type { RoundSeed, SeedSource } from './seed-source.js';
import { betPlaced, configSnapshot, crashPointOf, fictitiousSeed, sha256Hex, TEST_PUBLIC_SALT } from './testing/fixtures.js';
import { ManualClock } from './testing/manual-clock.js';

/**
 * PROPERTY (PLAN J2-K2, "Ajout J1-A2"; SPEC §8): over 100 000 rounds, with reception instants
 * drawn at random — fractions of a millisecond included, and crowded around the crash instant
 * — NO cashout decision carries a multiplier above the crash point of its round, nor above the
 * maximum multiplier; and `CASHOUT_TOO_LATE` is only ever sent after the crash was emitted.
 *
 * The test knows the outcome of every round from OUTSIDE the machine (it computes the crash
 * point of each seed itself) and compares everything the machine decides with an independent
 * model of the rules, written here without any of the engine's arbitration code:
 *
 * - manual: accepted if and only if the reception time is strictly before the crash instant,
 *   at `floor(exp(k t) * 100)` hundredths;
 * - threshold (auto target, forced cashout): won if and only if threshold <= crash point and
 *   the round is not at 1.00x, at the threshold exactly;
 * - maximum multiplier reached: every bet still active is cashed out at it.
 */

const ROUNDS = 100_000;
const SECOND_CONFIG_FROM_ROUND = 70_000;
const SECOND_CONFIG: Partial<GameConfig> = { maxMultiplierCents: 300, growthRatePerMs: 0.0001234, houseEdgeBps: 100 };

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface ModelBet {
  readonly betId: string;
  readonly autoCashoutCents: number | null;
  readonly forcedCashoutCents: number;
}

/** The threshold rule, restated: the lower of target and forced cashout; the target on a tie. */
function modelThreshold(bet: ModelBet): { kind: CashoutKind; cents: number } {
  if (bet.autoCashoutCents !== null && bet.autoCashoutCents <= bet.forcedCashoutCents) {
    return { kind: 'AUTO', cents: bet.autoCashoutCents };
  }
  return { kind: 'MAX_PAYOUT', cents: bet.forcedCashoutCents };
}

describe(`cashout arbitration — property over ${String(ROUNDS)} rounds (SPEC §8)`, () => {
  it('no decision is ever above the crash point or the maximum multiplier; every decision and refusal is the one the rules give', () => {
    const random = mulberry32(0x5ca1ab1e);
    const clock = new ManualClock();
    let collected: EngineOutput[] = [];
    let seedCount = 0;
    const seeds: string[] = [];
    const seedSource: SeedSource = {
      publicSalt: TEST_PUBLIC_SALT,
      next(): RoundSeed {
        const seed = fictitiousSeed(`property-${String(seedCount)}`);
        seeds.push(seed);
        const chainIndex = seedCount;
        seedCount += 1;
        return { chainIndex, seed, seedHash: sha256Hex(seed) };
      },
    };
    const machine = new RoundMachine(
      { clock, seedSource, roundIds: createSequentialRoundIdSource(), output: { write: (output: EngineOutput) => collected.push(output) } },
      { engineEpoch: 1, lastEventSeq: 0, initialConfig: configSnapshot() },
    );

    const tally = {
      decisions: 0,
      manualAccepted: 0,
      manualTooLate: 0,
      manualWithinOneMsOfCrash: 0,
      thresholdAtCrashPoint: 0,
      thresholdJustAbove: 0,
      atMaxMultiplier: 0,
      instantCrash: 0,
      highestRatio: 0,
    };

    machine.start();
    let openedAt = clock.monotonicMs();
    for (let index = 0; index < ROUNDS; index += 1) {
      const roundId = `r-${String(index + 1).padStart(6, '0')}`;
      const opened = collected.find((output) => output.kind === 'EVENT' && output.event.type === 'engine.round_opened');
      if (opened?.kind !== 'EVENT' || opened.event.type !== 'engine.round_opened' || opened.event.roundId !== roundId) {
        throw new Error(`round ${roundId} did not open`);
      }
      // Public parameters of the round, read from what the machine published.
      const config = opened.event.config;
      const k = config.growthRatePerMs;
      const maxCents = config.maxMultiplierCents;
      // The outcome, computed outside the machine.
      const crashPointCents = crashPointOf(seeds[index] ?? '', config);
      const crashMs = elapsedMsToReach(crashPointCents, k);

      // --- Bets, placed during BETTING. Thresholds crowd around the crash point. ---
      const near = (): number => Math.max(101, crashPointCents + Math.floor(random() * 5) - 2);
      const anywhere = (): number => 101 + Math.floor(Math.pow(random(), 3) * maxCents * 1.2);
      const pick = (): number => (random() < 0.6 ? near() : anywhere());
      const bets: ModelBet[] = [
        { betId: `m-${String(index)}`, autoCashoutCents: random() < 0.3 ? pick() : null, forcedCashoutCents: random() < 0.3 ? pick() : 5_000_000 },
        { betId: `a-${String(index)}`, autoCashoutCents: pick(), forcedCashoutCents: random() < 0.2 ? pick() : 5_000_000 },
        { betId: `f-${String(index)}`, autoCashoutCents: null, forcedCashoutCents: random() < 0.1 ? 100 : pick() },
        { betId: `p-${String(index)}`, autoCashoutCents: null, forcedCashoutCents: 5_000_000 },
      ];
      bets.forEach((bet, slot) => {
        machine.handle(
          betPlaced(roundId, bet.betId, {
            playerId: `player-${String(slot)}`,
            autoCashoutCents: bet.autoCashoutCents,
            forcedCashoutCents: bet.forcedCashoutCents,
          }),
        );
      });

      // --- One manual request, at a random reception instant. ---
      const runStart = openedAt + config.bettingDurationMs;
      const u = random();
      let wanted: number;
      if (u < 0.25) wanted = crashMs - random();
      else if (u < 0.35) wanted = crashMs - crashMs * Number.EPSILON * (1 + Math.floor(random() * 4));
      else if (u < 0.45) wanted = crashMs;
      else if (u < 0.6) wanted = crashMs + random();
      else if (u < 0.9) wanted = crashMs * random();
      else wanted = crashMs + random() * (crashMs + 100);
      clock.advanceTo(Math.max(clock.monotonicMs(), runStart + Math.max(0, wanted)));
      // The elapsed time exactly as the machine measures it on the same clock.
      const receivedMs = clock.monotonicMs() - runStart;
      const manual = bets[0];
      if (manual === undefined) throw new Error('no manual bet');
      machine.handle({
        type: 'gateway.cashout_requested',
        requestId: `req-${String(index)}`,
        playerId: 'player-0',
        betId: manual.betId,
        gatewayReceivedAtMs: 1,
      });
      const afterRequest = collected.length;

      // --- End of the round: a late tick, the closure, the next round. ---
      clock.advanceTo(Math.max(clock.monotonicMs(), runStart + crashMs + config.crashedDurationMs + 500));
      machine.tick();
      if (index + 1 === SECOND_CONFIG_FROM_ROUND) {
        machine.handle({ type: 'bets.config_published', emittedAtMs: 1, snapshot: configSnapshot(SECOND_CONFIG, 2) });
      }
      const roundOutputs = collected;
      collected = [];
      machine.handle({ type: 'bets.round_closed', eventId: `bets.round_closed:${roundId}`, roundId, emittedAtMs: 1, voided: false });
      openedAt = clock.monotonicMs();

      // --- What the rules give, from the outcome known outside. ---
      const expected = new Map<string, [CashoutKind, number]>();
      let expectedRefusal: string | null = null;
      const nothingIsWon = crashPointCents === 100;
      for (const bet of bets) {
        const threshold = modelThreshold(bet);
        const thresholdWon = !nothingIsWon && threshold.cents <= crashPointCents;
        if (threshold.cents === crashPointCents) tally.thresholdAtCrashPoint += 1;
        if (threshold.cents === crashPointCents + 1) tally.thresholdJustAbove += 1;
        if (bet === manual) {
          if (thresholdWon && elapsedMsToReach(threshold.cents, k) <= receivedMs) {
            expected.set(bet.betId, [threshold.kind, threshold.cents]);
            expectedRefusal = 'BET_NOT_ACTIVE';
          } else if (receivedMs < crashMs) {
            expected.set(bet.betId, ['MANUAL', Math.floor(Math.exp(k * receivedMs) * 100)]);
          } else if (crashPointCents === maxCents && !nothingIsWon) {
            // The round stopped at its maximum before the request: the bet was cashed out there (D-019).
            expected.set(bet.betId, ['MAX_MULTIPLIER', maxCents]);
            expectedRefusal = 'BET_NOT_ACTIVE';
          } else {
            expectedRefusal = 'CASHOUT_TOO_LATE';
          }
        } else if (thresholdWon) {
          expected.set(bet.betId, [threshold.kind, threshold.cents]);
        } else if (crashPointCents === maxCents && !nothingIsWon) {
          expected.set(bet.betId, ['MAX_MULTIPLIER', maxCents]);
        }
      }

      // --- What the machine did. ---
      const actual = new Map<string, [CashoutKind, number]>();
      let crashedAtIndex = -1;
      let crashed: Extract<EngineEvent, { type: 'engine.round_crashed' }> | null = null;
      let refusal: string | null = null;
      let refusalIndex = -1;
      roundOutputs.forEach((output, position) => {
        if (output.kind === 'EVENT' && output.event.type === 'engine.cashout_decided') {
          const decision = output.event;
          // THE property: never above the crash point, never above the maximum multiplier.
          if (decision.multiplierCents > crashPointCents || decision.multiplierCents > maxCents) {
            expect({ roundId, decision, crashPointCents, maxCents }).toBe('a multiplier at or below the crash point');
          }
          if (actual.has(decision.betId)) expect(`${decision.betId} decided twice`).toBe('one decision per bet');
          actual.set(decision.betId, [decision.kind, decision.multiplierCents]);
          tally.decisions += 1;
          tally.highestRatio = Math.max(tally.highestRatio, decision.multiplierCents / crashPointCents);
          if (crashedAtIndex !== -1) expect(`${decision.betId} decided after the crash`).toBe('decisions precede the crash');
          if (decision.kind === 'MANUAL') {
            if (decision.elapsedMs !== receivedMs || decision.multiplierCents !== multiplierCentsAt(receivedMs, k)) {
              expect({ decision, receivedMs }).toBe('the curve at the reception time');
            }
            tally.manualAccepted += 1;
          }
        } else if (output.kind === 'EVENT' && output.event.type === 'engine.round_crashed') {
          crashedAtIndex = position;
          crashed = output.event;
        } else if (output.kind === 'BROADCAST' && output.envelope.message.type === 'bet.cashout_rejected') {
          refusal = output.envelope.message.code;
          refusalIndex = position;
        }
      });
      const crashedEvent = crashed as Extract<EngineEvent, { type: 'engine.round_crashed' }> | null;
      if (crashedEvent?.crashPointCents !== crashPointCents) {
        expect({ roundId, crashed: crashedEvent, crashPointCents }).toBe('the crash point computed outside the machine');
      }
      if (refusal !== expectedRefusal) {
        expect({ roundId, refusal, expectedRefusal, receivedMs, crashMs }).toBe('the expected refusal');
      }
      if (refusal === 'CASHOUT_TOO_LATE') {
        // Sent by the request itself, and only once the crash is out.
        if (!(crashedAtIndex !== -1 && crashedAtIndex < refusalIndex && refusalIndex < afterRequest)) {
          expect({ roundId, crashedAtIndex, refusalIndex }).toBe('CASHOUT_TOO_LATE after the crash');
        }
        tally.manualTooLate += 1;
      }
      if (actual.size !== expected.size || [...expected].some(([betId, [kind, cents]]) => actual.get(betId)?.[0] !== kind || actual.get(betId)?.[1] !== cents)) {
        expect({ roundId, crashPointCents, receivedMs, crashMs, actual: [...actual] }).toEqual({ roundId, crashPointCents, receivedMs, crashMs, actual: [...expected] });
      }
      if (Math.abs(receivedMs - crashMs) < 1) tally.manualWithinOneMsOfCrash += 1;
      if (crashPointCents === maxCents) tally.atMaxMultiplier += 1;
      if (nothingIsWon) tally.instantCrash += 1;
    }

    // The run covered what it claims to cover.
    expect(tally.highestRatio).toBe(1);
    expect(tally.decisions).toBeGreaterThan(150_000);
    expect(tally.manualAccepted).toBeGreaterThan(30_000);
    expect(tally.manualTooLate).toBeGreaterThan(20_000);
    expect(tally.manualWithinOneMsOfCrash).toBeGreaterThan(40_000);
    expect(tally.thresholdAtCrashPoint).toBeGreaterThan(20_000);
    expect(tally.thresholdJustAbove).toBeGreaterThan(20_000);
    expect(tally.atMaxMultiplier).toBeGreaterThan(5_000);
    expect(tally.instantCrash).toBeGreaterThan(500);
    expect(TEST_GAME_CONFIG.maxMultiplierCents).toBeGreaterThan(300);
  }, 600_000);
});
